// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// D-58: SweepForm's form-level error survived the edit that
// answered it. Submit a bad destination, correct it (or empty the
// field), and the stale red line stayed up until the next submit - so
// an EMPTY destination sat under "This is not a valid Bitcoin regtest
// address", which is not what was wrong with it.
//
// The same finding exposed two `handleReview` branches that could never
// fire: "Destination address is required." and "Select at least one
// category to sweep." were both guarded by a submit button disabled in
// exactly those two states, so the user got a dead button and no
// reason. Send errors on an empty destination rather than disabling;
// SWEEP now agrees, which makes both branches reachable.
//
// These drive the real component. A source-grep smoke cannot tell a
// cleared error from an uncleared one.
//
// Queries go through `container` rather than getByRole/getByText: this
// form renders a large tree, and a failed role lookup spends minutes
// building testing-library's "here are the accessible roles" dump
// before it reports anything.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { SweepForm } from '../../../packages/core/src/shared/routes/SweepForm.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const CHAIN = 'bitcoin-mainnet';
// Both addresses are checksum-valid mainnet bech32 (the BIP173 vectors),
// because the destination battery runs a real checksum check: a made-up
// address short-circuits at the format branch and never reaches the
// same-as-source or category branches this file is about.
const SOURCE = Object.freeze({
    id: 'addr-1',
    address: 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3',
    publicKey: '02aa',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});
// A valid address the wallet does not own, so validation passes the
// format gate and reaches the later branches.
const OTHER = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const SECOND_CHAIN = 'litecoin-mainnet';
const SECOND_SOURCE = Object.freeze({
    id: 'addr-2',
    address: 'ltc1qyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zuxktx9',
    publicKey: '02bb',
    derivationPath: "m/84'/2'/0'/0/0",
    source: 'hd',
    signerId: 'signer-2',
});

const EMPTY_PREVIEW = Object.freeze({
    balances: { rows: [], error: null },
    ownerships: { rows: [], error: null },
    orders: { rows: [], error: null },
    swaps: { rows: [], error: null },
    dispensers: { rows: [], error: null },
    gatedTicks: { rows: [], error: null, partial: false },
});

async function mountSweep({
    walletMode = 'full',
    sweepPreview,
    addressesByChain = { [CHAIN]: [SOURCE] },
    activeByChain = { [CHAIN]: { id: SOURCE.id } },
    props = {},
} = {}) {
    const onBack = vi.fn();
    // A wallet's mode is published by the shell from the wallet list, not read
    // from settings.
    publishWalletModes({ wallets: [{ id: 'w', walletMode }], activeWalletId: 'w' });
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue(addressesByChain),
        getActiveAddresses: vi.fn().mockResolvedValue(activeByChain),
        signerReady: () => Promise.resolve({ ready: true }),
        getSettings: () => Promise.resolve({ walletMode }),
        getSignerStatus: () => Promise.resolve({ status: 'unlocked' }),
        getWalletBalances: () => Promise.resolve({ [CHAIN]: [] }),
        sweepPreview: sweepPreview || (() => Promise.resolve(EMPTY_PREVIEW)),
    };
    const messaging = new Proxy(target, {
        get(t, prop) {
            if (prop in t) return t[prop];
            return () => Promise.resolve({ rows: [] });
        },
        has: (t, prop) => prop in t,
    });
    const { container } = render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(SweepForm, { walletId: 'w', onBack, ...props }),
        ),
    );

    const q = {
        container,
        submit: () => container.querySelector('button[type="submit"]'),
        destination: () => labelledInput(container, 'Destination address'),
        // The lone memo has no label row; its accessible name is Memo.
        memo: () => container.querySelector('[data-form-section="memo"] textarea[aria-label="Memo"]'),
        category: (text) => within(container).getByRole('switch', { name: new RegExp(text) }),
        button: (label) => container.querySelector(`button[aria-label="${label}"]`),
        /** Text of every rendered alert, joined. Cheap and dump-free. */
        alerts: () => Array.from(container.querySelectorAll('[role="alert"]'))
            .map((n) => n.textContent).join(' | '),
    };
    // Wait for the loaded form: the source resolves and the destination
    // field exists (before that the route renders "Loading…").
    //
    // AND for the submit button to be live, which is a SEPARATE condition and
    // is the one every test below actually depends on. The button is disabled
    // by `!fromAddress || confirmAction.composing`, and the destination field
    // does NOT imply a resolved `fromAddress`: the form renders the whole
    // body either way, putting a "No address on this chain" alert where the
    // From field goes. So a gate that waits only for the field could return
    // before a source existed, and the next line -
    // `expect(q.submit().disabled).toBe(false)` - was a race against a render
    // rather than an assertion about behaviour. It won that race on every dev
    // box and lost it on the `coverage` job and on the CI runner,
    // where it read as the fix having regressed.
    //
    // The window itself is gone: useActionForm now derives the default source
    // in the same render that receives the addresses, so there is no longer a
    // render with the addresses loaded and no source (driven in
    // actionFormSourceSelection.test.jsx). This gate stays anyway, because
    // what these cases need is a submittable form, and saying so is cheap.
    //
    // Nothing in this file wants a disabled button: both cases assert `false`,
    // because the whole point of D-58 is that an empty destination
    // errors with a reason instead of presenting a dead control. So "loaded"
    // for this file means the form is ready to be submitted.
    await waitFor(() => {
        expect(q.destination()).toBeTruthy();
        expect(q.submit()).toBeTruthy();
        expect(q.submit().disabled).toBe(false);
    });
    return { ...q, onBack, messaging };
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

async function mountGatedSweep() {
    const missingHash = 'b'.repeat(64);
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [SOURCE] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: { id: SOURCE.id } }),
        signerReady: () => Promise.resolve({ ready: true }),
        getSettings: () => Promise.resolve({ walletMode: 'full' }),
        getSignerStatus: () => Promise.resolve({ status: 'unlocked' }),
        getWalletBalances: () => Promise.resolve({ [CHAIN]: [] }),
        sweepPreview: () => Promise.resolve({
            rows: [],
            gatedTicks: { rows: ['GATED'] },
        }),
        listGatedContent: () => Promise.resolve([
            { keyHash: 'a'.repeat(64), files: [{ actionIndex: 101 }] },
            { keyHash: missingHash, files: [{ actionIndex: 102 }] },
        ]),
        listGatedKeys: () => Promise.resolve([{ keyHash: 'a'.repeat(64) }]),
        copyGatedKeysToWallet: () => Promise.resolve({ copied: 1, skipped: 0 }),
        gatedContentScan: vi.fn().mockResolvedValue({}),
    };
    const messaging = new Proxy(target, {
        get(t, prop) {
            if (prop in t) return t[prop];
            return () => Promise.resolve({ rows: [] });
        },
        has: (t, prop) => prop in t,
    });
    const { container } = render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(SweepForm, {
                walletId: 'w',
                onBack() {},
                initialChainId: CHAIN,
                initialFromAddress: SOURCE.address,
                migrateTo: { walletId: 'new-wallet', name: 'New wallet', address: OTHER },
            }),
        ),
    );
    return { container, missingHash, messaging };
}

/** The <input> whose <label> text matches, without a role-tree scan. */
function labelledInput(container, labelText) {
    const label = Array.from(container.querySelectorAll('label'))
        .find((l) => l.textContent.trim().startsWith(labelText));
    if (!label) return null;
    if (label.control) return label.control;
    const id = label.getAttribute('for');
    return id ? container.querySelector(`#${CSS.escape(id)}`) : label.querySelector('input');
}

afterEach(() => {
    cleanup();
    resetWalletModes();
});

describe('SweepForm form-level errors (D-58)', () => {
    it('gives the network field a help tip and keeps each category description visible (U83)', async () => {
        const q = await mountSweep();

        expect(q.button('About Network')).toBeInTheDocument();
        expect(q.container).toHaveTextContent('Every token balance this address holds.');
        expect(within(q.container).queryByRole('button', { name: /^About Token balances/ })).toBeNull();
    });

    it('shows each What to sweep option as a switch row with a leading icon in one card', async () => {
        const q = await mountSweep();

        const list = q.container.querySelector('[data-sweep-what-list]');
        expect(list).toBeTruthy();
        const switches = within(list).getAllByRole('switch');
        expect(switches).toHaveLength(5);
        expect(within(list).queryAllByRole('checkbox')).toHaveLength(0);
        for (const input of switches) {
            const row = input.closest('label');
            expect(row.querySelector('svg')).toBeTruthy();
            expect(row.querySelector('[aria-hidden="true"] svg')).toBeTruthy();
        }
        // Protocol defaults: balances and ownerships on, the force-closes off.
        expect(q.category('Token balances').checked).toBe(true);
        expect(q.category('Token ownerships').checked).toBe(true);
        expect(q.category('Open orders').checked).toBe(false);
    });

    it('keeps network-kind text out of a regtest validation error', async () => {
        const chainId = 'bitcoin-regtest';
        const source = { ...SOURCE, id: 'regtest-source', address: 'mkHS9ne12qx9pS9VojpwU5xtRd4T7X7ZUt' };
        const q = await mountSweep({
            addressesByChain: { [chainId]: [source] },
            activeByChain: { [chainId]: { id: source.id } },
            props: { initialChainId: chainId },
        });

        fireEvent.change(q.destination(), { target: { value: 'not-an-address' } });
        fireEvent.click(q.submit());
        await waitFor(() => expect(q.alerts()).toMatch(/isn't a valid Bitcoin address/i));
        expect(q.container).not.toHaveTextContent(/regtest|testnet|Not mainnet/i);
    });

    it('says a malformed destination in the top summary and under the field', async () => {
        const q = await mountSweep();

        fireEvent.change(q.destination(), { target: { value: 'not-an-address' } });
        fireEvent.click(q.submit());

        await waitFor(() => expect(q.alerts()).toMatch(/isn't a valid Bitcoin address/i));
        const copies = q.container.textContent.split('isn\'t a valid Bitcoin address').length - 1;
        expect(copies).toBe(2);
        expect(q.destination()).toHaveAttribute('aria-invalid', 'true');
    });

    it('an empty destination errors with the reason instead of a dead button', async () => {
        const q = await mountSweep();

        expect(q.submit().disabled).toBe(false);
        fireEvent.click(q.submit());

        await waitFor(() => {
            expect(q.alerts()).toContain('Destination address is required.');
        });
    });

    it('zero selected categories errors with the reason instead of a dead button', async () => {
        const q = await mountSweep();
        // A valid third-party destination so validation reaches the
        // category check; then untick the two default-ON categories.
        fireEvent.change(q.destination(), { target: { value: OTHER } });
        fireEvent.click(q.category('Token balances'));
        fireEvent.click(q.category('Token ownerships'));

        expect(q.submit().disabled).toBe(false);
        fireEvent.click(q.submit());

        await waitFor(() => {
            expect(q.alerts()).toContain('Select at least one category to sweep.');
        });
    });

    it('editing the destination clears a stale destination error', async () => {
        const q = await mountSweep();

        fireEvent.change(q.destination(), { target: { value: 'not-an-address' } });
        fireEvent.click(q.submit());
        await waitFor(() => expect(q.alerts()).toMatch(/isn't a valid/i));

        // Emptying the field is the case that read worst: the old code
        // left "this isn't a valid address" under a field holding
        // nothing at all.
        fireEvent.change(q.destination(), { target: { value: '' } });
        await waitFor(() => expect(q.alerts()).not.toMatch(/isn't a valid/i));
    });

    it('re-selecting a category clears the stale "select at least one" error', async () => {
        const q = await mountSweep();
        fireEvent.change(q.destination(), { target: { value: OTHER } });
        fireEvent.click(q.category('Token balances'));
        fireEvent.click(q.category('Token ownerships'));
        fireEvent.click(q.submit());
        await waitFor(() => {
            expect(q.alerts()).toContain('Select at least one category to sweep.');
        });

        fireEvent.click(q.category('Token balances'));
        await waitFor(() => {
            expect(q.alerts()).not.toContain('Select at least one category to sweep.');
        });
    });

    it('editing the memo clears a stale memo error', async () => {
        const q = await mountSweep();
        fireEvent.change(q.destination(), { target: { value: OTHER } });
        fireEvent.change(q.memo(), { target: { value: 'a|b' } });
        fireEvent.click(q.submit());
        await waitFor(() => expect(q.alerts()).toMatch(/Memo can't contain/));

        fireEvent.change(q.memo(), { target: { value: 'ab' } });
        await waitFor(() => expect(q.alerts()).not.toMatch(/Memo can't contain/));
    });

    it('the same-as-source error clears once the destination is changed', async () => {
        const q = await mountSweep();
        fireEvent.change(q.destination(), { target: { value: SOURCE.address } });
        fireEvent.click(q.submit());
        await waitFor(() => expect(q.alerts()).toMatch(/would move nothing anywhere/));

        fireEvent.change(q.destination(), { target: { value: OTHER } });
        await waitFor(() => expect(q.alerts()).not.toMatch(/would move nothing anywhere/));
    });
});

describe('SweepForm destination spelling', () => {
    it('treats the capitalised source address as the source itself', async () => {
        const q = await mountSweep();
        fireEvent.change(q.destination(), { target: { value: SOURCE.address.toUpperCase() } });
        fireEvent.click(q.submit());
        await waitFor(() => expect(q.alerts()).toMatch(/would move nothing anywhere/));
    });

    it('doesn\'t announce a capitalised copy of an own address as a third party', async () => {
        const second = { ...SOURCE, id: 'addr-own-2', address: OTHER };
        const q = await mountSweep({
            addressesByChain: { [CHAIN]: [SOURCE, second] },
        });
        fireEvent.change(q.destination(), { target: { value: OTHER.toUpperCase() } });
        await waitFor(() => expect(q.container.textContent).not.toContain('Not your address'));
    });
});

describe('SweepForm gated key details', () => {
    it('keeps Recover Keys enabled and reports a missing scan password', async () => {
        const { container, messaging } = await mountGatedSweep();
        await waitFor(() => expect(container.textContent).toContain('GATED: 1/2 unlock keys in the vault - missing'));
        fireEvent.click(within(container).getByRole('button', { name: /^Gated-Content Keys/ }));

        const recover = within(container).getByRole('button', { name: 'Recover Keys' });
        expect(recover).not.toBeDisabled();
        fireEvent.click(recover);

        await waitFor(() => expect(container.querySelector('[data-form-errors]'))
            .toHaveTextContent('Enter the wallet password to scan.'));
        expect(labelledInput(container, 'Wallet password (key recovery scan)'))
            .toHaveAttribute('aria-invalid', 'true');
        expect(messaging.gatedContentScan).not.toHaveBeenCalled();
    });

    it('lists every missing unlock key hash', async () => {
        const { container, missingHash } = await mountGatedSweep();

        await waitFor(() => {
            expect(container.textContent).toContain('GATED: 1/2 unlock keys in the vault - missing');
            expect(container.textContent).toContain(missingHash);
        });
        // The keys group is a closed section; open it first. It carries no
        // "I understand" acknowledgement box: the confirm step says it instead.
        fireEvent.click(within(container).getByRole('button', { name: /^Gated-Content Keys/ }));
        expect(within(container).queryByRole('checkbox', { name: /Sweep anyway|I understand/ })).toBeNull();
        expect(container.textContent).not.toMatch(/I understand/);
    });

    it('lets the sweep continue with keys missing and says so at the confirm step', async () => {
        // Watcher mode stops at the review page, the confirm step this lane shows.
        publishWalletModes({ wallets: [{ id: 'w', walletMode: 'watcher' }], activeWalletId: 'w' });
        const { container } = await mountGatedSweep();
        await waitFor(() => expect(container.textContent).toContain('GATED: 1/2 unlock keys in the vault - missing'));
        // The form itself says nothing about missing keys beyond the key list.
        expect(container.textContent).not.toContain('their gated content may never open');

        const submit = container.querySelector('button[type="submit"]');
        await waitFor(() => expect(submit).toBeEnabled());
        fireEvent.click(submit);

        await waitFor(() => expect(container.textContent).toContain(
            "Unlock keys for GATED aren't in the vault, so their gated content may never open in the new wallet.",
        ));
        expect(container.textContent).not.toMatch(/acknowledge sweeping without them/);
    });
});

describe('SweepForm preview and navigation states', () => {
    it('shows snapshot counts without item rows and starts with the visually untitled Network field', async () => {
        const q = await mountSweep({
            sweepPreview: () => Promise.resolve({
                ...EMPTY_PREVIEW,
                balances: {
                    rows: [
                        { tick: 'HIDDEN_ONE', quantity: '1', divisibility: 0 },
                        { tick: 'HIDDEN_TWO', quantity: '2', divisibility: 0 },
                    ],
                    error: null,
                },
            }),
        });

        await waitFor(() => expect(q.category('Token balances \\(2\\)')).toBeTruthy());

        // The standing notice is now the "About sweeping" help tip on the
        // plain What to sweep label; it carries the snapshot warning.
        fireEvent.click(q.button('About sweeping'));
        const tip = within(q.container.ownerDocument.body).getByRole('tooltip');
        expect(tip.textContent.replace(/\s+/g, ' ').trim()).toBe(
            'A sweep moves everything you tick here from this address to the destination '
            + 'address in one transaction, for example when you retire an address or move to a new wallet. '
            + 'The counts show what the address holds now; the sweep moves whatever it holds '
            + 'when the transaction confirms.',
        );
        expect(q.container).not.toHaveTextContent(/indicative/i);

        const categoriesSection = q.container.querySelector('[data-form-section="sweep"]');
        // What to sweep is a plain field label inside the main section, not
        // the section's heading.
        expect(categoriesSection.querySelector('[data-form-section-title]')).toHaveTextContent(/^Sweep Details$/);
        const whatLabel = categoriesSection.querySelector('[data-sweep-what-label]');
        expect(whatLabel).toHaveTextContent('What to sweep');
        expect(whatLabel.tagName).toBe('SPAN');
        expect(whatLabel).toContainElement(q.button('About sweeping'));
        expect(categoriesSection).toHaveTextContent('Token balances (2)');
        expect(categoriesSection).toHaveTextContent('Every token balance this address holds.');
        expect(categoriesSection).not.toHaveTextContent('HIDDEN_ONE');
        expect(categoriesSection).not.toHaveTextContent('HIDDEN_TWO');
        expect(categoriesSection.querySelector('ul')).toBeNull();

        // The first section is the closed From section, and Network leads it.
        const firstSection = q.container.querySelector('form [data-form-section]');
        expect(firstSection.getAttribute('data-form-section')).toBe('from');
        expect(firstSection).toHaveTextContent('From');
        expect(firstSection.querySelector('button[aria-label^="Network:"]').getAttribute('aria-label'))
            .toMatch(/^Network:/);
    });

    it('shows a clear empty state after every selected preview category resolves empty', async () => {
        const q = await mountSweep();

        await waitFor(() => {
            const hint = Array.from(q.container.querySelectorAll('p'))
                .find((node) => node.textContent.includes('Nothing is in the selected categories'));
            // U57: only the live line stays; the snapshot fact is the What to sweep tip.
            expect(hint.textContent.replace(/\s+/g, ' ').trim()).toBe(
                'Nothing is in the selected categories right now.',
            );
        });
    });

    it('renders one unavailable help line when multiple selected categories fail preview', async () => {
        const q = await mountSweep({
            sweepPreview: () => Promise.resolve({
                ...EMPTY_PREVIEW,
                balances: { rows: [], error: 'balance preview failed' },
                ownerships: { rows: [], error: 'ownership preview failed' },
            }),
        });

        await waitFor(() => {
            const copies = Array.from(q.container.querySelectorAll('p'))
                .filter((node) => node.textContent === 'Count unavailable for this category; the sweep still moves it.');
            expect(copies).toHaveLength(1);
        });
    });

    it('doesn\'t expose a balance lookup failure message', async () => {
        const q = await mountSweep({
            sweepPreview: () => Promise.reject(new Error('upstream host secret detail')),
        });

        await waitFor(() => {
            expect(q.container.textContent).toContain('Counts unavailable.');
            expect(q.container.textContent).not.toContain('upstream host secret detail');
        });
    });

    it('handles a preview transport that throws before returning a promise', async () => {
        const q = await mountSweep({
            sweepPreview: () => { throw new Error('transport disconnected'); },
        });

        await waitFor(() => {
            expect(q.container.textContent).toContain('Counts unavailable.');
            expect(q.container.textContent).not.toContain('transport disconnected');
        });
    });

    it('doesn\'t let an older chain preview replace the current source preview', async () => {
        const first = deferred();
        const second = deferred();
        const q = await mountSweep({
            addressesByChain: {
                [CHAIN]: [SOURCE],
                [SECOND_CHAIN]: [SECOND_SOURCE],
            },
            activeByChain: {
                [CHAIN]: { id: SOURCE.id },
                [SECOND_CHAIN]: { id: SECOND_SOURCE.id },
            },
            props: { initialChainId: CHAIN },
            sweepPreview: vi.fn(({ chainId }) => (
                chainId === CHAIN ? first.promise : second.promise
            )),
        });

        await waitFor(() => expect(q.messaging.sweepPreview).toHaveBeenCalledWith({
            chainId: CHAIN,
            address: SOURCE.address,
        }));
        fireEvent.click(q.container.querySelector('button[aria-label^="Network:"]'));
        const litecoin = q.container.querySelector('button[aria-label="Select Litecoin"]');
        fireEvent.click(litecoin);
        await waitFor(() => expect(q.messaging.sweepPreview).toHaveBeenCalledWith({
            chainId: SECOND_CHAIN,
            address: SECOND_SOURCE.address,
        }));

        await act(async () => {
            second.resolve({
                ...EMPTY_PREVIEW,
                balances: {
                    rows: [
                        { tick: 'CURRENT_ONE', quantity: '1', divisibility: 0 },
                        { tick: 'CURRENT_TWO', quantity: '2', divisibility: 0 },
                    ],
                    error: null,
                },
            });
            await second.promise;
        });
        await waitFor(() => expect(q.category('Token balances \\(2\\)')).toBeTruthy());

        await act(async () => {
            first.resolve({
                ...EMPTY_PREVIEW,
                balances: { rows: [{ tick: 'STALE', quantity: '1', divisibility: 0 }], error: null },
            });
            await first.promise;
        });
        expect(q.category('Token balances \\(2\\)')).toBeTruthy();
        expect(q.container.textContent).not.toContain('Token balances (1)');
    });

    it('opens the wallet address picker for the destination', async () => {
        const q = await mountSweep();

        fireEvent.click(q.button('Choose destination address'));

        await waitFor(() => {
            expect(q.container.textContent).toContain('Destination Address');
        });
        // Search now lives in the picker's filter menu on the title line.
        fireEvent.click(q.button('Filter addresses'));
        await waitFor(() => {
            expect(q.container.ownerDocument.querySelector('input[aria-label="Search addresses"]')).toBeTruthy();
        });
    });

    it('returns from watcher review to the populated form without leaving the route', async () => {
        const q = await mountSweep({ walletMode: 'watcher' });
        fireEvent.change(q.destination(), { target: { value: OTHER } });
        fireEvent.click(q.submit());

        await waitFor(() => {
            expect(q.container.querySelector('[data-testid="confirm-modal"]')).not.toBeNull();
        });
        fireEvent.click(q.button('Back to previous screen'));

        await waitFor(() => {
            expect(q.destination()?.value).toBe(OTHER);
            expect(q.onBack).not.toHaveBeenCalled();
        });
    });
});
