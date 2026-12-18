// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { dustFloorForOutput, planCpfpChild } from '../../../packages/core/src/flows/cpfpPlan.js';
import { planRbfReplacement } from '../../../packages/core/src/flows/rbfPlan.js';
import { assertReplacementPsbt } from '../../../packages/core/src/flows/replacementBuild.js';

const SOURCE = 'bcrt1qwallet';
const COMMIT = '11'.repeat(32);
const P2PKH = `76a914${'33'.repeat(20)}88ac`;
const P2SH = `a914${'33'.repeat(20)}87`;
const P2WPKH = `0014${'33'.repeat(20)}`;
const P2WSH = `0020${'33'.repeat(32)}`;
const P2TR = `5120${'33'.repeat(32)}`;
const BTC = { dustThreshold: 546, supportsSegwit: true };
const LTC = { dustThreshold: 5460, supportsSegwit: true };
const DOGE = { dustThreshold: 100000, supportsSegwit: false };

// The reveal the encoder builds at its default funding: one 546 sat fee and one 546 sat change.
const reveal = (dataScript, changeScript) => ({
    inputs: [{
        prevTxHash: COMMIT, prevTxIndex: 0, sequence: 0xfffffffd, value: 1_092, scriptPubKeyHex: dataScript,
    }],
    outputs: [
        { address: null, scriptType: 'nulldata', scriptPubKeyHex: '6a0401020304', value: 0 },
        { address: SOURCE, scriptPubKeyHex: changeScript, value: 546 },
    ],
});

const replaceAt = ({ data = P2WSH, change, fee }) => planRbfReplacement({
    strategy: 'speedup',
    conflict: reveal(data, change),
    sourceAddress: SOURCE,
    transactionBytes: 100,
    descendantFeeSats: fee - 546 - 100,
    network: BTC,
});

describe('dust floor by output script', () => {
    it.each([
        ['P2PKH', P2PKH, 546n, 5460n],
        ['P2SH', P2SH, 540n, 5400n],
        ['P2WPKH', P2WPKH, 294n, 2940n],
        ['P2WSH', P2WSH, 330n, 3300n],
        ['P2TR', P2TR, 330n, 3300n],
    ])('prices %s at the node dust relay rate on Bitcoin and Litecoin', (_name, script, btc, ltc) => {
        expect(dustFloorForOutput(BTC, script)).toBe(btc);
        expect(dustFloorForOutput(LTC, script)).toBe(ltc);
    });

    it('keeps the full threshold for a script it does not recognise', () => {
        expect(dustFloorForOutput(BTC, '')).toBe(546n);
        expect(dustFloorForOutput(BTC, `5121${'02'.repeat(33)}51ae`)).toBe(546n);
    });

    it('keeps the flat Dogecoin limit for every script', () => {
        expect(dustFloorForOutput(DOGE, P2PKH)).toBe(100000n);
        expect(dustFloorForOutput(DOGE, P2SH)).toBe(100000n);
        expect(dustFloorForOutput({ dustThreshold: 100000 }, P2SH)).toBe(100000n);
    });
});

describe('replacement change is held to its own script floor', () => {
    it.each([
        ['P2WPKH', P2WPKH, 294],
        ['P2TR', P2TR, 330],
        ['P2SH', P2SH, 540],
        ['P2PKH', P2PKH, 546],
    ])('plans %s change at its floor and refuses one satoshi less', (_name, change, floor) => {
        // Widen the reveal input so every floor leaves room for the replacement fee.
        const fund = (value) => {
            const conflict = reveal(P2WSH, change);
            conflict.inputs[0].value = 2_000;
            conflict.outputs[1].value = 1_000;
            return planRbfReplacement({
                strategy: 'speedup', conflict, sourceAddress: SOURCE, transactionBytes: 100,
                descendantFeeSats: 2_000 - 1_000 - 100 - value, network: BTC,
            });
        };
        expect(fund(floor).replacementOutputs.at(-1).value).toBe(floor);
        expect(() => fund(floor - 1)).toThrow(/below the dust floor/);
    });

    it('replaces a default-funded P2WSH reveal at 5 sat/vB', () => {
        const plan = planRbfReplacement({
            strategy: 'speedup', conflict: reveal(P2WSH, P2WPKH), sourceAddress: SOURCE,
            feeRate: 5, transactionBytes: 152, network: BTC,
        });
        expect(plan.replacementFeeSats).toBe('760');
        expect(plan.replacementOutputs.at(-1).value).toBe(332);
    });

    it('replaces a default-funded TAPROOT reveal at 5 sat/vB', () => {
        const plan = planRbfReplacement({
            strategy: 'speedup', conflict: reveal(P2TR, P2WPKH), sourceAddress: SOURCE,
            feeRate: 5, transactionBytes: 135, network: BTC,
        });
        expect(plan.replacementFeeSats).toBe('681');
        expect(plan.replacementOutputs.at(-1).value).toBe(411);
    });

    it('audits the built replacement against the same script floor', () => {
        const plan = replaceAt({ change: P2WPKH, fee: 760 });
        const built = () => ({
            inputs: plan.encoderOpts.utxos.map((utxo) => ({
                prevTxHash: utxo.txid, prevTxIndex: utxo.vout, value: utxo.value,
                scriptPubKeyHex: utxo.scriptPubKey, sequence: 0xfffffffd,
            })),
            outputs: plan.replacementOutputs.map((output) => ({ ...output })),
        });
        expect(() => assertReplacementPsbt({ replacement: built(), plan, network: BTC })).not.toThrow();
        const thin = built();
        thin.outputs[1].value = 293;
        expect(() => assertReplacementPsbt({ replacement: thin, plan, network: BTC }))
            .toThrow(/below the dust floor/);
    });
});

describe('CPFP child output is held to its own script floor', () => {
    const child = (change) => planCpfpChild({
        parentTxid: '22'.repeat(32),
        parent: reveal(P2WSH, P2WPKH),
        sourceAddress: SOURCE,
        feeRate: 1,
        parentVbytes: 100,
        childVbytes: 546 - change,
        network: BTC,
    });

    it('keeps a 294 sat P2WPKH child output and refuses 293', () => {
        expect(child(294).encoderOpts.customOutputs[0].value).toBe(294);
        expect(() => child(293)).toThrow(/cannot cover the child fee/);
    });
});
