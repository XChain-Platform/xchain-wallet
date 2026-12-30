// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// nativePayment (D-9): a "Send" of a chain's NATIVE coin (BTC/LTC/DOGE) is a
// real on-chain payment, not an XChain asset transfer. The SEND action string
// only writes an OP_RETURN; on its own it moves no value to the recipient (the
// indexer has no BTC ledger to credit). So for a native-coin send we ALSO emit
// a real destination output, passed to the encoder as a customOutput. The
// encoder folds customOutput values into its change math
// (XChainEncoder.js, "COINPay native coin payment outputs"), so change is sized
// correctly. Token sends are unaffected: this returns null and the caller
// changes nothing.

import numberFormat from 'xchain-sdk/src/utils/utility/number_format.js';
import { tickerForCoin } from '../registry/coinTicker.js';

export class NativeAmountPrecisionError extends Error {
    constructor() {
        super('Amount can have at most 8 decimal places.');
        this.name = 'NativeAmountPrecisionError';
        this.code = 'NATIVE_AMOUNT_PRECISION';
    }
}

/** Refuse a native amount that cannot be represented by whole satoshis. */
export function assertNativeAmountPrecision({ tick, amount, descriptor }) {
    if (!descriptor?.coin || !tick) return;
    const nativeTicker = tickerForCoin(descriptor.coin);
    if (String(tick).trim().toUpperCase() !== nativeTicker) return;
    const match = /^(?:\d*)(?:\.(\d+))?$/.exec(String(amount).trim());
    if (match && /[1-9]/.test((match[1] || '').slice(8))) {
        throw new NativeAmountPrecisionError();
    }
}

/**
 * Base-unit (satoshi) integer, as a string, from a plain decimal amount.
 * 8-decimal fixed scale, BigInt-exact (no float round-trip). Returns null when
 * the input is not a non-negative plain decimal. Native callers reject any
 * nonzero precision beyond this scale before invoking it.
 * @param {string | number} raw
 * @returns {string | null}
 */
function satsStringFromDecimal(raw) {
    const s = String(raw).trim();
    const m = /^(\d*)(?:\.(\d+))?$/.exec(s);
    if (!m || (!m[1] && !m[2])) return null;
    const frac = (m[2] || '').slice(0, 8).padEnd(8, '0');
    const sats = BigInt(m[1] || '0') * 100000000n + BigInt(frac);
    return sats.toString();
}

/**
 * A SEND's fields as the SDK composes them: names in UPPER_SNAKE, the amount in
 * its wire form. Null for any other action.
 *
 * @param {{ action?: string, params?: Record<string, any> } | null | undefined} actionData
 * @returns {Record<string, any> | null}
 */
function composedSendFields(actionData) {
    if (String(actionData?.action || '').toUpperCase() !== 'SEND') return null;
    const params = actionData.params || {};
    /** @type {Record<string, any>} */
    const fields = {};
    for (const name in params) {
        fields[name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()] = params[name];
    }
    fields.AMOUNT = numberFormat.wireNumberString(fields.AMOUNT);
    return fields;
}

/**
 * The coin output of a SEND of the chain's own coin, or null.
 *
 * @param {{ action?: string, params?: Record<string, any> } | null | undefined} actionData
 * @param {{ coin?: string } | null | undefined} descriptor
 * @returns {{ address: string, value: string } | null}
 */
export function nativeSendOutput(actionData, descriptor) {
    const fields = composedSendFields(actionData);
    if (!fields) return null;
    return nativePaymentOutput({
        tick: fields.TICK, amount: fields.AMOUNT, destination: fields.DESTINATION, descriptor,
    });
}

/**
 * When `tick` is the chain's native coin, return the destination payment output
 * to append to the encoder's customOutputs; otherwise null (a token send, which
 * settles via the OP_RETURN action and needs no native output).
 *
 * @param {object} args
 * @param {string} args.tick          the SEND asset ticker (e.g. 'BTC')
 * @param {string | number} args.amount   plain decimal amount in coin units
 * @param {string} args.destination   recipient address (paid the native output)
 * @param {{ coin?: string } | null | undefined} args.descriptor   chain descriptor
 * @returns {{ address: string, value: string } | null}
 */
/**
 * Is this compose request a plain native-coin payment with no XChain content?
 *
 *Such a send is an ordinary BTC/LTC/DOGE payment: the value moves in a
 * real output, and the SEND action that used to ride along with it carried
 * nothing the chain would accept. The indexer rejects any TICK absent from the
 * ticks table and there is no native token, so every one of those actions was
 * recorded `invalid: TICK (unknown)` - and once the pre-flight dry-run became
 * reachable it reported exactly that, disabling Approve behind a "Sign anyway"
 * override on the most common operation in the wallet.
 *
 * A MEMO makes this false, and that is why the Send form no longer offers one
 * for a native tick: the memo only ever existed as a field of the rejected
 * action, so it was never queryable on-chain. Anything else that adds real
 * XChain content (a gated-send BATCH, a rest-field, any non-SEND action) also
 * makes this false and keeps the action.
 *
 * @param {{ action?: string, params?: Record<string, any>, rest?: any[] } | null} actionData
 * @param {{ coin?: string } | null} descriptor
 * @returns {boolean}
 */
export function isBareNativePayment(actionData, descriptor) {
    const fields = composedSendFields(actionData);
    if (!fields || !descriptor?.coin) return false;
    if (Array.isArray(actionData.rest) && actionData.rest.length) return false;

    // A memo is content, and content needs a carrier.
    if (fields.MEMO !== undefined && fields.MEMO !== null && String(fields.MEMO) !== '') return false;

    // The payment output has to be constructible, or dropping the action would
    // leave a transaction that says nothing AND pays no one.
    return nativeSendOutput(actionData, descriptor) !== null;
}

export function nativePaymentOutput({ tick, amount, destination, descriptor }) {
    if (!descriptor?.coin || !tick || !destination) return null;
    const nativeTicker = tickerForCoin(descriptor.coin);
    if (String(tick).trim().toUpperCase() !== nativeTicker) return null;
    assertNativeAmountPrecision({ tick, amount, descriptor });
    const value = satsStringFromDecimal(amount);
    // A native send with a non-positive / unparseable amount is not a payment;
    // let the normal validation path surface it rather than emitting a bad output.
    if (value === null || value === '0') return null;
    return { address: String(destination).trim(), value };
}

/**
 * Is `output` already among `customOutputs`? Compared on address and value,
 * which is what an emitted output is.
 *
 * @param {Array<{ address?: string, value?: string | number }> | undefined} customOutputs
 * @param {{ address: string, value: string }} output
 * @returns {boolean}
 */
function hasOutput(customOutputs, output) {
    if (!Array.isArray(customOutputs)) return false;
    return customOutputs.some((o) => (
        String(o?.address) === output.address && String(o?.value) === String(output.value)
    ));
}

/**
 * Append the destination payment output a bare native-coin send needs, unless
 * the caller already supplied it.
 *
 * The suppression of the SEND action string and the addition of the payment
 * output are ONE decision: a transaction that drops the OP_RETURN and adds no
 * output says nothing and pays no one. They were made in separate places, so a
 * caller that suppressed without paying (the generic `advancedAction` route,
 * which forwards only `pubkey`/`sourceAddress`/`change`/fee opts) built exactly
 * that transaction. Idempotent so the callers that DO pre-supply the output
 * (`sendToken`, `buildSendPsbt`, `composeForConfirm`) keep their bytes.
 *
 * Idempotence is by address AND value, so a send whose destination and amount
 * both equal an output the caller already supplied folds nothing and pays once.
 * Every route folds the payment before the ADS donation, so a donation that
 * happens to equal the payment is still paid beside it.
 *
 * @param {object} args
 * @param {{ action?: string, params?: Record<string, any> } | null} args.actionData
 * @param {{ coin?: string } | null | undefined} args.descriptor
 * @param {Object} args.encoderOpts
 * @returns {Object}   encoderOpts, unchanged unless an output was appended
 */
export function withNativePaymentOutput({ actionData, descriptor, encoderOpts }) {
    const output = nativeSendOutput(actionData, descriptor);
    if (!output) return encoderOpts;
    if (hasOutput(encoderOpts?.customOutputs, output)) return encoderOpts;
    return {
        ...encoderOpts,
        customOutputs: [
            ...(Array.isArray(encoderOpts?.customOutputs) ? encoderOpts.customOutputs : []),
            output,
        ],
    };
}

/**
 * Does `encoderOpts` carry the payment a bare native send owes its recipient?
 * The fail-closed half of the same decision: nothing may sign a native send
 * that pays nobody, whatever route built the opts.
 *
 * @param {{ action?: string, params?: Record<string, any> } | null} actionData
 * @param {{ coin?: string } | null | undefined} descriptor
 * @param {Object} encoderOpts
 * @returns {boolean}
 */
export function hasNativePaymentOutput(actionData, descriptor, encoderOpts) {
    const output = nativeSendOutput(actionData, descriptor);
    return !!output && hasOutput(encoderOpts?.customOutputs, output);
}
