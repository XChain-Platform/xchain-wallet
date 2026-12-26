// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// nativeFeeRequote: the Approve-time re-check of a native-coin
// protocol fee.
//
// A native-coin fee is a REAL output to FEE_DESTINATION, sized at COMPOSE
// from the indexer's quote, and it is forfeited when the action is rejected.
// The size the chain requires moves INVERSELY with the coin's USD price, and
// consensus accepts an output only at or above `minAcceptable`
// (0.95 x expected, FEE_TOLERANCE_MIN). So an adverse price move of a little
// over 5 % between composing and pressing Approve is enough to turn the
// attached output into a short one, and a confirm screen left open while the
// user checks something else is the ordinary way to get there.
//
// Before this, the wallet re-ran its per-block pre-flight ("Checked at block
// N") but never re-checked the AMOUNT it was about to pay, so it broadcast
// the PSBT it had already built. Measured on LTC regtest (session 22): a
// composed 0.02 LTC fee against a doubled requirement indexed
// `invalid: insufficient native coin fee`, the token was never created, and
// 0.02 LTC was spent for nothing.
//
// Keep the comparison shareable by every confirm surface. Install the exact
// route fallback on each SDK instance so compose and Approve price the same
// action through the same quote method.
//
// It compares against the band rather than against the old number: paying
// slightly more or less than the current quote is fine and must not
// interrupt anyone, and only leaving [minAcceptable, maxAcceptable] means the
// user is either about to forfeit the fee (below min) or to overpay
// materially for no benefit (above max).

import { satsToCoinDecimal } from './feeEstimate.js';
import { isBaseOnlyExecuteQuote } from '../sdk/nativeFeePreflight.js';
import { NATIVE_FEE_SAFETY_REFUSAL, nativeFeeSafetyError } from '../sdk/feeSafety/limits.js';

/** `code` on the error a refused re-quote raises, for callers that branch on it. */
export const NATIVE_FEE_CHANGED = 'NATIVE_FEE_CHANGED';

/** Consensus defaults, used only when a quote omits its own band. */
const DEFAULT_TOLERANCE_MIN = 0.95;
const DEFAULT_TOLERANCE_MAX = 1.10;

function exactQuotePath(actionString, opts) {
    const [action, ...params] = String(actionString).split('|');
    const query = new URLSearchParams();
    query.set('action', action);
    query.set('params', params.join('|'));
    if (opts.source !== undefined && opts.source !== null) query.set('source', String(opts.source));
    if (opts.feeOutputSats !== undefined && opts.feeOutputSats !== null) {
        query.set('feeOutputSats', String(opts.feeOutputSats));
    }
    return `/feequoteexact?${query.toString()}`;
}

function exactActionRefusal(quote) {
    if (!quote || quote.supported !== false || quote.denied !== true || quote.valid !== false) return false;
    if (!/feequoteexact/i.test(String(quote.error || ''))) return false;
    const action = String(quote.actionString || '').split('|')[0].toUpperCase();
    return action === 'EXECUTE' || action === 'BATCH';
}

export function installExactNativeFeeQuoteFallback(sdk, exactQuoteUrl) {
    if (!sdk || typeof sdk.quoteNativeFee !== 'function') return sdk;
    if (typeof exactQuoteUrl !== 'string' || !exactQuoteUrl) return sdk;
    if (!sdk.explorer || typeof sdk.explorer.get !== 'function') return sdk;
    const quotePublic = sdk.quoteNativeFee.bind(sdk);
    sdk.quoteNativeFee = async function quoteNativeFeeWithExactFallback(actionData, opts = {}) {
        const quote = await quotePublic(actionData, opts);
        if (!exactActionRefusal(quote)) return quote;
        const exact = await sdk.explorer.get(exactQuotePath(quote.actionString, opts));
        if (!exact || typeof exact !== 'object' || Array.isArray(exact)) return exact;
        return { ...exact, actionString: quote.actionString };
    };
    return sdk;
}

/**
 * @typedef {'none'|'ok'|'short'|'excess'|'invalid'|'unavailable'} NativeFeeRequoteVerdict
 *   - `none`        the composed action has no native-fee quote to refresh
 *   - `ok`          the attached amount is still inside the current band
 *   - `short`       below `minAcceptable`: the chain WILL reject and keep the fee
 *   - `excess`      above `maxAcceptable`: accepted, but materially overpaid
 *   - `invalid`     the fresh quote says the action is no longer priceable
 *   - `unavailable` the fee could not be re-quoted (offline, busy, unsupported)
 */

/**
 * @typedef {Object} NativeFeeRequoteComparison
 * @property {NativeFeeRequoteVerdict} verdict
 * @property {number} paidSats         what the composed transaction pays
 * @property {number|null} expectedSats  what the fresh quote asks for
 * @property {number|null} minSats     lowest amount consensus would accept now
 * @property {number|null} maxSats     highest amount worth paying now
 * @property {string|null} coin        the quote's own ticker, when it carries one
 * @property {string|null} reason      why an `unavailable` or `invalid` verdict could not proceed
 */

/**
 * Judge the fee output a composed action already carries against a freshly
 * fetched quote.
 *
 * An `unavailable` verdict is deliberately NOT a refusal: an unreachable
 * explorer must never hard-block a transaction that is probably fine (§4.2),
 * which is the same posture the input-liveness and pre-flight re-checks take.
 *
 * @param {Object} [args]
 * @param {{ requiredFeeSats?: number|string, dustThresholdSats?: number|string } | null} [args.composed]  the compose-time quote
 * @param {object | null} [args.fresh]   the Approve-time quote (sdk.quoteNativeFee)
 * @param {number | null} [args.safetyLimitSats] local upper bound for protocol-bounded actions
 * @returns {NativeFeeRequoteComparison}
 */
export function compareNativeFeeQuote({ composed, fresh, safetyLimitSats } = {}) {
    const rawPaidSats = composed && composed.requiredFeeSats;
    const paidSats = intOrNull(rawPaidSats);
    const base = { paidSats: paidSats || 0, expectedSats: null, minSats: null, maxSats: null, coin: null, reason: null };
    if (rawPaidSats === null || rawPaidSats === undefined) {
        return { ...base, verdict: 'none' };
    }
    if (paidSats === null) {
        return { ...base, verdict: 'unavailable', reason: 'composed quote carries an invalid amount' };
    }

    const coin = fresh && typeof fresh.coin === 'string' ? fresh.coin : null;
    if (!fresh || typeof fresh !== 'object') return { ...base, verdict: 'unavailable', reason: 'no quote' };
    // A missing endpoint or an admission-cap response cannot judge the
    // transaction. A non-retryable `valid:false` response can: the venue
    // freshly evaluated these exact bytes and says the action is no longer
    // priceable, so signing would forfeit any attached fee.
    if (fresh.supported === false) {
        return { ...base, coin, verdict: 'unavailable', reason: fresh.error || 'not quotable' };
    }
    if (fresh.valid === false) {
        if (fresh.busy === true || fresh.retryable === true) {
            return { ...base, coin, verdict: 'unavailable', reason: fresh.error || 'quote service is busy' };
        }
        return { ...base, coin, verdict: 'invalid', reason: fresh.error || 'the action is no longer priceable' };
    }
    const identityMismatch = quoteIdentityMismatch(composed, fresh);
    if (identityMismatch) {
        return { ...base, coin, verdict: 'unavailable', reason: identityMismatch };
    }
    // A fresh base-only EXECUTE answer (the indexer's dry run did not finish) cannot judge
    // a metered fee, so a composed dry-run quote (`validated: true`) proceeds as for any
    // missing quote. A composed amount that was never metered refuses: the indexer only
    // answers this way once the metered-gas gate is armed, so base gas would not cover the call.
    if (isBaseOnlyExecuteQuote(fresh)) {
        return composed && composed.validated === true
            ? { ...base, coin, verdict: 'unavailable', reason: 'quote could not estimate the contract call gas' }
            : { ...base, coin, verdict: 'invalid', reason: 'quote could not estimate the contract call gas' };
    }

    const quotedExpectedSats = intOrNull(fresh.requiredFeeSats);
    if (quotedExpectedSats === null) {
        return { ...base, coin, verdict: 'unavailable', reason: 'quote carries no amount' };
    }
    const safetyLimit = Number.isSafeInteger(safetyLimitSats) && safetyLimitSats > 0
        ? safetyLimitSats : null;
    if (safetyLimit !== null && quotedExpectedSats > safetyLimit) {
        return {
            ...base, coin, expectedSats: quotedExpectedSats, minSats: null,
            maxSats: safetyLimit, verdict: 'invalid',
            reason: nativeFeeSafetyError(quotedExpectedSats, safetyLimit),
        };
    }

    // Bounds come from the quote's own band when it converts to satoshis
    // exactly, and otherwise (absent, or past 8 dp) from the tolerances,
    // rounded the conservative way in each direction so the band never widens.
    const quotedMinSats = boundSats(
        fresh.minAcceptable, quotedExpectedSats, fresh.toleranceMin, DEFAULT_TOLERANCE_MIN, Math.ceil,
    );
    const quotedMaxSats = boundSats(
        fresh.maxAcceptable, quotedExpectedSats, fresh.toleranceMax, DEFAULT_TOLERANCE_MAX, Math.floor,
    );
    if (!Number.isSafeInteger(quotedMinSats)
        || !Number.isSafeInteger(quotedMaxSats)
        || quotedMinSats < 0
        || quotedMaxSats < quotedMinSats) {
        return { ...base, coin, verdict: 'unavailable', reason: 'quote carries an invalid acceptance band' };
    }
    // A composed quote records the relay floor only when its fee was rounded up to dust.
    // Keep that floor on the fresh band while the action still carries a positive fee.
    const rawDustThreshold = composed && composed.dustThresholdSats;
    const dustThresholdSats = quotedExpectedSats > 0 ? intOrNull(rawDustThreshold) : null;
    if (quotedExpectedSats > 0 && rawDustThreshold != null && dustThresholdSats === null) {
        return { ...base, coin, verdict: 'unavailable', reason: 'composed quote carries an invalid dust threshold' };
    }
    const expectedSats = dustThresholdSats
        ? Math.max(quotedExpectedSats, dustThresholdSats)
        : quotedExpectedSats;
    const minSats = dustThresholdSats ? Math.max(quotedMinSats, dustThresholdSats) : quotedMinSats;
    const bandMaxSats = dustThresholdSats ? Math.max(quotedMaxSats, dustThresholdSats) : quotedMaxSats;
    const maxSats = safetyLimit === null
        ? bandMaxSats : Math.min(bandMaxSats, safetyLimit);

    const cmp = { ...base, coin, expectedSats, minSats, maxSats };
    if (paidSats < minSats) return { ...cmp, verdict: 'short' };
    if (paidSats > maxSats) return { ...cmp, verdict: 'excess' };
    return { ...cmp, verdict: 'ok' };
}

/** True when a comparison means "do not broadcast this". */
export function isNativeFeeRefusal(cmp) {
    return !!cmp && (cmp.verdict === 'short' || cmp.verdict === 'excess' || cmp.verdict === 'invalid');
}

/**
 * The sentence shown on the confirm screen when a re-quote refused.
 *
 * It says all three things the user cannot infer from a number: that the fee
 * moved, that NOTHING was signed or sent, and what to do next. The `short`
 * wording names the forfeiture explicitly, since that is the whole reason the
 * wallet stopped.
 *
 * @param {NativeFeeRequoteComparison} cmp
 * @param {{ coinTicker?: string }} [opts]
 * @returns {string}
 */
export function nativeFeeRequoteMessage(cmp, { coinTicker } = {}) {
    const coin = coinTicker || (cmp && cmp.coin) || '';
    const unit = coin ? ` ${coin}` : '';
    const paid = satsToCoinDecimal(Number(cmp && cmp.paidSats) || 0);
    const now = satsToCoinDecimal(Number(cmp && cmp.expectedSats) || 0);
    if (cmp && cmp.verdict === 'invalid') {
        if (/^native protocol fee quote \d+ sats exceeds wallet safety limit \d+ sats$/.test(cmp.reason || '')) {
            return NATIVE_FEE_SAFETY_REFUSAL;
        }
        return `The protocol fee quote expired while this was on screen. The network no longer accepts this action at the quoted fee. `
            + `Nothing was signed or sent. Go back and start the action again to get a current quote.`;
    }
    if (cmp && cmp.verdict === 'excess') {
        return `The protocol fee changed while this was on screen: it now costs ${now}${unit}, `
            + `but this transaction pays ${paid}${unit}. Nothing was signed or sent. `
            + 'Go back and start the action again to pay the current fee.';
    }
    return `The protocol fee changed while this was on screen: it now costs ${now}${unit}, `
        + `but this transaction pays ${paid}${unit}. The network would reject the action and keep `
        + `the ${paid}${unit}, so nothing was signed or sent. `
        + 'Go back and start the action again to pay the current fee.';
}

/**
 * The refusal as an Error, so a surface that renders `error` (the confirm
 * modal) and one that catches (a form) both get the same sentence and the
 * same `code`.
 *
 * @param {NativeFeeRequoteComparison} cmp
 * @param {{ coinTicker?: string }} [opts]
 */
export function nativeFeeChangedError(cmp, opts) {
    const err = new Error(nativeFeeRequoteMessage(cmp, opts));
    err.name = 'NativeFeeChangedError';
    /** @type {any} */ (err).code = NATIVE_FEE_CHANGED;
    /** @type {any} */ (err).requote = cmp;
    return err;
}

/**
 * A native-coin decimal string ('0.04000000') as an integer satoshi count.
 * String arithmetic, not `Number(x) * 1e8`: a float round-trip on a fee
 * amount is exactly the error that would push a comparison across the band
 * boundary it exists to police. Exact or null: a non-zero digit past the
 * 8th decimal place returns null rather than being truncated.
 *
 * @param {string|number|null|undefined} value
 * @returns {number|null}
 */
export function satsFromNativeDecimal(value) {
    if (value === null || value === undefined) return null;
    const s = String(value).trim();
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const [whole, frac = ''] = s.split('.');
    // Refuse sub-satoshi precision; truncating it would lower a band floor.
    if (/[1-9]/.test(frac.slice(8))) return null;
    const sats = BigInt(whole) * 100000000n + BigInt((frac + '00000000').slice(0, 8));
    return sats <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(sats) : null;
}

// One end of the acceptance band in satoshis: the quote's own figure when it
// has one, otherwise expected x tolerance rounded by `round` (ceil for the
// floor of the band, floor for the ceiling) so a fallback never widens it.
function boundSats(quoted, expectedSats, tolerance, fallbackTolerance, round) {
    const exact = satsFromNativeDecimal(quoted);
    if (exact !== null) return exact;
    const t = Number(tolerance);
    const factor = Number.isFinite(t) && t > 0 ? t : fallbackTolerance;
    return round(expectedSats * factor);
}

function intOrNull(value) {
    let n;
    if (typeof value === 'bigint') {
        n = value;
    } else if (typeof value === 'number') {
        if (!Number.isSafeInteger(value)) return null;
        n = BigInt(value);
    } else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
        n = BigInt(value.trim());
    } else {
        return null;
    }
    return n >= 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
}

function quoteIdentityMismatch(composed, fresh) {
    for (const field of ['chainId', 'feeDestination']) {
        const before = composed?.[field];
        const after = fresh?.[field];
        if (typeof before === 'string' && before
            && typeof after === 'string' && after
            && before !== after) {
            return `quote ${field} does not match the composed transaction`;
        }
    }
    const beforeCoin = typeof composed?.coin === 'string' ? composed.coin.trim().toUpperCase() : '';
    const afterCoin = typeof fresh?.coin === 'string' ? fresh.coin.trim().toUpperCase() : '';
    return beforeCoin && afterCoin && beforeCoin !== afterCoin
        ? 'quote coin does not match the composed transaction'
        : null;
}
