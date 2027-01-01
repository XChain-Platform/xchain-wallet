// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// submitFailureMessage: the one place an authoring form turns a
// failed submit into a sentence.
//
// Two error shapes were reaching users as wire wording, on dozens of forms:
//
//   NativeFeeForfeitError - the native-coin protocol-fee pre-flight refused
//     before anything was signed. Its own message is built for logs
//     ("native-coin fee pre-flight failed (dust): 0.00002000 is below the
//     dust threshold"); nativeFeeErrorMessage is the sentence that says what
//     to do about it, and knows the advice differs where there
// is no XCHAIN lane to fall back to.
//
//   SDKEncoderError - the xchain-sdk encoder client refused or could not
//     complete the build, BEFORE anything was signed. Its message is written
//     for a developer ("no spendable UTXOs found for the funding address"), and
// until every one of its ten codes reached users as-is;
//     encoderErrorMessage is the sentence for each of them.
//
//   BroadcastFailedTransientError - the transaction IS signed and sitting in
//     the §49.5 rebroadcast queue. "Mint failed." is not what happened; the
//     user must know a signed copy exists so they do not submit a second one
//     (the §5.3.4 double-broadcast trap). The confirm pipeline turns this
//     into a resolved `{ queued: true }` result before a form's catch ever
//     sees it, so this branch is for the LEGACY submit path, which still
//     throws.
//
// Everything else falls through to the caller's own copy: `fallback` is the
// message the form would have shown, evaluated by the caller (humanizeError,
// a house-voice string, whatever it already had).
//
// The per-PATH point, which is the whole reason this exists: a form that
// imports the right helper and calls it on ONE of its submit paths is still
// broken on the other. found six forms that mapped the native-fee
// error in handleSign and not in the confirm path the wallet actually
// takes. Routing every path through one helper is what makes "did this form
// get swept?" a question with one answer.

import { nativeFeeErrorMessage, oracleFeeRefusalMessage } from '../../sdk/nativeFeePreflight.js';
import { encoderErrorMessage } from '../../sdk/encoderErrors.js';
import { explorerErrorMessage } from '../../sdk/explorerErrors.js';
import { knownSdkErrorMessage, unknownSdkErrorCode } from '../../sdk/sdkErrorMessages.js';
import { validationErrorMessage } from '../../sdk/validationErrors.js';
import { broadcastFailureKindFromError, isSpendConflictRejection, refusalNamesSentPayment } from '../../flows/broadcastPermanence.js';
import { OFFER_LIFECYCLE_REFUSAL } from '../../flows/marketExpiry.js';
import { groupRuleApplies } from '../../flows/deployOutcome.js';
import { isNativeFeeMandatory } from '../../registry/nativeFee.js';
import { xchainFeeKnownAccepted } from './feeScheduleCache.js';
import {
    BROADCAST_QUEUE_UNAVAILABLE_NAME,
    CHANGE_NOT_READY_CODE,
    changeNotReadyMessage,
    COINS_HELD_NAME,
    INPUTS_ALREADY_SPENT_NAME,
    NAME_SALE_IN_FLIGHT_NAME,
    broadcastQueueUnavailableMessage,
} from '../../flows/inputLiveness.js';
import { APPROVE_REFUSAL_NAME } from './approveRefusal.js';
import { humanizeError } from './humanizeError.js';
import { actionDisplayLabel } from './actionDisplayLabel.js';
import { checkActivityFirst } from '../alertCopy.js';
import { CHUNK_LANE_OPENER_RE } from './chunkLaneCopy.js';
import { USER_COPY_CODES, isShowableRefusal, protocolRefusalReason, userFacingMessage } from './userFacingMessage.js';
import { panicRefusalMessage } from '../safety/panicNotice.js';
import { SIGNATURE_MISMATCH_MESSAGE } from '../../signers/verifyInputSignatures.js';
import { t } from '../../i18n/index.js';
import { contractQuoteFailureMessage } from './contractQuoteFailure.js';
import '../../i18n/locales/en/flows.js';
import '../../i18n/locales/en/shell.js';
import '../../i18n/locales/en/screens/g16.js';
import '../../i18n/locales/en/screens/pinned21.js';

const NEXT_STEP_RE = /\b(?:add|check|choose|enter|give|reconnect|report|retry(?:ing)?|review|try|update|wait)\b/i;
const SIGNER_CANCELLED_RE = /\b(?:user (?:cancelled|canceled)|(?:cancelled|canceled) (?:by the user|on (?:the )?device)|user rejected on (?:the )?device)\b/i;

function isSignerCancellation(err) {
    if (!err || typeof err !== 'object') return false;
    const e = /** @type {any} */ (err);
    if (/^(?:Signer|User)Cancel(?:led|ed)Error$/.test(String(e.name || ''))) return true;
    return SIGNER_CANCELLED_RE.test(String(e.message || ''));
}

function composedFeeRateMessage(err) {
    if (!err || typeof err !== 'object' || /** @type {any} */ (err).name !== 'ComposedFeeRateError') return '';
    const e = /** @type {any} */ (err);
    const recovered = /\(chosen ([0-9]+(?:\.[0-9]+)?) sat\/vB; best ([0-9]+(?:\.[0-9]+)?) sat\/vB\)\.?$/
        .exec(String(e.message || ''));
    const chosenRate = Number(e.chosenRate ?? recovered?.[1]);
    const bestRate = Number(e.bestRate ?? recovered?.[2]);
    if (!Number.isFinite(chosenRate) || chosenRate <= 0 || !Number.isFinite(bestRate) || bestRate < 0) return '';
    const rate = bestRate.toFixed(2);
    return t(
        'screen.submitFailureMessage.composedFeeRate',
        { rate },
        "The network service won't build this transaction above {rate} sat/vB (counted the way miners count it). Pick {rate} sat/vB or lower, or try again later.",
    );
}

function signedFeeRateMessage(err) {
    if (!err || typeof err !== 'object' || /** @type {any} */ (err).name !== 'SignedFeeRateError') return '';
    return t(
        'screen.submitFailureMessage.signedFeeRate',
        {},
        'The second transaction for this action would pay less than the fee rate you chose. Nothing was sent. Choose another fee rate or try again.',
    );
}

function envelopeRecoveryUnsavedMessage(err) {
    if (!err || typeof err !== 'object' || /** @type {any} */ (err).name !== 'EnvelopeRecoveryUnsavedError') return '';
    return t(
        'screen.submitFailureMessage.envelopeRecoveryUnsaved',
        {},
        "Nothing was sent, because the wallet couldn't save the recovery details for this transaction. Check that this device has free storage space and try again, or choose another upload method if the form offers one.",
    );
}

const BLOCK_LIMIT_REFUSAL = 'invalid: BLOCK_LIMIT';

// The SDK's wait for a sent transaction puts this before the indexer's verdict.
const MINED_VERDICT_PREFIX = /^Action was indexed but marked invalid:\s*/;

/** False only for a block known to be below the height from which a multipart publish uses up its parts. */
function publishUsesUpParts(chainId, blockIndex) {
    return groupRuleApplies({ chainId, blockIndex: Number(blockIndex) > 0 ? blockIndex : null }) !== false;
}

/**
 * Copy for a contract call that was mined after the block's contract capacity
 * was already used. Match the indexer's complete verdict instead of inferring
 * this outcome from words that can occur in unrelated failures.
 *
 * @param {unknown} err
 * @param {{ coinTicker?: string, contractFeePaidInNativeCoin?: boolean,
 *   action?: string, refusedBeforeSigning?: boolean, multipartPublish?: boolean,
 *   chainId?: string, blockIndex?: number|string|null }} opts  blockIndex: the publish's block, when known
 * @returns {string}
 */
export function contractBlockLimitMessage(
    err, {
        coinTicker, contractFeePaidInNativeCoin, action, refusedBeforeSigning, multipartPublish,
        chainId, blockIndex,
    } = {},
) {
    if (refusedBeforeSigning === true) return '';
    const refusal = protocolRefusalReason(err);
    const raw = err && typeof err === 'object'
        ? String(/** @type {any} */ (err).message || '').trim()
        : (typeof err === 'string' ? err.trim() : '');
    if ((refusal || raw.replace(MINED_VERDICT_PREFIX, '')) !== BLOCK_LIMIT_REFUSAL) return '';

    const publishing = String(action || '').toUpperCase() === 'DEPLOY';
    const knownTicker = /^(?:BTC|LTC|DOGE)$/.test(String(coinTicker || ''));
    const knownNativeFee = contractFeePaidInNativeCoin === true && knownTicker;
    const possibleCoin = knownTicker ? coinTicker : 'BTC/LTC/DOGE';
    if (publishing) {
        if (multipartPublish === true) {
            if (publishUsesUpParts(chainId, blockIndex)) {
                if (knownNativeFee) {
                    return t(
                        'screen.submitFailureMessage.contractPublishBlockLimitPartsUsedNativeFee',
                        { coinTicker },
                        "The block had no room left for this contract, so it did not run. The network fee, the contract fee you paid in {coinTicker}, and the parts' own fees are already spent. Its parts are used up. To publish again, change the code or use another address.",
                    );
                }
                return t(
                    'screen.submitFailureMessage.contractPublishBlockLimitPartsUsed',
                    {},
                    "The block had no room left for this contract, so it did not run. The network fee is already spent, and the parts' own fees stay spent. Its parts are used up. To publish again, change the code or use another address.",
                );
            }
            if (knownNativeFee) {
                return t(
                    'screen.submitFailureMessage.contractPublishBlockLimitMultipartNativeFee',
                    { coinTicker },
                    "The block had no room left for this contract, so it did not run. The network fee, the contract fee you paid in {coinTicker}, and the parts' own fees are already spent. You can send it again.",
                );
            }
            return t(
                'screen.submitFailureMessage.contractPublishBlockLimitMultipart',
                {},
                "The block had no room left for this contract, so it did not run. The network fee is already spent, and the parts' own fees stay spent. You can send it again.",
            );
        }
        if (contractFeePaidInNativeCoin === false) {
            return t(
                'screen.submitFailureMessage.contractPublishBlockLimitXchainFee',
                {},
                'The block had no room left for this contract, so it did not run. No XCHAIN was charged. The network fee is already spent. You can send it again.',
            );
        }
        if (knownNativeFee) {
            return t(
                'screen.submitFailureMessage.contractPublishBlockLimitNativeFee',
                { coinTicker },
                'The block had no room left for this contract, so it did not run. The network fee, and the contract fee you paid in {coinTicker}, are already spent. You can send it again.',
            );
        }
        return t(
            'screen.submitFailureMessage.contractPublishBlockLimitUnknownFee',
            { coinTicker: possibleCoin },
            'The block had no room left for this contract, so it did not run. The network fee is already spent. If its contract fee was paid in {coinTicker}, that fee is already spent too. You can send it again.',
        );
    }
    if (contractFeePaidInNativeCoin === false) {
        return t(
            'screen.submitFailureMessage.contractBlockLimitXchainFee',
            {},
            'The block had no room left for this contract call, so it did not run. No XCHAIN was charged. The network fee is already spent. You can send it again.',
        );
    }
    if (knownNativeFee) {
        return t(
            'screen.submitFailureMessage.contractBlockLimitNativeFee',
            { coinTicker },
            'The block had no room left for this contract call, so it did not run. The network fee, and the contract fee you paid in {coinTicker}, are already spent. You can send it again.',
        );
    }
    return t(
        'screen.submitFailureMessage.contractBlockLimitUnknownFee',
        { coinTicker: possibleCoin },
        'The block had no room left for this contract call, so it did not run. The network fee is already spent. If its contract fee was paid in {coinTicker}, that fee is already spent too. You can send it again.',
    );
}

/**
 * The mined BLOCK_LIMIT notice for one normalized History entry. This is the
 * shared adapter for the compact History card and the shipped Action detail
 * page, including multipart DEPLOY formats and recorded contract-fee mode.
 *
 * @param {any} entry
 * @param {{ coinTicker?: string }} [options]
 * @returns {string}
 */
export function recordedContractBlockLimitMessage(entry, { coinTicker } = {}) {
    if (!(Number(entry?.blockIndex) > 0)) return '';
    const action = String(entry?.action || '').toUpperCase();
    if (action !== 'EXECUTE' && action !== 'DEPLOY') return '';
    const raw = entry?.raw && typeof entry.raw === 'object' ? entry.raw : {};
    const feeMode = Number(raw.fee_payment_mode ?? raw.FEE_PAYMENT_MODE ?? raw.feePaymentMode);
    // A recorded mode wins. Without one, Litecoin and Dogecoin took the fee in coin.
    const paidInCoin = feeMode === 1
        || (feeMode !== 2 && isNativeFeeMandatory(entry.chainId || coinTicker));
    const contractFeePaidInNativeCoin = paidInCoin ? true : feeMode === 2 ? false : undefined;
    const actionFormat = Number(raw.action_format ?? raw.ACTION_FORMAT ?? raw.actionFormat);
    return contractBlockLimitMessage(raw.status ?? raw.STATUS ?? entry?.status, {
        action,
        coinTicker,
        contractFeePaidInNativeCoin,
        multipartPublish: action === 'DEPLOY' && [2, 3, 4].includes(actionFormat),
        chainId: entry.chainId,
        blockIndex: entry.blockIndex,
    });
}

function compactActionableMessage(message) {
    const plain = message
        .replace(/,\s*quoting "[A-Z][A-Z0-9_]+"/g, '')
        .replace(
            /; retrying\./g,
            t('screen.submitFailureMessage.waitBeforeTryingAgain', {}, '; wait before trying again.'),
        );
    const sentences = plain.split(/(?<=[.!?])\s+/);
    if (sentences.length <= 2) return plain;

    const context = sentences.slice(0, -1).map((sentence, index) => {
        const clause = sentence.replace(/[.!?]+$/, '');
        return index === 0 ? clause : clause.charAt(0).toLowerCase() + clause.slice(1);
    }).join('; ');
    return `${context}. ${sentences.at(-1)}`;
}

function safeBuildMessage(message, generic) {
    const safe = userFacingMessage(message, generic);
    const actionable = NEXT_STEP_RE.test(safe)
        ? safe
        : t(
            'screen.submitFailureMessage.reviewForm',
            { message: safe },
            '{message} Review the form and try again.',
        );
    return compactActionableMessage(actionable);
}

/**
 * A native-coin fee refusal, recognised however it reached us.
 *
 * The name survives the messaging boundary (that envelope carries only
 * `{ name, message }`), and the message pattern is the belt-and-braces case
 * for an error that was re-wrapped on the way.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
function isNativeFeeForfeit(err) {
    if (!err || typeof err !== 'object') return false;
    const e = /** @type {any} */ (err);
    if (e.name === 'NativeFeeForfeitError') return true;
    return /native-coin fee pre-flight failed \(/.test(String(e.message || ''));
}

/**
 * True when the fee pre-flight stopped on the network's own verdict about the
 * action, rather than on a price, a busy service or a wallet rule.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isNetworkRefusal(err) {
    return isNativeFeeForfeit(err) && /pre-flight failed \((?:unsupported\)|invalid\): (?:invalid:|(?:reverted|failed|out_of_resource)$))/
        .test(String(/** @type {any} */ (err).message || ''));
}

/**
 * A watcher-lane refusal for an action the encoder chunked.
 *
 * Keyed on `name` and then on the message, for the same boundary-survival
 * reason `isNativeFeeForfeit` is: the popup receives only `{ name, message }`
 * (MessageHost.serializeError), so `instanceof` is gone by the time a form
 * classifies this and a class check would silently never match in the shell
 * where it matters most.
 *
 * It needs its own branch rather than falling through to the tail, because the
 * tail prefers each form's `fallback` over the raw message - so the sentence
 * this error exists to deliver ("a watch-only wallet cannot complete that
 * sequence, and broadcasting the half spends coin for nothing") would be
 * replaced by "Dispenser creation failed." That is the D-121 shape: a message
 * written carefully and then discarded one layer up.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isWatcherChunkLane(err) {
    if (!err || typeof err !== 'object') return false;
    const e = /** @type {any} */ (err);
    if (e.name === 'WatcherChunkLaneError') return true;
    // Same shape and the same remedy sentence: the chunk lane refused
    // pre-dispatch because the injected hardware/remote signer cannot sign
    // the reveal (submitWithSigner.js#HardwareChunkLaneError).
    if (e.name === 'HardwareChunkLaneError') return true;
    if (e.name === 'MultipartSignerCapabilityError') return true;
    if (e.name === 'LargeMultiSendSignerCapabilityError') return true;
    // Same shape: a single-encode compose refused a TAPROOT envelope it cannot
    // carry (submitWithSigner.js#EnvelopeConfirmLaneError).
    if (e.name === 'EnvelopeConfirmLaneError') return true;
    return CHUNK_LANE_OPENER_RE.test(String(e.message || ''));
}

/**
 * A confirm-lane tamper refusal (flows/confirmChecks.js#TamperDetectedError),
 * keyed on name because only `{ name, message }` crosses the messaging boundary
 * (MessageHost.serializeError); the code covers an in-process caller.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
function isTamperDetected(err) {
    if (!err || typeof err !== 'object') return false;
    const e = /** @type {any} */ (err);
    return e.name === 'TamperDetectedError' || e.code === 'TAMPER_DETECTED';
}

/**
 * The heading for a transaction that was signed and then failed to reach a
 * node. Shared by every queued done screen so they say one thing.
 */
export const SIGNED_NOT_BROADCAST_TITLE = t(
    'screen.submitFailureMessage.signedNotBroadcastTitle',
    {},
    'Signed. Not broadcast yet.',
);

/**
 * The sentence for a signed transaction that no node has taken. Shared with
 * ResultScreen's hint so the two surfaces agree.
 *
 * Nothing in the wallet re-broadcasts on its own. The only caller of the
 * broadcast route is the user pressing "Broadcast now" in
 * QueuedBroadcastBanner; what the wallet does on its own is show a toast when
 * reachability flips back to normal. So the copy promises exactly that, a
 * reminder, and says who does the sending. Change it only alongside a real
 * auto-drain; test/smoke/ui/queued-broadcast-copy.smoke.js fails if the two
 * disagree.
 */
export const SIGNED_NOT_BROADCAST_MESSAGE =
    t(
        'screen.pinned21.submit.signedNotBroadcast',
        undefined,
        'Your transaction is signed but could not reach the network. It is waiting in the '
            + 'queued-transactions banner and only goes out when you broadcast it from there; the '
            + 'wallet reminds you when the network is back. Do not submit this again.',
    );

/**
 * The warning for a signed transaction that could not be saved to the queue
 * and exists only in the current window until the user preserves it.
 */
export const SIGNED_NOT_BROADCAST_UNSAVED_WARNING =
    t(
        'screen.pinned21.submit.signedNotBroadcastUnsaved',
        undefined,
        'Your signed transaction could not be saved to the queue. It is held only in this window '
            + 'and will be lost if the window closes. Broadcast it now from the queued-transactions '
            + 'banner, or copy the signed bytes first.',
    );

export function browserWalletStorageFailureMessage(reason) {
    return t(
        'screen.pinned21.wipe.browser',
        {
            reason: reason || t(
                'screen.pinned21.wipe.browserNoReason',
                undefined,
                'the browser did not say why',
            ),
        },
        "Couldn't clear the wallet data this browser stores: {reason}",
    );
}

export function appWalletStorageFailureMessage(reason) {
    return t(
        'screen.pinned21.wipe.appFailure',
        {
            reason: reason || t(
                'screen.pinned21.wipe.appNoReason',
                undefined,
                'the app did not say why',
            ),
        },
        "Couldn't clear the wallet data this app stores on your computer: {reason}",
    );
}

let queuedResultHandoff = null;

export function setQueuedResultHandoff(result) {
    queuedResultHandoff = result;
}

export function readQueuedResultHandoff() {
    return queuedResultHandoff;
}

export function clearQueuedResultHandoff() {
    queuedResultHandoff = null;
}

const NETWORK_FEE_TOO_LOW_MESSAGE = t(
    'screen.submitFailureMessage.networkFeeTooLow',
    {},
    'The network rejected this transaction because its fee is too low.',
);

function isCommitFeeTooLowBroadcast(err) {
    const message = err && typeof err === 'object'
        ? String(/** @type {any} */ (err).message || '')
        : (typeof err === 'string' ? err : '');
    return /^broadcast failed \(commit\):/i.test(message.trim())
        && /\b(?:min(?:imum)?[-\s]+relay[-\s]+fee|fee[-\s]+too[-\s]+low|insufficient[-\s]+fee)\b/i.test(message);
}

// Read the per-chain action gates' refusals (registry/actions.js and the nested
// BATCH check) off the message alone, since only `{ name, message }` crosses the
// messaging boundary; the thrown text keeps the composer name and chain id for logs.
const CHAIN_GATE_PREFIX = '^[A-Za-z][A-Za-z0-9]*: ';
const BITCOIN_ONLY_RE = new RegExp(`${CHAIN_GATE_PREFIX}([A-Z_]+) version (\\d+) is accepted on Bitcoin only, not on \\S+$`);
const NOT_ON_BITCOIN_RE = new RegExp(`${CHAIN_GATE_PREFIX}([A-Z_]+) version (\\d+) is not accepted on Bitcoin$`);
const VALIDATOR_LANE_RE = new RegExp(`${CHAIN_GATE_PREFIX}validator staking actions are accepted on Bitcoin only, not on \\S+$`);
const NESTED_VERSION_RE = new RegExp(`${CHAIN_GATE_PREFIX}([A-Z_]+) version is unreadable in a nested sub-action$`);

/**
 * The sentence for a per-chain action-gate refusal, or null for any other error.
 *
 * @param {unknown} err
 * @returns {string | null}
 */
export function chainGateErrorMessage(err) {
    const message = (err && typeof err === 'object')
        ? String(/** @type {any} */ (err).message || '').trim()
        : (typeof err === 'string' ? err.trim() : '');
    if (!message) return null;
    let m = BITCOIN_ONLY_RE.exec(message);
    if (m) {
        return t(
            'screen.submitFailureMessage.bitcoinOnly',
            { action: actionDisplayLabel(m[1]), version: m[2] },
            '{action} version {version} works only on Bitcoin. Send it from a Bitcoin address, or remove that action.',
        );
    }
    m = NOT_ON_BITCOIN_RE.exec(message);
    if (m) {
        return t(
            'screen.pinned21.submit.notOnBitcoin',
            { action: actionDisplayLabel(m[1]), version: m[2] },
            '{action} version {version} cannot be sent from a Bitcoin address. '
                + 'Send it from an address on another network, or remove that action.',
        );
    }
    if (VALIDATOR_LANE_RE.test(message)) {
        return t(
            'screen.submitFailureMessage.validatorBitcoinOnly',
            {},
            'Validator staking works only on Bitcoin. Send it from a Bitcoin address.',
        );
    }
    m = NESTED_VERSION_RE.exec(message);
    if (m) {
        return t(
            'screen.submitFailureMessage.unreadableNestedVersion',
            { action: actionDisplayLabel(m[1]) },
            "A {action} step in this batch has no readable version. Check the VERSION value in that step's parameters.",
        );
    }
    return null;
}

function isSecondPhaseBroadcast(err) {
    const message = err && typeof err === 'object' ? String(/** @type {any} */ (err).message || '') : '';
    return /^broadcast failed \((?:phase2|envelope_reveal)\)/i.test(message.trim());
}

function isNodeSpendConflict(err) {
    return broadcastFailureKindFromError(err) === 'permanent' && isSpendConflictRejection(err)
        && !isSecondPhaseBroadcast(err);
}

/**
 * A send refused because a coin it spends is taken: another send from this
 * wallet holds it (refused before signing), or the node holds a transaction
 * that spends it. Either way the balance the form showed is out of date.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isSpentCoinsRefusal(err) {
    return /** @type {any} */ (err)?.name === INPUTS_ALREADY_SPENT_NAME || isNodeSpendConflict(err);
}

const INTERRUPTED_CODES = new Set(['RUNTIME_DISCONNECTED', 'RUNTIME_NO_RESPONSE']);

/**
 * A request the extension's service worker dropped by restarting, as the
 * messaging wrapper reports it. Matched by name and code so core does not
 * import the extension package.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
function isActiveNetworkChanged(err) {
    const e = /** @type {any} */ (err);
    return Boolean(e && typeof e === 'object'
        && e.name === 'ActiveNetworkChangedError'
        && /^The active network changed to [a-z]+\. /.test(String(e.message || '')));
}

function hasUserCopyCode(err) {
    const code = err && typeof err === 'object' ? /** @type {any} */ (err).code : undefined;
    return typeof code === 'string' && USER_COPY_CODES.has(code);
}

function isBackgroundInterrupted(err) {
    const e = /** @type {any} */ (err);
    return Boolean(e && typeof e === 'object'
        && e.name === 'RuntimeConnectionError'
        && INTERRUPTED_CODES.has(e.code)
        && String(e.message || '').trim());
}

/**
 * Turn a caught submit error into the sentence to show.
 *
 * @param {unknown} err
 * @param {object} [opts]
 * @param {string} [opts.coinTicker]   native coin of the chain being submitted on (BTC/LTC/DOGE)
 * @param {boolean} [opts.mandatory]   chain has no XCHAIN fee lane (useNativeFee's `mandatory`)
 * @param {string} [opts.chainId]      the chain being submitted on ('bitcoin-testnet'). Only the
 *   network half is read, and only to say whether XCHAIN can be minted here; omitting it costs
 *   that one sentence and nothing else.
 * @param {string} [opts.networkKind]  'mainnet' | 'testnet' | 'regtest', for a caller holding the
 *   descriptor rather than the id
 * @param {string|number} [opts.requiredNative]  native-coin protocol fee, when the caller holds
 * the quote; otherwise read off the error
 * @param {boolean} [opts.contractFeePaidInNativeCoin] whether a contract screen selected the
 * native-coin contract fee. Omit when the caller does not know the fee lane.
 * @param {string} [opts.action]       DEPLOY selects contract-publish wording. DEPLOY, and EXECUTE for a
 *   call or a batch holding one, also select the contract words for a refusal before signing.
 * @param {boolean} [opts.refusedBeforeSigning] suppresses mined-cost wording on a pre-sign refusal.
 * @param {boolean} [opts.multipartPublish] says earlier publish-part fees stay spent.
 * @param {string} [opts.fallback]     the form's own copy for everything else
 * @param {string} [opts.verb]         action named in the generic opener ("Couldn't <verb>.")
 * @returns {string}
 */
export function submitFailureMessage(
    err, {
        coinTicker, mandatory = false, chainId, networkKind, requiredNative,
        contractFeePaidInNativeCoin, action, refusedBeforeSigning, multipartPublish,
        fallback = '', verb = 'complete this',
    } = {},
) {
    const generic = t(
        'screen.humanizeError.generic',
        { verb },
        "Couldn't {verb}. Something went wrong. Try again.",
    );
    const blockLimitCopy = contractBlockLimitMessage(err, {
        coinTicker,
        contractFeePaidInNativeCoin,
        action,
        refusedBeforeSigning,
        multipartPublish,
    });
    if (blockLimitCopy) return blockLimitCopy;
    const protocolRefusal = protocolRefusalReason(err);
    if (protocolRefusal) return protocolRefusal;
    // A freeze refusal says so only when the user armed it; a duress-armed one
    // keeps the generic line, which is the cover that flow promises.
    const panicCopy = panicRefusalMessage(err);
    if (panicCopy) return panicCopy;
    if (/** @type {any} */ (err)?.name === 'PanicModeActiveError') return generic;
    // The extension's service worker restarted while the request was in
    // flight. The error already carries the wallet's own sentence, which says
    // to check activity first when it may have sent; the generic line would hide that.
    if (isBackgroundInterrupted(err)) return String(/** @type {any} */ (err).message).trim();
    // Another action on this page is being prepared or confirmed; the sentence says which.
    if (/** @type {any} */ (err)?.name === 'ConfirmActionBusyError') return String(/** @type {any} */ (err).message).trim();
    // The host refused a send whose network is no longer the active one, at
    // Approve or after an Undo hold. Its sentence names the remedy.
    if (isActiveNetworkChanged(err)) return String(/** @type {any} */ (err).message).trim();
    const composedRateCopy = composedFeeRateMessage(err);
    if (composedRateCopy) return composedRateCopy;
    const signedRateCopy = signedFeeRateMessage(err);
    if (signedRateCopy) return signedRateCopy;
    const recoveryUnsavedCopy = envelopeRecoveryUnsavedMessage(err);
    if (recoveryUnsavedCopy) return recoveryUnsavedCopy;
    // Errors the wallet raises with a sentence written for the user (a stale
    // donation, a changed fee, spent inputs, a refused cosigner reply) carry a
    // code the tail would otherwise reduce to the generic line.
    if (hasUserCopyCode(err)) return userFacingMessage(String(/** @type {any} */ (err).message || '').trim(), generic);
    if (unknownSdkErrorCode(err)) return generic;
    if (isSignerCancellation(err)) {
        return t(
            'screen.submitFailureMessage.signingCancelled',
            {},
            'Signing was cancelled. Nothing was signed. Review the details and try again when you are ready.',
        );
    }
    // A device reply whose signatures do not verify: the sentence is the
    // wallet's own and says nothing was broadcast, which the form's fallback
    // or the generic line would hide. Keyed on the name that crosses messaging.
    if (/** @type {any} */ (err)?.name === 'SignatureMismatchError') return SIGNATURE_MISMATCH_MESSAGE;
    if (isNativeFeeForfeit(err)) {
        const contractCopy = action === 'DEPLOY' || action === 'EXECUTE' ? contractQuoteFailureMessage(err) : '';
        if (contractCopy) return contractCopy;
        // The sentence can quote the indexer's verdict, which names the field
        // it refused ("mint exceeds MINT_ADDRESS_MAX"). The general filter
        // reads that field name as an error code and would hide the one thing
        // the user can act on, so the verdict gets the protocol-refusal check.
        const copy = nativeFeeErrorMessage(err, {
            coinTicker, mandatory, chainId, networkKind, xchainAccepted: xchainFeeKnownAccepted(chainId),
        });
        return isShowableRefusal(copy) ? copy : userFacingMessage(copy, generic);
    }
    // The oracle pre-flight's refusal names its remedy only through the
    // indexer verdict it carries, and "wait a day" and "try again" are both
    // possible answers, so the verdict is read before the name-only SDK copy.
    const oracleRefusal = oracleFeeRefusalMessage(err, { coinTicker });
    if (oracleRefusal) return userFacingMessage(oracleRefusal, generic);
    // Before every other classifier and before the fallback: the error already
    // carries the whole remedy, and nothing else here would recognise it.
    if (isWatcherChunkLane(err)) {
        return userFacingMessage(String(/** @type {any} */ (err).message || ''), generic);
    }
    // A refused build check: its message is the wallet's own sentence about
    // the bytes it refused to sign. Forms pass that message as their fallback,
    // which the tail treats as raw wire text, so it would surface as the generic
    // line and hide that nothing was signed because the transaction differed.
    if (isTamperDetected(err)) {
        return userFacingMessage(
            `${String(/** @type {any} */ (err).message || '').trim()} Nothing was signed.`, generic,
        );
    }
    // The referenced order, swap or dispenser is expired, or its expiry cannot
    // be checked against a current chain height. The sentence is the wallet's
    // own and names the next step; forms pass it as their fallback too, which
    // the tail treats as raw wire text and would replace with the generic line.
    if (/** @type {any} */ (err)?.name === OFFER_LIFECYCLE_REFUSAL) {
        return userFacingMessage(String(/** @type {any} */ (err).message || '').trim(), generic);
    }
    // The form's own Approve-time check stopped the signature. The sentence is
    // the wallet's and names the next step; the tail would read it as wire text.
    if (/** @type {any} */ (err)?.name === APPROVE_REFUSAL_NAME) {
        return `${String(/** @type {any} */ (err).message || '').trim()} ${t('flows.submit.nothingSigned')}`;
    }
    // Keep an unreadable queue on the same catalog sentence at every surface.
    if (/** @type {any} */ (err)?.name === BROADCAST_QUEUE_UNAVAILABLE_NAME) {
        return userFacingMessage(broadcastQueueUnavailableMessage(), generic);
    }
    // The sentence already says that nothing was signed or sent.
    if (/** @type {any} */ (err)?.code === CHANGE_NOT_READY_CODE) return changeNotReadyMessage();
    // Another send from this wallet is spending or holding these inputs, so the
    // background refused this one before signing. The sentence is the wallet's own
    // and names the way forward; the tail would read it as wire text.
    if (/** @type {any} */ (err)?.name === INPUTS_ALREADY_SPENT_NAME
        || /** @type {any} */ (err)?.name === COINS_HELD_NAME
        || /** @type {any} */ (err)?.name === NAME_SALE_IN_FLIGHT_NAME) {
        const nothingSigned = t('flows.submit.nothingSigned');
        return userFacingMessage(`${String(/** @type {any} */ (err).message || '').trim()} ${nothingSigned}`, generic);
    }
    const broadcastKind = broadcastFailureKindFromError(err);
    // Say to check activity first: this payment, or an earlier copy of it, may be on the network.
    // A refused second phase follows a commit that did go out, whatever the reason names.
    if (broadcastKind === 'permanent' && isSecondPhaseBroadcast(err)) return checkActivityFirst();
    if (broadcastKind === 'permanent' && refusalNamesSentPayment(err) && !isSecondPhaseBroadcast(err)) return t('shell.queuedBroadcastBanner.permanentFailureRemoved');
    if (isCommitFeeTooLowBroadcast(err)) return NETWORK_FEE_TOO_LOW_MESSAGE;
    if (broadcastKind === 'transient') return SIGNED_NOT_BROADCAST_MESSAGE;
    // Encoder codes are checked only once the error is known NOT to be a
    // broadcast failure: a BroadcastFailedError quotes the node/encoder reason
    // in its own message, and classifying that by text would relabel a signed
    // transaction's fate as a build failure.
    if (broadcastKind === null) {
        const encoderCopy = encoderErrorMessage(err, { coinTicker, requiredNative });
        if (encoderCopy) return safeBuildMessage(encoderCopy, generic);
        // Name a per-chain gate refusal ahead of the params-builder check below.
        const chainGateCopy = chainGateErrorMessage(err);
        if (chainGateCopy) return userFacingMessage(chainGateCopy, generic);
        // A params-builder refusal happens BEFORE the encoder is called at all,
        // so it can only be reached here - and it is checked after the encoder
        // for the same reason the encoder is checked after broadcast: the more
        // specific classifier goes first. See validationErrors.js (D-118).
        const validationCopy = validationErrorMessage(err);
        if (validationCopy) return safeBuildMessage(validationCopy, generic);
        // The explorer: the third service a submit talks to, and the last one
        // whose failures were reaching users as wire wording (URL included).
        // Checked last of the three because it is the broadest - every
        // fee-bearing action reads a quote from it - and a message that matched
        // an encoder or params refusal is the more specific answer.
        const explorerCopy = explorerErrorMessage(err);
        if (explorerCopy) return safeBuildMessage(explorerCopy, generic);
        const sdkCopy = knownSdkErrorMessage(err);
        if (sdkCopy) return sdkCopy;
    }
    const raw = (err && typeof err === 'object')
        ? String(/** @type {any} */ (err).message || '')
        : (typeof err === 'string' ? err : '');
    const fallbackText = String(fallback || '').trim();
    if (fallbackText && (!raw || !fallbackText.includes(raw))) {
        return userFacingMessage(fallbackText, generic);
    }
    const humanized = humanizeError(err, verb);
    if (humanized.cause !== 'unknown') return humanized.message;
    return generic;
}

/**
 * The collapsed technical text to pair with a message from submitFailureMessage.
 * Empty when the message already carries that text, so the same failure is
 * never drawn twice.
 *
 * @param {unknown} err
 * @param {string} message  what submitFailureMessage returned for `err`
 * @returns {string}
 */
export function submitFailureDetails(err, message) {
    if (composedFeeRateMessage(err) || signedFeeRateMessage(err) || envelopeRecoveryUnsavedMessage(err)) return '';
    const unknownCode = unknownSdkErrorCode(err);
    if (unknownCode) return unknownCode;
    if (knownSdkErrorMessage(err)) return '';
    const details = String(humanizeError(err).details || '').trim();
    if (!details) return '';
    const fold = (text) => String(text || '').toLowerCase().replace(/[\s.!?]+$/, '');
    return fold(message).includes(fold(details)) ? '' : details;
}
