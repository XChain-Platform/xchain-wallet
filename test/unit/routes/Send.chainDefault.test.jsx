// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Send opened on `Object.keys(byChain)[0]`, the chain of the wallet's
// oldest address, unless a token context supplied `prefill.chainId`. From
// the nav or the command palette there is no context, so a Bitcoin-first
// wallet opened Send on Bitcoin after a whole session on Dogecoin.
//
// Send now opens on the wallet's last-used chain (behind an explicit
// prefill, ahead of the first-key fallback) and records the chain a send
// succeeded on. The From field is the observable: Send resolves it per
// chain, so the address it shows names the chain the form opened on.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { Send } from '../../../packages/core/src/shared/routes/Send.jsx';
import { networkFeeEditor } from '../../helpers/customNetworkFee.js';

// The Asset field opens the token picker page; a stub with one button for the
// token under test keeps these cases about the opening chain.
vi.mock('../../../packages/core/src/shared/routes/TokenPicker.jsx', () => ({
    TokenPicker: ({ title, chainIdFilter, onSelect, onBack }) => (
        <section aria-label={title}>
            <h2>{title}</h2>
            <button type="button" onClick={() => onSelect({ chainId: chainIdFilter, tick: 'BTC' })}>Pick BTC</button>
            <button type="button" onClick={onBack}>Back</button>
        </section>
    ),
}));

const BTC = 'bitcoin-mainnet';
const DOGE = 'dogecoin-mainnet';
const LTC = 'litecoin-mainnet';
const TESTNET = 'bitcoin-testnet';

const BTC_FROM = 'bc1qsendersendersendersendersendersendersa';
const DOGE_FROM = 'DHy1Qk7Zx8dCn4eW1sT9pVb2xKq3rLm5Ns';
const LTC_FROM = 'ltc1qyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zuxktx9';
const LTC_TO = 'ltc1qxvenxvenxvenxvenxvenxvenxvenxvenwcpknh';

const addr = (id, address, path) => ({ id, address, publicKey: '02ab', derivationPath: path, source: 'hd' });
// Creation order is the map's key order: Bitcoin first. The old default
// read exactly this order.
const ADDRESSES = {
    [BTC]: [addr('addr-btc', BTC_FROM, "m/84'/0'/0'/0/0")],
    [DOGE]: [addr('addr-doge', DOGE_FROM, "m/44'/3'/0'/0/0")],
    [LTC]: [addr('addr-ltc', LTC_FROM, "m/84'/2'/0'/0/0")],
};
const ACTIVE = {
    [BTC]: { id: 'addr-btc', address: BTC_FROM },
    [DOGE]: { id: 'addr-doge', address: DOGE_FROM },
    [LTC]: { id: 'addr-ltc', address: LTC_FROM },
};
const NO_SAVED_FEE = Object.freeze({ strategy: null, customSatsPerKb: null, rbfByDefault: null });
const NATIVE_TICK = { [BTC]: 'BTC', [DOGE]: 'DOGE', [LTC]: 'LTC' };

function mount({ settings, prefill, addresses = ADDRESSES, overrides = {}, onChangeAsset } = {}) {
    const base = {
        getAddressesByChain: vi.fn().mockResolvedValue(addresses),
        getActiveAddresses: vi.fn().mockResolvedValue(ACTIVE),
        getAddressBalances: vi.fn(async (chainId) => ({
            native: { tick: NATIVE_TICK[chainId] || 'BTC', quantity: '100000000', divisibility: 8 },
            tokens: [],
        })),
        getSettings: vi.fn().mockResolvedValue({
            grace: { testSendThresholdSats: 0 },
            activeNetwork: 'mainnet',
            ...settings,
        }),
        updateSettings: vi.fn().mockResolvedValue({}),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ unlocked: true }),
        listContacts: vi.fn().mockResolvedValue([]),
        getRecentDestinations: vi.fn().mockResolvedValue([]),
        gatedSendReadiness: vi.fn().mockResolvedValue({ state: 'ungated' }),
        composeForConfirm: vi.fn().mockResolvedValue({
            psbt: '70736274ff', encoding: 'P2SH', actionString: 'SEND|1|…', version: 1,
        }),
        sendToken: vi.fn().mockResolvedValue({ txid: 'deadbeef' }),
        getAddressHistory: vi.fn().mockResolvedValue([]),
        ...overrides,
    };
    const messaging = new Proxy(base, {
        get(target, prop) {
            if (prop in target) return target[prop];
            if (typeof prop !== 'string') return undefined;
            const stub = vi.fn().mockResolvedValue(null);
            target[prop] = stub;
            return stub;
        },
    });
    render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(Send, {
                walletId: 'w', onBack() {}, prefill: prefill || null, onChangeAsset,
            }),
        ),
    );
    return messaging;
}

const fromField = () => screen.getByLabelText('From address');

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

describe('Send opens on the last-used chain', () => {
    it('opens on Dogecoin when Bitcoin was created first and Dogecoin was used last', async () => {
        mount({ settings: { lastUsedChain: { mainnet: DOGE } } });
        await waitFor(() => expect(fromField().value).toBe(DOGE_FROM));
    });

    it('a token selected on another chain switches Send from the last-used chain', async () => {
        mount({
            settings: { lastUsedChain: { mainnet: DOGE } },
            prefill: { chainId: LTC, tick: 'LTCASSET' },
        });
        await waitFor(() => expect(fromField().value).toBe(LTC_FROM));
        expect(screen.getByRole('button', { name: 'Asset: LTCASSET on Litecoin' })).toBeTruthy();
        // And stays: the load must not re-point a prefilled form.
        await new Promise((r) => { setTimeout(r, 50); });
        expect(fromField().value).toBe(LTC_FROM);
    });

    it('falls back to the first chain when the last-used chain has no addresses any more', async () => {
        const { [LTC]: _gone, ...withoutLtc } = ADDRESSES;
        mount({ settings: { lastUsedChain: { mainnet: LTC } }, addresses: withoutLtc });
        await waitFor(() => expect(fromField().value).toBe(BTC_FROM));
    });

    it('a testnet slot never picks the chain on a mainnet wallet', async () => {
        mount({ settings: { lastUsedChain: { testnet: 'dogecoin-testnet' } } });
        await waitFor(() => expect(fromField().value).toBe(BTC_FROM));
    });

    it('shows a testnet asset only as its icon', async () => {
        const testnetAddress = addr('addr-testnet', 'tb1qsendersendersendersendersendersenders', "m/84'/1'/0'/0/0");
        mount({
            settings: { activeNetwork: 'testnet' },
            prefill: { chainId: TESTNET, tick: 'TBTC' },
            addresses: { [TESTNET]: [testnetAddress] },
            overrides: {
                getActiveAddresses: vi.fn().mockResolvedValue({ [TESTNET]: testnetAddress }),
            },
            onChangeAsset: vi.fn(),
        });

        await waitFor(() => expect(fromField().value).toBe(testnetAddress.address));
        expect(screen.getByRole('button', { name: 'Asset: TBTC on Bitcoin' })).toBeTruthy();
        // The ticker shows once, inside the Asset field, with no testnet tag.
        const assetField = screen.getByRole('button', { name: 'Asset: TBTC on Bitcoin' });
        screen.getAllByText('TBTC').forEach((node) => expect(assetField).toContainElement(node));
        expect(document.body).not.toHaveTextContent(/regtest|testnet|Not mainnet/i);
    });

    it('still opens, on the first chain, when the settings read fails', async () => {
        mount({ overrides: { getSettings: vi.fn().mockRejectedValue(new Error('locked')) } });
        await waitFor(() => expect(fromField().value).toBe(BTC_FROM));
    });
});

describe('Send records the chain a send succeeded on', () => {
    it('a successful send on Litecoin writes Litecoin as the last-used mainnet chain', async () => {
        const messaging = mount({
            settings: { lastUsedChain: { mainnet: BTC } },
            prefill: { chainId: LTC },
        });
        await waitFor(() => expect(fromField().value).toBe(LTC_FROM));

        fireEvent.change(await screen.findByLabelText(/^To$/), { target: { value: LTC_TO } });
        fireEvent.change(await screen.findByLabelText(/^Amount \(/), { target: { value: '0.01' } });
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalled());
        const approve = await screen.findByTestId('confirm-approve');
        await waitFor(() => expect(approve).not.toBeDisabled());
        fireEvent.click(approve);
        await waitFor(() => expect(messaging.sendToken).toHaveBeenCalled());

        await waitFor(() => expect(messaging.updateSettings).toHaveBeenCalledWith({
            lastUsedChain: { mainnet: LTC },
        }));
    });

    it('a send that fails writes nothing', async () => {
        // Send logs the failure itself; keep the run's output clean.
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const messaging = mount({
            prefill: { chainId: LTC },
            overrides: { sendToken: vi.fn().mockRejectedValue(new Error('broadcast refused')) },
        });
        await waitFor(() => expect(fromField().value).toBe(LTC_FROM));

        fireEvent.change(await screen.findByLabelText(/^To$/), { target: { value: LTC_TO } });
        fireEvent.change(await screen.findByLabelText(/^Amount \(/), { target: { value: '0.01' } });
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalled());
        const approve = await screen.findByTestId('confirm-approve');
        await waitFor(() => expect(approve).not.toBeDisabled());
        fireEvent.click(approve);
        await waitFor(() => expect(messaging.sendToken).toHaveBeenCalled());

        await new Promise((r) => { setTimeout(r, 50); });
        expect(messaging.updateSettings).not.toHaveBeenCalled();
    });
});

describe('Send resets asset-specific draft fields', () => {
    it('clears an amount when a typed token changes precision', async () => {
        mount({ prefill: { chainId: BTC, tick: 'PEPE', amount: '1.123456789' } });

        const amount = await screen.findByLabelText('Amount (PEPE)');
        expect(amount).toHaveValue('1.123456789');
        fireEvent.click(screen.getByRole('button', { name: /^Asset: PEPE/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'Pick BTC' }));

        expect(await screen.findByLabelText('Amount (BTC)')).toHaveValue('');
        expect(screen.getByText('Token changed. The amount was cleared because the new token may use different decimal places.'))
            .toBeInTheDocument();
    });

    it('clears cross-chain fields and never restores an old custom fee', async () => {
        mount({
            prefill: { chainId: BTC, tick: 'BTC', address: BTC_FROM, amount: '0.25' },
            // Seeded fee records with no saved custom rate: an explicitly empty
            // record would mean no chain is configured at all.
            settings: { fees: { [BTC]: NO_SAVED_FEE, [DOGE]: NO_SAVED_FEE } },
        });
        await waitFor(() => expect(fromField().value).toBe(BTC_FROM));
        fireEvent.change(await screen.findByLabelText('Network fee'), { target: { value: '3' } });
        fireEvent.change(networkFeeEditor(), { target: { value: '77' } });
        expect(screen.getByLabelText('Network fee').getAttribute('aria-valuetext')).toContain('Custom: 77');

        const to = screen.getByLabelText(/^To$/);
        fireEvent.paste(to, {
            clipboardData: { getData: () => 'xchain://dogecoin-mainnet/DOGE' },
        });

        await waitFor(() => expect(fromField().value).toBe(DOGE_FROM));
        expect(screen.getByLabelText(/^To$/)).toHaveValue('');
        expect(screen.getByLabelText('Amount (DOGE)')).toHaveValue('');
        expect(screen.getByText('Network changed. The amount and network fee were reset because they may not be valid on the new network.'))
            .toBeInTheDocument();
        expect(screen.getByLabelText('Network fee').getAttribute('aria-valuetext')).toMatch(/^Normal:/);

        fireEvent.paste(screen.getByLabelText(/^To$/), {
            clipboardData: { getData: () => 'xchain://bitcoin-mainnet/BTC' },
        });
        await waitFor(() => expect(fromField().value).toBe(BTC_FROM));
        expect(screen.getByLabelText('Network fee').getAttribute('aria-valuetext')).toMatch(/^Normal:/);
        expect(screen.queryByDisplayValue('77')).not.toBeInTheDocument();
    });
});

describe('Send starts at the network fee saved in Settings', () => {
    const savedFees = {
        activeNetwork: 'mainnet',
        grace: { testSendThresholdSats: 0 },
        fees: {
            [BTC]: { strategy: 'custom', customSatsPerKb: 2500, rbfByDefault: null },
            [LTC]: { strategy: 'fast', customSatsPerKb: null, rbfByDefault: null },
        },
    };
    const feeText = () => screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }).getAttribute('aria-valuetext');

    // The saved fees come in with a later read, as after an unlock.
    const lateSettings = () => vi.fn().mockResolvedValue({ activeNetwork: 'mainnet' });
    async function settingsArrive(getSettings) {
        const before = getSettings.mock.calls.length;
        getSettings.mockResolvedValue(savedFees);
        await act(async () => { window.dispatchEvent(new Event('xc:session-changed')); });
        await waitFor(() => expect(getSettings.mock.calls.length).toBeGreaterThan(before));
        await act(async () => {});
    }

    it('shows the saved rate, and the other chain its own saved speed', async () => {
        mount({ settings: savedFees, prefill: { chainId: BTC } });
        await waitFor(() => expect(feeText()).toMatch(/^Custom:/));
        fireEvent.paste(screen.getByLabelText(/^To$/), {
            clipboardData: { getData: () => 'xchain://litecoin-mainnet/LTC' },
        });
        await waitFor(() => expect(fromField().value).toBe(LTC_FROM));
        expect(feeText()).toMatch(/^Fast:/);
    });

    it('keeps the speed picked before the settings arrived', async () => {
        const getSettings = lateSettings();
        mount({ prefill: { chainId: BTC }, overrides: { getSettings } });
        const slider = await screen.findByLabelText('Network fee', { selector: 'input[type="range"]' });
        fireEvent.change(slider, { target: { value: '0' } });
        await settingsArrive(getSettings);
        expect(feeText()).toMatch(/^Slow:/);
    });

    it('keeps the fee a payment request asks for when the settings arrive', async () => {
        const getSettings = lateSettings();
        mount({ prefill: { chainId: BTC, feePriority: 'fast' }, overrides: { getSettings } });
        await waitFor(() => expect(feeText()).toMatch(/^Fast:/));
        await settingsArrive(getSettings);
        expect(feeText()).toMatch(/^Fast:/);
    });
});
