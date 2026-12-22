// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import {
    Psbt,
    Transaction,
    address as bitcoinAddress,
    script as bitcoinScript,
} from 'bitcoinjs-lib';

const RBF_SEQUENCE = 0xfffffffd;
const FINAL_SEQUENCE = 0xffffffff;

function exact(value, label) {
    if (typeof value === 'bigint' && value >= 0n) return value;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
    if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
    throw new Error(`tx.cpfp: ${label} is not an exact satoshi amount`);
}

export function signedParentEstimate(psbtHex, decomposed) {
    const parsed = Psbt.fromHex(psbtHex);
    const tx = Transaction.fromBuffer(parsed.data.globalMap.unsignedTx.toBuffer());
    decomposed.inputs.forEach((input, index) => {
        const type = String(input?.scriptType || '').toLowerCase();
        const redeem = String(input?.redeemScriptHex || '');
        const witness = String(input?.witnessScriptHex || '');
        if (type === 'p2pkh') {
            tx.ins[index].script = bitcoinScript.compile([Buffer.alloc(72), Buffer.alloc(33)]);
        } else if (witness || type === 'p2wsh') {
            if (!witness) throw new Error('tx.cpfp: parent P2WSH input has no witness script');
            tx.ins[index].witness = [Buffer.alloc(72), Buffer.alloc(33), Buffer.from(witness, 'hex')];
        } else if (redeem && type === 'p2sh') {
            tx.ins[index].script = bitcoinScript.compile([
                Buffer.alloc(72), Buffer.alloc(33), Buffer.from(redeem, 'hex'),
            ]);
        } else if (type === 'p2sh-p2wpkh' || type === 'p2sh') {
            tx.ins[index].script = bitcoinScript.compile([Buffer.alloc(22)]);
            tx.ins[index].witness = [Buffer.alloc(72), Buffer.alloc(33)];
        } else if (type === 'p2wpkh') {
            tx.ins[index].witness = [Buffer.alloc(72), Buffer.alloc(33)];
        } else if (type === 'p2tr') {
            tx.ins[index].witness = [Buffer.alloc(64)];
        } else {
            throw new Error(`tx.cpfp: cannot estimate signed parent input ${index}`);
        }
    });
    return tx;
}

export function transactionForSizing(tx) {
    return {
        ins: tx.ins.map((input) => ({
            ...input,
            script: Uint8Array.from(input.script),
            witness: input.witness.map((item) => Uint8Array.from(item)),
        })),
        outs: tx.outs.map((output) => ({ ...output, script: Uint8Array.from(output.script) })),
        weight: () => tx.weight(),
    };
}

export function buildCpfpChildPsbt({ plan, network, parentTxHex } = {}) {
    const inputs = plan?.encoderOpts?.utxos;
    const output = plan?.encoderOpts?.customOutputs?.[0];
    if (!Array.isArray(inputs) || inputs.length === 0 || !output) {
        throw new Error('tx.cpfp: child plan is incomplete');
    }
    const parentTx = typeof parentTxHex === 'string' && parentTxHex
        ? Transaction.fromHex(parentTxHex)
        : null;
    const result = new Psbt({ network });
    result.setVersion(2);
    const sequence = plan.encoderOpts.rbf === true ? RBF_SEQUENCE : FINAL_SEQUENCE;
    inputs.forEach((input, index) => {
        const scriptHex = String(input?.scriptPubKey || input?.scriptPubKeyHex || '').toLowerCase();
        if (!/^(?:[0-9a-f]{2})+$/.test(scriptHex)) {
            throw new Error(`tx.cpfp: planned input ${index} has no usable script`);
        }
        const value = exact(input?.value, `planned input ${index}`);
        if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
            throw new Error(`tx.cpfp: planned input ${index} is too large for bitcoinjs`);
        }
        const data = {
            hash: input.txid,
            index: input.vout,
            sequence,
            witnessUtxo: { script: Buffer.from(scriptHex, 'hex'), value: Number(value) },
        };
        if (index === 0 && parentTx) {
            if (parentTx.getId().toLowerCase() !== String(input.txid).toLowerCase()) {
                throw new Error('tx.cpfp: stored parent transaction does not match the child plan');
            }
            data.nonWitnessUtxo = parentTx.toBuffer();
        } else if (typeof input.nonWitnessUtxoHex === 'string' && input.nonWitnessUtxoHex) {
            data.nonWitnessUtxo = Buffer.from(input.nonWitnessUtxoHex, 'hex');
        }
        result.addInput(data);
    });
    const outputValue = exact(output.value, 'planned output');
    if (outputValue > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new Error('tx.cpfp: planned output is too large for bitcoinjs');
    }
    const outputScript = typeof output.scriptPubKey === 'string' && output.scriptPubKey
        ? Buffer.from(output.scriptPubKey, 'hex')
        : bitcoinAddress.toOutputScript(output.address, network);
    result.addOutput({ script: outputScript, value: Number(outputValue) });
    return result.toBuffer().toString('hex');
}

export function assertCpfpChildPsbt(child, plan) {
    if (!child || !Array.isArray(child.inputs) || !Array.isArray(child.outputs)) {
        throw new Error('tx.cpfp: child PSBT could not be inspected');
    }
    const wantedInputs = plan.encoderOpts.utxos;
    const expectedSequence = plan.encoderOpts.rbf === true ? RBF_SEQUENCE : FINAL_SEQUENCE;
    if (child.inputs.length !== wantedInputs.length || child.outputs.length !== 1) {
        throw new Error('tx.cpfp: child changed its planned input or output count');
    }
    child.inputs.forEach((input, index) => {
        const wanted = wantedInputs[index];
        if (String(input?.prevTxHash || '').toLowerCase() !== wanted.txid
            || Number(input?.prevTxIndex) !== wanted.vout
            || exact(input?.value, `child input ${index}`) !== exact(wanted.value, `planned input ${index}`)
            || String(input?.scriptPubKeyHex || '').toLowerCase() !== wanted.scriptPubKey
            || input?.sequence !== expectedSequence) {
            throw new Error(`tx.cpfp: child changed planned input ${index}`);
        }
    });
    const output = child.outputs[0];
    const wantedOutput = plan.encoderOpts.customOutputs[0];
    if (output?.address !== wantedOutput.address
        || exact(output?.value, 'child output') !== exact(wantedOutput.value, 'planned output')) {
        throw new Error('tx.cpfp: child changed the self payment');
    }
}
