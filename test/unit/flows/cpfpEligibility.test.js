// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { isEntryReplaceable } from '../../../packages/core/src/flows/rbfReplace.js';

const descriptor = { displayName: 'Bitcoin', feeStrategy: { rbfSupported: true } };
const base = {
    txHash: '11'.repeat(32),
    chainId: 'bitcoin-mainnet',
    blockIndex: 0,
};

describe('pending action speed-up and cancel eligibility', () => {
    it('offers a planless signed broadcast only through wallet-owned CPFP change', () => {
        expect(isEntryReplaceable({
            ...base,
            action: 'BROADCAST_SIGNED_TX',
            pending: { rbf: null, hasStoredPlan: false, hasWalletChange: true },
        }, { descriptor })).toMatchObject({
            canSpeedUp: true,
            canCancel: false,
        });
    });

    it('offers no action for a planless signed broadcast with no wallet output', () => {
        expect(isEntryReplaceable({
            ...base,
            action: 'BROADCAST_SIGNED_TX',
            pending: { pendingTxId: 'legacy-record', rbf: null, hasStoredPlan: false, hasWalletChange: false },
        }, { descriptor })).toMatchObject({
            canSpeedUp: false,
            canCancel: false,
        });
    });

    it('offers an issuance CPFP speed-up without offering RBF cancel', () => {
        expect(isEntryReplaceable({
            ...base,
            action: 'ISSUE',
            pending: { rbf: false, hasWalletChange: true },
        }, { descriptor })).toMatchObject({
            canSpeedUp: true,
            canCancel: false,
        });
    });

    it('offers both actions for an RBF-signalled MULTISIGN send with a stored plan', () => {
        expect(isEntryReplaceable({
            ...base,
            action: 'SEND',
            pending: { rbf: true, hasStoredPlan: true, carrier: 'MULTISIGN' },
        }, { descriptor })).toMatchObject({
            canSpeedUp: true,
            canCancel: true,
        });
    });
});
