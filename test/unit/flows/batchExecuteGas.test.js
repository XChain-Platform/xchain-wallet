// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it, vi } from 'vitest';
import {
    assertBatchExecuteGasSafe,
    BATCH_EXECUTE_QUOTE_TIMEOUT_MS,
    BATCH_EXECUTE_BASE_FEE_GAS,
    BatchExecuteGasError,
} from '../../../packages/core/src/flows/batchExecuteGas.js';
import { serializeError } from '../../../packages/extension/src/background/MessageHost.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const CALL_FIRST = 'BATCH|0|EXECUTE|0|6441|spin;BROADCAST|0|hello';
const TWO_CALLS = 'BATCH|0|EXECUTE|0|6441|spin;EXECUTE|0|6441|fund';
const CALL_SECOND = 'BATCH|0|DEPOSIT|0|6441|XCHAIN|1;EXECUTE|0|6441|fund';
const measured = (gas) => ({ supported: true, valid: true, validated: true, estimatedGasCost: gas });
const batchQuote = (subCommands, overrides = {}) => ({
    supported: true,
    valid: true,
    validated: true,
    subCommands,
    ...overrides,
});
const allValid = () => batchQuote([
    { action: 'DEPOSIT', position: 0, status: 'valid', refused: null },
    { action: 'EXECUTE', position: 1, status: 'valid', refused: null },
]);
const quoting = (quote) => ({ quoteNativeFee: vi.fn(async () => quote) });

describe('BATCH EXECUTE base-fee gas guard', () => {
    it('allows a call measured at the ceiling, quoting its literal wire string', async () => {
        const sdk = quoting(measured(BATCH_EXECUTE_BASE_FEE_GAS));
        expect(BATCH_EXECUTE_BASE_FEE_GAS).toBe(1052);

        await expect(assertBatchExecuteGasSafe({ sdk, actionString: CALL_FIRST, source: 'src' }))
            .resolves.toBeUndefined();
        expect(sdk.quoteNativeFee).toHaveBeenCalledWith('EXECUTE|0|6441|spin', { source: 'src', signal: undefined });
    });

    it('refuses a call measured one gas over the ceiling', async () => {
        await expect(assertBatchExecuteGasSafe({ sdk: quoting(measured(1053)), actionString: CALL_FIRST }))
            .rejects.toMatchObject({ name: 'BatchExecuteGasError' });
    });

    it('refuses a later call when an incomplete batch quote only measures the first call', async () => {
        const sdk = {
            quoteNativeFee: vi.fn()
                .mockResolvedValueOnce({ supported: false })
                .mockResolvedValueOnce(measured(500)),
        };

        await expect(assertBatchExecuteGasSafe({ sdk, actionString: TWO_CALLS, source: 'src' }))
            .rejects.toMatchObject({ name: 'BatchExecuteGasError' });
        expect(sdk.quoteNativeFee).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['base-only quote', { supported: true, valid: null, validated: false, gasCost: 1000 }],
        ['rejected call', { supported: true, valid: false, validated: true, estimatedGasCost: 500 }],
        ['unsupported quote', { supported: false }],
        ['quote without a gas figure', { supported: true, valid: true, validated: true }],
        ['null gas figure', measured(null)],
        ['malformed gas figure', measured('unknown')],
        ['no quote', null],
    ])('refuses a call whose gas need is unknown: %s', async (_label, quote) => {
        await expect(assertBatchExecuteGasSafe({ sdk: quoting(quote), actionString: CALL_FIRST }))
            .rejects.toMatchObject({ name: 'BatchExecuteGasError' });
    });

    it('refuses when the quote cannot be read at all', async () => {
        const sdk = { quoteNativeFee: async () => { throw new Error('offline'); } };
        await expect(assertBatchExecuteGasSafe({ sdk, actionString: CALL_FIRST }))
            .rejects.toMatchObject({ name: 'BatchExecuteGasError' });
    });

    it('stays responsive past a full indexer timeout, then refuses at its bounded deadline', async () => {
        vi.useFakeTimers();
        try {
            const check = assertBatchExecuteGasSafe({
                sdk: { quoteNativeFee: vi.fn(() => new Promise(() => {})) },
                actionString: CALL_FIRST,
                source: 'src',
            });
            const rejected = expect(check).rejects.toMatchObject({
                name: 'BatchExecuteGasError',
                reason: 'unavailable',
            });
            await vi.advanceTimersByTimeAsync(10_000);
            expect(vi.getTimerCount()).toBeGreaterThan(0);
            await vi.advanceTimersByTimeAsync(BATCH_EXECUTE_QUOTE_TIMEOUT_MS - 10_000);
            await vi.runAllTimersAsync();
            await rejected;
        } finally {
            vi.useRealTimers();
        }
    });

    it('allows a later call when the whole batch has complete valid sub-command verdicts', async () => {
        const sdk = quoting(allValid());
        await expect(assertBatchExecuteGasSafe({ sdk, actionString: CALL_SECOND, source: 'src' }))
            .resolves.toBeUndefined();
        expect(sdk.quoteNativeFee).toHaveBeenCalledWith(CALL_SECOND, { source: 'src', signal: undefined });
    });

    it.each([
        ['out-of-resource call', batchQuote([
            { action: 'DEPOSIT', position: 0, status: 'valid', refused: null },
            { action: 'EXECUTE', position: 1, status: 'out_of_resource', refused: 'gas exhausted' },
        ])],
        ['short sub-command list', batchQuote([
            { action: 'DEPOSIT', position: 0, status: 'valid', refused: null },
        ])],
        ['refused quote', batchQuote([], { valid: false })],
        ['unsupported quote', { supported: false, valid: false, validated: true }],
        ['busy quote', batchQuote([], { busy: true, retryable: true })],
        ['unknown call status', batchQuote([
            { action: 'DEPOSIT', position: 0, status: 'valid', refused: null },
            { action: 'EXECUTE', position: 1, status: 'unknown', refused: null },
        ])],
        ['missing call verdict', batchQuote([
            { action: 'DEPOSIT', position: 0, status: 'valid', refused: null },
            { action: 'EXECUTE', position: 1, refused: null },
        ])],
    ])('refuses a later call when the whole-batch quote has a %s', async (_label, quote) => {
        const sdk = quoting(quote);
        await expect(assertBatchExecuteGasSafe({ sdk, actionString: CALL_SECOND, source: 'src' }))
            .rejects.toMatchObject({ name: 'BatchExecuteGasError' });
        expect(sdk.quoteNativeFee).toHaveBeenCalledWith(CALL_SECOND, { source: 'src', signal: undefined });
    });

    it.each([
        ['over-limit gas', 1053],
        ['non-numeric gas', 'unknown'],
    ])('refuses a valid EXECUTE sub-command carrying %s', async (_label, estimatedGasCost) => {
        const quote = allValid();
        quote.subCommands[1].estimatedGasCost = estimatedGasCost;
        await expect(assertBatchExecuteGasSafe({
            sdk: quoting(quote), actionString: CALL_SECOND, source: 'src',
        })).rejects.toMatchObject({ name: 'BatchExecuteGasError' });
    });

    it('allows a valid EXECUTE sub-command carrying gas at the ceiling', async () => {
        const quote = allValid();
        quote.subCommands[1].estimatedGasCost = BATCH_EXECUTE_BASE_FEE_GAS;
        await expect(assertBatchExecuteGasSafe({
            sdk: quoting(quote), actionString: CALL_SECOND, source: 'src',
        })).resolves.toBeUndefined();
    });

    it.each([
        'EXECUTE|0|6441|spin',
        'BATCH|0|SEND|0|XCHAIN|1|addr;BROADCAST|0|EXECUTE',
        '',
        undefined,
    ])('leaves an action without a batched call alone: %s', async (actionString) => {
        const sdk = quoting(null);
        await expect(assertBatchExecuteGasSafe({ sdk, actionString })).resolves.toBeUndefined();
        expect(sdk.quoteNativeFee).not.toHaveBeenCalled();
    });

    it('reaches a form as its own sentence after crossing the messaging boundary', () => {
        const crossed = serializeError(new BatchExecuteGasError()).error;
        const shown = submitFailureMessage(crossed, { coinTicker: 'LTC', mandatory: true, fallback: 'fallback' });

        expect(shown).toContain('Send the contract call as its own transaction.');
        expect(shown).toContain('Nothing was signed or sent.');
    });
});
