// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// DeadlineWatcher (PC-45): tells the user before one of their own open
// commitments runs out of time. Covers the four things that expire on a
// deadline the user set themselves:
//
//   - orders they placed          (ORDER  EXPIRATION)
//   - swaps they offered          (SWAP   EXPIRATION)
//   - dispensers they run         (DISPENSER EXPIRATION)
//   - polls they created or voted in (VOTE END_BLOCK)
//
// Deliberately NOT covered: COINPAY obligation countdowns belong to PC-15's
// obligations centre and unstake-cooldown maturity to PC-47's dashboards.
// Both already own a timer over the same data, and a second watcher would
// notify twice for one deadline. This watcher deep-links to those surfaces
// instead (see the `route` field on each notification's data).
//
// TWO CLOCKS, AND THEY ARE NOT INTERCHANGEABLE. Orders, swaps and dispensers
// carry EXPIRATION as a UNIX TIMESTAMP the indexer compares against the block
// time (see PC-17/PC-18/PC-20, which fixed exactly this by emitting future
// timestamps rather than block counts). A poll's END_BLOCK is a bare BLOCK
// HEIGHT with no wall-clock component. So a tick reads both the chain's tip
// height and its tip block time, compares each deadline against the matching
// clock, and converts the one warning window into blocks at the chain's
// measured pace, or the coin's target block interval when no loaded row can
// measure it. Comparing timestamps against the LOCAL clock
// would drift from the chain the indexer actually settles against, so the
// chain's own block time is the reference here as it is in PC-42.
//
// NO BASELINE TICK, unlike GovernancePollWatcher. That watcher silences its
// first tick so a fresh unlock doesn't replay every long-running poll. Here
// the opposite is right: an order that expires in an hour is the single most
// useful thing to say the moment the wallet opens, and baselining would
// suppress precisely the urgent case. The burst is bounded instead (see
// MAX_NOTIFICATIONS_PER_TICK): past the cap the watcher sends one summary
// rather than a wall of notifications.
//
// Notify-once semantics: keyed `chainId:kind:actionIndex`, pruned when an item
// stops being open, so a re-listed deadline can announce again. A poll's key is
// kept instead: a poll is never re-listed, and a pace change can move an open one
// out of the window and back.
//
// Privacy (§46.4): every notification names only the user's own actions, which
// are public on-chain data. What it reveals to the local OS notification
// centre is that this wallet controls them, the same exposure as the existing
// order-fill notifications.

import {
    blockTimestampMs,
    recentBlockSeconds,
    targetBlockSecondsForCoin,
} from '../shared/utils/blockDateEstimate.js';
import {
    EXPLORER_BACKGROUND_REQUEST,
    explorerReadOnce,
} from '../sdk/explorerRateLimit.js';
import { taggedLogger } from './taggedLogger.js';
import { withAlertInbox } from './notificationInbox.js';
import { ActiveAddressPoll, isVaultLockedError } from './activeAddressPoll.js';

// 15 min: BTC blocks are 10 min apart and the warning window is 24 h, so a slower beat loses nothing.
const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;
const INITIAL_POLL_DELAY_MS = 8 * 1000;
const READ_CONCURRENCY = 4;
/** How far ahead a deadline counts as "approaching". */
const DEFAULT_WINDOW_SECONDS = 24 * 60 * 60;
const SEEN_CAP_PER_CHAIN = 500;
/** Past this many in one tick, send one summary instead. */
const MAX_NOTIFICATIONS_PER_TICK = 5;

/** Deep-link targets the shells route on. */
const ROUTE_BY_KIND = {
    order: 'my-orders',
    swap: 'my-swaps',
    dispenser: 'dispenser-detail',
    poll: 'poll-detail',
};

const LABEL_BY_KIND = {
    order: 'order',
    swap: 'swap',
    dispenser: 'dispenser',
    poll: 'poll',
};

export class DeadlineWatcher {
    /**
     * @param {Object} deps
     * @param {() => Promise<import('./getActiveAddresses.js').ActiveAddress[]>} deps.getActiveAddresses
     * @param {(chainId: string) => import('../sdk/SDKRegistry.js').XChainSDKLike} deps.getSdkForChain
     * @param {() => Promise<import('../schemas/settings.js').Settings>} deps.getSettings
     * @param {(n: { kind: string, title: string, body: string, data?: object }) => (void | boolean | Promise<void | boolean>)} deps.notify
     * @param {(chainId: string) => (string | null)} [deps.coinForChain]  chain -> coin, for the block-interval conversion
     * @param {() => Promise<object | null>} [deps.loadSeen]
     * @param {(seen: object) => (void | Promise<void>)} [deps.saveSeen]
     * @param {number} [deps.intervalMs]
     * @param {number} [deps.windowSeconds]  how far ahead counts as approaching
     * @param {{ debug: Function, warn: Function, error: Function }} [deps.logger]
     */
    constructor({
        getActiveAddresses,
        getSdkForChain,
        getSettings,
        notify,
        recordAlert,
        coinForChain,
        loadSeen,
        saveSeen,
        intervalMs,
        windowSeconds,
        logger,
    } = {}) {
        if (typeof getActiveAddresses !== 'function') throw new Error('DeadlineWatcher: getActiveAddresses is required');
        if (typeof getSdkForChain !== 'function') throw new Error('DeadlineWatcher: getSdkForChain is required');
        if (typeof getSettings !== 'function') throw new Error('DeadlineWatcher: getSettings is required');
        if (typeof notify !== 'function') throw new Error('DeadlineWatcher: notify is required');

        this._getActiveAddresses = getActiveAddresses;
        this._getSdkForChain = getSdkForChain;
        this._getSettings = getSettings;
        this._notify = withAlertInbox(notify, { recordAlert });
        this._coinForChain = typeof coinForChain === 'function' ? coinForChain : defaultCoinForChain;
        this._loadSeen = typeof loadSeen === 'function' ? loadSeen : null;
        this._saveSeen = typeof saveSeen === 'function' ? saveSeen : null;
        this._intervalMs = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : DEFAULT_INTERVAL_MS;
        this._windowSeconds = Number.isFinite(windowSeconds) && windowSeconds > 0
            ? windowSeconds : DEFAULT_WINDOW_SECONDS;
        this._log = taggedLogger(logger, 'deadline');
        this._addressPoll = new ActiveAddressPoll({
            getActiveAddresses: this._getActiveAddresses,
            intervalMs: this._intervalMs,
            logger: this._log,
            owner: 'DeadlineWatcher',
        });

        this._timer = null;
        this._initialTimer = null;
        this._started = false;
        this._ticking = false;
        // Bumped by stop() so a tick still awaiting the network delivers nothing after a lock.
        this._generation = 0;
        /** @type {Map<string, Set<string>>} chainId -> announced `kind:actionIndex` keys */
        this._seen = new Map();
        this._seenLoaded = false;
        this._seenDirty = false;
    }

    /** Begin polling after the cold-open window, then every intervalMs. Idempotent. */
    start() {
        if (this._started) return this;
        this._started = true;
        this._timer = setInterval(() => {
            this.pollOnce().catch((e) => this._log.error('DeadlineWatcher: poll failed', e));
        }, this._intervalMs);
        if (typeof this._timer?.unref === 'function') this._timer.unref();
        if (this._intervalMs > INITIAL_POLL_DELAY_MS) {
            this._initialTimer = setTimeout(() => {
                this._initialTimer = null;
                this.pollOnce().catch((e) => this._log.error('DeadlineWatcher: initial poll failed', e));
            }, INITIAL_POLL_DELAY_MS);
            if (typeof this._initialTimer?.unref === 'function') this._initialTimer.unref();
        }
        return this;
    }

    _clearPollingTimers() {
        if (this._initialTimer) clearTimeout(this._initialTimer);
        if (this._timer) clearInterval(this._timer);
        this._initialTimer = null;
        this._timer = null;
    }

    /** Stop polling and clear session state. */
    stop() {
        this._generation += 1;
        this._started = false;
        this._clearPollingTimers();
        this._seen.clear();
        this._seenLoaded = false;
        this._seenDirty = false;
        this._addressPoll.reset();
    }

    /**
     * One poll cycle. Public so shells/tests can drive it deterministically.
     * Makes no network call while the feature toggle is off.
     */
    async pollOnce() {
        if (this._ticking) return;
        this._ticking = true;
        const generation = this._generation;
        try {
            let settings;
            try {
                settings = await this._getSettings();
            } catch (e) {
                if (isVaultLockedError(e)) {
                    this._addressPoll.reset();
                    return;
                }
                this._log.error('DeadlineWatcher: getSettings failed', e);
                return;
            }
            // Default ON when absent (v2-tolerant, same posture as governancePolls).
            const featureOn = !settings || !settings.notifications
                || settings.notifications.deadlines !== false;
            if (!featureOn) return;

            const addresses = await this._addressPoll.read();
            if (!addresses || addresses.length === 0) return;

            if (!this._seenLoaded) {
                this._seenLoaded = true;
                if (this._loadSeen) {
                    try {
                        const stored = await this._loadSeen();
                        if (stored && typeof stored === 'object') {
                            for (const [chainId, ids] of Object.entries(stored)) {
                                if (Array.isArray(ids)) this._seen.set(chainId, new Set(ids.map(String)));
                            }
                        }
                    } catch (e) {
                        this._log.warn('DeadlineWatcher: loadSeen failed (starting fresh)', e);
                    }
                }
            }

            const byChain = new Map();
            for (const a of addresses) {
                if (!a || !a.chainId || !a.address) continue;
                if (!byChain.has(a.chainId)) byChain.set(a.chainId, { label: a.label || a.chainId, addrs: [] });
                byChain.get(a.chainId).addrs.push(a.address);
            }

            let changed = false;
            for (const [chainId, { label, addrs }] of byChain.entries()) {
                try {
                    changed = (await this._tickChain(chainId, label, addrs)) || changed;
                } catch (e) {
                    this._log.warn(`DeadlineWatcher: chain ${chainId} tick failed`, e);
                }
            }
            // A lock cleared the seen-state; saving it would erase the stored one.
            if (generation !== this._generation) return;
            if (changed && this._saveSeen) this._seenDirty = true;
            if (this._seenDirty && this._saveSeen) {
                try {
                    const out = {};
                    for (const [chainId, ids] of this._seen.entries()) out[chainId] = Array.from(ids);
                    await this._saveSeen(out);
                    this._seenDirty = false;
                } catch (e) {
                    this._log.warn('DeadlineWatcher: saveSeen failed', e);
                }
            }
        } finally {
            this._ticking = false;
        }
    }

    /**
     * One chain's cycle. Returns true when the seen-set changed.
     */
    async _tickChain(chainId, chainLabel, addrs) {
        const generation = this._generation;
        const sdk = this._getSdkForChain(chainId);
        if (!sdk) return false;

        // Both clocks, from ONE status read. Without a usable block time no
        // timestamp deadline can be judged, and without a height no poll
        // deadline can be; each half degrades independently.
        const clocks = await this._readClocks(sdk);

        const market = await this._collectMarketDeadlines(sdk, addrs, clocks.blockTime);
        const polls = await this._collectPollDeadlines(sdk, chainId, addrs, clocks, market.rows);
        const due = [...market.due, ...polls.due];

        const seen = this._seen.get(chainId) || new Set();
        // Prune: a key whose item is no longer open (or no longer near) may
        // announce again if the user re-lists it. A poll warns only once.
        const liveKeys = new Set(due.map((d) => d.key));
        let changed = false;
        for (const key of seen) {
            if (!liveKeys.has(key) && !key.startsWith('poll:')) { seen.delete(key); changed = true; }
        }

        // Keep the soonest deadlines when the seen set is nearly full, and
        // offer only as many as it can still record: an untracked overflow
        // would look fresh and notify again every cycle. An entry is marked
        // seen only once its notification is delivered, so a failed delivery
        // retries on the next tick.
        const unseen = due
            .filter((d) => !seen.has(d.key))
            .sort((a, b) => a.remaining - b.remaining);
        // Drop the oldest closed polls only when new deadlines need their room.
        let excess = seen.size + unseen.length - SEEN_CAP_PER_CHAIN;
        for (const key of polls.openKeys ? seen : []) {
            if (excess <= 0) break;
            if (!key.startsWith('poll:') || polls.openKeys.has(key)) continue;
            seen.delete(key);
            excess -= 1;
            changed = true;
        }
        const fresh = unseen.slice(0, Math.max(0, SEEN_CAP_PER_CHAIN - seen.size));
        this._seen.set(chainId, seen);
        if (fresh.length === 0) return changed;

        if (generation !== this._generation) return changed;
        if (fresh.length > MAX_NOTIFICATIONS_PER_TICK) {
            const delivered = await this._safeNotify({
                kind: 'deadline-summary',
                title: `${fresh.length} deadlines approaching`,
                body: `${fresh.length} items on ${chainLabel} expire or close within ${describeWindow(this._windowSeconds)}. Your ${LABEL_BY_KIND[fresh[0].kind]} is first, ${fresh[0].remainingText}.`,
                data: { chainId, count: fresh.length, kinds: fresh.map((d) => d.kind) },
            });
            if (delivered) {
                for (const d of fresh) {
                    if (seen.size >= SEEN_CAP_PER_CHAIN) break;
                    seen.add(d.key);
                    changed = true;
                }
            }
            return changed;
        }

        for (const d of fresh) {
            if (generation !== this._generation) return changed;
            if (seen.size >= SEEN_CAP_PER_CHAIN) break;
            const delivered = await this._safeNotify({
                kind: 'deadline',
                title: `${LABEL_BY_KIND[d.kind][0].toUpperCase()}${LABEL_BY_KIND[d.kind].slice(1)} ${d.kind === 'poll' ? 'closes soon' : 'expires soon'}`,
                body: d.body(chainLabel),
                data: {
                    chainId,
                    kind: d.kind,
                    actionIndex: d.actionIndex,
                    route: ROUTE_BY_KIND[d.kind],
                    ...(d.expiration != null ? { expiration: d.expiration } : {}),
                    ...(d.endBlock != null ? { endBlock: d.endBlock } : {}),
                },
            });
            if (delivered) {
                seen.add(d.key);
                changed = true;
            }
        }
        return changed;
    }

    /** Tip height + tip block time from one /status read; nulls on any gap. */
    async _readClocks(sdk) {
        if (typeof sdk.getStatus !== 'function') return { blockTime: null, height: null };
        let status;
        try {
            status = await explorerReadOnce(
                sdk,
                '/status',
                () => sdk.getStatus({ noRetry: true, ...EXPLORER_BACKGROUND_REQUEST }),
                EXPLORER_BACKGROUND_REQUEST,
            );
        } catch (e) {
            this._log.warn('DeadlineWatcher: getStatus failed', e);
            return { blockTime: null, height: null };
        }
        const coin = typeof sdk.explorer?.coin === 'string' ? sdk.explorer.coin : null;
        if (!coin || !status || typeof status !== 'object') return { blockTime: null, height: null };
        const blockTime = pickNumber(status.last_block_time, coin);
        // chain_tip is the node's height; last_block is what the indexer has
        // processed. A poll closes on CHAIN height, so prefer chain_tip.
        const indexedHeight = pickNumber(status.last_block, coin);
        const height = pickNumber(status.chain_tip, coin) ?? indexedHeight;
        // Pair the block time with its own height: an indexer can trail chain_tip.
        return { blockTime, height, blockTimeHeight: indexedHeight ?? height };
    }

    /**
     * Orders, swaps and dispensers: EXPIRATION is a Unix timestamp, compared
     * against the chain's tip block time. Returns the listed rows as well, so
     * the poll lane can measure the chain's pace without another read.
     */
    async _collectMarketDeadlines(sdk, addrs, blockTime) {
        if (!Number.isFinite(blockTime)) return { due: [], rows: [] };
        const lanes = [
            { kind: 'order', method: 'getOrders', type: 'address' },
            { kind: 'swap', method: 'getSwaps', type: 'address' },
            // A dispenser's deadline is the operator's problem, so query the
            // source (who runs it), not the address it pays out to.
            { kind: 'dispenser', method: 'getDispensers', type: 'source' },
        ];
        const tasks = addrs.flatMap((address) => lanes
            .filter((lane) => typeof sdk[lane.method] === 'function')
            .map((lane) => ({ address, lane })));
        const listings = await mapWithConcurrency(tasks, READ_CONCURRENCY, async ({ address, lane }) => {
            try {
                const raw = await sdk[lane.method](address, lane.type, {
                    noRetry: true,
                    ...EXPLORER_BACKGROUND_REQUEST,
                });
                return normalizeRows(raw).map((row) => ({ lane, row }));
            } catch (e) {
                this._log.warn(`DeadlineWatcher: ${lane.method} failed`, e);
                return [];
            }
        });
        const listedRows = listings.flat();
        const hydratedRows = await mapWithConcurrency(listedRows, READ_CONCURRENCY, async ({ lane, row }) => ({
            lane,
            row: lane.kind === 'dispenser' ? await hydrateDispenserDeadline(sdk, row) : row,
        }));
        const out = [];
        for (const { lane, row } of hydratedRows) {
            if (!isOpenRow(row)) continue;
            const expiration = toNumber(row.state?.expiration ?? row.expiration);
            // 0 / absent means "never expires" in every one of these
            // three actions, so it is not a deadline at all.
            if (!Number.isFinite(expiration) || expiration <= 0) continue;
            const remaining = expiration - blockTime;
            if (remaining <= 0 || remaining > this._windowSeconds) continue;
            const actionIndex = String(row.action_index ?? '');
            if (!actionIndex) continue;
            const remainingText = `in ${describeWindow(remaining)}`;
            out.push({
                kind: lane.kind,
                actionIndex,
                key: `${lane.kind}:${actionIndex}`,
                remaining,
                remainingText,
                expiration,
                endBlock: null,
                body: (chainLabel) =>
                    `Your ${LABEL_BY_KIND[lane.kind]} #${actionIndex} on ${chainLabel} expires ${remainingText}.`,
            });
        }
        return { due: dedupeByKey(out), rows: listedRows.map(({ row }) => row) };
    }

    /**
     * Polls the user created or voted in: END_BLOCK is a block height, so the
     * warning window is converted to blocks at the chain's measured pace.
     * One global open-poll query per chain (as GovernancePollWatcher does),
     * intersected locally with the user's own creations and ballots - the
     * wallet never tells the explorer which polls it cares about.
     * `openKeys` names every poll listed as open, or is null when none was read.
     */
    async _collectPollDeadlines(sdk, chainId, addrs, { blockTime, height, blockTimeHeight }, marketRows) {
        const none = { due: [], openKeys: null };
        if (!Number.isFinite(height)) return none;
        if (typeof sdk.getPolls !== 'function') return none;

        let openRaw;
        try {
            openRaw = await sdk.getPolls('open', 'status', {
                noRetry: true,
                ...EXPLORER_BACKGROUND_REQUEST,
            });
        } catch (e) {
            this._log.warn('DeadlineWatcher: getPolls failed', e);
            return none;
        }
        const open = normalizeRows(openRaw);
        const openKeys = new Set(open.map((p) => `poll:${p.action_index ?? ''}`));
        if (open.length === 0) return { due: [], openKeys };

        // Measure on the chain's own clock from every row this tick already loaded.
        const targetSeconds = targetBlockSecondsForCoin(this._coinForChain(chainId));
        const tipMs = blockTimestampMs(blockTime);
        const blockSeconds = tipMs === null ? targetSeconds : recentBlockSeconds({
            rows: [...open, ...marketRows], height: blockTimeHeight, now: tipMs, fallback: targetSeconds,
        });
        if (!blockSeconds) return { due: [], openKeys };
        const windowBlocks = Math.max(1, Math.round(this._windowSeconds / blockSeconds));

        const mine = new Set(addrs.map(String));
        // Ballots cast: the poll index the vote points at.
        const votedIn = new Set();
        if (typeof sdk.getVotes === 'function') {
            const votes = await mapWithConcurrency(addrs, READ_CONCURRENCY, async (address) => {
                try {
                    return normalizeRows(await sdk.getVotes(address, 'address', {
                        noRetry: true,
                        ...EXPLORER_BACKGROUND_REQUEST,
                    }));
                } catch (e) {
                    this._log.warn('DeadlineWatcher: getVotes failed', e);
                    return [];
                }
            });
            for (const rows of votes) {
                for (const v of rows) {
                    const ref = v?.poll_action_index ?? v?.poll_index ?? v?.poll_ref;
                    if (ref != null) votedIn.add(String(ref));
                }
            }
        }

        const out = [];
        for (const p of open) {
            const actionIndex = String(p.action_index ?? '');
            if (!actionIndex) continue;
            const involved = mine.has(String(p.source)) || votedIn.has(actionIndex);
            if (!involved) continue;
            const endBlock = toNumber(p.end_block);
            if (!Number.isFinite(endBlock)) continue;
            const remainingBlocks = endBlock - height;
            if (remainingBlocks <= 0 || remainingBlocks > windowBlocks) continue;
            const role = mine.has(String(p.source)) ? 'you created' : 'you voted in';
            const remainingText = `in about ${remainingBlocks} block${remainingBlocks === 1 ? '' : 's'}`;
            out.push({
                kind: 'poll',
                actionIndex,
                key: `poll:${actionIndex}`,
                // Ranked against the other lanes in seconds, so a poll and an
                // order can be ordered by real urgency rather than by unit.
                remaining: remainingBlocks * blockSeconds,
                remainingText,
                expiration: null,
                endBlock,
                body: (chainLabel) =>
                    `The ${p.tick || ''} poll ${role} on ${chainLabel} closes ${remainingText} (block ${endBlock}).`.replace(/\s+/g, ' '),
            });
        }
        return { due: dedupeByKey(out), openKeys };
    }

    async _safeNotify(n) {
        try {
            return await this._notify(n) !== false;
        } catch (e) {
            this._log.error('DeadlineWatcher: notify failed', e);
            return false;
        }
    }
}

/** `${coin}` key lookup on a /status map, e.g. last_block_time.RBTC. */
function pickNumber(map, coin) {
    if (!map || typeof map !== 'object') return null;
    const v = map[coin];
    if (v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function toNumber(v) {
    if (v == null || v === '') return NaN;
    return Number(v);
}

/** Only a still-open item has a deadline worth announcing. */
function isOpenRow(row) {
    if (!row) return false;
    // `status` is the action's validity; `*_status` is the lifecycle state.
    if (row.status != null && String(row.status) !== 'valid') return false;
    const lifecycle = row.state?.status ?? row.current_status
        ?? row.order_status ?? row.swap_status ?? row.dispenser_status ?? null;
    if (lifecycle != null && String(lifecycle) !== 'open') return false;
    return true;
}

/** Read the live dispenser expiration and status from action detail. */
async function hydrateDispenserDeadline(sdk, row) {
    const actionIndex = row?.action_index;
    if (actionIndex == null || typeof sdk?.getAction !== 'function') return row;
    try {
        const response = await explorerReadOnce(
            sdk,
            `/action/${encodeURIComponent(String(actionIndex))}`,
            () => sdk.getAction(String(actionIndex)),
            EXPLORER_BACKGROUND_REQUEST,
        );
        const detail = response?.data && typeof response.data === 'object'
            ? response.data
            : response;
        if (!detail || typeof detail !== 'object') return row;
        return { ...row, ...detail, state: detail.state || row.state };
    } catch {
        return row;
    }
}

function dedupeByKey(rows) {
    const byKey = new Map();
    for (const r of rows) if (!byKey.has(r.key)) byKey.set(r.key, r);
    return Array.from(byKey.values());
}

async function mapWithConcurrency(items, concurrency, task) {
    const results = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const index = next;
            next += 1;
            results[index] = await task(items[index], index);
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
    return results;
}

/** Plain-language duration: "3 days", "5 hours", "20 minutes". */
export function describeWindow(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const day = 86400;
    const hour = 3600;
    const minute = 60;
    if (s >= day) {
        const d = Math.round(s / day);
        return `${d} day${d === 1 ? '' : 's'}`;
    }
    if (s >= hour) {
        const h = Math.round(s / hour);
        return `${h} hour${h === 1 ? '' : 's'}`;
    }
    if (s >= minute) {
        const m = Math.round(s / minute);
        return `${m} minute${m === 1 ? '' : 's'}`;
    }
    return `${s} second${s === 1 ? '' : 's'}`;
}

/** chainId -> coin, for builds that don't inject a registry lookup. */
function defaultCoinForChain(chainId) {
    if (typeof chainId !== 'string') return null;
    const coin = chainId.split('-')[0];
    return coin || null;
}

// Accept a bare array, `{ data: [...] }`, or `{ tokens: [...] }` payload.
function normalizeRows(raw) {
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw?.data)) return raw.data;
    if (Array.isArray(raw?.tokens)) return raw.tokens;
    return [];
}
