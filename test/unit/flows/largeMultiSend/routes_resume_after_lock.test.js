// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultRegistry } from '../../../../packages/core/src/registry/index.js';
import { createJobStore } from '../../../../packages/core/src/flows/largeMultiSend/jobStore.js';
import {
    handleLargeMultiSendResume,
    handleLargeMultiSendStatus,
} from '../../../../packages/core/src/flows/largeMultiSend/routes.js';

const WALLET = 'wallet-1';
const TXID = 'ab'.repeat(32);
const POLL_MS = 15_000;
const SOURCE = Object.freeze({
    id: 'address-1',
    accountId: 'account-1',
    address: 'nZlargeMultiSendSource',
    publicKey: `02${'11'.repeat(32)}`,
    derivationPath: "m/44'/1'/0'/0/0",
});

// One vault handle per unlock over the same stored records.
function openVault(disk) {
    let open = true;
    const guard = () => { if (!open) throw new Error('Vault is closed (masterKey cleared)'); };
    return {
        get isOpen() { return open; },
        close() { open = false; },
        pendingTxs: {
            get: vi.fn(async (id) => { guard(); return structuredClone(disk.get(id) ?? null); }),
            list: vi.fn(async () => {
                guard();
                return [...disk.values()].map((record) => structuredClone(record));
            }),
            put: vi.fn(async (record) => {
                guard();
                disk.set(record.id, structuredClone(record));
                return record;
            }),
        },
        settings: { get: vi.fn(async () => { guard(); return {}; }) },
    };
}

function softwareSigner() {
    return { kind: 'software', signPsbt: vi.fn(async () => { throw new Error('nothing to sign'); }) };
}

// A chain where the stored carrier waits in the mempool until `mined` is set.
function fakeChain() {
    const chain = { mined: false };
    chain.sdk = {
        encoder: {
            getTxBlock: vi.fn(async () => (chain.mined ? { block_height: 10 } : null)),
            getTxStatus: vi.fn(async () => ({ status: 'mempool' })),
            getUTXOs: vi.fn(async () => []),
            broadcastTx: vi.fn(async () => {}),
        },
        wallet: {},
        decoder: {},
        getTransaction: vi.fn(async () => (chain.mined ? {
            tx_hash: TXID, block_index: 10, actions: [{ action_index: 1, status: 'valid' }],
        } : null)),
        getAction: vi.fn(async () => ({
            action_index: 1, action: 'SEND', sends: [{ status: 'valid' }],
        })),
    };
    return chain;
}

async function storedJob(jobId, state = 'broadcast') {
    const disk = new Map();
    const store = createJobStore({ vault: openVault(disk), walletId: WALLET });
    await store.create({
        jobId,
        chain: 'dogecoin-regtest',
        from: SOURCE.address,
        carrier: 'data',
        batches: [{ index: 0, firstRow: 0, rowCount: 1, actionString: 'SEND|0|DANK|recipient|1' }],
    });
    const [record] = disk.values();
    Object.assign(record.params.largeMultiSendJob, { feeRate: 2, executionSource: SOURCE });
    Object.assign(record.params.largeMultiSendJob.batches[0], {
        state,
        signedHex: 'signed-carrier',
        txHex: 'signed-carrier',
        txid: TXID,
        txids: [TXID],
        fundingState: 'broadcast',
        fundingOutpoint: { txid: 'cd'.repeat(32), vout: 0, address: SOURCE.address },
    });
    return disk;
}

function session(disk, chain, overrides = {}) {
    return {
        vault: openVault(disk),
        signer: softwareSigner(),
        chainRegistry: defaultRegistry(),
        sdkRegistry: { get: () => chain.sdk },
        ...overrides,
    };
}

// Settles to a plain record so a run that fails early is never left unhandled.
function resume(jobId, deps) {
    return handleLargeMultiSendResume({ walletId: WALLET, jobId }, deps).then(
        (value) => ({ value }),
        (error) => ({ error }),
    );
}

function status(jobId, deps) {
    return handleLargeMultiSendStatus({ walletId: WALLET, jobId }, deps);
}

describe('large multi-send Resume after a lock', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('starts a fresh run after an unlock and re-broadcasts nothing', async () => {
        const jobId = 'job-locked';
        const chain = fakeChain();
        const disk = await storedJob(jobId);
        const before = session(disk, chain);
        const first = resume(jobId, before);
        await vi.advanceTimersByTimeAsync(POLL_MS);
        expect(before.vault.isOpen).toBe(true);
        await expect(status(jobId, before)).resolves.toMatchObject({ running: true });
        before.vault.close();
        expect(before.vault.isOpen).toBe(false);

        const after = session(disk, chain);
        const second = resume(jobId, after);
        await vi.advanceTimersByTimeAsync(0);
        chain.mined = true;
        await vi.advanceTimersByTimeAsync(2 * POLL_MS);

        await expect(second).resolves.toEqual({ value: { jobId } });
        expect((await first).error).toBeInstanceOf(Error);
        await expect(status(jobId, after)).resolves.toMatchObject({
            state: 'complete',
            running: false,
            batches: [{
                index: 0,
                state: 'confirmed',
                fundingTxid: null,
                fundingState: 'broadcast',
                commitConfirmed: false,
                rowCount: 1,
                mined: true,
                txids: [TXID],
            }],
        });
        expect(chain.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
        expect(before.signer.signPsbt).not.toHaveBeenCalled();
        expect(after.signer.signPsbt).not.toHaveBeenCalled();
    });

    it('starts a fresh run when auto pay kept the old vault handle open', async () => {
        const jobId = 'job-autopay';
        const chain = fakeChain();
        const disk = await storedJob(jobId);
        const before = session(disk, chain);
        const first = resume(jobId, before);
        await vi.advanceTimersByTimeAsync(POLL_MS);

        const after = session(disk, chain);
        before.vault.pendingTxs.put.mockClear();
        const second = resume(jobId, after);
        await vi.advanceTimersByTimeAsync(0);
        chain.mined = true;
        await vi.advanceTimersByTimeAsync(2 * POLL_MS);

        await expect(second).resolves.toEqual({ value: { jobId } });
        expect((await first).error).toBeInstanceOf(Error);
        expect(after.vault.pendingTxs.put).toHaveBeenCalled();
        expect(before.vault.pendingTxs.put).not.toHaveBeenCalled();
        expect(chain.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
    });

    it('starts a fresh run for a hardware wallet, and still joins one that is alive', async () => {
        const jobId = 'job-hardware';
        const chain = fakeChain();
        const disk = await storedJob(jobId);
        // The host builds a new device signer for every request.
        const device = () => ({ ...softwareSigner(), kind: 'ledger' });
        const before = session(disk, chain, { signer: device() });
        const first = resume(jobId, before);
        await vi.advanceTimersByTimeAsync(POLL_MS);
        const joined = resume(jobId, { ...before, signer: device() });
        await vi.advanceTimersByTimeAsync(0);
        expect(before.vault.settings.get).toHaveBeenCalledOnce();
        before.vault.close();

        const second = resume(jobId, session(disk, chain, { signer: device() }));
        await vi.advanceTimersByTimeAsync(0);
        chain.mined = true;
        await vi.advanceTimersByTimeAsync(2 * POLL_MS);

        await expect(second).resolves.toEqual({ value: { jobId } });
        expect((await first).error).toBeInstanceOf(Error);
        expect((await joined).error).toBeInstanceOf(Error);
        expect(chain.sdk.encoder.broadcastTx).not.toHaveBeenCalled();
    });

    it('joins the fresh run on a further Resume once the dead run has failed', async () => {
        const jobId = 'job-third';
        const chain = fakeChain();
        const disk = await storedJob(jobId);
        const before = session(disk, chain);
        const first = resume(jobId, before);
        await vi.advanceTimersByTimeAsync(POLL_MS);
        before.vault.close();

        const after = session(disk, chain);
        const second = resume(jobId, after);
        await vi.advanceTimersByTimeAsync(POLL_MS);
        const third = resume(jobId, after);
        await vi.advanceTimersByTimeAsync(0);
        chain.mined = true;
        await vi.advanceTimersByTimeAsync(2 * POLL_MS);

        await first;
        await expect(second).resolves.toEqual({ value: { jobId } });
        await expect(third).resolves.toEqual({ value: { jobId } });
        // Each run reads the settings once.
        expect(after.vault.settings.get).toHaveBeenCalledOnce();
    });

    it('keeps a replaced run from writing over the fresh one', async () => {
        const jobId = 'job-late-write';
        const chain = fakeChain();
        const disk = await storedJob(jobId, 'signed');
        // Report the stored carrier unknown, since it has never been relayed.
        chain.sdk.encoder.getTxStatus.mockResolvedValue({ status: 'unknown' });
        let release;
        chain.sdk.encoder.broadcastTx.mockImplementationOnce(
            () => new Promise((resolve) => { release = resolve; }),
        );
        const before = session(disk, chain);
        const first = resume(jobId, before);
        await vi.advanceTimersByTimeAsync(0);
        expect(release).toBeTypeOf('function');

        // The same open vault with a new signer: the old signer was locked and replaced.
        const after = session(disk, chain, { vault: before.vault });
        const second = resume(jobId, after);
        await vi.advanceTimersByTimeAsync(0);
        chain.mined = true;
        await vi.advanceTimersByTimeAsync(2 * POLL_MS);
        release();
        await vi.advanceTimersByTimeAsync(0);

        await expect(second).resolves.toEqual({ value: { jobId } });
        expect((await first).error).toBeInstanceOf(Error);
        await expect(status(jobId, after)).resolves.toMatchObject({ state: 'complete' });
    });
});
