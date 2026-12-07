// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// sendLegs (PC-52): the one place a SEND's recipient list is shaped, shared by
// every path that composes a SEND (sendToken, buildSendPsbt, and the host's
// action.composeForConfirm single-encode step). Three call sites built the wire
// params by hand before this, which is exactly how a multi-recipient send would
// have reached one of them and not the others.
//
// Wire background: SEND v1/v2/v3 repeat a per-leg field group (v1 repeats
// AMOUNT|DESTINATION under a shared TICK, v2 repeats TICK|AMOUNT|DESTINATION,
// v3 adds a per-leg MEMO). The SDK expands a `LEGS` array positionally
// into that group and REFUSES a flat field map against a repeated format, so
// version choice belongs to the SDK selector and not here: hand it the legs and
// hoist anything every leg agrees on, and it picks the shortest format that can
// carry them (one leg => v0, byte-identical to the single-send this wallet has
// always emitted).
//
// What DOES belong here is refusing the combinations the rest of the send
// pipeline cannot honor. Two of them, both refused rather than half-supported:
//
// Native coin. A "send" of BTC/LTC/DOGE carries no action at all: the
//   value moves in a real output built by nativePaymentOutput, which pays ONE
//   destination. Multi-recipient native payments are a customOutputs feature,
//   not a SEND-format feature, and nothing downstream (bare-payment detection,
//   the tamper matcher's expected-output set, the reservation ledger) is built
//   for a set of them yet.
//
//   Gated ticks. A gated tick's SEND is only valid inside BATCH(SEND, MESSAGE)
//   with a per-recipient ECIES key handoff (PC-26). prepareGatedSend composes
//   that for one recipient; the multi-recipient shape needs one handoff per
//   (recipient x pack) and has never been round-tripped, so a multi-leg send of
//   a gated tick is refused with the single-send path named as the way through.

import { tickerForCoin } from '../registry/coinTicker.js';
import { formatWithThousands } from '../shared/utils/amountFormat.js';
import {
    GatedSendTickUnresolvedError,
    getGatedGroupsForSend,
    resolveGateTicker,
} from './gatedSendGuard.js';
import { legsThatFit, sendBatchCapacity } from './sendBatchCapacity.js';

/**
 * A multi-recipient send the wallet deliberately refuses to compose. Carries a
 * `code` so a form can react without matching on message text.
 */
export class MultiSendUnsupportedError extends Error {
    /**
     * @param {string} code
     * @param {string} message
     * @param {object} [detail]
     */
    constructor(code, message, detail = {}) {
        super(message);
        this.name = 'MultiSendUnsupportedError';
        this.code = code;
        Object.assign(this, detail);
    }
}

function significantDigits(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
    const mantissa = String(value).split(/[eE]/)[0].replace('-', '').replace('.', '');
    return mantissa.replace(/^0+/, '').replace(/0+$/, '').length;
}

/** Whether a JavaScript number may already have lost decimal precision. */
export function unsafeNumericAmount(value) {
    return typeof value === 'number'
        && (!Number.isFinite(value)
            || (Number.isInteger(value) && !Number.isSafeInteger(value))
            || significantDigits(value) > 15);
}

function assertSafeNumericAmount(value, fnName) {
    if (!unsafeNumericAmount(value)) return;
    const error = new Error(
        `${fnName}: amount was supplied as a JS number too large or precise to hold exactly; `
        + 'send it as a decimal string',
    );
    error.code = 'UNSAFE_JS_NUMBER';
    throw error;
}

/**
 * @typedef {Object} SendLeg
 * @property {string} to        DESTINATION
 * @property {string} tick      TICK (or `^<id>`)
 * @property {string} amount    AMOUNT, normalized to a plain decimal string
 * @property {string} [memo]    per-leg MEMO (v3); omitted when the leg has none
 */

/**
 * Shape a send request into its leg list.
 *
 * The flat `to`/`tick`/`amount`/`memo` call shape stays the single-leg case, so
 * every existing caller is unchanged. `legs` (when supplied) wins, with the
 * top-level `tick`/`memo` acting as the default for legs that omit them, which
 * is what lets the Send form carry one token choice across its recipient rows.
 *
 * @param {{ to?: string, tick?: string, amount?: string|number, memo?: string, legs?: any }} opts
 * @param {string} fnName   caller name, for error messages
 * @returns {{ legs: SendLeg[], isMulti: boolean }}
 */
export function normalizeSendLegs(opts, fnName = 'send') {
    const raw = opts?.legs;
    if (raw === undefined || raw === null) {
        return {
            legs: [singleLeg(opts, fnName)],
            isMulti: false,
        };
    }
    if (!Array.isArray(raw)) {
        throw new MultiSendUnsupportedError('INVALID_LEGS', `${fnName}: legs must be an array of recipients`);
    }
    if (raw.length === 0) {
        throw new MultiSendUnsupportedError('INVALID_LEGS', `${fnName}: legs must contain at least one recipient`);
    }
    const legs = raw.map((leg, i) => {
        if (!leg || typeof leg !== 'object' || Array.isArray(leg)) {
            throw new MultiSendUnsupportedError('INVALID_LEGS', `${fnName}: legs[${i}] must be a recipient object`);
        }
        return singleLeg(
            {
                to: leg.to,
                tick: leg.tick !== undefined && leg.tick !== null && String(leg.tick).trim() !== ''
                    ? leg.tick : opts?.tick,
                amount: leg.amount,
                memo: leg.memo !== undefined ? leg.memo : opts?.memo,
            },
            `${fnName}: legs[${i}]`,
        );
    });
    const capacity = opts?.sendCapacity || sendBatchCapacity({
        chain: opts?.chain || opts?.chainRegistry?.get?.(opts?.chainId),
        signerSupportsEnvelope: opts?.signerSupportsEnvelope === true,
    });
    const fitCount = legsThatFit(legs, capacity);
    if (fitCount < legs.length) {
        throw new MultiSendUnsupportedError(
            'SEND_TOO_LARGE_FOR_ONE_TRANSACTION',
            `${fnName}: this SEND is too large for one transaction. Use large-list mode to send it in batches.`,
            { legCount: legs.length, fitCount, capacity },
        );
    }
    return { legs, isMulti: legs.length > 1 };
}

/**
 * Validate and trim one recipient. The required-field errors match the strings
 * the flat path already threw, so single-send callers see no change.
 *
 * @param {{ to?: string, tick?: string, amount?: string|number, memo?: string }} leg
 * @param {string} fnName
 * @returns {SendLeg}
 */
function singleLeg(leg, fnName) {
    if (!leg?.to) throw new Error(`${fnName}: to is required`);
    if (!leg?.tick) throw new Error(`${fnName}: tick is required`);
    if (leg.amount === undefined || leg.amount === null || String(leg.amount).trim() === '') {
        throw new Error(`${fnName}: amount is required`);
    }
    assertSafeNumericAmount(leg.amount, fnName);
    /** @type {SendLeg} */
    const out = {
        to: String(leg.to).trim(),
        tick: String(leg.tick).trim(),
        amount: String(leg.amount).trim(),
    };
    // An empty memo is the absence of a memo, not a memo of "": the serializer
    // would spend a wire slot on it and v3 would win over the shorter v1.
    if (leg.memo !== undefined && leg.memo !== null && String(leg.memo) !== '') {
        out.memo = String(leg.memo);
    }
    return out;
}

/**
 * Build the SEND action params for a leg list.
 *
 * One leg produces the flat map the wallet has always sent (no LEGS key), which
 * keeps single-send bytes identical. Two or more produce `LEGS`, with TICK and
 * MEMO hoisted to the top level when every leg agrees on them: the hoist is what
 * lets the SDK pick v1 (shared TICK, one shared MEMO) over the longer v2/v3, and
 * it matches the indexer, which applies a v1/v2 trailing MEMO to every leg.
 *
 * @param {SendLeg[]} legs
 * @returns {Record<string, any>}
 */
export function buildSendParams(legs) {
    if (!Array.isArray(legs) || legs.length === 0) {
        throw new MultiSendUnsupportedError('INVALID_LEGS', 'buildSendParams: legs must contain at least one recipient');
    }
    if (legs.length === 1) {
        const [leg] = legs;
        /** @type {Record<string, string>} */
        const params = { TICK: leg.tick, AMOUNT: leg.amount, DESTINATION: leg.to };
        if (leg.memo !== undefined) params.MEMO = leg.memo;
        return params;
    }

    const sharedTick = allAgree(legs.map((l) => l.tick));
    const sharedMemo = allAgree(legs.map((l) => (l.memo === undefined ? '' : l.memo)));

    /** @type {Record<string, any>} */
    const params = {};
    if (sharedTick !== null) params.TICK = sharedTick;
    if (sharedMemo !== null && sharedMemo !== '') params.MEMO = sharedMemo;
    params.LEGS = legs.map((leg) => {
        /** @type {Record<string, string>} */
        const entry = { AMOUNT: leg.amount, DESTINATION: leg.to };
        if (sharedTick === null) entry.TICK = leg.tick;
        if (sharedMemo === null) entry.MEMO = leg.memo === undefined ? '' : leg.memo;
        return entry;
    });
    return params;
}

/**
 * The one value every entry shares, or null when they differ.
 * @param {string[]} values
 * @returns {string | null}
 */
function allAgree(values) {
    const [first] = values;
    return values.every((v) => v === first) ? first : null;
}

/**
 * Refuse a multi-recipient send the pipeline cannot honor. Single-leg sends are
 * always allowed: this only guards what the LEGS path adds.
 *
 * @param {{ legs: SendLeg[], descriptor?: { coin?: string } | null }} args
 */
export function assertMultiSendSupported({ legs, descriptor }) {
    if (!Array.isArray(legs) || legs.length < 2) return;
    const nativeTicker = descriptor?.coin ? tickerForCoin(descriptor.coin) : null;
    if (!nativeTicker) return;
    const native = legs.filter((leg) => String(leg.tick).trim().toUpperCase() === nativeTicker);
    if (native.length === 0) return;
    throw new MultiSendUnsupportedError(
        'NATIVE_MULTI_SEND',
        `${nativeTicker} cannot be sent to several recipients in one transaction. `
        + `A ${nativeTicker} send pays a real output rather than writing an XChain action, `
        + 'so each recipient needs their own send.',
        { tick: nativeTicker },
    );
}

/**
 * Refuse a multi-recipient send of a token that has active gated content.
 *
 * Detection mirrors prepareGatedSend (same ticker resolution and TTL-memoized
 * group lookup), so a tick that would compose as BATCH(SEND, MESSAGE)
 * on the single path is exactly the tick refused here. A group-detection
 * failure after ticker resolution degrades to allowing the send, matching the
 * guard's own policy for named pack rows.
 *
 * @param {{
 *   sdkRegistry: object,
 *   chainRegistry: object,
 *   chainId: string,
 *   legs: SendLeg[],
 * }} args
 */
export async function assertNoGatedLegs({ sdkRegistry, chainRegistry, chainId, legs }) {
    if (!Array.isArray(legs) || legs.length < 2) return;
    const sdk = sdkRegistry?.get?.(chainId);
    if (!sdk?.gatedFile || !sdk?.messaging) return;
    const descriptor = chainRegistry?.get?.(chainId);
    const nativeTicker = descriptor?.coin ? tickerForCoin(descriptor.coin) : null;

    const requestedTicks = [...new Set(legs.map((leg) => String(leg.tick).trim().toUpperCase()))]
        .filter((tick) => tick && tick !== nativeTicker);
    const resolvedTicks = [];
    for (const requestedTick of requestedTicks) {
        const tick = await resolveGateTicker({ sdk, chainId, tick: requestedTick });
        if (!tick) throw new GatedSendTickUnresolvedError(requestedTick);
        if (!resolvedTicks.includes(tick)) resolvedTicks.push(tick);
    }
    for (const tick of resolvedTicks) {
        let groups = [];
        try {
            groups = await getGatedGroupsForSend({ sdk, chainId, tick });
        } catch {
            continue;
        }
        if (groups.length > 0) {
            throw new MultiSendUnsupportedError(
                'GATED_MULTI_SEND',
                `${tick} has token-gated content, and each recipient needs their own unlock-key handoff. `
                + `Send ${tick} to one recipient at a time.`,
                { tick },
            );
        }
    }
}

// An amount as a person reads it: thousands grouped, every place kept.
function shownAmount(amount) {
    return formatWithThousands(amount) || String(amount ?? '');
}

/**
 * Human-readable summary for the pending-transaction record and the confirm
 * screens. Single leg keeps the wording the wallet already used.
 *
 * @param {SendLeg[]} legs
 * @returns {string}
 */
export function summarizeSendLegs(legs) {
    if (!Array.isArray(legs) || legs.length === 0) return 'Send';
    if (legs.length === 1) {
        const [leg] = legs;
        const memoTail = leg.memo ? ` (memo: "${leg.memo}")` : '';
        return `Send ${shownAmount(leg.amount)} ${leg.tick} to ${leg.to}${memoTail}`;
    }
    /** @type {Map<string, string>} */
    const totals = new Map();
    for (const leg of legs) {
        const tick = leg.tick.toUpperCase();
        totals.set(tick, addDecimals(totals.get(tick) || '0', leg.amount));
    }
    const totalsText = [...totals.entries()].map(([tick, amount]) => `${shownAmount(amount)} ${tick}`).join(', ');
    return `Send ${totalsText} to ${legs.length} recipients`;
}

/**
 * Per-tick totals for a leg list, as plain decimal strings. Used by the form to
 * check one balance per token and by the reservation descriptor.
 *
 * @param {SendLeg[]} legs
 * @returns {Array<{ tick: string, amount: string }>}
 */
export function totalsByTick(legs) {
    /** @type {Map<string, string>} */
    const totals = new Map();
    for (const leg of (Array.isArray(legs) ? legs : [])) {
        const tick = String(leg.tick).trim().toUpperCase();
        totals.set(tick, addDecimals(totals.get(tick) || '0', leg.amount));
    }
    return [...totals.entries()].map(([tick, amount]) => ({ tick, amount }));
}

/**
 * Exact addition of two plain decimals at their full entered precision.
 * Tokens may use up to 18 decimal places, so a fixed satoshi scale truncates
 * valid token quantities even though native coins use eight places.
 *
 * @param {string} a
 * @param {string|number} b
 * @returns {string}
 */
function addDecimals(a, b) {
    const pa = decimalParts(a);
    const pb = decimalParts(b);
    if (pa === null || pb === null) return String(a);
    const scale = Math.max(pa.scale, pb.scale);
    const total = pa.units * (10n ** BigInt(scale - pa.scale))
        + pb.units * (10n ** BigInt(scale - pb.scale));
    return decimalOf(total, scale);
}

/** @param {string|number} raw @returns {{ units: bigint, scale: number } | null} */
function decimalParts(raw) {
    const m = /^(\d*)(?:\.(\d+))?$/.exec(String(raw).trim());
    if (!m || (!m[1] && !m[2])) return null;
    const frac = m[2] || '';
    return {
        units: BigInt(`${m[1] || '0'}${frac}`),
        scale: frac.length,
    };
}

/** @param {bigint} units @param {number} scale @returns {string} */
function decimalOf(units, scale) {
    if (scale === 0) return units.toString();
    const digits = units.toString().padStart(scale + 1, '0');
    const whole = digits.slice(0, -scale);
    const frac = digits.slice(-scale).replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : whole;
}
