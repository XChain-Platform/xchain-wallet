// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import bitcoin from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import {
    assertSignedTxMeetsFeeRate,
    psbtFeeRateInfo,
    signedTxFeeRateInfo,
} from '../../../../packages/core/src/flows/psbtFeeRate.js';

function fixture(outputValue = 9_000) {
    const script = Buffer.from(`0014${'33'.repeat(20)}`, 'hex');
    const txid = '22'.repeat(32);
    const psbt = new bitcoin.Psbt({ network: bitcoin.networks.regtest });
    psbt.setVersion(2);
    psbt.addInput({
        hash: txid, index: 0, sequence: 0xfffffffd,
        witnessUtxo: { script, value: 10_000 },
    });
    psbt.addOutput({ script, value: outputValue });
    const tx = new bitcoin.Transaction();
    tx.version = 2;
    tx.addInput(Buffer.from(txid, 'hex').reverse(), 0, 0xfffffffd);
    tx.addOutput(script, outputValue);
    tx.ins[0].witness = [Buffer.alloc(72), Buffer.alloc(33)];
    return { psbt: psbt.toHex(), txHex: tx.toHex() };
}

describe('signed transaction fee-rate measurement', () => {
    it('uses the signed size rather than the unsigned PSBT size', () => {
        const value = fixture();
        const unsigned = psbtFeeRateInfo(value.psbt);
        const signed = signedTxFeeRateInfo(value);

        expect(signed.feeSats).toBe(1_000);
        expect(signed.rawVsize).toBeGreaterThan(unsigned.rawVsize);
        expect(signed.adjustedVsize).toBeGreaterThanOrEqual(signed.rawVsize);
    });

    it('can fail immediately above a rate that passes', () => {
        const value = fixture();
        const signed = signedTxFeeRateInfo(value);
        const passing = Math.floor((1_001 * 1_000) / signed.adjustedVsize);

        expect(() => assertSignedTxMeetsFeeRate({ ...value, feePerKb: passing })).not.toThrow();
        expect(() => assertSignedTxMeetsFeeRate({ ...value, feePerKb: passing + 1 }))
            .toThrow(/does not meet the selected fee rate/);
    });

    it('refuses a malformed selected rate instead of skipping the check', () => {
        const value = fixture();
        expect(() => assertSignedTxMeetsFeeRate({ ...value, feePerKb: 1000.5 }))
            .toThrow(/positive integer feePerKb/);
        expect(() => assertSignedTxMeetsFeeRate({ ...value, feePerKb: null })).not.toThrow();
    });

    it('refuses signed bytes that do not match the PSBT', () => {
        const approved = fixture();
        const changed = fixture(8_999);
        expect(() => signedTxFeeRateInfo({ psbt: approved.psbt, txHex: changed.txHex }))
            .toThrow(/does not match its PSBT/);
    });
});
