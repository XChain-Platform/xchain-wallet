// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';

vi.mock('../../../../packages/core/src/flows/nativeFeeRequote.js', async (importOriginal) => {
    const real = await importOriginal();
    return { ...real, compareNativeFeeQuote: vi.fn(real.compareNativeFeeQuote) };
});

const { useConfirmAction } = await import('../../../../packages/core/src/shared/hooks/useConfirmAction.js');
const { compareNativeFeeQuote } = await import('../../../../packages/core/src/flows/nativeFeeRequote.js');

afterEach(() => {
    cleanup();
    compareNativeFeeQuote.mockClear();
});

const settle = (p) => p.then((v) => ({ ok: v }), (e) => ({ err: e }));

function composedFor(actionString) {
    return {
        actionString, action: actionString.split('|')[0], version: Number(actionString.split('|')[1]),
        psbt: 'PSBT', encoding: 'OP_RETURN',
        expectedOutputs: { addressed: [], encoding: 'OP_RETURN' },
        tamperVerified: true,
        quote: { requiredFeeSats: 2000000, feeDestination: 'feeDest' },
    };
}

async function limitPassedFor(chainId, actionString) {
    compareNativeFeeQuote.mockClear();
    const { result } = renderHook(() => useConfirmAction());
    const requoteNativeFee = vi.fn(async () => ({
        supported: true, valid: true, coin: 'LTC', requiredFeeSats: 2000000,
        minAcceptable: '0.01900000', maxAcceptable: '0.02200000',
    }));
    let p;
    await act(async () => {
        p = settle(result.current.confirm({
            compose: async () => composedFor(actionString),
            onApprove: async () => ({ txid: 'T' }),
            chainId,
            preflight: vi.fn(async () => ({ verdict: 'pass', findings: [], unverified: [], stateHeight: 1 })),
            requoteNativeFee,
        }));
    });
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await act(async () => { await result.current.approve({}); await p; });
    expect(compareNativeFeeQuote).toHaveBeenCalledOnce();
    return compareNativeFeeQuote.mock.calls[0][0].safetyLimitSats;
}

describe('useConfirmAction passes the local fee safety limit to the requote check', () => {
    it('passes the chain limit for a bounded action read from the composed bytes', async () => {
        expect(await limitPassedFor('litecoin-mainnet', 'EXECUTE|0|contract|run')).toBe(116_959_065);
        expect(await limitPassedFor('litecoin-mainnet', 'BET|2|123|0|1|')).toBe(116_959_065);
    });

    it('passes no limit for a per-recipient action or an unknown chain', async () => {
        expect(await limitPassedFor('litecoin-mainnet', 'DIVIDEND|0|TICK|1|')).toBe(null);
        expect(await limitPassedFor('ltc', 'EXECUTE|0|contract|run')).toBe(null);
    });
});
