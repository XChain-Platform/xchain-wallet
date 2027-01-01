// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// nativeFeePreflight: hard client-side guardrail for native-coin protocol fees.
//
// A protocol fee normally paid in the XCHAIN token can instead be paid in the native coin
// (BTC/LTC/DOGE) at the USD-equivalent, by adding an on-chain output to the chain's
// FEE_DESTINATION. Unlike an XCHAIN-balance fee (debited only when the action succeeds), a
// native-coin fee is a REAL on-chain payment that is FORFEITED if the action is rejected (no
// refund). So before we ever sign/broadcast a native-fee transaction we run the indexer's
// read-only pre-flight (`sdk.quoteNativeFee`, proxied through the explorer) and REFUSE to build
// one that can't be priced or sized correctly:
//   - supported === false → the indexer can't price this action's fee (client should pay in XCHAIN)
//   - valid === false      → the oracle price is missing/stale, or a proposed output is too small
// When the quote is good we size the FEE_DESTINATION output to at least the chain's dust floor.
// Consensus accepts that payment because native protocol fees have a minimum but no maximum.
//
// a later change added a THIRD answer, `valid === null` (`staticQuote:true, validated:false`): the VM
// actions (DEPLOY/EXECUTE) are priced from the indexer's gas schedule WITHOUT a dry-run, because
// the public pre-flight will not run caller-supplied VM code. The fee is authoritative, so the
// output can be sized and the transaction broadcast; what was never judged is whether the action
// ITSELF will be accepted. That is a payable answer, not a refusal, and it is the only way those
// two are payable in coin at all. The forfeiture risk is
// real and unhedged there, so a form that submits on a null verdict must SAY so:
// NATIVE_FEE_UNVERIFIED_NOTICE is that sentence.
//
// Both build paths (submitWithSigner for sign+broadcast; buildActionPsbt for watcher/unsigned) call
// this single helper, so the guardrail covers every action surface.

import { satsResponseAmount } from './amountValidation.js';
import { isNativeFeeMandatory } from '../registry/nativeFee.js';
import { nativeFeeOutputOf } from '../flows/nativeFeeLane.js';
import { BatchExecuteGasError, assertBatchExecuteGasSafe } from '../flows/batchExecuteGas.js';
import {
    actionRefusalCanChange, contractActionKind, feeQuoteIsBusy, feeQuoteIsDefiniteRefusal, quoteNativeFeeAfterBusy,
    SDK_QUOTE_CALLS,
} from '../flows/feeQuoteRetry.js';
import { t } from '../i18n/index.js';
import '../i18n/locales/en/preflightCopy.js';
import {
    bridgeOutNotOpenMessage,
    crossChainOffersNotOpenMessage,
    isBridgeOutRefusal,
} from '../shared/utils/preflightFindingKey.js';
import { selectDeployConstructorFee } from '../flows/deployFeeQuote.js';
import {
    NATIVE_FEE_SAFETY_REFUSAL,
    nativeFeeSafetyError,
    nativeFeeSafetyLimitFor,
} from './feeSafety/limits.js';

// Consensus fee destinations copied from the SDK coin registry. The remote quote may
// confirm this address, but it never chooses it. Selecting by the SDK's local chain identity
// keeps a reply from choosing both the network and the destination it wants us to pay.
export const FEE_DESTINATION_BY_CHAIN = Object.freeze({
    'bitcoin-mainnet': '1FeesxM9LTEjBYVTkynK6jfDBgvksuh2WL',
    'bitcoin-testnet': 'mfees5QurRs5BHXofdGpTG5pXB6uC6R8RU',
    'bitcoin-regtest': 'mfeesX6rLE6V3WPg9tsbL2fHNS7E4rDAim',
    'litecoin-mainnet': 'Lfees7tszAx5Gqam2fuqf6biaX3LXafM4H',
    'litecoin-testnet': 'mfeeskqGYw3wXYqMZFnUxBwGposEvjziRW',
    'litecoin-regtest': 'mfeesJdVLx23zhtsCveA8EEfmHX7qSV2Ls',
    'dogecoin-mainnet': 'DFeesjvoMoVqd9UDuwDSAxzHMF5xZFgeG9',
    'dogecoin-testnet': 'nfeesoodkv5UTFXcDeKcUU95QHFiK2Ggo7',
    'dogecoin-regtest': 'mfees5pa2HwNBonk5vG23aDWkN9fuDJib4',
});

const CHAIN_BY_EXPLORER_COIN = Object.freeze({
    BTC: 'bitcoin-mainnet',
    TBTC: 'bitcoin-testnet',
    RBTC: 'bitcoin-regtest',
    LTC: 'litecoin-mainnet',
    TLTC: 'litecoin-testnet',
    RLTC: 'litecoin-regtest',
    DOGE: 'dogecoin-mainnet',
    TDOGE: 'dogecoin-testnet',
    RDOGE: 'dogecoin-regtest',
});

/**
 * Thrown to refuse a native-coin-fee transaction that would forfeit the fee on-chain.
 * `reason` is 'unsupported' (indexer can't price it), 'invalid' (stale price / bad sizing),
 * 'increased' (the signing-time quote exceeded the approved amount), or 'dust'. Dust remains
 * readable from serialized boundary errors while this helper rounds its own output up to the
 * relay floor.
 */
export class NativeFeeForfeitError extends Error {
    /** @param {{ reason: 'unsupported' | 'invalid' | 'increased' | 'dust', quote: object | null }} fields */
    constructor({ reason, quote }) {
        // The amount rides in the MESSAGE, not just in `quote`: a form in the popup receives
        // this error across the messaging boundary, which keeps only { name, message }, and
        // "too small to send" is a much weaker sentence when it cannot say how small.
        const detail = reason === 'dust' && quote && quote.requiredFeeNative
            ? `${quote.requiredFeeNative} is below the dust threshold`
            : (quote && quote.error) ? quote.error : reason;
        super(`native-coin fee pre-flight failed (${reason}): ${detail}`);
        this.name = 'NativeFeeForfeitError';
        this.reason = reason;
        this.quote = quote || null;
    }
}

/**
 * The sentence to show a user when a NativeFeeForfeitError stopped their submission.
 *
 * The advice depends on whether the chain HAS another fee lane. On Bitcoin the fee can
 * fall back to an XCHAIN balance, so "turn it off" is a real fix. Where the native-coin
 * output is the only way to pay (`mandatory`), telling the user to turn it off would send
 * them to build a transaction the network rejects outright.
 *
 * The Bitcoin advice names the control by the words printed beside it
 * (`nativeFeeToggleLabel`, the same string the form's row renders) rather than a generic
 * "turn it off" that matches nothing the user can find on the form, and, on a test network,
 * says where the XCHAIN it sends the user to comes from: on mainnet a refused native-fee
 * pre-flight forfeits the fee output if signed anyway, so the advice has to be something
 * the user can actually act on.
 *
 * @param {{ reason?: string } | null | undefined} err   the NativeFeeForfeitError
 * @param {{ coinTicker?: string, mandatory?: boolean, chainId?: string, networkKind?: string }} [chain]
 *   `chainId` ('bitcoin-testnet') or `networkKind` ('testnet') - either one tells the message
 *   whether XCHAIN is mintable by anyone here; omitting both just drops that sentence.
 *   `xchainAccepted` is true when the chain's servers also take the fee from an XCHAIN
 *   balance: a screen that always pays in coin then must not call coin the only way.
 * @returns {string}
 */
export function nativeFeeErrorMessage(
    err, { coinTicker, mandatory = false, chainId, networkKind, xchainAccepted = false } = {},
) {
    const coin = coinTicker || 'the native coin';
    const reason = forfeitReason(err);
    // Only ever appended to the Bitcoin advice: XCHAIN is issued on the bitcoin
    // chain alone, and reaches any other chain over the bridge, never by minting.
    const mint = mandatory || isNativeFeeMandatory(chainId || coinTicker)
        ? '' : xchainMintHint({ chainId, networkKind });
    const untick = `Untick "${nativeFeeToggleLabel(coinTicker)}" on the form to pay it from your `
        + 'XCHAIN balance instead.';
    if (reason === 'increased') {
        return t(
            'preflightCopy.nativeFee.increasedAfterApproval',
            {},
            'The protocol fee went up after you approved it. Nothing was sent. Ask the site to try again.',
        );
    }
    if (reason === 'dust') {
        const quoted = (err && err.quote && err.quote.requiredFeeNative)
            || dustAmountFromMessage(err);
        const amount = quoted ? ` (${quoted} ${coin})` : '';
        if (mandatory && xchainAccepted) {
            return t('preflightCopy.nativeFee.coinPaymentTooSmall', { amount, coin });
        }
        return mandatory
            ? `This action's protocol fee${amount} is too small to send as a ${coin} payment, and ${coin} is ` +
              `the only way to pay a protocol fee on this network, so it cannot be submitted here.`
            : `This action's protocol fee${amount} is too small to send as a ${coin} payment - the network will ` +
              `not relay it. ${untick}${mint}`;
    }
    if (reason === 'unsupported') {
        // A batch with an unpriced step is refused for that step, not for a missing price.
        const batch = mandatory ? batchFeeRefusal(err) : null;
        if (batch && xchainAccepted) {
            return batch.subAction === 'EXECUTE'
                ? t('preflightCopy.nativeFee.batchContractCallInCoin', { coin })
                : t('preflightCopy.nativeFee.batchStepUnpricedInCoin', { coin });
        }
        if (batch) {
            return batch.subAction === 'EXECUTE'
                ? t('preflightCopy.nativeFee.batchContractCall', { coin })
                : t('preflightCopy.nativeFee.batchStepUnpriced', { coin });
        }
        if (mandatory && xchainAccepted) {
            return t('preflightCopy.nativeFee.coinPaymentUnpriced', { coin });
        }
        return mandatory
            ? `This action cannot be submitted on this network: its protocol fee has no ${coin} price, ` +
              `and ${coin} is the only way to pay a protocol fee here.`
            : `Paying the protocol fee in ${coin} is not available for this action. ${untick}${mint}`;
    }
    // `invalid` covers price failures, changeable chain state, and permanent action
    // defects. The indexer's own verdict rides in the message, so read it back and
    // let it decide instead of blaming every rejection on the price feed.
    // Found live: a stake larger than the balance answered `invalid: insufficient funds
    // (AMOUNT)`, and the wallet said the LTC fee price was temporarily unavailable.
    const detail = invalidDetailFromMessage(err);
    // A base-only EXECUTE quote is about gas, not price, and it is temporary: the next
    // quote usually finishes its dry run.
    if (detail === BASE_ONLY_EXECUTE_ERROR) {
        return 'The network could not estimate the gas this contract call needs, so it quoted only '
            + 'the base fee. Paying that could run the call out of gas and lose the fee, so nothing '
            + 'was signed or sent. Try again in a moment.';
    }
    if (/^native protocol fee quote \d+ sats exceeds wallet safety limit \d+ sats$/.test(detail || '')) {
        return NATIVE_FEE_SAFETY_REFUSAL;
    }
    // The USER-ORACLE verdicts have to be read before the price heuristic below,
    // because they are the one family that contains the words the heuristic looks
    // for while being neither temporary nor about the validator price feed
    // (D-146). `ORACLE_ADDRESS (no effective oracle price)` matched both "oracle"
    // and "price", so a Mode B dispenser pointed at a quote that has not matured
    // was reported as "the LTC fee price is temporarily unavailable. Try again in
    // a moment" - and a moment is 24 hours short.
    const oracleCopy = oracleVerdictMessage(detail, coin);
    if (oracleCopy) return oracleCopy;
    if (detail === 'GET_COIN (cross-chain not enabled)') {
        const notice = crossChainOffersNotOpenMessage({ data: { chainId, networkKind } });
        return `${notice} Nothing was signed or sent.`;
    }
    if (feeQuoteIsBusy(err)) return t('preflightCopy.contractQuote.busy');
    if (isBridgeOutRefusal(detail)) {
        return `${bridgeOutNotOpenMessage({ data: { chainId, networkKind } })} Nothing was signed or sent.`;
    }
    if (detail && !PRICE_REJECTION.test(detail)) {
        const finalAdvice = actionRefusalCanChange(detail)
            ? ''
            : ' Waiting will not change this, so adjust the action and try again.';
        return `The network would refuse this action as it stands: ${detail}. Nothing was signed or sent.${finalAdvice}`;
    }
    const stale = `The ${coin} fee price is temporarily unavailable. Try again in a moment`;
    return mandatory
        ? `${stale}.`
        : `${stale}, or ${untick.charAt(0).toLowerCase()}${untick.slice(1)}${mint}`;
}

/**
 * The words printed beside the native-fee control, and the only name a message may
 * call it by.
 *
 * Lives here rather than in flows/protocolFeeRow.js, which renders the row, because
 * protocolFeeRow already imports this module and a message that names the control has to
 * be unable to drift from it. Copying the sentence into either file is how "turn off
 * native-coin fee payment" ended up pointing at a checkbox labelled "Pay protocol fee in
 * BTC".
 *
 * @param {string} [coinTicker]   BTC/LTC/DOGE; blank falls back to the generic phrasing
 * @returns {string}
 */
export function nativeFeeToggleLabel(coinTicker) {
    return `Pay protocol fee in ${coinTicker || 'the native coin'}`;
}

/**
 * The sentence that says where XCHAIN comes from, on the networks where anyone can
 * mint it, and '' everywhere else.
 *
 * "Pay in XCHAIN instead" is only advice a tester can act on if they can get XCHAIN.
 * On mainnet that is a market purchase and none of the wallet's business; on testnet and
 * regtest XCHAIN is mint-by-anyone (see MintForm's token picker note and the Developer
 * Mode faucet row), so the wallet can name the screen that does it. The path is the one
 * the shells actually render: All actions opens the Token Actions page, whose Mint entry
 * is the MINT form (shared/actionEntries.js).
 *
 * @param {{ chainId?: string, networkKind?: string }} where
 * @returns {string}   a leading-space sentence, or ''
 */
function xchainMintHint({ chainId, networkKind } = {}) {
    const kind = String(networkKind || networkKindFromChainId(chainId) || '').toLowerCase();
    if (kind !== 'testnet' && kind !== 'regtest') return '';
    return ' Anyone can mint XCHAIN on this test network: open All actions > Mint,'
        + ' pick XCHAIN and mint yourself some (you pay only the network fee).';
}

// The network half of a chain id, which the registry writes as '<coin>-<network>'
// (registry/nativeFee.js parses the coin half of the same string). Parsed here rather
// than looked up, so this module keeps importing nothing: an id whose tail is not one of
// the three known networks answers null, and the caller simply says nothing about minting.
const NETWORK_KINDS = new Set(['mainnet', 'testnet', 'regtest']);
function networkKindFromChainId(chainId) {
    const parts = String(chainId || '').trim().toLowerCase().split('-');
    const tail = parts.length > 1 ? parts[parts.length - 1] : '';
    return NETWORK_KINDS.has(tail) ? tail : null;
}

// Whether an indexer verdict is about the price feed. Other changeable refusal
// strings are classified separately below.
const PRICE_REJECTION = /price|oracle|stale/i;

/**
 * The sentence for an `ORACLE_ADDRESS (...)` verdict, or null when the verdict is
 * not one.
 *
 * These come from the oracle usage fee a Mode B dispenser owes its price
 * publisher, and they reach this function rather than oracleFeePreflight's own
 * error because the indexer's dry run performs that check too: on a chain where
 * the coin fee is the only lane, the native-fee quote refuses first and the
 * dedicated oracle pre-flight is never reached.
 *
 * Kept as an explicit table rather than a passthrough of the indexer's own words:
 * the verdict names a wire field and a stage, and each of the four has a different
 * remedy - one of which is "wait a day", one "wait a moment", and two "this wallet
 * built the transaction wrong".
 *
 * @param {string | null} detail   the indexer verdict, "invalid: " already stripped
 * @param {string} coin
 * @returns {string | null}
 */
function oracleVerdictMessage(detail, coin) {
    if (!detail || !/^ORACLE_ADDRESS\b/i.test(detail)) return null;
    if (/no effective oracle price|stale oracle price/i.test(detail)) {
        return t('preflightCopy.nativeFee.oraclePriceInactive');
    }
    if (/no validator price pairs with the oracle price/i.test(detail)) {
        return t('preflightCopy.nativeFee.oraclePricePairMissing', { coin });
    }
    if (/no validator price/i.test(detail)) {
        return t('preflightCopy.nativeFee.validatorPriceMissing', { coin });
    }
    if (/missing oracle fee output|insufficient oracle fee/i.test(detail)) {
        return 'This dispenser owes its price oracle a usage fee, and the amount this wallet '
            + 'attached does not satisfy the network. Nothing was signed or sent. Try again; if '
            + 'it keeps failing, the oracle repriced its fee mid-compose.';
    }
    return `The network would refuse this action as it stands: ${detail}. Nothing was signed or `
        + 'sent. Waiting will not change this, so adjust the action and try again.';
}

/**
 * The sentence for an OracleFeeUnpayableError, the refusal the oracle pre-flight
 * raises on the XCHAIN fee lane, where the native-fee quote never runs.
 *
 * The oracle fee quote carries the same indexer verdicts as the native-fee quote,
 * so the same table names the remedy. Only the three verdicts with a known remedy
 * are answered; anything else returns null so the caller's generic copy applies
 * rather than wire wording.
 *
 * @param {unknown} err
 * @param {{ coinTicker?: string }} [chain]
 * @returns {string | null}
 */
export function oracleFeeRefusalMessage(err, { coinTicker } = {}) {
    if (!err || typeof err !== 'object' || /** @type {any} */ (err).name !== 'OracleFeeUnpayableError') {
        return null;
    }
    const m = /oracle usage fee pre-flight failed \([a-z]+\): (.+)$/s
        .exec(String(/** @type {any} */ (err).message || ''));
    const detail = m ? m[1].trim().replace(/^invalid:\s*/i, '') : '';
    if (!/^ORACLE_ADDRESS\b/i.test(detail)
        || !/no effective oracle price|stale oracle price|no validator price|missing oracle fee output|insufficient oracle fee/i
            .test(detail)) {
        return null;
    }
    return oracleVerdictMessage(detail, coinTicker || 'the native coin');
}

// The indexer's verdict, recovered from the message the constructor built. Same
// boundary-survival reason as dustAmountFromMessage: the popup receives only
// { name, message }, so `quote` is gone by the time a form renders this. The leading
// "invalid: " the indexer prefixes its own verdicts with is stripped, since the sentence
// around it already says the action was refused.
export function invalidDetailFromMessage(err) {
    const m = /pre-flight failed \(invalid\): (.+)$/s.exec(String((err && err.message) || ''));
    if (!m) return null;
    const detail = m[1].trim().replace(/^invalid:\s*/i, '');
    return detail && detail !== 'invalid' ? detail : null;
}

// The refusal reason, read from the error however it reached us. A form running in the
// popup/extension gets this error back ACROSS the messaging boundary, whose envelope carries
// only `{ name, message }` (MessageHost.serializeError), so `err.reason` is undefined there and
// every refusal fell through to the "price is temporarily unavailable" default - including an
// unpriceable action, which is not temporary and is not about price. The constructor writes the
// reason into the message, so parse it back rather than adding a field the boundary would drop.
// The quoted amount the constructor wrote into a dust message, for the same
// boundary-survival reason `forfeitReason` parses the reason back out.
function dustAmountFromMessage(err) {
    const m = /\(dust\): ([0-9.]+) is below the dust threshold/.exec(String((err && err.message) || ''));
    return m ? m[1] : null;
}

const BATCH_REFUSAL = /not supported for BATCH\b(?: with an? ([A-Z_]+) sub-command)?/;

/**
 * The step a refused BATCH fee quote could not price, or null when the refusal is
 * not about a batch.
 *
 * The indexer prices a BATCH on LTC/DOGE from one dry run of its steps, but refuses
 * one that carries a step it will not run, naming it in `deniedSubAction` and in the
 * error text. The text is read too, because a popup form receives only the message.
 * An older indexer refused every BATCH without naming a step: `subAction` is null.
 *
 * @param {unknown} err   a NativeFeeForfeitError, whole or serialized
 * @returns {{ subAction: string | null } | null}
 */
export function batchFeeRefusal(err) {
    if (!err || forfeitReason(err) !== 'unsupported') return null;
    const quote = /** @type {any} */ (err).quote;
    const named = quote && quote.action === 'BATCH' && typeof quote.deniedSubAction === 'string'
        ? quote.deniedSubAction.trim().toUpperCase()
        : '';
    const m = BATCH_REFUSAL.exec(String(/** @type {any} */ (err).message || ''));
    if (!named && !m) return null;
    return { subAction: named || (m && m[1]) || null };
}

function forfeitReason(err) {
    if (!err) return null;
    if (typeof err.reason === 'string' && err.reason) return err.reason;
    const m = /pre-flight failed \(([a-z]+)\)/.exec(String(err.message || ''));
    return m ? m[1] : null;
}

/**
 * The caveat a form must show when its action is priced WITHOUT a verdict (`valid:null`).
 *
 * DEPLOY and EXECUTE are the two actions in that class. Every other action's quote
 * carries an accept/reject verdict, so "the quote came back good" also means "the indexer would
 * have taken it"; for these two it only means "this is the amount". The fee is spent on
 * broadcast either way, so the difference is entirely the user's to price in, and hiding it
 * would read as a guarantee the pre-flight never gave.
 */
export const NATIVE_FEE_UNVERIFIED_NOTICE =
    "The amount is exact, but the network doesn't check contract actions in advance, so it "
    + "can't tell you beforehand whether this one will be accepted. If it's rejected, the fee "
    + 'is still spent.';

/**
 * User-facing warning to surface on the review/sign screen whenever native-coin fee mode is on.
 */
export const NATIVE_FEE_WARNING =
    'You are paying the network protocol fee in the native coin. If this transaction is rejected ' +
    'by the network, that fee is forfeited and will NOT be refunded.';

/**
 * Ask the network about a contract action that pays its protocol fee in XCHAIN.
 * Only a final refusal of this action throws. A busy service, a missing verdict
 * or no answer returns, and the review says the action was not checked.
 *
 * @param {{ sdk: any, actionData: { action: string, params: object }, source?: string, signal?: AbortSignal, feeMode?: 'xchain' }} opts
 *   `feeMode` states the lane on a chain whose default is coin; elsewhere it is omitted
 * @returns {Promise<object | null>}
 */
export async function quoteContractActionInXchain({ sdk, actionData, source, signal, feeMode }) {
    if (typeof sdk?.quoteNativeFee !== 'function') return null;
    const quote = await quoteNativeFeeAfterBusy(sdk, actionData, { source, signal, feeMode }).catch(() => null);
    if (feeQuoteIsDefiniteRefusal(quote)) throw new NativeFeeForfeitError({ reason: 'invalid', quote });
    return quote;
}

// The network's answer for a batch that holds a contract call, as its public fee quote gives it.
const BATCHED_CALL_DENIED = Object.freeze({
    supported: false, valid: false, action: 'BATCH', deniedSubAction: 'EXECUTE',
    error: 'native fee quote not supported for BATCH with a EXECUTE sub-command',
});

/** The wallet's own refusal when the SDK will not quote a batched contract call, or null for any other error. */
export function batchedCallRefusal(err) {
    if (err?.name !== 'SDKConfigError') return null;
    if (err.code === 'BATCH_EXECUTE_GAS_UNSAFE') return new BatchExecuteGasError();
    if (err.code !== 'BATCH_EXECUTE_GAS_UNKNOWN') return null;
    const quote = err.details?.quote || BATCHED_CALL_DENIED;
    if (quote.supported === false) return new NativeFeeForfeitError({ reason: 'unsupported', quote });
    return quote.valid === false
        ? new NativeFeeForfeitError({ reason: 'invalid', quote })
        : new BatchExecuteGasError('unavailable');
}

/**
 * @param {Object} opts
 * @param {import('./XChainSDK.js').XChainSDK} opts.sdk
 * @param {{ action: string, params: object }} opts.actionData
 * @param {import('./submitWithSigner.js').SubmitEncoderOpts} [opts.encoderOpts]
 * @param {string} [opts.source]   spender address (used by the indexer for the fee quote)
 * @param {(phase: string, data: object) => void} [opts.onProgress]
 * @returns {Promise<{ encoderOpts: object, quote: object | null }>}
 *   When `encoderOpts.payFeeInNativeCoin` is falsy, returns the original encoderOpts and a null
 *   quote. Otherwise returns a COPY of encoderOpts with the FEE_DESTINATION output appended (and
 *   the internal `payFeeInNativeCoin` flag stripped so it isn't forwarded to the encoder), plus
 *   the validated quote. Throws NativeFeeForfeitError when the action can't be safely paid natively.
 */
export async function applyNativeFeePreflight({ sdk, actionData, encoderOpts = {}, source, onProgress, signal } = {}) {
    if (!encoderOpts.payFeeInNativeCoin) {
        if (encoderOpts.fundDeployConstructor === undefined) return { encoderOpts, quote: null };
        const { fundDeployConstructor: _ours, ...forEncoder } = encoderOpts;
        return { encoderOpts: forEncoder, quote: null };
    }
    if (!sdk || typeof sdk.quoteNativeFee !== 'function') {
        throw new Error('applyNativeFeePreflight: sdk.quoteNativeFee is unavailable');
    }
    if (signal && signal.aborted) throw new Error('aborted');

    if (typeof onProgress === 'function') onProgress('quoting_native_fee', {});

    // `signal` is forwarded when the SDK's quote method accepts it (the
    // compose-time quote can take seconds; Reject/close must be able to
    // abort it). Older SDKs ignore the extra option harmlessly.
    const contractAction = contractActionKind(actionData);
    let calls = 0;
    let quoted;
    try {
        quoted = contractAction
            ? await quoteNativeFeeAfterBusy(sdk, actionData, { source, signal, onCall: () => { calls += 1; } })
            : await sdk.quoteNativeFee(actionData, { source, signal });
    } catch (err) {
        const refusal = batchedCallRefusal(err);
        if (refusal) throw refusal;
        // Says that only the price read failed, so a caller may wait and ask again.
        if (err && typeof err === 'object') err.duringFeeQuote = true;
        throw err;
    }
    const quote = selectDeployConstructorFee(quoted, {
        sdk,
        action: actionData?.action,
        params: actionData?.params,
        fundConstructor: encoderOpts.fundDeployConstructor,
    });
    if (signal && signal.aborted) throw new Error('aborted');
    if (!quote || quote.supported === false) throw new NativeFeeForfeitError({ reason: 'unsupported', quote });
    if (contractAction && feeQuoteIsBusy(quote)) throw new NativeFeeForfeitError({ reason: 'invalid', quote });
    if (quote.valid === false) throw new NativeFeeForfeitError({ reason: 'invalid', quote });
    if (isBaseOnlyExecuteQuote(quote, actionData && actionData.action)) {
        throw new NativeFeeForfeitError({ reason: 'invalid', quote: { ...quote, error: BASE_ONLY_EXECUTE_ERROR } });
    }
    // A priced batch can still starve its contract call: the fee output never raises that call's gas.
    if (String(actionData?.action || '').trim().toUpperCase() === 'BATCH') {
        const { actionString } = sdk.actions.createAction(actionData);
        await assertBatchExecuteGasSafe({
            sdk, actionString, source, signal, batchQuote: quote, mayQuoteCall: calls < SDK_QUOTE_CALLS,
        });
    }

    const pinned = resolvePinnedFeeDestination(sdk);
    if (!pinned) {
        throw new NativeFeeForfeitError({
            reason: 'invalid',
            quote: { ...quote, error: 'cannot verify feeDestination because the SDK chain and network are unknown' },
        });
    }
    if (typeof quote.feeDestination !== 'string' || quote.feeDestination !== pinned.destination) {
        throw new NativeFeeForfeitError({
            reason: 'invalid',
            quote: { ...quote, error: `feeDestination does not match the pinned destination for ${pinned.chainId}` },
        });
    }

    // Relay policy rejects a positive output below dust, while protocol validation requires
    // only a minimum payment. Raise a small quote to the relay floor and carry both amounts so
    // approval-time re-quoting can distinguish necessary dust rounding from an accidental overpay.
    const quotedFeeSats = quotedFeeSatsOf(quote);
    const safetyLimitSats = nativeFeeSafetyLimitFor(sdk, actionData, quote);
    if (safetyLimitSats !== null && quotedFeeSats > safetyLimitSats) {
        throw new NativeFeeForfeitError({
            reason: 'invalid',
            quote: { ...quote, error: nativeFeeSafetyError(quotedFeeSats, safetyLimitSats) },
        });
    }
    const dustThreshold = resolveDustThreshold(sdk);
    // Refuse to size a positive fee against an unknown floor; guessing Bitcoin's 546 would pad a
    // Dogecoin or Litecoin fee to an output the node rejects. A zero quote builds no output.
    if (quotedFeeSats > 0 && dustThreshold === null) {
        throw new Error('applyNativeFeePreflight: cannot resolve the chain dust threshold (SDK has no network); '
            + 'refusing to size the native fee output');
    }
    const feeSats = quotedFeeSats > 0 ? Math.max(quotedFeeSats, dustThreshold) : quotedFeeSats;
    const approvedRaw = encoderOpts.approvedNativeFeeSats;
    if (approvedRaw !== undefined) {
        const approvedText = String(approvedRaw).trim();
        if (!/^\d+$/.test(approvedText)) {
            throw new NativeFeeForfeitError({
                reason: 'invalid',
                quote: { ...quote, error: 'the approved protocol fee amount is invalid' },
            });
        }
        if (BigInt(feeSats) > BigInt(approvedText)) {
            throw new NativeFeeForfeitError({
                reason: 'increased',
                quote: { ...quote, error: 'the protocol fee increased after approval' },
            });
        }
    }
    const payableQuote = feeSats > quotedFeeSats
        ? {
            ...quote,
            quotedFeeSats,
            quotedFeeNative: quote.requiredFeeNative,
            requiredFeeSats: feeSats,
            ...(quote.requiredFeeSatsExact != null ? { requiredFeeSatsExact: String(feeSats) } : {}),
            requiredFeeNative: nativeDecimalFromSats(feeSats),
            dustThresholdSats: dustThreshold,
        }
        : quote;

    const outs = Array.isArray(encoderOpts.customOutputs) ? encoderOpts.customOutputs.slice() : [];
    if (feeSats > 0) {
        // The output is read through nativeFeeOutputOf, the same rule the post-build output
        // check uses. Its address comes from the local pin after the quote proves an exact match.
        const feeOutput = nativeFeeOutputOf({ feeDestination: pinned.destination, requiredFeeSats: feeSats });
        if (!feeOutput) {
            throw new NativeFeeForfeitError({
                reason: 'invalid',
                quote: { ...quote, error: 'the fee quote names no fee destination address' },
            });
        }
        outs.push(feeOutput);
    }

    if (typeof onProgress === 'function') onProgress('native_fee_quoted', { quote: payableQuote });

    // Strip our own flag so it isn't forwarded to the encoder as an unknown param.
    const { payFeeInNativeCoin, approvedNativeFeeSats, fundDeployConstructor, ...rest } = encoderOpts;
    return { encoderOpts: { ...rest, customOutputs: outs }, quote: payableQuote };
}

/**
 * The refusal detail for a base-only EXECUTE quote. nativeFeeErrorMessage matches it by
 * this exact text, so the user is told about gas rather than about the price feed.
 */
export const BASE_ONLY_EXECUTE_ERROR =
    'the indexer could not estimate the gas this contract call needs and quoted only the base fee';

/**
 * True for the indexer's base-only EXECUTE answer, which the wallet must never pay.
 *
 * Once EXECUTE_NATIVE_METERED_GAS is armed, a native-paid EXECUTE runs only the gas its fee
 * output buys, and the quote dry-runs the call and adds a safety margin (`validated: true`).
 * When that dry run cannot finish, the indexer still answers with the base fee alone
 * (`valid: null`, `validated: false`, no `staticQuote`). Paying it runs the call on base gas,
 * and a call that needs more fails out of resource with the fee kept. The pre-gate schedule
 * quote carries `staticQuote: true` on every indexer since v0.23.4 and stays payable, because
 * before the gate the base fee buys the protocol gas ceiling.
 *
 * @param {object | null | undefined} quote
 * @param {string} [action]   the action being quoted; falls back to the quote's own echo
 * @returns {boolean}
 */
export function isBaseOnlyExecuteQuote(quote, action) {
    if (!quote || typeof quote !== 'object') return false;
    const named = action || quote.action || String(quote.actionString || '').split('|')[0];
    if (String(named || '').trim().toUpperCase() !== 'EXECUTE') return false;
    return quote.valid === null && quote.staticQuote !== true;
}

// The quoted amount in satoshis. Read from requiredFeeSatsExact, the decimal string the
// indexer derives the number from, whenever the reply carries it (v0.24.0 and later), and
// refused when the two disagree. A reply without it (older indexers) keeps the number.
function quotedFeeSatsOf(quote) {
    const sats = satsResponseAmount(quote.requiredFeeSats, {
        source: 'native fee quote',
        field: 'requiredFeeSats',
    });
    if (quote.requiredFeeSatsExact === undefined || quote.requiredFeeSatsExact === null) return sats;
    const exact = satsResponseAmount(String(quote.requiredFeeSatsExact), {
        source: 'native fee quote',
        field: 'requiredFeeSatsExact',
    });
    if (exact !== sats) {
        throw new NativeFeeForfeitError({
            reason: 'invalid',
            quote: { ...quote, error: 'the fee quote amounts disagree (requiredFeeSats vs requiredFeeSatsExact)' },
        });
    }
    return exact;
}

function resolvePinnedFeeDestination(sdk) {
    const configured = [sdk?.options?.network, sdk?.config?.network]
        .find((value) => typeof value === 'string' && FEE_DESTINATION_BY_CHAIN[value]);
    const routeCoin = sdk?.explorer?.coin;
    const chainId = configured || CHAIN_BY_EXPLORER_COIN[routeCoin];
    const destination = chainId && FEE_DESTINATION_BY_CHAIN[chainId];
    return destination ? { chainId, destination } : null;
}

function nativeDecimalFromSats(sats) {
    const whole = Math.floor(sats / 100000000);
    const fraction = String(sats % 100000000).padStart(8, '0');
    return `${whole}.${fraction}`;
}

// The dust floor per coin, in satoshis, mirroring xchain-sdk/src/coins/{BTC,LTC,DOGE}.js.
// It does not vary by network (mainnet, testnet and regtest all carry the same number),
// so the coin name alone determines it.
//
// This table is a COPY of the SDK's, and it exists because the popup has no SDK: the Send
// form has to answer "is this amount dust?" while the user is still typing, and reaching
// across the messaging boundary for a value that has not changed in the lifetime of any of
// these chains would buy nothing but a race. `resolveDustThreshold` below reads only the
// SDK's live number and never this copy, so this only ever governs the UI-side check.
export const DUST_THRESHOLD_SATS_BY_COIN = Object.freeze({
    bitcoin: 546,
    litecoin: 5460,
    dogecoin: 100000,
});

/**
 * The dust floor in satoshis for a chain-registry coin name ('bitcoin' / 'litecoin' /
 * 'dogecoin'), or null for anything unrecognized. Null means "cannot judge", so a caller
 * must not treat it as zero and let an amount through unchecked.
 *
 * @param {string | null | undefined} coin
 * @returns {number | null}
 */
export function dustThresholdForCoin(coin) {
    const dust = DUST_THRESHOLD_SATS_BY_COIN[String(coin || '').toLowerCase()];
    return Number.isFinite(dust) ? dust : null;
}

// The chain's dust threshold, read from the SAME coin registry the SDK builds its
// addresses and PSBTs from, so the refusal above tracks the network the transaction is
// actually going to. Returns null when the SDK was constructed without a network: null
// means "cannot judge", exactly as dustThresholdForCoin uses it, and the caller refuses
// rather than guessing, because any one coin's floor is too low for another coin and a
// too-low threshold would let exactly the doomed transaction through.
export function resolveDustThreshold(sdk) {
    try {
        const params = sdk && sdk.wallet && typeof sdk.wallet.getBitcoinNetwork === 'function'
            ? sdk.wallet.getBitcoinNetwork()
            : null;
        const dust = params && Number(params.dustThreshold);
        if (Number.isFinite(dust) && dust > 0) return dust;
    } catch { /* an unreadable network is the same as none: cannot judge */ }
    return null;
}
