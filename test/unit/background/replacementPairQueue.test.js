// @vitest-environment node

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Queue a replacement commit whose broadcast failed with its new reveal, and send both.

import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crypto, initEccLib, networks, opcodes, payments, Psbt, script as bscript, Transaction } from 'bitcoinjs-lib';
import { encode as encodeWif } from 'wif';
import { TEST_KEYS, pubkeyOf } from '../../helpers/hwSignedReply.js';
import { trackerFor } from '../../helpers/signedTx.js';
import { requireSdkDeep, resolveSdkDeep } from '../../helpers/sdkDeepPaths.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';

initEccLib(createRequire(resolveSdkDeep('wallet').filename)('@bitcoinerlab/secp256k1'));

const CHAIN = 'bitcoin-regtest';
const N = networks.regtest;
const PUBKEY = Buffer.from(pubkeyOf(TEST_KEYS[0]), 'hex');
const WIF = encodeWif({ version: N.wif, privateKey: Buffer.from(TEST_KEYS[0], 'hex'), compressed: true });
const { address: SOURCE, output: OWN } = payments.p2wpkh({ hash: crypto.hash160(PUBKEY), network: N });
const FUNDING = { txid: 'bb'.repeat(32), vout: 0, value: 100_000 };

/** Build the commit and reveal PSBTs of a sent Taproot action. */
function sentPair() {
    const { ENVELOPE_MAGIC, deriveEnvelopeCommit } = requireSdkDeep('cosignerEnvelope');
    const internalXOnly = PUBKEY.subarray(1);
    const envelope = deriveEnvelopeCommit({
        internalXOnly,
        envelopeScript: bscript.compile([
            opcodes.OP_0, opcodes.OP_IF, ENVELOPE_MAGIC, Buffer.from([0]), Buffer.alloc(300, 7),
            opcodes.OP_ENDIF, internalXOnly, opcodes.OP_CHECKSIG,
        ]),
        network: N,
    });
    const commit = new Psbt({ network: N });
    commit.addInput({ hash: FUNDING.txid, index: FUNDING.vout, sequence: 0xfffffffd, witnessUtxo: { script: OWN, value: FUNDING.value } });
    commit.addOutput({ script: envelope.output, value: 1_092 });
    commit.addOutput({ script: OWN, value: 98_362 });
    const commitTxid = Transaction.fromBuffer(commit.data.globalMap.unsignedTx.toBuffer()).getId();
    const reveal = new Psbt({ network: N });
    reveal.addInput({
        hash: commitTxid, index: 0, sequence: 0xfffffffd, witnessUtxo: { script: envelope.output, value: 1_092 },
        tapLeafScript: [{ leafVersion: 0xc0, script: envelope.script, controlBlock: envelope.controlBlock }],
    });
    reveal.addOutput({ script: OWN, value: 546 });
    return { commitPsbtHex: commit.toHex(), revealPsbtHex: reveal.toHex(), commitTxid, envelope };
}

function harness() {
    const pair = sentPair();
    const Wallet = requireSdkDeep('wallet');
    const wallet = new Wallet(CHAIN);
    const rows = new Map([['sent', {
        id: 'sent', chain: 'bitcoin', network: 'regtest', fromAddress: SOURCE, toAddress: null,
        action: 'DEPLOY', actionSummary: 'Deploy', carrier: 'TAPROOT', status: 'broadcast', rbf: true, rbfReplacement: null,
        psbtHex: pair.revealPsbtHex, txHex: '00'.repeat(250), txid: 'dd'.repeat(32),
        commitTxid: pair.commitTxid, commitPsbtHex: pair.commitPsbtHex, revealPsbtHex: pair.revealPsbtHex,
    }]]);
    const signed = [];
    const signPsbt = vi.fn(async ({ psbtHex, envelopeReveal }) => {
        const out = envelopeReveal ? wallet.signEnvelopeRevealPsbt(psbtHex, WIF) : wallet.signPsbt(psbtHex, WIF);
        signed.push(out.txHex);
        return { signedPsbtHex: out.psbtHex, txHex: out.txHex, txid: out.txid };
    });
    const broadcastTx = vi.fn(async (hex) => ({ txid: Transaction.fromHex(hex).getId() }));
    const sdk = {
        encoder: {
            createTx: vi.fn(), broadcastTx, rpc: async () => ({ released: true }),
            getUTXOs: trackerFor([{ prevTxHash: FUNDING.txid, prevTxIndex: FUNDING.vout, scriptPubKeyHex: OWN.toString('hex'), value: FUNDING.value }], N).getUTXOs,
        },
        decoder: {
            decodeActionStringFromPsbt: () => ({ ok: true, actionString: 'DEPLOY|0|code' }),
            decodeActionFromPsbt: () => ({ ok: true, actionString: 'DEPLOY|0|code' }),
        },
        wallet,
    };
    const storage = new Map();
    vi.stubGlobal('localStorage', {
        getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, String(value)); },
    });
    const descriptor = { id: CHAIN, coin: 'bitcoin', networkKind: 'regtest', displayName: 'Bitcoin Regtest', feeStrategy: { rbfSupported: true } };
    const host = createBackgroundHost({
        vault: {
            wallets: { get: async (id) => ({ id, importedKeys: [] }) },
            accounts: { findBy: async () => [{ id: 'account', walletId: 'w' }] },
            addresses: { list: async () => [{
                id: 'address', accountId: 'account', chain: 'bitcoin', network: 'regtest', address: SOURCE,
                publicKey: PUBKEY.toString('hex'), derivationPath: "m/84'/1'/0'/0/0", source: 'hd',
            }] },
            pendingTxs: {
                list: async () => [...rows.values()],
                get: async (id) => rows.get(id) ?? null,
                findBy: async (field, value) => [...rows.values()].filter((row) => row[field] === value),
                put: async (row) => { rows.set(row.id, row); },
                update: async (id, decide) => {
                    const next = decide(rows.get(id) ?? null);
                    if (next != null) rows.set(id, next);
                    return next != null;
                },
            },
            settings: { get: async () => ({ activeNetwork: 'regtest' }) },
        },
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
    const speedUp = () => host.handle({ type: 'tx.replace', request: {
        chainId: CHAIN, walletId: 'w', originalTxHash: pair.commitTxid, strategy: 'speedup',
    } });
    const queue = async () => (await host.handle({ type: 'broadcast.queue.list', request: { walletId: 'w' } })).result;
    const sendNow = (id) => host.handle({ type: 'broadcast.queue.broadcast', request: { walletId: 'w', id } });
    const cpfp = () => host.handle({ type: 'tx.cpfp', request: { chainId: CHAIN, walletId: 'w', txid: pair.commitTxid } });
    return { speedUp, cpfp, broadcastTx, signed, rows, queue, sendNow, commitTxid: pair.commitTxid };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('a replacement commit whose broadcast failed', () => {
    it.each([
        ['a network failure', (tx) => tx.mockRejectedValueOnce(new Error('connect ETIMEDOUT'))],
        ['a reply without a txid', (tx) => tx.mockResolvedValueOnce({})],
    ])('sends the new commit and then the new reveal from the queue after %s', async (_name, refuse) => {
        const h = harness();
        refuse(h.broadcastTx);
        const response = await h.speedUp();
        expect(response.ok).toBe(false);
        expect(h.signed).toHaveLength(2);
        const [commit, reveal] = h.signed.map((hex) => Transaction.fromHex(hex).getId());
        const pending = [...h.rows.values()].find((row) => row.id !== 'sent');
        expect(pending).toMatchObject({ status: 'queued', txid: commit, revealTxid: reveal });

        const listed = await h.queue();
        const entries = Array.isArray(listed) ? listed : (listed.entries ?? listed.queue);
        expect(entries).toHaveLength(1);
        h.broadcastTx.mockClear();
        const sent = await h.sendNow(entries[0].id);

        expect(sent.ok, JSON.stringify(sent.error)).toBe(true);
        expect(h.broadcastTx.mock.calls).toEqual(h.signed.map((hex) => [hex]));
        expect(sent.result.txid).toBe(reveal);
        expect(h.rows.get(pending.id)).toMatchObject({ status: 'broadcast', txid: reveal, commitTxid: commit });
        expect(h.rows.get('sent')).toMatchObject({ status: 'rbf-replaced', rbfReplacement: reveal });
    });
});

describe('a commit a block already holds', () => {
    it.each(['speedUp', 'cpfp'])('refuses %s while its reveal still waits', async (bump) => {
        const h = harness();
        h.rows.set('sent', {
            ...h.rows.get('sent'), txid: h.commitTxid, revealTxid: 'ee'.repeat(32), commitConfirmed: true,
        });

        const response = await h[bump]();

        expect(response.ok).toBe(false);
        expect(response.error.message).toBe('This transaction is already confirmed.');
        expect(h.signed).toEqual([]);
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });
});
