// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    confirm: vi.fn(),
    cpfpTx: vi.fn(),
    replaceTx: vi.fn(),
}));

vi.mock('../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging: { replaceTx: mocks.replaceTx, cpfpTx: mocks.cpfpTx } }),
}));
vi.mock('../../../packages/core/src/shared/hooks/useWalletMode.js', () => ({
    useWalletMode: () => ({ isWatcherMode: false, walletModeKnown: true }),
}));
vi.mock('../../../packages/core/src/shared/hooks/useConfirmModal.js', () => ({
    useConfirmModal: () => ({ confirm: mocks.confirm, request: null }),
}));
vi.mock('../../../packages/core/src/shared/components/ToastHost.jsx', async (importOriginal) => ({
    ...(await importOriginal()),
    useToast: () => ({ showToast: vi.fn() }),
}));

import { useRbfReplace } from '../../../packages/core/src/shared/routes/HistoryDetailCard.jsx';

const entry = {
    txHash: '11'.repeat(32),
    chainId: 'bitcoin-mainnet',
    blockIndex: 0,
    action: 'SEND',
    pending: { rbf: true, hasStoredPlan: true, hasWalletChange: true },
};

describe('History Speed up CPFP fallback', () => {
    beforeEach(() => {
        mocks.confirm.mockReset().mockResolvedValue(true);
        mocks.replaceTx.mockReset().mockResolvedValue({
            ok: false,
            code: 'RBF_UNAVAILABLE',
            reason: 'The stored carrier cannot be reproduced safely.',
        });
        mocks.cpfpTx.mockReset()
            .mockResolvedValueOnce({
                method: 'cpfp',
                originalFee: '0.000023',
                replacementFee: '0.0001412',
                feeIncrease: '0.0001182',
            })
            .mockResolvedValueOnce({
                method: 'cpfp',
                replacementTxHash: '22'.repeat(32),
            });
    });

    it('shows the CPFP quote and uses the same confirmation to broadcast the child', async () => {
        const { result } = renderHook(() => useRbfReplace({ entry, walletId: 'wallet-1' }));

        await act(async () => { await result.current.run('speedup'); });

        expect(mocks.replaceTx).toHaveBeenCalledTimes(1);
        expect(mocks.replaceTx).toHaveBeenCalledWith(expect.objectContaining({ preview: true }));
        expect(mocks.cpfpTx).toHaveBeenNthCalledWith(1, expect.objectContaining({ preview: true }));
        expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({
            message: expect.stringContaining('A follow-up payment back to this wallet pays the extra fee.'),
        }));
        expect(mocks.cpfpTx).toHaveBeenNthCalledWith(2, expect.not.objectContaining({ preview: true }));
        expect(result.current.done).toContain('22'.repeat(32));
    });
});
