// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { networks, Psbt } from 'bitcoinjs-lib';

import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { addressOfScript, signedTxFor } from '../../helpers/signedTx.js';

const WALLET = 'wallet-1';
const CHAIN = 'bitcoin-regtest';
const MULTISIGN_PSBT = Buffer.from(
    readFileSync('test/fixtures/multisign-send.psbt.txt', 'utf8').trim(),
    'base64',
).toString('hex');
const OP_RETURN_PSBT = '70736274ff01020304';
const ACTION = {
    actionString: 'SEND|0|XCHAIN|1|destination',
    action: 'SEND',
    version: 0,
    params: { TICK: 'XCHAIN', AMOUNT: '1', DESTINATION: 'destination' },
    carrier: 'OP_RETURN',
    carrierOutputs: 1,
    summary: 'Send 1 XCHAIN',
    details: [],
    warnings: [],
};

function memCollection() {
    const records = new Map();
    const copy = (value) => structuredClone(value);
    return {
        get: async (id) => (records.has(id) ? copy(records.get(id)) : null),
        put: vi.fn(async (record) => { records.set(record.id, copy(record)); }),
        update: async (id, decide) => {
            const next = decide(records.has(id) ? copy(records.get(id)) : null);
            if (next == null) return false;
            records.set(id, copy(next));
            return true;
        },
        list: async () => Array.from(records.values()).map(copy),
        delete: async (id) => records.delete(id),
        find: async (id) => (records.has(id) ? copy(records.get(id)) : null),
        findBy: async (key, value) => Array.from(records.values())
            .filter((record) => record[key] === value)
            .map(copy),
    };
}

function makeHost({ psbtHex, carrier, carrierScripts, includeCarrierMetadata = true }) {
    const outputs = [
        ...carrierScripts.map((scriptPubKeyHex) => ({
            address: null,
            scriptPubKeyHex,
            scriptType: 'unknown',
            value: carrier === 'MULTISIGN' ? 786 : 0,
        })),
        { address: 'bcrt1qrecipient', scriptPubKeyHex: `0014${'44'.repeat(20)}`, scriptType: 'p2wpkh', value: 70_000 },
    ];
    const signed = signedTxFor({
        inputs: [{ type: 'p2wpkh', value: 100_000 }],
        outputs: outputs.map((output) => ({ script: output.scriptPubKeyHex, value: output.value })),
    });
    const source = addressOfScript(signed.prevouts[0].scriptPubKeyHex, networks.regtest);
    outputs.push({
        address: source,
        scriptPubKeyHex: signed.prevouts[0].scriptPubKeyHex,
        scriptType: 'p2wpkh',
        value: 20_000,
    });
    const plan = {
        txVersion: 2,
        locktime: 0,
        inputs: signed.prevouts.map((input) => ({
            ...input,
            sequence: 0xfffffffd,
            address: source,
        })),
        outputs,
    };
    const pendingTxs = memCollection();
    const broadcastTx = vi.fn(async () => ({ txid: 'a'.repeat(64) }));
    const sdk = {
        encoder: { broadcastTx, createTx: vi.fn() },
        decoder: {
            decodeActionStringFromPsbt: vi.fn(() => ({
                ok: true,
                actionString: ACTION.actionString,
                ...(includeCarrierMetadata ? { carrier, carrierOutputs: carrierScripts.length } : {}),
            })),
            parse: vi.fn(() => ({
                ok: true,
                action: ACTION.action,
                version: ACTION.version,
                params: ACTION.params,
            })),
        },
        wallet: {
            getBitcoinNetwork: () => networks.regtest,
            decomposePsbt: vi.fn(() => plan),
        },
    };
    const vault = {
        pendingTxs,
        wallets: {
            get: async () => ({ id: WALLET, name: 'Wallet', importedKeys: [] }),
            list: async () => [{ id: WALLET, name: 'Wallet', importedKeys: [] }],
        },
        accounts: { findBy: async () => [{ id: 'account-1', walletId: WALLET }] },
        addresses: { list: async () => [{
            id: 'address-1',
            accountId: 'account-1',
            chain: 'bitcoin',
            network: 'regtest',
            address: source,
            publicKey: '02'.padEnd(66, '1'),
            derivationPath: "m/84'/1'/0'/0/0",
            source: 'hd',
        }] },
        settings: { get: async () => ({ activeNetwork: 'regtest' }), put: async () => {} },
    };
    const host = createBackgroundHost({
        vault,
        chainRegistry: {
            get: () => ({
                id: CHAIN,
                coin: 'bitcoin',
                networkKind: 'regtest',
                displayName: 'Bitcoin Regtest',
                feeStrategy: { rbfSupported: true },
            }),
            list: () => [],
            chainIdFor: () => CHAIN,
        },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: { load: async () => ({}), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    const decodedAction = { ...ACTION };
    if (includeCarrierMetadata) Object.assign(decodedAction, { carrier, carrierOutputs: carrierScripts.length });
    else {
        delete decodedAction.carrier;
        delete decodedAction.carrierOutputs;
    }
    const broadcast = () => host.handle({
        type: 'broadcast.signedTx',
        request: {
            walletId: WALLET,
            chainId: CHAIN,
            txHex: signed.txHex,
            psbtHex,
            decodedAction,
            fromAddress: 'bcrt1qwrongpickedaddress',
        },
    });
    const previewCancel = () => host.handle({
        type: 'tx.replace',
        request: {
            walletId: WALLET,
            chainId: CHAIN,
            originalTxHash: 'a'.repeat(64),
            strategy: 'cancel',
            preview: true,
            acknowledgeActionLoss: true,
        },
    });
    const previewSpeedup = () => host.handle({
        type: 'tx.replace',
        request: {
            walletId: WALLET,
            chainId: CHAIN,
            originalTxHash: 'a'.repeat(64),
            strategy: 'speedup',
            preview: true,
        },
    });
    return { broadcast, previewCancel, previewSpeedup, pendingTxs, psbtHex, source, decodedAction };
}

const OP_RETURN_SCRIPT = '6a0100';
const MULTISIGN_SCRIPTS = Psbt.fromHex(MULTISIGN_PSBT, { network: networks.bitcoin })
    .txOutputs.slice(0, 3)
    .map((output) => Buffer.from(output.script).toString('hex'));

describe('broadcast.signedTx pending replacement plan', () => {
    it.each([
        ['OP_RETURN', OP_RETURN_PSBT, [OP_RETURN_SCRIPT]],
        ['MULTISIGN', MULTISIGN_PSBT, MULTISIGN_SCRIPTS],
    ])('stores a replaceable %s PSBT plan from the transaction instead of the picked address', async (carrier, psbtHex, carrierScripts) => {
        const h = makeHost({ psbtHex, carrier, carrierScripts });

        const response = await h.broadcast();

        expect(response.ok, JSON.stringify(response.error ?? {})).toBe(true);
        const [record] = await h.pendingTxs.list();
        expect(record).toMatchObject({
            status: 'broadcast',
            rbf: true,
            psbtHex: h.psbtHex,
            fromAddress: h.source,
            action: 'SEND',
            params: ACTION.params,
            carrier,
            decodedAction: h.decodedAction,
        });
        expect(record.carrierOutputs).toHaveLength(carrierScripts.length);
        const replacementPreview = await h.previewCancel();
        expect(replacementPreview.ok, JSON.stringify(replacementPreview.error ?? {})).toBe(true);
    });

    it('infers MULTISIGN from PSBT outputs before a Speed up preview', async () => {
        const h = makeHost({
            psbtHex: MULTISIGN_PSBT,
            carrier: 'MULTISIGN',
            carrierScripts: MULTISIGN_SCRIPTS,
            includeCarrierMetadata: false,
        });

        const response = await h.broadcast();

        expect(response.ok, JSON.stringify(response.error ?? {})).toBe(true);
        const [record] = await h.pendingTxs.list();
        expect(record.carrier).toBe('MULTISIGN');
        expect(record.carrierOutputs.map((output) => output.scriptPubKeyHex)).toEqual(MULTISIGN_SCRIPTS);
        const replacementPreview = await h.previewSpeedup();
        expect(replacementPreview.ok, JSON.stringify(replacementPreview.error ?? {})).toBe(true);
    });
});
