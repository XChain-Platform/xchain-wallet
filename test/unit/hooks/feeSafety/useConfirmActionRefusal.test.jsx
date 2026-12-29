// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useConfirmAction } from '../../../../packages/core/src/shared/hooks/useConfirmAction.js';
import {
    FEE_SAFETY_LIMITS_BY_COIN,
    NATIVE_FEE_SAFETY_REFUSAL,
} from '../../../../packages/core/src/sdk/feeSafety/limits.js';

afterEach(() => cleanup());

const settle = (p) => p.then((v) => ({ ok: v }), (e) => ({ err: e }));
const LIMIT = FEE_SAFETY_LIMITS_BY_COIN.litecoin;

function composedFor(actionString) {
    return {
        actionString, action: actionString.split('|')[0], version: Number(actionString.split('|')[1]),
        psbt: 'PSBT', encoding: 'OP_RETURN',
        expectedOutputs: { addressed: [], encoding: 'OP_RETURN' },
        tamperVerified: true,
        quote: { requiredFeeSats: LIMIT, feeDestination: 'feeDest' },
    };
}

async function approveWithFreshQuote(actionString, requiredFeeSats) {
    const { result } = renderHook(() => useConfirmAction());
    const onApprove = vi.fn(async () => ({ txid: 'T' }));
    const requoteNativeFee = vi.fn(async () => ({
        supported: true, valid: true, coin: 'LTC', requiredFeeSats,
        minAcceptable: '0.00000001', maxAcceptable: '99.00000000',
    }));
    let p;
    let out;
    await act(async () => {
        p = settle(result.current.confirm({
            compose: async () => composedFor(actionString),
            onApprove,
            chainId: 'litecoin-mainnet',
            preflight: vi.fn(async () => ({ verdict: 'pass', findings: [], unverified: [], stateHeight: 1 })),
            requoteNativeFee,
        }));
    });
    await waitFor(() => expect(result.current.phase).toBe('ready'));
    await act(async () => { out = await result.current.approve({}); });
    const error = result.current.error;
    await act(async () => { result.current.reject(); await p; });
    return { out, onApprove, error };
}

describe('useConfirmAction refuses a fresh quote above the local fee safety limit', () => {
    it('stops a bounded action before signing and shows the safety refusal', async () => {
        const { out, onApprove, error } = await approveWithFreshQuote('EXECUTE|0|contract|run', LIMIT + 1);
        expect(onApprove).not.toHaveBeenCalled();
        expect(out).toMatchObject({ interrupted: true, reason: 'fee-changed' });
        expect(out.requote).toMatchObject({ verdict: 'invalid', maxSats: LIMIT });
        expect(error?.message).toBe(NATIVE_FEE_SAFETY_REFUSAL);
    });

    it('does not apply the limit to a per-recipient action', async () => {
        const { out } = await approveWithFreshQuote('DIVIDEND|0|TICK|1|', LIMIT + 1);
        expect(out?.requote?.maxSats ?? null).not.toBe(LIMIT);
        expect(out?.requote?.reason ?? '').not.toMatch(/wallet safety limit/);
    });
});
