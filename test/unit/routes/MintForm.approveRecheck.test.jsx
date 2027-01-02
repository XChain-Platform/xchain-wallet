// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Mint at Approve, in the desktop and extension shells. The Review press
// re-reads the token record, but the confirm page can sit open while the
// issuer locks minting from another window or device. Approve re-reads the
// record once more, so a lock that lands while the confirm page is open stops
// the signature with a plain notice instead of paying fees for a MINT the
// network refuses. A moved total supply stops the mint only when the reviewed
// amount no longer fits what is left, and the notice says how much that is.
// The same rule holds at Review. A re-read that throws or returns a
// loadError record signs, as at Review, and an unchanged record signs after a
// fresh read. A double press on Approve signs once, and a host that
// drops the signer call (a stopped extension worker) shows a notice after one
// compose and one signer call.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { MintForm } from '../../../packages/core/src/shared/routes/MintForm.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { typeCustomRate } from '../../helpers/customNetworkFee.js';

const CHAIN_ID = 'bitcoin-mainnet';
const ADDRESS = 'bc1qexampleexampleexampleexampleexampleex';
const ADDRESSES = {
    [CHAIN_ID]: [{
        id: 'addr-1',
        address: ADDRESS,
        publicKey: '02ab',
        derivationPath: "m/84'/0'/0'/0/0",
        source: 'hd',
    }],
};

function record(locks = {}, overrides = {}) {
    return {
        chainId: CHAIN_ID,
        tick: 'CAPTEST',
        creator: ADDRESS,
        maxSupply: '5000',
        totalSupply: '1000',
        mintMax: null,
        divisibility: 0,
        locks,
        ...overrides,
    };
}

function mountMint(shell, { mintToken, overrides = {}, minted = '0', fees = {} } = {}) {
    let current = record({}, overrides);
    let mintedNow = minted;
    let readFailure = null;
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue(ADDRESSES),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        listContacts: vi.fn().mockResolvedValue([]),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full', fees }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked', unlocked: true }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        isUnlocked: vi.fn().mockResolvedValue(true),
        getTokenInfo: vi.fn(async () => {
            if (readFailure === "throw") throw new Error("explorer unavailable");
            if (readFailure === "loadError") return { ...record({ mint: true }), loadError: "explorer unavailable" };
            return current;
        }),
        getMintedAmountForAddress: vi.fn(async () => {
            if (mintedNow === null) throw new Error('explorer unavailable');
            return { amount: mintedNow };
        }),
        composeForConfirm: vi.fn(async () => ({
            psbt: 'aa00',
            encoding: 'psbt',
            actionString: 'MINT|0|CAPTEST|4000',
            version: 1,
            chainId: CHAIN_ID,
            decoded: { summary: 'Mint 4,000 CAPTEST', details: [], warnings: [] },
        })),
        preflight: vi.fn(async () => ({
            schemaVersion: 1, verdict: 'pass', restricted: false, checksRun: ['local'],
            findings: [], unverified: [], quote: null, stateHeight: 1, elapsedMs: 1,
        })),
        checkInputLiveness: vi.fn(async () => ({ verdict: 'live' })),
        releaseEncoderInputs: vi.fn(async () => undefined),
        reserve: vi.fn(async () => ({ id: 'reservation' })),
        releaseReservation: vi.fn(async () => undefined),
        mintToken: mintToken || vi.fn(async () => ({ txid: 'ab'.repeat(32) })),
    };
    const proxy = new Proxy(messaging, {
        get(target, property) {
            if (property in target) return target[property];
            return undefined;
        },
    });
    render(
        <MessagingProvider shell={shell} messaging={proxy}>
            <MintForm walletId="w" initialChainId={CHAIN_ID} initialTick="CAPTEST" onBack={() => {}} />
        </MessagingProvider>,
    );
    return {
        messaging,
        lockMinting() { current = record({ mint: true, mint_supply: true }); },
        raiseSupply() { current = record({}, { totalSupply: "2500" }); },
        move(locks, next) { current = record(locks, { ...overrides, ...next }); },
        setMinted(amount) { mintedNow = amount; },
        failReads(mode) { readFailure = mode; },
    };
}

async function reachConfirm() {
    await screen.findByText(/^4,000 available to mint/);
    fireEvent.change(await screen.findByLabelText(/^Amount\b/), { target: { value: '4000' } });
    fireEvent.click(screen.getByRole('button', { name: /^Mint$/ }));
    // The footer is the bare Approve; the sentence names the action it signs.
    const approve = await screen.findByRole('button', { name: /^Approve$/ });
    expect(screen.getByTestId('confirm-sentence')).toHaveTextContent(/^Mint 4,000 CAPTEST/);
    expect(screen.queryByTestId('confirm-fee-protocol')).not.toBeInTheDocument();
    expect(screen.getByTestId('confirm-modal').textContent).not.toMatch(/unavailable/i);
    return approve;
}

afterEach(() => {
    cleanup();
    __clearTokenInfoCache();
});

describe.each(['desktop', 'extension'])('Mint Approve in the %s shell', (shell) => {
    it('refuses at Approve when minting locks while the confirm page is open', async () => {
        const { messaging, lockMinting } = mountMint(shell);
        const approve = await reachConfirm();
        lockMinting();
        await waitFor(() => expect(approve).not.toBeDisabled());
        fireEvent.click(approve);
        expect(await screen.findByText(/CAPTEST changed since this form opened/)).toBeInTheDocument();
        expect(messaging.mintToken).not.toHaveBeenCalled();
        expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1);
    });

    it('refuses at Approve when another mint leaves less than the reviewed amount', async () => {
        const { messaging, raiseSupply } = mountMint(shell);
        const approve = await reachConfirm();
        raiseSupply();
        await waitFor(() => expect(approve).not.toBeDisabled());
        fireEvent.click(approve);
        expect(await screen.findByText('Only 2,500 can still be minted.')).toBeInTheDocument();
        expect(messaging.mintToken).not.toHaveBeenCalled();
    });

    it.each(['throw', 'loadError'])('signs when the Approve re-read fails with %s', async (mode) => {
        const { messaging, failReads } = mountMint(shell);
        const approve = await reachConfirm();
        failReads(mode);
        await waitFor(() => expect(approve).not.toBeDisabled());
        const readsBefore = messaging.getTokenInfo.mock.calls.length;
        fireEvent.click(approve);
        expect(await screen.findByText('Minted')).toBeInTheDocument();
        expect(messaging.getTokenInfo.mock.calls.length).toBeGreaterThan(readsBefore);
        expect(messaging.mintToken).toHaveBeenCalledTimes(1);
        expect(screen.queryByText(/changed since this form opened/)).not.toBeInTheDocument();
    });

    it('signs at Approve when the record is unchanged and re-reads it fresh', async () => {
        const { messaging } = mountMint(shell);
        const approve = await reachConfirm();
        await waitFor(() => expect(approve).not.toBeDisabled());
        const readsBefore = messaging.getTokenInfo.mock.calls.length;
        fireEvent.click(approve);
        expect(await screen.findByText('Minted')).toBeInTheDocument();
        expect(messaging.mintToken).toHaveBeenCalledTimes(1);
        const approveReads = messaging.getTokenInfo.mock.calls.slice(readsBefore).map(([req]) => req);
        expect(approveReads).toContainEqual(expect.objectContaining({ chainId: CHAIN_ID, tick: 'CAPTEST', fresh: true }));
    });

    it('signs once when Approve is pressed twice', async () => {
        let finish;
        const mintToken = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
        const { messaging } = mountMint(shell, { mintToken });
        const approve = await reachConfirm();
        await waitFor(() => expect(approve).not.toBeDisabled());
        fireEvent.click(approve);
        fireEvent.click(approve);
        await waitFor(() => expect(mintToken).toHaveBeenCalledTimes(1));
        finish({ txid: 'cd'.repeat(32) });
        expect(await screen.findByText('Minted')).toBeInTheDocument();
        expect(mintToken).toHaveBeenCalledTimes(1);
        expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1);
    });

    it('shows a notice after one signer call when the host drops it', async () => {
        const mintToken = vi.fn(async () => { throw new Error('Could not establish connection. Receiving end does not exist.'); });
        // The form logs the failed confirm; the assertion is on what the user sees.
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { messaging } = mountMint(shell, { mintToken });
        const approve = await reachConfirm();
        await waitFor(() => expect(approve).not.toBeDisabled());
        fireEvent.click(approve);
        await waitFor(() => expect(mintToken).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(screen.queryByText('Minted')).not.toBeInTheDocument());
        expect(mintToken).toHaveBeenCalledTimes(1);
        expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1);
        logged.mockRestore();
    });
});

// The same record moves while the form is open (caught at Review) or while the
// confirm page is open (caught at Approve). The reviewed amount is 1,000 of a
// 5,000 cap with 1,000 in existence.
describe.each(['form', 'confirm page'])('a token that moves while the %s is open', (place) => {
    const CHANGED = /CAPTEST changed since this form opened/;

    async function mintAcross(change, options) {
        const mounted = mountMint('web', options);
        await screen.findByText(/available to mint/);
        if (options?.overrides?.mintAddressMax) await screen.findByText(/left for this address/);
        fireEvent.change(await screen.findByLabelText(/^Amount\b/), { target: { value: '1000' } });
        if (place === 'form') change(mounted);
        fireEvent.click(screen.getByRole('button', { name: /^Mint$/ }));
        if (place === 'confirm page') {
            const approve = await screen.findByRole('button', { name: /^Approve$/ });
            change(mounted);
            await waitFor(() => expect(approve).not.toBeDisabled());
            fireEvent.click(approve);
        }
        return mounted;
    }

    async function expectMinted({ messaging }) {
        if (place === 'form') {
            const approve = await screen.findByRole('button', { name: /^Approve$/ });
            await waitFor(() => expect(approve).not.toBeDisabled());
            fireEvent.click(approve);
        }
        expect(await screen.findByText('Minted')).toBeInTheDocument();
        expect(messaging.mintToken).toHaveBeenCalledTimes(1);
        expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1);
    }

    async function expectRefused({ messaging }, text) {
        expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
        expect(messaging.mintToken).not.toHaveBeenCalled();
        expect(messaging.composeForConfirm).toHaveBeenCalledTimes(place === 'form' ? 0 : 1);
    }

    it.each([
        ['leaves plenty', '1200'],
        ['leaves exactly the amount', '4000'],
        ['was destroyed in part', '400'],
    ])('mints when the supply %s', async (_name, totalSupply) => {
        await expectMinted(await mintAcross(({ move }) => move({}, { totalSupply })));
    });

    it('mints when an uncapped token grows', async () => {
        const overrides = { maxSupply: null, mintMax: '2000' };
        await expectMinted(await mintAcross(({ move }) => move({}, { totalSupply: '900000' }), { overrides }));
    });

    it('names what is left when the amount is one unit too much', async () => {
        await expectRefused(
            await mintAcross(({ move }) => move({}, { totalSupply: '4001' })),
            'Only 999 can still be minted.',
        );
    });

    it('says the cap is reached when nothing is left', async () => {
        await expectRefused(
            await mintAcross(({ move }) => move({}, { totalSupply: '5000' })),
            'CAPTEST is at its supply cap - no more can be minted.',
        );
    });

    it.each([
        ['minting locks', { mint: true }, {}],
        ['the window closes earlier', {}, { mintStopBlock: '900' }],
        ['the per-mint limit drops', {}, { mintMax: '5' }],
        ['a list is bound', {}, { allowList: '77' }],
    ])('refuses as changed when %s beside a harmless mint', async (_name, locks, next) => {
        await expectRefused(
            await mintAcross(({ move }) => move(locks, { ...next, totalSupply: '1200' })),
            CHANGED,
        );
    });

    it.each([[null], ['not a number']])('refuses as changed when the fresh supply reads %s', async (totalSupply) => {
        await expectRefused(await mintAcross(({ move }) => move({}, { totalSupply })), CHANGED);
    });

    it.each(['throw', 'loadError'])('mints when the record cannot be read (%s)', async (mode) => {
        await expectMinted(await mintAcross(({ failReads }) => failReads(mode)));
    });

    it('counts what this address minted meanwhile against its own limit', async () => {
        const mounted = await mintAcross(({ move, setMinted }) => {
            move({}, { totalSupply: '1100' });
            setMinted('600');
        }, { overrides: { mintAddressMax: '1500' }, minted: '500' });
        await expectRefused(mounted, 'Only 900 can still be minted.');
        expect(mounted.messaging.getMintedAmountForAddress).toHaveBeenLastCalledWith({
            chainId: CHAIN_ID, address: ADDRESS, tick: 'CAPTEST', fresh: true,
        });
    });

    it('says so when this address reached its own limit meanwhile', async () => {
        await expectRefused(await mintAcross(({ move, setMinted }) => {
            move({}, { totalSupply: '2000' });
            setMinted('1500');
        }, { overrides: { mintAddressMax: '1500' }, minted: '500' }), 'This address has reached its per-address cap.');
    });

    it('keeps the last known address total when its re-read fails', async () => {
        await expectMinted(await mintAcross(({ move, setMinted }) => {
            move({}, { totalSupply: '1200' });
            setMinted(null);
        }, { overrides: { mintAddressMax: '1500' }, minted: '500' }));
    });
});

// The other mint lands between Review and Approve, whatever fee is chosen.
describe('a mint at a chosen network fee while someone else mints', () => {
    async function mintBesideAnother({ fees, choose } = {}) {
        const { messaging, move } = mountMint('web', { fees });
        await screen.findByText(/available to mint/);
        fireEvent.change(await screen.findByLabelText(/^Amount\b/), { target: { value: '1000' } });
        if (choose) await choose();
        fireEvent.click(screen.getByRole('button', { name: /^Mint$/ }));
        const approve = await screen.findByRole('button', { name: /^Approve$/ });
        move({}, { totalSupply: '1200' });
        await waitFor(() => expect(approve).not.toBeDisabled());
        fireEvent.click(approve);
        expect(await screen.findByText('Minted')).toBeInTheDocument();
        expect(messaging.mintToken).toHaveBeenCalledTimes(1);
        expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1);
        return messaging.composeForConfirm.mock.calls[0][0].encoderOpts.feePerKb;
    }

    it('goes through at a rate typed under Custom', async () => {
        expect(await mintBesideAnother({ choose: () => typeCustomRate('7.5') })).toBe(7_500);
    });

    it('goes through at the custom rate saved in Settings', async () => {
        expect(await mintBesideAnother({ fees: { [CHAIN_ID]: { strategy: 'custom', customSatsPerKb: 2_500 } } })).toBe(2_500);
    });
});

// Other mints move the supply while the page is open, so a supply shown there
// would go out of date.
it('the confirm page states no total supply', async () => {
    mountMint('web');
    await reachConfirm();
    expect(screen.getByTestId('confirm-modal').textContent).not.toMatch(/total supply/i);
});
