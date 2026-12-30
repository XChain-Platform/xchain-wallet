// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
import { describe, expect, it } from 'vitest';
import {
    submitFailureDetails,
    submitFailureMessage,
} from '../../../packages/core/src/shared/utils/submitFailureMessage.js';
import {
    KNOWN_SDK_ERROR_CODES,
    knownSdkErrorMessage,
} from '../../../packages/core/src/sdk/sdkErrorMessages.js';
import { SignedFeeRateError } from '../../../packages/core/src/flows/psbtFeeRate.js';
import { EnvelopeRecoveryUnsavedError } from '../../../packages/core/src/sdk/submitWithSigner.js';
import { OracleFeeUnpayableError } from '../../../packages/core/src/sdk/oracleFeePreflight.js';
import { NativeFeeForfeitError } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import {
    hydrateEnvelopeError,
    serializeError,
} from '../../../packages/extension/src/background/MessageHost.js';
import {
    isDeveloperMessage,
    isShowableRefusal,
    userFacingMessage,
} from '../../../packages/core/src/shared/utils/userFacingMessage.js';

function codedError(name, code, message, fields = {}) {
    return Object.assign(new Error(message), { name, code, ...fields });
}

const NEXT_STEP = /add|check|choose|enter|give|reconnect|report|retry|review|try again|update|wait/i;
const PRIVATE_TEXT = /\/RBTC\/api|feequote|https:\/\/private|\n\s*at\s|\{"token"/i;
const CODE_IDENTIFIER = /\b(?:[a-z]+[A-Z][A-Za-z0-9]*|[A-Z][A-Z0-9]*_[A-Z0-9_]+)\b/;
const STACK_OR_URL = /https?:\/\/|www\.|\/(?:[A-Za-z0-9_-]+\/)*api(?:\/|\b)|\n\s*at\s+\S+|\b(?:TypeError|ReferenceError):/i;

describe('submitFailureMessage SDK error map', () => {
    const unsafe = 'privateFunction: request failed for https://private.example/RBTC/api/feequote';
    const cases = [
        ['hub unavailable by code', codedError('Error', 'HUB_UNAVAILABLE', unsafe)],
        ['hub error', codedError('SDKHubError', 'HUB_UNAVAILABLE', unsafe)],
        ['SDK configuration', codedError('SDKConfigError', 'HUB_NOT_CONFIGURED', unsafe)],
        ['validation', codedError('SDKValidationError', 'BATCH_CONSTRAINT',
            'betting.placeBetParams: amount must be a positive stake')],
        ['format', codedError('SDKFormatError', 'UNKNOWN_ACTION', unsafe)],
        ['contract', codedError('SDKContractError', 'CONTRACT_LINT_FAILED', unsafe)],
        ['wallet', codedError('SDKWalletError', 'INVALID_PSBT', unsafe)],
        ['authorization', codedError('SDKAuthError', 'INVALID_WIF', unsafe)],
        ['messaging', codedError('SDKMessagingError', 'INVALID_MESSAGE', unsafe)],
        ['action', codedError('SDKActionError', 'ACTION_REJECTED', unsafe)],
        ['shared signature', codedError('SDKMuSigError', 'SIG_AGG_FAILED', unsafe)],
        ['protected file', codedError('SDKGatedFileError', 'INVALID_PAYLOAD', unsafe)],
        ['compression', codedError('SDKCompressionError', 'INPUT_TOO_LARGE', unsafe)],
        ['policy', codedError('SDKPolicyError', 'POLICY_INVALID', unsafe)],
        ['service payment', codedError('SDKX402Error', 'X402_CONFIG', unsafe)],
        ['preflight', codedError('SDKPreflightError', 'PREFLIGHT_FAIL', unsafe)],
        ['generic rate limit', codedError('SDKRateLimitedError', 'RATE_LIMITED', unsafe)],
        ['oracle fee', codedError('OracleFeeUnpayableError', undefined, unsafe)],
        ['non-finite amount', codedError('Error', 'NON_FINITE_AMOUNT', unsafe)],
        ['invalid satoshi amount', codedError('Error', 'INVALID_SATS_AMOUNT', unsafe)],
        ['unknown chain', codedError('UnknownChainError', undefined, unsafe)],
        ['refused reveal inputs', codedError('Error', 'REVEAL_INPUTS_REFUSED', unsafe)],
        ['refused reveal outputs', codedError('Error', 'REVEAL_OUTPUTS_REFUSED', unsafe)],

        ['no spendable coin', codedError('SDKEncoderError', 'NO_UTXOS', unsafe), { coinTicker: 'BTC' }],
        ['stale spendable balance', codedError('SDKEncoderError', 'UTXO_TRACKER_STALE', unsafe)],
        ...['MISSING_PUBKEY', 'MISSING_ADDRESS', 'MISSING_DATA', 'MISSING_TX_HEX',
            'MISSING_P2SH_HASH', 'MISSING_P2SH_HEX']
            .map((code) => [`incomplete encoder request ${code}`, codedError('SDKEncoderError', code, unsafe)]),
        ['encoder timeout', codedError('SDKEncoderError', 'ENCODER_TIMEOUT', unsafe)],
        ['encoder network', codedError('SDKEncoderError', 'ENCODER_NETWORK', unsafe)],
        ['encoder old rate limit', codedError('SDKEncoderError', 'ENCODER_HTTP_429', unsafe)],
        ['encoder rate limit', codedError('SDKRateLimitedError', 'RATE_LIMITED', unsafe,
            { service: 'encoder', retryAfterSeconds: 12 })],
        ['encoder refusal', codedError('SDKEncoderError', 'ENCODER_HTTP_400', unsafe)],
        ['encoder outage', codedError('SDKEncoderError', 'ENCODER_HTTP_503', unsafe)],
        ['encoder RPC', codedError('SDKEncoderError', 'ENCODER_RPC_ERROR', 'internal encoder error')],

        ['bad fee quote', codedError('SDKExplorerError', 'EXPLORER_BAD_FEEQUOTE', unsafe)],
        ['explorer old rate limit', codedError('SDKExplorerError', 'EXPLORER_HTTP_429', unsafe)],
        ['explorer rate limit', codedError('SDKRateLimitedError', 'RATE_LIMITED', unsafe,
            { service: 'explorer', retryAfterSeconds: 12 })],
        ['explorer refusal', codedError('SDKExplorerError', 'EXPLORER_HTTP_400', unsafe)],
        ['explorer outage', codedError('SDKExplorerError', 'EXPLORER_HTTP_502', unsafe)],
        ['explorer timeout', codedError('SDKExplorerError', 'EXPLORER_TIMEOUT', unsafe)],
        ['explorer network', codedError('SDKExplorerError', 'EXPLORER_NETWORK', unsafe)],
        ['stale chain data', codedError('SDKExplorerError', 'COIN_DATA_STALE', unsafe)],
        ['invalid network', codedError('SDKExplorerError', 'INVALID_NETWORK', unsafe)],
        ['invalid addresses', codedError('SDKExplorerError', 'INVALID_ADDRESSES', unsafe)],
        ['unsupported batch', codedError('SDKExplorerError', 'EXPLORER_BATCH_UNSUPPORTED', unsafe)],
        ...['WS_CONNECTION_CLOSED', 'WS_CONNECTION_FAILED', 'WS_TIMEOUT']
            .map((code) => [`websocket ${code}`, codedError('SDKExplorerError', code, unsafe)]),
        ['unknown explorer response', codedError('SDKExplorerError', 'EXPLORER_UNKNOWN', unsafe)],
    ];

    it('maps a clamped compose rate to the form message with the attainable rate', () => {
        const refusal = codedError(
            'ComposedFeeRateError',
            undefined,
            'The composed transaction does not meet the chosen fee rate (chosen 5 sat/vB; best 4.21 sat/vB).',
            { chosenRate: 5, bestRate: 4.21 },
        );

        const transported = hydrateEnvelopeError(serializeError(refusal).error);

        expect(submitFailureMessage(transported, { fallback: transported.message })).toBe(
            "The network service won't build this transaction above 4.21 sat/vB "
            + '(counted the way miners count it). Pick 4.21 sat/vB or lower, or try again later.',
        );
        expect(submitFailureDetails(transported, transported.message)).toBe('');
    });

    it('says nothing was sent when a signed reveal misses the chosen fee rate', () => {
        const refusal = new SignedFeeRateError(5000, { feeSats: 100, rawVsize: 110, adjustedVsize: 110 });

        const transported = hydrateEnvelopeError(serializeError(refusal).error);

        expect(submitFailureMessage(transported, { fallback: transported.message })).toBe(
            'The second transaction for this action would pay less than the fee rate you chose. '
            + 'Nothing was sent. Choose another fee rate or try again.',
        );
        expect(submitFailureDetails(transported, transported.message)).toBe('');
    });

    it('says nothing was sent when the recovery details could not be saved', () => {
        const refusal = new EnvelopeRecoveryUnsavedError(new Error('QuotaExceededError'));

        const transported = hydrateEnvelopeError(serializeError(refusal).error);

        expect(submitFailureMessage(transported, { fallback: transported.message })).toBe(
            "Nothing was sent, because the wallet couldn't save the recovery details for this transaction. "
            + 'Check that this device has free storage space and try again, or choose another upload method if the form offers one.',
        );
        expect(submitFailureDetails(transported, transported.message)).toBe('');
    });

    it.each(cases)('maps %s to short, safe, actionable copy', (_label, err, opts = {}) => {
        const message = submitFailureMessage(err, opts);
        const sentences = message.split(/(?<=[.!?])\s+/);

        expect(sentences.length).toBeGreaterThanOrEqual(1);
        expect(sentences.length).toBeLessThanOrEqual(2);
        expect(message).toMatch(/^[A-Z]/);
        expect(message).toMatch(/\.$/);
        expect(message).toMatch(NEXT_STEP);
        expect(message).not.toMatch(CODE_IDENTIFIER);
        expect(message).not.toMatch(STACK_OR_URL);
        expect(message).not.toContain(err.name);
        if (err.code) expect(message).not.toContain(err.code);
    });

    it.each(KNOWN_SDK_ERROR_CODES)('maps known $name code $code to plain copy', ({ name, code, message: plain }) => {
        const raw = 'privateFunction: request failed for https://private.example/api/value\n'
            + '    at privateFunction (/private/source.js:1:2)';
        const err = codedError(name, code, raw);
        const message = submitFailureMessage(err);

        expect(knownSdkErrorMessage(err)).toBe(plain);
        expect(message).toMatch(/^[A-Z]/);
        expect(message).not.toContain(code);
        expect(message).not.toContain(name);
        expect(message).not.toMatch(STACK_OR_URL);
        expect(submitFailureDetails(err, message)).toBe('');
    });

    it.each([
        ['SDKError', 'SOMETHING_NEW'],
        ['SDKFormatError', 'FUTURE_FORMAT_CODE'],
        ['SDKEncoderError', 'ENCODER_FUTURE_CODE'],
        ['SDKValidationError', 'FUTURE_VALIDATION_CODE'],
        ['Error', 'ENCODER_FUTURE_BOUNDARY_CODE'],
    ])('keeps unknown %s code %s only in technical details', (name, code) => {
        const raw = 'privateFunction: secret transport detail\n'
            + '    at privateFunction (/private/source.js:1:2)';
        const err = codedError(name, code, raw);
        const message = submitFailureMessage(err);
        const details = submitFailureDetails(err, message);

        expect(message).toBe("Couldn't complete this. Something went wrong. Try again.");
        expect(message).not.toContain(code);
        expect(message).not.toContain('secret transport detail');
        expect(message).not.toMatch(STACK_OR_URL);
        expect(details).toBe(code);
        expect(details).not.toContain('privateFunction');
    });

    it('keeps a known encoder code safe when only the code crosses the boundary', () => {
        const err = codedError('Error', 'NO_UTXOS', 'no spendable UTXOs\n    at encoder (/private/source.js:1:2)');
        const message = submitFailureMessage(err, { coinTicker: 'BTC' });

        expect(message).not.toMatch(/utxo|private\/source/i);
        expect(submitFailureDetails(err, message)).toBe('');
    });

    it.each([
        new Error('mystery failure at /RBTC/api/private'),
        new Error('{"token":"secret"}'),
        new Error('boom\n    at privateFunction (/private/source.js:1:2)'),
        null,
    ])('uses generic copy for an unknown failure', (err) => {
        const message = submitFailureMessage(err);
        expect(message).toBe("Couldn't complete this. Something went wrong. Try again.");
        expect(message).not.toMatch(PRIVATE_TEXT);
    });

    it('does not trust a fallback that embeds the unknown raw error', () => {
        const err = new Error('request failed for /RBTC/api/private');
        expect(submitFailureMessage(err, { fallback: `Send failed. ${err.message}` }))
            .toBe("Couldn't complete this. Something went wrong. Try again.");
    });
});

describe('submitFailureMessage oracle pre-flight refusals', () => {
    // Built by the real constructor so the message shape the classifier reads
    // is the one the pre-flight throws on the XCHAIN fee lane.
    const refusal = (error) => new OracleFeeUnpayableError({ reason: 'unquotable', quote: { valid: false, error } });

    it('tells the user an unmatured oracle price starts pricing after 24 hours', () => {
        const message = submitFailureMessage(
            refusal('invalid: ORACLE_ADDRESS (no effective oracle price)'), { coinTicker: 'BTC' },
        );
        expect(message).toMatch(/no price in effect right now/);
        expect(message).toMatch(/24 hours/);
        expect(message).toMatch(/wait for a pending price or publish a new one/);
        expect(message).not.toMatch(/temporarily unavailable|try again in a moment|ORACLE_ADDRESS|pre-flight/i);
    });

    it('names a missing validator rate as a short wait on the chain coin', () => {
        const message = submitFailureMessage(
            refusal('invalid: ORACLE_ADDRESS (no validator price to value the oracle fee)'), { coinTicker: 'BTC' },
        );
        expect(message).toMatch(/no current BTC rate/);
        expect(message).not.toMatch(/ORACLE_ADDRESS|pre-flight/);
    });

    it('keeps the catalog copy for a refusal with no known verdict', () => {
        const err = new OracleFeeUnpayableError({ reason: 'unavailable', quote: null });
        expect(submitFailureMessage(err)).toBe(knownSdkErrorMessage(err));
        expect(submitFailureMessage(refusal('invalid: ORACLE_ADDRESS (something new)')))
            .toBe(knownSdkErrorMessage(err));
    });
});

describe('submitFailureMessage native-fee verdicts', () => {
    // The popup boundary keeps only name and message, so the error is passed in
    // that shape, the one a Mint form on Litecoin or Dogecoin receives.
    const verdict = (detail) => {
        const err = new NativeFeeForfeitError({ reason: 'invalid', quote: { valid: false, error: detail } });
        return { name: err.name, message: err.message };
    };

    it.each([
        ['invalid: mint exceeds MINT_ADDRESS_MAX', 'mint exceeds MINT_ADDRESS_MAX',
            ' Waiting will not change this, so adjust the action and try again.'],
        ['invalid: MINT_START_BLOCK', 'MINT_START_BLOCK', ''],
    ])('shows the refused field for %s instead of the generic line', (detail, shown, finalAdvice) => {
        const message = submitFailureMessage(verdict(detail), { coinTicker: 'LTC', mandatory: true });
        expect(message).toBe(`The network would refuse this action as it stands: ${shown}. Nothing was `
            + `signed or sent.${finalAdvice}`);
    });

    it.each([
        ['litecoin-mainnet', "Trades between two chains aren't open on mainnet yet."],
        ['dogecoin-testnet', "Trades between two chains aren't open on this network yet."],
    ])('uses the shared cross-chain notice for %s', (chainId, notice) => {
        const message = submitFailureMessage(
            verdict('invalid: GET_COIN (cross-chain not enabled)'),
            { coinTicker: 'LTC', mandatory: true, chainId },
        );
        expect(message).toBe(`${notice} Nothing was signed or sent.`);
        expect(message).not.toContain('Waiting will not change this');
    });

    it('says to try again when the fee service is only busy', () => {
        const message = submitFailureMessage(
            verdict('fee quote busy (3 quotes already pending); retry shortly'), { coinTicker: 'LTC', mandatory: true },
        );
        expect(message).toBe("The network is busy and couldn't check this yet. Nothing was sent. Try again in a few seconds.");
    });

    it('still hides a verdict that carries wire text', () => {
        const message = submitFailureMessage(
            verdict('invalid: upstream failed for https://private.example/RLTC/api/x'),
            { coinTicker: 'LTC', mandatory: true },
        );
        expect(message).toBe("Couldn't complete this. Something went wrong. Try again.");
    });

    it('accepts a field name but not developer output as a showable refusal', () => {
        expect(isShowableRefusal('The network would refuse this: mint exceeds MINT_ADDRESS_MAX.')).toBe(true);
        expect(isShowableRefusal('TypeError: x is not a function')).toBe(false);
        expect(isShowableRefusal('fetchQuote: {"token":"secret"}')).toBe(false);
        expect(isShowableRefusal('')).toBe(false);
    });

    it('explains a signing-time protocol fee increase in site wording', () => {
        const err = new NativeFeeForfeitError({
            reason: 'increased',
            quote: { error: 'the protocol fee increased after approval' },
        });
        expect(submitFailureMessage(err, { coinTicker: 'LTC', mandatory: true })).toBe(
            'The protocol fee went up after you approved it. Nothing was sent. Ask the site to try again.',
        );
    });
});

describe('userFacingMessage wire filtering', () => {
    const cases = [
        codedError('SDKHubError', 'HUB_UNAVAILABLE', 'Failed for https://private.example'),
        codedError('Error', 'NON_FINITE_AMOUNT', 'quote returned NaN'),
        new Error('Explorer returned HTTP 500 for /RBTC/api/feequote'),
        new Error('Hub request failed for /api/v1/chain-registry'),
        new Error('{"token":"secret"}'),
        new Error('boom\n    at privateFunction (/private/source.js:1:2)'),
    ];

    it.each(cases)('replaces typed or structured developer output', (err) => {
        expect(isDeveloperMessage(err)).toBe(true);
        expect(userFacingMessage(err, 'Please try again.')).toBe('Please try again.');
    });
});
