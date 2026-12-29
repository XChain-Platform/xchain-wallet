// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Last line of defence for an error message rendered straight into a form.
//
// Flows and background hosts throw precondition errors prefixed with their
// own function name ("importWif: walletId is required", "addresses.newest:
// unknown chain"), and library failures arrive as internals ("Non-base58
// character", "Cannot read properties of undefined"). All of them cross the
// shell messaging boundary as a bare string, so a form doing
// `setError(err.message)` shows the user a stack-trace fragment. That is
// D-52 / D-64, and it was fixed one screen at a time; this makes the check
// reusable so the next screen does not have to remember.
//
// Deliberately a FILTER, not a translator: copy that was written for a user
// passes through untouched, so a flow that already says the right thing
// keeps saying it. Only text that still looks like developer output is
// swapped for the caller's fallback. `humanizeError` is the sibling for the
// opposite job (classifying node / SDK failures into recovery causes); use
// this one when the flow layer already owns the wording.

import { t } from '../../i18n/index.js';
import { hasWalletEncoderCopy, isTrackerCatchingUp } from '../../sdk/encoderErrorCode.js';
import { ENCODER_CATCH_ALL_REASON } from '../../sdk/encoderCatchAll.js';

// A leading `identifier:` or `some.namespaced-identifier:` segment, including
// kebab-case producer names such as `multisig-envelope:`. The lowercase first
// letter and lack of whitespace keep sentence-case copy such as "Note: ...".
export const DEV_PREFIX = /^[a-z][A-Za-z0-9_$-]*(?:\.[A-Za-z0-9_$-]+)*:\s/;

// Library / runtime internals that carry no meaning for the person reading
// them, whether or not they arrive with a function prefix.
const INTERNALS = /non-base58|cannot read propert|is not a function|is not defined|is not iterable|typeerror|referenceerror|\[object|assertion failed|unexpected token|a listener indicated an asynchronous response|the message port closed before a response was received/i;
const ERROR_CODE = /\b(?:ERR_[A-Z0-9_]+|E_[A-Z0-9_]+|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b/;
const INTERNAL_NAME = /\b[A-Z][A-Za-z0-9]+(?:Error|Exception)\b/;
const WIRE_TEXT = /https?:\/\/|(?:\/[A-Za-z0-9_-]+)?\/api(?:\/|\b)|(?:^|\n)\s*at\s+\S+|\b[A-Za-z0-9_.-]+\.(?:[cm]?js|jsx|ts|tsx):\d+:\d+\b|request failed with status code\s+\d{3}|^(?:rpc|http)\s+(?:error|code)\b/i;
const SERIALIZED_DATA = /(?:^|:\s*)[{[]\s*["'][^\n]*[}\]]/;
const ENCODER_REFUSAL_PREFIX = /^Encoder RPC error:\s*/i;
const MAX_REFUSAL_REASON_LENGTH = 500;
// Codes on errors the wallet itself raises with a sentence written for the user
// (the confirm page's refusals, a cosigner reply whose signature or step 1
// nonce does not check out); the code names the case and is not developer
// output, so it must not hide that sentence.
export const USER_COPY_CODES = new Set([
    'NATIVE_FEE_CHANGED',
    'INPUTS_SPENT',
    'ADS_DONATION_STALE',
    'MULTISIG_SIGNATURE_INVALID',
    'MULTISIG_NONCE_INVALID',
    'BATCH_EXECUTE_GAS_UNSAFE',
    'CHECK_ACTIVITY_FIRST',
]);
// A rejected private key carries the SDK's machine code beside a sentence the
// flow already wrote for the user (wifFailureMessage), so the code must not
// hide that sentence.
const USER_COPY_ERROR_NAMES = new Set(['InvalidWifError']);
// The encoder's coin-selection shortfall is a build failure, not a rule the
// node enforced, so it keeps the encoder copy that says nothing was signed or
// sent instead of being shown as a bare reason.
const COIN_SELECTION_SHORTFALL = /^insufficient funds: (?:selected inputs total|all \d+ candidate input)/i;
// A coin list the encoder will not read from is a service failure too, also when only its text is left.
const INTERNAL_RPC_FAILURE = /^(?:internal (?:server )?error\b|utxo-tracker\b.*\brefusing to (?:fetch|select) utxos)/is;

/**
 * True when the encoder returned a service failure rather than a protocol
 * verdict. The encoder uses -32010 for real refusals too, so a reserved server
 * code is treated as a failure only when it carries no machine-readable reason.
 * The text check preserves that distinction after messaging drops RPC details.
 */
function isInternalRpcFailure(e, reason) {
    if (INTERNAL_RPC_FAILURE.test(reason)) return true;
    const rpcError = e.details?.rpcError || e.rpcError;
    const code = Number(rpcError?.code);
    if (code === -32603) return true;
    if (!Number.isInteger(code) || code < -32099 || code > -32000) return false;
    const protocolReason = rpcError?.data?.reason || e.details?.context?.reason || e.data?.reason;
    return !String(protocolReason || '').trim();
}

/**
 * True when text contains a machine error code or an internal error type.
 * Callers that preserve other diagnostic prose can apply this narrower check.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function containsInternalErrorIdentifier(value) {
    const text = typeof value === 'string' ? value : '';
    return ERROR_CODE.test(text) || INTERNAL_NAME.test(text);
}

// Storage and other web platform failures arrive as DOMExceptions, whose
// message is browser or engine detail (and can quote what was being stored).
// Their names stay recognisable after a messaging hop strips the class, so
// those names count too. App-defined error classes are NOT in this set: their
// names end in Error as well, but they carry copy written for the user (a wrong
// password, a locked hardware wallet), and the text checks below judge them.
// AbortError and NotAllowedError are left out because the wallet throws its
// own errors under those names.
const PLATFORM_EXCEPTION_NAMES = new Set([
    'QuotaExceededError', 'DataCloneError', 'DataError', 'InvalidStateError',
    'NotReadableError', 'UnknownError', 'TransactionInactiveError', 'ReadOnlyError',
    'VersionError', 'ConstraintError', 'NotFoundError', 'SecurityError',
    'EncodingError', 'InvalidAccessError', 'OperationError',
]);

// Built-in JavaScript subclasses carry engine-authored messages even when
// their text lacks a stack prefix or another recognisable internal marker.
const RUNTIME_ERROR_NAMES = new Set([
    'EvalError', 'RangeError', 'ReferenceError', 'SyntaxError', 'TypeError', 'URIError',
]);

function isPlatformException(e) {
    if (typeof DOMException !== 'undefined' && e instanceof DOMException) return true;
    return PLATFORM_EXCEPTION_NAMES.has(String(e.name || ''));
}

function errorText(err) {
    const raw = (err && typeof err === 'object')
        ? (/** @type {any} */ (err).message || '')
        : (typeof err === 'string' ? err : '');
    return String(raw).trim();
}

/**
 * The node's explanation for an encoder RPC refusal, when it is safe to show.
 * The SDK identifies this in-process with name, code and message. Messaging
 * shells may preserve only name and message, so the prefix remains the final
 * discriminator when code is absent.
 *
 * @param {unknown} err
 * @returns {string|null}
 */
export function protocolRefusalReason(err) {
    if (!err || typeof err !== 'object') return null;
    const e = /** @type {any} */ (err);
    if (e.name !== 'SDKEncoderError'
        || (e.code !== undefined && e.code !== 'ENCODER_RPC_ERROR')) return null;
    const message = errorText(err);
    if (!ENCODER_REFUSAL_PREFIX.test(message)) return null;
    const reason = message.replace(ENCODER_REFUSAL_PREFIX, '').trim();
    // A refusal the wallet already words itself (no spendable coins, a lagging
    // balance tracker, a fee under the relay floor) keeps that sentence too.
    if (!reason || isInternalRpcFailure(e, reason) || ENCODER_CATCH_ALL_REASON.test(reason)
        || COIN_SELECTION_SHORTFALL.test(reason) || INTERNALS.test(reason) || WIRE_TEXT.test(reason) || SERIALIZED_DATA.test(reason)
        || hasWalletEncoderCopy(err)) {
        return null;
    }
    return reason.slice(0, MAX_REFUSAL_REASON_LENGTH).trimEnd();
}

/**
 * True when `text`, a wallet sentence quoting a network verdict, may be shown
 * as written. A verdict names the protocol field it refused (`MINT_ADDRESS_MAX`,
 * `ORACLE_ADDRESS`), which the general filter reads as an error code; that is
 * the user's one clue to what to change, so only the checks that mark real
 * developer output apply here, the same ones `protocolRefusalReason` uses.
 *
 * @param {unknown} text
 * @returns {boolean}
 */
export function isShowableRefusal(text) {
    const value = typeof text === 'string' ? text.trim() : '';
    return Boolean(value)
        && value.length <= MAX_REFUSAL_REASON_LENGTH
        && !DEV_PREFIX.test(value)
        && !INTERNALS.test(value)
        && !INTERNAL_NAME.test(value)
        && !WIRE_TEXT.test(value)
        && !SERIALIZED_DATA.test(value);
}

/** Shown when the SDK refuses to build an address of a type it does not know. */
export const UNSUPPORTED_ADDRESS_TYPE_MESSAGE = 'This address type is not available yet. Choose another address type.';

/**
 * The clear message for the SDK's unknown-address-type refusal, or null for any
 * other error. The refusal names the SDK's own list of types, which is
 * developer output, and without this branch it falls to the caller's generic
 * fallback (for address generation, a hint about unlocking the wallet).
 *
 * @param {unknown} err
 * @returns {string|null}
 */
export function unsupportedAddressTypeMessage(err) {
    const code = err && typeof err === 'object' ? /** @type {any} */ (err).code : undefined;
    if (code === 'INVALID_ADDRESS_TYPE' || /unknown address type/i.test(errorText(err))) {
        return UNSUPPORTED_ADDRESS_TYPE_MESSAGE;
    }
    return null;
}

/** What to show while the service that lists spendable coins is catching up. */
export function trackerCatchingUpMessage() {
    return t('encoder.trackerCatchingUp', undefined,
        'The service that tracks your spendable balance is still catching up. This delay is on our side, '
        + 'not a problem with your wallet or your address. Wait a moment and try again.');
}

/**
 * @param {unknown} err       the caught error (Error, string, or anything)
 * @param {string} fallback   house-voice copy to show when the message is
 *                            developer output (or missing entirely)
 * @returns {string}
 */
export function userFacingMessage(err, fallback = 'Something went wrong. Try again.') {
    if (isVaultConflictError(err)) return t('common.vaultConflict');
    if (isTrackerCatchingUp(err)) return trackerCatchingUpMessage();
    const refusal = protocolRefusalReason(err);
    if (refusal) return refusal;
    const unsupportedType = unsupportedAddressTypeMessage(err);
    if (unsupportedType) return unsupportedType;
    const text = errorText(err);
    if (isDeveloperMessage(err)) return fallback;
    return text;
}

/**
 * A vault write can cross a shell message boundary and lose its prototype.
 * The error name remains stable in every shell, so it is the discriminator.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isVaultConflictError(err) {
    return Boolean(err && typeof err === 'object'
        && /** @type {any} */ (err).name === 'VaultConflictError');
}

/**
 * True when `err` would be filtered out. Exposed for tests and for callers
 * that want to log the raw text only in the cases we refuse to show.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isDeveloperMessage(err) {
    if (protocolRefusalReason(err)) return false;
    const text = errorText(err);
    if (!text) return true;
    if (err && typeof err === 'object') {
        const e = /** @type {any} */ (err);
        if (/^SDK[A-Za-z]*Error$/.test(String(e.name || ''))) return true;
        if (RUNTIME_ERROR_NAMES.has(String(e.name || ''))) return true;
        if (isPlatformException(e)) return true;
        // A lost reply that may follow a send says to check first; never swap that for a retry.
        if (e.name === 'RuntimeConnectionError' && e.userFacing === true) return false;
        if (typeof e.code === 'string' && !USER_COPY_CODES.has(e.code) && !USER_COPY_ERROR_NAMES.has(String(e.name || '')) && /^[A-Z][A-Z0-9_]+$/.test(e.code)) return true;
    }
    return DEV_PREFIX.test(text) || INTERNALS.test(text)
        || containsInternalErrorIdentifier(text)
        || WIRE_TEXT.test(text) || SERIALIZED_DATA.test(text);
}
