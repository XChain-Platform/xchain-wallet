// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { Psbt } from 'bitcoinjs-lib';
import { checkEnvelopeReveal } from './envelopeRevealCheck.js';
import { assertRevealSpendsCommitLegs } from '../sdk/p2shRevealInputs.js';
import { assertRevealPaysApprovedOutputs } from '../sdk/p2shRevealOutputs.js';

function exact(value, label) {
    if (typeof value === 'bigint' && value >= 0n) return value;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
    if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
    throw new Error(`tx.replace: replacement ${label} is not an exact satoshi amount`);
}

export function assertReplacementPsbt({ replacement, plan, actionString, decodeActionStringFromPsbt, psbtHex }) {
    if (!replacement || !Array.isArray(replacement.inputs) || !Array.isArray(replacement.outputs)) {
        throw new Error('tx.replace: replacement PSBT could not be inspected');
    }
    const expectedInputs = plan.encoderOpts.utxos;
    if (replacement.inputs.length !== expectedInputs.length) {
        throw new Error('tx.replace: encoder changed the replacement input count');
    }
    for (let i = 0; i < expectedInputs.length; i += 1) {
        const got = replacement.inputs[i];
        const want = expectedInputs[i];
        if (String(got?.prevTxHash || '').toLowerCase() !== want.txid
            || Number(got?.prevTxIndex) !== want.vout
            || exact(got?.value, `input ${i}`) !== exact(want.value, `planned input ${i}`)
            || String(got?.scriptPubKeyHex || '').toLowerCase() !== want.scriptPubKey
            || !Number.isInteger(got?.sequence)) {
            throw new Error(`tx.replace: encoder changed replacement input ${i}`);
        }
    }
    if (!replacement.inputs.some((input) => input.sequence < 0xfffffffe)) {
        throw new Error('tx.replace: replacement did not signal replaceability');
    }

    const expectedOutputs = plan.replacementOutputs;
    if (!Array.isArray(expectedOutputs) || replacement.outputs.length !== expectedOutputs.length) {
        if (actionString && replacement.outputs.length > (expectedOutputs?.length ?? 0)) {
            throw new Error('tx.replace: encoder changed the replacement action carrier');
        }
        throw new Error('tx.replace: encoder changed a replacement payment');
    }
    const fixedIndexes = new Set((plan.fixedOutputs || []).map((output) => output.index));
    for (let i = 0; i < expectedOutputs.length; i += 1) {
        const got = replacement.outputs[i];
        const want = expectedOutputs[i];
        const gotScript = String(got?.scriptPubKeyHex || got?.scriptPubKey || '').toLowerCase();
        const wantScript = String(want?.scriptPubKeyHex || want?.scriptPubKey || '').toLowerCase();
        const scriptChanged = wantScript ? gotScript !== wantScript : got?.address !== want?.address;
        if (scriptChanged || exact(got?.value, `output ${i}`) !== exact(want?.value, `planned output ${i}`)) {
            const label = fixedIndexes.has(i) ? `fixed output ${i}` : 'replacement fee or change output';
            throw new Error(`tx.replace: encoder changed ${label}`);
        }
    }
    if (actionString) {
        const decoded = decodeActionStringFromPsbt(psbtHex);
        const encodedAction = typeof decoded === 'string' ? decoded : decoded?.actionString;
        if (decoded?.ok === false || encodedAction !== actionString) {
            throw new Error('tx.replace: encoder changed the replacement action');
        }
    }
}

function unsignedTxOf(psbt) {
    return psbt?.data?.globalMap?.unsignedTx?.tx ?? null;
}

function unsignedInputData(input) {
    const copy = { ...input };
    delete copy.partialSig;
    delete copy.finalScriptSig;
    delete copy.finalScriptWitness;
    delete copy.tapKeySig;
    delete copy.tapScriptSig;
    return copy;
}

export function replacementPsbtFromPlan({ conflictPsbtHex, templatePsbtHex, plan, network }) {
    const conflict = Psbt.fromHex(conflictPsbtHex, { network });
    const template = Psbt.fromHex(templatePsbtHex, { network });
    const templateTx = unsignedTxOf(template);
    const result = new Psbt({ network });
    if (templateTx) {
        result.setVersion(templateTx.version);
        result.setLocktime(templateTx.locktime);
    }
    conflict.txInputs.forEach((input, index) => {
        result.addInput({
            hash: Buffer.from(input.hash),
            index: input.index,
            sequence: input.sequence,
            ...unsignedInputData(conflict.data.inputs[index]),
        });
    });
    plan.replacementOutputs.forEach((output, index) => {
        const scriptHex = output.scriptPubKeyHex || output.scriptPubKey;
        if (typeof scriptHex !== 'string' || !/^(?:[0-9a-f]{2})+$/i.test(scriptHex)) {
            throw new Error(`tx.replace: fixed output ${index} has no reproducible script`);
        }
        result.addOutput({
            script: Buffer.from(scriptHex, 'hex'),
            value: Number(output.value),
            ...(template.data.outputs[index] || {}),
        });
    });
    return result.toBuffer().toString('hex');
}

async function releaseExactInputs(encoder, utxos) {
    if (typeof encoder?.rpc !== 'function') {
        throw new Error('tx.replace: SDK cannot release the original input reservation');
    }
    const outpoints = utxos.map((input) => ({ txid: input.txid, vout: input.vout }));
    await encoder.rpc('release_inputs', { outpoints });
}

export async function buildReplacementPsbt({
    strategy,
    conflictPsbtHex,
    templatePsbtHex,
    plan,
    network,
    encoder,
    encoderRequest = {},
    encoding = null,
}) {
    if (strategy !== 'cancel') {
        try {
            return {
                psbt: replacementPsbtFromPlan({ conflictPsbtHex, templatePsbtHex, plan, network }),
                encoding,
            };
        } catch (err) {
            const hasOpaqueFixedOutput = plan.fixedOutputs.some((output) => (
                !output.address && !String(output.scriptPubKey || '').startsWith('6a')
            ));
            if (hasOpaqueFixedOutput) {
                err.code = 'RBF_UNAVAILABLE';
                throw err;
            }
        }
    }
    if (typeof encoder?.createTx !== 'function') {
        throw new Error('tx.replace: SDK cannot build a replacement transaction');
    }
    await releaseExactInputs(encoder, plan.encoderOpts.utxos);
    return encoder.createTx({ ...encoderRequest, ...plan.encoderOpts });
}

export function rebuildRevealPsbt({
    revealPsbtHex, replacementCommitTxid, replacementCommitTxHex, network,
}) {
    const reveal = Psbt.fromHex(revealPsbtHex, { network });
    const revealTx = unsignedTxOf(reveal);
    const result = new Psbt({ network });
    if (revealTx) {
        result.setVersion(revealTx.version);
        result.setLocktime(revealTx.locktime);
    }
    reveal.txInputs.forEach((input, index) => {
        const data = unsignedInputData(reveal.data.inputs[index]);
        if (replacementCommitTxHex && data.nonWitnessUtxo) {
            data.nonWitnessUtxo = Buffer.from(replacementCommitTxHex, 'hex');
        }
        result.addInput({
            hash: replacementCommitTxid,
            index: input.index,
            sequence: input.sequence,
            ...data,
        });
    });
    reveal.txOutputs.forEach((output, index) => {
        result.addOutput({
            script: Buffer.from(output.script),
            value: output.value,
            ...(reveal.data.outputs[index] || {}),
        });
    });
    return result.toBuffer().toString('hex');
}

function taprootCarrierFingerprint(psbtHex, network) {
    const psbt = Psbt.fromHex(psbtHex, { network });
    const hex = (value) => (value ? Buffer.from(value).toString('hex') : null);
    return psbt.data.inputs.map((input) => ({
        tapInternalKey: hex(input.tapInternalKey),
        tapMerkleRoot: hex(input.tapMerkleRoot),
        tapLeafScript: (input.tapLeafScript || []).map((leaf) => ({
            leafVersion: leaf.leafVersion,
            script: hex(leaf.script),
            controlBlock: hex(leaf.controlBlock),
        })),
    }));
}

function assertTaprootCarrierUnchanged(originalPsbtHex, replacementPsbtHex, network) {
    const original = JSON.stringify(taprootCarrierFingerprint(originalPsbtHex, network));
    const replacement = JSON.stringify(taprootCarrierFingerprint(replacementPsbtHex, network));
    if (original !== replacement) throw new Error('tx.replace: rebuilt reveal changed its Taproot carrier');
}

export function assertStoredRevealReplacement({
    carrier,
    sdk,
    commitPsbtHex,
    commitTxid,
    commitTxHex = '',
    originalRevealPsbtHex,
    replacementRevealPsbtHex,
    ownAddresses,
    chainId,
    network,
    networkName,
}) {
    const commit = sdk.wallet.decomposePsbt(commitPsbtHex);
    const reveal = sdk.wallet.decomposePsbt(replacementRevealPsbtHex);
    if (carrier === 'P2SH' || carrier === 'P2WSH') {
        const originalReveal = sdk.wallet.decomposePsbt(originalRevealPsbtHex);
        const own = new Set(ownAddresses);
        const deferredOutputs = originalReveal.outputs
            .filter((output) => output?.address && !own.has(output.address))
            .map((output) => ({ address: output.address, value: output.value }));
        assertRevealSpendsCommitLegs({
            decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
            revealPsbtHex: replacementRevealPsbtHex,
            phase1Outputs: commit.outputs,
            phase1Txid: commitTxid,
            phase1TxHex: commitTxHex,
            chainId,
            encoding: carrier,
        });
        assertRevealPaysApprovedOutputs({
            decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
            revealPsbtHex: replacementRevealPsbtHex,
            deferredOutputs,
            ownAddresses: own,
            phase1Txid: commitTxid,
            phase1TxHex: commitTxHex,
            chainId,
            encoding: carrier,
        });
        return;
    }
    if (carrier !== 'TAPROOT') return;
    assertTaprootCarrierUnchanged(originalRevealPsbtHex, replacementRevealPsbtHex, network);
    const decoded = sdk.decoder?.decodeActionFromPsbt?.(replacementRevealPsbtHex);
    const action = typeof decoded === 'string' ? decoded : decoded?.actionString;
    const input = reveal.inputs[0];
    const funded = commit.outputs[input?.prevTxIndex];
    const verdict = checkEnvelopeReveal({
        commit,
        reveal,
        envelope: {
            commitTxid,
            commitVout: input?.prevTxIndex,
            commitValue: funded?.value,
            commitAddress: funded?.address,
        },
        ownAddresses,
        actionString: action,
        decodeRevealAction: () => sdk.decoder.decodeActionFromPsbt(replacementRevealPsbtHex),
        rawData: null,
        revealPsbt: replacementRevealPsbtHex,
        network: networkName,
        assertEnvelopeCarrierBinding: () => {
            assertTaprootCarrierUnchanged(originalRevealPsbtHex, replacementRevealPsbtHex, network);
        },
    });
    if (!verdict.ok) throw new Error(`tx.replace: rebuilt reveal was refused (${verdict.reason})`);
}
