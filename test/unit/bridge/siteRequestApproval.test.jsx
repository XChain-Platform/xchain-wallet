// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A website's request, from the bridge to the encoder: the approval screen
// describes the action that is built.
//
// The bridge host, the describer, the approval screen, the flows and the SDK's
// composer and parser are real. The vault, the unlock and the encoder are
// fakes; the encoder records what it is given and stops there.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { bech32 } from '@scure/base';
import sdkModule from 'xchain-sdk';
import { SIGN_ACTION_ENABLED } from '../../../packages/extension/src/bridge/signActionEnabled.js';

const state = vi.hoisted(() => ({ host: null, gatedPlan: null }));

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, flows: { ...actual.flows, prepareGatedSend: async () => state.gatedPlan } };
});
vi.mock('../../../packages/core/src/flows/unlockWallet.js', async (importOriginal) => ({
    ...(await importOriginal()),
    unlockWallet: async () => ({ kind: 'software', signPsbt: async () => { throw new Error('nothing is signed here'); }, lock() {} }),
}));
vi.mock('../../../packages/core/src/shared/hooks/useFeeFiat.js', () => ({
    useFeeFiat: () => ({ formatNativeFee: () => null }),
}));

const CHAIN = 'bitcoin-regtest';
const address = (n) => bech32.encode('bcrt', [0, ...bech32.toWords(new Uint8Array(20).fill(n))]);
const FROM = address(1);
const A = address(2);
const B = address(3);
const ORIGIN = 'https://app.example';

const ask = async (type, request) => {
    const answer = await state.host.handle({ type, request });
    if (answer.error) throw new Error(answer.error.message);
    return answer.result;
};
vi.mock('../../../packages/core/src/shared/approval/index.js', () => ({
    listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
    getSettings: async () => ({ walletMode: 'full', developerMode: false }),
    getAddressesByChain: async () => ({ [CHAIN]: [{ address: FROM }] }),
    getAddressBalances: async () => ({
        native: { tick: 'BTC', divisibility: 8, quantity: '1' },
        tokens: [{ tick: 'GOLD', divisibility: 8, quantity: '1000' }],
    }),
    getTokenInfo: async () => null,
    parsePsbt: async () => null,
    parseCoSign: async () => null,
    requoteNativeFee: async () => null,
    resolveApproval: async () => ({}),
    describeAction: (request) => ask('action.describe', request),
    preflight: async () => ({ verdict: 'pass', findings: [], unverified: [] }),
}));
vi.stubGlobal('React', React);

const { SignApproval } = await import('../../../packages/core/src/shared/approval/SignApproval.jsx');
const { createBackgroundHost } = await import('../../../packages/extension/src/background/createBackgroundHost.js');
const { defaultRegistry } = await import('../../../packages/core/src/registry/index.js');

const SDK = sdkModule.XChainSDK || sdkModule.default || sdkModule;
const real = new SDK({ network: CHAIN });
const chainRegistry = defaultRegistry();

const table = (rows) => ({
    list: async () => rows,
    get: async (id) => rows.find((row) => row.id === id) ?? rows[0] ?? null,
    findBy: async (field, value) => rows.filter((row) => row[field] === value),
    update: async () => true,
    put: async () => {},
});

let asked;
let built;

function openHost({ grouped = false } = {}) {
    const settings = { activeNetwork: 'regtest', blockedOrigins: [] };
    const composed = (method) => (request, options) => real.actions[method](request, options);
    const sdk = {
        config: { network: 'regtest' },
        actions: { composeActionString: composed('composeActionString'), createAction: composed('createAction') },
        decoder: real.decoder,
        validateAction: (action, params) => real.actions.validateAction(action, params),
        encoder: { createTx: async (request) => { built.push(request); throw new Error('stopped before signing'); } },
        getAddress: async () => ({ balances: { confirmed: '1.5' } }),
        getBalances: async () => ({ data: [{ tick: 'GOLD', quantity: '900000', decimals: 0 }] }),
        getTokenInfo: async () => null,
    };
    const decision = { approved: true, password: 'pw', walletId: 'wallet-1' };
    const answer = async (request) => {
        asked.push(request);
        return decision;
    };
    state.host = createBackgroundHost({
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        approvals: { signAction: answer, ...(grouped && { parallel: answer }) },
        vault: {
            settings: { get: async () => settings, put: async () => {} },
            connectedSites: table([{
                id: 'site-1',
                origin: ORIGIN,
                permissions: { chains: [CHAIN], accounts: [], canSignAction: {}, canSignMessage: false },
            }]),
            wallets: table([{ id: 'wallet-1' }]),
            accounts: table([{ id: 'account-1', walletId: 'wallet-1' }]),
            addresses: table([{
                id: 'address-1',
                accountId: 'account-1',
                chain: 'bitcoin',
                network: 'regtest',
                address: FROM,
                publicKey: `02${'aa'.repeat(32)}`,
                derivationPath: "m/84'/1'/0'/0/0",
            }]),
            pendingTxs: table([]),
        },
        chainRegistry,
        sdkRegistry: { get: () => sdk, for: () => sdk },
    });
}

const sign = (action, params, { from = FROM } = {}) => state.host.handle({
    type: 'bridge.signAction',
    request: { origin: ORIGIN, chainId: CHAIN, action, params, ...(from && { from }) },
});
const transfer = (action, params) => sign(action, { fromAddress: FROM, ...params }, { from: null });

async function openApproval() {
    render(<SignApproval id="p" kind="signAction" payload={asked[0]} onReject={() => {}} />);
    await waitFor(() => {
        expect(screen.getByTestId('confirm-sentence').textContent).not.toBe('');
        expect(document.body.textContent).toContain('Wallet 1');
        expect(document.body.textContent).not.toMatch(/Checking/);
    });
    return { sentence: screen.getByTestId('confirm-sentence').textContent, text: document.body.textContent };
}
// The screen shortens an address to its two ends.
const short = (value) => value.slice(-6);

beforeEach(() => {
    asked = [];
    built = [];
    state.gatedPlan = null;
    openHost();
});
afterEach(cleanup);

const SEND = { TICK: 'GOLD', AMOUNT: '5', DESTINATION: A };
const TEXT = 'ab'.repeat(40);
const message = (rest) => ({ COIN: 'BTC', DESTINATION: A, ...rest });
const camelCase = (params) => Object.fromEntries(Object.entries(params).map(([name, value]) => [
    name.toLowerCase().replace(/_(.)/g, (_match, letter) => letter.toUpperCase()), value,
]));

describe('the approval screen describes the request', () => {
    it.each([
        ['MESSAGE without a version', 'MESSAGE', message({ ENCRYPTED_MESSAGE: TEXT }), 'Send encrypted message to the address below', [short(A)], `MESSAGE|2|BTC|${A}|${TEXT}`],
        ['public MESSAGE without a version', 'MESSAGE', message({ PLAINTEXT_MESSAGE: 'I owe you' }), 'Send public message to the address below', [short(A), 'I owe you'], `MESSAGE|3|BTC|${A}|I owe you`],
        ['MESSAGE in camelCase', 'MESSAGE', camelCase(message({ VERSION: '3', PLAINTEXT_MESSAGE: 'I owe you' })), 'Send public message to the address below', [short(A), 'I owe you'], `MESSAGE|3|BTC|${A}|I owe you`],
        ['SEND in camelCase', 'SEND', camelCase(SEND), 'Send 5 GOLD to the address below', [short(A)], `SEND|0|GOLD|5|${A}`],
        ['MINT in camelCase', 'MINT', camelCase(SEND), 'Mint 5 GOLD to', [short(A)], `MINT|0|GOLD|5|${A}`],
        ['DESTROY in camelCase', 'DESTROY', { tick: 'GOLD', amount: '5' }, 'Destroy 5 GOLD', [], 'DESTROY|0|GOLD|5'],
        ['SWEEP in camelCase', 'SWEEP', { destination: A, balances: '1', ownerships: '1' }, 'Sweep balances, ownerships to the address below', [short(A)], `SWEEP|0|${A}|1|1`],
        ['ISSUE in camelCase', 'ISSUE', { tick: 'NEWTOK', maxSupply: '1000', decimals: '0' }, 'Issue a new token, NEWTOK', ['1,000'], 'ISSUE|0|NEWTOK|1000||0'],
        ['ISSUE that hands the token over', 'ISSUE', { TICK: 'GOLD', DESCRIPTION: 'new text', transfer: B }, `Transfer ownership of GOLD to ${B} and change its settings`, [`Transfer ownership to${B.slice(0, 6)}`, short(B)], `ISSUE|0|GOLD||||new text||${B}`],
        ['BATCH with a SEND', 'BATCH', { COMMAND: `SEND|0|GOLD|5|${B}` }, 'Batch of 1 action', ['Send 5 GOLD', B], `BATCH|0|SEND|0|GOLD|5|${B}`],
        ['BATCH with an ISSUE', 'BATCH', { COMMAND: 'ISSUE|0|NEWTOK|1000' }, 'Batch of 1 action', ['NEWTOK', '1000'], 'BATCH|0|ISSUE|0|NEWTOK|1000'],
        ['BATCH with an ownership transfer', 'BATCH', { COMMAND: `ISSUE|0|GOLD||||||${B}` }, 'Batch of 1 action', [`Transfer ownership of GOLD to ${B}`], `BATCH|0|ISSUE|0|GOLD||||||${B}`],
        ['BATCH with a MINT', 'BATCH', { COMMAND: `MINT|0|GOLD|5|${B}` }, 'Batch of 1 action', ['Mint 5 GOLD', B], `BATCH|0|MINT|0|GOLD|5|${B}`],
        ['BATCH with a SWEEP', 'BATCH', { COMMAND: `SWEEP|0|${B}|1|1` }, 'Batch of 1 action', ['Sweep balances, ownerships', B], `BATCH|0|SWEEP|0|${B}|1|1`],
        ['BATCH with a DESTROY', 'BATCH', { COMMAND: 'DESTROY|0|GOLD|5' }, 'Batch of 1 action', ['Destroy 5 GOLD'], 'BATCH|0|DESTROY|0|GOLD|5'],
        ['BATCH with a MESSAGE', 'BATCH', { COMMAND: `MESSAGE|2|BTC|${B}|${TEXT}` }, 'Batch of 1 action', ['Send encrypted message', B], `BATCH|0|MESSAGE|2|BTC|${B}|${TEXT}`],
        ['BATCH in camelCase', 'BATCH', { command: `SEND|0|GOLD|5|${B}` }, 'Batch of 1 action', ['Send 5 GOLD', B], `BATCH|0|SEND|0|GOLD|5|${B}`],
        ['SEND under the usual names', 'SEND', SEND, 'Send 5 GOLD to the address below', [short(A)], `SEND|0|GOLD|5|${A}`],
    ])('%s', async (_name, action, params, sentence, facts, string) => {
        await sign(action, params);
        expect(asked).toHaveLength(1);
        const shown = await openApproval();
        expect(shown.sentence).toContain(sentence);
        for (const fact of facts) expect(shown.text).toContain(fact);
        expect(built.map((request) => request.data)).toEqual([string]);
        expect(asked[0].payload.actionString).toBe(string);
    });

    const paramsByAction = {
        ADDRESS: { FEE_PREFERENCE: '1' },
        AIRDROP: { TICK: 'GOLD', AMOUNT: '1', LIST_ACTION_INDEX: '1' },
        BATCH: { COMMAND: `SEND|0|GOLD|1|${A};MINT|0|GOLD|1` },
        BET: { VERSION: 1, FEED_ACTION_INDEX: '1' },
        BROADCAST: { MESSAGE: 'text' },
        CALLBACK: { TICK: 'GOLD' },
        COINPAY: { ORDER_MATCH_ACTION_INDEX: '1' },
        DEPLOY: { CODE_ENCODING: 'cmV0dXJuIDE=', GAS_LIMIT: '70000', CONSTRUCTOR_PARAMS: ['one', 2] },
        DEPOSIT: { CONTRACT_ACTION_INDEX: '1', TICK: 'GOLD', QUANTITY: '1' },
        DESTROY: { TICK: 'GOLD', AMOUNT: '1' },
        DISPENSER: { VERSION: 1, DISPENSER_ACTION_INDEX: '1' },
        DIVIDEND: { TICK: 'GOLD', DIVIDEND_TICK: 'GOLD', AMOUNT: '1.50' },
        EXECUTE: { CONTRACT_ACTION_INDEX: '1', METHOD: 'pay', PARAMS: ['one', 2] },
        FILE: { TYPE: 'text/plain' },
        ISSUE: { TICK: 'GOLD', MAX_SUPPLY: 1000 },
        LINK: { COIN1: 'BTC', COIN1_ACTION_INDEX: '1', COIN2: 'LTC', COIN2_ACTION_INDEX: '1' },
        LIST: { TYPE: 1, ITEM: ['GOLD', 'JUNK'] },
        MESSAGE: message({ VERSION: 3, PLAINTEXT_MESSAGE: 'text' }),
        MINT: { TICK: 'GOLD', AMOUNT: '1' },
        ORDER: { GIVE_TICK: 'GOLD', GIVE_AMOUNT: '5', GET_TICK: 'BTC', GET_AMOUNT: '0.10' },
        PRICE: { COIN: 'BTC', TICK: 'GOLD', FIAT: 'USD', VALUE: '1' },
        SEND: { TICK: 'GOLD', AMOUNT: ' 1.50 ', DESTINATION: A, MEMO: 'text' },
        SLEEP: { RESUME_BLOCK: '999999999' },
        SWAP: { VERSION: 1, SWAP_ACTION_INDEX: '1' },
        SWEEP: { DESTINATION: A },
        VOTE: { VERSION: 1, POLL_REF: '1', BALLOT: '0' },
        WITHDRAW: { CONTRACT_ACTION_INDEX: '1', TICK: 'GOLD', QUANTITY: '1' },
    };
    it.each([...SIGN_ACTION_ENABLED])('%s is described from its action string', async (action) => {
        await sign(action, paramsByAction[action]);
        expect(asked).toHaveLength(1);
        expect(built).toHaveLength(1);
        const { actionString, from, requested, ...shown } = asked[0].payload;
        expect(built[0].data).toBe(actionString);
        const described = await ask('action.describe', { chainId: CHAIN, action, params: shown });
        const parsed = real.decoder.parse(actionString, { validate: false });
        const fromString = await ask('action.describe', {
            chainId: CHAIN, action, version: parsed.version, params: { ...parsed.params, ...(shown.COMMANDS && { COMMANDS: parsed.commands }) },
        });
        expect(described).toEqual(fromString);
        expect(requested).toEqual(paramsByAction[action]);
        expect(from).toEqual({ address: FROM });
    });
});

describe('an approved request', () => {
    const plan = { actionData: { action: 'BATCH', params: { VERSION: '0', COMMAND: `SEND|0|GOLD|5|${A};MESSAGE|2|BTC|${A}|${TEXT}` } }, warnings: [] };
    const cases = [
        ['SEND', 'SEND', () => sign('SEND', SEND), `SEND|0|GOLD|5|${A}`],
        ['SEND with fromAddress', 'SEND', () => transfer('SEND', { toAddress: A, asset: 'GOLD', amountRaw: '5' }), `SEND|0|GOLD|5|${A}`],
        ['SEND with fromAddress and a memo', 'SEND', () => transfer('SEND', { toAddress: A, asset: 'GOLD', amount: '1.50', memo: 'text' }), `SEND|0|GOLD|1.5|${A}|text`],
        ['SEND with from', 'SEND', () => sign('SEND', { from: FROM, to: A, tick: 'GOLD', amount: 5 }, { from: null }), `SEND|0|GOLD|5|${A}`],
        ['SWEEP with fromAddress', 'SWEEP', () => transfer('SWEEP', { toAddress: A, orders: true }), `SWEEP|0|${A}|1|1|1|0|0`],
        ['SEND that carries a key', 'BATCH', () => { state.gatedPlan = plan; return transfer('SEND', { toAddress: A, asset: 'GOLD', amount: '5' }); }, `BATCH|0|${plan.actionData.params.COMMAND}`],
    ];

    it.each(cases)('%s reaches the encoder as it was shown', async (_name, _action, request, string) => {
        await request();
        expect(asked).toHaveLength(1);
        expect(asked[0].payload.actionString).toBe(string);
        expect(built.map(({ data }) => data)).toEqual([string]);
        const { sentence } = await openApproval();
        expect(sentence).toMatch(/^(Send (5|1\.5) GOLD|Sweep balances, ownerships, open orders) to the address below/);
    });

    it('a grouped request reaches the encoder as it was shown', async () => {
        const actions = [
            { chainId: CHAIN, action: 'MINT', from: FROM, params: { tick: 'GOLD', amount: '5' } },
            { chainId: CHAIN, action: 'SEND', params: { fromAddress: FROM, toAddress: A, asset: 'GOLD', amount: '5' } },
        ];
        const group = () => state.host.handle({ type: 'bridge.parallel', request: { origin: ORIGIN, actions } });
        openHost({ grouped: true });
        await group();
        expect(asked).toHaveLength(1);
        expect(asked[0].actions.map((row) => row.payload.actionString)).toEqual(['MINT|0|GOLD|5', `SEND|0|GOLD|5|${A}`]);
        expect(asked[0].actions[0].payload).toMatchObject({ TICK: 'GOLD', AMOUNT: '5' });
        expect(built.map(({ data }) => data)).toEqual(['MINT|0|GOLD|5', `SEND|0|GOLD|5|${A}`]);
    });

    it('a payment in the native coin pays its recipient', async () => {
        await transfer('SEND', { toAddress: A, asset: 'BTC', amountRaw: '10000' });
        expect(asked[0].payload).toMatchObject({ TICK: 'BTC', AMOUNT: '0.0001', DESTINATION: A });
        expect(built).toHaveLength(1);
        expect(JSON.stringify(built[0].customOutputs)).toContain(A);
        expect(JSON.stringify(built[0].customOutputs)).toContain('10000');
    });
});
