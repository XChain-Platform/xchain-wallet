// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// PriceAlertWatcher: §46 price-alert delivery. The sibling of
// NotificationService: where that one is WebSocket-event-driven (the
// explorer pushes on-chain events), price has no WS channel. The only
// source is the CoinGecko-backed price oracle (an HTTP fetch). So this
// watcher *polls*: every `intervalMs` it reads the user's armed alerts,
// fetches the current native-coin price, and fires a notification (via the
// same injected `notify` adapter the NotificationService uses) when a
// threshold is crossed. One-shot: a fired alert is marked `triggered` so it
// never re-fires until the user re-arms it.
//
// PRIVACY: this is the wallet's only opt-out telemetry (see
// flows/priceOracle.js). A background poll is *new recurring* network
// exposure, so the watcher is hard-gated and makes ZERO network calls
// unless ALL of these hold each tick:
//   1. settings.privacy.priceDataEnabled !== false  (the telemetry opt-out)
//   2. settings.notifications.priceAlerts            (the feature toggle)
//   3. at least one armed alert exists               (nothing to watch)
//   4. the alert belongs to the active network        (the network filter)
// With no armed alerts it never touches the network; an idle user with the
// toggle on but no alerts set leaks nothing.

import { isWithinQuietHours } from './quietHours.js';
import { taggedLogger } from './taggedLogger.js';
import { withAlertInbox } from './notificationInbox.js';

// Align with priceOracle's SPOT_TTL_MS so a poll usually hits the oracle's
// in-memory cache rather than issuing a fresh CoinGecko request.
const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
const INITIAL_POLL_DELAY_MS = 8 * 1000;
const FIRED_CAP = 500;
const MAX_PRICE_AGE_MS = 5 * 60 * 1000;
const NETWORK_NAMES = new Set(['mainnet', 'testnet', 'regtest']);

function isOnActiveNetwork(chainId, activeNetwork) {
    if (!activeNetwork || typeof chainId !== 'string') return true;
    const network = chainId.split('-').pop();
    return !NETWORK_NAMES.has(network) || network === activeNetwork;
}

export class PriceAlertWatcher {
    /**
     * @param {Object} deps
     * @param {(opts: { chainIds: string[], fiatCurrency: string }) => Promise<{ prices?: Record<string, { priceFiat: number|null, fetchedAt?: number }|null>, disabled?: boolean, error?: string }>} deps.getNativePrices
     *   the price source (typically a priceOracle.getNativePrices wrapper)
     * @param {(opts: { items: Array<{ chainId: string, tick: string }>, fiatCurrency: string }) => Promise<{ prices: Record<string, { priceFiat: number|null, fetchedAt?: number }|null> }>} [deps.getTokenPrices]
     *   optional per-token price source; token alerts remain armed when absent
     * @param {() => Promise<import('../schemas/priceAlert.js').PriceAlert[]>} deps.listArmedAlerts
     *   the user's alerts; the watcher filters to status === 'armed'
     * @param {() => Promise<import('../schemas/settings.js').Settings>} deps.getSettings
     *   read live Settings each tick so toggling a flag off takes effect immediately
     * @param {(n: { kind: string, title: string, body: string, data?: object }) => (void | boolean | Promise<void | boolean>)} deps.notify
     *   the shell-specific delivery adapter (shared with NotificationService); false means delivery was unavailable
     * @param {(id: string, terms?: string) => (void | Promise<void>)} deps.markTriggered
     *   disarm an alert after it fires (one-shot); `terms` is the alertTerms() key it fired under, so an edited alert stays armed
     * @param {() => Promise<string[] | Set<string>>} [deps.loadFired]
     *   restore delivered alerts whose triggered-state write still needs retrying
     * @param {(ids: string[]) => (void | Promise<void>)} [deps.saveFired]
     *   persist delivered alert ids across a worker restart
     * @param {number} [deps.intervalMs]  poll cadence; defaults to 5 min
     * @param {() => number} [deps.now]   injectable clock; defaults to Date.now
     * @param {{ debug: Function, warn: Function, error: Function }} [deps.logger]
     */
    constructor({
        getNativePrices,
        getTokenPrices,
        listArmedAlerts,
        getSettings,
        notify,
        recordAlert,
        markTriggered,
        loadFired,
        saveFired,
        intervalMs,
        now,
        logger,
    } = {}) {
        if (typeof getNativePrices !== 'function') throw new Error('PriceAlertWatcher: getNativePrices is required');
        if (typeof listArmedAlerts !== 'function') throw new Error('PriceAlertWatcher: listArmedAlerts is required');
        if (typeof getSettings !== 'function') throw new Error('PriceAlertWatcher: getSettings is required');
        if (typeof notify !== 'function') throw new Error('PriceAlertWatcher: notify is required');
        if (typeof markTriggered !== 'function') throw new Error('PriceAlertWatcher: markTriggered is required');

        this._getNativePrices = getNativePrices;
        this._getTokenPrices = typeof getTokenPrices === 'function' ? getTokenPrices : null;
        this._listArmedAlerts = listArmedAlerts;
        this._getSettings = getSettings;
        this._notify = withAlertInbox(notify, { recordAlert, now });
        this._markTriggered = markTriggered;
        this._loadFired = typeof loadFired === 'function' ? loadFired : null;
        this._saveFired = typeof saveFired === 'function' ? saveFired : null;
        this._intervalMs = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : DEFAULT_INTERVAL_MS;
        this._now = typeof now === 'function' ? now : () => Date.now();
        this._log = taggedLogger(logger, 'price-alert');

        this._timer = null;
        this._initialTimer = null;
        this._started = false;
        /** @type {Set<string>} alert ids fired this session (guards re-fire before markTriggered persists) */
        this._fired = new Set();
        /** @type {Set<string>} delivered ids whose triggered-state write has not completed */
        this._pendingTriggered = new Set();
        /** @type {Map<string, string>} terms each delivered alert fired under */
        this._firedTerms = new Map();
        /** @type {Map<string, number>} when each delivered alert's triggered write landed */
        this._settledAt = new Map();
        this._firedLoaded = false;
        this._firedDirty = false;
        this._ticking = false;
        this._generation = 0;
    }

    /** Begin polling after the cold-open window, then every intervalMs. Idempotent. */
    start() {
        if (this._started) return this;
        this._started = true;
        this._timer = setInterval(() => {
            this.pollOnce().catch((e) => this._log.error('PriceAlertWatcher: poll failed', e));
        }, this._intervalMs);
        if (typeof this._timer?.unref === 'function') this._timer.unref();
        if (this._intervalMs > INITIAL_POLL_DELAY_MS) {
            this._initialTimer = setTimeout(() => {
                this._initialTimer = null;
                this.pollOnce().catch((e) => this._log.error('PriceAlertWatcher: initial poll failed', e));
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
        // A poll still awaiting the vault or the oracle must not deliver after a lock.
        this._generation += 1;
        this._started = false;
        this._clearPollingTimers();
        this._fired.clear();
        this._pendingTriggered.clear();
        this._firedTerms.clear();
        this._settledAt.clear();
        this._firedLoaded = false;
        this._firedDirty = false;
    }

    /**
     * One poll cycle. Public so shells/tests can drive it deterministically.
     * Makes no network call unless the three privacy gates all pass.
     */
    async pollOnce() {
        if (this._ticking) return; // never overlap ticks
        this._ticking = true;
        const generation = this._generation;
        try {
            let settings;
            try {
                settings = await this._getSettings();
            } catch (e) {
                this._log.error('PriceAlertWatcher: getSettings failed', e);
                return;
            }
            // Gate 1 + 2: telemetry opt-out and feature toggle.
            const privacyOk = !settings || !settings.privacy || settings.privacy.priceDataEnabled !== false;
            const featureOn = Boolean(settings && settings.notifications && settings.notifications.priceAlerts);
            if (!privacyOk || !featureOn) return;

            // Gates 3 + 4: nothing armed on the active network → no request.
            let armed;
            try {
                armed = (await this._listArmedAlerts()) || [];
            } catch (e) {
                this._log.error('PriceAlertWatcher: listArmedAlerts failed', e);
                return;
            }
            if (generation !== this._generation) return;
            armed = armed.filter((a) => a && a.status === 'armed');
            await this._restoreFired();
            const armedIds = new Set(armed.map((a) => a.id));
            for (const id of this._pendingTriggered) {
                if (armedIds.has(id)) continue;
                this._pendingTriggered.delete(id);
                this._fired.delete(id);
                this._firedDirty = true;
            }
            // Drops the in-memory guard only once the store shows the alert left
            // 'armed', so a re-armed alert with the same id can fire again while
            // a store that lags cannot deliver it twice.
            // A store that still lists the alert as armed half a poll interval after
            // the triggered write has been re-armed, so it can fire again.
            for (const id of this._fired) {
                if (this._pendingTriggered.has(id)) continue;
                const settledAt = this._settledAt.get(id);
                const reArmed = settledAt !== undefined && this._now() - settledAt >= this._intervalMs / 2;
                if (!armedIds.has(id) || reArmed) {
                    this._fired.delete(id);
                    this._firedTerms.delete(id);
                    this._settledAt.delete(id);
                }
            }
            armed = armed.filter((a) => isOnActiveNetwork(a.chainId, settings?.activeNetwork));
            for (const alert of armed) {
                if (!this._pendingTriggered.has(alert.id)) continue;
                const firedTerms = this._firedTerms.get(alert.id);
                if (firedTerms !== undefined && firedTerms !== alertTerms(alert)) {
                    // Edited after delivery: the edit re-armed it under new terms.
                    this._pendingTriggered.delete(alert.id);
                    this._fired.delete(alert.id);
                    this._firedTerms.delete(alert.id);
                    this._firedDirty = true;
                    continue;
                }
                if (await this._persistTriggered(alert.id, firedTerms)) {
                    this._pendingTriggered.delete(alert.id);
                    this._settle(alert.id);
                    this._firedDirty = true;
                }
            }
            await this._persistFired();
            armed = armed.filter((a) => !this._fired.has(a.id));
            if (armed.length === 0) return;

            // Group by fiat currency (one oracle call per currency; almost
            // always just one). Within a currency, fetch the distinct chains.
            const byCurrency = new Map();
            for (const a of armed) {
                const cur = String(a.fiatCurrency || 'usd').toLowerCase();
                if (!byCurrency.has(cur)) byCurrency.set(cur, []);
                byCurrency.get(cur).push(a);
            }

            for (const [fiatCurrency, alerts] of byCurrency.entries()) {
                const nativeAlerts = alerts.filter((a) => a.tick == null);
                const tokenAlerts = alerts.filter((a) => a.tick != null);
                let nativeResult = null;
                let tokenResult = null;

                if (nativeAlerts.length > 0) {
                    const chainIds = Array.from(new Set(nativeAlerts.map((a) => a.chainId)));
                    try {
                        nativeResult = await this._getNativePrices({ chainIds, fiatCurrency });
                    } catch (e) {
                        this._log.error('PriceAlertWatcher: getNativePrices failed', e);
                    }
                }
                if (generation !== this._generation) return;

                if (tokenAlerts.length > 0 && this._getTokenPrices) {
                    const items = Array.from(new Map(tokenAlerts.map((a) => {
                        const tick = normalizeTick(a.tick);
                        return [`${a.chainId}::${tick}`, { chainId: a.chainId, tick }];
                    })).values());
                    try {
                        tokenResult = await this._getTokenPrices({ items, fiatCurrency });
                    } catch (e) {
                        this._log.error('PriceAlertWatcher: getTokenPrices failed', e);
                    }
                }
                if (generation !== this._generation) return;

                // The price fetch can outlast an edit, so only alerts whose terms
                // still match the store are judged against the fetched price.
                const current = await this._currentTerms();
                if (!current || generation !== this._generation) return;

                for (const alert of alerts) {
                    // A lock during an earlier delivery must not let later alerts out.
                    if (generation !== this._generation) return;
                    if (current.get(alert.id) !== alertTerms(alert)) continue;
                    const result = alert.tick == null ? nativeResult : tokenResult;
                    if (!result || result.disabled || result.error || !result.prices) continue;
                    const priceKey = alert.tick == null
                        ? alert.chainId
                        : `${alert.chainId}::${normalizeTick(alert.tick)}`;
                    const entry = result.prices[priceKey];
                    const price = this._isFreshPrice(entry)
                        ? entry.priceFiat
                        : null;
                    if (price == null) continue; // no price data for this chain (testnet/regtest/unmapped)
                    if (!this._isSatisfied(alert, price)) continue;
                    await this._fire(alert, price, settings);
                }
            }
        } finally {
            this._ticking = false;
        }
    }

    /** @returns {Promise<Map<string, string> | null>} id → terms of every alert still armed */
    async _currentTerms() {
        try {
            const rows = (await this._listArmedAlerts()) || [];
            return new Map(rows.filter((a) => a && a.status === 'armed').map((a) => [a.id, alertTerms(a)]));
        } catch (e) {
            this._log.error('PriceAlertWatcher: listArmedAlerts failed', e);
            return null;
        }
    }

    /** @param {import('../schemas/priceAlert.js').PriceAlert} alert @param {number} price */
    _isSatisfied(alert, price) {
        // A record whose threshold is not a positive number is corrupt: "above 0"
        // or "below Infinity" would fire on any price, so it never fires.
        if (typeof alert.targetFiat !== 'number' || !Number.isFinite(alert.targetFiat) || alert.targetFiat <= 0) {
            return false;
        }
        if (alert.direction === 'above') return price >= alert.targetFiat;
        if (alert.direction === 'below') return price <= alert.targetFiat;
        return false;
    }

    _isFreshPrice(entry) {
        if (!entry || typeof entry.priceFiat !== 'number' || !Number.isFinite(entry.priceFiat) || entry.priceFiat <= 0) return false;
        if (entry.fetchedAt === undefined) return true;
        if (typeof entry.fetchedAt !== 'number' || !Number.isFinite(entry.fetchedAt)) return false;
        const ageMs = this._now() - entry.fetchedAt;
        return ageMs >= 0 && ageMs <= MAX_PRICE_AGE_MS;
    }

    /**
     * @param {import('../schemas/priceAlert.js').PriceAlert} alert
     * @param {number} price
     * @param {import('../schemas/settings.js').Settings | null | undefined} [settings]
     */
    async _fire(alert, price, settings) {
        this._fired.add(alert.id); // guard before any await so a slow markTriggered can't double-fire
        const coin = alert.tick == null ? coinDisplayName(alert.chainId) : normalizeTick(alert.tick);
        const target = formatTarget(alert.targetFiat, alert.fiatCurrency);
        const dir = alert.direction === 'above' ? 'rose above' : 'fell below';
        // quiet hours: the threshold still fires and the alert is
        // still marked triggered (one-shot semantics unchanged), but the
        // OS/browser notification itself is suppressed during the DND
        // window. Re-arming after quiet hours behaves exactly like
        // re-arming any other triggered alert.
        if (!isWithinQuietHours(settings)) {
            try {
                const delivered = await this._notify({
                    kind: 'price-alert',
                    title: 'Price alert',
                    // Privacy-safe: coin + threshold only, no balances or keys.
                    body: `${coin} ${dir} ${target}.`,
                    data: {
                        chainId: alert.chainId,
                        ...(alert.tick == null ? {} : { tick: normalizeTick(alert.tick) }),
                        direction: alert.direction,
                        targetFiat: alert.targetFiat,
                        fiatCurrency: alert.fiatCurrency,
                        alertId: alert.id,
                    },
                });
                if (delivered === false) {
                    this._fired.delete(alert.id);
                    return;
                }
            } catch (e) {
                this._log.error('PriceAlertWatcher: notify adapter threw', e);
                this._fired.delete(alert.id);
                return;
            }
        }
        this._pendingTriggered.add(alert.id);
        this._firedDirty = true;
        await this._persistFired();
        this._firedTerms.set(alert.id, alertTerms(alert));
        if (await this._persistTriggered(alert.id, alertTerms(alert))) {
            this._pendingTriggered.delete(alert.id);
            this._settle(alert.id);
            this._firedDirty = true;
            await this._persistFired();
        }
    }

    /** The triggered write landed: the id keeps its fired guard for half a poll interval. */
    _settle(id) {
        this._settledAt.set(id, this._now());
    }

    async _persistTriggered(alertId, terms) {
        try {
            await this._markTriggered(alertId, terms);
            return true;
        } catch (e) {
            this._log.warn('PriceAlertWatcher: markTriggered failed', e);
            return false;
        }
    }

    async _restoreFired() {
        if (this._firedLoaded) return;
        this._firedLoaded = true;
        if (!this._loadFired) return;
        try {
            const stored = await this._loadFired();
            for (const id of stored instanceof Set ? stored : (Array.isArray(stored) ? stored : [])) {
                if (typeof id === 'string' && id) {
                    this._fired.add(id);
                    this._pendingTriggered.add(id);
                }
            }
        } catch (e) {
            this._log.warn('PriceAlertWatcher: loadFired failed', e);
        }
    }

    async _persistFired() {
        if (!this._firedDirty || !this._saveFired) return;
        while (this._pendingTriggered.size > FIRED_CAP) {
            this._pendingTriggered.delete(this._pendingTriggered.values().next().value);
        }
        try {
            await this._saveFired(Array.from(this._pendingTriggered));
            this._firedDirty = false;
        } catch (e) {
            this._log.warn('PriceAlertWatcher: saveFired failed', e);
        }
    }
}

/** Identity of an alert's threshold terms; an edit changes it. */
export function alertTerms(alert) {
    const fiat = String(alert.fiatCurrency || 'usd').toLowerCase();
    if (alert.tick != null) {
        return `${alert.chainId}::${normalizeTick(alert.tick)}::${alert.direction}::${alert.targetFiat}::${fiat}`;
    }
    return `${alert.chainId}::${alert.direction}::${alert.targetFiat}::${fiat}`;
}

function normalizeTick(tick) {
    return String(tick ?? '').trim().toUpperCase();
}

/** 'bitcoin-mainnet' → 'Bitcoin'. Falls back to the raw chainId. */
function coinDisplayName(chainId) {
    if (typeof chainId !== 'string' || !chainId) return String(chainId);
    const coin = chainId.split('-')[0];
    return coin ? coin.charAt(0).toUpperCase() + coin.slice(1) : chainId;
}

/** Compact, locale-free threshold label, e.g. 70000/usd → "$70,000". */
function formatTarget(value, fiatCurrency) {
    const cur = String(fiatCurrency || 'usd').toLowerCase();
    const grouped = groupThousands(value);
    if (cur === 'usd') return `$${grouped}`;
    return `${grouped} ${cur.toUpperCase()}`;
}

/** Insert thousands separators without relying on toLocaleString (determinism). */
function groupThousands(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value);
    const neg = n < 0 ? '-' : '';
    const [intPart, fracPart] = Math.abs(n).toString().split('.');
    const withSep = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return fracPart ? `${neg}${withSep}.${fracPart}` : `${neg}${withSep}`;
}
