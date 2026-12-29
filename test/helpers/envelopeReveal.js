// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A Taproot envelope pair as the SDK signs it: a commit that spends one coin of
// `source` type into the envelope output, and the reveal that spends that
// output through its leaf. The envelope is derived by the SDK's own envelope
// module and signed by its signPsbt and signEnvelopeRevealPsbt, so the wallet's
// verifier is checked against the SDK and not against itself.

import { createRequire } from 'node:module';
import { Psbt, Transaction, address as baddress, initEccLib, opcodes, payments, script as bscript } from 'bitcoinjs-lib';
import { encode as encodeWif } from 'wif';
import { requireSdkDeep, resolveSdkDeep } from './sdkDeepPaths.js';
import { TEST_KEYS, pubkeyOf } from './hwSignedReply.js';

initEccLib(createRequire(resolveSdkDeep('wallet').filename)('@bitcoinerlab/secp256k1'));

const Wallet = requireSdkDeep('wallet');
const COIN = 100_000;
const COMMIT_VALUE = 1_092;

export const networkOf = (coin) => new Wallet(`${coin}-regtest`).resolveNet();
export const keyOf = (key = TEST_KEYS[0]) => Buffer.from(pubkeyOf(key), 'hex').subarray(1);

/** The envelope leaf for `payload`, split into 520-byte pushes, spendable by the test key. */
export function envelopeScriptFor(payload) {
    const chunks = [];
    for (let i = 0; i < payload.length; i += 520) chunks.push(payload.subarray(i, i + 520));
    return bscript.compile([
        opcodes.OP_0, opcodes.OP_IF, Buffer.from('XCHN'), Buffer.from([0]), ...chunks,
        opcodes.OP_ENDIF, keyOf(), opcodes.OP_CHECKSIG,
    ]);
}

/** The Taproot output for `scriptTree`, and the control block that opens `script`. */
export function taprootOutput(script, { internal = keyOf(), scriptTree = { output: script }, network }) {
    const p = payments.p2tr({ internalPubkey: internal, scriptTree, redeem: { output: script, redeemVersion: 0xc0 }, network });
    return { output: p.output, script, controlBlock: p.witness[p.witness.length - 1] };
}

function sourceInput(type, network) {
    const pubkey = Buffer.from(pubkeyOf(TEST_KEYS[0]), 'hex');
    const p2wpkh = payments.p2wpkh({ pubkey, network });
    const byType = {
        p2pkh: () => payments.p2pkh({ pubkey, network }),
        p2wpkh: () => p2wpkh,
        'p2sh-p2wpkh': () => payments.p2sh({ redeem: p2wpkh, network }),
    };
    const { output } = byType[type]();
    const funding = new Transaction();
    funding.version = 2;
    funding.addInput(Buffer.alloc(32, 7), 0);
    funding.addOutput(output, COIN);
    const extra = type === 'p2pkh'
        ? { nonWitnessUtxo: funding.toBuffer() }
        : { witnessUtxo: { script: output, value: COIN }, ...(type === 'p2sh-p2wpkh' ? { redeemScript: p2wpkh.output } : {}) };
    return { output, input: { hash: funding.getId(), index: 0, sequence: 0xfffffffd, ...extra } };
}

const prevoutOf = (txid, output, value) => ({
    prevTxHash: txid, prevTxIndex: 0, scriptPubKeyHex: output.toString('hex'), value, sighashType: null,
});

/**
 * A signed commit and reveal on `coin`'s regtest network. `leaf` replaces the
 * envelope output with another Taproot output the test key can spend.
 *
 * @param {{ coin?: string, source?: string, payload?: Buffer,
 *   leaf?: ((network: object) => { output: Buffer, script: Buffer, controlBlock: Buffer })|null }} [spec]
 */
export function signedEnvelopePair({ coin = 'bitcoin', source = 'p2wpkh', payload = Buffer.alloc(300, 7), leaf = null } = {}) {
    const wallet = new Wallet(`${coin}-regtest`);
    const network = wallet.resolveNet();
    const wif = encodeWif({ version: network.wif, privateKey: Buffer.from(TEST_KEYS[0], 'hex'), compressed: true });
    const spend = leaf ? leaf(network) : requireSdkDeep('cosignerEnvelope').deriveEnvelopeCommit({
        internalXOnly: keyOf(), envelopeScript: envelopeScriptFor(payload), network,
    });
    const own = sourceInput(source, network);

    const commitPsbt = new Psbt({ network });
    commitPsbt.addInput(own.input);
    commitPsbt.addOutput({ script: spend.output, value: COMMIT_VALUE });
    commitPsbt.addOutput({ script: own.output, value: COIN - COMMIT_VALUE - 500 });
    const commit = wallet.signPsbt(commitPsbt.toHex(), wif);

    const revealPsbt = new Psbt({ network });
    revealPsbt.addInput({
        hash: commit.txid, index: 0, sequence: 0xfffffffd, witnessUtxo: { script: spend.output, value: COMMIT_VALUE },
        tapLeafScript: [{ leafVersion: 0xc0, script: spend.script, controlBlock: spend.controlBlock }],
    });
    revealPsbt.addOutput({ script: own.output, value: 546 });
    const reveal = wallet.signEnvelopeRevealPsbt(revealPsbt.toHex(), wif);
    return {
        network,
        address: baddress.fromOutputScript(own.output, network),
        commit: { txHex: commit.txHex, txid: commit.txid, prevouts: [prevoutOf(own.input.hash, own.output, COIN)] },
        reveal: { txHex: reveal.txHex, txid: reveal.txid, prevouts: [prevoutOf(commit.txid, spend.output, COMMIT_VALUE)] },
    };
}

/** The same transaction with input 0's witness (hex strings) rewritten by `mutate`. */
export function withWitness(txHex, mutate) {
    const tx = Transaction.fromHex(txHex);
    tx.setWitness(0, mutate(tx.ins[0].witness.map((w) => w.toString('hex'))).map((h) => Buffer.from(h, 'hex')));
    return tx.toHex();
}

/** An encoder.getUTXOs over `prevouts`, Taproot outputs included, that records its reads. */
export function coinsOf(prevouts, network) {
    const reads = [];
    const addressOf = (p) => baddress.fromOutputScript(Buffer.from(p.scriptPubKeyHex, 'hex'), network);
    return {
        reads,
        async getUTXOs(address) {
            reads.push(address);
            return { utxos: prevouts.filter((p) => addressOf(p) === address)
                .map((p) => ({ txid: p.prevTxHash, vout: p.prevTxIndex, value: p.value, scriptPubKey: p.scriptPubKeyHex })) };
        },
    };
}
