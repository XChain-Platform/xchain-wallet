// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';

const routeStubs = vi.hoisted(() => ({
    discard: vi.fn(),
    file: vi.fn(),
    list: vi.fn(),
    publish: vi.fn(),
}));

vi.mock('@xchain-wallet/core/flows/fileMultipartRoutes.js', () => ({
    handleDiscardPendingFileUpload: routeStubs.discard,
    handleFileMultipart: routeStubs.file,
    handleListPendingFileUploads: routeStubs.list,
}));

vi.mock('@xchain-wallet/core/flows/publishMultipartFile.js', () => ({
    publishMultipartFile: routeStubs.publish,
}));

const { createBackgroundHost } = await import(
    '../../../packages/extension/src/background/createBackgroundHost.js'
);

const signer = { kind: 'software' };
const sdk = { waitForAction: vi.fn() };
const chainRegistry = { get: () => ({ id: 'bitcoin-regtest' }), list: () => [] };
const pendingFileUploads = {};
const vault = {
    pendingFileUploads,
    settings: { get: async () => ({}) },
    wallets: { list: async () => [] },
};

function makeHost(overrides = {}) {
    return createBackgroundHost({
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        broadcastQueueStorage: null,
        chainRegistry,
        getDiagnosticContext: () => ({}),
        logConsoleStorage: null,
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => signer },
        signThrottleStorage: null,
        vault,
        ...overrides,
    });
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe('the multi-part file action host route', () => {
    it('injects the flow, signer, registries, vault and failure hook', async () => {
        const request = { walletId: 'w1', chainId: 'bitcoin-regtest' };
        routeStubs.file.mockResolvedValue({ fileId: 42 });

        const response = await makeHost().handle({ type: 'action.fileMultipart', request });

        expect(response).toEqual({ ok: true, result: { fileId: 42 } });
        expect(routeStubs.file).toHaveBeenCalledOnce();
        const [received, deps] = routeStubs.file.mock.calls[0];
        expect(received).toBe(request);
        expect(deps).toMatchObject({
            chainRegistry, publishMultipartFile: routeStubs.publish, signer, vault,
        });
        expect(deps.sdkRegistry.get(request.chainId)).toBe(sdk);
        expect(typeof deps.onBroadcastFailure).toBe('function');
        // The route drops renderer sizes, so the host must bind the estimators
        // or every multi-part quote fails before the encoder is called.
        const sizes = deps.multipartSizesFor({ id: 'bitcoin-regtest', coin: 'bitcoin' });
        expect(typeof sizes.envelopePairVbytes).toBe('function');
        expect(typeof sizes.standardPairBytes).toBe('function');
    });
});

describe('the coins a multi-part upload must leave alone', () => {
    const heldCoinsOf = async (pendingTxs) => {
        routeStubs.file.mockResolvedValue({ fileId: 42 });
        await makeHost({
            chainRegistry: { ...chainRegistry, chainIdFor: () => 'bitcoin-regtest' },
            vault: { ...vault, pendingTxs },
        }).handle({
            type: 'action.fileMultipart', request: { walletId: 'w1', chainId: 'bitcoin-regtest' },
        });
        return routeStubs.file.mock.calls[0][1].heldCoins;
    };

    it('names the coins of a payment still waiting to go out', async () => {
        const txid = 'ab'.repeat(32);
        // One input spending output 3 of that transaction, one empty output.
        const txHex = `0200000001${txid}0300000000ffffffff0100000000000000000000000000`;
        const record = { id: 'p1', walletId: 'w1', status: 'queued', txHex };
        const heldCoins = await heldCoinsOf({ findBy: async (_field, value) => (value === 'queued' ? [record] : []) });
        await expect(heldCoins()).resolves.toContainEqual(expect.objectContaining({ txid, vout: 3 }));
    });

    it('answers nothing when the waiting payments cannot be read', async () => {
        const heldCoins = await heldCoinsOf({ findBy: async () => { throw new Error('unreadable'); } });
        await expect(heldCoins()).rejects.toThrow();
    });
});

describe('the pending file upload list host route', () => {
    it('passes the request and vault to the core handler', async () => {
        const request = { walletId: 'w1' };
        routeStubs.list.mockResolvedValue({ uploads: [] });

        const response = await makeHost().handle({
            type: 'pendingFileUploads.listForWallet', request,
        });

        expect(response).toEqual({ ok: true, result: { uploads: [] } });
        expect(routeStubs.list).toHaveBeenCalledWith(request, { vault });
    });
});

describe('the pending file upload discard host route', () => {
    it('passes the request and vault to the core handler', async () => {
        const request = { walletId: 'w1', id: 'upload-1' };
        routeStubs.discard.mockResolvedValue({ removed: true, paidTransactions: 3 });

        const response = await makeHost().handle({
            type: 'pendingFileUploads.discard', request,
        });

        expect(response.result).toEqual({ removed: true, paidTransactions: 3 });
        expect(routeStubs.discard).toHaveBeenCalledWith(request, { vault });
    });
});
