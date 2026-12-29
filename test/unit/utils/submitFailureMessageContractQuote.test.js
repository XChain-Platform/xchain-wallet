// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../../../packages/core/src/i18n/index.js';
import { serializeError } from '../../../packages/extension/src/background/MessageHost.js';
import { NativeFeeForfeitError } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import {
    contractQuoteFailureMessage, contractRefusalReason, lastingRefusalText, partsSentText,
} from '../../../packages/core/src/shared/utils/contractQuoteFailure.js';
import { isNetworkRefusal, submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const refused = (error, extra = {}) => new NativeFeeForfeitError({
    reason: 'invalid', quote: { supported: true, valid: false, error, ...extra },
});
const words = (error, action) => submitFailureMessage(refused(error), { action, coinTicker: 'LTC', mandatory: true });
const GENERAL = "The network won't accept this contract as written.";

afterEach(async () => { await setLocale('en'); });

describe('words for a contract action the network refused', () => {
    it.each([
        ['invalid: CODE_ENCODING (contract needs more than 250000 gas to load)', 'too heavy'],
        ['invalid: CODE_ENCODING (exceeds max size)', 'size limit'],
        ['invalid: CODE_ENCODING (required)', 'code is missing'],
        ['invalid: CODE_ENCODING (base64 decode failed)', "couldn't be read"],
        ['invalid: CODE_ENCODING (hex decode failed)', "couldn't be read"],
        ['invalid: VERSION (unknown)', "version the network doesn't support"],
        ['invalid: insufficient funds (GAS)', "aren't enough gas funds"],
    ])('says a publish refusal in plain words: %s', (error, plain) => {
        const message = words(error, 'DEPLOY');
        expect(message.toLowerCase()).toContain(plain);
        expect(message).toContain('Nothing was sent.');
        expect(message).not.toMatch(/CODE_|VERSION \(|\(GAS\)|Waiting will not change this/);
    });

    it.each([
        ['invalid: CONTRACT_ACTION_INDEX (unknown)', "contract couldn't be found"],
        ['invalid: CONTRACT_ACTION_INDEX (required)', "contract couldn't be found"],
        ['invalid: CONTRACT_ACTION_INDEX (format)', "contract couldn't be found"],
        ['invalid: METHOD (required)', 'call has no method'],
        ['invalid: contract (not active)', "can't be called because its publish didn't complete"],
        ['invalid: SOURCE (sleeping)', 'address is sleeping'],
        ['invalid: GAS (insufficient)', "aren't enough gas funds"],
        ['reverted', 'rejected this action'],
        ['failed', 'failed while checking'],
        ['out_of_resource', 'ran out of resources'],
    ])('says a call refusal in plain words: %s', (error, plain) => {
        const message = words(error, 'EXECUTE');
        expect(message.toLowerCase()).toContain(plain);
        expect(message).not.toMatch(/CONTRACT_|METHOD \(|SOURCE \(|GAS \(|out_of_resource|Waiting will not change this|as written/);
    });

    it.each([
        'CODE_HASH (format)',
        'CODE_HASH (chunk count out of range)',
        'CODE_HASH (base64 decode failed)',
        'CODE_HASH (assembly mismatch)',
    ])('quotes a rare reason after the general sentence: %s', (reason) => {
        expect(words(`invalid: ${reason}`, 'DEPLOY')).toBe(`${GENERAL} Its reason: ${reason}`);
    });

    it.each([
        ['developer text', "CODE_ENCODING (SyntaxError: Unexpected token '}')"],
        ['a line break', 'CODE_HASH (one\ntwo)'],
        ['a carriage return', 'CODE_HASH (one\rtwo)'],
        ['a line separator', 'CODE_HASH (one\u2028two)'],
        ['a right-to-left override', 'CODE_HASH (\u202Eone\u202C)'],
        ['a direction isolate', 'CODE_HASH (\u2067one\u2069)'],
        ['a direction mark', 'CODE_HASH (one\u200F)'],
        ['a second bracket', 'CODE_HASH (one (two))'],
        ['text after the bracket', 'CODE_HASH (one) two'],
        ['81 characters', `CODE_HASH (${'a'.repeat(81)})`],
        ['nothing in the brackets', 'CODE_HASH ()'],
        ['text written by the contract', 'constructor failed: price is not set'],
        ['direction controls in contract text', 'constructor failed: \u202Eone\u202C'],
        ['a direction control in another reason', 'CONTRACT_MANIFEST (\u202Eone\u202C)'],
    ])('leaves out a reason that is not one plain line of the network: %s', (_kind, reason) => {
        expect(words(`invalid: ${reason}`, 'DEPLOY')).toBe(`${GENERAL} Nothing was sent.`);
    });

    it('quotes a reason of 80 characters', () => {
        const reason = `CODE_HASH (${'a'.repeat(80)})`;
        expect(words(`invalid: ${reason}`, 'DEPLOY')).toBe(`${GENERAL} Its reason: ${reason}`);
    });

    it('writes gas as the Portuguese catalog does', async () => {
        await setLocale('pt-BR');
        expect(words('invalid: insufficient funds (GAS)', 'EXECUTE')).toMatch(/^Não há fundos de gás suficientes/);
    });

    it('says the same after the error crossed the messaging boundary', () => {
        const wire = serializeError(refused('invalid: METHOD (required)')).error;
        expect(wire).not.toHaveProperty('quote');
        expect(submitFailureMessage(Object.assign(new Error(wire.message), wire), { action: 'EXECUTE' }))
            .toBe('This contract call has no method. Nothing was sent. Choose a method and try again.');
    });

    it.each([
        ['invalid: insufficient funds (AMOUNT)', 'SEND', ''],
        ['invalid: insufficient funds (GAS)', 'ISSUE', ''],
        ['invalid: VERSION (unknown)', 'SEND', ' Waiting will not change this, so adjust the action and try again.'],
        ['invalid: contract (not active)', 'DEPOSIT', ''],
        ['invalid: CONTRACT_ACTION_INDEX (unknown)', 'DEPOSIT', ' Waiting will not change this, so adjust the action and try again.'],
        ['invalid: DELEGATE_TO (cannot delegate to self)', 'VOTE', ' Waiting will not change this, so adjust the action and try again.'],
    ])('keeps the general refusal words for %s on %s', (error, action, advice) => {
        expect(words(error, action)).toBe(
            `The network would refuse this action as it stands: ${error.replace('invalid: ', '')}. Nothing was signed or sent.${advice}`,
        );
    });

    it.each([
        'invalid: insufficient funds (AMOUNT)',
        'invalid: insufficient fee (native coin output required)',
        'invalid: COMMAND (limit)',
    ])('keeps the general refusal words for a reason that is not about the contract: %s', (error) => {
        expect(words(error, 'EXECUTE')).toContain('The network would refuse this action as it stands:');
    });

    it('says busy for a busy service and for an answer without a verdict', () => {
        const busy = "The network is busy and couldn't check this yet. Nothing was sent. Try again in a few seconds.";
        for (const error of [
            'fee quote busy (8 quotes already pending); retry shortly',
            'fee quote produced no verdict (the dry-run did not finish: handler threw: timeout); retry shortly',
        ]) {
            expect(words(error, 'DEPLOY')).toBe(busy);
            expect(isNetworkRefusal(refused(error))).toBe(false);
        }
    });

    it.each([
        ['contract-refused', 'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)'],
        ['contract-too-large', 'invalid: CODE_ENCODING (exceeds max size)'],
        ['parts-used', 'invalid: CODE_HASH (chunk group consumed)'],
    ])('uses the same sentence for a stopped publish and a refused one: %s', (kind, error) => {
        expect(lastingRefusalText(kind)).not.toBe('');
        expect(contractQuoteFailureMessage(refused(error))).toBe(`${lastingRefusalText(kind)} Nothing was sent.`);
    });

    it('says what was sent only when asked for it', () => {
        expect(lastingRefusalText('fee-not-checked')).toBe('');
        expect(lastingRefusalText(undefined)).toBe('');
        expect([0, 1, 3].map(partsSentText)).toEqual([
            'Nothing was sent.', 'The 1 part already sent stays paid.', 'The 3 parts already sent stay paid.',
        ]);
    });

    it('does not claim nothing was sent for a mined refusal', () => {
        const err = Object.assign(
            new Error('Action was indexed but marked invalid: invalid: CODE_ENCODING (exceeds max size)'),
            { name: 'SDKActionError', code: 'ACTION_REJECTED' },
        );
        expect(submitFailureMessage(err, { action: 'DEPLOY' })).not.toContain('Nothing was sent');
    });

    it.each([
        ['invalid: contract (not active)', true],
        ['reverted', true],
        ['no current oracle price for LTC/USD (missing or stale beyond 1800s)', false],
        ['native protocol fee quote 9 sats exceeds wallet safety limit 8 sats', false],
    ])('tells the network\'s own verdict from other stops: %s', (error, expected) => {
        expect(isNetworkRefusal(refused(error))).toBe(expected);
    });
});

describe('the reason for a publish with parts on chain', () => {
    const NOTHING_SENT = {
        en: /nothing was sent/i, es: /no se (?:ha )?envi/i, ja: /何も送信/, ko: /전송되지|보내지|전송된/, 'pt-BR': /nada foi enviado/i,
        ru: /ничего не/i, 'zh-CN': /未发送|没有发送/, ar: /لم يُ?ت?م?/,
    };
    const REASONS = [
        'invalid: VERSION (unknown)', 'invalid: CODE_HASH (assembly mismatch)', 'invalid: CODE_ENCODING (required)',
        'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)', 'invalid: insufficient funds (GAS)',
        'invalid: SOURCE (sleeping)', 'invalid: a reason without its own sentence',
    ];

    it.each(Object.keys(NOTHING_SENT))('never says that nothing was sent: %s', async (locale) => {
        await setLocale(locale);
        // The words are there without parts on chain, so the check below can fail.
        expect(partsSentText(0)).toMatch(NOTHING_SENT[locale]);
        expect(t('preflightCopy.contractQuote.refused')).toMatch(NOTHING_SENT[locale]);
        for (const reason of REASONS) {
            const shown = contractRefusalReason(refused(reason));
            expect(shown.length).toBeGreaterThan(10);
            expect(shown).not.toMatch(NOTHING_SENT[locale]);
        }
    });

    it.each(['invalid: no current oracle price', 'fee quote busy'])('is empty without a verdict: %s', (error) => {
        expect(contractRefusalReason(refused(error))).toBe('');
    });
});
