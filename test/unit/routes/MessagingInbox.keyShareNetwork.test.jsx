// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// The Share my key result names the network that carried the share, so a
// user can tell which chain the key went out on; a failed share claims nothing.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act as domAct, cleanup, fireEvent, render } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { MessagingInbox } from '../../../packages/core/src/shared/routes/MessagingInbox.jsx';

const COUNTERPARTY = 'bc1qdevmock02ddeeff';
const BTC_TESTNET_COUNTERPARTY = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx';
const COMPOSED = Object.freeze({ psbt: 'aa00', encoding: 'psbt', version: 1 });

// Expected names are written out, not derived, so a wrong helper cannot agree with itself.
// Product screens name the coin only; a network kind label is banned outside settings.
const NETWORKS = [
    ['bitcoin-mainnet', 'Bitcoin'],
    ['bitcoin-testnet', 'Bitcoin'],
    ['bitcoin-regtest', 'Bitcoin'],
    ['dogecoin-mainnet', 'Dogecoin'],
    ['dogecoin-testnet', 'Dogecoin'],
    ['dogecoin-regtest', 'Dogecoin'],
    ['litecoin-mainnet', 'Litecoin'],
    ['litecoin-testnet', 'Litecoin'],
    ['litecoin-regtest', 'Litecoin'],
];
const NETWORK_LABEL_RE = /\b(?:regtest|testnet)\b|Not mainnet/i;

beforeEach(() => {
    resetWalletModes();
    vi.useFakeTimers({
        toFake: [
            'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
            'setImmediate', 'clearImmediate', 'requestAnimationFrame',
            'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
        ],
    });
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

async function drainMicrotasks(rounds = 16) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

function ownerOn(chainId) {
    return Object.freeze({
        id: `owner-${chainId}`,
        chainId,
        address: `owner-address-${chainId}`,
        publicKey: '02aabbcc',
        derivationPath: "m/84'/0'/0'/0/0",
        source: 'hd',
        signerId: null,
        role: 'receive',
    });
}

// Serve one inbound key request to an owner on `chainId`; `sendHandshake` is the broadcast.
function messagingFor(chainId, { from = COUNTERPARTY, sendHandshake } = {}) {
    const owner = ownerOn(chainId);
    const calls = [];
    publishWalletModes({ wallets: [{ id: 'wallet-1', walletMode: 'full' }], activeWalletId: 'wallet-1' });
    const target = {
        getAddressesByChain: () => Promise.resolve({ [chainId]: [owner] }),
        getActiveAddresses: () => Promise.resolve({ [chainId]: owner }),
        signerReady: () => Promise.resolve({ ready: true }),
        getSettings: () => Promise.resolve({}),
        listWallets: () => Promise.resolve([{ id: 'wallet-1', name: 'W', walletMode: 'full' }]),
        getSignerStatus: () => Promise.resolve({ status: 'unlocked' }),
        listContacts: () => Promise.resolve([]),
        getRecipientPubkey: () => Promise.resolve(null),
        getMessagingInboxSweep: () => Promise.resolve({
            messages: [{
                format: 0,
                chainId,
                from,
                to: owner.address,
                txid: `request-${chainId}`,
                timestamp: 1,
            }],
            addresses: [],
            errors: [],
        }),
        composeForConfirm: (args) => Promise.resolve({ ...COMPOSED, chainId: args?.chainId || chainId }),
        preflight: () => Promise.resolve({ verdict: 'pass', findings: [], unverified: [] }),
        sendHandshake: (args) => {
            calls.push(args);
            return sendHandshake ? sendHandshake(args) : Promise.resolve({ txid: 'handshake-tx' });
        },
    };
    const messaging = new Proxy(target, {
        get(object, prop) {
            if (prop in object) return object[prop];
            return () => Promise.resolve({ ok: true });
        },
    });
    return { messaging, calls };
}

// Open the inbox, press Share my key, approve the review, and return the screen.
async function shareKey(messaging) {
    let utils;
    await domAct(async () => {
        utils = render(React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(MessagingInbox, { walletId: 'wallet-1', onBack() {} }),
        ));
        await drainMicrotasks(24);
    });
    await domAct(async () => {
        fireEvent.click(utils.getByRole('button', { name: 'Share My Key' }));
        await drainMicrotasks();
    });
    await domAct(async () => {
        const approve = utils.getByTestId('confirm-approve');
        expect(approve.disabled).toBe(false);
        fireEvent.click(approve);
        await drainMicrotasks(24);
    });
    return utils;
}

describe('Share my key result names its network', () => {
    it.each(NETWORKS)('names %s as "%s" once the share is broadcast', async (chainId, name) => {
        const { messaging, calls } = messagingFor(chainId);
        const utils = await shareKey(messaging);

        expect(calls).toHaveLength(1);
        expect(calls[0].broadcastChainId).toBe(chainId);
        const notice = utils.getByText(
            `Key shared on ${name}. They can now send you encrypted messages.`,
        );
        expect(notice.textContent).not.toMatch(NETWORK_LABEL_RE);
    });

    it('names the network that carried the share, not the requester network', async () => {
        const { messaging, calls } = messagingFor('dogecoin-testnet', { from: BTC_TESTNET_COUNTERPARTY });
        const utils = await shareKey(messaging);

        expect(calls[0]).toMatchObject({ chainId: 'bitcoin-testnet', broadcastChainId: 'dogecoin-testnet' });
        expect(utils.getByText(
            'Key shared on Dogecoin. They can now send you encrypted messages.',
        )).toBeTruthy();
        expect(utils.container.textContent).not.toMatch(/Key shared on Bitcoin/);
    });

    it.each(NETWORKS)('shows no success notice when the %s broadcast fails', async (chainId) => {
        const { messaging, calls } = messagingFor(chainId, {
            sendHandshake: () => Promise.reject(new Error('broadcast refused')),
        });
        const utils = await shareKey(messaging);

        expect(calls).toHaveLength(1);
        expect(utils.container.textContent).not.toMatch(/Key shared/i);
        expect(utils.getByRole('button', { name: 'Share My Key' })).toBeTruthy();
    });
});
