// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { Send } from '../../../packages/core/src/shared/routes/Send.jsx';
import { MAX_MEMO_LENGTH } from '../../../packages/core/src/shared/utils/memoLimit.js';
import { resetAdvancedStore } from '../../../packages/core/src/shared/components/formStandard/advancedOptions.js';

// The Asset field opens the token picker page; a stub with one button for the
// token under test keeps these cases about the advanced choices.
vi.mock('../../../packages/core/src/shared/routes/TokenPicker.jsx', () => ({
    TokenPicker: ({ title, onSelect, onBack }) => (
        <section aria-label={title}>
            <h2>{title}</h2>
            <button type="button" onClick={() => onSelect({ chainId: 'bitcoin-mainnet', tick: 'PEPE' })}>Pick PEPE</button>
            <button type="button" onClick={onBack}>Back</button>
        </section>
    ),
}));

vi.mock('../../../packages/core/src/shared/hooks/useFeeFiat.js', () => ({
    useFeeFiat: () => ({
        formatFeeTotal: () => null,
        formatNativeFee: (amount) => `~$${amount}`,
        formatProtocolFee: () => null,
    }),
}));

const CHAIN = 'bitcoin-mainnet';
const FROM = 'bc1qsendersendersendersendersendersendersa';
const CHANGE = 'bc1qzyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3w7nf4f';
const TO = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const UTXOS = [
    { txid: '11'.repeat(32), vout: 0, value: 100000, scriptPubKey: '0014aa' },
    { txid: '22'.repeat(32), vout: 1, value: 200000, scriptPubKey: '0014bb' },
    { txid: '33'.repeat(32), vout: 2, value: 500, scriptPubKey: '0014cc' },
];

function mount() {
    const base = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            [CHAIN]: [
                { id: 'source', address: FROM, publicKey: '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798', derivationPath: "m/84'/0'/0'/0/0", source: 'hd' },
                { id: 'change', address: CHANGE, publicKey: '0379be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798', derivationPath: "m/84'/0'/0'/0/1", source: 'hd' },
            ],
        }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: { id: 'source', address: FROM } }),
        getAddressBalances: vi.fn().mockResolvedValue({
            native: { tick: 'BTC', quantity: '100000000', divisibility: 8 },
            tokens: [{ tick: 'PEPE', quantity: '1000', divisibility: 0 }],
        }),
        getAddressUtxos: vi.fn().mockResolvedValue({ utxos: UTXOS }),
        getSettings: vi.fn().mockResolvedValue({
            grace: { testSendThresholdSats: 0 },
            fees: { [CHAIN]: { strategy: null, customSatsPerKb: null, rbfByDefault: true } },
        }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ unlocked: true }),
        listContacts: vi.fn().mockResolvedValue([]),
        getAddressHistory: vi.fn().mockResolvedValue([]),
        gatedSendReadiness: vi.fn().mockResolvedValue({ state: 'ungated' }),
        composeForConfirm: vi.fn().mockResolvedValue({
            psbt: '70736274ff',
            encoding: 'OP_RETURN',
            actionString: 'SEND|0|PEPE|1|' + TO,
            version: 0,
            chainId: CHAIN,
            networkFeeSats: 1000,
            decoded: { summary: 'Send 1 PEPE', details: [], warnings: [] },
        }),
        preflight: vi.fn().mockResolvedValue({ verdict: 'pass', findings: [] }),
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
        <MessagingProvider shell="web" messaging={messaging}>
            <Send walletId="wallet-1" onBack={() => {}} />
        </MessagingProvider>,
    );
    return messaging;
}

async function fillSend() {
    fireEvent.change(await screen.findByLabelText(/^To$/), { target: { value: TO } });
    fireEvent.click(await screen.findByRole('button', { name: /^Asset/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick PEPE' }));
    fireEvent.change(await screen.findByLabelText(/^Amount \(/), { target: { value: '1' } });
    fireEvent.click(screen.getByText('Advanced', { selector: '[data-form-section-title]' }));
}

afterEach(() => {
    cleanup();
    resetAdvancedStore();
});

describe('Send advanced choices', () => {
    it('uses the one shared Advanced section, directly above Speed and Fees', async () => {
        mount();
        await screen.findByLabelText(/^To$/);
        const ids = [...document.querySelectorAll('[data-form-section]')].map((n) => n.getAttribute('data-form-section'));
        expect(ids.filter((id) => id === 'advanced')).toHaveLength(1);
        expect(ids.slice(-2)).toEqual(['advanced', 'fee']);
    });

    it('prices every usable encoding for the current SEND payload and fee rate', async () => {
        mount();
        await fillSend();
        fireEvent.click(screen.getByRole('button', { name: 'Encoding: Automatic' }));
        await waitFor(() => expect(screen.getAllByRole('option').every(
            (option) => option.getAttribute('aria-disabled') !== 'true',
        )).toBe(true));

        const costs = screen.getAllByRole('option').map(
            (option) => option.querySelector('[data-encoding-cost]'),
        );
        expect(costs).toHaveLength(6);
        for (const cost of costs) expect(cost).toHaveTextContent(/ BTC \(~\$[\d.]+\)$/);
    });

    it('summarizes bulk-selected inputs, marks dust, and clears the selection', async () => {
        mount();
        fireEvent.change(await screen.findByLabelText(/^To$/), { target: { value: TO } });
        fireEvent.change(screen.getByLabelText(/^Amount \(/), { target: { value: '0.001' } });
        fireEvent.click(screen.getByText('Advanced', { selector: '[data-form-section-title]' }));
        await waitFor(() => expect(screen.getByRole('switch', { name: 'Coin control enabled' })).not.toBeDisabled());
        fireEvent.click(screen.getByRole('switch', { name: 'Coin control enabled' }));

        expect(screen.getByText('Dust')).toHaveAttribute(
            'title',
            'Below the 546 sat dust threshold',
        );
        fireEvent.click(screen.getByRole('button', { name: 'Select All' }));
        expect(screen.getByText('0.003005 BTC')).toBeInTheDocument();
        expect(screen.getByText('0.00199 BTC')).toBeInTheDocument();
        expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(3);

        fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
        expect(within(screen.getByLabelText('Coin control summary')).getAllByText('0 BTC')).toHaveLength(2);
        expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(3);
    });

    it('does not calculate change from an input with an unknown value', async () => {
        const messaging = mount();
        messaging.getAddressUtxos.mockResolvedValueOnce({
            utxos: [{ txid: '44'.repeat(32), vout: 0, scriptPubKey: '0014dd' }],
        });
        fireEvent.change(await screen.findByLabelText(/^To$/), { target: { value: TO } });
        fireEvent.change(screen.getByLabelText(/^Amount \(/), { target: { value: '0.001' } });
        fireEvent.click(screen.getByText('Advanced', { selector: '[data-form-section-title]' }));
        const coinControl = screen.getByRole('switch', { name: 'Coin control enabled' });
        await waitFor(() => expect(coinControl).not.toBeDisabled());
        fireEvent.click(coinControl);
        fireEvent.click(screen.getByRole('checkbox'));

        expect(within(screen.getByLabelText('Coin control summary')).getByText('Value unknown'))
            .toBeInTheDocument();
        expect(screen.getByText('Calculated during review')).toBeInTheDocument();
        expect(screen.queryByText("Selected inputs don't cover this payment")).toBeNull();
    });

    it('counts memo UTF-16 units and refuses the network-invalid length before compose', async () => {
        const messaging = mount();
        await fillSend();
        const memo = screen.getByLabelText('Memo');
        fireEvent.change(memo, { target: { value: `${'😀'.repeat(125)}a` } });

        expect(screen.getByText(`${MAX_MEMO_LENGTH + 1} / ${MAX_MEMO_LENGTH}`, { exact: false }))
            .toBeInTheDocument();
        expect(screen.getByText(/network accepts at most 250/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
    });

    it('passes a valid accented and emoji memo to compose unchanged', async () => {
        const messaging = mount();
        await fillSend();
        const memo = 'café 📦';
        fireEvent.change(screen.getByLabelText('Memo'), { target: { value: memo } });

        expect(screen.getByText(`7 / ${MAX_MEMO_LENGTH}`, { exact: false }))
            .toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));

        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1));
        expect(messaging.composeForConfirm.mock.calls[0][0].memo).toBe(memo);
    });

    it.each([
        ['OP_RETURN', /^Data output/],
        ['P2SH', /^P2SH/],
        ['P2WSH', /^SegWit/],
        ['MULTISIGN', /^Multisig/],
        ['TAPROOT', /^Taproot/],
    ])('sends the explicit %s encoding to SEND compose', async (value, name) => {
        const messaging = mount();
        await fillSend();
        const encoding = screen.getByRole('button', { name: 'Encoding: Automatic' });
        fireEvent.click(encoding);
        const option = screen.getByRole('option', { name });
        await waitFor(() => expect(option).not.toHaveAttribute('aria-disabled'));
        fireEvent.click(option);
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));

        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1));
        expect(messaging.composeForConfirm.mock.calls[0][0]).toMatchObject({ encoding: value });
    });

    it('omits an explicit SEND encoding for Automatic', async () => {
        const automaticMessaging = mount();
        await fillSend();
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
        await waitFor(() => expect(automaticMessaging.composeForConfirm).toHaveBeenCalledTimes(1));
        expect(automaticMessaging.composeForConfirm.mock.calls[0][0]).not.toHaveProperty('encoding');
    });

    it('composes selected inputs and change, then repeats every advanced choice on review', async () => {
        const messaging = mount();
        await fillSend();
        fireEvent.change(screen.getByLabelText('Memo'), { target: { value: 'invoice 7' } });
        await waitFor(() => expect(screen.getByRole('switch', { name: 'Coin control enabled' })).not.toBeDisabled());
        fireEvent.click(screen.getByRole('switch', { name: 'Coin control enabled' }));
        fireEvent.click(screen.getByRole('checkbox', { name: /0\.001 BTC/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Change address' }));
        fireEvent.click(await screen.findByRole('button', { name: new RegExp(CHANGE) }));
        fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));

        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1));
        expect(messaging.composeForConfirm.mock.calls[0][0]).toMatchObject({
            memo: 'invoice 7',
            rbf: true,
            change: CHANGE,
            utxos: [UTXOS[0]],
        });

        // Every advanced choice is a row of the confirm page's facts card (G127).
        const review = await screen.findByTestId('confirm-facts');
        expect(within(review).getByText('invoice 7')).toBeInTheDocument();
        expect(within(review).getByText('Allowed')).toBeInTheDocument();
        expect(within(review).getByText('1 selected input')).toBeInTheDocument();
        // The change address is cut in the middle; its title carries all of it.
        expect(review.querySelector(`dd[title="${CHANGE}"]`)).not.toBeNull();
    });
});
