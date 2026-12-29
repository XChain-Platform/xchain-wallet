// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// M2.3 driven through the real History route: the row-level pending
// state, the detail branch behind it, and the handoff when the
// transaction confirms while the user is reading it.
//
// The row half is not decoration. Acceptance test 3 asks for a
// transaction the network never reported to be findable in a LIST, and
// the list said "unconfirmed" for every blockless row: the same word for
// a healthy send and for one that never reached a node.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, waitFor, cleanup, fireEvent, within } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { History, detailActionLabel } from '../../../packages/core/src/shared/routes/History.jsx';
import { PENDING_POLL_INTERVAL_MS } from '../../../packages/core/src/flows/balances.js';
import {
    dismissAllOverlays,
    resetBackStackForTests,
} from '../../../packages/core/src/ui/backStack.js';

const CHAIN = 'litecoin-regtest';
const OURS = 'mtkx2FQ7QhPPZmVyLKVWMkfmYmvQRUXCmi';
const THEIRS = 'moV6MFm6cLkPXAhLKGRAGyPTPtFYPMYLW1';
const SEEN_HASH = 'aa11bb22cc33dd44ee55ff6677889900aabbccddeeff00112233445566778899';
const LOCAL_HASH = '1122334455667788990011223344556677889900aabbccddeeff001122334455';
const REPLACEMENT_HASH = 'ffeeddccbbaa99887766554433221100ffeeddccbbaa998877665544332211ff';

function stubMessaging({ mempool = [], pendingTxs = [], history = [], replaceTx } = {}) {
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [{ address: OURS }] }),
        getAddressHistory: vi.fn().mockResolvedValue(history),
        getLinksForAddress: vi.fn().mockResolvedValue([]),
        getAddressMempool: vi.fn().mockResolvedValue(mempool),
        getPendingTxsForAddress: vi.fn().mockResolvedValue(pendingTxs),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: null }),
        getMultisigReceiveAddress: vi.fn().mockRejectedValue(new Error('none')),
        getSettings: vi.fn().mockResolvedValue({}),
        listContacts: vi.fn().mockResolvedValue([]),
        getActionByIndex: vi.fn().mockResolvedValue(null),
    };
    if (replaceTx) messaging.replaceTx = replaceTx;
    return messaging;
}

function mountHistory(fixtures) {
    const messaging = stubMessaging(fixtures);
    const view = render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(History, { walletId: 'w1', accountId: 'a1' }),
        ),
    );
    return { messaging, view };
}

/** An incoming mempool row in the explorer's own wire vocabulary. */
function mempoolRow(over = {}) {
    return {
        tx_hash: SEEN_HASH,
        source: THEIRS,
        action: 'SEND',
        // Both amounts are above zero on purpose: the decoder mirrors the
        // SDK's `isPosNum`, which fails the whole action on a zero output,
        // and this fixture is here for the pairing rather than for that.
        data: `SEND|2|XCHAIN|100|${OURS}|SPARE|7|${THEIRS}|thanks`,
        first_seen: Math.floor(Date.now() / 1000) - 30,
        destinations: [OURS],
        ...over,
    };
}

/** Our own broadcast, old enough that no node should still be silent. */
function staleLocalSend(over = {}) {
    return {
        id: 'ptx-stale',
        chain: 'LTC',
        network: 'regtest',
        fromAddress: OURS,
        toAddress: THEIRS,
        action: 'SEND',
        actionSummary: 'Send 100 XCHAIN',
        txid: LOCAL_HASH,
        status: 'broadcast',
        createdAt: new Date(Date.now() - 700000).toISOString(),
        broadcastAt: new Date(Date.now() - 600000).toISOString(),
        mempoolSeenAt: null,
        rbfReplacement: null,
        rbf: true,
        hasStoredPlan: true,
        tick: 'XCHAIN',
        amount: '100',
        ...over,
    };
}

function confirmedRow(txHash, over = {}) {
    return {
        action_index: '1255',
        action: 'SEND',
        block_index: 7707,
        timestamp: Math.floor(Date.now() / 1000) - 10,
        tx_hash: txHash,
        source: THEIRS,
        ...over,
    };
}

/** The row button carrying a given pending state, ready to click. */
function rowFor(view, state) {
    const label = view.container.querySelector(`[data-pending-state="${state}"]`);
    return label ? label.closest('button') : null;
}

async function openRow(view, state) {
    await waitFor(() => expect(rowFor(view, state)).toBeTruthy());
    fireEvent.click(rowFor(view, state));
    return screen.getByRole('region', { name: 'Transaction details' });
}

/**
 * The pending panel inside an open detail card. Scoped, because the
 * status timeline beside it reads the same state from the same helper
 * and renders the same words, which is the point of one copy table.
 */
function panelIn(region) {
    return within(region).getByRole('region', { name: 'Pending transaction' });
}

afterEach(() => {
    cleanup();
    resetBackStackForTests();
    vi.useRealTimers();
});


/**
 * The decoded output line reading "<amount> to <address>". The address keeps
 * both ends on screen and the whole value in its title.
 */
function outputLine(container, amount, address) {
    const short = `${address.slice(0, 6)}…${address.slice(-6)}`;
    return within(container).getAllByRole('listitem').find((li) => (
        li.textContent.startsWith(`${amount} to ${short}`)
        && li.querySelector(`[title="${address}"]`)
    )) || null;
}

describe('History row labels a pending transaction by state', () => {
    it('never prints the word "unconfirmed" at the user', async () => {
        const { view } = mountHistory({ mempool: [mempoolRow()] });
        await waitFor(() => expect(rowFor(view, 'seen')).toBeTruthy());
        expect(view.container.textContent).not.toMatch(/unconfirmed/i);
        expect(rowFor(view, 'seen').textContent).toContain('pending');
    });

    it('separates a transaction no node has reported from healthy pending', async () => {
        // Both rows are blockless, both used to read "unconfirmed", and
        // one of them may never have reached the network at all.
        const { view } = mountHistory({
            mempool: [mempoolRow()],
            pendingTxs: [staleLocalSend()],
        });
        await waitFor(() => expect(rowFor(view, 'not-seen')).toBeTruthy());
        const healthy = view.container.querySelector('[data-pending-state="seen"]');
        const warned = view.container.querySelector('[data-pending-state="not-seen"]');

        expect(warned.textContent).toContain('not seen by network');
        expect(healthy.textContent).not.toContain('not seen by network');
        // Visibly distinct, not merely differently worded: the warning
        // state carries a treatment the healthy one does not.
        expect(warned.className).toMatch(/pendingLabelWarning/);
        expect(healthy.className).not.toMatch(/pendingLabelWarning/);
    });

    it('marks a transaction this wallet has already replaced', async () => {
        const { view } = mountHistory({
            pendingTxs: [staleLocalSend({
                status: 'rbf-replaced',
                rbfReplacement: REPLACEMENT_HASH,
            })],
        });
        await waitFor(() => expect(rowFor(view, 'replaced')).toBeTruthy());
        expect(rowFor(view, 'replaced').textContent).toContain('replaced');
    });

    it('reads a send another transaction spent around as replaced, never as pending', async () => {
        // The coins this send spends are gone from the sender's unspent
        // outputs and nothing lists it: it can never confirm, so neither the
        // row's status nor the detail may call it pending.
        const { view } = mountHistory({ pendingTxs: [staleLocalSend({ replacedElsewhere: true })] });
        await waitFor(() => expect(rowFor(view, 'replaced-elsewhere')).toBeTruthy());
        const row = rowFor(view, 'replaced-elsewhere');
        expect(row.textContent).toMatch(/replaced/i);
        expect(row.textContent).not.toMatch(/\bPending\b/);
        const region = await openRow(view, 'replaced-elsewhere');
        const panel = panelIn(region);
        expect(within(panel).getByText('Another transaction spent the same coins. This one won\'t confirm.')).toBeTruthy();
        expect(panel.textContent).not.toContain('Pending, not yet validated by the service.');
    });
});

describe('History pending detail branch', () => {
    it('keeps the selected transaction open when the native app pauses', async () => {
        const { view } = mountHistory({ mempool: [mempoolRow()] });
        await openRow(view, 'seen');

        act(() => dismissAllOverlays());

        expect(screen.getByRole('region', { name: 'Transaction details' })).toBeInTheDocument();
    });

    it('says the indexer has not validated the action', async () => {
        const { view } = mountHistory({ mempool: [mempoolRow()] });
        const region = await openRow(view, 'seen');
        const panel = panelIn(region);
        expect(within(panel).getByText('Pending, not yet validated by the service.')).toBeTruthy();
        expect(within(panel).getByText('Held by the network, waiting for a block')).toBeTruthy();
        // Nothing on the page may claim acceptance before an indexer has
        // seen the block: a mempool row is pre-validation.
        expect(region.textContent).not.toMatch(/\bAccepted\b/);
    });

    it('reads the SEND outputs off the action data, paired correctly', async () => {
        // A v2 two-output SEND: the second output's amount sits four
        // segments away from the first, so a layout read loosely pairs
        // one output's amount with another output's destination.
        const { view } = mountHistory({ mempool: [mempoolRow()] });
        const region = await openRow(view, 'seen');
        expect(outputLine(region, `+100 XCHAIN`, OURS)).toBeTruthy();
        // The second output pays somebody else, so it is no gain of ours.
        expect(outputLine(region, `7 SPARE`, THEIRS)).toBeTruthy();
    });

    it('shows raw segments for an action it cannot decode, and invents no amounts', async () => {
        const { view } = mountHistory({
            mempool: [mempoolRow({ action: 'MINT', data: 'MINT|0|XCHAIN|100|^397' })],
        });
        const region = await openRow(view, 'seen');
        expect(within(region).getByText(/doesn't read Mint data/)).toBeTruthy();
        expect(within(region).getByText('^397')).toBeTruthy();
        expect(region.textContent).not.toContain('100 XCHAIN to');
    });

    it('labels our own record as ours when the network has reported nothing', async () => {
        const { view } = mountHistory({ pendingTxs: [staleLocalSend()] });
        const panel = panelIn(await openRow(view, 'not-seen'));
        expect(within(panel).getByText('Not seen by the network')).toBeTruthy();
        // Exact, apostrophe included: an ICU template treats a quote as
        // an escape in some positions, and a swallowed one would ship a
        // sentence nobody wrote.
        expect(within(panel).getByText(
            'Taken from this wallet\'s own record of the send. '
            + 'The network hasn\'t reported the transaction data yet.',
        )).toBeTruthy();
        expect(outputLine(panel, `-100 XCHAIN`, THEIRS)).toBeTruthy();
        expect(within(outputLine(panel, `-100 XCHAIN`, THEIRS)).getByRole('button', { name: 'Copy Address' }))
            .toHaveTextContent(/^Copy$/);
    });

    it('names an incoming transfer Receive in the action chip', async () => {
        const { view } = mountHistory({ mempool: [mempoolRow()] });
        const region = await openRow(view, 'seen');
        const chip = within(region).getByText('Receive', { selector: 'span[class*="actionTag"]' });
        expect(chip).toBeTruthy();
        expect(within(region).queryByText('Send', { selector: 'span[class*="actionTag"]' })).toBeNull();
    });

    it('names an outgoing transfer Send in the action chip', async () => {
        const { view } = mountHistory({ pendingTxs: [staleLocalSend()] });
        const region = await openRow(view, 'not-seen');
        expect(within(region).getByText('Send', { selector: 'span[class*="actionTag"]' })).toBeTruthy();
        expect(within(panelIn(region)).getByText(/record of the send\./)).toBeTruthy();
    });

    it('swaps an explorer favicon that fails to load for the explorer initial', async () => {
        const { view } = mountHistory({ mempool: [mempoolRow()] });
        const region = await openRow(view, 'seen');
        const favicons = Array.from(region.querySelectorAll('img[class*="detailActionFavicon"]'));
        expect(favicons.length).toBeGreaterThan(0);
        // The favicon sits in an Actions tab row titled "View on <explorer>".
        const label = favicons[0].closest('a, button').textContent.trim().replace(/^View on /, '').charAt(0);
        fireEvent.error(favicons[0]);
        expect(region.querySelectorAll('img[class*="detailActionFavicon"]').length)
            .toBe(favicons.length - 1);
        expect(within(region).getAllByText(label, { selector: 'span[class*="detailActionIcon"]' }).length)
            .toBeGreaterThan(0);
    });

    it('labels the action by direction only for plain transfers', () => {
        expect(detailActionLabel({ action: 'SEND' }, 'in')).toBe('Receive');
        expect(detailActionLabel({ action: 'SEND' }, 'out')).toBe('Send');
        expect(detailActionLabel({ action: 'SEND' }, 'self')).toBe('Send');
        expect(detailActionLabel({ action: 'SEND' }, null)).toBe('Send');
        // A non-transfer keeps its protocol name whichever way it points.
        expect(detailActionLabel({ action: 'ISSUE' }, 'in')).toBe('Issue');
        expect(detailActionLabel({ action: 'DISPENSER' }, 'out')).toBe('Dispenser');
    });

    it('upgrades the open detail in place when the transaction confirms', async () => {
        // Acceptance test 1's last clause. The pending entry is keyed on
        // its hash and the confirmed one on its action index, so the row
        // the user is reading changes key underneath them.
        const { messaging, view } = mountHistory({ mempool: [mempoolRow()] });
        const region = await openRow(view, 'seen');
        expect(within(region).getByText('Pending, not yet validated by the service.')).toBeTruthy();

        messaging.getAddressMempool.mockResolvedValue([]);
        messaging.getAddressHistory.mockResolvedValue([confirmedRow(SEEN_HASH)]);
        // The mount fan-out restarts the re-poll window when it lands, so a
        // focus inside that window is dropped by design; age the rows past
        // one interval first. Only Date is faked: waitFor polls on setInterval.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(Date.now() + PENDING_POLL_INTERVAL_MS);
        window.dispatchEvent(new Event('focus'));

        await waitFor(() => {
            expect(screen.queryByText('Pending, not yet validated by the service.')).toBeNull();
        });
        // Same view, still open, now showing the confirmed form.
        const upgraded = screen.getByRole('region', { name: 'Transaction details' });
        expect(within(upgraded).getAllByText('Confirmed').length).toBeGreaterThan(0);
        expect(view.container.querySelector('[data-pending-state]')).toBeNull();
    });
});

describe('History offers replacement only where it can still work', () => {
    it('withholds Speed up on an eligible pending entry when the shell cannot replace it', async () => {
        // Regtest pending: no action index for the XChain link and no
        // third-party explorer. Eligibility alone must not expose controls
        // that this shell cannot execute.
        const { view } = mountHistory({ pendingTxs: [staleLocalSend()] });
        const region = await openRow(view, 'not-seen');
        // The Actions tab still lists Copy receipt (it applies to every
        // entry), but it must not offer a replacement this shell cannot run.
        expect(within(region).getByText('Copy receipt')).toBeTruthy();
        expect(within(region).queryByText('Speed up transaction')).toBeNull();
        expect(within(region).queryByText('Cancel transaction')).toBeNull();
    });

    it('offers Speed up on an eligible pending entry when the shell can replace it', async () => {
        const { view } = mountHistory({
            pendingTxs: [staleLocalSend()],
            replaceTx: vi.fn(),
        });
        const region = await openRow(view, 'not-seen');
        expect(within(region).getByText('Speed up transaction')).toBeTruthy();
        expect(within(region).getByText('Cancel transaction')).toBeTruthy();
    });

    it('opens on the Actions tab, first and selected, with the actions as one ActionList', async () => {
        const { view } = mountHistory({
            pendingTxs: [staleLocalSend()],
            replaceTx: vi.fn(),
        });
        const region = await openRow(view, 'not-seen');
        const tabs = within(region).getAllByRole('tab');
        // Two views only, the shared Actions | Details toggle (2026-11-13).
        expect(tabs.map((tab) => tab.textContent.trim())).toEqual(['Actions', 'Details']);
        expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
        const list = within(region).getByRole('list', { name: 'Transaction actions' });
        const titles = within(list).getAllByRole('button').map((row) => row.querySelector('[class*="titleText"]')?.textContent);
        expect(titles).toEqual(['Speed up transaction', 'Cancel transaction', 'Share receipt', 'Copy receipt']);
        // Cancel is the danger row; the rest keep the default tone.
        const cancel = within(list).getByRole('button', { name: /^Cancel transaction/ });
        expect(cancel).toHaveAttribute('data-tone', 'danger');
        expect(within(list).getByRole('button', { name: /^Speed up transaction/ })).toHaveAttribute('data-tone', 'default');
        // Every row says what it does.
        expect(cancel).toHaveTextContent('Send the coins back to this wallet before it confirms');
        // The More pill and its menu are gone.
        expect(within(region).queryByText('More')).toBeNull();
        expect(within(region).queryByRole('menu')).toBeNull();
    });

    it('runs Cancel from its danger row into the cancel confirmation', async () => {
        const replaceTx = vi.fn(async (request) => (request.preview ? {
            originalFee: '0.00001',
            replacementFee: '0.00003',
            feeIncrease: '0.00002',
        } : { replacementTxHash: REPLACEMENT_HASH }));
        const { view } = mountHistory({ pendingTxs: [staleLocalSend()], replaceTx });
        const region = await openRow(view, 'not-seen');
        fireEvent.click(within(region).getByRole('button', { name: /^Cancel transaction/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Cancel this transaction?' });
        expect(within(dialog).getByText('Broadcast cancellation')).toBeTruthy();
        expect(replaceTx.mock.calls[0][0]).toMatchObject({ strategy: 'cancel', preview: true });
    });

    it('names the dropped XChain action and dismisses without broadcasting a cancellation', async () => {
        const replaceTx = vi.fn(async (request) => (request.preview ? {
            originalFee: '0.00001',
            replacementFee: '0.00003',
            feeIncrease: '0.00002',
        } : { replacementTxHash: REPLACEMENT_HASH }));
        const { view } = mountHistory({
            pendingTxs: [staleLocalSend({ tick: 'XCP', amount: '50' })],
            replaceTx,
        });
        const region = await openRow(view, 'not-seen');

        fireEvent.click(within(region).getByRole('button', { name: /^Cancel transaction/ }));

        const dialog = await screen.findByRole('dialog', { name: 'Cancel this transaction?' });
        expect(within(dialog).getByText(
            /Cancel drops this XChain send of 50 XCP to moV6MF…PMYLW1\. The transaction is replaced by a plain payment back to you, and the send never happens\./,
        )).toBeTruthy();
        fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Cancel this transaction?' })).toBeNull());
        expect(replaceTx).toHaveBeenCalledTimes(1);
        expect(replaceTx.mock.calls[0][0]).toEqual({
            chainId: CHAIN,
            originalTxHash: LOCAL_HASH,
            strategy: 'cancel',
            walletId: 'w1',
            feeRate: undefined,
            preview: true,
        });
    });

    it('opens the Save as contact form inside the Actions panel from its row', async () => {
        const { view } = mountHistory({ mempool: [mempoolRow()] });
        const region = await openRow(view, 'seen');
        const row = await within(region).findByRole('button', { name: /^Save as contact/ });
        expect(row).toHaveTextContent('Add the other address to your contacts');
        fireEvent.click(row);
        const panel = within(region).getByRole('tabpanel');
        const field = within(panel).getByRole('textbox', { name: /^Save .* as/ });
        expect(field).toBeTruthy();
        expect(within(panel).getByRole('list', { name: 'Transaction actions' })).toBeTruthy();
    });

    it('lists the explorer links first as "View on" rows that open in a new tab', async () => {
        const { view } = mountHistory({ mempool: [mempoolRow()] });
        const region = await openRow(view, 'seen');
        const list = within(region).getByRole('list', { name: 'Transaction actions' });
        const rows = within(list).getAllByRole('link');
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
            expect(row.textContent).toMatch(/^View on /);
            expect(row).toHaveAttribute('target', '_blank');
            expect(row).toHaveAttribute('rel', 'noopener noreferrer');
        }
        // The explorer rows come before every other row.
        expect(list.querySelector(':scope > li').querySelector('a')).toBe(rows[0]);
    });

    it('retains RBF availability when a local record merges with its mempool row', async () => {
        const { view } = mountHistory({
            mempool: [mempoolRow({ tx_hash: LOCAL_HASH, source: OURS })],
            pendingTxs: [staleLocalSend()],
            replaceTx: vi.fn(),
        });
        const region = await openRow(view, 'seen');
        expect(within(region).getByText('Speed up transaction')).toBeTruthy();
    });

    it.each([false, null])('withholds replacement when the recorded RBF flag is %s', async (rbf) => {
        const { view } = mountHistory({
            pendingTxs: [staleLocalSend({ rbf })],
            replaceTx: vi.fn(),
        });
        const region = await openRow(view, 'not-seen');
        expect(within(region).getByText('Copy receipt')).toBeTruthy();
        expect(within(region).queryByText('Speed up transaction')).toBeNull();
        expect(within(region).queryByText('Cancel transaction')).toBeNull();
    });

    it('shows the old fee, new fee, and added cost before broadcasting', async () => {
        const replaceTx = vi.fn(async (request) => (request.preview ? {
            originalFee: '0.00001',
            replacementFee: '0.00002',
            feeIncrease: '0.00001',
        } : { replacementTxHash: REPLACEMENT_HASH }));
        const { view } = mountHistory({ pendingTxs: [staleLocalSend()], replaceTx });
        const region = await openRow(view, 'not-seen');
        fireEvent.click(within(region).getByText('Speed up transaction'));

        const dialog = await screen.findByRole('dialog', { name: 'Speed up this transaction?' });
        expect(within(dialog).getByText(
            'Old fee: 0.00001 LTC. New fee: 0.00002 LTC. Additional cost: 0.00001 LTC.',
        )).toBeTruthy();
        expect(replaceTx).toHaveBeenCalledTimes(1);
        expect(replaceTx.mock.calls[0][0]).toMatchObject({ strategy: 'speedup', preview: true });

        fireEvent.click(within(dialog).getByText('Broadcast replacement'));
        await waitFor(() => expect(replaceTx).toHaveBeenCalledTimes(2));
        expect(replaceTx.mock.calls[1][0]).not.toHaveProperty('preview');
    });

    it('plainly reports a send that confirms after fee review', async () => {
        const replaceTx = vi.fn()
            .mockResolvedValueOnce({
                originalFee: '0.00001',
                replacementFee: '0.00002',
                feeIncrease: '0.00001',
            })
            .mockRejectedValueOnce(new Error('This transaction is already confirmed.'));
        const { view } = mountHistory({ pendingTxs: [staleLocalSend()], replaceTx });
        const region = await openRow(view, 'not-seen');
        fireEvent.click(within(region).getByText('Speed up transaction'));

        const dialog = await screen.findByRole('dialog', { name: 'Speed up this transaction?' });
        fireEvent.click(within(dialog).getByText('Broadcast replacement'));

        expect(await within(region).findByText('This transaction is already confirmed.')).toBeTruthy();
    });

    it('withdraws the offer once the transaction has been replaced', async () => {
        const { view } = mountHistory({
            pendingTxs: [staleLocalSend({
                status: 'rbf-replaced',
                rbfReplacement: REPLACEMENT_HASH,
            })],
            replaceTx: vi.fn(),
        });
        const region = await openRow(view, 'replaced');
        // The Actions tab lists every follow-up on offer: with the guard
        // removed it would carry exactly the rows under test.
        expect(within(region).getByText('Copy receipt')).toBeTruthy();
        expect(within(region).queryByText('Speed up transaction')).toBeNull();
        expect(within(region).queryByText('Cancel transaction')).toBeNull();
    });
});

describe('History shows a transaction this wallet proved into a block as confirmed', () => {
    /** Our own record, retired by the reconcile with the block it found. */
    const settledLocal = (over = {}) => staleLocalSend({
        id: 'ptx-settled',
        status: 'indexed',
        chainConfirmed: true,
        confirmedBlockIndex: 67881853,
        confirmedAt: new Date(Date.now() - 500000).toISOString(),
        ...over,
    });

    it('reads an action the service recorded nothing for as confirmed with no effect, never as lost', async () => {
        const { view } = mountHistory({
            pendingTxs: [settledLocal({ action: 'COINPAY', actionSummary: 'Pay 5 LTC', tick: null, amount: null })],
        });
        await waitFor(() => expect(rowFor(view, 'confirmed')).toBeTruthy());
        const label = view.container.querySelector('[data-pending-state="confirmed"]');
        expect(label.textContent).toContain('confirmed');
        expect(label.className).not.toMatch(/pendingLabelWarning/);
        // The record is a day old with no sighting: without the proof this
        // row would carry the not-seen warning.
        expect(view.container.querySelector('[data-pending-state="not-seen"]')).toBeNull();

        const region = await openRow(view, 'confirmed');
        const panel = within(region).getByRole('region', { name: 'Confirmed transaction' });
        expect(within(panel).getByText('Confirmed, no effect')).toBeTruthy();
        // Block numbers are shown raw, never grouped (ruling G123).
        expect(within(panel).getByText('Included in block 67881853')).toBeTruthy();
        expect(region.textContent).not.toMatch(/not seen by the network/i);
        expect(region.textContent).not.toMatch(/may never have reached/i);
        expect(region.textContent).not.toMatch(/no longer in (the )?mempool/i);
        expect(region.textContent).not.toContain('Pending, not yet validated by the service.');
        // A mined transaction is not offered a fee bump on the Actions tab.
        expect(within(region).getByText('Copy receipt')).toBeTruthy();
        expect(within(region).queryByText('Speed up transaction')).toBeNull();
        expect(within(region).queryByText('Cancel transaction')).toBeNull();
        // The status above is the one status the card shows: no Status view
        // repeats it as a timeline (operator ruling 2026-11-13).
        expect(within(region).queryByRole('tab', { name: 'Status' })).toBeNull();
    });

    it('reads a plain coin transfer as confirmed on the network, with its outputs and no pending note', async () => {
        const { view } = mountHistory({
            pendingTxs: [settledLocal({ actionSummary: 'Send 30 LTC', tick: 'LTC', amount: '30', confirmedBlockIndex: 7707 })],
        });
        const region = await openRow(view, 'confirmed');
        const panel = within(region).getByRole('region', { name: 'Confirmed transaction' });
        expect(within(panel).getByText('Confirmed on the network')).toBeTruthy();
        expect(outputLine(panel, `-30 LTC`, THEIRS)).toBeTruthy();
        expect(within(panel).queryByText(/has not reported the transaction data yet/)).toBeNull();
        expect(region.textContent).not.toMatch(/not seen by the network/i);
    });

    it('still reads as confirmed when only inclusion is known, without inventing a block', async () => {
        const { view } = mountHistory({
            pendingTxs: [settledLocal({ tick: 'LTC', amount: '30', confirmedBlockIndex: null })],
        });
        const region = await openRow(view, 'confirmed');
        expect(within(region).getByText('Confirmed on the network')).toBeTruthy();
        expect(region.textContent).not.toMatch(/Included in block/);
        expect(region.textContent).not.toMatch(/Confirmed at block/);
        expect(region.textContent).not.toMatch(/not seen by the network/i);
    });
});

describe('History failed-transaction detail words the stored error for a user', () => {
    /** A local record the wallet stamped failed with the error it caught. */
    function failedLocal(error) {
        return staleLocalSend({ id: 'ptx-failed', status: 'failed', txid: null, error });
    }

    async function openFailed(error) {
        const { view } = mountHistory({ pendingTxs: [failedLocal(error)] });
        const region = await openRow(view, 'failed');
        return within(region).getByRole('region', { name: 'Failed transaction' });
    }

    function proseOf(panel) {
        return Array.from(panel.querySelectorAll('p')).map((p) => p.textContent || '').join(' | ');
    }

    it('says when the wallet did not record a specific failure reason', async () => {
        const panel = await openFailed(null);
        expect(proseOf(panel)).toContain(
            "Couldn't send this transaction. The wallet did not record a specific reason.",
        );
        expect(panel.querySelector('details')).toBeNull();
    });

    it('keeps a function-prefixed precondition out of the prose', async () => {
        const raw = 'submitAction: params.TICK is required';
        const panel = await openFailed(raw);
        expect(proseOf(panel)).not.toMatch(/submitAction:|Reason:/);
        expect(proseOf(panel)).toContain("Couldn't send this transaction. Something went wrong. Try again.");
        const details = panel.querySelector('details');
        expect(details, 'raw text kept behind a disclosure').toBeTruthy();
        expect(details.querySelector('summary').textContent).toBe('Technical details');
        expect(details.textContent).toContain(raw);
    });

    it('keeps an SDK string out of the prose', async () => {
        const panel = await openFailed('broadcast.signedTx: SDK did not return a txid');
        expect(proseOf(panel)).not.toMatch(/SDK did not return|broadcast\.signedTx|Reason:/);
        expect(proseOf(panel)).toContain("Couldn't send this transaction. Something went wrong. Try again.");
    });

    it('turns a node reject code into a plain sentence and keeps the code in the details', async () => {
        const raw = 'bad-txns-inputs-missingorspent';
        const panel = await openFailed(raw);
        expect(proseOf(panel)).toMatch(/The network rejected this transaction\./);
        expect(proseOf(panel)).not.toContain(raw);
        expect(panel.querySelector('details').textContent).toContain(raw);
    });

    it('turns an insufficient-funds failure into the house sentence', async () => {
        const panel = await openFailed('Insufficient funds');
        expect(proseOf(panel)).toMatch(/You don't have enough funds for this transaction\./);
    });
});
