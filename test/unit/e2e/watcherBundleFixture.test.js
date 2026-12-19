// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import bitcoin from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import {
    encodeWatcherBundle,
    watcherBundleFromParts,
} from '../../../packages/core/src/flows/watcherPsbtBundle.js';
import { readWatcherBundle, satsAsCoin } from '../../e2e/fixtures/watcherBundle.js';

const FUNDING_TXID = '11'.repeat(32);
const OTHER_TXID = '22'.repeat(32);
const SOURCE_SCRIPT = Buffer.from(`0014${'33'.repeat(20)}`, 'hex');
const CARRIER_SCRIPT = Buffer.from(`0020${'44'.repeat(32)}`, 'hex');

function commitPsbt() {
    const psbt = new bitcoin.Psbt({ network: bitcoin.networks.regtest });
    psbt.addInput({ hash: FUNDING_TXID, index: 0, witnessUtxo: { script: SOURCE_SCRIPT, value: 100_000 } });
    psbt.addOutput({ script: CARRIER_SCRIPT, value: 10_000 });
    psbt.addOutput({ script: SOURCE_SCRIPT, value: 89_143 });
    return psbt;
}

function txidOf(psbt) {
    return bitcoin.Transaction.fromBuffer(psbt.data.globalMap.unsignedTx.toBuffer()).getId();
}

function revealPsbt(spends) {
    const psbt = new bitcoin.Psbt({ network: bitcoin.networks.regtest });
    psbt.addInput({ hash: spends, index: 0, witnessUtxo: { script: CARRIER_SCRIPT, value: 10_000 } });
    psbt.addOutput({ script: SOURCE_SCRIPT, value: 7_067 });
    return psbt;
}

function exported({ commitTxid, revealSpends } = {}) {
    const commit = commitPsbt();
    const txid = txidOf(commit);
    return encodeWatcherBundle(watcherBundleFromParts({
        carrier: 'P2WSH',
        chainId: 'bitcoin-regtest',
        commitPsbtHex: commit.toHex(),
        commitTxid: commitTxid ?? txid,
        revealPsbtHex: revealPsbt(revealSpends ?? txid).toHex(),
        commitFeeSats: 857,
        revealFeeSats: 2933,
        carrierOutputSats: '10000',
        carrierScripts: [CARRIER_SCRIPT.toString('hex')],
        recovery: {},
    }));
}

describe('readWatcherBundle', () => {
    it('reads a reveal that spends the commit shipped beside it', () => {
        const read = readWatcherBundle(exported());
        expect(read.bundle.carrier).toBe('P2WSH');
        expect(read.commitTxid).toBe(read.bundle.commitTxid);
        expect(read.revealSpends).toEqual([read.commitTxid]);
        expect(read.revealTxid).not.toBe(read.commitTxid);
        expect(read.commitHex).toBe(commitPsbt().data.globalMap.unsignedTx.toBuffer().toString('hex'));
        expect(read.revealHex).toBe(
            revealPsbt(read.commitTxid).data.globalMap.unsignedTx.toBuffer().toString('hex'),
        );
    });

    it('shows a reveal that spends some other transaction', () => {
        const read = readWatcherBundle(exported({ revealSpends: OTHER_TXID }));
        expect(read.revealSpends).toEqual([OTHER_TXID]);
        expect(read.revealSpends).not.toContain(read.commitTxid);
    });

    it('shows a declared commit id that is not the commit PSBT', () => {
        const read = readWatcherBundle(exported({ commitTxid: OTHER_TXID }));
        expect(read.bundle.commitTxid).toBe(OTHER_TXID);
        expect(read.commitTxid).not.toBe(OTHER_TXID);
    });

    it('refuses an edited bundle and a lone PSBT', () => {
        const text = exported();
        expect(() => readWatcherBundle(text.replace('"commitFeeSats":857', '"commitFeeSats":858')))
            .toThrow(/checksum/i);
        expect(() => readWatcherBundle(commitPsbt().toHex())).toThrow(/prefix/i);
    });
});

describe('satsAsCoin', () => {
    it('prints eight decimals the way the bundle fee rows do', () => {
        expect(satsAsCoin(857)).toBe('0.00000857');
        expect(satsAsCoin('3790')).toBe('0.00003790');
        expect(satsAsCoin(123_456_789n)).toBe('1.23456789');
    });
});
