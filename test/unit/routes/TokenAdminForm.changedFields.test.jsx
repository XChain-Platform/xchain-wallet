// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Mint settings and Callback settings fill their fields from the token's
// record. The network keeps the current value of every field an ISSUE leaves
// out, and refuses an ISSUE that names a start, stop or callback block already
// past, so the action carries only the fields that differ from the record.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { TokenAdminForm } from '../../../packages/core/src/shared/routes/TokenAdminForm.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const CHAIN = 'bitcoin-mainnet';
const OTHER_CHAIN = 'litecoin-mainnet';
const HEIGHT = 900000;

vi.mock('../../../packages/core/src/shared/routes/TokenPicker.jsx', () => ({
    TokenPicker: ({ onSelect }) => (
        <div>
            {[
                ['bitcoin-mainnet', 'FIRST'],
                ['bitcoin-mainnet', 'SECOND'],
                ['litecoin-mainnet', 'FIRST'],
                ['bitcoin-mainnet', 'PAY'],
                ['bitcoin-mainnet', 'OTHERPAY'],
            ].map(([chainId, tick]) => (
                <button key={`${chainId}:${tick}`} type="button" onClick={() => onSelect({ chainId, tick })}>
                    {`Pick ${tick} on ${chainId}`}
                </button>
            ))}
        </div>
    ),
}));

const SOURCE = {
    id: 'addr-1',
    address: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
    publicKey: '02aa',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
};
const RECIPIENT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

// Minting opened at 800000 and closes at 950000; the tip is 900000.
const MINT_RECORD = {
    chainId: CHAIN,
    tick: 'FIRST',
    divisibility: 8,
    locks: {},
    creator: SOURCE.address,
    totalSupply: '10',
    maxSupply: null,
    mintMax: '1000.00000000',
    mintAddressMax: '5000.00000000',
    mintStartBlock: '800000',
    mintStopBlock: '950000',
};
// The callback has been allowed since block 800000.
const CALLBACK_RECORD = {
    chainId: CHAIN,
    tick: 'FIRST',
    divisibility: 0,
    locks: {},
    creator: SOURCE.address,
    totalSupply: '10',
    callbackBlock: '800000',
    callbackTick: 'PAY',
    callbackAmount: '2.50000000',
};
const PAYOUT = { divisibility: 8, locks: {}, creator: RECIPIENT, totalSupply: '1000' };

const MAX_TX = 'Max mint per transaction';
const MAX_ADDRESS = 'Max mint per address';
const OPENS = 'Minting opens at block';
const CLOSES = 'Minting closes at block';
const MINT_NOW = 'Mint supply now';
const SEND_TO = 'Send that new supply to';
const PAYOUT_AMOUNT = 'Payout per unit';
const CALLBACK_BLOCK = 'Callback allowed from block';
const NO_MINT_CHANGE = 'Enter at least one field to update.';
const NO_CALLBACK_CHANGE = 'Enter at least one callback field to update.';

/**
 * Mounts the form over records keyed `chainId:tick`; an entry may be a promise.
 * With `pick`, no token is preset and the owner chooses one in the form.
 */
function mount(mode, records, { pick = false, source = SOURCE, walletMode = 'full', extra = {} } = {}) {
    publishWalletModes({ wallets: [{ id: 'w', walletMode }], activeWalletId: 'w' });
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [source], [OTHER_CHAIN]: [source] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: source, [OTHER_CHAIN]: source }),
        getSettings: vi.fn().mockResolvedValue({ walletMode }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'available' }),
        getTokenInfo: vi.fn(({ chainId, tick }) => Promise.resolve(
            records[`${chainId}:${tick}`] ?? { ...PAYOUT, chainId, tick },
        )),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: HEIGHT }),
        tokenHolderSummary: vi.fn().mockResolvedValue({ isDistributed: false, holderCount: 1 }),
        composeForConfirm: vi.fn(() => new Promise(() => {})),
        ...extra,
    };
    const messaging = new Proxy(target, {
        get(object, property) {
            return property in object ? object[property] : vi.fn().mockResolvedValue([]);
        },
    });
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <TokenAdminForm
                walletId="w"
                mode={mode}
                {...(pick ? {} : { initialChainId: CHAIN, initialTick: 'FIRST', initialFromAddress: source.address })}
                onBack={() => {}}
            />
        </MessagingProvider>,
    );
    return target;
}

const mountMint = (record = MINT_RECORD, options) => mount('mint-settings', { [`${CHAIN}:FIRST`]: record }, options);
const mountCallback = (record = CALLBACK_RECORD, options) => mount('callback-settings', { [`${CHAIN}:FIRST`]: record }, options);

const field = (label) => screen.getByLabelText(label);
const type = (label, value) => fireEvent.change(field(label), { target: { value } });
const shows = (label, value) => waitFor(() => expect(field(label)).toHaveValue(value));

async function pickToken(tick, chainId = CHAIN) {
    await waitFor(() => expect(document.getElementById('token-admin-token')).not.toBeNull());
    fireEvent.click(document.getElementById('token-admin-token'));
    fireEvent.click(await screen.findByRole('button', { name: `Pick ${tick} on ${chainId}` }));
}

async function press() {
    const button = screen.getByRole('button', { name: /^Update (Mint|Callback) Settings$/ });
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled', 'true'));
    // The payout token's lookup settles before a callback is reviewed.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    await act(async () => { fireEvent.click(button); });
}

async function composedParams(target) {
    await waitFor(() => expect(target.composeForConfirm).toHaveBeenCalledTimes(1));
    return target.composeForConfirm.mock.calls[0][0].actionData.params;
}

async function expectRefused(target, message) {
    expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent(message);
    expect(target.composeForConfirm).not.toHaveBeenCalled();
}

afterEach(() => {
    cleanup();
    resetWalletModes();
    __clearTokenInfoCache();
});

describe('Mint settings sends only what changed', () => {
    it('mints supply on a token whose window has opened without naming the window', async () => {
        const target = mountMint();
        await shows(OPENS, '800000');
        type(MINT_NOW, '25');
        type(SEND_TO, RECIPIENT);
        await press();
        expect(await composedParams(target)).toEqual({
            VERSION: '2', TICK: 'FIRST', MINT_SUPPLY: '25', TRANSFER_SUPPLY: RECIPIENT,
        });
    });

    it.each([
        [MAX_TX, '1500', { MAX_MINT: '1500' }],
        [MAX_ADDRESS, '6000', { MINT_ADDRESS_MAX: '6000' }],
        [OPENS, '910000', { MINT_START_BLOCK: '910000' }],
        [OPENS, '0', { MINT_START_BLOCK: '0' }],
        [CLOSES, '960000', { MINT_STOP_BLOCK: '960000' }],
    ])('sends %s alone when only it changed to %s', async (label, value, changed) => {
        const target = mountMint();
        await shows(CLOSES, '950000');
        type(label, value);
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '2', TICK: 'FIRST', ...changed });
    });

    it('has nothing to send while every field shows the token\'s own value', async () => {
        const target = mountMint();
        await shows(OPENS, '800000');
        await press();
        await expectRefused(target, NO_MINT_CHANGE);
    });

    it('reads the same number written another way as no change', async () => {
        const target = mountMint();
        await shows(MAX_TX, '1000.00000000');
        type(MAX_TX, '1000');
        type(MAX_ADDRESS, '5000.0');
        type(OPENS, '0800000');
        await press();
        await expectRefused(target, NO_MINT_CHANGE);
    });

    it('has nothing to send when 0 is typed for a block the token does not have', async () => {
        const target = mountMint({ ...MINT_RECORD, mintStartBlock: null, mintStopBlock: null });
        await shows(MAX_TX, '1000.00000000');
        type(OPENS, '0');
        await press();
        await expectRefused(target, NO_MINT_CHANGE);
        type(OPENS, '');
        type(CLOSES, '0');
        await press();
        await expectRefused(target, NO_MINT_CHANGE);
    });

    it('does not send a field the owner cleared', async () => {
        const target = mountMint();
        await shows(OPENS, '800000');
        type(OPENS, '');
        await press();
        await expectRefused(target, NO_MINT_CHANGE);
        type(CLOSES, '960000');
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '2', TICK: 'FIRST', MINT_STOP_BLOCK: '960000' });
        expect(field(OPENS)).toHaveValue('');
    });

    it('sends a field typed before the record arrived, and none the record filled in', async () => {
        let arrive;
        const target = mountMint(new Promise((resolve) => { arrive = resolve; }));
        await screen.findByLabelText(MAX_TX);
        type(MAX_TX, '1500');
        await act(async () => { arrive(MINT_RECORD); });
        await shows(OPENS, '800000');
        expect(field(MAX_TX)).toHaveValue('1500');
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '2', TICK: 'FIRST', MAX_MINT: '1500' });
    });

    it('has nothing to send when the text typed first is what the token already holds', async () => {
        let arrive;
        const target = mountMint(new Promise((resolve) => { arrive = resolve; }));
        await screen.findByLabelText(OPENS);
        type(OPENS, '800000');
        await act(async () => { arrive(MINT_RECORD); });
        await shows(CLOSES, '950000');
        await press();
        await expectRefused(target, NO_MINT_CHANGE);
    });

    it('fills and compares the fields when a failed read is followed by a good one', async () => {
        const target = mountMint(Promise.resolve({ chainId: CHAIN, tick: 'FIRST', loadError: true }));
        const again = await screen.findByRole('button', { name: 'Try Again' });
        target.getTokenInfo.mockResolvedValue(MINT_RECORD);
        await act(async () => { fireEvent.click(again); });
        await shows(OPENS, '800000');
        type(MINT_NOW, '25');
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '2', TICK: 'FIRST', MINT_SUPPLY: '25' });
    });

    it('sends what the owner typed when the record lists no mint settings', async () => {
        const { mintMax, mintAddressMax, mintStartBlock, mintStopBlock, ...bare } = MINT_RECORD;
        const target = mountMint(bare);
        await screen.findByLabelText(MAX_TX);
        type(MAX_TX, '1000');
        type(OPENS, '910000');
        await press();
        expect(await composedParams(target)).toEqual({
            VERSION: '2', TICK: 'FIRST', MAX_MINT: '1000', MINT_START_BLOCK: '910000',
        });
    });

    it.each([
        ['token', 'SECOND', CHAIN],
        ['network', 'FIRST', OTHER_CHAIN],
    ])('compares with the new token\'s values after a %s switch', async (_what, tick, chainId) => {
        const target = mount('mint-settings', {
            [`${CHAIN}:FIRST`]: MINT_RECORD,
            [`${chainId}:${tick}`]: {
                ...MINT_RECORD, chainId, tick, mintMax: '200', mintAddressMax: '7000', mintStartBlock: '700000', mintStopBlock: null,
            },
        }, { pick: true });
        await pickToken('FIRST');
        await shows(MAX_TX, '1000.00000000');
        await pickToken(tick, chainId);
        await shows(MAX_TX, '200');
        // The first token's value is a change on this one.
        type(MAX_TX, '1000');
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '2', TICK: tick, MAX_MINT: '1000' });
        expect(target.composeForConfirm.mock.calls[0][0].chainId).toBe(chainId);
    });

    it('keeps an untouched field on the token\'s value when the record moves', async () => {
        const target = mountMint();
        await shows(MAX_TX, '1000.00000000');
        type(CLOSES, '960000');
        target.getTokenInfo.mockImplementation(({ chainId, tick }) => Promise.resolve({
            ...MINT_RECORD, chainId, tick, mintMax: '3000',
        }));
        await press();
        await expectRefused(target, 'changed since this form opened');
        await shows(MAX_TX, '3000');
        expect(field(CLOSES)).toHaveValue('960000');
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '2', TICK: 'FIRST', MINT_STOP_BLOCK: '960000' });
    });

    it('still judges the values shown, sent or not', async () => {
        const target = mountMint();
        await shows(OPENS, '800000');
        type(CLOSES, '799999');
        await press();
        await expectRefused(target, 'Minting must close after it opens.');
        type(CLOSES, '950000');
        type(MAX_ADDRESS, '999');
        await press();
        await expectRefused(target, 'Max mint per address must be at least the max mint per transaction.');
    });
});

describe('Callback settings sends only what changed', () => {
    it.each([
        [PAYOUT_AMOUNT, '3', { CALLBACK_AMOUNT: '3' }],
        [CALLBACK_BLOCK, '960000', { CALLBACK_BLOCK: '960000' }],
    ])('sends %s alone on a token whose callback block has passed', async (label, value, changed) => {
        const target = mountCallback();
        await shows(CALLBACK_BLOCK, '800000');
        type(label, value);
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '4', TICK: 'FIRST', ...changed });
    });

    it('sends the callback token alone when only it changed', async () => {
        const target = mountCallback();
        await shows(CALLBACK_BLOCK, '800000');
        fireEvent.click(screen.getByRole('button', { name: /^Callback token:/ }));
        fireEvent.click(await screen.findByRole('button', { name: `Pick OTHERPAY on ${CHAIN}` }));
        await screen.findByLabelText(PAYOUT_AMOUNT);
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '4', TICK: 'FIRST', CALLBACK_TICK: 'OTHERPAY' });
    });

    it('has nothing to send while every field shows the token\'s own value', async () => {
        const target = mountCallback();
        await shows(CALLBACK_BLOCK, '800000');
        type(PAYOUT_AMOUNT, '2.5');
        await press();
        await expectRefused(target, NO_CALLBACK_CHANGE);
    });

    it('does not send a field the owner cleared', async () => {
        const target = mountCallback();
        await shows(CALLBACK_BLOCK, '800000');
        type(CALLBACK_BLOCK, '');
        await press();
        await expectRefused(target, NO_CALLBACK_CHANGE);
        type(PAYOUT_AMOUNT, '3');
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '4', TICK: 'FIRST', CALLBACK_AMOUNT: '3' });
    });

    it('keeps and sends a field typed before the record arrived', async () => {
        let arrive;
        const target = mountCallback(new Promise((resolve) => { arrive = resolve; }));
        await screen.findByLabelText(CALLBACK_BLOCK);
        type(CALLBACK_BLOCK, '960000');
        await act(async () => { arrive(CALLBACK_RECORD); });
        await waitFor(() => expect(field(PAYOUT_AMOUNT).value).not.toBe(''));
        expect(field(CALLBACK_BLOCK)).toHaveValue('960000');
        await press();
        expect(await composedParams(target)).toEqual({ VERSION: '4', TICK: 'FIRST', CALLBACK_BLOCK: '960000' });
    });

    it('compares with the new token\'s values after a token switch', async () => {
        const target = mount('callback-settings', {
            [`${CHAIN}:FIRST`]: CALLBACK_RECORD,
            [`${CHAIN}:SECOND`]: { ...CALLBACK_RECORD, tick: 'SECOND', callbackBlock: '700000', callbackAmount: '4' },
        }, { pick: true });
        await pickToken('FIRST');
        await shows(CALLBACK_BLOCK, '800000');
        await pickToken('SECOND');
        await shows(CALLBACK_BLOCK, '700000');
        type(PAYOUT_AMOUNT, '2.5');
        await press();
        const params = await composedParams(target);
        expect(params).toMatchObject({ VERSION: '4', TICK: 'SECOND' });
        expect(Object.keys(params).sort()).toEqual(['CALLBACK_AMOUNT', 'TICK', 'VERSION']);
        expect(Number(params.CALLBACK_AMOUNT)).toBe(2.5);
    });

    it('still asks for all three when the token holds only some of them', async () => {
        const target = mountCallback({ ...CALLBACK_RECORD, callbackBlock: null, callbackAmount: null });
        await screen.findByRole('button', { name: /^Callback token: PAY/ });
        await press();
        await expectRefused(target, 'A working callback needs a block, a payout token, and a payout amount.');
        type(PAYOUT_AMOUNT, '3');
        await press();
        await expectRefused(target, 'A working callback needs a block, a payout token, and a payout amount.');
    });

    it.each([
        ['a typed block that has passed', CALLBACK_RECORD, '899999'],
        ['a callback that has no block yet', { ...CALLBACK_RECORD, callbackBlock: '0' }, '0'],
    ])('still refuses %s', async (_what, record, block) => {
        const target = mountCallback(record);
        await shows(CALLBACK_BLOCK, record.callbackBlock);
        type(CALLBACK_BLOCK, block);
        type(PAYOUT_AMOUNT, '3');
        await press();
        await expectRefused(target, 'Callback block must be a whole block height at or after the current block.');
    });
});

describe('every signing route carries the same changed fields', () => {
    const CHANGED = { VERSION: '2', TICK: 'FIRST', MINT_SUPPLY: '25' };
    const composed = () => vi.fn().mockResolvedValue({
        psbt: 'aa00', encoding: 'psbt', actionString: 'ACT', version: 2,
    });
    const passed = () => vi.fn().mockResolvedValue({ verdict: 'pass', findings: [] });

    async function approve() {
        const button = await screen.findByRole('button', { name: 'Approve' });
        await waitFor(() => expect(button).toBeEnabled());
        await act(async () => { fireEvent.click(button); });
    }

    it('the software wallet, and again after a failed send', async () => {
        const issueToken = vi.fn()
            .mockRejectedValueOnce(new Error('broadcast refused'))
            .mockResolvedValue({ txid: 'issue-txid' });
        const target = mountMint(MINT_RECORD, { extra: { composeForConfirm: composed(), preflight: passed(), issueToken } });
        await shows(OPENS, '800000');
        type(MINT_NOW, '25');
        await press();
        await approve();
        await waitFor(() => expect(issueToken).toHaveBeenCalledTimes(1));
        await screen.findByLabelText(MINT_NOW);
        expect(field(OPENS)).toHaveValue('800000');
        await press();
        await approve();
        await waitFor(() => expect(issueToken).toHaveBeenCalledTimes(2));
        for (const [request] of [...issueToken.mock.calls]) expect(request.params).toEqual(CHANGED);
        for (const [request] of target.composeForConfirm.mock.calls) expect(request.actionData.params).toEqual(CHANGED);
    });

    it('a hardware device', async () => {
        const issueTokenHw = vi.fn().mockResolvedValue({ txid: 'issue-txid' });
        const target = mountMint(MINT_RECORD, {
            source: { ...SOURCE, source: 'ledger' },
            extra: { composeForConfirm: composed(), preflight: passed(), issueTokenHw },
        });
        await shows(OPENS, '800000');
        type(MINT_NOW, '25');
        await press();
        await approve();
        await waitFor(() => expect(issueTokenHw).toHaveBeenCalledTimes(1));
        expect(issueTokenHw.mock.calls[0][0].params).toEqual(CHANGED);
        expect(target.composeForConfirm.mock.calls[0][0].actionData.params).toEqual(CHANGED);
    });

    it('a watch-only wallet, whose review lists the changed fields alone', async () => {
        const buildActionPsbtRequest = vi.fn().mockResolvedValue({ psbtHex: '70736274ff00', chainId: CHAIN });
        mountMint(MINT_RECORD, { walletMode: 'watcher', extra: { buildActionPsbtRequest } });
        await shows(OPENS, '800000');
        type(MINT_NOW, '25');
        await press();
        const review = await screen.findByTestId('confirm-modal');
        expect(within(review).getAllByText(/Mint now/).length).toBeGreaterThan(0);
        expect(review).not.toHaveTextContent(/Mint start block|Mint stop block|Max mint per/);
        await act(async () => { fireEvent.click(screen.getByTestId('confirm-approve')); });
        await waitFor(() => expect(buildActionPsbtRequest).toHaveBeenCalledTimes(1));
        expect(buildActionPsbtRequest.mock.calls[0][0].actionData).toEqual({ action: 'ISSUE', params: CHANGED });
    });
});
