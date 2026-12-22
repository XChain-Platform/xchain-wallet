// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Piece guards over real PSBTs decoded by the real SDK: an honest commit and
// reveal on each lane pass, and each tampered shape is refused.

import { createRequire } from 'node:module';
import bitcoin from 'bitcoinjs-lib';
import { describe, expect, it } from 'vitest';
import {
    assertEnvelopeRevealBuild,
    assertPieceCommitBuild,
    assertStandardRevealBuild,
} from '../../../../packages/core/src/flows/buildGuards/multipartPiece.js';
import { assertSelfFundingBuild } from '../../../../packages/core/src/flows/buildGuards/ownSpend.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const sdk = new XChainSDK({ network: 'bitcoin-regtest', preflight: false });
const NET = bitcoin.networks.regtest;
const OWN = bitcoin.payments.p2wpkh({ hash: Buffer.alloc(20, 7), network: NET });
const ATTACKER = bitcoin.payments.p2wpkh({ hash: Buffer.alloc(20, 9), network: NET });
const FUNDING = { txid: 'ab'.repeat(32), vout: 1, value: 20000 };
const COMMIT = { txid: 'cd'.repeat(32), txHex: 'cdaa' };
const PART = { kind: 'part' };
// Carrier scripts with high bytes, so nothing here leans on ASCII payloads.
const SCRIPT_A = bitcoin.script.compile([Buffer.from([0x80, 0xfe, 0xff, 0x01]), bitcoin.opcodes.OP_DROP, bitcoin.opcodes.OP_TRUE]);
const SCRIPT_B = bitcoin.script.compile([Buffer.from([0xc3, 0xa9, 0x90]), bitcoin.opcodes.OP_DROP, bitcoin.opcodes.OP_TRUE]);
const SCRIPT_X = bitcoin.script.compile([Buffer.from([0x99]), bitcoin.opcodes.OP_DROP, bitcoin.opcodes.OP_TRUE]);
const p2sh = (redeem) => bitcoin.payments.p2sh({ redeem: { output: redeem }, network: NET }).output;
const TAPROOT = Buffer.concat([Buffer.from([0x51, 0x20]), Buffer.alloc(32, 5)]);

function psbt(inputs, outputs) {
    const built = new bitcoin.Psbt({ network: NET });
    for (const input of inputs) {
        built.addInput({
            hash: input.txid,
            index: input.vout,
            witnessUtxo: { script: input.script ?? OWN.output, value: input.value ?? 20000 },
            ...(input.redeemScript ? { redeemScript: input.redeemScript } : {}),
        });
    }
    for (const output of outputs) built.addOutput({ script: output.script, value: output.value });
    return built.toHex();
}

function ctx(lane) {
    return {
        sdk, lane, chainId: 'bitcoin-regtest', source: { address: OWN.address }, fundingOutput: FUNDING,
    };
}

function reasonOf(run) {
    try {
        run();
    } catch (error) {
        return error.details?.reason ?? error.name;
    }
    return null;
}

const change = { script: OWN.output, value: 1000 };
const hex = (script) => script.toString('hex');

describe('standard lane piece commit over a real PSBT', () => {
    const commit = (outputs, inputs = [FUNDING]) => psbt(inputs, outputs);

    it('passes one P2SH output per returned carrier script plus change', () => {
        const encoded = { psbt: commit([{ script: p2sh(SCRIPT_A), value: 600 }, { script: p2sh(SCRIPT_B), value: 600 }, change]),
            carrierScripts: [hex(SCRIPT_A), hex(SCRIPT_B)] };
        expect(reasonOf(() => assertPieceCommitBuild(ctx('standard'), PART, encoded))).toBeNull();
    });

    it('refuses a carrier slot filled with a script hash the encoder did not return', () => {
        const encoded = { psbt: commit([{ script: p2sh(SCRIPT_A), value: 600 }, { script: p2sh(SCRIPT_X), value: 15000 }, change]),
            carrierScripts: [hex(SCRIPT_A), hex(SCRIPT_B)] };
        expect(reasonOf(() => assertPieceCommitBuild(ctx('standard'), PART, encoded))).toBe('carrier-unbound');
    });

    it('refuses an extra carrier output, an odd-nibble alias, a foreign output and an extra input', () => {
        const extra = { psbt: commit([{ script: p2sh(SCRIPT_A), value: 600 }, { script: p2sh(SCRIPT_X), value: 15000 }, change]),
            carrierScripts: [hex(SCRIPT_A)] };
        const alias = { psbt: commit([{ script: p2sh(SCRIPT_A), value: 600 }, { script: p2sh(SCRIPT_A), value: 15000 }, change]),
            carrierScripts: [hex(SCRIPT_A), `${hex(SCRIPT_A)}0`] };
        const foreign = { psbt: commit([{ script: p2sh(SCRIPT_A), value: 600 }, { script: ATTACKER.output, value: 15000 }]),
            carrierScripts: [hex(SCRIPT_A)] };
        const twoInputs = { psbt: commit([{ script: p2sh(SCRIPT_A), value: 600 }, change],
            [FUNDING, { txid: 'ee'.repeat(32), vout: 0 }]), carrierScripts: [hex(SCRIPT_A)] };
        expect(reasonOf(() => assertPieceCommitBuild(ctx('standard'), PART, extra))).toBe('carrier-scripts-mismatch');
        expect(reasonOf(() => assertPieceCommitBuild(ctx('standard'), PART, alias))).toBe('carrier-scripts-mismatch');
        expect(reasonOf(() => assertPieceCommitBuild(ctx('standard'), PART, foreign))).toBe('pays-unrequested-output');
        expect(reasonOf(() => assertPieceCommitBuild(ctx('standard'), PART, twoInputs))).toBe('spends-unplanned-input');
    });
});

describe('standard lane piece reveal over a real PSBT', () => {
    const commitPsbt = psbt([FUNDING], [{ script: p2sh(SCRIPT_A), value: 600 }, change]);
    const leg = { txid: COMMIT.txid, vout: 0, script: p2sh(SCRIPT_A), value: 600, redeemScript: SCRIPT_A };
    const run = (inputs, outputs) => reasonOf(() => assertStandardRevealBuild(
        ctx('standard'), commitPsbt, COMMIT, psbt(inputs, outputs),
    ));

    it('passes a reveal of the data leg paying wallet change', () => {
        expect(run([leg], [{ script: OWN.output, value: 400 }])).toBeNull();
    });

    it('refuses a reveal paying another address or spending a coin outside the commit', () => {
        expect(run([leg], [{ script: ATTACKER.output, value: 400 }])).toBe('RevealOutputsRefusedError');
        expect(run([leg, { txid: 'ee'.repeat(32), vout: 0 }], [{ script: OWN.output, value: 400 }]))
            .toBe('RevealInputsRefusedError');
    });
});

describe('envelope lane piece over a real PSBT', () => {
    const commitPsbt = psbt([FUNDING], [{ script: TAPROOT, value: 4000 }, change]);
    const spend = { txid: COMMIT.txid, vout: 0, script: TAPROOT, value: 4000 };
    const reveal = (inputs, outputs) => reasonOf(() => assertEnvelopeRevealBuild(
        ctx('envelope'), commitPsbt, COMMIT, psbt(inputs, outputs),
    ));

    it('passes one Taproot commitment with change, and a reveal of it paying the wallet', () => {
        expect(reasonOf(() => assertPieceCommitBuild(ctx('envelope'), PART, { psbt: commitPsbt }))).toBeNull();
        expect(reveal([spend], [{ script: OWN.output, value: 3500 }])).toBeNull();
    });

    it('refuses a second commitment, a foreign commit output and an extra commit input', () => {
        const two = psbt([FUNDING], [{ script: TAPROOT, value: 4000 }, { script: TAPROOT, value: 9000 }]);
        const foreign = psbt([FUNDING], [{ script: TAPROOT, value: 4000 }, { script: ATTACKER.output, value: 9000 }]);
        const extra = psbt([FUNDING, { txid: 'ee'.repeat(32), vout: 3 }], [{ script: TAPROOT, value: 4000 }]);
        expect(reasonOf(() => assertPieceCommitBuild(ctx('envelope'), PART, { psbt: two }))).toBe('bound-output-count');
        expect(reasonOf(() => assertPieceCommitBuild(ctx('envelope'), PART, { psbt: foreign }))).toBe('pays-unrequested-output');
        expect(reasonOf(() => assertPieceCommitBuild(ctx('envelope'), PART, { psbt: extra }))).toBe('spends-unplanned-input');
    });

    it('refuses a reveal that pays another address, spends another outpoint or adds an input', () => {
        expect(reveal([spend], [{ script: ATTACKER.output, value: 3500 }])).toBe('pays-unrequested-output');
        expect(reveal([{ ...spend, vout: 1 }], [{ script: OWN.output, value: 3500 }])).toBe('spends-unplanned-input');
        expect(reveal([spend, { txid: 'ee'.repeat(32), vout: 0 }], [{ script: OWN.output, value: 3500 }]))
            .toBe('spends-unplanned-input');
    });
});

describe('funding split over a real PSBT', () => {
    const expectedOutputs = [400, 500, 600].map((value) => ({ address: OWN.address, value }));
    const split = (extra) => psbt([{ txid: 'aa'.repeat(32), vout: 0, value: 50000 }], [
        ...[400, 500, 600].map((value) => ({ script: OWN.output, value })),
        { script: OWN.output, value: 47000 },
        ...extra,
    ]);
    const run = (psbtHex) => reasonOf(() => assertSelfFundingBuild({
        decomposePsbt: (value) => sdk.wallet.decomposePsbt(value),
        psbtHex, expectedOutputs, ownAddress: OWN.address, label: 'funding',
        feeRate: 10,
    }));

    it('passes the planned outputs plus change, and refuses an added foreign output', () => {
        expect(run(split([]))).toBeNull();
        expect(run(split([{ script: ATTACKER.output, value: 1000 }]))).toBe('pays-unrequested-output');
    });
});
