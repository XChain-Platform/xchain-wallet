// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { callCoreFlowMock } = vi.hoisted(() => ({ callCoreFlowMock: vi.fn() }));

vi.mock('../../../../packages/extension/src/background/lazyCoreFlows.js', () => ({
    callCoreFlow: callCoreFlowMock,
}));

import { createBackgroundHost } from '../../../../packages/extension/src/background/createBackgroundHost.js';

const CHAIN = {
    id: 'bitcoin-regtest', coin: 'bitcoin', networkKind: 'regtest',
    defaultAddressType: 'p2wpkh', addressTypes: ['p2wpkh'], nativeTicker: 'BTC',
};
const PATH = "m/84'/1'/0'/0/0";
const row = (id, source, address, over = {}) => ({
    schemaVersion: 4, id, accountId: 'acct-1', chain: 'bitcoin', network: 'regtest',
    source, addressType: 'p2wpkh', derivationPath: PATH, address,
    publicKey: `pub-${id}`, signerId: source === 'hd' ? null : 'signer-1',
    label: id, pinned: false, hidden: false, role: 'receive',
    createdAt: '2026-01-01T00:00:00.000Z', ...over,
});
const ROWS = [
    row('device', 'trezor', 'device-address'),
    row('software', 'hd', 'software-address'),
    row('watch', 'watch-only', 'watch-address', { accountId: null, signerId: null }),
];

function collection(records) {
    return {
        get: async (id) => records.find((record) => record.id === id) ?? null,
        list: async () => records,
    };
}

function registry() {
    return {
        get: (id) => (id === CHAIN.id ? CHAIN : null),
        has: (id) => id === CHAIN.id,
        descriptorFor: (id) => (id === CHAIN.id ? CHAIN : null),
        byNetworkKind: (kind) => (kind === 'regtest' ? [CHAIN] : []),
        chainIdFor: (coin, network) => (
            coin === CHAIN.coin && network === CHAIN.networkKind ? CHAIN.id : null
        ),
        supportedChains: () => [CHAIN],
    };
}

function makeHost() {
    const softwareSigner = {
        id: 'w1', kind: 'software',
        exportWifForPath: vi.fn(() => 'wif'),
        exportWifForAddressId: vi.fn(() => 'wif'),
    };
    const signerGet = vi.fn(() => softwareSigner);
    const vault = {
        wallets: collection([{ id: 'w1', importedKeys: [] }]),
        accounts: collection([{ id: 'acct-1', walletId: 'w1' }]),
        addresses: collection(ROWS),
        signers: collection([]),
        settings: {
            get: async () => ({
                activeNetwork: 'regtest', fees: {},
                ads: { enabled: false, perChain: {} },
                privacy: { changeAddressRotation: false },
            }),
        },
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: registry(),
        sdkRegistry: {
            get: () => ({ encoder: { getUTXOs: vi.fn(async () => []) } }),
        },
        signerPool: { get: signerGet, has: () => true },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return { host, signerGet, softwareSigner };
}

function from(record, source = record.source) {
    return {
        address: record.address,
        publicKey: record.publicKey,
        derivationPath: record.derivationPath,
        source,
    };
}

beforeEach(() => {
    callCoreFlowMock.mockReset();
});

describe('compose source resolution', () => {
    it.each([
        ['from.id', (request) => { request.from.id = 'device'; }],
        ['request.addressId', (request) => { request.addressId = 'device'; }],
        ['address string', () => {}],
    ])('uses the stored device record selected by %s', async (_label, identify) => {
        let composed;
        callCoreFlowMock.mockImplementation(async (name, args) => {
            if (name !== 'composeActionForConfirm') throw new Error(`unexpected flow ${name}`);
            [composed] = args;
            return { psbtHex: 'psbt' };
        });
        const request = {
            walletId: 'w1', chainId: CHAIN.id,
            from: from(ROWS[0], 'hd'),
            actionData: { action: 'BROADCAST', params: { VERSION: '0', TEXT: 'hi' } },
        };
        identify(request);

        const { host } = makeHost();
        const result = await host.handle({ type: 'action.composeForConfirm', request });

        expect(result.ok, JSON.stringify(result.error ?? {})).toBe(true);
        expect(composed.encoderOpts.attachPrevTx).toBe(true);
        expect(composed.signer).toMatchObject({ id: 'device', source: 'trezor' });
    });

    it('keeps a stored software source unhardened without an id', async () => {
        let composed;
        callCoreFlowMock.mockImplementation(async (_name, args) => {
            [composed] = args;
            return { psbtHex: 'psbt' };
        });
        const { host } = makeHost();
        const result = await host.handle({
            type: 'action.composeForConfirm',
            request: {
                walletId: 'w1', chainId: CHAIN.id, from: from(ROWS[1], undefined),
                actionData: { action: 'BROADCAST', params: { VERSION: '0', TEXT: 'hi' } },
            },
        });

        expect(result.ok, JSON.stringify(result.error ?? {})).toBe(true);
        expect(composed.encoderOpts.attachPrevTx).toBeUndefined();
        expect(composed.signer).toMatchObject({ id: 'software', source: 'hd' });
    });
});

describe('message compose signer routing', () => {
    it('hands no pooled signer to message compose for a stored watch-only source', async () => {
        let buildOpts;
        callCoreFlowMock.mockImplementation(async (name, args) => {
            if (name !== 'buildMessageParams') throw new Error(`unexpected flow ${name}`);
            [buildOpts] = args;
            throw new Error('stop after signer routing');
        });
        const request = {
            walletId: 'w1', chainId: CHAIN.id,
            from: { ...from(ROWS[2], undefined), addressId: 'watch' },
            destination: 'destination', message: 'hello', method: 2,
        };
        const { host, signerGet, softwareSigner } = makeHost();
        const result = await host.handle({ type: 'action.message.composeForConfirm', request });

        expect(result).toMatchObject({ ok: false, error: { message: 'stop after signer routing' } });
        expect(buildOpts.signer).toBeUndefined();
        expect(signerGet).not.toHaveBeenCalled();
        expect(softwareSigner.exportWifForPath).not.toHaveBeenCalled();
    });

    it('still hands the pooled signer to message compose for a stored software source', async () => {
        let buildOpts;
        callCoreFlowMock.mockImplementation(async (_name, args) => {
            [buildOpts] = args;
            throw new Error('stop after signer routing');
        });
        const request = {
            walletId: 'w1', chainId: CHAIN.id,
            from: { ...from(ROWS[1], undefined), addressId: 'software' },
            destination: 'destination', message: 'hello', method: 2,
        };
        const { host, signerGet, softwareSigner } = makeHost();
        const result = await host.handle({ type: 'action.message.composeForConfirm', request });

        expect(result.ok).toBe(false);
        expect(buildOpts.signer).toBe(softwareSigner);
        expect(signerGet).toHaveBeenCalledWith('w1');
    });
});
