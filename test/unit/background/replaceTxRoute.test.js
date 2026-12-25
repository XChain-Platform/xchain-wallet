// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { crypto, networks, Psbt, Transaction } from 'bitcoinjs-lib';
import { ctr } from '@noble/ciphers/aes';
import { signedTxFor, trackerFor } from '../../helpers/signedTx.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import {
    rbfFailureMessage,
    RBF_REPLACEMENT_QUEUED_MESSAGE,
} from '../../../packages/core/src/shared/utils/rbfFailureMessage.js';
import {
    __resetPanicModePersistenceForTests,
    activatePanicMode,
} from '../../../packages/core/src/flows/panicMode.js';

const CHAIN = 'bitcoin-regtest';
const WALLET = 'wallet-1';
const SOURCE = 'bcrt1qwallet';
const DESTINATION = 'bcrt1qrecipient';
const ORIGINAL = 'aa'.repeat(32);
const CANCEL = 'bb'.repeat(32);
const INPUT = '11'.repeat(32);
// A replacement that lands in the broadcast queue is verified again before it
// goes out, so the signer returns a real signed spend the tracker can establish.
const SIGNED = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const SIGNED_TX = SIGNED.txHex;
const REPLACEMENT = Transaction.fromHex(SIGNED_TX).getId();

const HOST_SOURCE = readFileSync(
    resolve(import.meta.dirname, '../../../packages/extension/src/background/createBackgroundHost.js'),
    'utf8',
);

const decomposition = (outputs) => ({
    inputs: [{
        prevTxHash: INPUT,
        prevTxIndex: 0,
        sequence: 0xfffffffd,
        value: 10000,
        scriptPubKeyHex: `0014${'22'.repeat(20)}`,
    }],
    outputs,
});

const originalPlan = decomposition([
    { address: null, scriptType: 'unknown', scriptPubKeyHex: '6a0100', value: 0 },
    { address: DESTINATION, scriptType: 'p2wpkh', scriptPubKeyHex: `0014${'33'.repeat(20)}`, value: 7000 },
    { address: SOURCE, scriptType: 'p2wpkh', scriptPubKeyHex: `0014${'44'.repeat(20)}`, value: 2000 },
]);
const cancelPlan = decomposition([{ address: SOURCE, scriptType: 'p2wpkh', value: 8000 }]);

function pending(txid, psbtHex, over = {}) {
    return {
        id: `pending-${txid.slice(0, 4)}`,
        chain: 'bitcoin',
        network: 'regtest',
        fromAddress: SOURCE,
        toAddress: DESTINATION,
        action: 'SEND',
        actionSummary: 'Send XCHAIN',
        psbtHex,
        txHex: '00'.repeat(250),
        txid,
        status: 'broadcast',
        rbf: true,
        rbfReplacement: null,
        ...over,
    };
}

function harness(initial = [pending(ORIGINAL, 'original-psbt')], addressOverrides = {}) {
    const rows = new Map(initial.map((row) => [row.id, row]));
    const put = vi.fn(async (row) => { rows.set(row.id, row); return row; });
    const createTx = vi.fn(async () => ({ psbt: 'replacement-psbt', encoding: 'OP_RETURN' }));
    const rpc = vi.fn(async () => ({ released: true }));
    const broadcastTx = vi.fn(async () => ({ txid: REPLACEMENT }));
    const signPsbt = vi.fn(async () => ({
        signedPsbtHex: 'signed-replacement', txHex: SIGNED_TX, txid: REPLACEMENT,
    }));
    const decodeActionStringFromPsbt = vi.fn(() => ({
        ok: true, actionString: 'SEND|0|XCHAIN|1|destination',
    }));
    const decomposePsbt = vi.fn((hex) => {
        if (hex === 'original-psbt') return originalPlan;
        if (hex === 'cancel-psbt') return cancelPlan;
        if (hex === 'replacement-psbt') {
            const args = createTx.mock.calls.at(-1)[0];
            const fixed = args.customOutputs.reduce((sum, output) => sum + Number(output.value), 0);
            const change = 10000 - fixed - Number(args.fee);
            return decomposition([
                ...(args.data ? [{
                    address: null, scriptType: 'unknown', scriptPubKeyHex: '6a0100', value: 0,
                }] : []),
                ...args.customOutputs.map((output) => ({
                    ...output,
                    scriptType: 'p2wpkh',
                    scriptPubKeyHex: output.address === DESTINATION
                        ? `0014${'33'.repeat(20)}`
                        : `0014${'44'.repeat(20)}`,
                })),
                ...(change > 0 ? [{
                    address: args.change,
                    scriptType: 'p2wpkh',
                    scriptPubKeyHex: `0014${'44'.repeat(20)}`,
                    value: change,
                }] : []),
            ]);
        }
        throw new Error(`unexpected PSBT ${hex}`);
    });
    const tracker = trackerFor(SIGNED.prevouts, networks.regtest);
    const sdk = {
        encoder: { createTx, broadcastTx, getUTXOs: tracker.getUTXOs, rpc },
        decoder: { decodeActionStringFromPsbt },
        wallet: { decomposePsbt, getBitcoinNetwork: () => networks.regtest },
    };
    const settings = { activeNetwork: 'regtest' };
    const vault = {
        wallets: { get: vi.fn(async () => ({ id: WALLET, importedKeys: [] })) },
        accounts: { findBy: vi.fn(async () => [{ id: 'account-1', walletId: WALLET }]) },
        addresses: { list: vi.fn(async () => [{
            id: 'address-1',
            accountId: 'account-1',
            chain: 'bitcoin',
            network: 'regtest',
            address: SOURCE,
            publicKey: '02'.padEnd(66, '1'),
            derivationPath: "m/84'/1'/0'/0/0",
            source: 'hd',
            ...addressOverrides,
        }]) },
        pendingTxs: {
            list: vi.fn(async () => [...rows.values()]),
            get: vi.fn(async (id) => rows.get(id) ?? null),
            findBy: vi.fn(async (field, value) => [...rows.values()].filter((row) => row[field] === value)),
            put,
            update: vi.fn(async (id, decide) => {
                const next = decide(rows.get(id) ?? null);
                if (next == null) return false;
                await put(next);
                return true;
            }),
        },
        settings: { get: vi.fn(async () => ({ ...settings })) },
    };
    const descriptor = {
        id: CHAIN,
        coin: 'bitcoin',
        networkKind: 'regtest',
        displayName: 'Bitcoin Regtest',
        feeStrategy: { rbfSupported: true },
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: {
            get: (id) => (id === CHAIN ? descriptor : null),
            chainIdFor: (coin, network) => (coin === 'bitcoin' && network === 'regtest' ? CHAIN : null),
        },
        sdkRegistry: { get: () => sdk },
        signerPool: { get: () => ({ signPsbt }), has: () => true },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return {
        host, rows, put, createTx, rpc, broadcastTx, signPsbt, decomposePsbt, decodeActionStringFromPsbt,
        setActiveNetwork: (network) => { settings.activeNetwork = network; },
    };
}

const call = (host, request) => host.handle({ type: 'tx.replace', request: {
    chainId: CHAIN, walletId: WALLET, originalTxHash: ORIGINAL, strategy: 'speedup', ...request,
} });

const queueOf = async (host) => (await host.handle({ type: 'broadcast.queue.list', request: { walletId: WALLET } })).result;

describe('tx.replace background route', () => {
    it('journals reveal identity before enqueueing and never journals reveal bytes', () => {
        const routeStart = HOST_SOURCE.indexOf("host.register('tx.replace'");
        const revealStart = HOST_SOURCE.indexOf('if (revealSigned) {', routeStart);
        const landedStart = HOST_SOURCE.indexOf('const broadcastedAt', revealStart);
        const revealFailures = HOST_SOURCE.slice(revealStart, landedStart);
        const landedEnd = HOST_SOURCE.indexOf('await settleReplacedOriginal', landedStart);
        const landed = HOST_SOURCE.slice(landedStart, landedEnd);

        expect(revealFailures).not.toContain('vault.pendingTxs.put');
        expect(revealFailures.match(/settleRevealLegOrJournal/g)).toHaveLength(2);
        expect(revealFailures.match(/queueReplacementBytes/g)).toHaveLength(2);
        expect(landed).toContain('settleRevealLegOrJournal');
        expect(landed).not.toContain('txHex: revealSigned.txHex');
    });

    it('uses the pooled signer when a software address stores the wallet id', async () => {
        const h = harness(undefined, { signerId: WALLET });
        const response = await call(h.host, {});

        expect(response.ok, JSON.stringify(response.error)).toBe(true);
        expect(h.signPsbt).toHaveBeenCalledTimes(1);
    });

    it('plans, signs, audits, and broadcasts a speedup', async () => {
        const h = harness();
        const response = await call(h.host, {});

        expect(response).toMatchObject({
            ok: true,
            result: { replacementTxHash: REPLACEMENT, feeIncrease: '0.0000026' },
        });
        expect(h.rpc).toHaveBeenCalledWith('release_inputs', {
            outpoints: [{ txid: INPUT, vout: 0 }],
        });
        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({
            data: 'SEND|0|XCHAIN|1|destination',
            fee: 1260,
            rbf: true,
            options: { exactInputs: true },
            customOutputs: [{ address: DESTINATION, value: 7000 }],
        }));
        expect(h.signPsbt).toHaveBeenCalledWith(expect.objectContaining({
            chainId: CHAIN,
            psbtHex: 'replacement-psbt',
            signingPaths: [{ inputIndex: 0, path: "m/84'/1'/0'/0/0" }],
        }));
        expect(h.broadcastTx).toHaveBeenCalledWith(SIGNED_TX);
        expect([...h.rows.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: ORIGINAL, status: 'rbf-replaced', rbfReplacement: REPLACEMENT }),
            expect.objectContaining({ txid: REPLACEMENT, status: 'broadcast', psbtHex: 'replacement-psbt' }),
        ]));
    });

    it('runs the host speed-up through the stored-PSBT core builder', async () => {
        const stored = new Psbt({ network: networks.regtest });
        stored.addInput({
            hash: INPUT,
            index: 0,
            sequence: 0xfffffffd,
            witnessUtxo: { script: Buffer.from(`0014${'22'.repeat(20)}`, 'hex'), value: 10000 },
        });
        stored.addOutput({ script: Buffer.from('6a0100', 'hex'), value: 0 });
        stored.addOutput({ script: Buffer.from(`0014${'33'.repeat(20)}`, 'hex'), value: 7000 });
        stored.addOutput({ script: Buffer.from(`0014${'44'.repeat(20)}`, 'hex'), value: 2000 });
        const storedHex = stored.toHex();
        const h = harness([pending(ORIGINAL, storedHex)]);
        h.decomposePsbt.mockImplementation((hex) => {
            if (hex === storedHex) return originalPlan;
            const parsed = Psbt.fromHex(hex, { network: networks.regtest });
            return decomposition(parsed.txOutputs.map((output, index) => ({
                address: index === 0 ? null : (index === 1 ? DESTINATION : SOURCE),
                scriptType: index === 0 ? 'unknown' : 'p2wpkh',
                scriptPubKeyHex: output.script.toString('hex'),
                value: output.value,
            })));
        });

        const response = await call(h.host, {});

        expect(response.ok, JSON.stringify(response.error)).toBe(true);
        expect(h.createTx).not.toHaveBeenCalled();
        expect(h.rpc).not.toHaveBeenCalled();
        expect(h.signPsbt.mock.calls[0][0].psbtHex).not.toBe(storedHex);
    });

    it('still checks the inline action of an OP_RETURN record that stores its carrier', async () => {
        const h = harness([pending(ORIGINAL, 'original-psbt', { carrier: 'OP_RETURN' })]);

        const response = await call(h.host, {});

        expect(response.ok, JSON.stringify(response.error)).toBe(true);
        expect(h.decodeActionStringFromPsbt).toHaveBeenCalledWith('original-psbt');
        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({ data: 'SEND|0|XCHAIN|1|destination' }));
    });

    it('refuses an OP_RETURN record with a stored carrier whose action cannot be recovered', async () => {
        const h = harness([pending(ORIGINAL, 'original-psbt', { carrier: 'OP_RETURN' })]);
        h.decodeActionStringFromPsbt.mockReturnValue({ ok: false, reason: 'BAD' });

        const response = await call(h.host, {});

        expect(response).toMatchObject({ ok: false, error: { code: 'RBF_UNAVAILABLE' } });
        expect(response.error.message).toMatch(/original action could not be recovered/);
        expect(h.signPsbt).not.toHaveBeenCalled();
    });

    it('refuses an unprovable legacy two-transaction carrier before sizing it as one transaction', async () => {
        const h = harness([pending(ORIGINAL, 'original-psbt', {
            revealTxHex: '00',
            revealTxid: 'dd'.repeat(32),
        })]);

        const response = await call(h.host, {});

        expect(response).toMatchObject({ ok: false, error: { code: 'RBF_UNAVAILABLE' } });
        expect(response.error.message).toMatch(/carrier cannot be established/);
        expect(h.decomposePsbt).not.toHaveBeenCalled();
        expect(h.createTx).not.toHaveBeenCalled();
        expect(h.signPsbt).not.toHaveBeenCalled();
    });

    it('queues both legs when a P2WSH commit replacement fails transiently', async () => {
        const COMMIT_TXID = 'cc'.repeat(32);
        const REVEAL_TXID = 'dd'.repeat(32);
        const OWN_SCRIPT = `0014${'44'.repeat(20)}`;
        const witnessScript = Buffer.from(`4c20${'ab'.repeat(32)}7551`, 'hex');
        const legScript = Buffer.concat([Buffer.from([0x00, 0x20]), crypto.sha256(witnessScript)]);
        const keystream = (txid) => ctr(new TextEncoder().encode(txid.slice(0, 16)), new TextEncoder().encode(txid.slice(16, 32)));
        const marker = Buffer.concat([Buffer.from([0x6a, 9]), Buffer.from(keystream(COMMIT_TXID).encrypt(new TextEncoder().encode('XCHNp2wsh')))]);
        const commitPsbt = new Psbt({ network: networks.regtest });
        commitPsbt.addInput({
            hash: INPUT, index: 0, sequence: 0xfffffffd,
            witnessUtxo: { script: Buffer.from(`0014${'22'.repeat(20)}`, 'hex'), value: 100_000 },
        });
        commitPsbt.addOutput({ script: legScript, value: 1_092 });
        commitPsbt.addOutput({ script: Buffer.from(OWN_SCRIPT, 'hex'), value: 98_362 });
        const revealPsbt = new Psbt({ network: networks.regtest });
        revealPsbt.addInput({
            hash: COMMIT_TXID, index: 0, sequence: 0xfffffffd,
            witnessUtxo: { script: legScript, value: 1_092 }, witnessScript,
        });
        revealPsbt.addOutput({ script: marker, value: 0 });
        revealPsbt.addOutput({ script: Buffer.from(OWN_SCRIPT, 'hex'), value: 546 });
        const h = harness([pending(REVEAL_TXID, revealPsbt.toHex(), {
            carrier: 'P2WSH',
            commitTxid: COMMIT_TXID,
            commitPsbtHex: commitPsbt.toHex(),
            revealPsbtHex: revealPsbt.toHex(),
        })]);
        h.decomposePsbt.mockImplementation((hex) => {
            const parsed = Psbt.fromHex(hex, { network: networks.regtest });
            return {
                inputs: parsed.txInputs.map((input, index) => ({
                    prevTxHash: Buffer.from(input.hash).reverse().toString('hex'),
                    prevTxIndex: input.index,
                    sequence: input.sequence,
                    value: parsed.data.inputs[index].witnessUtxo.value,
                    scriptPubKeyHex: parsed.data.inputs[index].witnessUtxo.script.toString('hex'),
                    scriptType: parsed.data.inputs[index].witnessScript ? 'p2wsh' : 'p2wpkh',
                    witnessScriptHex: parsed.data.inputs[index].witnessScript?.toString('hex') ?? null,
                })),
                outputs: parsed.txOutputs.map((output) => {
                    const script = output.script.toString('hex');
                    return {
                        address: script === OWN_SCRIPT ? SOURCE : null,
                        scriptType: script.startsWith('6a') ? 'nulldata' : (script.startsWith('0020') ? 'p2wsh' : 'p2wpkh'),
                        scriptPubKeyHex: script,
                        value: output.value,
                    };
                }),
            };
        });
        h.broadcastTx.mockRejectedValueOnce(new Error('ETIMEDOUT'));

        const response = await call(h.host, { originalTxHash: COMMIT_TXID });

        expect(response).toMatchObject({ ok: false, error: { name: 'BroadcastFailedTransientError' } });
        expect(h.signPsbt).toHaveBeenCalledTimes(2);
        const commitFee = (psbtHex) => {
            const parsed = Psbt.fromHex(psbtHex, { network: networks.regtest });
            return parsed.data.inputs.reduce((sum, input) => sum + input.witnessUtxo.value, 0)
                - parsed.txOutputs.reduce((sum, output) => sum + output.value, 0);
        };
        expect(commitFee(h.signPsbt.mock.calls[0][0].psbtHex)).toBe(546 + 546 + 226);
        const rebuilt = Psbt.fromHex(h.signPsbt.mock.calls[1][0].psbtHex, { network: networks.regtest });
        expect(h.signPsbt.mock.calls[1][0]).toMatchObject({ reveal: true });
        expect(Buffer.from(rebuilt.txInputs[0].hash).reverse().toString('hex')).toBe(REPLACEMENT);
        expect(new TextDecoder().decode(keystream(REPLACEMENT).decrypt(Uint8Array.from(rebuilt.txOutputs[0].script.subarray(2))))).toBe('XCHNp2wsh');
        const checkpoint = h.put.mock.calls.findIndex(([row]) => row.status === 'broadcasting' && row.revealTxHex === SIGNED_TX);
        expect(checkpoint).toBeGreaterThanOrEqual(0);
        expect(h.put.mock.invocationCallOrder[checkpoint]).toBeLessThan(h.broadcastTx.mock.invocationCallOrder[0]);
        const [entry] = await queueOf(h.host);
        expect(entry).toMatchObject({
            signedTxHex: SIGNED_TX,
            txid: REPLACEMENT,
            revealTxHex: SIGNED_TX,
            revealTxid: REPLACEMENT,
        });

        const sent = await h.host.handle({
            type: 'broadcast.queue.broadcast', request: { walletId: WALLET, id: entry.id },
        });

        expect(sent.ok, JSON.stringify(sent.error)).toBe(true);
        expect(h.broadcastTx).toHaveBeenCalledTimes(3);
        expect([...h.rows.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: REPLACEMENT, status: 'broadcast', commitLanded: true }),
        ]));
        expect(await queueOf(h.host)).toEqual([]);
    });

    it('speeds up a pending issuance without a SEND allowlist', async () => {
        const h = harness([pending(ORIGINAL, 'original-psbt', {
            action: 'ISSUE',
            actionSummary: 'Issue TOKEN',
            toAddress: null,
        })]);

        const response = await call(h.host, {});

        expect(response.ok, JSON.stringify(response.error)).toBe(true);
        expect([...h.rows.values()].find((row) => row.txid === REPLACEMENT)).toMatchObject({
            action: 'ISSUE',
            actionSummary: 'Speed up Issue TOKEN',
        });
    });

    it('cancels entirely to the wallet without reproducing action data', async () => {
        const adsBooking = {
            id: 'pending-aaaa', fiat: '25', currency: 'USD', paid: true, booked: true,
        };
        const h = harness([pending(ORIGINAL, 'original-psbt', { adsBooking })]);
        const response = await call(h.host, { strategy: 'cancel', acknowledgeActionLoss: true });

        expect(response.ok, JSON.stringify(response.error)).toBe(true);
        expect(h.createTx.mock.calls[0][0]).not.toHaveProperty('data');
        expect(h.createTx.mock.calls[0][0].customOutputs).toEqual([{ address: SOURCE, value: 8740 }]);
        expect(h.decodeActionStringFromPsbt).not.toHaveBeenCalled();
        expect(h.signPsbt).toHaveBeenCalledTimes(1);
        expect(h.broadcastTx).toHaveBeenCalledTimes(1);
        expect([...h.rows.values()].find((row) => row.txid === REPLACEMENT)?.adsBooking)
            .toEqual({ ...adsBooking, paid: false });
    });

    it.each(['OP_RETURN', 'MULTISIGN'])(
        'previews an action-dropping %s cancel without signing, broadcasting, or storing it',
        async (carrier) => {
            const h = harness([pending(ORIGINAL, 'original-psbt', { carrier })]);

            const response = await call(h.host, { strategy: 'cancel', preview: true });

            expect(response).toMatchObject({
                ok: true,
                result: {
                    originalFee: '0.00001',
                    replacementFee: '0.0000126',
                    feeIncrease: '0.0000026',
                },
            });
            expect(h.createTx).not.toHaveBeenCalled();
            expect(h.signPsbt).not.toHaveBeenCalled();
            expect(h.broadcastTx).not.toHaveBeenCalled();
            expect(h.put).not.toHaveBeenCalled();
        },
    );

    it('refuses an action-dropping cancel without explicit acknowledgement', async () => {
        const h = harness();
        const response = await call(h.host, { strategy: 'cancel' });

        expect(response).toMatchObject({
            ok: false,
            error: { code: 'ACTION_LOSS_UNACKNOWLEDGED' },
        });
        expect(h.createTx).not.toHaveBeenCalled();
        expect(h.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
        expect(h.put).not.toHaveBeenCalled();
    });

    it('restores the original payment while replacing the cancel transaction', async () => {
        const h = harness([
            pending(ORIGINAL, 'original-psbt', {
                status: 'rbf-replaced', rbfReplacement: CANCEL,
                adsBooking: {
                    id: 'pending-aaaa', fiat: '25', currency: 'USD', paid: true, booked: true,
                },
            }),
            pending(CANCEL, 'cancel-psbt', {
                id: 'pending-cancel', toAddress: SOURCE,
                adsBooking: {
                    id: 'pending-aaaa', fiat: '25', currency: 'USD', paid: false, booked: true,
                },
            }),
        ]);
        const response = await call(h.host, {
            strategy: 'restore', originalTxHash: CANCEL, restoreTxHash: ORIGINAL,
        });

        expect(response.ok, JSON.stringify(response.error)).toBe(true);
        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({
            data: 'SEND|0|XCHAIN|1|destination',
            customOutputs: [{ address: DESTINATION, value: 7000 }],
        }));
        expect(h.rows.get('pending-cancel')).toMatchObject({
            status: 'rbf-replaced', rbfReplacement: REPLACEMENT,
        });
        expect([...h.rows.values()].find((row) => row.txid === REPLACEMENT)?.adsBooking)
            .toMatchObject({ id: 'pending-aaaa', paid: true });
    });

    it('fails closed before signing when the transaction is not replaceable', async () => {
        const h = harness([pending(ORIGINAL, 'original-psbt', { rbf: false })]);
        const response = await call(h.host, {});

        expect(response.ok).toBe(false);
        expect(response.error).toMatchObject({ code: 'RBF_UNAVAILABLE' });
        expect(response.error.message).toMatch(/did not signal/);
        expect(h.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    it('returns RBF_UNAVAILABLE before signing when no wallet change exists', async () => {
        const h = harness();
        h.decomposePsbt.mockImplementation((hex) => {
            if (hex !== 'original-psbt') throw new Error(`unexpected PSBT ${hex}`);
            return decomposition([
                { address: null, scriptType: 'nulldata', scriptPubKeyHex: '6a0100', value: 0 },
                { address: DESTINATION, scriptType: 'p2wpkh', value: 9000 },
            ]);
        });

        const response = await call(h.host, {});

        expect(response).toMatchObject({ ok: false, error: { code: 'RBF_UNAVAILABLE' } });
        expect(response.error.message).toMatch(/no wallet change/);
        expect(h.signPsbt).not.toHaveBeenCalled();
    });

    it('returns RBF_UNAVAILABLE before signing when the stored plan is missing', async () => {
        const h = harness([pending(ORIGINAL, '')]);

        const response = await call(h.host, {});

        expect(response).toMatchObject({ ok: false, error: { code: 'RBF_UNAVAILABLE' } });
        expect(response.error.message).toMatch(/signing plan is unavailable/);
        expect(h.signPsbt).not.toHaveBeenCalled();
    });

    it('rejects matching address text owned only on another network', async () => {
        const h = harness(undefined, { network: 'testnet' });

        const response = await call(h.host, {});

        expect(response.ok).toBe(false);
        expect(response.error.message).toBe('tx.replace: transaction is not a pending transaction in this wallet');
        expect(h.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    it('plainly reports a transaction that confirmed after review', async () => {
        const h = harness([pending(ORIGINAL, 'original-psbt', {
            status: 'broadcast',
            chainConfirmed: true,
        })]);
        const response = await call(h.host, {});

        expect(response.ok).toBe(false);
        expect(response.error.message).toBe('This transaction is already confirmed.');
        expect(h.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    it('leaves preview available after the active network changes', async () => {
        const h = harness();
        h.setActiveNetwork('mainnet');

        const response = await call(h.host, { preview: true });

        expect(response).toMatchObject({ ok: true, result: { feeIncrease: '0.0000026' } });
        expect(h.createTx).not.toHaveBeenCalled();
        expect(h.signPsbt).not.toHaveBeenCalled();
    });

    it('refuses before build when the active network changed after preview', async () => {
        const h = harness();
        h.setActiveNetwork('mainnet');

        const response = await call(h.host, {});

        expect(response).toMatchObject({ ok: false, error: { name: 'ActiveNetworkChangedError' } });
        expect(h.createTx).not.toHaveBeenCalled();
        expect(h.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
        expect([...h.rows.values()].some((row) => row.txid === REPLACEMENT)).toBe(false);
    });

    it('refuses an encoder response that diverts a replacement output', async () => {
        const h = harness();
        h.decomposePsbt.mockImplementation((hex) => (
            hex === 'original-psbt'
                ? originalPlan
                : decomposition([{ address: 'bcrt1qattacker', value: 8000 }])
        ));
        const response = await call(h.host, {});

        expect(response.ok).toBe(false);
        expect(response.error.message).toMatch(/changed a replacement payment/);
        expect(h.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    it('refuses an encoder response with an extra action carrier', async () => {
        const h = harness();
        h.decomposePsbt.mockImplementation((hex) => (
            hex === 'original-psbt'
                ? originalPlan
                : decomposition([
                    { address: null, scriptPubKeyHex: '6a0100', value: 0 },
                    { address: null, scriptPubKeyHex: '6a0101', value: 0 },
                    { address: DESTINATION, value: 7000 },
                    { address: SOURCE, value: 1000 },
                ])
        ));
        const response = await call(h.host, {});

        expect(response.ok).toBe(false);
        expect(response.error.message).toMatch(/changed the replacement action carrier/);
        expect(h.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    it.each([
        ['speedup', {}],
        ['cancel', { strategy: 'cancel', acknowledgeActionLoss: true }],
    ])('queues a signed %s replacement whose broadcast failed transiently, leaving the original live', async (_strategy, request) => {
        const h = harness();
        h.broadcastTx.mockRejectedValueOnce(new Error('mempool conflict'));
        const response = await call(h.host, request);

        expect(response.ok).toBe(false);
        expect(response.error.name).toBe('BroadcastFailedTransientError');
        expect(rbfFailureMessage(response.error, 'fallback')).toBe(RBF_REPLACEMENT_QUEUED_MESSAGE);
        expect([...h.rows.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: REPLACEMENT, status: 'queued', error: 'mempool conflict' }),
            expect.objectContaining({ txid: ORIGINAL, status: 'broadcast', rbfReplacement: null }),
        ]));
        const queue = await queueOf(h.host);
        expect(queue).toEqual([expect.objectContaining({
            signedTxHex: SIGNED_TX, txid: REPLACEMENT, rbfReplacesPendingTxId: 'pending-aaaa',
        })]);
    });

    it('retires the original once the queued replacement lands', async () => {
        const h = harness();
        h.broadcastTx.mockRejectedValueOnce(new Error('ETIMEDOUT'));
        await call(h.host, {});
        const [entry] = await queueOf(h.host);

        const sent = await h.host.handle({ type: 'broadcast.queue.broadcast', request: { walletId: WALLET, id: entry.id } });
        expect(sent.ok, JSON.stringify(sent.error)).toBe(true);
        expect([...h.rows.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: REPLACEMENT, status: 'broadcast' }),
            expect.objectContaining({ txid: ORIGINAL, status: 'rbf-replaced', rbfReplacement: REPLACEMENT }),
        ]));
        expect(await queueOf(h.host)).toEqual([]);
    });

    it('settles a replacement that timed out as sent when the network has it', async () => {
        const h = harness();
        h.broadcastTx.mockRejectedValueOnce(new Error('ETIMEDOUT'));
        h.rpc.mockImplementation(async (method, params) => (
            method === 'get_tx_status' && params.txid === REPLACEMENT ? { status: 'mempool' } : { released: true }
        ));

        const res = await call(h.host, {});

        expect(res.ok, JSON.stringify(res.error)).toBe(true);
        expect([...h.rows.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: REPLACEMENT, status: 'broadcast' }),
            expect.objectContaining({ txid: ORIGINAL, status: 'rbf-replaced', rbfReplacement: REPLACEMENT }),
        ]));
        expect(await queueOf(h.host)).toEqual([]);
    });

    it.each([
        ['a timeout', 'ETIMEDOUT', true],
        ['a clear refusal', 'mempool min fee not met', false],
    ])('stores on the queued replacement how %s ended', async (_name, message, expected) => {
        const h = harness();
        h.broadcastTx.mockRejectedValueOnce(new Error(message));
        await call(h.host, {});

        expect(await queueOf(h.host)).toEqual([expect.objectContaining({ broadcastUnanswered: expected })]);
        expect([...h.rows.values()].find((row) => row.txid === REPLACEMENT)).toMatchObject({ broadcastUnanswered: expected });
    });

    it('refuses to sign a second replacement while one is queued', async () => {
        const h = harness();
        h.broadcastTx.mockRejectedValueOnce(new Error('ETIMEDOUT'));
        await call(h.host, {});
        const again = await call(h.host, {});

        expect(again.ok).toBe(false);
        expect(again.error.message).toMatch(/already waiting in the queued-transactions banner/);
        // The History card shows the refusal as written, not its generic fallback.
        expect(rbfFailureMessage(again.error, 'fallback')).toBe(again.error.message);
        expect(h.signPsbt).toHaveBeenCalledTimes(1);
        expect(h.broadcastTx).toHaveBeenCalledTimes(1);
    });

    it('names the original on the queued replacement record itself', async () => {
        const h = harness();
        h.broadcastTx.mockRejectedValueOnce(new Error('ETIMEDOUT'));
        await call(h.host, {});

        const writes = h.put.mock.calls.map(([row]) => row).filter((row) => row.txid === REPLACEMENT);
        expect(writes[0]).toMatchObject({ status: 'broadcasting', rbfReplacesPendingTxId: 'pending-aaaa' });
        expect([...h.rows.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: REPLACEMENT, status: 'queued', rbfReplacesPendingTxId: 'pending-aaaa' }),
        ]));
    });

    it('refuses a second replacement after a relaunch with no saved queue', async () => {
        const first = harness();
        first.broadcastTx.mockRejectedValueOnce(new Error('ETIMEDOUT'));
        await call(first.host, {});

        const relaunched = harness([...first.rows.values()]);
        const again = await call(relaunched.host, {});

        expect(again.ok).toBe(false);
        expect(again.error.message).toMatch(/already waiting in the queued-transactions banner/);
        expect(relaunched.signPsbt).not.toHaveBeenCalled();
    });

    it('retires the original when a replacement rebuilt from the vault alone lands', async () => {
        const first = harness();
        first.broadcastTx.mockRejectedValueOnce(new Error('ETIMEDOUT'));
        await call(first.host, {});

        const relaunched = harness([...first.rows.values()]);
        const [entry] = await queueOf(relaunched.host);
        expect(entry).toMatchObject({ txid: REPLACEMENT, rbfReplacesPendingTxId: 'pending-aaaa' });

        const sent = await relaunched.host.handle({ type: 'broadcast.queue.broadcast', request: { walletId: WALLET, id: entry.id } });
        expect(sent.ok, JSON.stringify(sent.error)).toBe(true);
        expect([...relaunched.rows.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: ORIGINAL, status: 'rbf-replaced', rbfReplacement: REPLACEMENT }),
        ]));
    });

    it('settles a speedup the node already holds as delivered', async () => {
        const h = harness();
        h.broadcastTx.mockRejectedValueOnce(new Error('Encoder RPC error: txn-already-known'));
        const response = await call(h.host, {});

        expect(response.ok, JSON.stringify(response.error)).toBe(true);
        expect(response.result.replacementTxHash).toBe(REPLACEMENT);
        const rows = [...h.rows.values()];
        expect(rows).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: REPLACEMENT, status: 'broadcast' }),
            expect.objectContaining({ txid: ORIGINAL, status: 'rbf-replaced', rbfReplacement: REPLACEMENT }),
        ]));
        expect(rows.some((row) => row.txid === REPLACEMENT && row.status === 'failed')).toBe(false);
    });

    it('settles a cancel whose already-in-mempool answer sits in a nested cause', async () => {
        const h = harness();
        h.broadcastTx.mockRejectedValueOnce(Object.assign(new Error('broadcast failed'), {
            cause: new Error('txn-already-in-mempool'),
        }));
        const response = await call(h.host, { strategy: 'cancel', acknowledgeActionLoss: true });

        expect(response.ok, JSON.stringify(response.error)).toBe(true);
        const rows = [...h.rows.values()];
        expect(rows).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: REPLACEMENT, status: 'broadcast' }),
            expect.objectContaining({ txid: ORIGINAL, status: 'rbf-replaced', rbfReplacement: REPLACEMENT }),
        ]));
        expect(rows.some((row) => row.txid === REPLACEMENT && row.status === 'failed')).toBe(false);
    });

    it('still records a spent-input rejection as failed', async () => {
        const h = harness();
        h.broadcastTx.mockRejectedValueOnce(new Error('bad-txns-inputs-missingorspent'));
        const response = await call(h.host, {});

        expect(response.ok).toBe(false);
        expect(response.error.name).toBe('BroadcastFailedPermanentError');
        expect(await queueOf(h.host)).toEqual([]);
        expect([...h.rows.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({ txid: REPLACEMENT, status: 'failed' }),
            expect.objectContaining({ txid: ORIGINAL, status: 'broadcast', rbfReplacement: null }),
        ]));
    });
});

describe('tx.replace beside a record kept only for its reveal', () => {
    it('reads the live record of the same transaction', async () => {
        const kept = pending(ORIGINAL, 'cancel-psbt', { id: 'kept', status: 'failed', revealKept: true });
        const h = harness([kept, pending(ORIGINAL, 'original-psbt')]);
        const response = await call(h.host, {});
        expect(response.ok, JSON.stringify(response.error)).toBe(true);
    });
});

describe('tx.replace under a freeze armed while the signer waits', () => {
    it('signs nothing further and broadcasts nothing when panic mode arms during the sign', async () => {
        localStorage.clear();
        __resetPanicModePersistenceForTests();
        try {
            const h = harness();
            // A hardware prompt or a slow unlock holds the sign; the user arms
            // panic mode from another window meanwhile.
            h.signPsbt.mockImplementationOnce(async () => {
                activatePanicMode();
                return { signedPsbtHex: 'signed-replacement', txHex: SIGNED_TX, txid: REPLACEMENT };
            });
            const response = await call(h.host, {});

            expect(response.ok).toBe(false);
            expect(response.error.name).toBe('PanicModeActiveError');
            expect(h.broadcastTx).not.toHaveBeenCalled();
            expect([...h.rows.values()].some((row) => row.txid === REPLACEMENT)).toBe(false);
            expect(h.rows.get('pending-aaaa')).toMatchObject({ status: 'broadcast', rbfReplacement: null });
        } finally {
            __resetPanicModePersistenceForTests();
            localStorage.clear();
        }
    });

    it('broadcasts nothing when the active network changes during the sign', async () => {
        const h = harness();
        h.signPsbt.mockImplementationOnce(async () => {
            h.setActiveNetwork('mainnet');
            return { signedPsbtHex: 'signed-replacement', txHex: SIGNED_TX, txid: REPLACEMENT };
        });

        const response = await call(h.host, {});

        expect(response).toMatchObject({ ok: false, error: { name: 'ActiveNetworkChangedError' } });
        expect(h.broadcastTx).not.toHaveBeenCalled();
        expect([...h.rows.values()].some((row) => row.txid === REPLACEMENT)).toBe(false);
        expect(h.rows.get('pending-aaaa')).toMatchObject({ status: 'broadcast', rbfReplacement: null });
    });

    it('retires the replacement when the network changes during its checkpoint', async () => {
        const h = harness();
        const write = h.put.getMockImplementation();
        h.put.mockImplementation(async (row) => {
            const result = await write(row);
            if (row.txid === REPLACEMENT && row.status === 'broadcasting') {
                h.setActiveNetwork('mainnet');
            }
            return result;
        });

        const response = await call(h.host, {});

        expect(response).toMatchObject({ ok: false, error: { name: 'ActiveNetworkChangedError' } });
        expect(h.broadcastTx).not.toHaveBeenCalled();
        expect([...h.rows.values()].find((row) => row.txid === REPLACEMENT))
            .toMatchObject({ status: 'failed' });
        expect(h.rows.get('pending-aaaa')).toMatchObject({ status: 'broadcast', rbfReplacement: null });
    });
});

describe('tx.replace when the vault refuses a write after the send', () => {
    // Every vault write after the bytes went out is refused until `heal` runs.
    function refusingAfterSend(h) {
        const state = { refuse: false };
        h.broadcastTx.mockImplementation(async () => {
            state.refuse = true;
            return { txid: REPLACEMENT };
        });
        h.put.mockImplementation(async (row) => {
            if (state.refuse) throw new Error('VaultStateError: vault is closed');
            h.rows.set(row.id, row);
            return row;
        });
        return { heal: () => { state.refuse = false; } };
    }

    it('reports the landed replacement and owes its settlement instead of throwing', async () => {
        const h = harness();
        refusingAfterSend(h);
        const response = await call(h.host, {});

        expect(response.ok, JSON.stringify(response.error)).toBe(true);
        expect(response.result.replacementTxHash).toBe(REPLACEMENT);
        expect(h.rows.get('pending-aaaa')).toMatchObject({ status: 'broadcast', rbfReplacement: null });
        expect([...h.rows.values()].find((row) => row.txid === REPLACEMENT)).toMatchObject({ status: 'broadcasting' });
    });

    it('settles the owed replacement and is not blocked by it once the vault recovers', async () => {
        const h = harness();
        const { heal } = refusingAfterSend(h);
        await call(h.host, {});
        heal();

        const again = await call(h.host, {});
        expect(again.error?.message ?? '').not.toMatch(/already waiting in the queued-transactions banner/);
        expect([...h.rows.values()].find((row) => row.txid === REPLACEMENT)).toMatchObject({ status: 'broadcast' });
    });

    it('still raises the missing-txid error when the failed marker is refused', async () => {
        const h = harness();
        h.broadcastTx.mockImplementation(async () => {
            h.put.mockImplementation(async () => { throw new Error('VaultStateError: vault is closed'); });
            return {};
        });
        const response = await call(h.host, {});

        expect(response.ok).toBe(false);
        expect(response.error.message).toMatch(/did not return a txid/);
    });
});
