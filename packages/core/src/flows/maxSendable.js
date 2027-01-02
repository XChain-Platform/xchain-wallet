// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// maxSendable: what "Max" is allowed to mean on a native-coin send.
//
// THE DEFECT THIS EXISTS FOR, measured on BTC regtest 2026-07-29 from an
// address holding exactly 50,000,000 sats: Max offered 49,998,500, the
// transaction paid 924 of network fee, and 576 satoshis stayed at the address
// the user had just been told they emptied. `onMax` subtracted a fee sized from
// a STATIC assumed vsize (250 vB in flows/feeEstimate.js) times the tier rate -
// 250 x 6 = 1500 - while the encoder charged for the transaction it actually
// built: 154 bytes x 6 = 924. The 576-sat difference is exactly one over-count,
// and it is stranded rather than sent.
//
// WHY IT CANNOT BE FIXED BY A BETTER CONSTANT. The fee depends on the number of
// inputs at that address, on each input's script type, on the destination's
// script type, and on every other output the compose pipeline adds (an ADS
// donation, a native-coin protocol fee). No number written down in the wallet
// tracks those. The only thing that knows the fee is the encoder, and the only
// question that gets an exact answer out of it is the one this module asks.
//
// HOW IT ASKS. It composes the REAL transaction - the same composeForConfirm
// pipeline the confirm modal uses, so every output the send will carry is
// present - but with the destination output set to the address's WHOLE utxo
// total. That transaction cannot balance by construction (the outputs alone
// consume every satoshi, leaving nothing for the fee), so the encoder refuses
// it with a typed INSUFFICIENT_FUNDS whose details carry the three numbers that
// settle the question:
//
//     available  the satoshis it selected (all of them: the break condition
//                `inputSatoshis > outputSatoshis + fee` can never be met)
//     outputs    every output's value, ours plus anything the pipeline added
//     fee        the fee IT would charge for a transaction of that exact shape
//
//   maxSendable = available - fee - (outputs - probe)
//
// and the send built from that amount has outputs + fee == inputs exactly, so
// the encoder's change math lands on zero and emits no change output at all.
// Nothing is left behind.
//
// WHY THE FAILING PROBE IS THE RIGHT SHAPE, and not a wart. A probe that
// SUCCEEDED would be worse in a way that matters: the encoder reserves the
// outpoints a successful build selected for five minutes and exposes no release
// (XChainEncoder.js, RESERVATION_TTL_MS - "the success path keeps its
// reservations on purpose"), so pricing Max with a build that works would lock
// the address against the very send Max is preparing. A build that THROWS hands
// every claim straight back. Pricing through the refusal is therefore
// the only round trip that leaves the address exactly as it found it.
//
// It also never invents a number: every path that cannot reach those three
// details returns null, and the caller keeps the static estimate it has always
// used. Being wrong by 576 sats in the direction of leaving money behind is a
// defect; guessing low would make Max unsendable, which is worse.
//
// UNECONOMICAL INPUTS. The probe and the real send must use the same explicit
// input set. Otherwise a high fee rate can make a small UTXO cost more to spend
// than it contributes: the probe prices it, but the encoder's greedy real send
// stops before selecting it. Filtering those inputs before the probe both
// maximizes the payment and gives the form the exact set it must later compose.

import { composeForConfirm } from './composeForConfirm.js';
import { encoderErrorCode, isTrackerCatchingUp } from '../sdk/encoderErrorCode.js';
import { utxoListOf } from './txInclusionProbe.js';
import { tickerForCoin } from '../registry/coinTicker.js';

/** Encoder's machine-readable reason for "the outputs cost more than the inputs hold". */
const INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS';

// The encoder's coin selector budgets these virtual bytes for one input. Legacy
// P2PKH uses its conservative 180-byte selection weight; witness types use
// their transaction vbytes. All UTXOs at this source share its script type.
const INPUT_VBYTES = Object.freeze({
    p2pkh: 180,
    p2sh: 91,
    'p2sh-p2wpkh': 91,
    p2wpkh: 68,
    p2tr: 58,
});

/**
 * Satoshi count as an exact BigInt, whichever way the encoder serialized it.
 * `jsonSafeSat` emits a string past 2^53-1 and a number below it, so both
 * shapes are real; anything else (null, a float, a non-numeric string) is not
 * a satoshi count and is refused rather than coerced.
 *
 * @param {unknown} value
 * @returns {bigint | null}
 */
function exactSats(value) {
    if (typeof value === 'bigint') return value;
    if (typeof value === 'number') {
        return Number.isSafeInteger(value) ? BigInt(value) : null;
    }
    if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
        return BigInt(value.trim());
    }
    return null;
}

/**
 * Decimal string at the chain's 8-decimal scale for a satoshi count. The
 * compose path takes AMOUNT as coin-scale decimal text and converts back to
 * satoshis exactly, so this must be lossless.
 *
 * @param {bigint} sats
 * @returns {string}
 */
function coinDecimalFromSats(sats) {
    const whole = sats / 100000000n;
    const frac = (sats % 100000000n).toString().padStart(8, '0');
    return `${whole}.${frac}`;
}

/**
 * Cost, at the selected rate, of adding one more source input. A missing or
 * invalid explicit rate cannot safely classify an input, so the caller keeps
 * the whole set and lets the encoder quote it as before.
 *
 * @param {any} sdk
 * @param {any} descriptor
 * @param {string} source
 * @param {unknown} feePerKb
 * @returns {bigint | null}
 */
function inputSpendCost(sdk, descriptor, source, feePerKb) {
    if (!Number.isSafeInteger(feePerKb) || feePerKb <= 0) return null;
    let type = null;
    try {
        const checked = sdk?.wallet?.validateAddress?.(source);
        if (checked?.valid && typeof checked.type === 'string') type = checked.type.toLowerCase();
    } catch {
        // Fall back to the descriptor below. Address validation is optional.
    }
    if (!type && typeof descriptor?.defaultAddressType === 'string') {
        type = descriptor.defaultAddressType.toLowerCase();
    }
    if (!type && descriptor?.coin === 'dogecoin') type = 'p2pkh';
    const bytes = INPUT_VBYTES[type] || null;
    if (!bytes) return null;
    return (BigInt(feePerKb) * BigInt(bytes) + 999n) / 1000n;
}

/**
 * The encoder's INSUFFICIENT_FUNDS details, however the error reached us.
 *
 * The SDK wraps a JSON-RPC error as SDKEncoderError with the raw error object
 * on `details.rpcError` and its `data` payload also on `details.context`; the
 * encoder puts the reason and the numbers in that `data`. Both spellings are
 * read because only one of them is load-bearing in any given SDK version, and
 * a missed payload here silently degrades Max back to the defect.
 *
 * @param {unknown} err
 * @param {{ feeOnly?: boolean }} [opts]  `feeOnly`: read a transaction that pays nothing but its fee as well
 * @returns {{ available: bigint, outputs: bigint, fee: bigint } | null}
 */
export function insufficientFundsQuote(err, { feeOnly = false } = {}) {
    if (!err || typeof err !== 'object') return null;
    const details = /** @type {any} */ (err).details;
    const candidates = [details?.context, details?.rpcError?.data, /** @type {any} */ (err).data];
    for (const data of candidates) {
        if (!data || typeof data !== 'object') continue;
        if (data.reason !== INSUFFICIENT_FUNDS) continue;
        const available = exactSats(data.available);
        const outputs = exactSats(data.outputs);
        const fee = exactSats(data.fee);
        if (available == null || outputs == null || fee == null) continue;
        if (available <= 0n || fee <= 0n || outputs < 0n || (outputs === 0n && !feeOnly)) continue;
        return { available, outputs, fee };
    }
    return null;
}

/**
 * @typedef {object} MaxSendableQuote
 * @property {string} maxSats     the amount Max should offer, in satoshis
 * @property {string} feeSats     the network fee the resulting send will pay
 * @property {string} inputSats   satoshis the encoder selected (its own utxo view, not the balance API's)
 * @property {string} otherOutputSats  value of outputs the pipeline adds besides the payment (ADS, protocol fee)
 * @property {any[]} utxos        exact economical input set the real send must use
 * @property {string} leftBehindSats  uneconomical input value intentionally left at the address
 * @property {'encoder-quote'} source
 * @property {boolean} [coinsHeld]  every coin at the address is held by another send from this wallet
 * @property {boolean} [changePending]  with `coinsHeld`: those sends went out and only their change is missing
 * @property {boolean} [heldForLargeSend]  with `coinsHeld`: an unfinished large send set them aside
 * @property {boolean} [heldForUpload]  with `coinsHeld`: an unfinished upload set them aside
 */

/**
 * Price a "send everything at this address" transaction with the encoder that
 * will build it.
 *
 * Native-coin sends only: a token send moves a ledger balance and its Max is
 * the balance itself, with no fee to subtract.
 *
 * @param {object} args
 * @param {import('../sdk/SDKRegistry.js').SDKRegistry} args.sdkRegistry
 * @param {import('../registry/index.js').ChainRegistry} args.chainRegistry
 * @param {import('../storage/Vault.js').Vault} args.vault
 * @param {string} args.chainId
 * @param {string} args.source           the spending address
 * @param {string} args.destination      where the sweep pays; its script type is part of the price
 * @param {object} args.encoderOpts      pubkey/change/feePerKb/rbf, exactly as the real compose gets them
 * @param {AbortSignal} [args.signal]
 * @returns {Promise<MaxSendableQuote | { trackerCatchingUp: string } | null>}   null when the encoder
 *   could not be made to answer; `trackerCatchingUp` holds the refusal code while its coin list
 *   is behind
 */
export async function quoteMaxSendable({
    sdkRegistry, chainRegistry, vault, chainId, source, destination, encoderOpts, signal,
} = {}) {
    let descriptor;
    let sdk;
    try {
        descriptor = chainRegistry?.get?.(chainId);
        sdk = sdkRegistry?.get?.(chainId);
    } catch {
        return null;
    }
    const ticker = tickerForCoin(descriptor?.coin);
    if (!ticker) return null;
    if (typeof source !== 'string' || !source.trim()) return null;
    if (typeof destination !== 'string' || !destination.trim()) return null;

    if (!sdk?.encoder) return null;

    // The probe's payment output has to be big enough that no prefix of the
    // input set can cover it, or the encoder stops selecting early and prices a
    // SMALLER transaction than the sweep will be - which would under-quote the
    // fee and make the send unbuildable. The address's own utxo total is the
    // smallest value guaranteed to do that, and it comes from the same tracker
    // the compose selects from.
    let utxoTotal;
    let leftBehind = 0n;
    let rows;
    try {
        const hasSelection = Array.isArray(encoderOpts?.utxos);
        const res = hasSelection ? encoderOpts.utxos : await sdk.encoder.getUTXOs(source.trim());
        rows = utxoListOf(res);
        if (!rows || rows.length === 0) return null;
        const spendCost = inputSpendCost(sdk, descriptor, source.trim(), encoderOpts?.feePerKb);
        utxoTotal = 0n;
        const economical = [];
        for (const row of rows) {
            const value = exactSats(row?.value);
            if (value == null || value < 0n) return null;
            if (spendCost != null && value <= spendCost) {
                leftBehind += value;
                continue;
            }
            economical.push(row);
            utxoTotal += value;
        }
        rows = economical;
    } catch (err) {
        // Named so the form can ask again or say why; every other failure is no quote.
        return isTrackerCatchingUp(err) ? { trackerCatchingUp: encoderErrorCode(err) } : null;
    }
    if (utxoTotal <= 0n || rows.length === 0) {
        return leftBehind > 0n ? {
            maxSats: '0',
            feeSats: '0',
            inputSats: '0',
            otherOutputSats: '0',
            utxos: [],
            leftBehindSats: leftBehind.toString(),
            source: 'encoder-quote',
        } : null;
    }

    const probeSats = utxoTotal;
    const actionData = {
        action: 'SEND',
        params: {
            TICK: ticker,
            AMOUNT: coinDecimalFromSats(probeSats),
            DESTINATION: destination.trim(),
        },
    };

    let quote = null;
    let built = null;
    try {
        built = await composeForConfirm({
            sdkRegistry, chainRegistry, vault, chainId, actionData,
            encoderOpts: { ...encoderOpts, utxos: rows },
            // A probe is never shown or signed, so it plans the donation the
            // send would carry without claiming the queue from a real review.
            source: source.trim(), signal, claimAds: false,
        });
    } catch (err) {
        quote = insufficientFundsQuote(err);
    }
    if (built) {
        // A successful compose reserves its inputs. The probe is discarded,
        // so release that reservation before refusing the impossible result.
        try {
            await built.releaseEncoderInputs?.();
        } catch {
            // A failed cleanup still has to settle here, not escape as an
            // unhandled rejection from an optional quote.
        }
        return null;
    }
    if (!quote) return null;
    if (quote.available > utxoTotal) return null;

    // Outputs the pipeline added on top of the payment (an ADS donation, a
    // native-coin protocol fee). They are paid out of the same coins, so the
    // sweep has to leave room for them too.
    const otherOutputs = quote.outputs - probeSats;
    if (otherOutputs < 0n) return null;

    const payableSats = quote.available - quote.fee - otherOutputs;
    const maxSats = payableSats > 0n ? payableSats : 0n;

    return {
        maxSats: maxSats.toString(),
        feeSats: quote.fee.toString(),
        inputSats: quote.available.toString(),
        otherOutputSats: otherOutputs.toString(),
        utxos: rows,
        leftBehindSats: leftBehind.toString(),
        source: 'encoder-quote',
    };
}
