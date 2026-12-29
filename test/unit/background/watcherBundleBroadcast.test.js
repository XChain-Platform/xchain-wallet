// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import bitcoin, { networks } from 'bitcoinjs-lib';
import { describe, expect, it, vi } from 'vitest';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { broadcastWatcherBundle } from '../../../packages/core/src/flows/broadcastWatcherBundle.js';
import { encodeWatcherBundle, watcherBundleFromParts } from '../../../packages/core/src/flows/watcherPsbtBundle.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';

const bundle = {
    carrier: 'P2SH',
    commitPsbtHex: '70736274ff0100',
    commitTxid: '11'.repeat(32),
    revealPsbtHex: '70736274ff0101',
};

function signed() {
    return {
        commit: { txHex: '0200', txid: bundle.commitTxid },
        reveal: { txHex: '0300', txid: '22'.repeat(32) },
    };
}

describe('watcher bundle broadcast lifecycle', () => {
    it('broadcasts commit, waits for acceptance, then broadcasts reveal', async () => {
        const events = [];
        const broadcastTx = vi.fn(async (hex) => {
            events.push(`broadcast:${hex}`);
            return { txid: hex === '0200' ? bundle.commitTxid : '22'.repeat(32) };
        });
        const waitForCommit = vi.fn(async () => { events.push('accepted'); });
        const persistPending = vi.fn(async () => { events.push('persisted'); });
        const patchPending = vi.fn(async (patch) => { events.push(`patch:${patch.phase}`); });

        await broadcastWatcherBundle({ bundle, signed: signed(), broadcastTx, waitForCommit, persistPending, patchPending });

        expect(events).toEqual([
            'persisted',
            'broadcast:0200',
            'patch:commit-accepted',
            'accepted',
            'broadcast:0300',
            'patch:reveal-accepted',
        ]);
    });

    it('leaves the carrier recovery fields after a reveal failure', async () => {
        const records = [];
        const patchPending = vi.fn(async (patch) => { records.push(patch); });
        await expect(broadcastWatcherBundle({
            bundle,
            signed: signed(),
            broadcastTx: vi.fn()
                .mockResolvedValueOnce({ txid: bundle.commitTxid })
                .mockRejectedValueOnce(new Error('reveal refused')),
            waitForCommit: vi.fn(async () => {}),
            persistPending: vi.fn(async (record) => { records.push(record); }),
            patchPending,
        })).rejects.toMatchObject({
            code: 'CHECK_ACTIVITY_FIRST',
            message: 'Check your activity first: it may already have gone through.',
            cause: expect.objectContaining({ message: 'reveal refused' }),
        });

        expect(records.at(-1)).toMatchObject({
            phase: 'reveal-failed',
            error: 'reveal refused',
            status: 'broadcast',
            carrier: 'P2SH',
            commitPsbtHex: bundle.commitPsbtHex,
            commitTxid: bundle.commitTxid,
            revealPsbtHex: bundle.revealPsbtHex,
        });
    });

    it('books each accepted leg independently without changing broadcast success', async () => {
        const onLegAccepted = vi.fn()
            .mockRejectedValueOnce(new Error('accounting unavailable'))
            .mockResolvedValueOnce(undefined);
        const result = await broadcastWatcherBundle({
            bundle,
            signed: signed(),
            broadcastTx: vi.fn()
                .mockResolvedValueOnce({ txid: bundle.commitTxid })
                .mockResolvedValueOnce({ txid: '22'.repeat(32) }),
            waitForCommit: vi.fn(),
            persistPending: vi.fn(),
            patchPending: vi.fn(),
            onLegAccepted,
        });
        expect(result).toEqual({ txid: '22'.repeat(32), commitTxid: bundle.commitTxid });
        expect(onLegAccepted.mock.calls).toEqual([
            [{ phase: 'commit', txid: bundle.commitTxid }],
            [{ phase: 'reveal', txid: '22'.repeat(32) }],
        ]);
    });

    it('refuses a signed commit with a different txid before persistence', async () => {
        const persistPending = vi.fn();
        await expect(broadcastWatcherBundle({
            bundle,
            signed: { ...signed(), commit: { txHex: '0200', txid: 'ff'.repeat(32) } },
            broadcastTx: vi.fn(),
            waitForCommit: vi.fn(),
            persistPending,
            patchPending: vi.fn(),
        })).rejects.toThrow(/commit/i);
        expect(persistPending).not.toHaveBeenCalled();
    });

    it('refuses a reveal result whose txid differs from the signed bytes', async () => {
        const patchPending = vi.fn();
        const onLegAccepted = vi.fn();
        await expect(broadcastWatcherBundle({
            bundle,
            signed: signed(),
            broadcastTx: vi.fn()
                .mockResolvedValueOnce({ txid: bundle.commitTxid })
                .mockResolvedValueOnce({ txid: '33'.repeat(32) }),
            waitForCommit: vi.fn(),
            persistPending: vi.fn(),
            patchPending,
            onLegAccepted,
        })).rejects.toThrow(/reveal/i);
        expect(onLegAccepted).toHaveBeenCalledTimes(1);
        expect(onLegAccepted).toHaveBeenCalledWith({ phase: 'commit', txid: bundle.commitTxid });
        expect(patchPending).toHaveBeenLastCalledWith(expect.objectContaining({
            phase: 'reveal-mismatch',
            txid: bundle.commitTxid,
        }));
    });
});

const WALLET = 'wallet-1';
const CHAIN = 'bitcoin-mainnet';
const OUTPUT_SCRIPT = `0014${'cc'.repeat(20)}`;
const COMMIT = signedTxFor({
    inputs: [{ type: 'p2wpkh' }], outputs: [{ script: OUTPUT_SCRIPT, value: 90_000 }],
});
const COMMIT_TXID = rawTxid(COMMIT.txHex);
const REVEAL = signedTxFor({
    inputs: [{ type: 'p2wpkh', txid: COMMIT_TXID, vout: 0, value: 90_000 }],
});
const REVEAL_TXID = rawTxid(REVEAL.txHex);

function psbtFor(signed) {
    const tx = bitcoin.Transaction.fromHex(signed.txHex);
    const psbt = new bitcoin.Psbt({ network: networks.regtest });
    tx.ins.forEach((input, index) => psbt.addInput({
        hash: input.hash, index: input.index, sequence: input.sequence,
        witnessUtxo: {
            script: Buffer.from(signed.prevouts[index].scriptPubKeyHex, 'hex'),
            value: signed.prevouts[index].value,
        },
    }));
    tx.outs.forEach((output) => psbt.addOutput({ script: output.script, value: output.value }));
    return psbt.toHex();
}

const COMMIT_PSBT = psbtFor(COMMIT);
const REVEAL_PSBT = psbtFor(REVEAL);
const WATCHER = encodeWatcherBundle(watcherBundleFromParts({
    carrier: 'TAPROOT', chainId: CHAIN, commitPsbtHex: COMMIT_PSBT,
    commitTxid: COMMIT_TXID, revealPsbtHex: REVEAL_PSBT,
    commitFeeSats: 10_000, revealFeeSats: 10_000, carrierOutputSats: 90_000,
    carrierScripts: [], recovery: {},
}));

function memoryCollection() {
    const rows = new Map();
    return {
        get: async (id) => structuredClone(rows.get(id) ?? null),
        put: async (row) => { rows.set(row.id, structuredClone(row)); },
        update: async (id, decide) => {
            const next = decide(structuredClone(rows.get(id) ?? null));
            if (!next) return false;
            rows.set(id, structuredClone(next));
            return true;
        },
        list: async () => [...rows.values()].map((row) => structuredClone(row)),
        findBy: async (field, value) => [...rows.values()]
            .filter((row) => row[field] === value).map((row) => structuredClone(row)),
    };
}

function decomposeWatcherPsbt(hex) {
    const parsed = bitcoin.Psbt.fromHex(hex, { network: networks.regtest });
    return {
        inputs: parsed.txInputs.map((input, index) => ({
            prevTxHash: Buffer.from(input.hash).reverse().toString('hex'),
            prevTxIndex: input.index,
            scriptPubKeyHex: parsed.data.inputs[index].witnessUtxo.script.toString('hex'),
            value: parsed.data.inputs[index].witnessUtxo.value,
            address: 'bcrt1qwatcher',
        })),
        outputs: parsed.txOutputs.map((output) => ({
            scriptPubKeyHex: output.script.toString('hex'), value: output.value,
        })),
    };
}

function watcherHost({ mainnet = true, broadcastTx, refuseSettingsPut = false } = {}) {
    let settings = {
        activeNetwork: mainnet ? 'mainnet' : 'regtest', fiatCurrency: 'USD',
        ads: {
            perTransaction: '0.05', sendAt: '5', recipient: 'protocol', currency: 'USD',
            queued: '0', donated: '0', donationCount: 0,
        },
    };
    const pendingTxs = memoryCollection();
    const tracker = trackerFor([...COMMIT.prevouts, ...REVEAL.prevouts], networks.regtest);
    const send = broadcastTx ?? vi.fn(async (hex) => ({ txid: rawTxid(hex) }));
    const sdk = {
        encoder: { broadcastTx: send, createTx: vi.fn(), getUTXOs: tracker.getUTXOs },
        wallet: { decomposePsbt: decomposeWatcherPsbt, getBitcoinNetwork: () => networks.regtest },
    };
    const host = createBackgroundHost({
        vault: {
            pendingTxs,
            settings: {
                get: async () => structuredClone(settings),
                put: async (next) => {
                    if (refuseSettingsPut) throw new Error('settings unavailable');
                    settings = structuredClone(next);
                },
            },
        },
        chainRegistry: {
            get: () => ({ id: CHAIN, coin: 'bitcoin', networkKind: mainnet ? 'mainnet' : 'regtest' }),
            list: () => [], chainIdFor: () => CHAIN,
        },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        broadcastQueueStorage: { load: async () => ({}), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null, logConsoleStorage: null,
    });
    const call = () => host.handle({
        type: 'broadcast.watcherBundle',
        request: {
            walletId: WALLET, bundle: WATCHER,
            signed: {
                commit: { txHex: COMMIT.txHex, txid: COMMIT_TXID },
                reveal: { txHex: REVEAL.txHex, txid: REVEAL_TXID },
            },
        },
    });
    const rebroadcastCommit = () => host.handle({
        type: 'broadcast.signedTx',
        request: { walletId: WALLET, chainId: CHAIN, txHex: COMMIT.txHex, txid: COMMIT_TXID },
    });
    const rebroadcastReveal = () => host.handle({
        type: 'broadcast.signedTx',
        request: { walletId: WALLET, chainId: CHAIN, txHex: REVEAL.txHex, txid: REVEAL_TXID },
    });
    return { call, rebroadcastCommit, rebroadcastReveal, send, ads: () => settings.ads };
}

describe('watcher bundle host donation accrual', () => {
    it('books the two accepted mainnet legs under their transaction ids', async () => {
        const h = watcherHost();
        const response = await h.call();
        expect(response.ok, JSON.stringify(response.error ?? {})).toBe(true);
        expect(h.ads().queued).toBe('0.10');
        expect(h.ads().bookedKeys.queuedDelivery).toEqual([COMMIT_TXID, REVEAL_TXID]);
    });

    it('books only the commit when the reveal is refused and none when the commit is refused', async () => {
        const revealRefused = watcherHost({
            broadcastTx: vi.fn().mockResolvedValueOnce({ txid: COMMIT_TXID })
                .mockRejectedValueOnce(new Error('reveal refused')),
        });
        expect((await revealRefused.call()).ok).toBe(false);
        expect(revealRefused.ads().queued).toBe('0.05');
        expect(revealRefused.ads().bookedKeys.queuedDelivery).toEqual([COMMIT_TXID]);

        const commitRefused = watcherHost({
            broadcastTx: vi.fn(async () => { throw new Error('commit refused'); }),
        });
        expect((await commitRefused.call()).ok).toBe(false);
        expect(commitRefused.ads().queued).toBe('0');
        expect(commitRefused.ads().bookedKeys).toBeUndefined();
    });

    it('books the same commit once when another broadcast route retries its bytes', async () => {
        const h = watcherHost();
        expect((await h.call()).ok).toBe(true);
        const retried = await h.rebroadcastCommit();
        expect(retried.ok, JSON.stringify(retried.error ?? {})).toBe(true);
        expect(h.ads().queued).toBe('0.10');
        expect(h.ads().bookedKeys.queuedDelivery).toEqual([COMMIT_TXID, REVEAL_TXID]);
    });

    it('books nothing away from mainnet', async () => {
        const h = watcherHost({ mainnet: false });
        expect((await h.call()).ok).toBe(true);
        expect(h.ads().queued).toBe('0');
        expect(h.ads().bookedKeys).toBeUndefined();
    });

    it('does not change broadcast success when booking storage fails', async () => {
        const h = watcherHost({ refuseSettingsPut: true });
        const response = await h.call();
        expect(response.ok, JSON.stringify(response.error ?? {})).toBe(true);
        expect(response.result).toEqual({ txid: REVEAL_TXID, commitTxid: COMMIT_TXID });
        expect(h.send).toHaveBeenCalledTimes(2);
    });
});

describe('watcher bundle reveal txid retry', () => {
    it('books the signed reveal once after a wrong returned txid and a route rebroadcast', async () => {
        const h = watcherHost({
            broadcastTx: vi.fn()
                .mockResolvedValueOnce({ txid: COMMIT_TXID })
                .mockResolvedValueOnce({ txid: '33'.repeat(32) })
                .mockResolvedValueOnce({ txid: REVEAL_TXID }),
        });
        expect((await h.call()).ok).toBe(false);
        expect(h.ads().queued).toBe('0.05');
        expect(h.ads().bookedKeys.queuedDelivery).toEqual([COMMIT_TXID]);

        const retried = await h.rebroadcastReveal();
        expect(retried.ok, JSON.stringify(retried.error ?? {})).toBe(true);
        expect(h.ads().queued).toBe('0.10');
        expect(h.ads().bookedKeys.queuedDelivery).toEqual([COMMIT_TXID, REVEAL_TXID]);
    });
});
