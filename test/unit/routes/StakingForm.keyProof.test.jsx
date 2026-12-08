// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The staking form's key-ownership step: a new signing key is staked only with
// a KEY_PROOF signed on this device, the secret never leaves the form, and a
// top-up of a key this address already owns asks for nothing.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

vi.mock('../../../packages/core/src/shared/hooks/useConfirmAction.js', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        useConfirmAction: () => ({
            async confirm(args) {
                await args.compose();
                return { txid: 'stake-txid' };
            },
            approve() {},
            reject() {},
            acknowledge() {},
            phase: 'idle',
            composing: false,
            composed: null,
            report: null,
            error: null,
            acknowledged: new Set(),
            source: null,
            canApprove: false,
        }),
    };
});

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { NetworkStakeRoute as StakeForm } from '../../helpers/stakingFormRoutes.jsx';

const CHAIN = 'bitcoin-mainnet';
const SEED_HEX = '01'.repeat(32);
const PUBKEY = bytesToHex(ed25519.getPublicKey(new Uint8Array(32).fill(1)));
const OTHER_SEED_HEX = '02'.repeat(32);
const SOURCE = Object.freeze({
    id: 'addr-1',
    address: 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3',
    publicKey: '02aa',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});

function mountStake({ stakes = [] } = {}) {
    publishWalletModes({ wallets: [{ id: 'w', walletMode: 'full' }], activeWalletId: 'w' });
    const calls = [];
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [SOURCE] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: { id: SOURCE.id } }),
        signerReady: () => Promise.resolve({ ready: true }),
        getSettings: () => Promise.resolve({}),
        listWallets: () => Promise.resolve([{ id: 'w', name: 'W', walletMode: 'full' }]),
        getSignerStatus: () => Promise.resolve({ status: 'unlocked' }),
        getWalletBalances: () => Promise.resolve({ [CHAIN]: [] }),
        getStakesForAddress: () => Promise.resolve(stakes),
    };
    const messaging = new Proxy(target, {
        get(t, prop) {
            if (typeof prop !== 'string') return t[prop];
            const fn = prop in t ? t[prop] : () => Promise.resolve({ rows: [] });
            if (typeof fn !== 'function') return fn;
            return (...args) => { calls.push({ method: prop, args }); return fn(...args); };
        },
        has: (t, prop) => prop in t,
    });
    const { container } = render(
        <MessagingProvider shell="web" messaging={messaging}>
            <StakeForm walletId="w" chainId={CHAIN} onBack={() => {}} />
        </MessagingProvider>,
    );
    return { container, calls };
}

function fieldFor(container, text) {
    const label = Array.from(container.querySelectorAll('label')).find((node) => node.textContent.includes(text));
    return label ? container.querySelector(`#${CSS.escape(label.getAttribute('for'))}`) : null;
}

async function fillStake(container, { secret }) {
    await waitFor(() => expect(container.querySelector('button[type="submit"]')?.disabled).toBe(false));
    fireEvent.change(fieldFor(container, 'Amount'), { target: { value: '25' } });
    fireEvent.change(fieldFor(container, 'Signing public key'), { target: { value: PUBKEY } });
    await waitFor(() => expect(container.textContent).toMatch(/No existing stake|Existing stake found/));
    if (secret !== undefined) fireEvent.change(fieldFor(container, 'Signing key secret'), { target: { value: secret } });
}

const composeCalls = (calls) => calls.filter((c) => c.method === 'composeForConfirm');

afterEach(() => {
    cleanup();
    resetWalletModes();
    localStorage.clear();
});

describe('StakingForm signing key proof', () => {
    it('blocks Review without the signing key secret and composes nothing', async () => {
        const { container, calls } = mountStake();
        await fillStake(container, {});
        fireEvent.click(container.querySelector('button[type="submit"]'));
        await waitFor(() => expect(container.textContent).toContain('Enter the signing key secret.'));
        expect(composeCalls(calls)).toEqual([]);
    });

    it('refuses a secret that belongs to another key before signing, and clears it', async () => {
        const { container, calls } = mountStake();
        await fillStake(container, { secret: OTHER_SEED_HEX });
        fireEvent.click(container.querySelector('button[type="submit"]'));
        await waitFor(() => expect(container.textContent).toContain("This secret doesn't belong to the signing public key above."));
        expect(composeCalls(calls)).toEqual([]);
        expect(fieldFor(container, 'Signing key secret').value).toBe('');
    });

    it('signs KEY_PROOF on the device and sends only the signature', async () => {
        const { container, calls } = mountStake();
        await fillStake(container, { secret: `SIGNING_PRIVKEY_SECRET=${SEED_HEX}` });
        fireEvent.click(container.querySelector('button[type="submit"]'));
        await waitFor(() => expect(composeCalls(calls)).toHaveLength(1));
        const { params } = composeCalls(calls)[0].args[0].actionData;
        expect(params).toMatchObject({ VERSION: '1', AMOUNT: '25', SIGNING_PUBKEY: PUBKEY });
        const message = `XCHAIN-KEY-PROOF|1|mainnet|BTC|${SOURCE.address}|STAKE|1`;
        expect(ed25519.verify(params.KEY_PROOF, utf8ToBytes(message), PUBKEY)).toBe(true);
        expect(JSON.stringify(calls)).not.toContain(SEED_HEX);
        await waitFor(() => expect(container.textContent).toContain('Stake broadcast'));
    });

    it('drops a typed secret when the action stops needing a proof', async () => {
        const { container } = mountStake();
        await fillStake(container, { secret: SEED_HEX });
        fireEvent.click(container.querySelector('button[aria-label="Mode: New stake"]')
            || Array.from(container.querySelectorAll('button')).find((b) => /^Mode: New stake/.test(b.getAttribute('aria-label') || b.textContent)));
        fireEvent.click(await waitFor(() => {
            const option = Array.from(document.querySelectorAll('[role="option"]')).find((o) => o.textContent === 'Top up an existing stake');
            expect(option).toBeTruthy();
            return option;
        }));
        await waitFor(() => expect(fieldFor(container, 'Signing key secret')).toBeNull());
        fireEvent.click(Array.from(container.querySelectorAll('button')).find((b) => /^Mode: Top up/.test(b.getAttribute('aria-label') || '')));
        fireEvent.click(await waitFor(() => {
            const option = Array.from(document.querySelectorAll('[role="option"]')).find((o) => o.textContent === 'New stake');
            expect(option).toBeTruthy();
            return option;
        }));
        await waitFor(() => expect(fieldFor(container, 'Signing key secret')?.value).toBe(''));
    });

    it('asks for no secret when the key is a top-up of this address', async () => {
        const { container, calls } = mountStake({ stakes: [{ signing_pubkey: PUBKEY, amount: '10', status: 'valid' }] });
        await fillStake(container, {});
        await waitFor(() => expect(container.textContent).toContain('Existing stake found'));
        expect(fieldFor(container, 'Signing key secret')).toBeNull();
        fireEvent.click(container.querySelector('button[type="submit"]'));
        await waitFor(() => expect(composeCalls(calls)).toHaveLength(1));
        const { params } = composeCalls(calls)[0].args[0].actionData;
        expect(params).toEqual({ VERSION: '2', AMOUNT: '25', SIGNING_PUBKEY: PUBKEY });
    });
});
