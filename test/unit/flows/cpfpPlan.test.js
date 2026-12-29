// @vitest-environment node

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import fs from 'node:fs';
import bitcoin from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import { planCpfpChild, CpfpPlanError } from '../../../packages/core/src/flows/cpfpPlan.js';
import { planSpeedUp, signalsReplaceability } from '../../../packages/core/src/flows/rbfPlan.js';

const SOURCE = 'bcrt1qwallet';
const DESTINATION = 'bcrt1qrecipient';
const PARENT = 'aa'.repeat(32);
const SPK = `0014${'33'.repeat(20)}`;
const BTC = { dustThreshold: 546, supportsSegwit: true };

const parent = ({ sequence = 0xffffffff, change = 20000 } = {}) => ({
    // parent fee is fixed at 1000 sats whatever the change is
    inputs: [{
        prevTxHash: '11'.repeat(32), prevTxIndex: 0, sequence, value: 7000 + change + 1000,
        scriptPubKeyHex: `0014${'22'.repeat(20)}`,
    }],
    outputs: [
        { address: DESTINATION, scriptType: 'p2wpkh', value: 7000, scriptPubKeyHex: `0014${'44'.repeat(20)}` },
        { address: SOURCE, scriptType: 'p2wpkh', value: change, scriptPubKeyHex: SPK },
    ],
});

describe('planCpfpChild feeRate', () => {
    it('spends only the wallet change and covers parent plus child at the feeRate', () => {
        const plan = planCpfpChild({
            parentTxid: PARENT, parent: parent(), sourceAddress: SOURCE, feeRate: 20, parentVbytes: 200,
            network: BTC,
        });
        // parent paid 1000; package 310 vB at 20 sat/vB = 6200; child pays 5200
        expect(plan.parentFeeSats).toBe('1000');
        expect(plan.childFeeSats).toBe('5200');
        expect(plan.packageFeeSats).toBe('6200');
        expect(plan.encoderOpts.utxos).toEqual([
            { txid: PARENT, vout: 1, value: 20000, scriptPubKey: SPK, confirmations: 0 },
        ].map((u) => ({ ...u })));
        expect(plan.encoderOpts.customOutputs).toEqual([{ address: SOURCE, value: 14800 }]);
    });

    it('never pays the child less than the feeRate on its own bytes', () => {
        const plan = planCpfpChild({
            parentTxid: PARENT, parent: parent(), sourceAddress: SOURCE,
            feeRate: 2, parentVbytes: 100, childVbytes: 100, network: BTC,
        });
        // parent pays 1000 (> package 400) so the child floor 200 applies
        expect(plan.childFeeSats).toBe('200');
    });

    it('refuses when the change cannot fund the child', () => {
        expect(() => planCpfpChild({
            parentTxid: PARENT, parent: parent({ change: 2000 }), sourceAddress: SOURCE,
            feeRate: 100, parentVbytes: 200, network: BTC,
        })).toThrow(/cannot cover the child fee/);
    });

    it('refuses a parent with no wallet-owned output', () => {
        const p = parent();
        p.outputs[1].address = 'bcrt1qother';
        expect(() => planCpfpChild({
            parentTxid: PARENT, parent: p, sourceAddress: SOURCE, feeRate: 5, parentVbytes: 200,
        })).toThrow(/wallet-owned/);
    });

    it('rejects a missing or invalid feeRate', () => {
        expect(() => planCpfpChild({
            parentTxid: PARENT, parent: parent(), sourceAddress: SOURCE, parentVbytes: 200,
        })).toThrow(/feeRate/);
    });
});

const DOGE = { dustThreshold: 100000, supportsSegwit: false };
const LTC = { dustThreshold: 5460, supportsSegwit: true };
const P2PKH = `76a914${'33'.repeat(20)}88ac`;

// A parent whose wallet change pays to `spk`; its fee stays 1000.
const parentPaying = (spk, change) => {
    const p = parent({ change });
    p.outputs[1].scriptPubKeyHex = spk;
    return p;
};
const plan = (p, network, extra = {}) => planCpfpChild({
    parentTxid: PARENT, parent: p, sourceAddress: SOURCE, feeRate: 10, parentVbytes: 200, network, ...extra,
});

describe('planCpfpChild chain dust floor', () => {
    it('refuses a Dogecoin child output under 100000 koinu that Bitcoin rules would pass', () => {
        // 392 B package at 10 sat/B = 3920; parent paid 1000, so the child pays 2920 and keeps 47080
        expect(() => plan(parentPaying(P2PKH, 50000), DOGE)).toThrow(/cannot cover the child fee/);
        expect(plan(parentPaying(P2PKH, 50000), { dustThreshold: 546, supportsSegwit: false })
            .encoderOpts.customOutputs).toEqual([{ address: SOURCE, value: 47080 }]);
    });

    it('sizes a funded Dogecoin child as a 192-byte P2PKH spend', () => {
        const p = plan(parentPaying(P2PKH, 200000), DOGE);
        expect(p.packageVbytes).toBe(392);
        expect(p.childFeeSats).toBe('2920');
        expect(p.encoderOpts.customOutputs).toEqual([{ address: SOURCE, value: 197080 }]);
    });

    it('refuses a Litecoin P2WPKH child output under 2940', () => {
        // 310 vB package = 3100; the child pays 2100 and would keep 2900
        expect(() => plan(parentPaying(SPK, 5000), LTC)).toThrow(/cannot cover the child fee/);
        expect(plan(parentPaying(SPK, 5000), BTC).childFeeSats).toBe('2100');
    });

    it('refuses without a known dust floor instead of assuming 546', () => {
        expect(() => plan(parent(), undefined)).toThrow(/dust floor is unknown/);
        expect(() => plan(parent(), { dustThreshold: 0, supportsSegwit: true })).toThrow(/dust floor is unknown/);
        expect(() => plan(parent(), { supportsSegwit: true })).toThrow(CpfpPlanError);
    });
});

describe('planCpfpChild child size and segwit', () => {
    it('sizes the child from the spent script type', () => {
        expect(plan(parentPaying(SPK, 20000), BTC).packageVbytes).toBe(310);
        expect(plan(parentPaying(`a914${'33'.repeat(20)}87`, 20000), BTC).packageVbytes).toBe(334);
        expect(plan(parentPaying(`5120${'33'.repeat(32)}`, 20000), BTC).packageVbytes).toBe(311);
    });

    it('refuses a script it cannot size unless childVbytes is passed', () => {
        const p2wsh = `0020${'33'.repeat(32)}`;
        expect(() => plan(parentPaying(p2wsh, 20000), BTC)).toThrow(/cannot size the child/);
        expect(plan(parentPaying(p2wsh, 20000), BTC, { childVbytes: 150 }).packageVbytes).toBe(350);
    });

    it('refuses a witness output on a chain without segwit', () => {
        expect(() => plan(parentPaying(SPK, 200000), DOGE)).toThrow(/no segwit/);
        expect(() => plan(parentPaying(`0020${'33'.repeat(32)}`, 200000), DOGE, { childVbytes: 150 }))
            .toThrow(/no segwit/);
    });

    it('planSpeedUp forwards the network to the CPFP branch', () => {
        expect(() => planSpeedUp({
            conflict: parentPaying(P2PKH, 50000), parentTxid: PARENT, sourceAddress: SOURCE,
            feeRate: 10, transactionBytes: 200, network: DOGE,
        })).toThrow(/cannot cover the child fee/);
    });
});

describe('planSpeedUp', () => {
    it('offers CPFP for a parent that is not RBF-flagged', () => {
        expect(signalsReplaceability(parent())).toBe(false);
        const { method, plan } = planSpeedUp({
            conflict: parent(), parentTxid: PARENT, sourceAddress: SOURCE, feeRate: 10, transactionBytes: 200,
            network: BTC,
        });
        expect(method).toBe('cpfp');
        expect(plan.encoderOpts.options.exactInputs).toBe(true);
    });

    it('keeps replacing an RBF-flagged parent', () => {
        const { method } = planSpeedUp({
            conflict: parent({ sequence: 0xfffffffd }), parentTxid: PARENT, sourceAddress: SOURCE,
        });
        expect(method).toBe('rbf');
    });

    it('treats one signalling input as replaceable and routes a mixed parent to RBF', () => {
        const mixed = parent({ sequence: 0xffffffff });
        mixed.inputs.push({ ...mixed.inputs[0], prevTxHash: '55'.repeat(32), sequence: 0xfffffffd, value: 0 });
        expect(signalsReplaceability(mixed)).toBe(true);
        const { method, plan } = planSpeedUp({
            conflict: mixed, parentTxid: PARENT, sourceAddress: SOURCE, feeRate: 10, transactionBytes: 300,
        });
        expect(method).toBe('rbf');
        expect(plan.encoderOpts.rbf).toBe(true);
    });

    it('routes a parent where no input signals to CPFP', () => {
        const none = parent();
        none.inputs.push({ ...none.inputs[0], prevTxHash: '55'.repeat(32), sequence: 0xfffffffe });
        expect(signalsReplaceability(none)).toBe(false);
    });
});

const MAINNET_SOURCE = '1XChain3M4uRwcHqt4XuhVBUQ8cL4qQsA';
const MAINNET_CHANGE = '76a91405b63ec8f5c59316055e3922d974a4fcb795f01888ac';

function prevoutFromPsbtInput(input, index) {
    const previous = bitcoin.Transaction.fromBuffer(input.nonWitnessUtxo);
    return {
        script: previous.outs[index].script,
        value: previous.outs[index].value,
    };
}

function decomposedParent(tx, prevout, changeVout) {
    return {
        inputs: tx.ins.map((input, index) => ({
            prevTxHash: Buffer.from(input.hash).reverse().toString('hex'),
            prevTxIndex: input.index,
            sequence: input.sequence,
            value: prevout[index].value,
            scriptPubKeyHex: prevout[index].script.toString('hex'),
        })),
        outputs: tx.outs.map((output, index) => ({
            address: index === changeVout ? MAINNET_SOURCE : null,
            scriptPubKeyHex: output.script.toString('hex'),
            value: output.value,
        })),
    };
}

function syntheticCarrierParent(carrier) {
    const tx = new bitcoin.Transaction();
    tx.version = 2;
    let previousScript = Buffer.from(MAINNET_CHANGE, 'hex');
    tx.addInput(Buffer.alloc(32, 7), 0, 0xffffffff);
    if (carrier === 'P2SH') {
        const redeem = bitcoin.script.compile([
            Buffer.from('payload'), bitcoin.opcodes.OP_DROP, bitcoin.opcodes.OP_TRUE,
        ]);
        previousScript = bitcoin.payments.p2sh({ redeem: { output: redeem } }).output;
        tx.ins[0].script = bitcoin.script.compile([redeem]);
    }
    if (carrier === 'P2WSH') {
        const witnessScript = bitcoin.script.compile([
            Buffer.from('payload'), bitcoin.opcodes.OP_DROP, bitcoin.opcodes.OP_TRUE,
        ]);
        previousScript = bitcoin.payments.p2wsh({ redeem: { output: witnessScript } }).output;
        tx.ins[0].witness = [Buffer.alloc(64, 1), witnessScript];
    }
    if (carrier === 'TAPROOT') {
        previousScript = bitcoin.script.compile([bitcoin.opcodes.OP_1, Buffer.alloc(32, 9)]);
        tx.ins[0].witness = [Buffer.alloc(64, 2), Buffer.alloc(33, 3)];
    }
    if (carrier === 'OP_RETURN' || carrier === 'P2SH' || carrier === 'P2WSH') {
        tx.addOutput(bitcoin.script.compile([bitcoin.opcodes.OP_RETURN, Buffer.from(carrier)]), 0);
    }
    tx.addOutput(Buffer.from(MAINNET_CHANGE, 'hex'), 98_000);
    const prevouts = [{ script: previousScript, value: 100_000 }];
    return {
        tx,
        prevouts,
        parent: decomposedParent(tx, prevouts, tx.outs.length - 1),
    };
}

describe('planCpfpChild carrier package sizing', () => {
    it.each(['OP_RETURN', 'P2SH', 'P2WSH', 'TAPROOT'])('%s spends only change and reaches the adjusted package target', (carrier) => {
        const fixture = syntheticCarrierParent(carrier);
        const target = 10;
        const planned = planCpfpChild({
            parentTxid: fixture.tx.getId(),
            parent: fixture.parent,
            parentTransaction: fixture.tx,
            parentPrevouts: fixture.prevouts,
            sourceAddress: MAINNET_SOURCE,
            feeRate: target,
            network: { dustThreshold: 546, supportsSegwit: true },
        });

        expect(planned.encoderOpts.utxos).toEqual([
            expect.objectContaining({ txid: fixture.tx.getId(), vout: fixture.tx.outs.length - 1 }),
        ]);
        expect(planned.encoderOpts.customOutputs).toEqual([
            expect.objectContaining({ address: MAINNET_SOURCE }),
        ]);
        expect(Number(planned.packageFeeSats) / planned.packageVbytes).toBeGreaterThanOrEqual(target);
    });

    it('uses the MULTISIGN fixture sigop-adjusted size when it dominates raw vsize', () => {
        const encoded = fs.readFileSync('test/fixtures/multisign-send.psbt.txt', 'utf8').trim();
        const psbt = bitcoin.Psbt.fromBase64(encoded);
        const tx = psbt.data.globalMap.unsignedTx.tx;
        const prevouts = psbt.data.inputs.map((input, index) => (
            prevoutFromPsbtInput(input, tx.ins[index].index)
        ));
        const parentShape = decomposedParent(tx, prevouts, 3);
        const planned = planCpfpChild({
            parentTxid: tx.getId(),
            parent: parentShape,
            parentTransaction: tx,
            parentPrevouts: prevouts,
            sourceAddress: MAINNET_SOURCE,
            feeRate: 10,
            network: { dustThreshold: 546, supportsSegwit: true },
        });

        expect(tx.virtualSize()).toBe(427);
        expect(planned.parentVbytes).toBe(1220);
        expect(planned.parentVbytes).toBeGreaterThan(tx.virtualSize());
        expect(Number(planned.packageFeeSats) / planned.packageVbytes).toBeGreaterThanOrEqual(10);
        expect(planned.encoderOpts.utxos).toEqual([
            expect.objectContaining({ txid: tx.getId(), vout: 3, value: 244367 }),
        ]);
    });

    it('reproduces the public split child outpoint and self-output shape at its reference rate', () => {
        const encoded = fs.readFileSync('test/fixtures/split-cpfp-reference.psbt.txt', 'utf8').trim();
        const reference = bitcoin.Psbt.fromBase64(encoded);
        const child = reference.data.globalMap.unsignedTx.tx;
        const parentTx = bitcoin.Transaction.fromBuffer(reference.data.inputs[0].nonWitnessUtxo);
        const funding = bitcoin.Psbt.fromBase64(
            fs.readFileSync('test/fixtures/multisign-send.psbt.txt', 'utf8').trim(),
        );
        const fundingTx = funding.data.globalMap.unsignedTx.tx;
        const prevouts = funding.data.inputs.map((input, index) => (
            prevoutFromPsbtInput(input, fundingTx.ins[index].index)
        ));
        const parentShape = decomposedParent(parentTx, prevouts, 3);
        const planned = planCpfpChild({
            parentTxid: parentTx.getId(),
            parent: parentShape,
            parentTransaction: parentTx,
            parentPrevouts: prevouts,
            sourceAddress: MAINNET_SOURCE,
            feeRate: 10,
            network: { dustThreshold: 546, supportsSegwit: true },
        });
        const referenceInput = child.ins[0];
        const expectedFee = Math.max(
            Math.ceil(10 * planned.childVbytes),
            Math.ceil(10 * planned.packageVbytes) - Number(planned.parentFeeSats),
        );

        expect(planned.encoderOpts.utxos[0]).toMatchObject({
            txid: Buffer.from(referenceInput.hash).reverse().toString('hex'),
            vout: referenceInput.index,
        });
        expect(planned.encoderOpts.customOutputs).toHaveLength(1);
        expect(planned.encoderOpts.customOutputs[0].address).toBe(MAINNET_SOURCE);
        expect(planned.encoderOpts.rbf).toBe(true);
        expect(Math.abs(Number(planned.childFeeSats) - expectedFee)).toBeLessThanOrEqual(1);
    });
});
