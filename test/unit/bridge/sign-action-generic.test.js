// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import sdkModule from 'xchain-sdk';

const flowMocks = vi.hoisted(() => ({
    advancedAction: vi.fn(async () => ({ txid: 'generic-tx' })),
    sendToken: vi.fn(async () => ({ txid: 'send-tx' })),
    sweepToken: vi.fn(async () => ({ txid: 'sweep-tx' })),
    signPsbtFlow: vi.fn(async () => ({ signedPsbtHex: 'aa', txHex: 'bb' })),
}));

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        flows: {
            ...actual.flows,
            ...flowMocks,
        },
    };
});

const { MessageHost } = await import('../../../packages/extension/src/background/MessageHost.js');
const { registerBridgeHandlers } = await import('../../../packages/extension/src/bridge/handlers.js');

const ORIGIN = 'https://generic.example';
const CHAIN_ID = 'bitcoin-regtest';
const FROM = 'bcrt1qsource';
const TO = 'bcrt1qdestination';

const descriptor = { id: CHAIN_ID, coin: 'bitcoin', networkKind: 'regtest' };
const chainRegistry = {
    get: (id) => (id === CHAIN_ID ? descriptor : null),
    descriptorFor: (id) => (id === CHAIN_ID ? descriptor : null),
    supportedChains: () => [descriptor],
};

function fakeVault(settings, accounts = []) {
    const site = {
        id: 'site-1',
        origin: ORIGIN,
        permissions: {
            chains: [CHAIN_ID],
            accounts,
            canSignAction: {},
            canSignMessage: false,
        },
    };
    return {
        settings: { get: async () => settings, put: async () => {} },
        connectedSites: {
            findBy: async (field, value) => [site].filter((row) => row[field] === value),
            update: async (id, decide) => decide(id === site.id ? site : null) != null,
        },
        wallets: { list: async () => [{ id: 'wallet-1' }] },
        accounts: { list: async () => [], get: async () => ({ walletId: 'wallet-1' }) },
        addresses: {
            list: async () => [{
                id: 'address-1',
                accountId: 'account-1',
                chain: 'bitcoin',
                network: 'regtest',
                address: FROM,
                publicKey: '02aa',
                derivationPath: "m/84'/1'/0'/0/0",
            }],
        },
    };
}

function harness({ validation = { valid: true, errors: [] }, accounts = [] } = {}) {
    const settings = { activeNetwork: 'regtest', blockedOrigins: [] };
    const sdk = {
        validateAction: vi.fn(async () => validation),
        actions: {
            composeActionString: vi.fn(({ action }) => ({
                action,
                version: 0,
                actionString: `${action}|0|BTC|1|${TO}`,
            })),
        },
    };
    const sdkRegistry = { get: () => sdk };
    const calls = [];
    const approvals = {
        signAction: vi.fn(async (request) => {
            calls.push(request);
            return { approved: true, password: 'pw', walletId: 'wallet-1' };
        }),
        signPsbt: vi.fn(async () => ({ approved: true, password: 'pw', walletId: 'wallet-1' })),
    };
    const vault = fakeVault(settings, accounts);
    const host = new MessageHost({
        vault,
        chainRegistry,
        sdkRegistry,
    });
    registerBridgeHandlers(host, { approvals });
    return { approvals, calls, host, sdk, settings, vault };
}

function signAction(host, params, from = FROM, action = 'SEND') {
    return host.handle({
        type: 'bridge.signAction',
        request: {
            origin: ORIGIN,
            chainId: CHAIN_ID,
            ...(from === null ? {} : { from }),
            action,
            params,
        },
    });
}

function uint32LE(value) {
    return [0, 8, 16, 24]
        .map((shift) => ((value >>> shift) & 0xff).toString(16).padStart(2, '0'))
        .join('');
}

function psbtEntry(key, value) {
    const keyLength = (key.length / 2).toString(16).padStart(2, '0');
    const valueLength = (value.length / 2).toString(16).padStart(2, '0');
    return `${keyLength}${key}${valueLength}${value}`;
}

function versionedPsbt(transactionVersion) {
    const unsignedTransaction = `${uint32LE(transactionVersion)}000000000000`;
    return `70736274ff${psbtEntry('00', unsignedTransaction)}00`;
}

beforeEach(() => {
    for (const mock of Object.values(flowMocks)) mock.mockClear();
});

describe('bridge.signAction generic action path', () => {
    it('uses advancedAction for SDK-shaped SEND and forwards only screened params', async () => {
        const h = harness();
        const params = {
            TICK: 'BTC',
            AMOUNT: '1',
            DESTINATION: TO,
            fee: 99,
            feePerKb: 88,
            rbf: true,
        };

        const response = await signAction(h.host, params);

        expect(response.result, JSON.stringify(response)).toEqual({
            ok: true, txid: 'generic-tx', chainId: CHAIN_ID,
        });
        expect(flowMocks.sendToken).not.toHaveBeenCalled();
        expect(flowMocks.advancedAction).toHaveBeenCalledTimes(1);
        const options = flowMocks.advancedAction.mock.calls[0][0];
        expect(options.from).toMatchObject({ address: FROM, publicKey: '02aa' });
        expect(options.params).toMatchObject({
            TICK: 'BTC', AMOUNT: '1', DESTINATION: TO,
        });
        expect(options.params).not.toHaveProperty('fee');
        expect(options.params).not.toHaveProperty('feePerKb');
        expect(options.params).not.toHaveProperty('rbf');
        expect(options).toMatchObject({ adsPayout: false, trackPendingTx: true });
        expect(options.beforeBroadcast).toEqual(expect.any(Function));
        expect(options.assertBroadcastAllowed).toEqual(expect.any(Function));
        expect(h.sdk.validateAction).toHaveBeenCalledWith('SEND', options.params);
        expect(h.calls[0].payload).toMatchObject({
            TICK: 'BTC', AMOUNT: '1', DESTINATION: TO, from: { address: FROM },
        });
        expect(h.calls[0].payload.actionString).toContain('SEND|0|');
    });

    it('keeps fromAddress on the SEND compatibility path', async () => {
        const h = harness();

        const response = await signAction(h.host, {
            fromAddress: FROM,
            toAddress: TO,
            asset: 'BTC',
            amount: '1',
        }, null);

        expect(response.result).toEqual({ ok: true, txid: 'send-tx', chainId: CHAIN_ID });
        expect(flowMocks.sendToken).toHaveBeenCalledTimes(1);
        expect(flowMocks.advancedAction).not.toHaveBeenCalled();
        expect(h.sdk.validateAction).not.toHaveBeenCalled();
    });

    it('keeps the internal params.from alias on its existing transfer path', async () => {
        const h = harness();

        const response = await signAction(h.host, {
            from: FROM,
            to: TO,
            tick: 'BTC',
            amount: '1',
        }, null);

        expect(response.result).toEqual({ ok: true, txid: 'send-tx', chainId: CHAIN_ID });
        expect(flowMocks.sendToken).toHaveBeenCalledTimes(1);
        expect(flowMocks.advancedAction).not.toHaveBeenCalled();
    });

    it('allows ISSUE with top-level from under a concrete grant', async () => {
        const h = harness({ accounts: ['account-1'] });

        const response = await signAction(h.host, { TICK: 'NEW' }, FROM, 'ISSUE');

        expect(response.result).toEqual({ ok: true, txid: 'generic-tx', chainId: CHAIN_ID });
        expect(h.approvals.signAction).toHaveBeenCalledTimes(1);
        expect(h.sdk.validateAction).toHaveBeenCalledWith('ISSUE', { TICK: 'NEW' });
        expect(flowMocks.advancedAction).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['wildcard', []],
        ['concrete', ['account-1']],
    ])('refuses ISSUE without top-level from under a %s grant before approval', async (_kind, accounts) => {
        const h = harness({ accounts });

        const response = await signAction(h.host, { TICK: 'NEW' }, null, 'ISSUE');

        expect(response.error.code).toBe('INVALID_PARAMS');
        expect(response.error.message).toContain('top-level "from"');
        expect(h.approvals.signAction).not.toHaveBeenCalled();
        expect(h.sdk.validateAction).not.toHaveBeenCalled();
        expect(flowMocks.advancedAction).not.toHaveBeenCalled();
    });

    it.each(['legs', 'prebuiltPsbt', 'utxos', 'customOutputs', 'encoding'])(
        'refuses %s before validation or approval',
        async (field) => {
            const h = harness();

            const response = await signAction(h.host, {
                TICK: 'BTC',
                AMOUNT: '1',
                DESTINATION: TO,
                [field]: 'attack',
            });

            expect(response.error.code).toBe('INVALID_PARAMS');
            expect(response.error.message).toContain(field);
            expect(h.sdk.validateAction).not.toHaveBeenCalled();
            expect(h.approvals.signAction).not.toHaveBeenCalled();
            expect(flowMocks.advancedAction).not.toHaveBeenCalled();
        },
    );

    it('returns SDK validation errors before approval', async () => {
        const h = harness({
            validation: { valid: false, errors: [{ message: 'AMOUNT is required' }] },
        });

        const response = await signAction(h.host, { TICK: 'BTC' });

        expect(response.error.code).toBe('INVALID_PARAMS');
        expect(response.error.message).toContain('AMOUNT is required');
        expect(h.approvals.signAction).not.toHaveBeenCalled();
        expect(flowMocks.advancedAction).not.toHaveBeenCalled();
    });

    it('rechecks the active network immediately before broadcast', async () => {
        const h = harness();
        await signAction(h.host, {
            TICK: 'BTC', AMOUNT: '1', DESTINATION: TO,
        });
        const { beforeBroadcast, assertBroadcastAllowed } = flowMocks.advancedAction.mock.calls[0][0];

        h.settings.activeNetwork = 'mainnet';

        await expect(beforeBroadcast()).rejects.toMatchObject({ internalCode: 'CHAIN_NOT_PERMITTED' });
        await expect(assertBroadcastAllowed()).rejects.toMatchObject({ internalCode: 'CHAIN_NOT_PERMITTED' });
    });

    it('does not turn a checkpoint-time vault lock into a bridge refusal', async () => {
        const h = harness();
        await signAction(h.host, {
            TICK: 'BTC', AMOUNT: '1', DESTINATION: TO,
        });
        const options = flowMocks.advancedAction.mock.calls[0][0];
        h.vault.isOpen = false;
        h.vault.settings.get = async () => {
            throw Object.assign(new Error('Vault is closed'), { name: 'VaultStateError' });
        };

        await expect(options.assertBroadcastAllowed()).resolves.toBeUndefined();
    });
});

describe('bridge.signPsbt BIP-322 guard', () => {
    it('refuses a to_sign input before opening an approval', async () => {
        const h = harness();

        const response = await h.host.handle({
            type: 'bridge.signPsbt',
            request: {
                origin: ORIGIN,
                chainId: CHAIN_ID,
                psbtHex: versionedPsbt(0),
                signingPaths: [{ inputIndex: 0, address: FROM }],
            },
        });

        expect(response.error.code).toBe('INVALID_PARAMS');
        expect(h.approvals.signPsbt).not.toHaveBeenCalled();
        expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
    });

    it('leaves other PSBT validation to the existing signing flow', async () => {
        const h = harness();

        const response = await h.host.handle({
            type: 'bridge.signPsbt',
            request: {
                origin: ORIGIN,
                chainId: CHAIN_ID,
                psbtHex: '70736274',
                signingPaths: [{ inputIndex: 0, address: FROM }],
            },
        });

        expect(response.result).toEqual({ ok: true, signedPsbtHex: 'aa', txHex: 'bb' });
        expect(h.approvals.signPsbt).toHaveBeenCalledTimes(1);
        expect(flowMocks.signPsbtFlow).toHaveBeenCalledTimes(1);
    });
});

describe('a website deployment the network refuses', () => {
    const START = 982272;
    const source = (line) => `module.exports = { run() { ${line} return 1; } };`;
    const real = new sdkModule.XChainSDK({ network: CHAIN_ID });
    const base64 = (code) => Buffer.from(code, 'utf8').toString('base64');
    const publish = async (code, { tip, others = {}, params = { CODE_ENCODING: base64(code) } } = {}) => {
        const h = harness();
        Object.assign(h.sdk, {
            actions: real.actions,
            validateAction: (action, fields) => real.validateAction(action, fields),
            contracts: real.contracts,
            explorer: { coin: 'RBTC' },
            validateContract: real.validateContract,
            allocationSyntaxEnforced: (height) => height >= START,
            meteredSizeLimitEnforced: (height) => height >= START,
            getStatus: async () => ({ last_block: { ...others, RBTC: tip } }),
        });
        const response = await signAction(h.host, { GAS_LIMIT: '70000', ...params }, FROM, 'DEPLOY');
        return { h, response };
    };

    it('is refused in plain words before the approval screen opens', async () => {
        const { h, response } = await publish(source('debugger;'), { tip: START });
        expect(response.error.code).toBe('INVALID_PARAMS');
        expect(response.error.message).toContain("The network doesn't accept `debugger` in a contract. Remove it from the code.");
        expect(h.approvals.signAction).not.toHaveBeenCalled();
        expect(flowMocks.advancedAction).not.toHaveBeenCalled();
    });

    const bad = base64(source('debugger;'));
    const good = base64(source(''));
    it.each([
        ['codeEncoding', { codeEncoding: bad }],
        ['code_encoding', { code_encoding: bad }],
        ['a list of one', { CODE_ENCODING: [bad] }],
        ['two spellings, the refused one last', { CODE_ENCODING: good, codeEncoding: bad }],
        ['two spellings, the refused one first', { CODE_ENCODING: bad, codeEncoding: good }],
    ])('is refused with the source given as %s, which the SDK accepts', async (_name, params) => {
        expect(real.validateAction('DEPLOY', { GAS_LIMIT: '70000', ...params }).valid).toBe(true);
        expect(real.actions.composeActionString({ action: 'DEPLOY', params: { GAS_LIMIT: '70000', ...params } }).actionString)
            .toMatch(/^DEPLOY\|0\|[A-Za-z0-9+/]+=*\|70000/);
        const { h, response } = await publish('', { tip: START, params });
        expect(response.error.code).toBe('INVALID_PARAMS');
        expect(response.error.message).toContain("The network doesn't accept `debugger` in a contract. Remove it from the code.");
        expect(h.approvals.signAction).not.toHaveBeenCalled();
        expect(flowMocks.advancedAction).not.toHaveBeenCalled();
    });

    it.each([
        ['alone', {}],
        ['beside an encoded source', { CODE_ENCODING: good }],
        ['beside a code hash', { CODE_HASH: 'ab'.repeat(32) }],
    ])('never reaches the approval screen with a plain source %s', async (_name, params) => {
        for (const VERSION of [undefined, '0', '1', '2']) {
            const { h, response } = await publish('', {
                tip: START,
                params: { code: 'module.exports = { run() { debugger } }', ...params, ...(VERSION && { VERSION }) },
            });
            expect(response.error.code).toBe('INVALID_PARAMS');
            expect(h.approvals.signAction).not.toHaveBeenCalled();
        }
    });

    it.each([
        ['an ordinary source', source(''), { tip: START }],
        ['the same source below the start block', source('debugger;'), { tip: START - 4 }],
        ['the same source while the height is not known', source('debugger;'), { tip: null }],
        ['the same source while only another coin has a height', source('debugger;'), { tip: null, others: { RDOGE: START + 1000000 } }],
        ['an ordinary source under both spellings', '', { tip: START, params: { CODE_ENCODING: good, codeEncoding: good } }],
        ['a deployment that carries no source', '', { tip: START, params: { CODE_HASH: 'ab'.repeat(32) } }],
    ])('leaves %s to the approval screen', async (_name, code, options) => {
        const { h } = await publish(code, options);
        expect(h.approvals.signAction).toHaveBeenCalledTimes(1);
        expect(flowMocks.advancedAction).toHaveBeenCalledTimes(1);
    });
});
