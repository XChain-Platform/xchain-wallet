// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// An opened contract action that failed, or that did not run, says so in its
// status bar and gives the reason when there is one.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ActionDetail } from '../../../packages/core/src/shared/routes/ActionDetail.jsx';
import { DetailCard } from '../../../packages/core/src/shared/routes/HistoryDetailCard.jsx';
import { normalizeHistoryRow } from '../../../packages/core/src/shared/utils/historyRow.js';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = 'bc1qwalletaddress000000000000000000000000001';

const entryWith = (status, overrides = {}) => normalizeHistoryRow({
    action_index: 12, action: 'EXECUTE', block_index: 100, tx_hash: 'aa'.repeat(32), status, ...overrides,
}, { chainId: CHAIN, address: ADDRESS });

function messagingWith(overrides = {}) {
    return {
        getSettings: vi.fn().mockResolvedValue({}),
        listContacts: vi.fn().mockResolvedValue([]),
        listWallets: vi.fn().mockResolvedValue([{ id: 'wallet-1', name: 'Wallet', walletMode: 'full' }]),
        verifyAction: vi.fn().mockResolvedValue({ status: 'verified', reason: null }),
        getActionByIndex: vi.fn().mockResolvedValue({ data: { status: 'reverted', error_message: 'Not the owner' } }),
        ...overrides,
    };
}

function open(entry, messaging = messagingWith()) {
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <ActionDetail entry={entry} walletId="wallet-1" onBack={() => {}} />
        </MessagingProvider>,
    );
    return messaging;
}

const steps = () => within(screen.getByRole('list', { name: 'Transaction Status' }))
    .getAllByRole('listitem').map((li) => li.dataset.state);
const lastStep = () => within(screen.getByRole('list', { name: 'Transaction Status' }))
    .getAllByRole('listitem').at(-1).textContent;

afterEach(cleanup);

describe('an opened contract action', () => {
    it.each(['reverted', 'failed', 'out_of_resource'])('shows Failed and the reason read once for a %s call', async (status) => {
        const messaging = open(entryWith(status));
        expect(steps()).toEqual(['done', 'done', 'done', 'error']);
        expect(lastStep()).toContain('Failed');
        expect(await screen.findByText('This contract action failed. Reason: Not the owner')).toBeTruthy();
        expect(messaging.getActionByIndex.mock.calls).toEqual([[{ chainId: CHAIN, actionIndex: '12' }]]);
    });

    it('says the wallet has no reason when the record holds none or cannot be read', async () => {
        for (const read of [
            () => Promise.resolve({ data: { status: 'reverted', error_message: null } }),
            () => Promise.reject(new Error('offline')),
        ]) {
            open(entryWith('reverted'), messagingWith({ getActionByIndex: vi.fn(read) }));
            expect(await screen.findByText('This contract action failed. The wallet has no reason for it.')).toBeTruthy();
            cleanup();
        }
    });

    it('says nothing about a reason while it is still being read', async () => {
        let answer;
        open(entryWith('reverted'), messagingWith({ getActionByIndex: vi.fn(() => new Promise((r) => { answer = r; })) }));
        expect(steps().at(-1)).toBe('error');
        expect(document.body.textContent).not.toContain('This contract action failed');
        await act(async () => { answer({ data: { error_message: 'Closed' } }); });
        await waitFor(() => expect(document.body.textContent).toContain('Reason: Closed'));
    });

    it('shows Did Not Run, with its reason, for a call the network refused', () => {
        const messaging = open(entryWith('invalid: insufficient funds (GAS_FEE)'));
        expect(steps()).toEqual(['done', 'done', 'done', 'warn']);
        expect(lastStep()).toContain('Did Not Run');
        expect(lastStep()).not.toContain('Failed');
        expect(screen.getByText('This contract action did not run. Reason: insufficient funds (GAS_FEE)')).toBeTruthy();
        expect(messaging.getActionByIndex).not.toHaveBeenCalled();
    });

    it('keeps the one full-block notice and marks the call as not run', () => {
        const messaging = open(entryWith('invalid: BLOCK_LIMIT'));
        expect(steps().at(-1)).toBe('warn');
        expect(screen.getAllByText(/no room left for this contract call/)).toHaveLength(1);
        expect(document.body.textContent).not.toContain('This contract action did not run');
        expect(messaging.getActionByIndex).not.toHaveBeenCalled();
    });

    it('covers a publish whose start-up code failed', async () => {
        open(entryWith('reverted', { action: 'DEPLOY' }));
        expect(steps().at(-1)).toBe('error');
        expect(await screen.findByText(/Reason: Not the owner/)).toBeTruthy();
    });

    it.each([
        ['invalid: constructor state write failed: value too long', 'constructor state write failed: value too long'],
        ['invalid: constructor failed: Not the owner', 'constructor failed: Not the owner'],
    ])('shows Failed for a publish whose start-up code ran and was refused: %s', (status, reason) => {
        const messaging = open(entryWith(status, { action: 'DEPLOY' }));
        expect(steps()).toEqual(['done', 'done', 'done', 'error']);
        expect(lastStep()).toContain('Failed');
        expect(screen.getByText(`This contract action failed. Reason: ${reason}`)).toBeTruthy();
        expect(document.body.textContent).not.toContain('did not run');
        expect(messaging.getActionByIndex).not.toHaveBeenCalled();
    });

    it.each([
        'CODE_HASH (missing chunk 2)', 'CODE_ENCODING (exceeds max size)', 'CONTRACT_MANIFEST (permissions must be an array)',
        'GAS_LIMIT (required)', 'SOURCE (sleeping)', 'insufficient funds (GAS)',
        'insufficient fee (native coin output required)', 'ACTION is not yet activated',
    ])('shows Did Not Run for a publish refused before its code ran: %s', (reason) => {
        open(entryWith(`invalid: ${reason}`, { action: 'DEPLOY' }));
        expect(steps().at(-1)).toBe('warn');
        expect(screen.getByText(`This contract action did not run. Reason: ${reason}`)).toBeTruthy();
    });

    it.each([['EXECUTE', 'success'], ['EXECUTE', 'valid'], ['DEPLOY', 'valid'], ['SEND', 'valid']])(
        'leaves a %s with status %s complete and reads nothing',
        (action, status) => {
            const messaging = open(entryWith(status, { action }));
            expect(steps()).toEqual(['done', 'done', 'done', 'done']);
            expect(document.body.textContent).not.toContain('This contract action');
            expect(messaging.getActionByIndex).not.toHaveBeenCalled();
        },
    );

    it.each([
        ['bitcoin-mainnet', 'on mainnet'],
        ['litecoin-testnet', 'on this network'],
    ])('marks a refused transfer to another chain on %s as not run and says why', (chainId, place) => {
        const refused = {
            ...entryWith('invalid: XBRIDGE (new cross-chain transfers closed)', { action: 'XBRIDGE' }), chainId,
        };
        const words = `Sending tokens to another chain isn't open ${place} yet. Tokens already on another chain can still be sent back.`;
        const messaging = open(refused);
        expect(steps()).toEqual(['done', 'done', 'done', 'warn']);
        expect(lastStep()).toContain('Did Not Run');
        expect(screen.getAllByText(words)).toHaveLength(1);
        expect(document.body.textContent).not.toContain('This contract action');
        expect(messaging.getActionByIndex).not.toHaveBeenCalled();
        cleanup();
        render(
            <MessagingProvider shell="web" messaging={messagingWith()}>
                <DetailCard entry={refused} walletId="wallet-1" showFiatInHistory={false} fiatCurrency="USD" />
            </MessagingProvider>,
        );
        expect(screen.getAllByText(words)).toHaveLength(1);
    });

    it.each(['valid', 'invalid: AMOUNT'])('leaves a transfer with status %s as it was', (status) => {
        open(entryWith(status, { action: 'XBRIDGE' }));
        expect(steps()).toEqual(['done', 'done', 'done', 'done']);
        expect(document.body.textContent).not.toContain('Sending tokens to another chain');
    });

    it('strips text tricks from the reason and keeps it short', async () => {
        open(entryWith('reverted'), messagingWith({
            getActionByIndex: vi.fn().mockResolvedValue({ data: { error_message: `a\u202Eb\n${'x'.repeat(900)}` } }),
        }));
        const text = (await screen.findByText(/This contract action failed\. Reason:/)).textContent;
        expect(text).not.toMatch(/[\u202E\n]/);
        expect(text.length).toBeLessThan(400);
    });

    it('shows the same words on the compact History card', async () => {
        render(
            <MessagingProvider shell="web" messaging={messagingWith()}>
                <DetailCard entry={entryWith('reverted')} walletId="wallet-1" showFiatInHistory={false} fiatCurrency="USD" />
            </MessagingProvider>,
        );
        expect(await screen.findByText('This contract action failed. Reason: Not the owner')).toBeTruthy();
    });
});
