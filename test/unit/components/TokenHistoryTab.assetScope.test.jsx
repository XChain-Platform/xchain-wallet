// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const { messaging } = vi.hoisted(() => ({
    messaging: {
        getAddressesByChain: vi.fn(),
        getAddressHistory: vi.fn(),
    },
}));

vi.mock('../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging, shell: 'web' }),
}));
vi.mock('../../../packages/core/src/shared/hooks/useTokenInfo.js', () => ({
    useTokenInfo: () => ({ divisibility: 0 }),
}));

import { TokenHistoryTab } from '../../../packages/core/src/shared/components/TokenHistoryTab.jsx';

const CHAIN = 'bitcoin-regtest';
const OWN = 'bcrt1q420wallet';
const OTHER = 'bcrt1qcounterparty';

function historyRow(actionIndex, action, fields) {
    return {
        action_index: String(actionIndex),
        action,
        block_index: 100 + actionIndex,
        block_time: 1_700_000_000 + actionIndex,
        tx_hash: `${String(actionIndex).padStart(2, '0')}${'ab'.repeat(31)}`,
        status: 'valid',
        ...fields,
    };
}

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('token History asset scope', () => {
    it('lists only exact asset fields and preserves send and receive signs', async () => {
        messaging.getAddressesByChain.mockResolvedValue({ [CHAIN]: [{ address: OWN }] });
        messaging.getAddressHistory.mockResolvedValue({ data: [
            historyRow(1, 'SEND', {
                tick: 'GFL', amount: '420', source: OWN, destination: OTHER,
            }),
            historyRow(2, 'SEND', {
                tick: 'GFL', amount: '9', source: OWN, destination: 'bcrt1q420memo', memo: '420',
                description: 'payment for 420',
            }),
            historyRow(3, 'SEND', {
                tick: '420.LONG', amount: '7', source: OWN, destination: OTHER,
            }),
            historyRow(4, 'SEND', {
                tick: '420', amount: '2', source: OWN, destination: OTHER,
            }),
            historyRow(5, 'SEND', {
                tick: '420', amount: '3', source: OTHER, destination: OWN,
            }),
        ] });

        const { container } = render(
            <TokenHistoryTab walletId="wallet" chainId={CHAIN} tick="420" />,
        );

        await waitFor(() => expect(container.querySelectorAll('[data-activity-row]')).toHaveLength(2));
        expect(screen.getByText('-2 420')).toBeInTheDocument();
        expect(screen.getByText('+3 420')).toBeInTheDocument();
        expect(screen.queryByText(/GFL/)).toBeNull();
        expect(screen.queryByText(/420\.LONG/)).toBeNull();
    });
});
