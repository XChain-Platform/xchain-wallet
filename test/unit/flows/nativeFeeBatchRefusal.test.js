// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The native-fee refusal of a BATCH whose step the indexer will not price.

import { describe, it, expect } from 'vitest';
import {
    batchFeeRefusal,
    NativeFeeForfeitError,
    nativeFeeErrorMessage,
} from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

// The indexer's answers, copied from the live DOGE testnet explorer.
const EXECUTE_LEG_QUOTE = Object.freeze({
    supported: false,
    action: 'BATCH',
    coin: 'DOGE',
    denied: true,
    valid: false,
    deniedSubAction: 'EXECUTE',
    error: 'native fee quote not supported for BATCH with a EXECUTE sub-command '
        + '(the public quote cannot safely run it)',
});
const OLDER_BATCH_QUOTE = Object.freeze({
    supported: false,
    action: 'BATCH',
    error: 'native fee pre-flight not supported for BATCH (no fee quote is available for it on DOGE)',
});

// What a form in the popup receives: the boundary keeps only name and message.
function crossed(quote, reason = 'unsupported') {
    const err = new NativeFeeForfeitError({ reason, quote });
    return { name: err.name, message: err.message };
}

describe('batchFeeRefusal', () => {
    it('names the refused step from the quote or from the message alone', () => {
        const err = new NativeFeeForfeitError({ reason: 'unsupported', quote: EXECUTE_LEG_QUOTE });
        expect(batchFeeRefusal(err)).toEqual({ subAction: 'EXECUTE' });
        expect(batchFeeRefusal(crossed(EXECUTE_LEG_QUOTE))).toEqual({ subAction: 'EXECUTE' });
    });

    it('recognises the older whole-batch refusal without a named step', () => {
        expect(batchFeeRefusal(crossed(OLDER_BATCH_QUOTE))).toEqual({ subAction: null });
    });

    it('answers null for every refusal that is not about a batch', () => {
        expect(batchFeeRefusal(null)).toBeNull();
        expect(batchFeeRefusal({ reason: 'unsupported' })).toBeNull();
        expect(batchFeeRefusal(crossed({ supported: false, action: 'ISSUE', error: 'unsupported' }))).toBeNull();
        const invalid = new NativeFeeForfeitError({ reason: 'invalid', quote: EXECUTE_LEG_QUOTE });
        expect(batchFeeRefusal(invalid)).toBeNull();
    });
});

describe('nativeFeeErrorMessage for a refused batch', () => {
    it('says a contract call in a batch cannot be priced, not that the coin has no price', () => {
        for (const coinTicker of ['DOGE', 'LTC']) {
            const msg = nativeFeeErrorMessage(crossed(EXECUTE_LEG_QUOTE), { coinTicker, mandatory: true });
            expect(msg).not.toMatch(/has no \w+ price/);
            expect(msg).toContain('contract call');
            expect(msg).toContain(`${coinTicker} is the only way to pay a protocol fee here`);
            expect(msg).toContain('Send the contract call as its own transaction.');
        }
    });

    it('tells the user to split the batch when the refused step is not named', () => {
        const msg = nativeFeeErrorMessage(crossed(OLDER_BATCH_QUOTE), { coinTicker: 'DOGE', mandatory: true });
        expect(msg).not.toMatch(/has no DOGE price/);
        expect(msg).toContain('Send each step as its own transaction.');
    });

    it('keeps the XCHAIN advice on Bitcoin, where paying in XCHAIN prices the batch', () => {
        const msg = nativeFeeErrorMessage(crossed(EXECUTE_LEG_QUOTE), { coinTicker: 'BTC', mandatory: false });
        expect(msg).toMatch(/^Paying the protocol fee in BTC is not available for this action\./);
    });

    it('survives the submit failure filter every other form uses', () => {
        const msg = submitFailureMessage(crossed(EXECUTE_LEG_QUOTE), {
            coinTicker: 'DOGE', mandatory: true, chainId: 'dogecoin-testnet', fallback: 'fallback',
        });
        expect(msg).toBe(nativeFeeErrorMessage(crossed(EXECUTE_LEG_QUOTE), { coinTicker: 'DOGE', mandatory: true }));
        expect(msg).toContain('Send the contract call as its own transaction.');
    });

    it('uses the shared cross-chain notice when a batch contains a refused trade', () => {
        const quote = {
            supported: true,
            valid: false,
            action: 'BATCH',
            error: 'invalid: GET_COIN (cross-chain not enabled)',
        };
        const msg = submitFailureMessage(crossed(quote, 'invalid'), {
            coinTicker: 'DOGE', mandatory: true, chainId: 'dogecoin-mainnet', fallback: 'fallback',
        });
        expect(msg).toBe("Trades between two chains aren't open on mainnet yet. Nothing was signed or sent.");
        expect(msg).not.toContain('Waiting will not change this');
    });

    it('leaves the refusal of a single action unchanged', () => {
        expect(nativeFeeErrorMessage({ reason: 'unsupported' }, { coinTicker: 'DOGE', mandatory: true }))
            .toBe('This action cannot be submitted on this network: its protocol fee has no DOGE price, '
                + 'and DOGE is the only way to pay a protocol fee here.');
    });
});
