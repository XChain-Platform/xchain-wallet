// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Answer as an encoder and node for one P2PKH source with real PSBTs, and
// verify the signature on every input the wallet broadcasts.

import { createCipheriv } from 'node:crypto';
import {
    Psbt, Transaction, address as baddress, crypto as bcrypto, opcodes, payments, script as bscript,
} from 'bitcoinjs-lib';
import { schnorr, secp256k1 } from '@noble/curves/secp256k1';
import { requireSdkDeep } from './sdkDeepPaths.js';

const COMPRESSED_KEY = /^0[23][0-9a-f]{64}$/i;
const OP_RETURN_MAX_BYTES = 70;
const CHUNK_BYTES = 400;
const FEE = 500;

const {
    ENVELOPE_MAGIC, TAPROOT_LEAF_VERSION, deriveEnvelopeCommit, tapleafHash,
} = requireSdkDeep('cosignerEnvelope');

function payloadOf(action) {
    return bscript.compile([Buffer.from(action, 'utf8')]);
}

function chunksOf(bytes, size) {
    const chunks = [];
    for (let at = 0; at < bytes.length; at += size) chunks.push(bytes.subarray(at, at + size));
    return chunks;
}

function obfuscate(data, txid) {
    const cipher = createCipheriv('aes-128-ctr', txid.slice(0, 16), txid.slice(16, 32));
    return Buffer.concat([cipher.update(data), cipher.final()]);
}

// Refuse the key forms the live encoder's validator refuses.
function requireCompressed(key) {
    if (key == null) return;
    if (typeof key !== 'string' || !COMPRESSED_KEY.test(key)) {
        throw new Error('compressedPubKey must be a 66-character hex string starting with 02 or 03');
    }
}

/**
 * @param {{ network: object, address: string, sourceValue?: number }} options
 *   network is a bitcoinjs network and address the P2PKH source it funds
 */
export function createRealPsbtEncoder({ network, address, sourceValue = 50_000_000 }) {
    const sourceScript = baddress.toOutputScript(address, network);
    const keyHash = baddress.fromBase58Check(address).hash;
    const txs = new Map();
    const spent = new Set();
    const requests = [];
    const signers = [];
    const actions = new Map();
    const refuseNext = [];

    const seed = new Transaction();
    seed.version = 2;
    seed.addInput(Buffer.alloc(32, 7), 0);
    seed.addOutput(sourceScript, sourceValue);
    txs.set(seed.getId(), seed);

    function sourceCoins() {
        const coins = [];
        for (const [txid, tx] of txs) {
            tx.outs.forEach((out, vout) => {
                if (!out.script.equals(sourceScript) || spent.has(`${txid}:${vout}`)) return;
                coins.push({ txid, vout, value: out.value });
            });
        }
        return coins;
    }

    function psbtSpending(coins, outputs, inputFields = () => ({})) {
        const psbt = new Psbt({ network });
        psbt.setVersion(2);
        coins.forEach(({ txid, vout }, index) => psbt.addInput({
            hash: txid, index: vout, ...inputFields(index, txs.get(txid), vout),
        }));
        outputs.forEach((output) => psbt.addOutput(output));
        return psbt.toHex();
    }

    const legacyInput = (_index, tx) => ({ nonWitnessUtxo: tx.toBuffer() });

    function buildFunding({ customOutputs }) {
        const paid = customOutputs.reduce((sum, output) => sum + output.value, 0);
        const coin = sourceCoins().sort((a, b) => b.value - a.value)[0];
        if (!coin || coin.value < paid + FEE) throw new Error('Insufficient funds');
        return {
            psbt: psbtSpending([coin], [
                ...customOutputs,
                { address, value: coin.value - paid - FEE },
            ], legacyInput),
        };
    }

    function buildInline(coin, action) {
        const data = obfuscate(Buffer.concat([ENVELOPE_MAGIC, payloadOf(action)]), coin.txid);
        const carrier = payments.embed({ data: [data] }).output;
        return {
            psbt: psbtSpending([coin], [
                { script: carrier, value: 0 },
                { address, value: coin.value - FEE },
            ], legacyInput),
            encoding: 'OP_RETURN',
        };
    }

    function buildChunkCommit(coin, action) {
        const scripts = chunksOf(payloadOf(action), CHUNK_BYTES).map((chunk) => bscript.compile([
            chunk, opcodes.OP_DROP, opcodes.OP_DUP, opcodes.OP_HASH160, keyHash,
            opcodes.OP_EQUALVERIFY, opcodes.OP_CHECKSIG,
        ]));
        const value = Math.floor((coin.value - FEE) / scripts.length);
        return {
            psbt: psbtSpending([coin], scripts.map((output) => ({
                script: payments.p2sh({ redeem: { output, network }, network }).output, value,
            })), legacyInput),
            encoding: 'P2SH',
            carrierScripts: scripts.map((output) => output.toString('hex')),
        };
    }

    function envelopeFor({ data, compressedPubKey }) {
        if (compressedPubKey == null) throw new Error('compressedPubKey is required for TAPROOT encoding');
        const internalXOnly = Buffer.from(compressedPubKey, 'hex').subarray(1);
        const envelopeScript = bscript.compile([
            opcodes.OP_0, opcodes.OP_IF, ENVELOPE_MAGIC, Buffer.from([0]),
            ...chunksOf(payloadOf(data), 520), opcodes.OP_ENDIF, internalXOnly, opcodes.OP_CHECKSIG,
        ]);
        return deriveEnvelopeCommit({ internalXOnly, envelopeScript, network });
    }

    function buildEnvelopeReveal(params) {
        const commit = envelopeFor(params);
        const signed = Transaction.fromHex(params.options.envelopeCommitHex);
        const commitValue = signed.outs[0].value;
        const commitTxid = signed.getId();
        const psbt = new Psbt({ network });
        psbt.setVersion(2);
        psbt.addInput({
            hash: commitTxid,
            index: 0,
            witnessUtxo: { script: commit.output, value: commitValue },
            tapLeafScript: [{
                leafVersion: TAPROOT_LEAF_VERSION, script: commit.script, controlBlock: commit.controlBlock,
            }],
        });
        psbt.addOutput({ address, value: commitValue - FEE });
        return {
            psbt: psbt.toHex(),
            encoding: 'TAPROOT',
            envelope: { commitTxid, commitVout: 0, commitValue, commitAddress: commit.address },
        };
    }

    function verifyInput(tx, index) {
        const input = tx.ins[index];
        const txid = Buffer.from(input.hash).reverse().toString('hex');
        const prevout = txs.get(txid)?.outs[input.index];
        if (!prevout || spent.has(`${txid}:${input.index}`)) throw new Error('bad-txns-inputs-missingorspent');
        if (input.witness.length > 0) {
            const [signature, leaf] = input.witness;
            const key = bscript.decompile(leaf).at(-2);
            const digest = tx.hashForWitnessV1(
                index, [prevout.script], [prevout.value], Transaction.SIGHASH_DEFAULT, tapleafHash(leaf),
            );
            if (!schnorr.verify(signature, digest, key)) throw new Error('Invalid Schnorr signature');
            return key.toString('hex');
        }
        const [signature, key, redeem] = bscript.decompile(input.script);
        if (!bcrypto.hash160(key).equals(Buffer.from(keyHash))) throw new Error('OP_EQUALVERIFY failed');
        const digest = tx.hashForSignature(index, redeem ?? prevout.script, Transaction.SIGHASH_ALL);
        if (!secp256k1.verify(bscript.signature.decode(signature).signature, digest, key)) {
            throw new Error('Script failed an OP_CHECKSIG operation');
        }
        return key.toString('hex');
    }

    const encoder = {
        async getFeeTiers() { return { high: { rate: 2 } }; },
        async createTx(params) {
            requests.push({ method: 'create_tx', params });
            requireCompressed(params.compressedPubKey);
            if (params.customOutputs) return buildFunding(params);
            if (refuseNext.length > 0) throw refuseNext.shift();
            const coin = params.utxos[0];
            if (params.encoding === 'TAPROOT') {
                if (params.options.envelopeCommitHex) return buildEnvelopeReveal(params);
                if (params.options.twoStepEnvelope !== true) {
                    throw new Error('a legacy source needs the two-step envelope');
                }
                return {
                    psbt: psbtSpending([coin], [
                        { script: envelopeFor(params).output, value: coin.value - FEE },
                    ], legacyInput),
                    encoding: 'TAPROOT',
                };
            }
            return Buffer.byteLength(params.data) > OP_RETURN_MAX_BYTES
                ? buildChunkCommit(coin, params.data)
                : buildInline(coin, params.data);
        },
        async spendP2sh(params) {
            requests.push({ method: 'spend_p2sh', params });
            requireCompressed(params.compressedPubKey);
            const commit = Transaction.fromHex(params.p2shHex);
            const coins = commit.outs.map((_out, vout) => ({ txid: commit.getId(), vout }));
            const scripts = chunksOf(payloadOf(params.data), CHUNK_BYTES).map((chunk) => bscript.compile([
                chunk, opcodes.OP_DROP, opcodes.OP_DUP, opcodes.OP_HASH160, keyHash,
                opcodes.OP_EQUALVERIFY, opcodes.OP_CHECKSIG,
            ]));
            const total = commit.outs.reduce((sum, out) => sum + out.value, 0);
            return {
                psbt: psbtSpending(coins, [{ address, value: total - FEE }], (index) => ({
                    nonWitnessUtxo: commit.toBuffer(), redeemScript: scripts[index],
                })),
            };
        },
        async broadcastTx(txHex) {
            const tx = Transaction.fromHex(txHex);
            const txid = tx.getId();
            if (txs.has(txid)) throw new Error('txn-already-in-mempool');
            const keys = tx.ins.map((_input, index) => verifyInput(tx, index));
            tx.ins.forEach((input) => {
                spent.add(`${Buffer.from(input.hash).reverse().toString('hex')}:${input.index}`);
            });
            signers.push(...keys);
            txs.set(txid, tx);
            actions.set(txid, actions.size + 1);
            return { txid };
        },
        async getTxBlock(txid) { return txs.has(txid) ? { block_height: 100 } : null; },
        async getUTXOs() { return { utxos: sourceCoins() }; },
    };

    /** Wrap the real SDK with this encoder and an explorer that credits every SEND. */
    function wrapSdk(sdk) {
        const wrapped = Object.create(sdk);
        const own = {
            encoder,
            getTransaction: async (txid) => (txs.has(txid) ? {
                tx_hash: txid, block_index: 100, actions: [{ action_index: actions.get(txid), status: 'valid' }],
            } : null),
            getAction: async (actionIndex) => ({ action_index: actionIndex, action: 'SEND', status: 'valid' }),
        };
        for (const [name, value] of Object.entries(own)) Object.defineProperty(wrapped, name, { value });
        return wrapped;
    }

    return {
        encoder,
        wrapSdk,
        requests,
        /** Collect the public key behind each signed input, in broadcast order. */
        signers,
        /** Refuse the next batch build with `error`, after its funding went out. */
        refuseNextBatch: (error) => { refuseNext.push(error); },
        broadcastCount: () => actions.size,
    };
}
