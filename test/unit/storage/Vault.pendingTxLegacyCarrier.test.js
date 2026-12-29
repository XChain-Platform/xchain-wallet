// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { payments, networks, Psbt, Transaction } from 'bitcoinjs-lib';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { createPendingTx } from '../../../packages/core/src/schemas/pendingTx.js';

const KEY = new Uint8Array(32).fill(41);
const NETWORK = networks.regtest;

function legacyP2shRecord() {
    const redeem = Buffer.from(`20${'ab'.repeat(32)}7551`, 'hex');
    const committed = payments.p2sh({ redeem: { output: redeem, network: NETWORK }, network: NETWORK }).output;
    const commit = new Transaction();
    commit.version = 2;
    commit.addInput(Buffer.alloc(32, 7), 0, 0xfffffffd);
    commit.addOutput(committed, 10_000);
    const reveal = new Psbt({ network: NETWORK });
    reveal.addInput({
        hash: commit.getId(), index: 0, sequence: 0xfffffffd,
        nonWitnessUtxo: commit.toBuffer(), redeemScript: redeem,
    });
    reveal.addOutput({ script: Buffer.from(`0014${'22'.repeat(20)}`, 'hex'), value: 9_000 });
    return {
        ...createPendingTx({
            chain: 'bitcoin', network: 'regtest', fromAddress: 'from', toAddress: null,
            action: 'ISSUE', actionSummary: 'Issue TOKEN', psbtHex: reveal.toHex(),
        }),
        status: 'broadcast',
        rbf: true,
        txHex: commit.toHex(),
        txid: commit.getId(),
        revealTxHex: '00',
        revealTxid: '11'.repeat(32),
    };
}

function legacyP2wshRecord() {
    const witnessScript = Buffer.from(`20${'cd'.repeat(32)}7551`, 'hex');
    const committed = payments.p2wsh({ redeem: { output: witnessScript, network: NETWORK }, network: NETWORK }).output;
    const commit = new Transaction();
    commit.version = 2;
    commit.addInput(Buffer.alloc(32, 9), 0, 0xfffffffd);
    commit.addOutput(committed, 10_000);
    const reveal = new Psbt({ network: NETWORK });
    reveal.addInput({
        hash: commit.getId(), index: 0, sequence: 0xfffffffd,
        witnessUtxo: { script: committed, value: 10_000 }, witnessScript,
    });
    reveal.addOutput({ script: Buffer.from(`0014${'33'.repeat(20)}`, 'hex'), value: 9_000 });
    return {
        ...legacyP2shRecord(),
        psbtHex: reveal.toHex(),
        txHex: commit.toHex(),
        txid: commit.getId(),
        revealTxid: '22'.repeat(32),
    };
}

function legacyRawP2shRecord() {
    const legacy = legacyP2shRecord();
    const commit = Transaction.fromHex(legacy.txHex);
    const reveal = new Transaction();
    reveal.version = 2;
    reveal.addInput(commit.getHash(), 0, 0xfffffffd, Buffer.from('01', 'hex'));
    reveal.addOutput(Buffer.from(`0014${'44'.repeat(20)}`, 'hex'), 9_000);
    return {
        ...legacy,
        psbtHex: '70736274ff',
        revealTxHex: reveal.toHex(),
        revealTxid: reveal.getId(),
    };
}

describe('legacy PendingTx carrier normalization', () => {
    it('infers P2SH from the reveal input in the exact legacy two-transaction record shape', async () => {
        const vault = new Vault({ backend: new InMemoryBackend(), masterKey: KEY });
        await vault.open();
        const legacy = legacyP2shRecord();
        expect(legacy).not.toHaveProperty('carrier');
        expect(legacy).not.toHaveProperty('commitPsbtHex');
        expect(legacy).not.toHaveProperty('revealPsbtHex');
        await vault.pendingTxs.put(legacy);

        expect(await vault.pendingTxs.get(legacy.id)).toMatchObject({ carrier: 'P2SH' });
        expect((await vault.pendingTxs.list())[0]).toMatchObject({ carrier: 'P2SH' });
    });

    it('leaves an unprovable legacy two-transaction carrier unresolved', async () => {
        const vault = new Vault({ backend: new InMemoryBackend(), masterKey: KEY });
        await vault.open();
        const legacy = {
            ...legacyP2shRecord(),
            psbtHex: '70736274ff',
            txHex: '00',
            revealTxHex: '00',
        };
        await vault.pendingTxs.put(legacy);

        expect(await vault.pendingTxs.get(legacy.id)).not.toHaveProperty('carrier');
    });

    it.each([
        ['P2WSH reveal input', legacyP2wshRecord(), 'P2WSH'],
        ['stored commit and reveal transactions', legacyRawP2shRecord(), 'P2SH'],
        ['stored action encoding', {
            ...legacyP2shRecord(),
            psbtHex: '70736274ff',
            txHex: '00',
            revealTxHex: '00',
            params: { encoding: 'TAPROOT' },
        }, 'TAPROOT'],
    ])('infers %s without the new paired-PSBT fields', async (_label, legacy, carrier) => {
        const vault = new Vault({ backend: new InMemoryBackend(), masterKey: KEY });
        await vault.open();
        await vault.pendingTxs.put(legacy);

        expect(await vault.pendingTxs.get(legacy.id)).toMatchObject({ carrier });
    });
});
