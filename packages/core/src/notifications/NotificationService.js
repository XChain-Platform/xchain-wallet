// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// NotificationService (§46 delivery core): Platform-agnostic; it owns the
// "which on-chain event, gated by which setting, becomes which notification"
// logic, and nothing else. The actual OS/browser notification is an injected
// `notify` adapter (browser Notification API on web, chrome.notifications in
// the extension SW, electron.Notification on desktop). `core` imports nothing
// from any shell, so every shell dependency is passed in.
//
// Event source: the SDK's existing explorer-WebSocket subscriptions
// (`sdk.onAddress`). A single `onAddress(addr, cb)` subscription routes
// NEW_ACTION / ORDER_MATCH / SWAP_MATCH / DISPENSE / COINPAY_REQUIRED for that
// address to one callback, so one subscription per active address (well under
// the explorer's 25-sub/connection cap) covers every notification kind.
//
// MEMPOOL_ACTION / MEMPOOL_REMOVED ride that SAME callback: M1.2 put them in
// the SDK's ADDRESS_EVENT_TYPES roster, so `onAddress` already registers for
// them. Calling `sdk.onMempoolAction` here as well would only add a second
// holder of the identical subscription, and the cap is per connection.
//
// Direction matters for NEW_ACTION and MEMPOOL_ACTION alike: source === our
// address means an action we broadcast (→ tx confirmed, or the mempool
// observation); our address among `destinations[]` means an inbound transfer
// (→ incoming receipt once indexed, incoming pending while it sits in a
// mempool). The explorer resolves compacted `^<id>` refs to the subscribed
// literal before it fans a frame out (M1.1/M1.4), so the array is compared
// byte-for-byte here. The retired singular `destination` is still honoured
// for any older explorer that might send it. Using the parties off the action
// row is precise where an ADDRESS_UPDATE balance snapshot is not (it can't
// tell a send from a receive).
//
// One transaction, at most one fund notification (§5 M3.3): pending and
// confirmed receipt frames describe one event, and a multi-action send can
// emit several confirmed rows. The first delivered row marks the (chain,
// tx_hash) pair in `_announced` and its siblings are suppressed. The 30s
// replay dedup below cannot do this: it is keyed by kind and expires long
// before a block lands. A suppressed delivery (quiet hours, toggle off) does
// NOT mark the pair, so a later eligible frame can still notify the user.
//
// Privacy (§46.4): notification text carries no keys or counterparties. SEND
// notifications name the amount and asset from the validated wire tuple so
// the user can identify the transfer without opening the wallet.

import { isWithinQuietHours } from './quietHours.js';
import { taggedLogger } from './taggedLogger.js';
import { withAlertInbox } from './notificationInbox.js';
import { composeRequestAlert } from './requestAlert.js';
import { wantsPayDueAlert } from './payDueAlert.js';
import { watchRequestFrom } from '../watch/buildWatchRequest.js';
import { invalidateAddressHistory } from '../shared/utils/addressHistoryStore.js';

const DEDUP_TTL_MS = 30_000;
const DEDUP_CAP = 200;
// How long an announced (chain, tx_hash) pair suppresses its twin. A
// mempool sighting is normally confirmed within minutes; an hour covers a
// congested chain without keeping the map growing for the session's life.
const ANNOUNCED_TTL_MS = 60 * 60_000;
const ANNOUNCED_CAP = 500;
const SUB_WARN_THRESHOLD = 20; // explorer caps a connection at 25 subscriptions
// Keep retrying a refused chain, since the explorer caps sockets per IP and a
// slot frees when another session closes. Warn once, at this attempt.
const WS_CONNECT_WARN_ATTEMPTS = 3;
const WS_CONNECT_RETRY_BASE_MS = 1_000;
const WS_CONNECT_RETRY_MAX_MS = 60_000;
// Trims up to a quarter off the slow retries so sessions do not redial in step.
const WS_CONNECT_RETRY_JITTER = 0.25;
// Returned by _connectChain when a newer sync superseded the one that asked.
const SYNC_SUPERSEDED = Symbol('sync-superseded');

/** Fund movement kinds that must not double up per transaction. */
const TX_DEDUP_KINDS = new Set(['incoming-pending', 'incoming-receipt', 'tx-confirmed']);

// Mirrors the SDK SEND layouts. Exact tuple pairing matters for v1-v3: an
// amount from one output must never be shown beside another output's asset.
const SEND_LAYOUTS = {
    0: { count: 6, outputs: [{ tick: 2, amount: 3, destination: 4 }] },
    1: { count: 8, outputs: [{ tick: 2, amount: 3, destination: 4 }, { tick: 2, amount: 5, destination: 6 }] },
    2: { count: 9, outputs: [{ tick: 2, amount: 3, destination: 4 }, { tick: 5, amount: 6, destination: 7 }] },
    3: { count: 10, outputs: [{ tick: 2, amount: 3, destination: 4 }, { tick: 6, amount: 7, destination: 8 }] },
};

function isPositiveWireAmount(value) {
    const text = String(value ?? '');
    return /^\d+(?:\.\d+)?$/.test(text) && /[1-9]/.test(text);
}

/**
 * Amount and asset labels carried by a valid SEND frame. When `address` is
 * supplied, only outputs paying that address are returned.
 *
 * @param {any} data
 * @param {string | null} [address]
 * @returns {string[]}
 */
function transferLabels(data, address = null) {
    const raw = data && typeof data.data === 'string' ? data.data : null;
    if (raw) {
        const parts = raw.normalize('NFC').split('|');
        if (String(parts[0] || '').trim().toUpperCase() === 'SEND') {
            const layout = SEND_LAYOUTS[Number(String(parts[1] || '').trim())];
            if (layout && parts.length === layout.count) {
                const labels = [];
                for (const output of layout.outputs) {
                    const amount = parts[output.amount];
                    const tick = String(parts[output.tick] || '').trim().toUpperCase();
                    const destination = String(parts[output.destination] || '');
                    if (!isPositiveWireAmount(amount) || !tick) return [];
                    if (address === null || destination === address) labels.push(`${amount} ${tick}`);
                }
                return labels;
            }
        }
    }

    const amount = data?.amount ?? data?.AMOUNT ?? data?.quantity ?? data?.QUANTITY;
    const tick = String(data?.tick ?? data?.TICK ?? data?.asset ?? '').trim().toUpperCase();
    return isPositiveWireAmount(amount) && tick ? [`${amount} ${tick}`] : [];
}

function transferText(data, address = null) {
    const labels = transferLabels(data, address);
    return labels.length > 0 ? labels.join(' and ') : null;
}

/**
 * Whether a frame's parties name `address` as a RECIPIENT. The sender is
 * never a recipient of its own frame here even when it also appears in the
 * destinations (a change output, a self-send): that frame reaches this
 * address as the source, and the source path owns it.
 *
 * @param {string} address
 * @param {{ source?: string, destination?: string, destinations?: string[] }} data
 */
function isInboundFor(address, data) {
    if (!address || !data) return false;
    if (data.source && data.source === address) return false;
    if (Array.isArray(data.destinations) && data.destinations.includes(address)) return true;
    return Boolean(data.destination) && data.destination === address;
}

function addressLabel(addr) {
    const walletName = typeof addr.walletName === 'string' ? addr.walletName.trim() : '';
    return walletName ? `${walletName} wallet's ${addr.label}` : addr.label;
}

export function coinpayRole(data, address) {
    if (data?.payer_address === address) return 'payer';
    if (data?.payee_address === address) return 'payee';
    return 'neutral';
}

export class NotificationService {
    /**
     * @param {Object} deps
     * @param {() => Promise<import('./getActiveAddresses.js').ActiveAddress[]>} deps.getActiveAddresses
     *   the user's addresses to watch (see getActiveAddresses helper)
     * @param {(chainId: string) => import('../sdk/SDKRegistry.js').XChainSDKLike} deps.getSdkForChain
     *   resolve the SDK instance for a chain (e.g. sdkRegistry.get)
     * @param {() => Promise<import('../schemas/settings.js').Settings>} deps.getSettings
     *   read the live Settings record; re-read per event so toggling a flag off
     *   takes effect immediately, no resubscribe
     * @param {(n: { kind: string, title: string, body: string, data?: object }) => (void | boolean | Promise<void | boolean>)} deps.notify
     *   the shell-specific delivery adapter; false means no visible surface delivered
     * @param {() => Promise<Set<string> | string[]>} [deps.getPendingTxids]
     *   optional: txids the wallet broadcast and is awaiting (status 'broadcast').
     *   When provided, tx-confirmed only fires for txs we actually sent.
     * @param {(txid: string) => (void | Promise<void>)} [deps.onTxConfirmed]
     *   optional: called with a confirmed txid so the shell can flip its
     *   PendingTx record to 'indexed'
     * @param {(txid: string) => (void | Promise<void>)} [deps.onMempoolSeen]
     *   optional: called the first time the network reports holding one of our
     *   broadcast txids, so the shell can stamp `mempoolSeenAt` on its PendingTx
     *   record (§4 M2.2). Called at most once per frame; the shell's writer is
     *   the thing that must be idempotent, since one transaction paying two of
     *   our own addresses arrives once per address channel by design
     * @param {() => number} [deps.now]  injectable clock (dedup); defaults to Date.now
     * @param {{ debug: Function, warn: Function, error: Function }} [deps.logger]
     */
    constructor({
        getActiveAddresses,
        getSdkForChain,
        getSettings,
        notify,
        recordAlert,
        getPendingTxids,
        onTxConfirmed,
        onMempoolSeen,
        lookupCoinpayConsent,
        buildCoinpayReview,
        openCoinpay,
        setPayDueRequest,
        newRequestId,
        now,
        logger,
    } = {}) {
        if (typeof getActiveAddresses !== 'function') throw new Error('NotificationService: getActiveAddresses is required');
        if (typeof getSdkForChain !== 'function') throw new Error('NotificationService: getSdkForChain is required');
        if (typeof getSettings !== 'function') throw new Error('NotificationService: getSettings is required');
        if (typeof notify !== 'function') throw new Error('NotificationService: notify is required');

        this._getActiveAddresses = getActiveAddresses;
        this._getSdkForChain = getSdkForChain;
        this._getSettings = getSettings;
        this._delivery = notify;
        this._notify = withAlertInbox(notify, { recordAlert, now });
        this._getPendingTxids = typeof getPendingTxids === 'function' ? getPendingTxids : null;
        this._onTxConfirmed = typeof onTxConfirmed === 'function' ? onTxConfirmed : null;
        this._onMempoolSeen = typeof onMempoolSeen === 'function' ? onMempoolSeen : null;
        this._lookupCoinpayConsent = typeof lookupCoinpayConsent === 'function' ? lookupCoinpayConsent : null;
        this._buildCoinpayReview = typeof buildCoinpayReview === 'function' ? buildCoinpayReview : null;
        this._openCoinpay = typeof openCoinpay === 'function' ? openCoinpay : null;
        this._setPayDueRequest = typeof setPayDueRequest === 'function'
            ? setPayDueRequest
            : (request) => import('../watch/watchHost.js')
                .then(({ setPendingRequest }) => setPendingRequest(request))
                .catch((e) => this._log.warn('NotificationService: watch request publish failed', e));
        this._newRequestId = typeof newRequestId === 'function' ? newRequestId : undefined;
        this._now = typeof now === 'function' ? now : () => Date.now();
        this._log = taggedLogger(logger, 'notify');

        this._started = false;
        this._syncGeneration = 0;
        // Bumped by every stop(): an event already past its first await when the
        // wallet locks must not deliver a notification that names an amount.
        this._stopEpoch = 0;
        /** @type {Map<string, { unsub: () => void, chainId: string }>} subKey -> entry */
        this._subs = new Map();
        /** @type {Map<string, import('../sdk/SDKRegistry.js').XChainSDKLike>} chainId -> connected sdk */
        this._conns = new Map();
        /** @type {Map<string, () => void>} chainId -> detach its lost-socket listener */
        this._lostWatches = new Map();
        /** @type {Map<string, { sdk: any, retired: boolean, done: Promise<any> }>} chainId -> connect in flight, shared by overlapping syncs */
        this._connecting = new Map();
        /** @type {Map<string, { sdk: any, attempts: number, retryAt: number, timer: any, logged: boolean, lost: boolean }>} chainId -> failed connect state */
        this._connectFailures = new Map();
        /** @type {Map<string, number>} dedup key -> expiry ms */
        this._recent = new Map();
        /** @type {Map<string, number>} `${chainId}:${tx_hash}` already announced -> expiry ms */
        this._announced = new Map();
        this._requestAlert = null;
        this._requestExpiryTimer = null;
        this._actionUnsub = null;
    }

    /** Connect + subscribe for every active address. Idempotent. */
    async start() {
        if (this._started) return this;
        this._started = true;
        if (typeof this._delivery.onAction === 'function') {
            try {
                const unsub = this._delivery.onAction((event) => this._handleDeliveryAction(event));
                this._actionUnsub = typeof unsub === 'function' ? unsub : null;
            } catch (e) {
                this._log.warn('NotificationService: action subscription failed', e);
            }
        }
        const generation = ++this._syncGeneration;
        await this._sync(generation);
        return this;
    }

    /** Reconcile subscriptions against the current active-address set. */
    async refresh() {
        if (!this._started) return this;
        const generation = ++this._syncGeneration;
        await this._sync(generation);
        return this;
    }

    /** Tear everything down. */
    stop() {
        this._syncGeneration += 1;
        this._stopEpoch += 1;
        if (this._actionUnsub) {
            try { this._actionUnsub(); } catch (e) { this._log.warn('NotificationService: action unsubscribe failed', e); }
            this._actionUnsub = null;
        }
        this.withdrawRequestAlert();
        for (const { unsub } of this._subs.values()) {
            try { unsub(); } catch (e) { this._log.warn('NotificationService: unsubscribe failed', e); }
        }
        this._subs.clear();
        for (const chainId of Array.from(this._conns.keys())) this._closeConnection(chainId);
        for (const chainId of Array.from(this._connecting.keys())) this._retireConnecting(chainId);
        this._clearConnectFailures();
        this._recent.clear();
        this._announced.clear();
        this._started = false;
    }

    /** Post or replace the one request card shown by the native delivery surface. */
    async postRequestAlert(request, { labels, openOnPhoneTitle, route } = {}) {
        const plan = composeRequestAlert(request, { labels, now: this._now });
        if (!plan || typeof openOnPhoneTitle !== 'string' || !openOnPhoneTitle || typeof route !== 'function') return false;

        this.withdrawRequestAlert();
        this._requestAlert = { id: request.id, route };
        if (Number.isFinite(request.expiresAt)) {
            this._requestExpiryTimer = setTimeout(
                () => this.withdrawRequestAlert(request.id),
                request.expiresAt - this._now(),
            );
            if (typeof this._requestExpiryTimer?.unref === 'function') this._requestExpiryTimer.unref();
        }

        return this._notify({
            ...plan,
            id: request.id,
            category: request.kind,
            actions: [{ id: 'openOnPhone', title: openOnPhoneTitle }],
        });
    }

    async composeCoinpayReview(payload, context = {}) {
        const role = context.role ?? 'neutral';
        let hasAutopayConsent;
        if (payload?.kind === 'coinpay-required' && role === 'payer' && this._lookupCoinpayConsent) {
            try {
                hasAutopayConsent = await this._lookupCoinpayConsent(context);
            } catch (e) {
                this._log.warn('NotificationService: CoinPay consent lookup failed', e);
            }
        }
        if (!wantsPayDueAlert({ kind: payload?.kind, role, hasAutopayConsent })) return false;
        if (!this._buildCoinpayReview || !this._openCoinpay) return false;

        let review;
        try {
            review = await this._buildCoinpayReview(payload, context);
        } catch (e) {
            this._log.warn('NotificationService: CoinPay review build failed', e);
            return false;
        }
        const request = watchRequestFrom({ ...review, kind: 'paydue' }, {
            ...(this._newRequestId ? { newId: this._newRequestId } : {}),
        });
        if (!request) return false;
        this._setPayDueRequest(request);
        return this.postRequestAlert(request, {
            labels: { paydue: 'Payment due' },
            openOnPhoneTitle: 'Open on phone',
            route: () => this._openCoinpay(review.route),
        });
    }

    /** Withdraw the current request card when its confirm closes or expires. */
    withdrawRequestAlert(id) {
        if (!this._requestAlert || (id !== undefined && id !== this._requestAlert.id)) return false;
        const requestId = this._requestAlert.id;
        if (this._requestExpiryTimer !== null) clearTimeout(this._requestExpiryTimer);
        this._requestExpiryTimer = null;
        this._requestAlert = null;
        try {
            Promise.resolve(this._delivery.cancel?.(requestId)).catch((e) => {
                this._log.warn('NotificationService: request withdrawal failed', e);
            });
        } catch (e) {
            this._log.warn('NotificationService: request withdrawal failed', e);
        }
        return true;
    }

    _handleDeliveryAction(event) {
        if (event?.action !== 'openOnPhone' || !this._requestAlert) return;
        if (event.id !== undefined && event.id !== this._requestAlert.id) return;
        try {
            Promise.resolve(this._requestAlert.route()).catch((e) => {
                this._log.warn('NotificationService: request route failed', e);
            });
        } catch (e) {
            this._log.warn('NotificationService: request route failed', e);
        }
    }

    /** Reconcile live subscriptions to match the desired active-address set. */
    async _sync(generation) {
        let active;
        try {
            active = await this._getActiveAddresses();
        } catch (e) {
            this._log.error('NotificationService: getActiveAddresses failed', e);
            return;
        }
        if (!this._started || generation !== this._syncGeneration) return;

        /** @type {Map<string, import('./getActiveAddresses.js').ActiveAddress>} */
        const desired = new Map();
        for (const a of active || []) {
            if (!a || !a.address || !a.chainId) continue;
            desired.set(`${a.chainId}|${a.address}`, a);
        }
        const desiredChains = new Set(Array.from(desired.values()).map((a) => a.chainId));

        // A network switch retires a chain's pending retry with its socket;
        // returning to that network starts a fresh attempt set.
        for (const [chainId, state] of Array.from(this._connectFailures.entries())) {
            if (desiredChains.has(chainId)) continue;
            this._retireConnectFailure(state);
            this._connectFailures.delete(chainId);
        }

        this._dropSwappedConnections(desiredChains);

        // Drop subscriptions no longer wanted.
        for (const [key, entry] of Array.from(this._subs.entries())) {
            if (!desired.has(key)) {
                try { entry.unsub(); } catch (e) { this._log.warn('NotificationService: unsubscribe failed', e); }
                this._subs.delete(key);
            }
        }

        // Close retired chains before dialing, so a network switch never holds
        // both networks' sockets against the explorer's per-IP cap.
        for (const chainId of Array.from(this._conns.keys())) {
            if (!desiredChains.has(chainId)) this._closeConnection(chainId);
        }
        for (const chainId of Array.from(this._connecting.keys())) {
            if (!desiredChains.has(chainId)) this._retireConnecting(chainId);
        }

        // Add new subscriptions, connecting each chain's SDK once. Check the
        // socket first, because a lost chain keeps its subscriptions.
        for (const [key, a] of desired.entries()) {
            let sdk = this._conns.get(a.chainId);
            if (!sdk) {
                const connected = await this._connectChain(a.chainId, generation);
                if (connected === SYNC_SUPERSEDED) return;
                if (!connected) continue;
                sdk = connected;
            }
            if (this._subs.has(key)) continue;
            const perChain = Array.from(this._subs.values()).filter((s) => s.chainId === a.chainId).length;
            if (perChain >= SUB_WARN_THRESHOLD) {
                this._log.warn(`NotificationService: ${perChain + 1} subscriptions on ${a.chainId}, nearing the explorer 25-sub cap`);
            }
            try {
                const unsub = sdk.onAddress(a.address, this._makeHandler(a));
                this._subs.set(key, { unsub, chainId: a.chainId });
            } catch (e) {
                this._log.error(`NotificationService: subscribe failed on ${a.chainId}`, e);
            }
        }

        // Disconnect chains that no longer have any subscription.
        const stillUsed = new Set(Array.from(this._subs.values()).map((s) => s.chainId));
        for (const chainId of Array.from(this._conns.keys())) {
            if (!stillUsed.has(chainId)) this._closeConnection(chainId);
        }
    }

    /**
     * Forget a connected chain whose registry instance was replaced (an
     * endpoint override moved, a custom chain was re-added, the pool changed),
     * so the sync that follows reconnects it on the new instance. A cached
     * socket and its subscriptions would otherwise keep streaming from the
     * endpoint the operator just moved away from.
     * @param {Set<string>} desiredChains
     */
    _dropSwappedConnections(desiredChains) {
        const swapped = (chainId, sdk) => {
            if (!desiredChains.has(chainId) || !sdk) return false;
            let current = null;
            try { current = this._getSdkForChain(chainId); } catch { return false; }
            return Boolean(current) && current !== sdk;
        };
        // Give a chain still retrying on its old instance a fresh attempt set.
        for (const [chainId, state] of Array.from(this._connectFailures.entries())) {
            if (!swapped(chainId, state.sdk)) continue;
            this._dropSubscriptions(chainId);
            this._retireConnectFailure(state);
            this._connectFailures.delete(chainId);
        }
        for (const [chainId, attempt] of Array.from(this._connecting.entries())) {
            if (swapped(chainId, attempt.sdk)) this._retireConnecting(chainId);
        }
        for (const [chainId, sdk] of Array.from(this._conns.entries())) {
            if (!swapped(chainId, sdk)) continue;
            this._dropSubscriptions(chainId);
            this._closeConnection(chainId);
        }
    }

    _dropSubscriptions(chainId) {
        for (const [key, entry] of Array.from(this._subs.entries())) {
            if (entry.chainId !== chainId) continue;
            try { entry.unsub(); } catch (e) { this._log.warn('NotificationService: unsubscribe failed', e); }
            this._subs.delete(key);
        }
    }

    _disconnect(sdk) {
        try { if (sdk?.disconnectWs) sdk.disconnectWs(); } catch (e) { this._log.warn('NotificationService: disconnect failed', e); }
    }

    _closeConnection(chainId) {
        const sdk = this._conns.get(chainId);
        this._conns.delete(chainId);
        this._lostWatches.get(chainId)?.();
        this._lostWatches.delete(chainId);
        this._disconnect(sdk);
    }

    /** Abandon a connect still in flight; a late success is closed on arrival. */
    _retireConnecting(chainId) {
        const attempt = this._connecting.get(chainId);
        if (!attempt) return;
        attempt.retired = true;
        this._connecting.delete(chainId);
        this._disconnect(attempt.sdk);
    }

    /** Resolve a chain's connected SDK (null until its retry), sharing any connect in flight,
     *  since a second connectWs() resolves at once with no socket behind it. */
    async _connectChain(chainId, generation) {
        let attempt = this._connecting.get(chainId);
        if (!attempt) {
            const state = this._connectFailures.get(chainId);
            if (state && this._now() < state.retryAt) return null;
            attempt = this._dialChain(chainId, state);
            if (!attempt) return null;
        }
        const sdk = await attempt.done;
        if (!this._started || generation !== this._syncGeneration) return SYNC_SUPERSEDED;
        return sdk;
    }

    /** Start one connect and settle its outcome into _conns or _connectFailures. */
    _dialChain(chainId, state) {
        if (state?.timer) clearTimeout(state.timer);
        let sdk = state?.sdk;
        try {
            sdk = sdk || this._getSdkForChain(chainId);
        } catch (e) {
            this._scheduleReconnect(chainId, null, e);
            return null;
        }
        if (typeof sdk?.connectWs !== 'function' || typeof sdk?.onAddress !== 'function') {
            this._log.warn(`NotificationService: WebSocket unavailable for ${chainId}; notifications skipped`);
            this._connectFailures.set(chainId, {
                sdk, attempts: 0, retryAt: Infinity, timer: null, logged: true, lost: false,
            });
            return null;
        }
        const attempt = { sdk, retired: false, done: null };
        this._connecting.set(chainId, attempt);
        attempt.done = this._settleConnect(chainId, attempt);
        return attempt;
    }

    async _settleConnect(chainId, attempt) {
        const { sdk } = attempt;
        try {
            await sdk.connectWs();
        } catch (e) {
            if (attempt.retired) return null;
            this._connecting.delete(chainId);
            this._scheduleReconnect(chainId, sdk, e);
            return null;
        }
        if (attempt.retired) {
            // Leave the socket alone when a newer connect already owns this instance.
            const reused = this._conns.get(chainId) === sdk || this._connecting.get(chainId)?.sdk === sdk;
            if (!reused) this._disconnect(sdk);
            return null;
        }
        const lost = this._connectFailures.get(chainId)?.lost;
        this._connecting.delete(chainId);
        this._connectFailures.delete(chainId);
        this._conns.set(chainId, sdk);
        this._watchForLoss(chainId, sdk);
        if (lost) this._replaySubscriptions(chainId, sdk);
        return sdk;
    }

    /** Queue the next attempt for a refused or lost chain: 1s, 2s, 4s, up to a minute. */
    _scheduleReconnect(chainId, sdk, error, lost = false) {
        const state = this._connectFailures.get(chainId);
        const attempts = (state?.attempts || 0) + 1;
        const next = {
            sdk, attempts, retryAt: Infinity, timer: null, logged: state?.logged || false, lost: lost || state?.lost || false,
        };
        let delay = Math.min(WS_CONNECT_RETRY_BASE_MS * (2 ** (attempts - 1)), WS_CONNECT_RETRY_MAX_MS);
        if (attempts >= WS_CONNECT_WARN_ATTEMPTS) delay -= delay * WS_CONNECT_RETRY_JITTER * Math.random();
        next.retryAt = this._now() + delay;
        next.timer = setTimeout(() => {
            next.timer = null;
            next.retryAt = this._now();
            if (this._started) {
                this.refresh().catch((err) => this._log.error('NotificationService: retry refresh failed', err));
            }
        }, delay);
        if (typeof next.timer?.unref === 'function') next.timer.unref();
        if (attempts >= WS_CONNECT_WARN_ATTEMPTS && !next.logged) {
            this._log.warn(
                `NotificationService: WebSocket unavailable for ${chainId} after ${attempts} attempts; notifications skipped`,
                error,
            );
            next.logged = true;
        }
        this._connectFailures.set(chainId, next);
    }

    /** Redial a live socket the SDK gave up on after its own reconnect failed. */
    _watchForLoss(chainId, sdk) {
        const ws = sdk.ws;
        if (typeof ws?.on !== 'function' || typeof ws?.off !== 'function') return;
        const onLost = () => {
            if (this._conns.get(chainId) !== sdk) return;
            this._closeConnection(chainId);
            this._scheduleReconnect(chainId, sdk, null, true);
        };
        ws.on('connection_lost', onLost);
        this._lostWatches.set(chainId, () => ws.off('connection_lost', onLost));
    }

    /** Resend a lost chain's subscriptions with catch-up, or drop them to be remade. */
    _replaySubscriptions(chainId, sdk) {
        try {
            if (typeof sdk.ws?.resubscribe === 'function') {
                sdk.ws.resubscribe();
                return;
            }
        } catch (e) {
            this._log.warn('NotificationService: resubscribe failed', e);
        }
        this._dropSubscriptions(chainId);
    }

    /** Cancel a failed chain's retry timer and close its half-open socket. */
    _retireConnectFailure(state) {
        if (state.timer) clearTimeout(state.timer);
        this._disconnect(state.sdk);
    }

    _clearConnectFailures() {
        for (const state of this._connectFailures.values()) this._retireConnectFailure(state);
        this._connectFailures.clear();
    }

    /** @param {import('./getActiveAddresses.js').ActiveAddress} addr */
    _makeHandler(addr) {
        return (msg) => {
            this._handle(addr, msg).catch((e) => this._log.error('NotificationService: handler error', e));
        };
    }

    /**
     * @param {import('./getActiveAddresses.js').ActiveAddress} addr
     * @param {{ type?: string, data?: any, catch_up?: boolean, timestamp?: number }} msg
     */
    async _handle(addr, msg) {
        if (!msg || !msg.type) return;
        invalidateAddressHistory({
            walletId: addr.walletId,
            chainId: addr.chainId,
            address: addr.address,
        });
        const epoch = this._stopEpoch;

        let settings = null;
        let settingsReadable = true;
        try {
            settings = await this._getSettings();
        } catch (e) {
            this._log.error('NotificationService: getSettings failed', e);
            settingsReadable = false;
        }
        if (epoch !== this._stopEpoch) return;
        if (settings?.activeNetwork && addr.network
            && settings.activeNetwork !== addr.network) return;

        // Recording that the network holds one of our transactions is an
        // OBSERVATION, not a notification, so it runs ahead of both gates
        // below. A replayed frame is still evidence a node had it, and the
        // wallet must not be reduced to guessing at a transaction's state
        // because the user turned a notification toggle off.
        if (msg.type === 'MEMPOOL_ACTION') await this._recordMempoolSeen(msg);

        // And retiring our own pending record once its transaction is INDEXED
        // is the same kind of observation, so it has to run ahead of the same
        // gates. It sits here rather than in the switch below because the
        // switch is unreachable on a replay: a wallet that was closed when the
        // block landed sees that confirmation only as `catch_up` on its next
        // connect, which is the ordinary path for every send that did not wait
        // inline for confirmation. Dropped there, the record stays at
        // 'broadcast' forever and pendingDeltas keeps subtracting it from
        // spendable balance.
        //
        // The return value is also the "is this ours" answer the notification
        // below needs, so the pending-set lookup happens exactly once.
        let confirmedOwnSend = false;
        if (msg.type === 'NEW_ACTION') confirmedOwnSend = await this._recordConfirmedOwnSend(addr, msg);
        if (epoch !== this._stopEpoch) return;

        // catch_up events are historical replays sent on (re)connect, not a
        // live occurrence, so never notify on them.
        if (msg.catch_up) return;
        if (!settingsReadable) return;
        const data = msg.data || {};

        const flags = (settings && settings.notifications) || {};
        const destinationLabel = addressLabel(addr);

        /** @type {{ kind: string, title: string, body: string } | null} */
        let plan = null;
        let coinpayContext = null;

        switch (msg.type) {
            case 'MEMPOOL_ACTION': {
                // A node is holding a transaction that pays this address, and
                // nothing has validated it yet: the copy says "pending" and
                // nothing stronger (§7). Our own sends were recorded above and
                // are not incoming. Absent flag reads as ON (v2-tolerant,
                // ruling I-35a) so an older settings record is not silent.
                if (!isInboundFor(addr.address, data)) break;
                if (flags.incomingPending === false) break;
                const incoming = transferText(data, addr.address);
                plan = incoming
                    ? { kind: 'incoming-pending', title: `${incoming} pending`, body: `Payment to your ${destinationLabel} address is waiting for confirmation.` }
                    : { kind: 'incoming-pending', title: 'Payment pending', body: `A payment to your ${destinationLabel} address is waiting for confirmation.` };
                break;
            }
            case 'NEW_ACTION': {
                const source = data.source || null;
                if (source && source === addr.address) {
                    // An action we broadcast has been indexed → tx confirmed.
                    // The pending record was already retired above, ahead of
                    // both the replay return and the toggle, because that write
                    // is an observation rather than a notification. All that is
                    // left here is whether to TELL the user.
                    if (!confirmedOwnSend) break; // a stranger's transaction: never notify
                    if (!flags.txConfirmations) break;
                    const sent = transferText(data);
                    plan = sent
                        ? { kind: 'tx-confirmed', title: `${sent} confirmed`, body: `Your ${destinationLabel} transaction is confirmed.` }
                        : { kind: 'tx-confirmed', title: 'Transaction confirmed', body: `Your ${destinationLabel} transaction is confirmed.` };
                } else if (isInboundFor(addr.address, data)) {
                    // An inbound action landed at our address. A MESSAGE is its
                    // own notification kind (gated by its own flag); everything
                    // else is a generic incoming receipt. The action-type string
                    // rides on every live NEW_ACTION event from the explorer.
                    // Until M1.4 the explorer sent no recipient at all, so this
                    // branch never fired; it reads `destinations[]` now.
                    if (data.action === 'MESSAGE') {
                        if (!flags.messages) break;
                        // Privacy (§46.4): no sender, no content, only the chain.
                        plan = { kind: 'incoming-message', title: 'New message', body: `You received a message on ${addr.label}.` };
                    } else {
                        if (!flags.incomingReceipts) break;
                        const received = transferText(data, addr.address);
                        plan = received
                            ? { kind: 'incoming-receipt', title: `${received} received`, body: `Payment arrived at your ${destinationLabel} address.` }
                            : { kind: 'incoming-receipt', title: 'Payment received', body: `A payment arrived at your ${destinationLabel} address.` };
                    }
                }
                break;
            }
            case 'ORDER_MATCH':
            case 'SWAP_MATCH':
                // Swaps and orders live on separate screens (My swaps, My
                // orders), so name the one that matched; both share one toggle.
                if (flags.orderFills) {
                    plan = msg.type === 'SWAP_MATCH'
                        ? { kind: 'order-fill', title: 'Swap matched', body: `Your swap on ${addr.label} was matched.` }
                        : { kind: 'order-fill', title: 'Order matched', body: `Your order on ${addr.label} was matched.` };
                }
                break;
            case 'DISPENSE':
                if (flags.dispenserFills) {
                    plan = { kind: 'dispenser-fill', title: 'Dispenser sale', body: `Someone bought from your dispenser on ${addr.label}.` };
                }
                break;
            case 'COINPAY_REQUIRED':
                // BTCPAY-style obligation. No dedicated v1 toggle; gate under
                // incomingReceipts (it's an inbound-settlement prompt).
                //
                // Only a matched ORDER on a coin pair owes a coin payment. The
                // event reaches both the payer and the payee address, so each
                // side is told its own part; an event naming neither stays neutral.
                if (flags.incomingReceipts) {
                    const role = coinpayRole(data, addr.address);
                    coinpayContext = { role, event: data, chainId: addr.chainId, address: addr.address };
                    switch (role) {
                        case 'payer':
                            plan = { kind: 'coinpay-required', title: 'Payment due for a matched order', body: `One of your orders on ${addr.label} was matched. Send the coin payment before the payment window closes, or the match expires.` };
                            break;
                        case 'payee':
                            plan = { kind: 'coinpay-required', title: 'Order matched, awaiting payment', body: `One of your orders on ${addr.label} was matched. The buyer has until the payment window closes to send the coin payment.` };
                            break;
                        default:
                            plan = { kind: 'coinpay-required', title: 'Coin payment due', body: `An order on ${addr.label} was matched and needs a coin payment before the payment window closes.` };
                            break;
                    }
                }
                break;
            // priceAlerts has no client event source in v1 (no alert-threshold
            // store). See the §46 plan's "deferred" note. The toggle exists but
            // this service never fires it.
            default:
                break;
        }

        if (!plan) return;

        // quiet hours: suppress delivery (not queue/defer - the
        // underlying explorer event isn't replayed) during the user's
        // configured DND window. Checked last, after the per-kind flag,
        // so quiet hours never masks a legitimately-off notification kind
        // in tests/logs.
        if (isWithinQuietHours(settings)) return;

        // A mempool frame has no action index and its `timestamp` is stamped
        // at broadcast, so the transaction hash is the only stable identity it
        // has (I-28); a reconnect replays it with a fresh timestamp otherwise.
        const txHash = data.tx_hash || data.txid ? String(data.tx_hash || data.txid).toLowerCase() : null;
        const ident = msg.type === 'MEMPOOL_ACTION' && txHash
            ? txHash
            : data.action_index != null
                ? String(data.action_index)
                : String(msg.timestamp || this._now());
        if (epoch !== this._stopEpoch) return;
        if (this._isDuplicate(`${plan.kind}:${addr.address}:${ident}`)) return;

        const transactionKey = TX_DEDUP_KINDS.has(plan.kind) && txHash ? `${addr.chainId}:${txHash}` : null;
        if (transactionKey && this._wasAnnounced(transactionKey)) return;

        // Reserve before awaiting the adapter. Address subscriptions can fan
        // out sibling rows concurrently, and every sibling must observe the
        // first delivery as claimed even while its UI/OS surface is pending.
        if (transactionKey) this._markAnnounced(transactionKey);

        let delivered = true;
        try {
            delivered = await this._notify({
                kind: plan.kind,
                title: plan.title,
                body: plan.body,
                data: {
                    chainId: addr.chainId,
                    address: addr.address,
                    type: msg.type,
                    actionIndex: data.action_index != null ? data.action_index : null,
                    txHash,
                },
            });
        } catch (e) {
            this._log.error('NotificationService: notify adapter threw', e);
            delivered = false;
        }
        if (coinpayContext) {
            await this.composeCoinpayReview({ ...plan, data }, coinpayContext);
        }
        // A false return lets an adapter report that permission or host state
        // refused every visible delivery surface.
        if (transactionKey && delivered === false) this._announced.delete(transactionKey);
    }

    /** Whether this (chain, tx_hash) pair was already announced as received within the TTL. */
    _wasAnnounced(key) {
        const exp = this._announced.get(key);
        if (exp == null) return false;
        if (exp > this._now()) return true;
        this._announced.delete(key);
        return false;
    }

    _markAnnounced(key) {
        const now = this._now();
        if (this._announced.size >= ANNOUNCED_CAP) {
            for (const [k, exp] of this._announced) {
                if (exp <= now) this._announced.delete(k);
            }
            // Still full after sweeping: drop the oldest insertion. A missed
            // suppression costs one duplicate toast; unbounded growth costs
            // memory for the life of the session.
            if (this._announced.size >= ANNOUNCED_CAP) {
                this._announced.delete(this._announced.keys().next().value);
            }
        }
        this._announced.set(key, now + ANNOUNCED_TTL_MS);
    }

    /**
     * A MEMPOOL_ACTION frame names a transaction some node is holding. When it
     * is one WE broadcast, that is the first hard evidence the network took it,
     * and it is what promotes the tx-status timeline out of "Broadcast,
     * awaiting network" (§4 M2.2).
     *
     * Requires the pending roster: without it we cannot tell our own send from
     * a stranger's, and stamping a record we do not own is worse than staying
     * quiet. Failure is logged, never thrown, because this rides the same
     * handler as delivery and a storage hiccup must not cost the user a
     * notification.
     *
     * @param {{ data?: any }} msg
     */
    async _recordMempoolSeen(msg) {
        if (!this._onMempoolSeen || !this._getPendingTxids) return;
        const data = msg.data || {};
        const txid = data.tx_hash || data.txid || null;
        if (!txid) return;
        const pending = await this._safePendingTxids();
        if (!pending.has(txid)) return;
        try {
            await this._onMempoolSeen(txid);
        } catch (e) {
            this._log.warn('NotificationService: onMempoolSeen failed', e);
        }
    }

    /**
     * Retire our own PendingTx once its transaction has been indexed.
     *
     * Deliberately mirrors `_recordMempoolSeen`: both are writes that record
     * what the network did with a transaction we sent, and neither may be
     * gated on a notification preference or skipped on a replay.
     *
     * Note the asymmetry with `_recordMempoolSeen`'s guard, which is
     * inherited behavior rather than an oversight: with no `getPendingTxids`
     * dependency wired, a source-matched action is treated as ours, because
     * the frame already arrived on a subscription for this very address.
     *
     * @param {import('./getActiveAddresses.js').ActiveAddress} addr
     * @param {{ data?: any }} msg
     * @returns {Promise<boolean>} whether this frame confirms a send of ours,
     *   which is also the only case a 'tx-confirmed' notification may follow.
     */
    async _recordConfirmedOwnSend(addr, msg) {
        const data = msg.data || {};
        const source = data.source || null;
        if (!source || source !== addr.address) return false;

        const txid = data.tx_hash || data.txid || null;
        let ours = true;
        if (this._getPendingTxids) {
            const pending = await this._safePendingTxids();
            ours = Boolean(txid) && pending.has(txid);
        }
        if (!ours) return false;

        if (txid && this._onTxConfirmed) {
            try { await this._onTxConfirmed(txid); } catch (e) { this._log.warn('NotificationService: onTxConfirmed failed', e); }
        }
        return true;
    }

    async _safePendingTxids() {
        try {
            const s = await this._getPendingTxids();
            return s instanceof Set ? s : new Set(s || []);
        } catch (e) {
            this._log.warn('NotificationService: getPendingTxids failed', e);
            return new Set();
        }
    }

    /** Returns true if this id fired within the dedup window; records it otherwise. */
    _isDuplicate(id) {
        const now = this._now();
        if (this._recent.size > DEDUP_CAP) {
            for (const [k, exp] of this._recent) {
                if (exp <= now) this._recent.delete(k);
            }
        }
        const exp = this._recent.get(id);
        if (exp && exp > now) return true;
        this._recent.set(id, now + DEDUP_TTL_MS);
        return false;
    }
}
