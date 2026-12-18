// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { ctr } from '@noble/ciphers/aes';
import { Psbt } from 'bitcoinjs-lib';
import { dustFloorForOutput } from './cpfpPlan.js';
import { checkEnvelopeReveal } from './envelopeRevealCheck.js';
import { assertRevealSpendsCommitLegs } from '../sdk/p2shRevealInputs.js';
import { assertRevealPaysApprovedOutputs } from '../sdk/p2shRevealOutputs.js';

function exact(value, label) {
    if (typeof value === 'bigint' && value >= 0n) return value;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
    if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
    throw new Error(`tx.replace: replacement ${label} is not an exact satoshi amount`);
}

function refuseDustChange(plan, network, replacementOutputs = plan?.replacementOutputs) {
    if (!network || !Number.isInteger(plan?.changeIndex) || plan.changeIndex < 0) return;
    const change = replacementOutputs?.[plan.changeIndex];
    let dustFloor;
    try {
        dustFloor = dustFloorForOutput(network, change?.scriptPubKeyHex || change?.scriptPubKey || '');
    } catch (cause) {
        const refusal = new Error('tx.replace: replacement dust floor is unavailable for this network', { cause });
        refusal.code = 'RBF_UNAVAILABLE';
        throw refusal;
    }
    if (exact(change?.value, 'wallet change') < dustFloor) {
        const refusal = new Error('tx.replace: replacement change would be below the dust floor');
        refusal.code = 'RBF_UNAVAILABLE';
        throw refusal;
    }
}

export function assertReplacementPsbt({
    replacement, plan, actionString, decodeActionStringFromPsbt, psbtHex, network,
}) {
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
    refuseDustChange(plan, network, replacement.outputs);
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

const TWO_TRANSACTION_CARRIERS = new Set(['P2SH', 'P2WSH', 'TAPROOT']);
const SHARED_REFUSALS = new Set(['MULTI_LEG_UNSUPPORTED', 'BATCH_UNSUPPORTED']);

/**
 * The inline action string a speed-up must reproduce, or null when nothing is
 * decoded: a template with no data output, or a two-transaction reveal, whose
 * action the stored commit legs or envelope leaf carry and
 * assertStoredRevealReplacement checks by structure.
 */
export function recoverReplacementActionString({
    carrier, template, templatePsbtHex, decodeActionStringFromPsbt, chainId = 'this chain',
}) {
    if (TWO_TRANSACTION_CARRIERS.has(String(carrier || '').toUpperCase())) return null;
    const outputs = Array.isArray(template?.outputs) ? template.outputs : [];
    if (!outputs.some((output) => output?.scriptType === 'nulldata' || output?.address == null)) return null;
    if (typeof decodeActionStringFromPsbt !== 'function') {
        throw new Error(`tx.replace: SDK for "${chainId}" cannot recover the original action`);
    }
    const decoded = decodeActionStringFromPsbt(templatePsbtHex);
    const actionString = typeof decoded === 'string' ? decoded : decoded?.actionString;
    if (decoded?.ok === false || typeof actionString !== 'string' || !actionString) {
        throw new Error('tx.replace: original action could not be recovered');
    }
    return actionString;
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
    refuseDustChange(plan, network);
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

const MARKER_MAGIC = [0x58, 0x43, 0x48, 0x4e];

// Key the marker as the decoder reads it: AES-128-CTR on the txid the reveal's first input spends.
function markerKeystream(txid) {
    const ascii = new TextEncoder().encode(String(txid || '').toLowerCase());
    return ctr(ascii.slice(0, 16), ascii.slice(16, 32));
}

function markerPayload(script) {
    const bytes = Uint8Array.from(script || []);
    if (bytes.length < 3 || bytes[0] !== 0x6a || bytes[1] > 75 || bytes.length !== bytes[1] + 2) return null;
    return bytes.slice(2);
}

function markerPlaintext(script, txid) {
    const payload = markerPayload(script);
    if (!payload || !/^[0-9a-f]{64}$/i.test(String(txid || ''))) return null;
    const plain = markerKeystream(txid).decrypt(payload);
    return MARKER_MAGIC.every((byte, index) => plain[index] === byte) ? plain : null;
}

function txidOfHash(hash) {
    return Array.from(hash).reverse().map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexBytes(hex) {
    return Uint8Array.from((String(hex || '').match(/../g) || []).map((byte) => Number.parseInt(byte, 16)));
}

// Refuse a marker that decrypts only under a replaced commit's txid, which hides the action from the decoder.
function assertRevealMarkerRebound(originalReveal, replacementReveal) {
    const plainOf = (reveal) => {
        const txid = reveal?.inputs?.[0]?.prevTxHash;
        return (reveal?.outputs || [])
            .map((output) => markerPlaintext(hexBytes(output?.scriptPubKeyHex), txid))
            .find(Boolean) || null;
    };
    const original = plainOf(originalReveal);
    if (!original) return;
    const replacement = plainOf(replacementReveal);
    if (!replacement || replacement.length !== original.length
        || replacement.some((byte, index) => byte !== original[index])) {
        throw new Error('tx.replace: rebuilt reveal marker does not decrypt under the commit it spends');
    }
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
    const storedCommitTxid = reveal.txInputs.length ? txidOfHash(reveal.txInputs[0].hash) : '';
    const rekey = storedCommitTxid && storedCommitTxid !== String(replacementCommitTxid || '').toLowerCase();
    reveal.txOutputs.forEach((output, index) => {
        const plain = rekey ? markerPlaintext(output.script, storedCommitTxid) : null;
        const script = plain
            ? Buffer.concat([Buffer.from([0x6a, plain.length]), Buffer.from(markerKeystream(replacementCommitTxid).encrypt(plain))])
            : Buffer.from(output.script);
        result.addOutput({
            script,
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
    const stored = taprootCarrierFingerprint(originalPsbtHex, network);
    if (stored.length === 0 || stored.some((input) => input.tapLeafScript.length === 0)) {
        throw new Error('tx.replace: stored reveal has no Taproot leaf to compare');
    }
    const original = JSON.stringify(stored);
    const replacement = JSON.stringify(taprootCarrierFingerprint(replacementPsbtHex, network));
    if (original !== replacement) throw new Error('tx.replace: rebuilt reveal changed its Taproot carrier');
}

// Require each reveal input to unlock the data script the stored reveal named, in order.
function assertChunkRevealScriptsUnchanged(originalReveal, replacementReveal) {
    const original = Array.isArray(originalReveal?.inputs) ? originalReveal.inputs : [];
    const replacement = Array.isArray(replacementReveal?.inputs) ? replacementReveal.inputs : [];
    const script = (input) => String(input?.redeemScriptHex || '').toLowerCase()
        + ':' + String(input?.witnessScriptHex || '').toLowerCase();
    if (original.length === 0 || original.length !== replacement.length) {
        throw new Error('tx.replace: rebuilt reveal does not spend the stored data scripts');
    }
    original.forEach((input, index) => {
        if (!input?.redeemScriptHex && !input?.witnessScriptHex) {
            throw new Error(`tx.replace: stored reveal input ${index} has no data script to compare`);
        }
        const other = replacement[index];
        if (script(input) !== script(other) || Number(input?.prevTxIndex) !== Number(other?.prevTxIndex)) {
            throw new Error(`tx.replace: rebuilt reveal input ${index} changed its data script`);
        }
    });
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
    actionString = null,
}) {
    const commit = sdk.wallet.decomposePsbt(commitPsbtHex);
    const reveal = sdk.wallet.decomposePsbt(replacementRevealPsbtHex);
    if (carrier === 'P2SH' || carrier === 'P2WSH') {
        const originalReveal = sdk.wallet.decomposePsbt(originalRevealPsbtHex);
        assertChunkRevealScriptsUnchanged(originalReveal, reveal);
        assertRevealMarkerRebound(originalReveal, reveal);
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
    // Take the expected action from the stored record or the stored reveal, never the replacement.
    const decodeReplacement = () => sdk.decoder.decodeActionFromPsbt(replacementRevealPsbtHex);
    let action = typeof actionString === 'string' && actionString ? actionString : null;
    let decodeRevealAction = decodeReplacement;
    if (!action) {
        let stored;
        try { stored = sdk.decoder.decodeActionFromPsbt(originalRevealPsbtHex); } catch { stored = null; }
        action = typeof stored === 'string' ? stored : (stored?.ok === false ? null : stored?.actionString ?? null);
        // Accept a self-composed refusal the stored reveal shares, since the leaf compared above is byte-identical.
        if (!action && stored?.ok === false && SHARED_REFUSALS.has(stored.reason)) {
            action = `stored reveal refused as ${stored.reason}`;
            decodeRevealAction = () => {
                const decoded = decodeReplacement();
                return decoded?.ok === false && decoded.reason === stored.reason
                    ? { ok: true, actionString: action }
                    : decoded;
            };
        }
    }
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
        actionString: action ?? undefined,
        decodeRevealAction,
        rawData: null,
        revealPsbt: replacementRevealPsbtHex,
        network: networkName,
        assertEnvelopeCarrierBinding: () => {
            assertTaprootCarrierUnchanged(originalRevealPsbtHex, replacementRevealPsbtHex, network);
        },
    });
    if (!verdict.ok) throw new Error(`tx.replace: rebuilt reveal was refused (${verdict.reason})`);
}
