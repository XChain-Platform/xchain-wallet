// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import bitcoin from 'bitcoinjs-lib';
import { signedTxFor } from '../../helpers/signedTx.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';

const CHAIN = 'bitcoin-regtest';
const WALLET = 'wallet-1';
const SOURCE = bitcoin.payments.p2wpkh({
    hash: Buffer.alloc(20, 0x22),
    network: bitcoin.networks.regtest,
}).address;
const ROTATED = bitcoin.payments.p2wpkh({
    hash: Buffer.alloc(20, 0x33),
    network: bitcoin.networks.regtest,
}).address;
const PARENT_INPUT = '11'.repeat(32);
const CHANGE_SCRIPT = `0014${'22'.repeat(20)}`;
const ROTATED_SCRIPT = `0014${'33'.repeat(20)}`;
const SIGNED = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const CHILD_TXID = bitcoin.Transaction.fromHex(SIGNED.txHex).getId();

function parentTransaction(change = 8_000, changeScript = CHANGE_SCRIPT, parentInput = PARENT_INPUT) {
    const tx = new bitcoin.Transaction();
    tx.version = 2;
    tx.addInput(Buffer.from(parentInput, 'hex').reverse(), 0, 0xffffffff);
    tx.addOutput(bitcoin.script.compile([bitcoin.opcodes.OP_RETURN, Buffer.from('x')]), 0);
    tx.addOutput(Buffer.from(changeScript, 'hex'), change);
    return tx;
}

function harness({
    chainId = CHAIN,
    coin = 'bitcoin',
    networkKind = 'regtest',
    feeStrategy = { rbfSupported: true },
    getFeeTiers,
    change = 8_000,
    changeAddress = SOURCE,
    changeScript = CHANGE_SCRIPT,
    fundingUtxos = [],
    extraAddresses = [],
    parentInput = PARENT_INPUT,
    recordOver = () => ({}),
    extraPsbts = {},
} = {}) {
    const parentTx = parentTransaction(change, changeScript, parentInput);
    const parentTxid = parentTx.getId();
    const parent = {
        inputs: [{
            prevTxHash: parentInput,
            prevTxIndex: 0,
            sequence: 0xffffffff,
            value: change + 2_000,
            scriptPubKeyHex: CHANGE_SCRIPT,
        }],
        outputs: [
            { address: null, scriptType: 'nulldata', scriptPubKeyHex: parentTx.outs[0].script.toString('hex'), value: 0 },
            { address: changeAddress, scriptType: 'p2wpkh', scriptPubKeyHex: changeScript, value: change },
        ],
    };
    const rows = new Map([['pending-parent', {
        id: 'pending-parent',
        chain: coin,
        network: networkKind,
        fromAddress: SOURCE,
        toAddress: null,
        action: 'ISSUE',
        actionSummary: 'Issue TOKEN',
        psbtHex: 'parent-psbt',
        txHex: parentTx.toHex(),
        txid: parentTxid,
        status: 'broadcast',
        rbf: false,
        ...recordOver(parentTx),
    }]]);
    const put = vi.fn(async (row) => { rows.set(row.id, row); return row; });
    const createTx = vi.fn(async () => ({ psbt: 'child-psbt' }));
    const broadcastTx = vi.fn(async () => ({ txid: CHILD_TXID }));
    const signPsbt = vi.fn(async () => ({ txHex: SIGNED.txHex, txid: CHILD_TXID }));
    const decomposePsbt = vi.fn((value) => {
        if (value === 'parent-psbt') return parent;
        if (extraPsbts[value]) return extraPsbts[value];
        if (value === 'child-psbt') {
            const plan = createTx.mock.calls.at(-1)[0];
            return {
                inputs: [{
                    prevTxHash: parentTxid,
                    prevTxIndex: 1,
                    sequence: 0xfffffffd,
                    value: change,
                    scriptPubKeyHex: changeScript,
                }],
                outputs: [{
                    address: SOURCE,
                    scriptType: 'p2wpkh',
                    scriptPubKeyHex: CHANGE_SCRIPT,
                    value: plan.customOutputs[0].value,
                }],
            };
        }
        const parsed = bitcoin.Psbt.fromHex(value, { network: bitcoin.networks.regtest });
        return {
            inputs: parsed.txInputs.map((input, index) => ({
                prevTxHash: Buffer.from(input.hash).reverse().toString('hex'),
                prevTxIndex: input.index,
                sequence: input.sequence,
                value: parsed.data.inputs[index].witnessUtxo.value,
                scriptPubKeyHex: parsed.data.inputs[index].witnessUtxo.script.toString('hex'),
            })),
            outputs: parsed.txOutputs.map((output) => ({
                address: bitcoin.address.fromOutputScript(output.script, bitcoin.networks.regtest),
                value: output.value,
            })),
        };
    });
    const sdk = {
        ...(getFeeTiers ? { getFeeTiers } : {}),
        encoder: {
            createTx,
            broadcastTx,
            getUTXOs: vi.fn(async () => ({ utxos: fundingUtxos })),
        },
        wallet: {
            decomposePsbt,
            getBitcoinNetwork: () => ({ ...bitcoin.networks.regtest, dustThreshold: 546 }),
        },
    };
    const vault = {
        wallets: { get: vi.fn(async () => ({ id: WALLET, importedKeys: [] })) },
        accounts: { findBy: vi.fn(async () => [{ id: 'account-1', walletId: WALLET }]) },
        addresses: { list: vi.fn(async () => [{
            id: 'address-1',
            accountId: 'account-1',
            chain: coin,
            network: networkKind,
            address: SOURCE,
            publicKey: '02'.padEnd(66, '1'),
            derivationPath: "m/84'/1'/0'/0/0",
            source: 'hd',
        }, ...extraAddresses]) },
        pendingTxs: {
            list: vi.fn(async () => [...rows.values()]),
            get: vi.fn(async (id) => rows.get(id) ?? null),
            findBy: vi.fn(async (field, value) => [...rows.values()].filter((row) => row[field] === value)),
            put,
            update: vi.fn(async (id, decide) => {
                const next = decide(rows.get(id) ?? null);
                if (!next) return false;
                await put(next);
                return true;
            }),
        },
        settings: { get: vi.fn(async () => ({ activeNetwork: networkKind })) },
    };
    const descriptor = {
        id: chainId,
        coin,
        networkKind,
        displayName: 'Bitcoin Regtest',
        addressTypes: ['p2pkh', 'p2wpkh'],
        feeStrategy,
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: {
            get: (id) => (id === chainId ? descriptor : null),
            chainIdFor: () => chainId,
        },
        sdkRegistry: { get: () => sdk },
        signerPool: { get: () => ({ signPsbt }), has: () => true },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const call = (request = {}) => host.handle({
        type: 'tx.cpfp',
        request: { chainId, walletId: WALLET, txid: parentTxid, feeRate: 10, ...request },
    });
    return {
        call, rows, put, createTx, broadcastTx, signPsbt, parentTxid,
        getUTXOs: sdk.encoder.getUTXOs,
    };
}

describe('tx.cpfp background route', () => {
    it('previews without signing, then signs, broadcasts, and links a child pending entry', async () => {
        const h = harness();

        const preview = await h.call({ preview: true });
        expect(preview, JSON.stringify(preview.error)).toMatchObject({
            ok: true,
            result: { method: 'cpfp', originalFee: '0.00002' },
        });
        expect(h.createTx).not.toHaveBeenCalled();
        expect(h.signPsbt).not.toHaveBeenCalled();

        const sent = await h.call();
        expect(sent).toMatchObject({
            ok: true,
            result: { method: 'cpfp', childTxHash: CHILD_TXID, replacementTxHash: CHILD_TXID },
        });
        expect(h.createTx).not.toHaveBeenCalled();
        expect(h.signPsbt).toHaveBeenCalledTimes(1);
        expect(h.broadcastTx).toHaveBeenCalledWith(SIGNED.txHex);
        expect(h.rows.get('pending-parent')).toMatchObject({ status: 'broadcast', rbf: false });
        expect([...h.rows.values()]).toEqual(expect.arrayContaining([
            expect.objectContaining({
                txid: CHILD_TXID,
                parentTxid: h.parentTxid,
                status: 'broadcast',
                rbf: true,
            }),
        ]));
    });

    it('adds confirmed same-address inputs when parent change cannot fund the package', async () => {
        const h = harness({
            change: 1_000,
            fundingUtxos: [{
                txid: '55'.repeat(32),
                vout: 2,
                value: 5_000,
                scriptPubKey: CHANGE_SCRIPT,
                confirmations: 4,
            }],
        });

        const sent = await h.call();

        expect(sent, JSON.stringify(sent.error)).toMatchObject({ ok: true });
        expect(h.getUTXOs).toHaveBeenCalledWith(SOURCE);
        const signedPsbt = bitcoin.Psbt.fromHex(h.signPsbt.mock.calls[0][0].psbtHex, {
            network: bitcoin.networks.regtest,
        });
        expect(signedPsbt.txInputs).toHaveLength(2);
        expect(Buffer.from(signedPsbt.txInputs[1].hash).reverse().toString('hex')).toBe('55'.repeat(32));
    });

    it('never funds the child with a coin another pending wallet transaction spends', async () => {
        const spender = new bitcoin.Transaction();
        spender.version = 2;
        spender.addInput(Buffer.from('55'.repeat(32), 'hex').reverse(), 2, 0xfffffffd);
        spender.addOutput(Buffer.from(CHANGE_SCRIPT, 'hex'), 4_000);
        const h = harness({
            change: 1_000,
            fundingUtxos: [
                { txid: '55'.repeat(32), vout: 2, value: 5_000, scriptPubKey: CHANGE_SCRIPT, confirmations: 4 },
                { txid: '77'.repeat(32), vout: 0, value: 5_000, scriptPubKey: CHANGE_SCRIPT, confirmations: 4 },
            ],
        });
        h.rows.set('pending-other', {
            id: 'pending-other',
            chain: 'bitcoin',
            network: 'regtest',
            fromAddress: SOURCE,
            toAddress: null,
            action: 'SEND',
            actionSummary: 'Send TOKEN',
            psbtHex: '',
            txHex: spender.toHex(),
            txid: spender.getId(),
            status: 'broadcast',
            rbf: true,
        });

        const sent = await h.call();

        expect(sent, JSON.stringify(sent.error)).toMatchObject({ ok: true });
        const child = bitcoin.Psbt.fromHex(h.signPsbt.mock.calls[0][0].psbtHex, { network: bitcoin.networks.regtest });
        expect(child.txInputs).toHaveLength(2);
        expect(Buffer.from(child.txInputs[1].hash).reverse().toString('hex')).toBe('77'.repeat(32));
    });

    it('pays for the unconfirmed commit of a P2SH reveal it speeds up', async () => {
        const commitTx = new bitcoin.Transaction();
        commitTx.version = 2;
        commitTx.addInput(Buffer.from('99'.repeat(32), 'hex').reverse(), 0, 0xfffffffd);
        commitTx.ins[0].witness = [Buffer.alloc(72), Buffer.alloc(33)];
        commitTx.addOutput(Buffer.from(`a914${'66'.repeat(20)}87`, 'hex'), 10_000);
        commitTx.addOutput(Buffer.from(CHANGE_SCRIPT, 'hex'), 89_454);
        const commitTxid = commitTx.getId();
        const commit = {
            inputs: [{ prevTxHash: '99'.repeat(32), prevTxIndex: 0, sequence: 0xfffffffd, value: 100_000, scriptPubKeyHex: CHANGE_SCRIPT }],
            outputs: [
                { address: null, scriptType: 'p2sh', scriptPubKeyHex: `a914${'66'.repeat(20)}87`, value: 10_000 },
                { address: SOURCE, scriptType: 'p2wpkh', scriptPubKeyHex: CHANGE_SCRIPT, value: 89_454 },
            ],
        };
        const options = (pair) => ({
            change: 20_000,
            parentInput: commitTxid,
            extraPsbts: { 'commit-psbt': commit },
            recordOver: (revealTx) => (pair ? {
                carrier: 'P2SH',
                commitTxid,
                commitPsbtHex: 'commit-psbt',
                revealPsbtHex: 'parent-psbt',
                txHex: commitTx.toHex(),
                revealTxHex: revealTx.toHex(),
                revealTxid: revealTx.getId(),
            } : {}),
        });
        const single = await harness(options(false)).call({ preview: true, feeRate: 30 });
        const pair = await harness(options(true)).call({ preview: true, feeRate: 30 });

        expect(pair, JSON.stringify(pair.error)).toMatchObject({ ok: true });
        const sats = (amount) => Math.round(Number(amount) * 1e8);
        expect(sats(pair.result.feeIncrease) - sats(single.result.feeIncrease)).toBe((30 * commitTx.virtualSize()) - 546);
    });

    it('funds and signs from the rotated address that owns the parent change', async () => {
        const h = harness({
            change: 1_000,
            changeAddress: ROTATED,
            changeScript: ROTATED_SCRIPT,
            fundingUtxos: [{
                txid: '66'.repeat(32),
                vout: 1,
                value: 5_000,
                scriptPubKey: ROTATED_SCRIPT,
                confirmations: 3,
            }],
            extraAddresses: [{
                id: 'address-2',
                accountId: 'account-1',
                chain: 'bitcoin',
                network: 'regtest',
                address: ROTATED,
                publicKey: '03'.padEnd(66, '2'),
                derivationPath: "m/84'/1'/0'/1/7",
                source: 'hd',
            }],
        });

        const sent = await h.call();

        expect(sent, JSON.stringify(sent.error)).toMatchObject({ ok: true });
        expect(h.getUTXOs).toHaveBeenCalledWith(ROTATED);
        const request = h.signPsbt.mock.calls[0][0];
        const child = bitcoin.Psbt.fromHex(request.psbtHex, { network: bitcoin.networks.regtest });
        expect(bitcoin.address.fromOutputScript(child.txOutputs[0].script, bitcoin.networks.regtest)).toBe(ROTATED);
        expect(request.signingPaths).toEqual([
            { inputIndex: 0, path: "m/84'/1'/0'/1/7" },
            { inputIndex: 1, path: "m/84'/1'/0'/1/7" },
        ]);
    });

    it('keeps legacy DOGE bytes below the gate and applies descriptor parity above it', async () => {
        const options = {
            coin: 'dogecoin',
            change: 20_000,
            feeStrategy: { unit: 'sats-per-kbyte', rbfSupported: false },
            getFeeTiers: vi.fn(async () => ({ high: 10 })),
        };
        const legacy = harness({
            ...options, chainId: 'dogecoin-mainnet', networkKind: 'mainnet',
        });
        const active = harness({
            ...options, chainId: 'dogecoin-regtest', networkKind: 'regtest',
        });

        const legacyPreview = await legacy.call({ preview: true, feeRate: undefined });
        const activePreview = await active.call({ preview: true, feeRate: undefined });
        const explicitPreview = await harness({
            ...options, chainId: 'dogecoin-regtest', networkKind: 'regtest',
        }).call({ preview: true, feeRate: 10 });
        expect(activePreview, JSON.stringify(activePreview.error)).toMatchObject({ ok: true });
        expect(legacyPreview, JSON.stringify(legacyPreview.error)).toMatchObject({ ok: true });
        // Encoder tiers are per vbyte, so only the legacy path divides them by 1,000.
        expect(Number(activePreview.result.feeIncrease))
            .toBeGreaterThan(Number(legacyPreview.result.feeIncrease) * 100);
        expect(explicitPreview.result.feeIncrease).toBe(activePreview.result.feeIncrease);

        await legacy.call({ feeRate: undefined });
        await active.call({ feeRate: undefined });
        const legacyPsbt = bitcoin.Psbt.fromHex(legacy.signPsbt.mock.calls[0][0].psbtHex, {
            network: bitcoin.networks.regtest,
        });
        const activePsbt = bitcoin.Psbt.fromHex(active.signPsbt.mock.calls[0][0].psbtHex, {
            network: bitcoin.networks.regtest,
        });
        expect(legacyPsbt.txInputs[0].sequence).toBe(0xfffffffd);
        expect(activePsbt.txInputs[0].sequence).toBe(0xffffffff);
        expect([...legacy.rows.values()].at(-1).rbf).toBe(true);
        expect([...active.rows.values()].at(-1).rbf).toBe(false);
    });
});
