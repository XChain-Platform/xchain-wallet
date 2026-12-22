// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Faithful encoder answers for tests that drive the atomic submit lane with a
// fake encoder. The lane checks every encoder build against the request before
// signing, so a fake whose PSBT decomposes to outputs nobody asked for (or to
// none at all) reads as tampered. This makes a fake's commit decompose to what
// an honest encoder emits for the request: the carrier, every requested output
// (deferred to the reveal on the chunk lanes), and change to the change
// address. The decoder stubs answer for the action the request carried.

import { crypto as bcrypto } from 'bitcoinjs-lib';

const CARRIER_SCRIPT = '51';
const CHANGE_VALUE = 90000;

/** The commitment a chunk-lane carrier output makes to `scriptHex`. */
export function carrierOutputFor(encoding, scriptHex = CARRIER_SCRIPT, value = 6000) {
    const script = Buffer.from(scriptHex, 'hex');
    if (encoding === 'P2WSH') {
        return { address: null, scriptPubKeyHex: `0020${bcrypto.sha256(script).toString('hex')}`, scriptType: 'p2wsh', value };
    }
    return { address: null, scriptPubKeyHex: `a914${bcrypto.hash160(script).toString('hex')}87`, scriptType: 'p2sh', value };
}

const OP_RETURN_CARRIER = Object.freeze({ address: null, scriptPubKeyHex: '6a0458434e48', scriptType: 'nulldata', value: 0 });
const MULTISIGN_CARRIER = Object.freeze({
    address: null,
    scriptPubKeyHex: `51${['02', '03', '02'].map((prefix, index) => (
        `21${prefix}${String(index + 1).repeat(64)}`
    )).join('')}53ae`,
    scriptType: 'multisig',
    value: 600,
});

function encodingOf(answer) {
    return String(answer?.encoding || '').toUpperCase();
}

/** What an honest encoder's commit decomposes to for `opts` and its own `answer`. */
export function faithfulCommit(opts, answer, { changeValue = CHANGE_VALUE } = {}) {
    const encoding = encodingOf(answer);
    const requested = Array.isArray(opts?.customOutputs) ? opts.customOutputs.map((o) => ({ ...o })) : [];
    const outputs = [];
    if (encoding === 'P2SH' || encoding === 'P2WSH') {
        for (const script of answer.carrierScripts || []) outputs.push(carrierOutputFor(encoding, script));
    } else if (encoding === 'MULTISIGN') {
        outputs.push({ ...MULTISIGN_CARRIER }, ...requested);
    } else if (encoding === 'TAPROOT' && answer.envelope) {
        const { commitAddress, commitValue } = answer.envelope;
        outputs.push(...requested, { address: commitAddress, value: commitValue, scriptPubKeyHex: '5120' + 'ee'.repeat(32), scriptType: 'p2tr' });
    } else {
        if (opts?.data) outputs.push({ ...OP_RETURN_CARRIER });
        outputs.push(...requested);
    }
    if (opts?.change) outputs.push({ address: opts.change, scriptPubKeyHex: '0014' + 'cc'.repeat(20), scriptType: 'p2wpkh', value: changeValue });
    const inputs = [{ address: opts?.sourceAddress, value: 100_000_000 }];
    return { inputs, outputs };
}

/** What an honest envelope reveal decomposes to: it spends the commit output and pays the wallet. */
export function faithfulEnvelopeReveal(opts, answer, commit) {
    const { commitTxid, commitVout, commitValue } = answer.envelope;
    const funded = commit.outputs[commitVout] || {};
    return {
        inputs: [{ prevTxHash: commitTxid, prevTxIndex: commitVout, value: commitValue, scriptPubKeyHex: funded.scriptPubKeyHex }],
        outputs: [{ address: opts.change || opts.sourceAddress, scriptPubKeyHex: '0014' + 'cc'.repeat(20), scriptType: 'p2wpkh', value: 1000 }],
    };
}

/**
 * Decoder stubs that read back the action each build carried. A test's own
 * decoder entries win, so a case can still plant a mismatch.
 */
export function faithfulDecoder(actionOf, own = {}) {
    return {
        decodeActionStringFromPsbt: (hex) => ({ ok: true, actionString: actionOf(hex), pushes: ['action'] }),
        decodeActionFromPsbt: (hex) => ({ ok: true, actionString: actionOf(hex) }),
        rawDataMatches: () => true,
        verifyCarrierScripts: ({ carrierScripts }) => ({ ok: true, checked: carrierScripts.length }),
        assertEnvelopeCarrierBinding: () => {},
        ...own,
    };
}

/**
 * Make `sdk`'s fake encoder answer faithfully, keeping its createTx mock (and
 * its recorded calls) in place. Chunk answers gain one carrier script when the
 * fake named none; every PSBT the fake returns from createTx decomposes as an
 * honest commit (and its envelope reveal), and any other PSBT still goes to the
 * test's own decomposePsbt.
 *
 * @param {object} sdk   a test SDK whose encoder.createTx is a vi.fn
 * @param {{ changeValue?: number }} [options]
 * @returns {Map<string, { opts: object, answer: object }>}   builds by PSBT
 */
export function faithfulAtomicBuilds(sdk, options = {}) {
    const builds = new Map();
    const decomposed = new Map();
    const createTx = sdk.encoder.createTx;
    const impl = createTx.getMockImplementation();
    createTx.mockImplementation(async (opts) => {
        const answer = await impl(opts);
        const encoding = encodingOf(answer);
        if ((encoding === 'P2SH' || encoding === 'P2WSH') && !Array.isArray(answer.carrierScripts)) {
            answer.carrierScripts = [CARRIER_SCRIPT];
        }
        const commit = faithfulCommit(opts, answer, options);
        builds.set(answer.psbt, { opts, answer });
        decomposed.set(answer.psbt, commit);
        if (encoding === 'TAPROOT' && answer.envelope && answer.revealPsbt) {
            decomposed.set(answer.revealPsbt, faithfulEnvelopeReveal(opts, answer, commit));
        }
        return answer;
    });
    const fallback = sdk.wallet.decomposePsbt;
    sdk.wallet.decomposePsbt = (hex) => (decomposed.has(hex) ? decomposed.get(hex) : fallback(hex));
    const buildOf = (hex) => {
        for (const [psbt, build] of builds) {
            if (psbt === hex || build.answer.revealPsbt === hex) return build;
        }
        return undefined;
    };
    const actionOf = (hex) => {
        const build = buildOf(hex);
        return build?.answer.compression?.compressed ? build.answer.compression.data : build?.opts.data;
    };
    const decoder = faithfulDecoder(actionOf, sdk.decoder || {});
    const decodeActionStringFromPsbt = decoder.decodeActionStringFromPsbt;
    decoder.decodeActionStringFromPsbt = (hex) => ({
        ...decodeActionStringFromPsbt(hex),
        carrier: encodingOf(buildOf(hex)?.answer),
    });
    sdk.decoder = decoder;
    return builds;
}

/**
 * A registry that hands out ONE faithful SDK built from `sdk`, for fixtures
 * that would otherwise build a fresh SDK object on every get.
 */
export function faithfulRegistry(sdk, options = {}) {
    if (!sdk.wallet) sdk.wallet = {};
    if (typeof sdk.wallet.decomposePsbt !== 'function') {
        sdk.wallet.decomposePsbt = () => ({ inputs: [{}], outputs: [] });
    }
    faithfulAtomicBuilds(sdk, options);
    return { get: () => sdk };
}
