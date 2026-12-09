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

import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';
import bitcoin from 'bitcoinjs-lib';
import { checkEnvelopeReveal } from '../../../packages/core/src/flows/envelopeRevealCheck.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const sdk = new XChainSDK({ network: 'bitcoin-regtest', preflight: false });

const NETWORK = 'bitcoin-regtest';
const regtest = bitcoin.networks.regtest;
const address = (byte) => bitcoin.payments.p2wpkh({ hash: Buffer.alloc(20, byte), network: regtest }).address;
const SOURCE = address(9);
const SEND = `SEND|1|XCHAIN|1|${address(1)}|2|${address(2)}|3|${address(3)}`;
const OTHER_SEND = `SEND|1|XCHAIN|1|${address(1)}|2|${address(2)}|4|${address(3)}`;
const COMMIT_SCRIPT = `5120${'ee'.repeat(32)}`;
const ENVELOPE = Object.freeze({
    commitTxid: 'aa'.repeat(32), commitVout: 0, commitValue: 60000, commitAddress: 'bcrt1pcommit',
});
const COMMIT = Object.freeze({
    outputs: [
        { address: ENVELOPE.commitAddress, scriptPubKeyHex: COMMIT_SCRIPT, value: 60000 },
        { address: SOURCE, scriptPubKeyHex: '0014', value: 39000 },
    ],
});
const REVEAL = Object.freeze({
    inputs: [{ prevTxHash: ENVELOPE.commitTxid, prevTxIndex: 0, value: 60000, scriptPubKeyHex: COMMIT_SCRIPT }],
    outputs: [{ address: SOURCE, scriptPubKeyHex: '0014', value: 546 }],
});

function revealPsbtCarrying(action) {
    const payload = bitcoin.script.compile([Buffer.from(action, 'utf8')]);
    const script = bitcoin.script.compile([
        bitcoin.opcodes.OP_0, bitcoin.opcodes.OP_IF, Buffer.from('XCHN'), Buffer.from([0]),
        payload, bitcoin.opcodes.OP_ENDIF, Buffer.alloc(32, 7), bitcoin.opcodes.OP_CHECKSIG,
    ]);
    const psbt = new bitcoin.Psbt({ network: regtest });
    psbt.addInput({
        hash: ENVELOPE.commitTxid, index: 0,
        witnessUtxo: { script: Buffer.from(COMMIT_SCRIPT, 'hex'), value: 60000 },
        tapLeafScript: [{
            leafVersion: 0xc0, script,
            controlBlock: Buffer.concat([Buffer.from([0xc0]), Buffer.alloc(32, 7)]),
        }],
    });
    psbt.addOutput({ address: SOURCE, value: 546 });
    return psbt.toHex();
}

const argsFor = (revealPsbt, over = {}) => ({
    commit: COMMIT,
    reveal: REVEAL,
    envelope: ENVELOPE,
    ownAddresses: [SOURCE],
    actionString: SEND,
    decodeRevealAction: () => sdk.decoder.decodeActionFromPsbt(revealPsbt),
    revealPsbt,
    network: NETWORK,
    rawData: null,
    assertEnvelopeCarrierBinding: sdk.decoder.assertEnvelopeCarrierBinding,
    ...over,
});

describe('checkEnvelopeReveal on a self-composed multi-leg SEND', () => {
    it('passes a three-leg SEND when its carrier binding holds', () => {
        const revealPsbt = revealPsbtCarrying(SEND);
        expect(sdk.decoder.decodeActionFromPsbt(revealPsbt))
            .toMatchObject({ ok: false, reason: 'MULTI_LEG_UNSUPPORTED' });
        expect(checkEnvelopeReveal(argsFor(revealPsbt))).toEqual({ ok: true });
    });

    it('returns REVEAL_CARRIER_BINDING when the binding fails', () => {
        const revealPsbt = revealPsbtCarrying(SEND);
        const assertEnvelopeCarrierBinding = () => { throw new Error('binding failed'); };
        expect(checkEnvelopeReveal(argsFor(revealPsbt, { assertEnvelopeCarrierBinding })))
            .toEqual({ ok: false, reason: 'REVEAL_CARRIER_BINDING' });
    });

    it('refuses an approved string that differs from the composed SEND', () => {
        const revealPsbt = revealPsbtCarrying(SEND);
        expect(checkEnvelopeReveal(argsFor(revealPsbt, { approvedActionString: OTHER_SEND })))
            .toEqual({ ok: false, reason: 'REVEAL_CARRIER_BINDING' });
    });

    it('keeps MULTI_LEG_UNSUPPORTED for a non-SEND action on the mismatch path', () => {
        const revealPsbt = revealPsbtCarrying('MINT|0|XCHAIN|1');
        const decodeRevealAction = () => ({ ok: false, reason: 'MULTI_LEG_UNSUPPORTED' });
        expect(checkEnvelopeReveal(argsFor(revealPsbt, {
            actionString: 'MINT|0|XCHAIN|1', decodeRevealAction,
        }))).toEqual({ ok: false, reason: 'REVEAL_ACTION_MISMATCH' });
    });
});
