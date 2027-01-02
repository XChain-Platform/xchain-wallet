// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Covers the notice about shared addresses on Receive.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';

vi.mock('../../../packages/core/src/shared/components/ToastHost.jsx', () => ({
    useToast: () => ({ showToast: () => {}, dismissToast: () => {}, clearToasts: () => {} }),
}));
vi.mock('../../../packages/core/src/shared/hooks/useFiatRate.js', async (importOriginal) => ({
    ...(await importOriginal()),
    useFiatRate: () => ({ rate: 50000, fiatCurrency: 'USD' }),
}));
vi.mock('qrcode', () => ({
    default: { toDataURL: vi.fn(async () => 'data:image/png;base64,iVBORw0KGgo=') },
}));

const { Receive } = await import('../../../packages/core/src/shared/routes/Receive.jsx');

const CHAIN = 'bitcoin-regtest';
const SHARED = 'bcrt1qsharedaddressfortesting000000000000000000000000000000000';
const OWN = {
    id: 'address-1', address: 'bcrt1qowncosigner', addressType: 'p2wpkh',
    derivationPath: "m/84'/0'/0'/0/0", source: 'hd', label: '', publicKey: '02AB',
};
const HOLDS = { native: { tick: 'BTC', quantity: '1500' }, tokens: [] };
const EMPTY = { native: { tick: 'BTC', quantity: '0' }, tokens: [{ tick: 'XCHAIN', quantity: '0' }] };
const NOTICE = "Sending from a shared address isn't available in this version yet. Please don't send coins to it for now. Everyone who shares it should keep their recovery phrase.";

function mount({ own = OWN, balances = HOLDS, localPublicKey = '02ab', shared = true } = {}) {
    const messaging = {
        getSettings: vi.fn().mockResolvedValue({ schemaVersion: 1, activeNetwork: 'regtest' }),
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [own] }),
        getNewestAddress: vi.fn().mockResolvedValue(own),
        getAddressBalances: vi.fn(async (_chain, address) => (address === SHARED ? balances : EMPTY)),
        listMultisigReceiveAddresses: vi.fn().mockResolvedValue(shared ? [{
            multisigConfigId: 'config-1', address: SHARED, scheme: 'p2wsh-multisig', threshold: 2,
            cosignerCount: 2, cosignerNames: ['Ann', 'Ben'], schemeLabel: '2-of-2', localPublicKey,
        }] : []),
    };
    const onShowPrivateKey = vi.fn();
    const tree = (fn) => (
        <MessagingProvider shell="web" messaging={messaging}>
            <Receive walletId="wallet-1" accountId="account-1" onShowPrivateKey={fn} />
        </MessagingProvider>
    );
    const { rerender } = render(tree(onShowPrivateKey));
    return { messaging, onShowPrivateKey, rerender: (fn) => rerender(tree(fn)) };
}

const sharedReads = (messaging) => messaging.getAddressBalances.mock.calls
    .filter(([, address]) => address === SHARED).length;
const keyRow = () => screen.queryByRole('button', { name: /Secret key/ });

afterEach(cleanup);

describe('the notice about shared addresses on Receive', () => {
    it('stands above the shared address', async () => {
        mount();
        const notice = await screen.findByText(NOTICE);
        const copy = screen.getByRole('button', { name: 'Copy Multisignature Receive Address' });
        expect(notice.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('is absent without a shared address', async () => {
        const { messaging } = mount({ shared: false });
        await waitFor(() => expect(messaging.listMultisigReceiveAddresses).toHaveBeenCalled());
        expect(screen.queryByText(NOTICE)).toBeNull();
    });

    it('opens the key of the own signer when the shared address holds coins', async () => {
        const { onShowPrivateKey } = mount();
        fireEvent.click(await screen.findByRole('button', { name: /Secret key.*bcrt1qowncosigner/ }));
        expect(onShowPrivateKey).toHaveBeenCalledExactlyOnceWith(OWN);
    });

    it('offers the key for a held token too', async () => {
        mount({ balances: { native: null, tokens: [{ tick: 'XCHAIN', quantity: '5' }] } });
        expect(await screen.findByRole('button', { name: /Secret key/ })).toBeInTheDocument();
    });

    it.each([
        ['it is empty', { balances: EMPTY }],
        ['its balance is not known', { balances: null }],
    ])('offers no key when %s', async (_label, options) => {
        const { messaging } = mount(options);
        await screen.findByText(NOTICE);
        await waitFor(() => expect(sharedReads(messaging)).toBe(1));
        expect(keyRow()).toBeNull();
    });

    it.each([
        ['a device keeps the key', { own: { ...OWN, source: 'ledger' } }],
        ['the key is not in this wallet', { localPublicKey: '03ff' }],
    ])('offers no key and reads no balance when %s', async (_label, options) => {
        const { messaging } = mount(options);
        await screen.findByText(NOTICE);
        await waitFor(() => expect(messaging.getAddressesByChain.mock.calls.length).toBeGreaterThan(1));
        expect(keyRow()).toBeNull();
        expect(sharedReads(messaging)).toBe(0);
    });

    it('reads the balance once however often the shell draws again', async () => {
        const { messaging, rerender } = mount();
        await screen.findByRole('button', { name: /Secret key/ });
        for (let i = 0; i < 3; i += 1) rerender(() => {});
        await screen.findByRole('button', { name: /Secret key/ });
        expect(sharedReads(messaging)).toBe(1);
    });
});
