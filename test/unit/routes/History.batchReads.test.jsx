// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { History } from '../../../packages/core/src/shared/routes/History.jsx';
import { resetHistoryBatchCapabilitiesForTests } from '../../../packages/core/src/shared/utils/historyPages.js';

const CHAIN = 'litecoin-regtest';
const NOW_S = Math.floor(Date.now() / 1000);

function addressRecords(count) {
    return Array.from({ length: count }, (_, index) => ({
        address: `mtkx2FQ7QhPPZmVyLKVWMkfmYmvQRUX${String(index).padStart(3, '0')}`,
        label: `Address ${index + 1}`,
    }));
}

function action(address, index = '42') {
    return {
        action: 'SEND',
        action_index: index,
        block_index: '100000',
        timestamp: String(NOW_S),
        tx_hash: `batch-render-${index}`,
        addresses: [address],
        effects: [{ address, tick: 'LTC', net_base: '-100000000' }],
        details: {
            action_format: 0,
            source: address,
            destination: 'rltc1qdestinationfixture',
            tick: 'LTC',
            amount: '1',
        },
        status: 'valid',
    };
}

function messagingFor(records, { batch = true } = {}) {
    const getWalletHistoryBatch = vi.fn(async (request) => {
        const row = action(request.addresses[0]);
        if (!batch) {
            const { details, status, ...legacyBatchRow } = row;
            return { amount_unit: 'base', actions: [legacyBatchRow], next_cursor: null };
        }
        return { amount_unit: 'base', actions: [row], next_cursor: null };
    });
    return {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: records }),
        getWalletHistoryBatch,
        getAddressHistory: vi.fn(async ({ address }) => [action(address)]),
        getLinksForAddress: vi.fn().mockResolvedValue([]),
        getAddressMempool: vi.fn().mockResolvedValue([]),
        getPendingTxsForAddress: vi.fn().mockResolvedValue([]),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: null }),
        listContacts: vi.fn().mockResolvedValue([]),
        getMultisigReceiveAddress: vi.fn().mockRejectedValue(new Error('none')),
        getSettings: vi.fn().mockResolvedValue({ verifyProofs: false, activeNetwork: 'regtest' }),
    };
}

function mount(messaging, walletId) {
    return render(
        <MessagingProvider shell="web" messaging={messaging}>
            <History walletId={walletId} accountId="account-1" />
        </MessagingProvider>,
    );
}

beforeEach(() => {
    globalThis.localStorage?.setItem('xc:historyGroupingMode', 'flat');
});

afterEach(() => {
    cleanup();
    resetHistoryBatchCapabilitiesForTests();
    globalThis.localStorage?.removeItem('xc:historyGroupingMode');
});

describe.each([5, 50])('History request counts for %i addresses', (count) => {
    it('uses enriched batch history when supported', async () => {
        const messaging = messagingFor(addressRecords(count));
        const view = mount(messaging, `batch-count-${count}`);

        await waitFor(() => {
            expect(view.container.querySelectorAll('[data-history-key]').length).toBeGreaterThan(0);
        });
        expect(messaging.getWalletHistoryBatch).toHaveBeenCalledTimes(Math.ceil(count / 20));
        expect(messaging.getAddressHistory).not.toHaveBeenCalled();
        expect(messaging.getLinksForAddress).not.toHaveBeenCalled();
    });

    it('falls back to the per-address history and link reads', async () => {
        const messaging = messagingFor(addressRecords(count), { batch: false });
        const view = mount(messaging, `legacy-count-${count}`);

        await waitFor(() => {
            expect(view.container.querySelectorAll('[data-history-key]').length).toBeGreaterThan(0);
        });
        expect(messaging.getWalletHistoryBatch).toHaveBeenCalledTimes(1);
        expect(messaging.getAddressHistory).toHaveBeenCalledTimes(count);
        expect(messaging.getLinksForAddress).toHaveBeenCalledTimes(count);
    });
});

describe('History batch rendering parity', () => {
    it('renders the enriched batch row exactly like the per-address fixture', async () => {
        const records = addressRecords(1);
        const batchedMessaging = messagingFor(records);
        const batchedView = mount(batchedMessaging, 'batch-parity');
        await waitFor(() => expect(batchedView.container.querySelector('[data-history-row]')).not.toBeNull());
        const batchRow = batchedView.container.querySelector('[data-history-row]');
        const batchRender = {
            text: batchRow.textContent,
            label: batchRow.getAttribute('aria-label'),
            description: batchRow.getAttribute('aria-description'),
        };

        cleanup();
        resetHistoryBatchCapabilitiesForTests();
        const legacyMessaging = messagingFor(records, { batch: false });
        const legacyView = mount(legacyMessaging, 'legacy-parity');
        await waitFor(() => expect(legacyView.container.querySelector('[data-history-row]')).not.toBeNull());
        const legacyRow = legacyView.container.querySelector('[data-history-row]');
        expect({
            text: legacyRow.textContent,
            label: legacyRow.getAttribute('aria-label'),
            description: legacyRow.getAttribute('aria-description'),
        }).toEqual(batchRender);
    });

    it('requests the older cursor page only after Show More History', async () => {
        const records = addressRecords(1);
        const address = records[0].address;
        const rows = Array.from({ length: 150 }, (_, index) => ({
            ...action(address, String(150 - index)),
            timestamp: String(NOW_S - index),
        }));
        const messaging = messagingFor(records);
        messaging.getWalletHistoryBatch.mockImplementation(async (request) => ({
            amount_unit: 'base',
            actions: request.before ? rows.slice(100) : rows.slice(0, 100),
            next_cursor: request.before ? null : '50',
        }));
        messaging.getAddressHistory.mockResolvedValue({ data: rows.slice(0, 100), total: 150 });
        const view = mount(messaging, 'batch-on-demand');

        await waitFor(() => {
            expect(view.container.querySelectorAll('[data-history-key]')).toHaveLength(100);
        });
        expect(messaging.getWalletHistoryBatch).toHaveBeenCalledTimes(1);
        expect(messaging.getAddressHistory).toHaveBeenCalledTimes(1);
        expect(screen.getByText('100 of 150 history items shown')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Show More History' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Show More History' }));
        await waitFor(() => {
            expect(messaging.getWalletHistoryBatch).toHaveBeenCalledTimes(2);
            expect(view.container.querySelectorAll('[data-history-key]')).toHaveLength(150);
        });
        expect(messaging.getWalletHistoryBatch.mock.calls[1][0].before).toBe('50');
        expect(messaging.getAddressMempool).toHaveBeenCalledTimes(1);
        expect(messaging.getPendingTxsForAddress).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Refresh history' }));
        await waitFor(() => {
            expect(messaging.getAddressMempool).toHaveBeenCalledTimes(2);
            expect(messaging.getPendingTxsForAddress).toHaveBeenCalledTimes(2);
        });
    });

    it('applies the newest unfinished watermark across chains', async () => {
        const bitcoin = 'bitcoin-regtest';
        const litecoin = CHAIN;
        const btcAddress = addressRecords(1)[0];
        const ltcAddress = addressRecords(2)[1];
        const messaging = messagingFor([btcAddress]);
        messaging.getAddressesByChain.mockResolvedValue({
            [bitcoin]: [btcAddress],
            [litecoin]: [ltcAddress],
        });
        messaging.getWalletHistoryBatch.mockImplementation(async (request) => {
            const isBitcoin = request.chainId === bitcoin;
            const start = isBitcoin ? 300 : 200;
            const rows = Array.from({ length: 100 }, (_, index) => ({
                ...action(request.addresses[0], String(start - index)),
                timestamp: String(NOW_S - index - (isBitcoin ? 0 : 100)),
            }));
            return {
                amount_unit: 'base',
                actions: rows,
                next_cursor: isBitcoin ? '200' : null,
                total: isBitcoin ? 150 : 100,
            };
        });

        const view = mount(messaging, 'batch-cross-chain-watermark');

        await waitFor(() => {
            expect(messaging.getWalletHistoryBatch).toHaveBeenCalledTimes(2);
            expect(view.container.querySelectorAll('[data-history-key]')).toHaveLength(100);
        });
        expect(view.container.textContent).not.toContain('batch-render-200');
    });

    it('uses nested batch LINK fields to thread the linked action', async () => {
        const records = addressRecords(1);
        const address = records[0].address;
        const linked = {
            ...action(address, '320'),
            action: 'STAKE',
            tx_hash: 'linked-stake-320',
            details: { source: address },
        };
        const link = {
            ...action(address, '326'),
            action: 'LINK',
            tx_hash: 'link-326',
            details: {
                source: address,
                coin1: 'LTC',
                coin2: 'BTC',
                coin1_action_index: '320',
                coin2_action_index: '99',
            },
        };
        const messaging = messagingFor(records);
        messaging.getWalletHistoryBatch.mockResolvedValue({
            amount_unit: 'base',
            actions: [link, linked],
            next_cursor: null,
        });
        mount(messaging, 'batch-link-details');

        expect(await screen.findByTitle('Linked to BTC #99')).toBeInTheDocument();
        expect(messaging.getLinksForAddress).not.toHaveBeenCalled();
    });
});
