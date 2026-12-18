// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import bitcoin from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import {
    estimateSigopAdjustedVsize,
    sigopAdjustedVsize,
    sigopCost,
} from '../../../packages/core/src/flows/index.js';

const { opcodes, script, crypto, Transaction } = bitcoin;

function p2pkhScript(seed = 1) {
    return script.compile([
        opcodes.OP_DUP,
        opcodes.OP_HASH160,
        Buffer.alloc(20, seed),
        opcodes.OP_EQUALVERIFY,
        opcodes.OP_CHECKSIG,
    ]);
}

function p2shScript(redeemScript) {
    return script.compile([
        opcodes.OP_HASH160,
        crypto.hash160(redeemScript),
        opcodes.OP_EQUAL,
    ]);
}

function oneOfThreeScript(seed) {
    return script.compile([
        opcodes.OP_1,
        Buffer.concat([Buffer.from([2]), Buffer.alloc(32, seed)]),
        Buffer.concat([Buffer.from([2]), Buffer.alloc(32, seed + 1)]),
        Buffer.concat([Buffer.from([2]), Buffer.alloc(32, seed + 2)]),
        opcodes.OP_3,
        opcodes.OP_CHECKMULTISIG,
    ]);
}

function signedP2pkhInput(tx) {
    const scriptSig = script.compile([
        Buffer.alloc(72, 1),
        Buffer.concat([Buffer.from([2]), Buffer.alloc(32, 2)]),
    ]);
    tx.addInput(Buffer.alloc(32, 3), 1, 0xfffffffd, scriptSig);
}

describe('sigop-adjusted transaction size', () => {
    it('scores the launch split at 1220 vB instead of its raw 534 vB', () => {
        const tx = new Transaction();
        tx.version = 2;
        signedP2pkhInput(tx);
        tx.addOutput(oneOfThreeScript(4), 786);
        tx.addOutput(oneOfThreeScript(7), 786);
        tx.addOutput(oneOfThreeScript(10), 786);
        tx.addOutput(p2pkhScript(), 244367);

        const prevouts = [{ script: p2pkhScript(2), value: 250000 }];

        expect(tx.virtualSize()).toBe(534);
        expect(tx.weight()).toBe(2136);
        expect(sigopCost(tx, prevouts)).toBe(244);
        expect(sigopAdjustedVsize(tx, prevouts)).toBe(1220);
        expect(estimateSigopAdjustedVsize({ weight: tx.weight(), sigopCost: 244 })).toBe(1220);
    });

    it('keeps an OP_RETURN send at its raw virtual size', () => {
        const tx = new Transaction();
        signedP2pkhInput(tx);
        tx.addOutput(script.compile([opcodes.OP_RETURN, Buffer.alloc(40, 5)]), 0);
        tx.addOutput(p2pkhScript(), 50000);

        expect(sigopAdjustedVsize(tx, [{ script: p2pkhScript(6), value: 51000 }]))
            .toBe(tx.virtualSize());
    });

    it('counts CHECKMULTISIG sigops in a P2WSH reveal witness script', () => {
        const witnessScript = script.compile([
            opcodes.OP_2,
            Buffer.concat([Buffer.from([2]), Buffer.alloc(32, 11)]),
            Buffer.concat([Buffer.from([2]), Buffer.alloc(32, 12)]),
            Buffer.concat([Buffer.from([2]), Buffer.alloc(32, 13)]),
            opcodes.OP_3,
            opcodes.OP_CHECKMULTISIG,
        ]);
        const tx = new Transaction();
        tx.addInput(Buffer.alloc(32, 14), 0);
        tx.ins[0].witness = [Buffer.alloc(0), Buffer.alloc(72, 15), Buffer.alloc(72, 16), witnessScript];
        tx.addOutput(p2shScript(Buffer.from([opcodes.OP_TRUE])), 1000);
        const prevout = script.compile([opcodes.OP_0, crypto.sha256(witnessScript)]);

        expect(sigopCost(tx, [{ script: prevout, value: 2000 }])).toBe(3);
    });

    it('counts a P2SH redeem script accurately in addition to legacy sigops', () => {
        const redeemScript = oneOfThreeScript(17);
        const tx = new Transaction();
        tx.addInput(
            Buffer.alloc(32, 20),
            0,
            0xffffffff,
            script.compile([Buffer.alloc(72, 21), redeemScript]),
        );
        tx.addOutput(p2pkhScript(), 1000);

        expect(sigopCost(tx, [{ script: p2shScript(redeemScript), value: 2000 }])).toBe(16);
    });

    it('counts P2WPKH as one witness sigop and Taproot as zero', () => {
        const tx = new Transaction();
        tx.addInput(Buffer.alloc(32, 22), 0);
        tx.addInput(Buffer.alloc(32, 23), 1);
        tx.addOutput(p2shScript(Buffer.from([opcodes.OP_TRUE])), 1000);
        const p2wpkh = script.compile([opcodes.OP_0, Buffer.alloc(20, 24)]);
        const p2tr = script.compile([opcodes.OP_1, Buffer.alloc(32, 25)]);

        expect(sigopCost(tx, [
            { script: p2wpkh, value: 1000 },
            { script: p2tr, value: 1000 },
        ])).toBe(1);
    });
});
