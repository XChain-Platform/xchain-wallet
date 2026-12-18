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
const SOURCE = 'bcrt1qwallet';
const PARENT_INPUT = '11'.repeat(32);
const CHANGE_SCRIPT = `0014${'22'.repeat(20)}`;
const SIGNED = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const CHILD_TXID = bitcoin.Transaction.fromHex(SIGNED.txHex).getId();

function parentTransaction() {
    const tx = new bitcoin.Transaction();
    tx.version = 2;
    tx.addInput(Buffer.from(PARENT_INPUT, 'hex').reverse(), 0, 0xffffffff);
    tx.addOutput(bitcoin.script.compile([bitcoin.opcodes.OP_RETURN, Buffer.from('x')]), 0);
    tx.addOutput(Buffer.from(CHANGE_SCRIPT, 'hex'), 8_000);
    return tx;
}

function harness() {
    const parentTx = parentTransaction();
    const parentTxid = parentTx.getId();
    const parent = {
        inputs: [{
            prevTxHash: PARENT_INPUT,
            prevTxIndex: 0,
            sequence: 0xffffffff,
            value: 10_000,
            scriptPubKeyHex: CHANGE_SCRIPT,
        }],
        outputs: [
            { address: null, scriptType: 'nulldata', scriptPubKeyHex: parentTx.outs[0].script.toString('hex'), value: 0 },
            { address: SOURCE, scriptType: 'p2wpkh', scriptPubKeyHex: CHANGE_SCRIPT, value: 8_000 },
        ],
    };
    const rows = new Map([['pending-parent', {
        id: 'pending-parent',
        chain: 'bitcoin',
        network: 'regtest',
        fromAddress: SOURCE,
        toAddress: null,
        action: 'ISSUE',
        actionSummary: 'Issue TOKEN',
        psbtHex: 'parent-psbt',
        txHex: parentTx.toHex(),
        txid: parentTxid,
        status: 'broadcast',
        rbf: false,
    }]]);
    const put = vi.fn(async (row) => { rows.set(row.id, row); return row; });
    const createTx = vi.fn(async () => ({ psbt: 'child-psbt' }));
    const broadcastTx = vi.fn(async () => ({ txid: CHILD_TXID }));
    const signPsbt = vi.fn(async () => ({ txHex: SIGNED.txHex, txid: CHILD_TXID }));
    const decomposePsbt = vi.fn((value) => {
        if (value === 'parent-psbt') return parent;
        if (value === 'child-psbt') {
            const plan = createTx.mock.calls.at(-1)[0];
            return {
                inputs: [{
                    prevTxHash: parentTxid,
                    prevTxIndex: 1,
                    sequence: 0xfffffffd,
                    value: 8_000,
                    scriptPubKeyHex: CHANGE_SCRIPT,
                }],
                outputs: [{
                    address: SOURCE,
                    scriptType: 'p2wpkh',
                    scriptPubKeyHex: CHANGE_SCRIPT,
                    value: plan.customOutputs[0].value,
                }],
            };
        }
        throw new Error(`unexpected PSBT ${value}`);
    });
    const sdk = {
        encoder: { createTx, broadcastTx },
        wallet: {
            decomposePsbt,
            getBitcoinNetwork: () => ({ dustThreshold: 546 }),
        },
    };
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
        }]) },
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
        settings: { get: vi.fn(async () => ({ activeNetwork: 'regtest' })) },
    };
    const descriptor = {
        id: CHAIN,
        coin: 'bitcoin',
        networkKind: 'regtest',
        displayName: 'Bitcoin Regtest',
        addressTypes: ['p2pkh', 'p2wpkh'],
        feeStrategy: { rbfSupported: true },
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: {
            get: (id) => (id === CHAIN ? descriptor : null),
            chainIdFor: () => CHAIN,
        },
        sdkRegistry: { get: () => sdk },
        signerPool: { get: () => ({ signPsbt }), has: () => true },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const call = (request = {}) => host.handle({
        type: 'tx.cpfp',
        request: { chainId: CHAIN, walletId: WALLET, txid: parentTxid, feeRate: 10, ...request },
    });
    return { call, rows, put, createTx, broadcastTx, signPsbt, parentTxid };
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
        expect(h.createTx).toHaveBeenCalledWith(expect.objectContaining({
            rbf: true,
            options: { exactInputs: true },
            utxos: [expect.objectContaining({ txid: h.parentTxid, vout: 1 })],
            customOutputs: [expect.objectContaining({ address: SOURCE })],
        }));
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
});
