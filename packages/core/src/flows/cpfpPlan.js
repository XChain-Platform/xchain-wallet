// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { Transaction } from 'bitcoinjs-lib';
import {
    estimateSigopAdjustedVsize,
    sigopAdjustedVsize,
    sigopCost,
} from './txVsize.js';

export class CpfpPlanError extends Error {
    constructor(message) {
        super(message);
        this.name = 'CpfpPlanError';
    }
}

// Child vsize by the spent script type: one input of that type plus one output
// back to the source address, which is assumed to share it. Overhead is 10 vB
// legacy or 10.5 vB segwit (marker + flag), rounded up with the total.
const CHILD_SIZE_BY_SCRIPT = [
    {
        name: 'p2pkh', test: /^76a914[0-9a-f]{40}88ac$/,
        weight: 768, sigopCost: 4, inputWeight: 592, inputSigopCost: 0, segwit: false,
    },
    {
        name: 'p2wpkh', test: /^0014[0-9a-f]{40}$/,
        weight: 440, sigopCost: 1, inputWeight: 272, inputSigopCost: 1, segwit: true,
    },
    {
        name: 'p2sh-p2wpkh', test: /^a914[0-9a-f]{40}87$/,
        weight: 536, sigopCost: 1, inputWeight: 364, inputSigopCost: 1, segwit: true,
    },
    {
        name: 'p2tr', test: /^5120[0-9a-f]{64}$/,
        weight: 444, sigopCost: 0, inputWeight: 230, inputSigopCost: 0, segwit: true,
    },
];

// A witness program (v0 to v16) cannot be spent as planned on a chain without segwit.
function isWitnessProgram(scriptPubKey) {
    return /^(?:00|5[1-9a-f]|60)(?:14[0-9a-f]{40}|20[0-9a-f]{64})$/.test(scriptPubKey);
}

// Read the chain's dust floor and segwit flag; never fall back to Bitcoin's 546
// (it would let a Dogecoin child output under the 100000-koinu floor through).
function networkRules(network) {
    const dust = Number(network?.dustThreshold);
    if (!Number.isSafeInteger(dust) || dust <= 0) {
        throw new CpfpPlanError('planCpfpChild: dust floor is unknown for this network');
    }
    return { dust: BigInt(dust), supportsSegwit: network.supportsSegwit !== false };
}

// Bytes a node prices for a P2PKH output and its spend; a per-byte chain's threshold is 182 times its dust rate.
const P2PKH_DUST_BYTES = 182n;

// Price an output and its spend as GetDustThreshold does: 148 bytes to spend, or 67 for a witness program.
function dustBytesForScript(script) {
    const serialized = 9n + BigInt(script.length / 2);
    if (isWitnessProgram(script)) return serialized + 67n;
    return /^(?:76a914[0-9a-f]{40}88ac|a914[0-9a-f]{40}87)$/.test(script) ? serialized + 148n : P2PKH_DUST_BYTES;
}

/**
 * The smallest value a node relays for an output paying `scriptPubKey`. An
 * unrecognised script, or a chain with a flat limit such as Dogecoin, keeps
 * the network's full threshold.
 *
 * @param {{ dustThreshold: number, supportsSegwit?: boolean }} network
 * @param {string} [scriptPubKey] hex
 * @returns {bigint}
 */
export function dustFloorForOutput(network, scriptPubKey = '') {
    const rules = networkRules(network);
    const script = String(scriptPubKey).toLowerCase();
    if (!rules.supportsSegwit && isWitnessProgram(script)) {
        throw new CpfpPlanError('planCpfpChild: this network has no segwit, so the output cannot be spent');
    }
    if (!rules.supportsSegwit || rules.dust % P2PKH_DUST_BYTES !== 0n) return rules.dust;
    return (rules.dust / P2PKH_DUST_BYTES) * dustBytesForScript(script);
}

function sats(value, label) {
    if (typeof value === 'bigint' && value >= 0n) return value;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
    if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
    throw new CpfpPlanError(`planCpfpChild: ${label} must be an exact non-negative satoshi amount`);
}

function wireAmount(value) {
    return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : String(value);
}

function outpointKey(txid, vout) {
    return `${String(txid || '').toLowerCase()}:${Number(vout)}`;
}

function hashToTxid(hash) {
    return Array.from(hash).reverse().map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Every outpoint the given pending transactions spend, read from signed bytes
 * and from decomposed plans; unreadable entries are skipped.
 *
 * @param {{ txHexes?: Array<string|null|undefined>, decomposed?: Array<object|null|undefined> }} [opts]
 * @returns {string[]} `txid:vout` keys
 */
export function pendingSpentOutpoints({ txHexes = [], decomposed = [] } = {}) {
    const spent = new Set();
    for (const hex of txHexes) {
        if (typeof hex !== 'string' || !hex) continue;
        let tx;
        try { tx = Transaction.fromHex(hex); } catch { continue; }
        for (const input of tx.ins) spent.add(outpointKey(hashToTxid(input.hash), input.index));
    }
    for (const plan of decomposed) {
        for (const input of Array.isArray(plan?.inputs) ? plan.inputs : []) {
            const txid = input?.prevTxHash || input?.txid;
            const vout = input?.prevTxIndex ?? input?.vout;
            if (/^[0-9a-fA-F]{64}$/.test(String(txid || '')) && Number.isInteger(Number(vout))) {
                spent.add(outpointKey(txid, vout));
            }
        }
    }
    return [...spent];
}

/**
 * Size and fee of an unconfirmed transaction the CPFP parent spends, so the
 * child can pay for the whole package the node scores.
 *
 * @param {{ txid: string, decomposed: object, transaction: object, prevouts?: Array<{script: Uint8Array, value: number}> }} opts
 * @returns {{ txid: string, vbytes: number, feeSats: string }}
 */
export function cpfpAncestor({ txid, decomposed, transaction, prevouts } = {}) {
    const inputs = Array.isArray(decomposed?.inputs) ? decomposed.inputs : [];
    const outputs = Array.isArray(decomposed?.outputs) ? decomposed.outputs : [];
    if (inputs.length === 0 || outputs.length === 0 || !transaction) {
        throw new CpfpPlanError('planCpfpChild: ancestor transaction is unreadable');
    }
    const inputTotal = inputs.reduce((sum, input, i) => sum + sats(input?.value, `ancestor input ${i}`), 0n);
    const outputTotal = outputs.reduce((sum, output, i) => sum + sats(output?.value, `ancestor output ${i}`), 0n);
    if (outputTotal >= inputTotal) throw new CpfpPlanError('planCpfpChild: ancestor has no readable positive fee');
    const spentPrevouts = prevouts ?? inputs.map((input) => {
        const scriptHex = String(input?.scriptPubKeyHex || input?.scriptPubKey || '');
        return {
            script: Uint8Array.from((scriptHex.match(/../g) || []).map((byte) => Number.parseInt(byte, 16))),
            value: Number(input?.value),
        };
    });
    return {
        txid: String(txid || '').toLowerCase(),
        vbytes: sigopAdjustedVsize(transaction, spentPrevouts),
        feeSats: String(inputTotal - outputTotal),
    };
}

/**
 * Build exact-input encoder options for a child-pays-for-parent transaction.
 *
 * Used when the pending send did not signal BIP-125, so it cannot be replaced
 * and the only way to speed it up is to spend its wallet-owned change in a
 * child that carries enough fee for the parent and child together to reach
 * `feeRate` as a package.
 *
 * @param {object} opts
 * @param {string} opts.parentTxid
 * @param {import('../signers/types.js').DecomposedPsbt} opts.parent
 * @param {string} opts.sourceAddress
 * @param {string[]} [opts.ownAddresses]
 * @param {string|number} opts.feeRate Target package feeRate in sat/vB.
 * @param {object} [opts.parentTransaction] bitcoinjs-lib parent transaction.
 * @param {Array<{script: Uint8Array, value: number}>} [opts.parentPrevouts]
 * @param {number} [opts.parentVbytes] Sigop-adjusted size when raw transaction bytes are unavailable.
 * @param {number} [opts.childVbytes] Explicit sigop-adjusted child size. Defaults to the spent script type; an
 *   unrecognized script needs it passed explicitly.
 * @param {Array<object>} [opts.fundingUtxos] Confirmed same-address inputs available when change is too small.
 * @param {{ dustThreshold: number, supportsSegwit?: boolean }} opts.network The SDK network
 *   params (`sdk.wallet.getBitcoinNetwork()`); the plan is refused without a dust floor.
 * @param {Array<{ txid: string, vbytes: number, feeSats: string|number }>} [opts.ancestors] Unconfirmed
 *   transactions the parent spends (a two-transaction commit); one under `feeRate` joins the package.
 * @param {string[]} [opts.excludeOutpoints] `txid:vout` keys pending wallet transactions already spend.
 * @returns {{ encoderOpts: object, parentFeeSats: string, childFeeSats: string, packageFeeSats: string, packageVbytes: number }}
 */
export function planCpfpChild({
    parentTxid,
    parent,
    sourceAddress,
    ownAddresses = [sourceAddress],
    feeRate,
    parentTransaction,
    parentPrevouts,
    parentVbytes,
    childVbytes,
    fundingUtxos = [],
    network,
    ancestors = [],
    excludeOutpoints = [],
} = {}) {
    const txid = String(parentTxid || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(txid)) throw new CpfpPlanError('planCpfpChild: parentTxid is invalid');
    if (typeof sourceAddress !== 'string' || !sourceAddress) {
        throw new CpfpPlanError('planCpfpChild: sourceAddress is required');
    }
    if (!parent || !Array.isArray(parent.inputs) || parent.inputs.length === 0
        || !Array.isArray(parent.outputs) || parent.outputs.length === 0) {
        throw new CpfpPlanError('planCpfpChild: parent needs inputs and outputs');
    }
    const rate = typeof feeRate === 'number' ? feeRate : Number(String(feeRate ?? '').trim());
    if (!Number.isFinite(rate) || rate <= 0) {
        throw new CpfpPlanError('planCpfpChild: feeRate must be a positive satoshi-per-vbyte rate');
    }
    let parentSigopCost = null;
    let pBytes;
    if (parentTransaction !== undefined || parentPrevouts !== undefined) {
        if (!parentTransaction || !Array.isArray(parentPrevouts)) {
            throw new CpfpPlanError('planCpfpChild: parent transaction and prevouts must be provided together');
        }
        try {
            parentSigopCost = sigopCost(parentTransaction, parentPrevouts);
            pBytes = sigopAdjustedVsize(parentTransaction, parentPrevouts);
            const estimated = estimateSigopAdjustedVsize({
                weight: parentTransaction.weight(),
                sigopCost: parentSigopCost,
            });
            if (estimated !== pBytes) throw new Error('adjusted size mismatch');
        } catch (err) {
            throw new CpfpPlanError(`planCpfpChild: parent size is unreadable: ${err?.message || String(err)}`);
        }
    } else {
        pBytes = Number(parentVbytes);
    }
    if (!Number.isSafeInteger(pBytes) || pBytes <= 0) {
        throw new CpfpPlanError('planCpfpChild: sigop-adjusted parentVbytes is required');
    }
    const explicitChild = childVbytes !== undefined && childVbytes !== null;
    if (explicitChild && (!Number.isSafeInteger(Number(childVbytes)) || Number(childVbytes) <= 0)) {
        throw new CpfpPlanError('planCpfpChild: childVbytes must be a positive integer');
    }

    const inputTotal = parent.inputs.reduce((sum, input, i) => sum + sats(input?.value, `parent.inputs[${i}].value`), 0n);
    const outputs = parent.outputs.map((output, i) => ({
        address: typeof output?.address === 'string' && output.address ? output.address : null,
        value: sats(output?.value, `parent.outputs[${i}].value`),
        scriptPubKey: String(output?.scriptPubKeyHex || output?.scriptPubKey || '').toLowerCase(),
    }));
    const outputTotal = outputs.reduce((sum, output) => sum + output.value, 0n);
    if (outputTotal >= inputTotal) {
        throw new CpfpPlanError('planCpfpChild: parent has no readable positive fee');
    }
    const parentFee = inputTotal - outputTotal;

    const owned = new Set((Array.isArray(ownAddresses) ? ownAddresses : []).filter(Boolean));
    owned.add(sourceAddress);
    let vout = -1;
    for (let i = outputs.length - 1; i >= 0; i -= 1) {
        if (outputs[i].address && owned.has(outputs[i].address)) { vout = i; break; }
    }
    if (vout < 0) {
        throw new CpfpPlanError('planCpfpChild: parent has no wallet-owned output to spend');
    }
    const spend = outputs[vout];
    if (!/^(?:[0-9a-f]{2})+$/.test(spend.scriptPubKey)) {
        throw new CpfpPlanError('planCpfpChild: wallet-owned output has no usable scriptPubKey');
    }
    const scriptKind = CHILD_SIZE_BY_SCRIPT.find((kind) => kind.test.test(spend.scriptPubKey));
    if (!explicitChild && !scriptKind) {
        throw new CpfpPlanError('planCpfpChild: cannot size the child for this script type; pass childVbytes');
    }
    const initialChildBytes = explicitChild
        ? Number(childVbytes)
        : estimateSigopAdjustedVsize({
            weight: scriptKind.weight,
            sigopCost: scriptKind.sigopCost,
        });
    if (!Number.isSafeInteger(Math.ceil(rate * (pBytes + initialChildBytes)))
        || !Number.isSafeInteger(Math.ceil(rate * initialChildBytes))) {
        throw new CpfpPlanError('planCpfpChild: feeRate produces an inexact satoshi amount');
    }
    const dustFloor = dustFloorForOutput(network, spend.scriptPubKey);
    if (network.supportsSegwit === false && scriptKind?.segwit) {
        throw new CpfpPlanError('planCpfpChild: this network has no segwit, so the wallet-owned output cannot be spent');
    }

    // Skip every coin the parent or another pending wallet transaction already spends.
    const excluded = new Set([
        ...(Array.isArray(excludeOutpoints) ? excludeOutpoints : []).map((key) => String(key).toLowerCase()),
        ...pendingSpentOutpoints({ decomposed: [parent] }),
    ]);
    const parentSpends = new Set(parent.inputs.map((input) => String(input?.prevTxHash || input?.txid || '').toLowerCase()));
    let ancestorBytes = 0;
    let ancestorFee = 0n;
    const counted = new Set();
    for (const ancestor of Array.isArray(ancestors) ? ancestors : []) {
        const ancestorTxid = String(ancestor?.txid || '').toLowerCase();
        const vbytes = Number(ancestor?.vbytes);
        if (!parentSpends.has(ancestorTxid) || counted.has(ancestorTxid)
            || !Number.isSafeInteger(vbytes) || vbytes <= 0) continue;
        const fee = sats(ancestor?.feeSats, 'ancestor fee');
        // Skip an ancestor already at the rate: it is mined on its own and lends the child nothing.
        if (fee >= BigInt(Math.ceil(rate * vbytes))) continue;
        counted.add(ancestorTxid);
        ancestorBytes += vbytes;
        ancestorFee += fee;
    }
    const candidates = (Array.isArray(fundingUtxos) ? fundingUtxos : []).flatMap((row) => {
        const fundingTxid = String(row?.txid || '').toLowerCase();
        const fundingVout = Number(row?.vout);
        const fundingScript = String(row?.scriptPubKey || row?.scriptPubKeyHex || '').toLowerCase();
        const confirmations = Number(row?.confirmations);
        if (!/^[0-9a-f]{64}$/.test(fundingTxid)
            || !Number.isInteger(fundingVout) || fundingVout < 0
            || !Number.isInteger(confirmations) || confirmations < 1
            || fundingScript !== spend.scriptPubKey
            || (fundingTxid === txid && fundingVout === vout)
            || excluded.has(outpointKey(fundingTxid, fundingVout))) return [];
        let value;
        try { value = sats(row?.value, 'funding input value'); } catch { return []; }
        if (value === 0n) return [];
        return [{
            txid: fundingTxid,
            vout: fundingVout,
            value,
            scriptPubKey: fundingScript,
            confirmations,
            ...(typeof row?.nonWitnessUtxoHex === 'string' ? { nonWitnessUtxoHex: row.nonWitnessUtxoHex } : {}),
        }];
    });
    const selected = [];
    let selectedValue = spend.value;
    let childFee;
    let cBytes;
    for (;;) {
        cBytes = explicitChild
            ? Number(childVbytes)
            : estimateSigopAdjustedVsize({
                weight: scriptKind.weight + (selected.length * scriptKind.inputWeight),
                sigopCost: scriptKind.sigopCost + (selected.length * scriptKind.inputSigopCost),
            });
        const packageBytes = ancestorBytes + pBytes + cBytes;
        const roundedPackageFee = Math.ceil(rate * packageBytes);
        const roundedChildFee = Math.ceil(rate * cBytes);
        if (!Number.isSafeInteger(roundedPackageFee) || !Number.isSafeInteger(roundedChildFee)) {
            throw new CpfpPlanError('planCpfpChild: feeRate produces an inexact satoshi amount');
        }
        const packageFloor = BigInt(roundedPackageFee);
        const childFloor = BigInt(roundedChildFee);
        const paid = parentFee + ancestorFee;
        const shortfall = packageFloor > paid ? packageFloor - paid : 0n;
        childFee = shortfall > childFloor ? shortfall : childFloor;
        if (selectedValue >= childFee + dustFloor) break;
        const next = candidates[selected.length];
        if (!next) {
            throw new CpfpPlanError('planCpfpChild: wallet-owned output and confirmed funding cannot cover the child fee');
        }
        selected.push(next);
        selectedValue += next.value;
    }
    const packageBytes = pBytes + cBytes;
    const selectedInputs = [
        { txid, vout, value: spend.value, scriptPubKey: spend.scriptPubKey, confirmations: 0 },
        ...selected,
    ];

    return {
        encoderOpts: {
            change: spend.address,
            utxos: selectedInputs.map((input) => ({ ...input, value: wireAmount(input.value) })),
            customOutputs: [{
                address: spend.address,
                value: wireAmount(selectedValue - childFee),
            }],
            fee: wireAmount(childFee),
            rbf: true,
            unconfirmed: true,
            options: { exactInputs: true },
        },
        parentFeeSats: String(parentFee),
        childFeeSats: String(childFee),
        packageFeeSats: String(parentFee + childFee),
        parentVbytes: pBytes,
        childVbytes: cBytes,
        packageVbytes: packageBytes,
        ancestorVbytes: ancestorBytes,
        ancestorFeeSats: String(ancestorFee),
        parentSigopCost,
        fundingInputCount: selected.length,
        spendAddress: spend.address,
    };
}
