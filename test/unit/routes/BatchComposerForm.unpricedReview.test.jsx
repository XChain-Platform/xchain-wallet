// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The review of a batch the network cannot price says so before Sign Batch is
// tapped, and never promises a price "at review" on the review itself.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { BatchComposerForm } from '../../../packages/core/src/shared/routes/BatchComposerForm.jsx';
import { NativeFeeForfeitError } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { selectOption } from '../../helpers/selectOption.js';

const refusedQuote = (coin) => ({
    supported: false, action: 'BATCH', coin, denied: true, valid: false, deniedSubAction: 'EXECUTE',
    error: 'native fee quote not supported for BATCH with a EXECUTE sub-command '
        + '(the public quote cannot safely run it)',
});
const REFUSAL = /network can't price a contract call inside a batch/;

async function openReview(chain, quote, overrides = {}) {
    const from = {
        id: 'address-1', address: 'batch-sender', publicKey: '02'.padEnd(66, 'a'),
        derivationPath: "m/84'/0'/0'/0/0", source: 'hd',
    };
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [chain]: [from] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [chain]: from }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        listActions: vi.fn().mockResolvedValue(['SEND', 'BROADCAST']),
        validateAction: vi.fn().mockResolvedValue({ valid: true, errors: [] }),
        getAddressBalances: vi.fn().mockResolvedValue({ native: { tick: 'X', quantity: '1', divisibility: 8 }, tokens: [] }),
        buildBatchCommand: vi.fn().mockResolvedValue({ command: 'BROADCAST|0|1|hello', subStrings: [] }),
        quoteProtocolFee: vi.fn().mockResolvedValue(quote),
        ...overrides,
    };
    render(<MessagingProvider shell="web" messaging={messaging}><BatchComposerForm walletId="w" onBack={() => {}} /></MessagingProvider>);
    selectOption(await screen.findByRole('combobox', { name: 'Action' }), 'BROADCAST');
    fireEvent.click(screen.getByRole('button', { name: 'Review 1 Transaction' }));
    const sign = await screen.findByRole('button', { name: 'Sign Batch' });
    await waitFor(() => expect(messaging.quoteProtocolFee).toHaveBeenCalled());
    await waitFor(() => expect(row('protocol')).not.toContain('Calculating'));
    return { messaging, sign };
}
const row = (kind) => document.querySelector(`[data-fees-row="${kind}"]`).textContent;

afterEach(cleanup);

describe('the review of a batch that cannot be priced', () => {
    it.each([['dogecoin-mainnet', 'DOGE'], ['litecoin-mainnet', 'LTC']])('states the refusal before Sign Batch on %s', async (chain, coin) => {
        const { sign } = await openReview(chain, refusedQuote(coin));
        expect(screen.getAllByText(REFUSAL)).toHaveLength(1);
        expect(screen.getByText(REFUSAL).textContent).toContain(`${coin} is the only way to pay`);
        expect(row('protocol')).toContain('Not available');
        expect(row('total')).toContain('Not available');
        expect(document.body.textContent).not.toContain('Priced at review');
        expect(sign.disabled).toBe(false);
    });

    it('keeps the refusal once when Sign Batch is tapped anyway', async () => {
        const composeForConfirm = vi.fn().mockRejectedValue(
            new NativeFeeForfeitError({ reason: 'unsupported', quote: refusedQuote('DOGE') }),
        );
        const { sign } = await openReview('dogecoin-mainnet', refusedQuote('DOGE'), { composeForConfirm });
        fireEvent.submit(sign.closest('form'));
        await waitFor(() => expect(composeForConfirm).toHaveBeenCalledTimes(1));
        await screen.findByRole('button', { name: 'Sign Batch' });
        await waitFor(() => expect(screen.getAllByText(REFUSAL)).toHaveLength(1));
    });

    it('says the fee is not known yet, with no refusal, when no quote came back', async () => {
        await openReview('dogecoin-mainnet', null);
        expect(row('protocol')).toContain('Not known yet');
        expect(row('total')).toContain('Not known yet');
        expect(document.body.textContent).not.toMatch(REFUSAL);
        expect(document.body.textContent).not.toContain('Priced at review');
    });

    it('states no refusal on Bitcoin, where XCHAIN can pay', async () => {
        await openReview('bitcoin-mainnet', refusedQuote('BTC'));
        expect(row('protocol')).toContain('Not known yet');
        expect(document.body.textContent).not.toMatch(REFUSAL);
    });

    it.each([
        ['bitcoin-mainnet', 'No XCHAIN was charged. The network fee is already spent.'],
        ['dogecoin-mainnet', 'The network fee, and the contract fee you paid in DOGE, are already spent.'],
    ])('names who paid when a contract call in a batch on %s found its block full', async (chain, words) => {
        const composeForConfirm = vi.fn().mockRejectedValue(Object.assign(
            new Error('Action was indexed but marked invalid: invalid: BLOCK_LIMIT'),
            { name: 'SDKActionError', code: 'ACTION_REJECTED' },
        ));
        const { sign } = await openReview(chain, null, {
            composeForConfirm, buildBatchCommand: vi.fn().mockResolvedValue({ command: 'EXECUTE|0|12|run', subStrings: [] }),
        });
        fireEvent.submit(sign.closest('form'));
        await waitFor(() => expect(document.body.textContent).toContain(words));
        expect(document.body.textContent).not.toContain('If its contract fee was paid');
    });

    it('shows a priced batch as before', async () => {
        await openReview('dogecoin-mainnet', { supported: true, valid: true, xchainFee: '0.5', requiredFeeSats: '120000000' });
        expect(row('protocol')).toContain('1.2 DOGE');
        expect(document.body.textContent).not.toMatch(REFUSAL);
    });
});
