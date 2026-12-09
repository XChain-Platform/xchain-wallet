// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The bridge answers in the envelopes packages/connect publishes. Successes
// carry the declared fields, failures preserve public error codes, and read
// methods keep their declared bare-array results.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import handlersSource from '../../../packages/extension/src/bridge/handlers.js?raw';
import specSource from '../../../packages/connect/src/index.ts?raw';
import walletRequests from '../../../packages/connect/wallet-requests.json';
import { BUNDLED_DESCRIPTORS } from '../../../packages/core/src/registry/descriptors/index.js';
import providerSource from '../../../packages/extension/src/inject/xchainProvider.js?raw';
import { SIGN_ACTION_ENABLED } from '../../../packages/extension/src/bridge/signActionEnabled.js';

const flowMocks = vi.hoisted(() => ({
    sendToken: vi.fn(),
    signMessageFlow: vi.fn(),
    signSignInChallengeFlow: vi.fn(),
    signPsbtFlow: vi.fn(),
    addressBalances: vi.fn(),
    passiveCoSignForAccount: vi.fn(),
    findCoSignerAccountByAddress: vi.fn(),
}));

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, flows: { ...actual.flows, ...flowMocks } };
});

const { MessageHost, serializeError, hydrateEnvelopeError } =
    await import('../../../packages/extension/src/background/MessageHost.js');
const { registerBridgeHandlers } =
    await import('../../../packages/extension/src/bridge/handlers.js');
const { BRIDGE_ERROR_CODES, isBridgeErrorCode } =
    await import('@dankest-llc/xchain-connect');
const { INTERNAL_TO_BRIDGE_ERROR_CODE, toBridgeErrorCode, bridgeErrorCodeFor } =
    await import('../../../packages/extension/src/bridge/errorCodes.js');

const ORIGIN = 'https://dapp.example';
const CHAIN = 'bitcoin-regtest';
const FROM = 'bcrt1qfromaddress';

const DESCRIPTORS = {
    [CHAIN]: {
        id: CHAIN,
        coin: 'bitcoin',
        networkKind: 'regtest',
        displayName: 'Bitcoin Regtest',
        color: '#f7931a',
        icon: '',
        addressTypes: ['p2wpkh'],
        defaultAddressType: 'p2wpkh',
        supportedActions: ['SEND'],
        uriScheme: 'bitcoin',
    },
};
const chainRegistry = {
    get: (id) => DESCRIPTORS[id] ?? null,
    descriptorFor: (id) => DESCRIPTORS[id] ?? null,
    supportedChains: () => Object.values(DESCRIPTORS),
    chainIdFor: () => CHAIN,
};

const ACCOUNTS = [
    { id: 'acct-primary', name: 'Primary', walletId: 'wallet-1' },
    { id: 'acct-second', name: 'Second', walletId: 'wallet-1' },
];

function makeVault({ site = null } = {}) {
    const sites = new Map(site ? [[site.id, site]] : []);
    return {
        _sites: sites,
        settings: {
            get: async () => ({
                developerMode: false,
                activeNetwork: 'regtest',
                fees: { [CHAIN]: {} },
                blockedOrigins: [],
            }),
        },
        addresses: {
            list: async () => [
                {
                    id: 'addr-1',
                    address: FROM,
                    chain: 'bitcoin',
                    network: 'regtest',
                    accountId: 'acct-primary',
                    publicKey: '02aa',
                    derivationPath: "m/84'/1'/0'/0/0",
                    addressType: 'p2wpkh',
                    label: 'Address #0',
                },
            ],
        },
        accounts: {
            list: async () => ACCOUNTS.slice(),
            get: async (id) => ACCOUNTS.find((a) => a.id === id) ?? null,
        },
        wallets: { list: async () => [{ id: 'wallet-1' }] },
        connectedSites: {
            list: async () => [...sites.values()],
            findBy: async (field, value) => [...sites.values()].filter((s) => s[field] === value),
            put: async (s) => { sites.set(s.id, s); return s; },
            update: async (id, decide) => {
                const next = decide(sites.get(id) ?? null);
                if (next == null) return false;
                sites.set(next.id, next);
                return true;
            },
            delete: async (id) => { sites.delete(id); },
        },
    };
}

function connectedSite(permissions = {}) {
    return {
        id: 'site-1',
        origin: ORIGIN,
        appName: 'dApp',
        permissions: {
            chains: [CHAIN],
            accounts: ['acct-primary'],
            canSignMessage: true,
            canSignAction: { SEND: 'ask', SWEEP: 'ask' },
            ...permissions,
        },
    };
}

const approvals = {
    connect: async () => ({
        approved: true, chains: [CHAIN], accounts: [], canSignMessage: false, canSignAction: {},
    }),
    signMessage: async () => ({ approved: true, password: 'pw', walletId: 'wallet-1' }),
    signAction: async () => ({ approved: true, password: 'pw', walletId: 'wallet-1' }),
    signPsbt: async () => ({ approved: true, password: 'pw', walletId: 'wallet-1' }),
    coSign: async () => ({ approved: true, password: 'pw', walletId: 'wallet-1' }),
    signIn: async () => ({ approved: true, password: 'pw', walletId: 'wallet-1', address: FROM }),
};

const okThrottle = { check: () => ({ allowed: true }) };

function buildHost(vault, {
    signThrottle = okThrottle,
    sdkRegistry = {},
    approvalHandlers = approvals,
} = {}) {
    const host = new MessageHost({ vault, chainRegistry, sdkRegistry });
    registerBridgeHandlers(host, { approvals: approvalHandlers, signThrottle });
    return host;
}

beforeEach(() => {
    for (const mock of Object.values(flowMocks)) mock.mockReset();
    flowMocks.sendToken.mockResolvedValue({ txid: 'tx-1', actionString: 'SEND|…', encoding: 'opreturn' });
    flowMocks.signMessageFlow.mockResolvedValue({ signature: 'sig-1', signatureFormat: 'legacy' });
    flowMocks.signSignInChallengeFlow.mockResolvedValue({ signature: 'sig-1' });
    flowMocks.signPsbtFlow.mockResolvedValue({ signedPsbtHex: 'ab', txHex: 'cd', txid: 'tx-2' });
});

// ---------------------------------------------------------------------------

describe('the published BridgeErrorCode union has a runtime twin', () => {
    it('BRIDGE_ERROR_CODES lists exactly the codes index.ts declares', () => {
        const union = specSource
            .split('export type BridgeErrorCode =')[1]
            .split(';')[0];
        const declared = [...union.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
        expect(declared.length).toBeGreaterThan(0);
        expect([...BRIDGE_ERROR_CODES].sort()).toEqual(declared.sort());
    });
});

describe('every code the handlers emit is translated to a published one', () => {
    it('maps all twelve internal codes, and nothing is left unmapped', () => {
        const emitted = new Set(
            [...handlersSource.matchAll(/bridgeError\(\s*'([A-Z_]+)'/g)].map((m) => m[1]),
        );
        expect(emitted.size).toBeGreaterThan(10);

        const unmapped = [...emitted].filter((code) => toBridgeErrorCode(code) === null);
        expect(unmapped, 'every emitted code resolves to a published code').toEqual([]);

        // The map covers exactly the emitted codes that are NOT already
        // published: a stale entry is as much a defect as a missing one.
        const nonSpec = [...emitted].filter((code) => !isBridgeErrorCode(code));
        expect(nonSpec.sort()).toEqual(Object.keys(INTERNAL_TO_BRIDGE_ERROR_CODE).sort());
        for (const mapped of Object.values(INTERNAL_TO_BRIDGE_ERROR_CODE)) {
            expect(isBridgeErrorCode(mapped)).toBe(true);
        }
    });

    it('classifies thrown error CLASSES that carry no code of their own', () => {
        expect(bridgeErrorCodeFor(Object.assign(new Error('x'), { name: 'PanicModeActiveError' })))
            .toBe('PANIC_MODE');
        expect(bridgeErrorCodeFor(Object.assign(new Error('x'), { name: 'VaultLockedError' })))
            .toBe('WALLET_LOCKED');
        expect(bridgeErrorCodeFor(Object.assign(new Error('x'), { name: 'BroadcastFailedError' })))
            .toBe('BROADCAST_FAILED');
    });

    it('never leaks an unrecognized code to the page', () => {
        expect(bridgeErrorCodeFor(Object.assign(new Error('x'), { code: 'SOMETHING_NEW' })))
            .toBe('INTERNAL_ERROR');
        expect(bridgeErrorCodeFor(new Error('plain'))).toBe('INTERNAL_ERROR');
    });
});

describe('the transport carries the structured error fields', () => {
    it('serializeError keeps code and the THROTTLED hints', () => {
        const err = Object.assign(new Error('slow down'), {
            name: 'BridgeError', code: 'THROTTLED', retryAfterMs: 1500, burst: 5, windowMs: 60000,
        });
        expect(serializeError(err)).toEqual({
            ok: false,
            error: {
                name: 'BridgeError',
                message: 'slow down',
                code: 'THROTTLED',
                retryAfterMs: 1500,
                burst: 5,
                windowMs: 60000,
            },
        });
    });

    it('hydrateEnvelopeError puts them back on the rebuilt Error', () => {
        const { error } = serializeError(Object.assign(new Error('slow down'), {
            name: 'BridgeError', code: 'THROTTLED', retryAfterMs: 1500, burst: 5, windowMs: 60000,
        }));
        const rebuilt = hydrateEnvelopeError(error);
        expect(rebuilt.name).toBe('BridgeError');
        expect(rebuilt.code).toBe('THROTTLED');
        expect(rebuilt.retryAfterMs).toBe(1500);
        expect(rebuilt.burst).toBe(5);
        expect(rebuilt.windowMs).toBe(60000);
    });

    it('a throttled bridge call reaches the wire with its retry window intact', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }), {
            signThrottle: {
                check: () => ({ allowed: false, retryAfterMs: 2000, burst: 3, windowMs: 60000 }),
            },
        });
        const resp = await host.handle({
            type: 'bridge.signMessage',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM, message: 'hi' },
        });
        expect(resp.ok).toBe(false);
        expect(resp.error.code).toBe('THROTTLED');
        expect(resp.error.retryAfterMs).toBe(2000);
        expect(resp.error.burst).toBe(3);
        expect(resp.error.windowMs).toBe(60000);
    });

    it('translates an internal refusal to its published code, keeping the detail in the message', async () => {
        const host = buildHost(makeVault({ site: connectedSite({ chains: [CHAIN] }) }));
        const resp = await host.handle({
            type: 'bridge.getAddresses',
            request: { origin: ORIGIN, chainId: 'litecoin-regtest' },
        });
        expect(resp.ok).toBe(false);
        expect(resp.error.code).toBe('CHAIN_NOT_SUPPORTED');
        expect(resp.error.message).toMatch(/CHAIN_NOT_PERMITTED/);
    });

    it('refuses a non-string signMessage message before any prompt', async () => {
        const prompt = vi.fn(async () => ({ approved: true, password: 'pw', walletId: 'wallet-1' }));
        const host = new MessageHost({
            vault: makeVault({ site: connectedSite() }), chainRegistry, sdkRegistry: {},
        });
        registerBridgeHandlers(host, { approvals: { ...approvals, signMessage: prompt }, signThrottle: okThrottle });
        for (const message of [{ a: 1 }, 5, null, ['x'], 'Sign in\u2800\u2800 now', 'pay\u202Ebob']) {
            const resp = await host.handle({
                type: 'bridge.signMessage',
                request: { origin: ORIGIN, chainId: CHAIN, address: FROM, message },
            });
            expect(resp.ok).toBe(false);
            expect(resp.error.code).toBe('INVALID_PARAMS');
        }
        expect(prompt).not.toHaveBeenCalled();
    });

    it('reports a rejected approval as USER_REJECTED, not as an error class name', async () => {
        const host = new MessageHost({
            vault: makeVault({ site: connectedSite() }), chainRegistry, sdkRegistry: {},
        });
        registerBridgeHandlers(host, {
            approvals: { ...approvals, signMessage: async () => ({ approved: false }) },
            signThrottle: okThrottle,
        });
        const resp = await host.handle({
            type: 'bridge.signMessage',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM, message: 'hi' },
        });
        expect(resp.ok).toBe(false);
        expect(resp.error.code).toBe('USER_REJECTED');
    });
});

describe('connect answers a ConnectSuccess', () => {
    it('carries ok, Account records, the granted chains, and the permissions', async () => {
        const host = buildHost(makeVault());
        const { result } = await host.handle({
            type: 'bridge.connect',
            request: { origin: ORIGIN, appName: 'dApp', requestedChains: [CHAIN] },
        });

        expect(result.ok).toBe(true);
        expect(typeof result.version).toBe('string');
        // Account RECORDS, not id strings.
        expect(result.accounts).toEqual([{ id: 'acct-primary', name: 'Primary' }]);
        expect(result.chains).toEqual([CHAIN]);
        expect(result.permissions).toEqual({
            chains: [CHAIN],
            accounts: ['acct-primary'],
            canSignMessage: false,
            canSignAction: {},
        });
    });

    it('answers the same shape when it re-uses an existing grant', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.connect',
            request: { origin: ORIGIN, appName: 'dApp' },
        });
        expect(result.ok).toBe(true);
        expect(result.accounts).toEqual([{ id: 'acct-primary', name: 'Primary' }]);
        expect(result.permissions.canSignMessage).toBe(true);
    });
});

describe('the read methods stay BARE ARRAYS', () => {
    it('getAccounts / getAddresses / getSupportedChains / getActiveChains are arrays with no ok flag', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        for (const [type, request] of [
            ['bridge.getAccounts', { origin: ORIGIN }],
            ['bridge.getAddresses', { origin: ORIGIN, chainId: CHAIN }],
            ['bridge.getSupportedChains', { origin: ORIGIN }],
            ['bridge.getActiveChains', { origin: ORIGIN }],
        ]) {
            const resp = await host.handle({ type, request });
            expect(resp.ok, type).toBe(true);
            expect(Array.isArray(resp.result), `${type} returns an array`).toBe(true);
            expect(resp.result.ok, `${type} has no envelope flag`).toBeUndefined();
        }
    });

    it('getBalances answers Balance[], not the wallet-internal { native, tokens }', async () => {
        flowMocks.addressBalances.mockResolvedValue({
            native: { tick: 'BTC', quantity: '150000000', divisibility: 8 },
            tokens: [{ tick: 'PEPECREATURE', quantity: '99', divisibility: 0 }],
        });
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.getBalances',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM },
        });
        expect(result).toEqual([
            {
                asset: 'BTC',
                assetType: 'native',
                divisibility: 8,
                confirmedRaw: '150000000',
                unconfirmedRaw: '0',
                confirmed: '1.5',
                unconfirmed: '0',
            },
            {
                asset: 'PEPECREATURE',
                assetType: 'token',
                divisibility: 0,
                confirmedRaw: '99',
                unconfirmedRaw: '0',
                confirmed: '99',
                unconfirmed: '0',
            },
        ]);
        expect(flowMocks.addressBalances).toHaveBeenCalledWith(expect.objectContaining({ netPending: false }));
    });

    it('publishes the native signed pending figure and keeps token pending at zero', async () => {
        flowMocks.addressBalances.mockResolvedValue({
            native: {
                tick: 'BTC', quantity: '150000000', divisibility: 8,
                pendingOutgoingQuantity: '10000000',
            },
            tokens: [{ tick: 'PEPECREATURE', quantity: '99', divisibility: 0 }],
        });
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.getBalances',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM },
        });
        expect(result[0]).toMatchObject({
            confirmedRaw: '150000000', unconfirmedRaw: '-10000000', unconfirmed: '-0.1',
        });
        expect(result[1]).toMatchObject({ unconfirmedRaw: '0', unconfirmed: '0' });
    });

    it('publishes an incoming native pending figure', async () => {
        flowMocks.addressBalances.mockResolvedValue({
            native: { tick: 'BTC', quantity: '150000000', divisibility: 8, pendingQuantity: '25000000' },
            tokens: [],
        });
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.getBalances',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM },
        });
        expect(result[0]).toMatchObject({ unconfirmedRaw: '25000000', unconfirmed: '0.25' });
    });

    it('refuses a partial balance shape instead of making an unreadable half look empty', async () => {
        flowMocks.addressBalances.mockResolvedValue({
            native: null,
            tokens: [{ tick: 'PEPECREATURE', quantity: '99', divisibility: 0 }],
            unavailable: ['native'],
            unavailableReason: 'balance service unavailable',
        });
        const host = buildHost(makeVault({ site: connectedSite() }));
        const response = await host.handle({
            type: 'bridge.getBalances',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM },
        });
        expect(response).toMatchObject({
            ok: false, error: { code: 'BALANCES_UNAVAILABLE' },
        });
        expect(response.error.message).toMatch(/balance service unavailable/);
    });

    it('omits a native row the explorer could not report rather than inventing a zero', async () => {
        flowMocks.addressBalances.mockResolvedValue({ native: null, tokens: [] });
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.getBalances',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM },
        });
        expect(result).toEqual([]);
    });
});

describe('the signing methods answer their published success shapes', () => {
    it('signMessage returns SignMessageSuccess with the exact bytes signed', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.signMessage',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM, message: 'hello' },
        });
        expect(result).toEqual({
            ok: true, address: FROM, signature: 'sig-1', signatureFormat: 'legacy', signedMessage: 'hello',
        });
    });

    it('signAction returns SignActionSuccess and omits an actionIndex it cannot know', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.signAction',
            request: {
                origin: ORIGIN,
                chainId: CHAIN,
                action: 'SEND',
                params: { fromAddress: FROM, toAddress: 'bcrt1qto', asset: 'BTC', amount: '1' },
            },
        });
        // The indexer assigns the action index after a block carries the tx;
        // this resolves at broadcast, so there is nothing honest to report.
        expect(result).toEqual({ ok: true, txid: 'tx-1', chainId: CHAIN });
        // None of core's internal submit fields leak through.
        expect(result.actionString).toBeUndefined();
        expect(result.encoding).toBeUndefined();
    });

    it('signAction refuses an unsupported kind with an UnsupportedActionResult', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.signAction',
            request: { origin: ORIGIN, chainId: CHAIN, action: 'STAKE', params: {} },
        });
        expect(result.ok).toBe(false);
        expect(result.error).toBe('UNSUPPORTED_ACTION');
        expect(result.supportedActions).toEqual(SIGN_ACTION_ENABLED.slice());
    });

    it('signAction eligibility refusals omit the enabled-action list', async () => {
        const prompt = vi.fn();
        const host = buildHost(makeVault({ site: connectedSite() }), {
            sdkRegistry: { get: () => ({}) },
            approvalHandlers: { ...approvals, signAction: prompt },
        });
        const response = await host.handle({
            type: 'bridge.signAction',
            request: { origin: ORIGIN, chainId: CHAIN, action: 'ISSUE', from: FROM, params: {} },
        });
        expect(response).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_ACTION' } });
        expect(response.error.message).toContain('ISSUE validation is unavailable');
        expect(response.error).not.toHaveProperty('supportedActions');
        expect(prompt).not.toHaveBeenCalled();
    });

    it.each(['COLLECT', 'DELEGATE', 'STAKE', 'UNSTAKE', 'XBRIDGE'])(
        'signAction refuses a BATCH containing %s before generic preparation',
        async (action) => {
            const host = buildHost(makeVault({ site: connectedSite() }));
            const { result } = await host.handle({
                type: 'bridge.signAction',
                request: {
                    origin: ORIGIN,
                    chainId: CHAIN,
                    action: 'BATCH',
                    params: { COMMAND: `SEND|0|x;${action}|1|x` },
                },
            });
            expect(result).toMatchObject({ ok: false, error: 'UNSUPPORTED_ACTION' });
            expect(result.message).toContain(`${action} inside BATCH`);
            expect(result.supportedActions).toEqual(SIGN_ACTION_ENABLED.slice());
        },
    );

    it('signAction refuses a BATCH action nested in SDK-compatible arrays', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.signAction',
            request: {
                origin: ORIGIN,
                chainId: CHAIN,
                action: 'BATCH',
                params: { COMMAND: [['STAKE|1|x']] },
            },
        });
        expect(result).toMatchObject({
            ok: false,
            error: 'UNSUPPORTED_ACTION',
            message: 'this wallet does not sign STAKE inside BATCH',
        });
    });

    it('keeps null BATCH params on the structured invalid-params path', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        const response = await host.handle({
            type: 'bridge.signAction',
            request: { origin: ORIGIN, chainId: CHAIN, action: 'BATCH', params: null },
        });
        expect(response).toMatchObject({
            ok: false,
            error: { code: 'INVALID_PARAMS' },
        });
    });

    it('signPsbt returns SignPsbtSuccess', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.signPsbt',
            request: { origin: ORIGIN, chainId: CHAIN, psbtHex: '70736274', signingPaths: [{ inputIndex: 0, address: FROM }] },
        });
        expect(result).toEqual({ ok: true, signedPsbtHex: 'ab', txHex: 'cd' });
    });

    it('rejects malformed signing results instead of reporting incomplete successes', async () => {
        const vault = makeVault({ site: connectedSite() });

        flowMocks.signMessageFlow.mockResolvedValueOnce({ signature: 'sig-without-format' });
        const message = await buildHost(vault).handle({
            type: 'bridge.signMessage',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM, message: 'hello' },
        });
        expect(message.ok).toBe(false);
        expect(message.error.code).toBe('INTERNAL_ERROR');

        flowMocks.sendToken.mockResolvedValueOnce({});
        const action = await buildHost(vault).handle({
            type: 'bridge.signAction',
            request: {
                origin: ORIGIN,
                chainId: CHAIN,
                action: 'SEND',
                params: { fromAddress: FROM, toAddress: 'bcrt1qto', asset: 'BTC', amount: '1' },
            },
        });
        expect(action.ok).toBe(false);
        expect(action.error.code).toBe('INTERNAL_ERROR');

        flowMocks.signPsbtFlow.mockResolvedValueOnce({});
        const psbt = await buildHost(vault).handle({
            type: 'bridge.signPsbt',
            request: {
                origin: ORIGIN,
                chainId: CHAIN,
                psbtHex: '70736274',
                signingPaths: [{ inputIndex: 0, address: FROM }],
            },
        });
        expect(psbt.ok).toBe(false);
        expect(psbt.error.code).toBe('INTERNAL_ERROR');
    });

    // bridge-spec publishes PsbtSigningPath as { inputIndex, address? |
    // derivationPath? }; the Signer contract wants { inputIndex, path? |
    // addressId? }. The handler owns the translation, and only against
    // addresses/paths the vault holds.
    describe('signPsbt normalizes spec-shaped signingPaths onto the Signer contract', () => {
        it('maps an owned address to its derivation path', async () => {
            const host = buildHost(makeVault({ site: connectedSite() }));
            await host.handle({
                type: 'bridge.signPsbt',
                request: { origin: ORIGIN, chainId: CHAIN, psbtHex: '70736274', signingPaths: [{ inputIndex: 0, address: FROM }] },
            });
            expect(flowMocks.signPsbtFlow.mock.calls[0][0].signingPaths).toEqual([
                { inputIndex: 0, path: "m/84'/1'/0'/0/0", addressId: undefined },
            ]);
        });

        it('maps an owned derivationPath to the same entry, and keeps sighashType', async () => {
            const host = buildHost(makeVault({ site: connectedSite() }));
            await host.handle({
                type: 'bridge.signPsbt',
                request: {
                    origin: ORIGIN, chainId: CHAIN, psbtHex: '70736274',
                    signingPaths: [{ inputIndex: 1, derivationPath: "m/84'/1'/0'/0/0", sighashType: 1 }],
                },
            });
            expect(flowMocks.signPsbtFlow.mock.calls[0][0].signingPaths).toEqual([
                { inputIndex: 1, path: "m/84'/1'/0'/0/0", addressId: undefined, sighashType: 1 },
            ]);
        });

        it('uses the wallet that owns every signing path, not the approval window default', async () => {
            const wrongWalletApprovals = {
                ...approvals,
                signPsbt: async () => ({ approved: true, password: 'pw', walletId: 'wallet-2' }),
            };
            const vault = makeVault({ site: connectedSite() });
            const host = new MessageHost({ vault, chainRegistry, sdkRegistry: {} });
            registerBridgeHandlers(host, { approvals: wrongWalletApprovals, signThrottle: okThrottle });

            const response = await host.handle({
                type: 'bridge.signPsbt',
                request: {
                    origin: ORIGIN,
                    chainId: CHAIN,
                    psbtHex: '70736274',
                    signingPaths: [{ inputIndex: 0, address: FROM }],
                },
            });

            expect(response.ok).toBe(true);
            expect(flowMocks.signPsbtFlow.mock.calls[0][0].walletId).toBe('wallet-1');
        });

        it('signs an add-mode restored address with its account wallet when signerId names a wallet this vault lacks', async () => {
            // An add-mode restore re-mints the wallet id but leaves each
            // address's signerId on the source device's wallet id.
            const vault = makeVault({ site: connectedSite() });
            const [restored] = await vault.addresses.list();
            vault.addresses.list = async () => [{ ...restored, source: 'hd', signerId: 'wallet-on-old-device' }];
            const host = buildHost(vault);

            const message = await host.handle({
                type: 'bridge.signMessage',
                request: { origin: ORIGIN, chainId: CHAIN, address: FROM, message: 'hello' },
            });
            const action = await host.handle({
                type: 'bridge.signAction',
                request: {
                    origin: ORIGIN,
                    chainId: CHAIN,
                    action: 'SEND',
                    params: { fromAddress: FROM, toAddress: 'bcrt1qto', asset: 'BTC', amount: '1' },
                },
            });
            const psbt = await host.handle({
                type: 'bridge.signPsbt',
                request: {
                    origin: ORIGIN,
                    chainId: CHAIN,
                    psbtHex: '70736274',
                    signingPaths: [{ inputIndex: 0, address: FROM }],
                },
            });

            expect(message.ok).toBe(true);
            expect(action.ok).toBe(true);
            expect(psbt.ok).toBe(true);
            expect(flowMocks.signMessageFlow.mock.calls.at(-1)[0]).toMatchObject({ walletId: 'wallet-1', addressType: 'p2wpkh' });
            expect(flowMocks.sendToken.mock.calls.at(-1)[0].walletId).toBe('wallet-1');
            expect(flowMocks.signPsbtFlow.mock.calls.at(-1)[0].walletId).toBe('wallet-1');
        });

        it('refuses signing paths that span wallets', async () => {
            const vault = makeVault({ site: connectedSite({ accounts: [] }) });
            const originalAddresses = await vault.addresses.list();
            vault.addresses.list = async () => [
                ...originalAddresses,
                {
                    id: 'addr-wallet-2',
                    address: 'bcrt1qwallet2',
                    chain: 'bitcoin',
                    network: 'regtest',
                    accountId: 'acct-wallet-2',
                    derivationPath: "m/84'/1'/1'/0/0",
                },
            ];
            const originalAccountGet = vault.accounts.get;
            vault.accounts.get = async (id) => (id === 'acct-wallet-2'
                ? { id, walletId: 'wallet-2' }
                : originalAccountGet(id));
            const host = buildHost(vault);

            const response = await host.handle({
                type: 'bridge.signPsbt',
                request: {
                    origin: ORIGIN,
                    chainId: CHAIN,
                    psbtHex: '70736274',
                    signingPaths: [
                        { inputIndex: 0, address: FROM },
                        { inputIndex: 1, address: 'bcrt1qwallet2' },
                    ],
                },
            });

            expect(response.ok).toBe(false);
            expect(response.error.code).toBe('INVALID_PARAMS');
            expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
        });

        it('refuses an address or a derivationPath the wallet does not own', async () => {
            const host = buildHost(makeVault({ site: connectedSite() }));
            for (const entry of [{ inputIndex: 0, address: 'bcrt1qsomeoneelse' }, { inputIndex: 0, derivationPath: "m/84'/1'/0'/0/7" }]) {
                const resp = await host.handle({
                    type: 'bridge.signPsbt',
                    request: { origin: ORIGIN, chainId: CHAIN, psbtHex: '70736274', signingPaths: [entry] },
                });
                expect(resp.ok).toBe(false);
                // The internal ADDRESS_NOT_FOUND rides the wire as the published
                // ADDRESS_NOT_AUTHORIZED (errorCodes.js), like sign-in's refusal.
                expect(resp.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
            }
            expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
        });

        // Wallet ownership is weaker than the connect grant: signPsbt cannot
        // check only the former, so a site granted acct-primary could name any
        // vault address on the chain and get it signed behind the prompt.
        it('refuses an owned address whose account is outside the site grant', async () => {
            const host = buildHost(makeVault({ site: connectedSite({ accounts: ['acct-second'] }) }));
            for (const entry of [{ inputIndex: 0, address: FROM }, { inputIndex: 0, derivationPath: "m/84'/1'/0'/0/0" }]) {
                const resp = await host.handle({
                    type: 'bridge.signPsbt',
                    request: { origin: ORIGIN, chainId: CHAIN, psbtHex: '70736274', signingPaths: [entry] },
                });
                expect(resp.ok).toBe(false);
                // ADDRESS_NOT_PERMITTED rides the wire as ADDRESS_NOT_AUTHORIZED,
                // the same published code getBalances gives an out-of-scope address.
                expect(resp.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
            }
            expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
        });

        it('keeps the §43.3 empty-accounts wildcard signing', async () => {
            const host = buildHost(makeVault({ site: connectedSite({ accounts: [] }) }));
            const { result } = await host.handle({
                type: 'bridge.signPsbt',
                request: { origin: ORIGIN, chainId: CHAIN, psbtHex: '70736274', signingPaths: [{ inputIndex: 0, address: FROM }] },
            });
            expect(result.ok).toBe(true);
            expect(flowMocks.signPsbtFlow).toHaveBeenCalledTimes(1);
        });

        it('rejects a malformed entry before prompting the user', async () => {
            const host = buildHost(makeVault({ site: connectedSite() }));
            for (const bad of [[], [{ inputIndex: 0 }], [{ inputIndex: 0, address: FROM, derivationPath: 'm/0' }], [{ inputIndex: -1, address: FROM }]]) {
                const resp = await host.handle({
                    type: 'bridge.signPsbt',
                    request: { origin: ORIGIN, chainId: CHAIN, psbtHex: '70736274', signingPaths: bad },
                });
                expect(resp.ok).toBe(false);
                expect(resp.error.code).toBe('INVALID_PARAMS');
            }
        });
    });

    it('signIn returns SignInSuccess', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.signIn',
            request: { origin: ORIGIN, chainId: CHAIN, appId: 'example.com' },
        });
        expect(result.ok).toBe(true);
        expect(result.address).toBe(FROM);
        expect(result.chainId).toBe(CHAIN);
        expect(result.signature).toBe('sig-1');
        expect(typeof result.challenge).toBe('string');
        expect(result.challengeParts.origin).toBe(ORIGIN);
    });

    it('coSign reports a policy refusal as ok:true / approved:false, not as an error', async () => {
        // chainId + daemonDerivationPath must resolve to an address the
        // connected site's account grant covers (addr-1 / acct-primary
        // above), or the new connect-time account-scope gate refuses the
        // request before this test's envelope-shape assertion ever runs.
        flowMocks.findCoSignerAccountByAddress.mockResolvedValue({
            id: 'cosigner-1', aggregateAddress: 'bcrt1pagg', name: 'Policy signer',
            walletId: 'wallet-1', chainId: CHAIN,
            daemonDerivationPath: "m/84'/1'/0'/0/0", daemonPubkey: '02aa',
        });
        flowMocks.passiveCoSignForAccount.mockResolvedValue({
            approved: false, reason: 'ACCOUNT_DISABLED', detail: { accountId: 'cosigner-1' },
        });
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.coSign',
            request: {
                origin: ORIGIN, chainId: CHAIN, aggregateAddress: 'bcrt1pagg',
                psbtHex: '70736274', agentPublicNonce: '02ff',
            },
        });
        expect(result.ok).toBe(true);
        expect(result.approved).toBe(false);
        expect(result.reason).toBe('ACCOUNT_DISABLED');
    });

    it('coSign accepts a complete approved signature outcome', async () => {
        flowMocks.findCoSignerAccountByAddress.mockResolvedValue({
            id: 'cosigner-1', aggregateAddress: 'bcrt1pagg', name: 'Policy signer',
            walletId: 'wallet-1', chainId: CHAIN,
            daemonDerivationPath: "m/84'/1'/0'/0/0", daemonPubkey: '02aa',
        });
        flowMocks.passiveCoSignForAccount.mockResolvedValue({
            approved: true,
            signatures: [{ index: 0, publicNonce: 'aa', sig: 'bb', msg: 'cc' }],
            action: 'SEND',
        });
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.coSign',
            request: {
                origin: ORIGIN, chainId: CHAIN, aggregateAddress: 'bcrt1pagg',
                psbtHex: '70736274', agentPublicNonce: '02ff',
            },
        });
        expect(result).toMatchObject({
            ok: true,
            approved: true,
            signatures: [{ index: 0, sig: 'bb' }],
        });
    });

    it('coSign rejects a malformed core outcome instead of inventing a policy refusal', async () => {
        flowMocks.findCoSignerAccountByAddress.mockResolvedValue({
            id: 'cosigner-1', aggregateAddress: 'bcrt1pagg', name: 'Policy signer',
            walletId: 'wallet-1', chainId: CHAIN,
            daemonDerivationPath: "m/84'/1'/0'/0/0", daemonPubkey: '02aa',
        });
        flowMocks.passiveCoSignForAccount.mockResolvedValue(undefined);
        const host = buildHost(makeVault({ site: connectedSite() }));
        const response = await host.handle({
            type: 'bridge.coSign',
            request: {
                origin: ORIGIN, chainId: CHAIN, aggregateAddress: 'bcrt1pagg',
                psbtHex: '70736274', agentPublicNonce: '02ff',
            },
        });
        expect(response.ok).toBe(false);
        expect(response.error.code).toBe('INTERNAL_ERROR');
    });
});

describe('parallel entries are SignActionResults', () => {
    it('each slot carries ok plus a published error code', async () => {
        const host = buildHost(makeVault({ site: connectedSite() }));
        const { result } = await host.handle({
            type: 'bridge.parallel',
            request: {
                origin: ORIGIN,
                actions: [
                    { chainId: CHAIN, action: 'SEND', params: { fromAddress: FROM, toAddress: 'bcrt1qto', asset: 'BTC', amount: '1' } },
                    { chainId: CHAIN, action: 'STAKE', params: {} },
                    { chainId: 'litecoin-regtest', action: 'SEND', params: { fromAddress: FROM } },
                ],
            },
        });
        expect(result[0]).toEqual({ ok: true, txid: 'tx-1', chainId: CHAIN });
        expect(result[1].ok).toBe(false);
        expect(result[1].error).toBe('UNSUPPORTED_ACTION');
        expect(result[2].ok).toBe(false);
        expect(isBridgeErrorCode(result[2].error)).toBe(true);
        for (const entry of result) {
            if (entry.ok === false) expect(isBridgeErrorCode(entry.error)).toBe(true);
        }
    });
});

describe('the page shim splits result-union methods from bare-array reads', () => {
    it('imports nothing, because a classic-script injection cannot load a chunk', () => {
        // A static import here bundles into a real `import` of a shared chunk.
        // The content script injects this file with a plain `<script src>` tag,
        // and the chunk is not in web_accessible_resources, so the provider
        // would never install and `window.xchain` would never appear.
        expect(providerSource).not.toMatch(/^\s*import\s/m);
    });

    it('keeps its local BRIDGE_ERROR_CODES copy identical to the published list', () => {
        const inline = providerSource
            .split('const BRIDGE_ERROR_CODES = [')[1]
            .split('];')[0];
        const codes = [...inline.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
        expect(codes).toEqual([...BRIDGE_ERROR_CODES]);
    });

    it('resolves a refusal for every method bridge-spec gives a result union', () => {
        for (const method of ['connect', 'signMessage', 'signAction', 'signPsbt', 'coSign', 'signIn']) {
            expect(
                new RegExp(`${method}\\([^)]*\\)\\s*\\{\\s*return sendResult\\(`).test(providerSource),
                `${method} resolves a BridgeErrorResult instead of rejecting`,
            ).toBe(true);
        }
    });

    it('leaves the five read methods and disconnect rejecting, as their bare-array types require', () => {
        for (const method of [
            'disconnect', 'getAccounts', 'getAddresses', 'getBalances',
            'getSupportedChains', 'getActiveChains',
        ]) {
            expect(
                new RegExp(`${method}\\([^)]*\\)\\s*\\{\\s*return send\\(`).test(providerSource),
                `${method} keeps rejecting`,
            ).toBe(true);
        }
    });
});

// Sign-in signs as an address the approval window picks from a list the
// background built out of the site's grant. The window's answer is untrusted,
// so the handler re-checks it; these cases drive the real handler with the
// exact result shape SignApproval resolves.
describe('bridge.signIn offers and enforces the site grant', () => {
    const LTC = 'litecoin-regtest';
    const SECOND = 'bcrt1qsecondwallet';
    const OUTSIDE = 'bcrt1qoutsidegrant';
    const LTC_ADDR = 'rltc1qlitecoinaddr';
    const scopedRegistry = {
        ...chainRegistry,
        get: (id) => (id === LTC
            ? { ...DESCRIPTORS[CHAIN], id: LTC, coin: 'litecoin', displayName: 'Litecoin Regtest' }
            : DESCRIPTORS[id] ?? null),
        chainIdFor: (coin, network) => (network !== 'regtest' ? null
            : coin === 'bitcoin' ? CHAIN : coin === 'litecoin' ? LTC : null),
    };
    const ADDRS = [
        { id: 'addr-1', address: FROM, addressType: 'p2wpkh', chain: 'bitcoin', network: 'regtest', accountId: 'acct-primary', derivationPath: "m/84'/1'/0'/0/0" },
        { id: 'addr-2', address: SECOND, addressType: 'p2wpkh', chain: 'bitcoin', network: 'regtest', accountId: 'acct-other-wallet', derivationPath: "m/84'/1'/0'/0/1" },
        { id: 'addr-3', address: OUTSIDE, chain: 'bitcoin', network: 'regtest', accountId: 'acct-second', derivationPath: "m/84'/1'/1'/0/0" },
        { id: 'addr-4', address: LTC_ADDR, chain: 'litecoin', network: 'regtest', accountId: 'acct-primary', derivationPath: "m/84'/1'/0'/0/0" },
    ];
    const scopedVault = (permissions) => {
        const vault = makeVault({ site: connectedSite(permissions) });
        vault.addresses.list = async () => ADDRS.slice();
        const accounts = [...ACCOUNTS, { id: 'acct-other-wallet', name: 'Other', walletId: 'wallet-2' }];
        vault.accounts.get = async (id) => accounts.find((a) => a.id === id) ?? null;
        vault.wallets.list = async () => [{ id: 'wallet-1' }, { id: 'wallet-2' }];
        return vault;
    };
    // What SignApproval resolves: walletId defaults to the FIRST wallet, the
    // picked candidate supplies address + chainId.
    const pickFrom = (pick) => vi.fn(async (req) => {
        const c = pick(req.payload.addresses);
        return { approved: true, walletId: 'wallet-1', password: 'pw', ...(c ? { address: c.address, chainId: c.chainId } : {}) };
    });
    const signInHost = (vault, signIn) => {
        const host = new MessageHost({ vault, chainRegistry: scopedRegistry, sdkRegistry: {} });
        registerBridgeHandlers(host, { approvals: { ...approvals, signIn }, signThrottle: okThrottle });
        return host;
    };
    const call = (host, request) => host.handle({
        type: 'bridge.signIn', request: { origin: ORIGIN, appId: 'example.com', ...request },
    });

    it('a spec-shaped request (no chainId) signs as the picked, granted address', async () => {
        const signIn = pickFrom((list) => list[0]);
        const host = signInHost(scopedVault({ chains: [], accounts: ['acct-primary', 'acct-other-wallet'] }), signIn);
        const { result } = await call(host, {});
        expect(result.ok).toBe(true);
        expect(result.address).toBe(FROM);
        expect(result.chainId).toBe(CHAIN);
        expect(result.challengeParts.address).toBe(FROM);
        const offered = signIn.mock.calls[0][0].payload.addresses;
        expect(offered).toEqual([
            { address: FROM, chainId: CHAIN },
            { address: SECOND, chainId: CHAIN },
            { address: LTC_ADDR, chainId: LTC },
        ]);
    });

    it('the result shape without an address, as the window resolved it before the picker, signs nothing', async () => {
        const signIn = pickFrom(() => null);
        const host = signInHost(scopedVault({ chains: [], accounts: [] }), signIn);
        const resp = await call(host, {});
        expect(resp.ok).toBe(false);
        expect(resp.error.message).toMatch(/NO_CREDENTIALS/);
        expect(flowMocks.signSignInChallengeFlow).not.toHaveBeenCalled();
    });

    it('an address outside the account grant is refused even when the window returns it', async () => {
        const signIn = vi.fn(async () => ({ approved: true, walletId: 'wallet-1', password: 'pw', address: OUTSIDE, chainId: CHAIN }));
        const host = signInHost(scopedVault({ chains: [], accounts: ['acct-primary'] }), signIn);
        const resp = await call(host, {});
        expect(resp.ok).toBe(false);
        expect(resp.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
        expect(signIn.mock.calls[0][0].payload.addresses.map((c) => c.address)).not.toContain(OUTSIDE);
        expect(flowMocks.signSignInChallengeFlow).not.toHaveBeenCalled();
    });

    it('a chain the site was not granted is never offered, and is refused if returned', async () => {
        const signIn = vi.fn(async () => ({ approved: true, walletId: 'wallet-1', password: 'pw', address: LTC_ADDR, chainId: LTC }));
        const host = signInHost(scopedVault({ chains: [CHAIN], accounts: [] }), signIn);
        const resp = await call(host, {});
        expect(resp.ok).toBe(false);
        expect(resp.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
        expect(signIn.mock.calls[0][0].payload.addresses.map((c) => c.chainId)).toEqual([CHAIN, CHAIN, CHAIN]);
        expect(flowMocks.signSignInChallengeFlow).not.toHaveBeenCalled();
    });

    it('an address from a second wallet signs with that wallet, not the window default', async () => {
        const signIn = pickFrom((list) => list.find((c) => c.address === SECOND));
        const host = signInHost(scopedVault({ chains: [], accounts: [] }), signIn);
        const { result } = await call(host, {});
        expect(result.ok).toBe(true);
        expect(flowMocks.signSignInChallengeFlow.mock.calls[0][0]).toMatchObject({
            walletId: 'wallet-2', addressType: 'p2wpkh',
        });
    });

    it('a site with no address in its grant is refused before the user is prompted', async () => {
        const signIn = pickFrom((list) => list[0]);
        const host = signInHost(scopedVault({ chains: ['dogecoin-regtest'], accounts: [] }), signIn);
        const resp = await call(host, {});
        expect(resp.ok).toBe(false);
        expect(resp.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
        expect(signIn).not.toHaveBeenCalled();
    });

    it('the request chains list narrows what is offered', async () => {
        const signIn = pickFrom((list) => list[0]);
        const host = signInHost(scopedVault({ chains: [], accounts: [] }), signIn);
        const { result } = await call(host, { chains: ['litecoin'] });
        expect(result.ok).toBe(true);
        expect(signIn.mock.calls[0][0].payload.addresses).toEqual([{ address: LTC_ADDR, chainId: LTC }]);
        expect(result.address).toBe(LTC_ADDR);
    });

    it('the request chains list accepts exact chain ids', async () => {
        const signIn = pickFrom((list) => list[0]);
        const testnetId = 'bitcoin-testnet';
        const testnetAddress = 'tb1qtestnetaddress';
        const registry = {
            ...scopedRegistry,
            get: (id) => (id === testnetId
                ? { ...DESCRIPTORS[CHAIN], id, networkKind: 'testnet' }
                : scopedRegistry.get(id)),
            chainIdFor: (coin, network) => (coin === 'bitcoin' && network === 'testnet'
                ? testnetId
                : scopedRegistry.chainIdFor(coin, network)),
        };
        const vault = scopedVault({ chains: [], accounts: [] });
        vault.addresses.list = async () => [...ADDRS, {
            ...ADDRS[0], id: 'addr-testnet', address: testnetAddress, network: 'testnet',
        }];
        const host = new MessageHost({ vault, chainRegistry: registry, sdkRegistry: {} });
        registerBridgeHandlers(host, { approvals: { ...approvals, signIn }, signThrottle: okThrottle });
        const { result } = await call(host, { chains: [testnetId] });
        expect(result).toMatchObject({ ok: true, address: testnetAddress, chainId: testnetId });
        expect(signIn.mock.calls[0][0].payload.addresses).toEqual([
            { address: testnetAddress, chainId: testnetId },
        ]);
    });

    it('runs the published login example through the real handler', async () => {
        const params = walletRequests.methods.login.example.params;
        const testnetId = 'bitcoin-testnet';
        const testnetAddress = 'tb1qpublishedexample';
        const registry = {
            ...scopedRegistry,
            get: (id) => (id === testnetId
                ? { ...DESCRIPTORS[CHAIN], id, networkKind: 'testnet' }
                : scopedRegistry.get(id)),
            chainIdFor: (coin, network) => (coin === 'bitcoin' && network === 'testnet'
                ? testnetId
                : scopedRegistry.chainIdFor(coin, network)),
        };
        const vault = scopedVault({ chains: [], accounts: [] });
        vault.addresses.list = async () => [...ADDRS, {
            ...ADDRS[0], id: 'addr-published', address: testnetAddress, network: 'testnet',
        }];
        const signIn = pickFrom((list) => list[0]);
        const host = new MessageHost({ vault, chainRegistry: registry, sdkRegistry: {} });
        registerBridgeHandlers(host, { approvals: { ...approvals, signIn }, signThrottle: okThrottle });
        const { result } = await host.handle({
            type: 'bridge.login', request: { origin: ORIGIN, ...params },
        });
        expect(result).toMatchObject({ ok: true, address: testnetAddress, chainId: testnetId });
        expect(signIn.mock.calls[0][0].payload.addresses).toEqual([
            { address: testnetAddress, chainId: testnetId },
        ]);
    });

    it('keeps bundled chain ids distinct from coin family names', () => {
        const coins = new Set(BUNDLED_DESCRIPTORS.map((descriptor) => descriptor.coin));
        expect(BUNDLED_DESCRIPTORS.filter((descriptor) => coins.has(descriptor.id))).toEqual([]);
    });

    it('the request chainId narrows what is offered and reaches the approval', async () => {
        const signIn = pickFrom((list) => list[0]);
        const host = signInHost(scopedVault({ chains: [], accounts: [] }), signIn);
        const { result } = await call(host, { chainId: LTC });
        expect(result).toMatchObject({ ok: true, address: LTC_ADDR, chainId: LTC });
        expect(signIn.mock.calls[0][0]).toMatchObject({
            chainId: LTC,
            payload: { addresses: [{ address: LTC_ADDR, chainId: LTC }] },
        });

        const unmatched = await call(host, { chainId: 'dogecoin-regtest' });
        expect(unmatched).toMatchObject({ ok: false, error: { code: 'ADDRESS_NOT_AUTHORIZED' } });
        expect(signIn).toHaveBeenCalledTimes(1);
    });
});

describe('sign-in-created grants never widen an empty account scope', () => {
    const IMPORTED = 'bcrt1qimported';
    const importedRecord = {
        id: 'imported-1', address: IMPORTED, addressType: 'p2wpkh',
        chain: 'bitcoin', network: 'regtest', accountId: null,
        derivationPath: null, source: 'imported-wif',
    };
    const importedVault = ({ site = null, accounts = ACCOUNTS, includeAccount = false } = {}) => {
        const vault = makeVault({ site });
        vault.addresses.list = async () => [
            ...(includeAccount ? [{
                id: 'addr-1', address: FROM, addressType: 'p2wpkh',
                chain: 'bitcoin', network: 'regtest', accountId: 'acct-primary',
                derivationPath: "m/84'/1'/0'/0/0", source: 'hd',
            }] : []),
            importedRecord,
        ];
        vault.accounts.list = async () => accounts.slice();
        vault.wallets.list = async () => [{
            id: 'wallet-1', importedKeys: [{ addressId: importedRecord.id }],
        }];
        return vault;
    };
    const pickImported = vi.fn(async () => ({
        approved: true, password: 'pw', walletId: 'wallet-1', address: IMPORTED,
    }));

    it('does not offer an imported address before connect in a mixed vault', async () => {
        const vault = importedVault();
        const host = buildHost(vault, { approvalHandlers: { ...approvals, signIn: pickImported } });
        const response = await host.handle({
            type: 'bridge.signIn', request: { origin: ORIGIN, appId: 'example.com' },
        });

        expect(response.ok).toBe(false);
        expect(response.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
        expect(pickImported).not.toHaveBeenCalled();
        expect(await vault.connectedSites.list()).toEqual([]);
    });

    it('denies account reads and signing through a legacy poisoned grant', async () => {
        const site = connectedSite({ accounts: [], addresses: [IMPORTED] });
        const vault = importedVault({ site, includeAccount: true });
        const host = buildHost(vault);

        const accounts = await host.handle({ type: 'bridge.getAccounts', request: { origin: ORIGIN } });
        const addresses = await host.handle({
            type: 'bridge.getAddresses', request: { origin: ORIGIN, chainId: CHAIN },
        });
        const signing = await host.handle({
            type: 'bridge.signMessage',
            request: { origin: ORIGIN, chainId: CHAIN, address: FROM, message: 'no' },
        });

        expect(accounts.result).toEqual([]);
        expect(addresses.result).toEqual([]);
        expect(signing.ok).toBe(false);
        expect(signing.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
        expect(flowMocks.signMessageFlow).not.toHaveBeenCalled();
    });

    it('refuses reconnecting a legacy poisoned grant', async () => {
        const site = connectedSite({ accounts: [], addresses: [IMPORTED] });
        const vault = importedVault({ site, includeAccount: true });
        const host = buildHost(vault);

        const response = await host.handle({
            type: 'bridge.connect',
            request: { origin: ORIGIN, appName: 'Example' },
        });

        expect(response.ok).toBe(false);
        expect(response.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
    });

    it('refuses PSBT signing through a legacy poisoned grant', async () => {
        const site = connectedSite({ accounts: [], addresses: [IMPORTED] });
        const vault = importedVault({ site, includeAccount: true });
        const host = buildHost(vault);

        const response = await host.handle({
            type: 'bridge.signPsbt',
            request: {
                origin: ORIGIN,
                chainId: CHAIN,
                psbtHex: '70736274',
                signingPaths: [{ inputIndex: 0, address: FROM }],
            },
        });

        expect(response.ok).toBe(false);
        expect(response.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
        expect(flowMocks.signPsbtFlow).not.toHaveBeenCalled();
    });

    it('keeps sign-in-first available to imported-only vaults', async () => {
        const vault = importedVault({ accounts: [] });
        const host = buildHost(vault, { approvalHandlers: { ...approvals, signIn: pickImported } });
        const response = await host.handle({
            type: 'bridge.signIn', request: { origin: ORIGIN, appId: 'example.com' },
        });

        expect(response.result.ok).toBe(true);
        const [site] = await vault.connectedSites.list();
        expect(site.permissions.accounts).toEqual([]);
        expect(site.permissions.addresses).toEqual([IMPORTED]);
    });

    it('refuses the write when an account appears while approval is open', async () => {
        const vault = importedVault({ accounts: [] });
        let reads = 0;
        vault.accounts.list = async () => (++reads < 3 ? [] : ACCOUNTS.slice());
        const host = buildHost(vault, { approvalHandlers: { ...approvals, signIn: pickImported } });
        const response = await host.handle({
            type: 'bridge.signIn', request: { origin: ORIGIN, appId: 'example.com' },
        });

        expect(response.ok).toBe(false);
        expect(response.error.code).toBe('ADDRESS_NOT_AUTHORIZED');
        expect(await vault.connectedSites.list()).toEqual([]);
    });
});
