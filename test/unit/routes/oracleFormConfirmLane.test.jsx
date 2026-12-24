// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// OracleForm on the shared confirm lane. A PRICE publish cannot be withdrawn
// for 24 hours, so these pin that the network pre-flight runs before signing
// and can stop it, that the review shows what the decoder shows (memo, fee as
// a percent), that a pending quote is never called current, that COIN may
// name another chain, and that the form opens on the last-used chain.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, act as domAct, fireEvent, within } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { OracleForm } from '../../../packages/core/src/shared/routes/OracleForm.jsx';
import { ORACLE_ACTIVATION_DELAY_S } from '../../../packages/core/src/flows/oracleQueries.js';
import { decodeAction } from '../../../packages/core/src/decoder/actionDecoder.js';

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

const BTC_ADDRESS = Object.freeze({
    id: 'addr-btc-0',
    address: 'bc1qexampleexampleexampleexampleexampleex',
    publicKey: '02aabbcc',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});
const LTC_ADDRESS = Object.freeze({ ...BTC_ADDRESS, id: 'addr-ltc-0', address: 'ltc1qexampleexampleexampleexampleexampleex' });
const DOGE_ADDRESS = Object.freeze({ ...BTC_ADDRESS, id: 'addr-doge-0', address: 'DExampleExampleExampleExampleExamp' });
const HW_ADDRESS = Object.freeze({ ...BTC_ADDRESS, id: 'addr-hw-0', source: 'trezor', signerId: 'signer-hw' });

const COMPOSED = Object.freeze({ psbt: 'aa00', encoding: 'psbt', actionString: 'ACT', version: 1 });
const PASS = Object.freeze({ verdict: 'pass', findings: [] });
const REFUSED = Object.freeze({
    verdict: 'fail',
    findings: [{ severity: 'error', overridable: false, code: 'INVALID_FIELD_VALUE', message: 'The network would refuse this action.' }],
});

async function drainMicrotasks(rounds = 12) {
    for (let i = 0; i < rounds; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
    }
}

function feedWith({ live = null, pending = null }) {
    const now = Math.floor(Date.now() / 1000);
    const quote = (value, effective) => ({
        key: 'BTC/PEPECASH/USD', coin: 'BTC', tick: 'PEPECASH', fiat: 'USD', value, fee: null,
        blockTime: effective ? now - 2 * ORACLE_ACTIVATION_DELAY_S : now - 3600,
        effectiveAt: effective ? now - ORACLE_ACTIVATION_DELAY_S : now + ORACLE_ACTIVATION_DELAY_S - 3600,
        effective, secondsUntilEffective: effective ? null : ORACLE_ACTIVATION_DELAY_S - 3600,
        memo: null, actionIndex: 100,
    });
    return [{
        key: 'BTC/PEPECASH/USD', coin: 'BTC', tick: 'PEPECASH', fiat: 'USD',
        live: live ? quote(live, true) : null,
        pending: pending ? quote(pending, false) : null,
        history: [],
    }];
}

/**
 * Every host call is recorded in order, so a test can prove the pre-flight
 * ran before the sign dispatch rather than merely at some point.
 */
function recordingMessaging({
    byChain = { 'bitcoin-mainnet': [BTC_ADDRESS] },
    walletMode = 'full',
    settings = {},
    feeds = [],
    consumers = { supported: true, dispensers: [] },
    preflight = PASS,
    describe = false,
    composed = COMPOSED,
    composeError = null,
    signerStatus = 'unlocked',
} = {}) {
    const calls = [];
    // The wallet's mode is read from the wallet list, not from settings.
    publishWalletModes({ wallets: [{ id: 'w', walletMode }], activeWalletId: 'w' });
    const log = (method, value) => (args) => { calls.push({ method, args }); return Promise.resolve(value); };
    const target = {
        getAddressesByChain: () => Promise.resolve(byChain),
        getActiveAddresses: () => Promise.resolve({}),
        signerReady: () => Promise.resolve({ ready: true }),
        getSettings: () => Promise.resolve(settings),
        listWallets: () => Promise.resolve([{ id: 'w', name: 'W', walletMode }]),
        getSignerStatus: () => Promise.resolve({ status: signerStatus }),
        oracleFeeds: log('oracleFeeds', feeds),
        oracleConsumers: log('oracleConsumers', consumers),
        // `describe` stands in for the host's sdk describer of the composed bytes.
        composeForConfirm: (args) => {
            calls.push({ method: 'composeForConfirm', args });
            if (composeError) return Promise.reject(composeError);
            return Promise.resolve({
                ...composed,
                ...(describe ? { decoded: decodeAction({ ...args.actionData, chainId: args.chainId }) } : {}),
            });
        },
        preflight: log('preflight', preflight),
    };
    const messaging = new Proxy(target, {
        get(t, prop) {
            if (prop in t) return t[prop];
            return log(String(prop), { txid: `tx-${String(prop)}`, psbtHex: 'bb00' });
        },
    });
    return { messaging, calls };
}

// The Token field takes no typed text (G122), so the priced ticker arrives as
// the form's initialTick; oracleFormPickers.test.jsx drives the picker itself.
async function mountForm({ formProps = { initialChainId: 'bitcoin-mainnet' }, tick = 'PEPECASH', ...opts } = {}) {
    const { messaging, calls } = recordingMessaging(opts);
    let utils;
    await domAct(async () => {
        utils = render(React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(OracleForm, { walletId: 'w', onBack() {}, initialTick: tick, ...formProps }),
        ));
        await drainMicrotasks();
    });
    return { utils, calls };
}

async function step(fn) {
    await domAct(async () => { fn(); await drainMicrotasks(); });
}

// The Token field, named by its current pick ("Token: PEPECASH on Bitcoin").
const tokenField = (utils, tick = 'PEPECASH') => utils.getByRole('button', { name: new RegExp(`^Token: ${tick} on `) });

async function fill(utils, { tick = 'PEPECASH', value = '0.05', fee, memo, coin } = {}) {
    if (coin) {
        // The priced token's network is the standard network field: open its
        // picker screen and take the row for that coin's chain.
        const chainName = { BTC: 'Bitcoin', LTC: 'Litecoin', DOGE: 'Dogecoin' }[coin];
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Priced token network:/ })));
        await step(() => fireEvent.click(utils.getByRole('button', { name: new RegExp(`^Select ${chainName}\\b`) })));
    }
    // The ticker came in at mount; the Token field shows it.
    expect(tokenField(utils, tick)).toBeTruthy();
    await step(() => fireEvent.change(utils.getByLabelText(/^Price of one/), { target: { value } }));
    if (fee) {
        // Custom is the sixth stop of the usage fee slider; it opens the one entry.
        await step(() => fireEvent.change(utils.getByLabelText(/^Usage fee/, { selector: 'input[type="range"]' }), { target: { value: '5' } }));
        await step(() => fireEvent.change(utils.getByLabelText(/^Custom usage fee/, { selector: 'input' }), { target: { value: fee } }));
    }
    if (memo) await step(() => fireEvent.change(utils.getByLabelText(/^Memo/), { target: { value: memo } }));
}

const approveButton = (utils) => utils.container.querySelector('[data-testid="confirm-approve"]');
const confirmFactValue = (utils, label) => within(utils.getByTestId('confirm-facts'))
    .getByText(label, { selector: 'dt' }).nextElementSibling;

async function publishAndApprove(utils, label = /^Publish price$/i) {
    await step(() => fireEvent.click(utils.getByRole('button', { name: label })));
    const approve = approveButton(utils);
    if (approve && !approve.disabled) await step(() => fireEvent.click(approve));
}

const indexOf = (calls, method) => calls.findIndex((c) => c.method === method);

describe('OracleForm publishes through the confirm lane', () => {
    it('runs the network pre-flight before it signs, and signs the composed bytes', async () => {
        const { utils, calls } = await mountForm();
        await fill(utils, { fee: '1' });
        await publishAndApprove(utils);

        const compose = calls.find((c) => c.method === 'composeForConfirm');
        expect(compose, 'the publish was composed for the confirm page').toBeTruthy();
        expect(compose.args.actionData).toEqual({
            action: 'PRICE',
            params: { VERSION: '1', COIN: 'BTC', TICK: 'PEPECASH', FIAT: 'USD', VALUE: '0.05', FEE: '0.01' },
        });
        expect(indexOf(calls, 'preflight'), 'pre-flight ran').toBeGreaterThanOrEqual(0);
        expect(indexOf(calls, 'oraclePriceAction'), 'signed on Approve').toBeGreaterThan(indexOf(calls, 'preflight'));
        const sign = calls.find((c) => c.method === 'oraclePriceAction');
        expect(sign.args.prebuiltPsbt).toMatchObject({ psbtHex: 'aa00', encoding: 'psbt' });
    });

    it('blocks the signature when the pre-flight says the network would refuse it', async () => {
        const { utils, calls } = await mountForm({ preflight: REFUSED });
        await fill(utils);
        await publishAndApprove(utils);

        expect(calls.some((c) => c.method === 'preflight')).toBe(true);
        // G130: Approve stays enabled; the tap is answered with the failing check.
        expect(approveButton(utils)?.disabled, 'a blocking finding keeps Approve enabled').toBe(false);
        expect(utils.getByTestId('confirm-blocked')).toHaveAttribute('data-reason', 'fails');
        expect(calls.some((c) => c.method === 'oraclePriceAction' || c.method === 'oraclePriceActionHw')).toBe(false);
    });

    it('refuses to sign a price the host could not read back', async () => {
        const { utils, calls } = await mountForm({ composed: { ...COMPOSED, decoded: null } });
        await fill(utils);
        await publishAndApprove(utils);

        expect(utils.getByTestId('confirm-refusal')).toHaveTextContent('We couldn\'t read this action');
        expect(calls.some((c) => c.method === 'oraclePriceAction')).toBe(false);
    });

    it('signs a hardware source on the device lane with the same composed bytes', async () => {
        const { utils, calls } = await mountForm({
            byChain: { 'bitcoin-mainnet': [HW_ADDRESS] },
            signerStatus: 'available',
            formProps: { initialChainId: 'bitcoin-mainnet', initialFromAddress: HW_ADDRESS.address },
        });
        await fill(utils);
        await publishAndApprove(utils);

        expect(indexOf(calls, 'oraclePriceActionHw')).toBeGreaterThan(indexOf(calls, 'preflight'));
        const sign = calls.find((c) => c.method === 'oraclePriceActionHw');
        expect(sign.args.signerId).toBe('signer-hw');
        expect(sign.args.prebuiltPsbt).toMatchObject({ psbtHex: 'aa00' });
        expect(sign.args.password, 'no password rides the device lane').toBeUndefined();
        expect(calls.some((c) => c.method === 'oraclePriceAction')).toBe(false);
    });

    it('keeps watcher mode on its unsigned build, with no signature to pre-flight', async () => {
        const { utils, calls } = await mountForm({ walletMode: 'watcher' });
        await fill(utils);
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));
        expect(utils.getByTestId('confirm-sentence')).toHaveTextContent('Publish oracle price 1 PEPECASH = 0.05 USD');
        expect(utils.getByRole('button', { name: 'Reject' })).toBeTruthy();
        await step(() => fireEvent.click(utils.getByRole('button', { name: 'Approve' })));

        expect(calls.find((c) => c.method === 'buildActionPsbtRequest').args.actionData.action).toBe('PRICE');
        expect(calls.some((c) => c.method === 'composeForConfirm')).toBe(false);
    });
});

describe('OracleForm review shows the decoder rows', () => {
    it('lists the memo and the fee as a percent on the watcher review', async () => {
        const { utils } = await mountForm({ walletMode: 'watcher' });
        await fill(utils, { fee: '1', memo: 'wallet QA oracle test' });
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));

        expect(utils.getByText('Memo')).toBeTruthy();
        expect(utils.getByText('wallet QA oracle test')).toBeTruthy();
        expect(utils.getByText(/0\.01 \(1% of a dispenser's projected proceeds\)/)).toBeTruthy();
    });

    it('lists the memo and the fee as a percent on the confirm page', async () => {
        const { utils } = await mountForm({ describe: true });
        await fill(utils, { fee: '1', memo: 'wallet QA oracle test' });
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));

        expect(utils.getByText('wallet QA oracle test')).toBeTruthy();
        expect(utils.getByText(/1% of a dispenser's projected proceeds/)).toBeTruthy();
    });

    it('shows the exact composed network fee instead of the form estimate', async () => {
        const { utils } = await mountForm({
            describe: true,
            composed: {
                ...COMPOSED,
                chainId: 'bitcoin-mainnet',
                networkFeeSats: 1234,
            },
        });
        await fill(utils);
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));

        expect(utils.getByTestId('confirm-fee-network').textContent).toBe('0.00001234 BTC');
    });

    it('keeps price and fee precision in review exactly as they are built', async () => {
        const { utils, calls } = await mountForm({ walletMode: 'watcher' });
        await fill(utils, { value: '0.05000000', fee: '1.0000000000000000' });
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));

        expect(utils.getByText('0.05000000 USD')).toBeTruthy();
        expect(utils.getByText(/0\.01 \(1% of a dispenser's projected proceeds\)/)).toBeTruthy();
        await step(() => fireEvent.click(utils.getByRole('button', { name: 'Approve' })));
        expect(calls.find((call) => call.method === 'buildActionPsbtRequest').args.actionData.params)
            .toMatchObject({ VALUE: '0.05000000', FEE: '0.01' });
    });
});

describe('OracleForm review exits', () => {
    it('Reject returns from confirm with every draft value kept', async () => {
        const { utils, calls } = await mountForm();
        await fill(utils, { tick: 'PEPECASH', value: '0.05000000', fee: '1', memo: 'keep this' });
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));
        await step(() => fireEvent.click(utils.getByTestId('confirm-reject')));

        expect(calls.some((call) => call.method === 'oraclePriceAction')).toBe(false);
        expect(tokenField(utils)).toBeTruthy();
        expect(utils.getByLabelText(/^Price of one/)).toHaveValue('0.05000000');
        expect(utils.getByLabelText(/^Custom usage fee/, { selector: 'input' })).toHaveValue('1');
        expect(utils.getByLabelText(/^Memo/)).toHaveValue('keep this');
    });

    it('Back returns from watcher review with every draft value kept', async () => {
        const { utils } = await mountForm({ walletMode: 'watcher' });
        await fill(utils, { tick: 'PEPECASH', value: '0.05000000', fee: '1', memo: 'keep this' });
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));
        await step(() => fireEvent.click(utils.getByRole('button', { name: 'Back to previous screen' })));

        expect(tokenField(utils)).toBeTruthy();
        expect(utils.getByLabelText(/^Price of one/)).toHaveValue('0.05000000');
        expect(utils.getByLabelText(/^Custom usage fee/, { selector: 'input' })).toHaveValue('1');
        expect(utils.getByLabelText(/^Memo/)).toHaveValue('keep this');
    });
});

describe('OracleForm compose failures', () => {
    it.each([
        [
            Object.assign(new Error('no spendable UTXOs found for the funding address'), {
                name: 'SDKEncoderError', code: 'NO_UTXOS',
            }),
            /This address needs BTC for the protocol fee and the network fee/i,
            /UTXO/i,
        ],
        [
            Object.assign(new Error('Explorer returned HTTP 502 for \/BTC\/api\/feequote?action=PRICE'), {
                name: 'SDKExplorerError', code: 'EXPLORER_HTTP_502',
            }),
            /service that reads the chain is temporarily unavailable \(error 502\)/i,
            /feequote|\/BTC\/api/i,
        ],
    ])('shows plain copy for encoder or indexer errors', async (composeError, shown, hidden) => {
        const { utils } = await mountForm({ composeError });
        await fill(utils);
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));

        expect(utils.getByText(shown)).toBeTruthy();
        expect(utils.container.textContent || '').not.toMatch(hidden);
        expect(tokenField(utils)).toBeTruthy();
        expect(utils.getByLabelText(/^Price of one/)).toHaveValue('0.05');
    });
});

describe('OracleForm wording for a quote still maturing', () => {
    it('calls a pending-only prior quote pending, and never says it\'s selling', async () => {
        const { utils } = await mountForm({ feeds: feedWith({ pending: '0.05' }) });
        await fill(utils, { value: '0.055' });
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));

        expect(utils.getByText('Pending price')).toBeTruthy();
        expect(utils.queryByText('Current price')).toBeNull();
        expect(utils.queryByText(/current price keeps selling/i)).toBeNull();
        expect(confirmFactValue(utils, 'Pending price')).toHaveTextContent('0.05 USD');
        expect(confirmFactValue(utils, 'Affected dispensers')).toHaveTextContent('None open');
    });

    it('keeps the current-price wording when a quote is live', async () => {
        const { utils } = await mountForm({ feeds: feedWith({ live: '0.05' }) });
        await fill(utils, { value: '0.055' });
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));

        expect(utils.getByText('Current price')).toBeTruthy();
        expect(confirmFactValue(utils, 'Current price')).toHaveTextContent('0.05 USD');
        expect(utils.getByTestId('confirm-status')).toHaveAttribute('data-state', 'unknownAction');
        expect(utils.getByTestId('confirm-warning')).toHaveTextContent(/current price keeps selling/i);
    });
});

describe('OracleForm cross-chain COIN', () => {
    const DOGE = { byChain: { 'dogecoin-mainnet': [DOGE_ADDRESS] }, formProps: { initialChainId: 'dogecoin-mainnet' } };

    it('defaults COIN to the publishing network', async () => {
        const { utils, calls } = await mountForm(DOGE);
        await fill(utils);
        await publishAndApprove(utils);
        expect(calls.find((c) => c.method === 'oraclePriceAction').args.params.COIN).toBe('DOGE');
    });

    it('publishes a BTC token price from a DOGE address when BTC is picked', async () => {
        const { utils, calls } = await mountForm(DOGE);
        await fill(utils, { coin: 'BTC' });
        await publishAndApprove(utils);

        const sign = calls.find((c) => c.method === 'oraclePriceAction');
        expect(sign.args.chainId, 'still published on the DOGE network').toBe('dogecoin-mainnet');
        expect(sign.args.params.COIN, 'the quote prices the BTC token').toBe('BTC');
        expect(calls.find((c) => c.method === 'composeForConfirm').args.actionData.params.COIN).toBe('BTC');
    });

    it('doesn\'t show an all-clear it couldn\'t check for another network\'s dispensers', async () => {
        const { utils } = await mountForm(DOGE);
        await fill(utils, { coin: 'BTC' });
        await step(() => fireEvent.click(utils.getByRole('button', { name: /^Publish price$/i })));
        expect(utils.queryByText(/No open dispensers price/)).toBeNull();
        expect(confirmFactValue(utils, 'Affected dispensers')).toHaveTextContent('Couldn\'t check');
        expect(utils.getByTestId('confirm-warning')).toHaveTextContent(/couldn't check which dispensers use this oracle/i);
    });
});

describe('OracleForm network default', () => {
    it('opens on the last-used network when no network is passed in', async () => {
        const { calls } = await mountForm({
            byChain: { 'bitcoin-mainnet': [BTC_ADDRESS], 'litecoin-mainnet': [LTC_ADDRESS] },
            settings: { activeNetwork: 'mainnet', lastUsedChain: { mainnet: 'litecoin-mainnet' } },
            formProps: {},
        });
        const firstFeeds = calls.find((c) => c.method === 'oracleFeeds');
        expect(firstFeeds.args).toEqual({ chainId: 'litecoin-mainnet', address: LTC_ADDRESS.address });
    });
});
