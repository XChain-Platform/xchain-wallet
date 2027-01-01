// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Regression suite: Add wallet activation.
//
//   [P0] 2026-10-13: Creating or importing from Add wallet must activate the
//        added wallet before Home renders, so later actions use its identity.

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../packages/core/src/shared/routes/Home.jsx';
import '../../packages/core/src/shared/routes/Settings.jsx';
import '../../packages/core/src/shared/routes/WalletPicker.jsx';
import '../../packages/core/src/shared/routes/Onboarding.jsx';
import '../../packages/core/src/shared/routes/CreateWallet.jsx';
import '../../packages/core/src/shared/routes/ImportWallet.jsx';

const PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const PASSWORD = 'correct horse battery staple';

const host = vi.hoisted(() => {
    const first = { id: 'wallet-1', name: 'First Wallet', format: 'bip39' };
    const second = { id: 'wallet-2', name: 'Second Wallet', format: 'bip39' };
    let wallets = [first];

    return {
        first,
        second,
        reset() { wallets = [first]; },
        getSessionStatus: vi.fn(async () => ({ state: 'unlocked' })),
        listWallets: vi.fn(async () => wallets),
        listAccounts: vi.fn(async (walletId) => [{
            id: `account-${walletId}`,
            walletId,
            index: 0,
            name: 'Main Account',
        }]),
        addImportedWallet: vi.fn(async ({ name }) => {
            wallets = [...wallets, { ...second, name }];
            return { walletId: second.id, walletName: name };
        }),
        setActiveWallet: vi.fn(async () => {}),
        // The example phrase's first SegWit address, so the import knows a standard wallet used it.
        addressUsage: vi.fn(async ({ items }) => items.map((item) => ({
            ...item, used: item.address === 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
        }))),
    };
});

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        crypto: { ...actual.crypto, generateBip39Mnemonic: () => PHRASE },
    };
});

vi.mock('../../packages/web/src/messaging.js', async (importOriginal) => ({
    ...await importOriginal(),
    getSessionStatus: host.getSessionStatus,
    listWallets: host.listWallets,
    listAccounts: host.listAccounts,
    addImportedWallet: host.addImportedWallet,
    setActiveWallet: host.setActiveWallet,
    addressUsage: host.addressUsage,
    getSettings: vi.fn(async () => ({})),
    updateSettings: vi.fn(async () => ({})),
    getWalletBalances: vi.fn(async () => ({})),
    getAddressesByChain: vi.fn(async () => ({})),
    getActiveAddresses: vi.fn(async () => ({})),
    listQueuedBroadcasts: vi.fn(async () => []),
    listContacts: vi.fn(async () => []),
    listConnectedSites: vi.fn(async () => []),
    listPendingAirdropsForWallet: vi.fn(async () => []),
    getCoinpayObligationsForAddress: vi.fn(async () => []),
    checkReachabilityRequest: vi.fn(async () => ({ reachable: true })),
    getNativePricesRequest: vi.fn(async () => ({})),
    reportAutoLock: undefined,
}));

// App reads the session and wallet list through the startup client before the
// complete client loads, so those eager reads need the same host answers.
vi.mock('../../packages/web/src/startupMessaging.js', async (importOriginal) => ({
    ...await importOriginal(),
    getSessionStatus: host.getSessionStatus,
    listWallets: host.listWallets,
    listAccounts: host.listAccounts,
}));

import { App } from '../../packages/web/src/App.jsx';
import { readActiveWallet } from '../../packages/core/src/shared/utils/activeWalletMemory.js';

function answerRecoveryQuiz() {
    const words = PHRASE.split(' ');
    for (const input of screen.getAllByLabelText(/^Word \d+$/)) {
        const position = Number(input.labels[0].textContent.match(/\d+/)[0]);
        fireEvent.change(input, { target: { value: words[position - 1] } });
    }
}

async function openAddWallet() {
    // Wallet switching lives under Settings > Wallets > My Wallets. Each row's
    // name also carries its changing summary, so rows match on the title.
    fireEvent.click((await screen.findAllByRole('button', { name: 'Settings' }))[0]);
    // Settings is a lazy route, so its first import in jsdom can outlast the default wait.
    fireEvent.click(await screen.findByRole('button', { name: /^Wallets\b/ }, { timeout: 20_000 }));
    fireEvent.click(await screen.findByRole('button', { name: /^My Wallets\b/ }));
    await screen.findByRole('heading', { name: 'My Wallets' });
    fireEvent.click(screen.getByRole('button', { name: 'Add Wallet' }));
}

async function createWallet() {
    fireEvent.click(await screen.findByRole('button', { name: 'Create New Wallet' }));
    // Create wallet is a lazy route, and Onboarding no longer warms the core
    // barrel at startup, so its first import in jsdom can outlast the default wait.
    fireEvent.change(await screen.findByLabelText('Wallet name', {}, { timeout: 20_000 }), { target: { value: 'Second Wallet' } });
    fireEvent.change(screen.getByLabelText('Vault password'), { target: { value: PASSWORD } });
    expect(screen.queryByLabelText('Confirm password')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reveal Recovery Phrase' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /saved my recovery phrase/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Verify Recovery Phrase' }));
    answerRecoveryQuiz();
    fireEvent.click(screen.getByRole('button', { name: 'Create Wallet' }));
}

async function importWallet() {
    fireEvent.click(await screen.findByRole('button', { name: 'Import Wallet' }));
    fireEvent.change(await screen.findByLabelText('Recovery phrase'), { target: { value: PHRASE } });
    fireEvent.change(screen.getByLabelText('Wallet name'), { target: { value: 'Second Wallet' } });
    fireEvent.change(screen.getByLabelText('Vault password'), { target: { value: PASSWORD } });
    expect(screen.queryByLabelText('Confirm password')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
}

beforeEach(() => {
    host.reset();
    vi.clearAllMocks();
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        callback(0);
        return 1;
    });
    localStorage.clear();
    localStorage.setItem('xc:licenseAcceptedAt', '2026-01-01T00:00:00.000Z');
    localStorage.setItem('xc:licenseAcceptedVersion', '2');
    localStorage.setItem('xc:onboardingExplainerSeenAt', '2026-01-01T00:00:00.000Z');
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('regression/add-wallet-becomes-active', () => {
    it.each([
        ['creating', createWallet],
        ['importing', importWallet],
    ])('[REGRESSION P0] makes the added wallet active after %s it', async (_action, addWallet) => {
        render(<App />);
        await screen.findAllByRole('button', { name: 'Settings' });

        await openAddWallet();
        await addWallet();
        fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));

        expect(await screen.findByRole('button', { name: 'Home', current: 'page' }))
            .toBeInTheDocument();
        await waitFor(() => expect(readActiveWallet()).toBe(host.second.id));
        // The app bar no longer names the wallet; Home's balance card is
        // captioned with the active wallet's name.
        expect(await screen.findByRole('region', { name: 'Second Wallet' })).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'First Wallet' })).toBeNull();
    });
});
