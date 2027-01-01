// Copyright © 2027 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The token is on one address and the XCHAIN for the protocol fee on another.
// The token list, the amounts, the fee quote, the network check, the build and
// the signer must all speak of the From address, so the user reads before
// signing that this address cannot pay the fee.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const CHAIN = 'litecoin-mainnet';
const record = (id, address, index) => ({
    id, address, publicKey: `02a${index}`, derivationPath: `m/84'/2'/0'/0/${index}`, source: 'hd', role: 'receive',
});
const A = record('a', 'ltc1qyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zuxktx9', 0);
const B = record('b', 'ltc1qzyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3nmndwj', 1);

// The real screen is the whole address list; one button per address is enough.
vi.mock('../../../packages/core/src/shared/components/OwnAddressPickerScreen.jsx', () => ({
    OwnAddressPickerScreen: ({ onPick }) => [A, B].map((entry) => (
        <button key={entry.id} type="button" onClick={() => onPick(entry)}>{`use ${entry.id}`}</button>
    )),
}));

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { DispenserForm } from '../../../packages/core/src/shared/routes/DispenserForm.jsx';
import { DividendForm } from '../../../packages/core/src/shared/routes/DividendForm.jsx';
import { __clearFeeScheduleCache } from '../../../packages/core/src/shared/hooks/useFeeSchedule.js';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const token = (tick, quantity, divisibility = 0) => ({ tick, quantity: String(quantity), divisibility });
const holding = (owner, tokens) => ({
    address: owner.address,
    balances: { native: { tick: 'LTC', quantity: '100000000', divisibility: 8 }, tokens },
});
// 777 XCHAIN is only on the second address, so no screen may show it while From is the first.
const BALANCES = { [CHAIN]: [holding(A, [token('GOODS', 50)]), holding(B, [token('XCHAIN', '77700000000', 8)])] };
const HOLDS_XCHAIN = new Set([B.address]);
const PASS = { verdict: 'pass', findings: [] };
const SHORT = {
    verdict: 'fail',
    findings: [{
        code: 'DRYRUN_INVALID', severity: 'error', overridable: true,
        message: 'The network reports this will fail: insufficient funds (FEE)',
        data: { status: 'invalid: insufficient funds (FEE)' },
    }],
};
const QUOTE = { supported: true, valid: true, xchainFee: '0.50000000', requiredFeeSats: 5_000_000 };

function show(element, over = {}) {
    const base = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [A, B] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: A }),
        getWalletBalances: vi.fn().mockResolvedValue(BALANCES),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full', lastUsedChainId: CHAIN }),
        listWallets: vi.fn().mockResolvedValue([{ id: 'w', name: 'W', walletMode: 'full' }]),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        getTokenInfo: vi.fn(async ({ chainId, tick }) => ({ chainId, tick, creator: 'issuer', totalSupply: '1000', divisibility: tick === 'XCHAIN' ? 8 : 0, locks: {} })),
        listContacts: vi.fn().mockResolvedValue([]),
        searchTokens: vi.fn().mockResolvedValue([]),
        getHoldersForToken: vi.fn().mockResolvedValue({ tick: 'GOODS', total: 1, data: [{ address: 'holder-1', amount: '5' }] }),
        // Without it the dispenser opens on the From address, so the fee is quoted while the form is filled.
        generateDispenserAddress: undefined,
        getFeeSchedule: vi.fn().mockResolvedValue({ gasSchedule: { DISPENSER: 1, DIVIDEND: 1 }, gasPrice: '1', xchainFeeAccepted: true }),
        quoteProtocolFee: vi.fn().mockResolvedValue(QUOTE),
        requoteNativeFee: vi.fn().mockResolvedValue(QUOTE),
        composeForConfirm: vi.fn(async ({ encoderOpts }) => {
            const coin = encoderOpts?.payFeeInNativeCoin === true;
            return {
                psbt: 'aa00', encoding: 'psbt', actionString: 'DISPENSER|0|GOODS', action: 'DISPENSER', version: 0,
                payFeeInNativeCoin: coin, xchainFeeChosen: encoderOpts?.payFeeInNativeCoin === false,
                quote: coin ? { requiredFeeSats: 5_000_000 } : null, protocolFeeSats: coin ? 5_000_000 : 0,
                xchainFee: coin ? null : '0.50000000', networkFeeSats: 1000,
            };
        }),
        // Answers for the address and the way to pay it is asked about, as the network does.
        preflight: vi.fn(async ({ source, feeMode }) => (feeMode === 'xchain' && !HOLDS_XCHAIN.has(source) ? SHORT : PASS)),
        dispenserAction: vi.fn().mockResolvedValue({ txid: 'ab'.repeat(32) }),
        ...over,
    };
    const messaging = new Proxy(base, {
        get(target, prop) {
            if (prop in target) return target[prop];
            if (typeof prop !== 'string') return undefined;
            target[prop] = vi.fn().mockResolvedValue(null);
            return target[prop];
        },
    });
    publishWalletModes({ wallets: [{ id: 'w', walletMode: 'full' }], activeWalletId: 'w' });
    render(<MessagingProvider shell="web" messaging={messaging}>{element}</MessagingProvider>);
    return messaging;
}

const listed = () => screen.queryAllByRole('button', { name: /^Select .* on / })
    .map((row) => row.getAttribute('aria-label').replace(/^Select (.*?) on .*$/, '$1')).sort();
const openTokenList = async (field) => fireEvent.click((await screen.findAllByRole('button', { name: field }))[0]);

async function payFeeInXchain() {
    const header = await screen.findByRole('button', { name: /^Speed and Fees/ });
    if (header.getAttribute('aria-expanded') !== 'true') fireEvent.click(header);
    const fee = await screen.findByRole('switch', { name: 'Pay protocol fee in LTC' });
    await waitFor(() => expect(fee.disabled).toBe(false));
    fireEvent.click(fee);
    expect(fee.checked).toBe(false);
}

async function chooseFrom(id) {
    const [header] = await screen.findAllByRole('button', { name: /^From/ });
    if (header.getAttribute('aria-expanded') === 'false') fireEvent.click(header);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose source address' }));
    fireEvent.click(await screen.findByRole('button', { name: `use ${id}` }));
}

beforeEach(() => { __clearFeeScheduleCache(); __clearTokenInfoCache(); });
afterEach(() => { cleanup(); resetWalletModes(); });

describe('a dispenser for a token on one address, with the XCHAIN on another', () => {
    async function fill() {
        await openTokenList(/^Token/);
        expect(await screen.findByText('Another address in this wallet holds XCHAIN. Choose that address in From.')).toBeInTheDocument();
        expect(listed()).toEqual(['GOODS', 'Litecoin']);
        fireEvent.click(screen.getByRole('button', { name: /^Select GOODS on / }));
        expect(await screen.findByText(/^50 GOODS available/)).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText(/^Give amount/), { target: { value: '5' } });
        fireEvent.change(screen.getByLabelText(/^Amount for sale/), { target: { value: '50' } });
        fireEvent.change(screen.getByLabelText(/^Trigger price/), { target: { value: '0.01' } });
    }
    const create = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Create Dispenser' })); });

    it('says before signing that this address cannot pay the fee in XCHAIN', async () => {
        const messaging = show(<DispenserForm walletId="w" initialChainId={CHAIN} onBack={() => {}} />);
        await fill();
        await payFeeInXchain();
        await waitFor(() => expect(messaging.quoteProtocolFee).toHaveBeenCalled());
        expect(document.body).not.toHaveTextContent('777');
        expect(document.body).not.toHaveTextContent(/escrow|\block(s|ed)?\b/i);
        await create();

        const modal = await screen.findByTestId('confirm-modal');
        const status = await screen.findByTestId('confirm-status');
        await waitFor(() => expect(status).toHaveAttribute('data-state', 'fail'));
        expect(status).toHaveTextContent(/insufficient funds/);
        expect(modal).toHaveTextContent('0.5 XCHAIN');
        expect(modal).not.toHaveTextContent('777');
        expect(screen.getByTestId('confirm-source')).toHaveTextContent(A.address.slice(-6));

        expect(messaging.quoteProtocolFee.mock.calls.every(([asked]) => asked.source === A.address)).toBe(true);
        const built = messaging.composeForConfirm.mock.calls.at(-1)[0];
        expect(built.from.address).toBe(A.address);
        expect(built.encoderOpts.payFeeInNativeCoin).toBe(false);
        expect(messaging.preflight.mock.calls.map(([asked]) => [asked.source, asked.feeMode]))
            .toEqual(messaging.preflight.mock.calls.map(() => [A.address, 'xchain']));

        fireEvent.click(screen.getByTestId('confirm-approve'));
        expect(await screen.findByTestId('confirm-blocked')).toBeInTheDocument();
        expect(messaging.dispenserAction).not.toHaveBeenCalled();
    });

    it('passes from the same address when the fee is paid in coin', async () => {
        const messaging = show(<DispenserForm walletId="w" initialChainId={CHAIN} onBack={() => {}} />);
        await fill();
        await create();
        const status = await screen.findByTestId('confirm-status');
        await waitFor(() => expect(messaging.preflight).toHaveBeenCalled());
        await waitFor(() => expect(status).not.toHaveAttribute('data-state', 'checking'));
        expect(status).not.toHaveAttribute('data-state', 'fail');
        expect(messaging.preflight.mock.calls.map(([asked]) => [asked.source, asked.feeMode])).toEqual([[A.address, 'native']]);
        fireEvent.click(screen.getByTestId('confirm-approve'));
        await waitFor(() => expect(messaging.dispenserAction).toHaveBeenCalledTimes(1));
        expect(messaging.dispenserAction.mock.calls[0][0].from.address).toBe(A.address);
    });

    it('does not offer the token once From is the address with the XCHAIN', async () => {
        const messaging = show(<DispenserForm walletId="w" initialChainId={CHAIN} onBack={() => {}} />);
        await fill();
        await payFeeInXchain();
        await chooseFrom('b');
        await screen.findByText(/^0 GOODS available/);
        await create();
        expect((await screen.findAllByText(/This address holds only 0 GOODS/)).length).toBeGreaterThan(0);
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
        await openTokenList(/^Token/);
        expect(await screen.findByText('Another address in this wallet holds GOODS. Choose that address in From.')).toBeInTheDocument();
        expect(listed()).toEqual(['Litecoin', 'XCHAIN']);
    });

    it('still builds from that address after it waited for the change', async () => {
        const messaging = show(<DispenserForm walletId="w" initialChainId={CHAIN} onBack={() => {}} />);
        await fill();
        await payFeeInXchain();
        messaging.composeForConfirm.mockRejectedValueOnce(Object.assign(new Error('not listed yet'), { name: 'CoinsHeldError', code: 'CHANGE_NOT_READY' }));
        await create();
        expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument();
        expect(screen.queryByTestId('confirm-modal')).toBeNull();
        await screen.findByTestId('confirm-modal', undefined, { timeout: 8_000 });
        const asked = messaging.composeForConfirm.mock.calls.map(([request]) => [request.from.address, request.encoderOpts.payFeeInNativeCoin]);
        expect(asked).toEqual([[A.address, false], [A.address, false]]);
        const status = await screen.findByTestId('confirm-status');
        await waitFor(() => expect(status).toHaveAttribute('data-state', 'fail'));
    }, 30_000);
});

describe('a dividend in a token on one address, with the XCHAIN on another', () => {
    it('names the fee and what this address holds, in the form', async () => {
        const messaging = show(<DividendForm walletId="w" initialChainId={CHAIN} initialTick="GOODS" onBack={() => {}} />);
        await openTokenList(/^Dividend token:/i);
        expect(await screen.findByText('Another address in this wallet holds XCHAIN. Choose that address in From.')).toBeInTheDocument();
        expect(listed()).toEqual(['GOODS']);
        fireEvent.click(screen.getByRole('button', { name: /^Select GOODS on / }));
        fireEvent.change(await screen.findByLabelText(/^Per-unit amount/), { target: { value: '1' } });
        await payFeeInXchain();
        await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 1_000); }); });
        fireEvent.click(screen.getByRole('button', { name: 'Pay Dividend' }));
        expect((await screen.findAllByText(/The protocol fee is 0\.5 XCHAIN, but this address holds 0 XCHAIN\./)).length).toBeGreaterThan(0);
        expect(document.body).not.toHaveTextContent('777');
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
    });
});
