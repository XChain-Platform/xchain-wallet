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
    BATCH_EXECUTE_BASE_FEE_GAS,
    BatchExecuteGasError,
} from '../../../packages/core/src/flows/batchExecuteGas.js';
import { serializeError } from '../../../packages/extension/src/background/MessageHost.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const CALL_FIRST = 'BATCH|0|EXECUTE|0|6441|spin;BROADCAST|0|hello';
const measured = (gas) => ({ supported: true, valid: true, validated: true, estimatedGasCost: gas });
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

    it('refuses a call behind another step, whose effect no estimate of the call alone can see', async () => {
        const sdk = quoting(measured(1000));
        await expect(assertBatchExecuteGasSafe({
            sdk, actionString: 'BATCH|0|DEPOSIT|0|6441|XCHAIN|1;EXECUTE|0|6441|fund',
        })).rejects.toMatchObject({ name: 'BatchExecuteGasError' });
        expect(sdk.quoteNativeFee).not.toHaveBeenCalled();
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
