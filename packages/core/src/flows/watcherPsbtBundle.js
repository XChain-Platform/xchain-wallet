// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { Psbt, Transaction } from 'bitcoinjs-lib';

export const WATCHER_BUNDLE_PREFIX = 'xcw-psbt-bundle:';
export const SIGNED_WATCHER_BUNDLE_PREFIX = 'xcw-signed-bundle:';
export const WATCHER_BUNDLE_VERSION = 1;

const PAIR_CARRIERS = new Set(['P2SH', 'P2WSH', 'TAPROOT']);
const HEX = /^(?:[0-9a-f]{2})+$/i;
const TXID = /^[0-9a-f]{64}$/i;

function payloadOf(value) {
    return {
        type: 'xchain-watcher-psbt-bundle',
        version: WATCHER_BUNDLE_VERSION,
        carrier: value.carrier,
        chainId: value.chainId,
        commitPsbtHex: value.commitPsbtHex,
        commitTxid: value.commitTxid,
        revealPsbtHex: value.revealPsbtHex,
        commitFeeSats: value.commitFeeSats,
        revealFeeSats: value.revealFeeSats,
        carrierOutputSats: value.carrierOutputSats,
        carrierScripts: Array.isArray(value.carrierScripts) ? value.carrierScripts : [],
        recovery: value.recovery && typeof value.recovery === 'object' ? value.recovery : {},
        ...(value.phase ? { phase: value.phase } : {}),
    };
}

function checksumOf(payload) {
    return bytesToHex(sha256(utf8ToBytes(JSON.stringify(payload))));
}

function assertBundlePayload(payload) {
    if (!payload || payload.type !== 'xchain-watcher-psbt-bundle'
        || payload.version !== WATCHER_BUNDLE_VERSION
        || !PAIR_CARRIERS.has(payload.carrier)
        || typeof payload.chainId !== 'string' || !payload.chainId
        || typeof payload.commitPsbtHex !== 'string' || !HEX.test(payload.commitPsbtHex)
        || typeof payload.revealPsbtHex !== 'string' || !HEX.test(payload.revealPsbtHex)
        || typeof payload.commitTxid !== 'string' || !TXID.test(payload.commitTxid)
        || !isSats(payload.commitFeeSats)
        || !isSats(payload.revealFeeSats)
        || !isSats(payload.carrierOutputSats)
        || !Array.isArray(payload.carrierScripts)
        || !payload.carrierScripts.every((script) => typeof script === 'string' && HEX.test(script))
        || !payload.recovery || typeof payload.recovery !== 'object' || Array.isArray(payload.recovery)
        || (payload.phase !== undefined && payload.phase !== 'commit' && payload.phase !== 'reveal')) {
        throw new Error('Watcher PSBT bundle is incomplete or malformed.');
    }
}

function isSats(value) {
    return (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
        || (typeof value === 'string' && /^\d+$/.test(value));
}

export function watcherBundleFromParts(parts) {
    const payload = payloadOf(parts || {});
    assertBundlePayload(payload);
    return { ...payload, checksum: checksumOf(payload) };
}

export function encodeWatcherBundle(bundle) {
    const payload = payloadOf(bundle || {});
    assertBundlePayload(payload);
    const checksum = checksumOf(payload);
    if (bundle?.checksum && bundle.checksum !== checksum) {
        throw new Error('Watcher PSBT bundle checksum does not match its transactions.');
    }
    return `${WATCHER_BUNDLE_PREFIX}${JSON.stringify({ ...payload, checksum })}`;
}

export function decodeWatcherBundle(encoded) {
    if (typeof encoded !== 'string' || !encoded.trim().startsWith(WATCHER_BUNDLE_PREFIX)) {
        throw new Error('Watcher PSBT bundle prefix is missing.');
    }
    let value;
    try {
        value = JSON.parse(encoded.trim().slice(WATCHER_BUNDLE_PREFIX.length));
    } catch {
        throw new Error('Watcher PSBT bundle is not valid JSON.');
    }
    const payload = payloadOf(value);
    assertBundlePayload(payload);
    if (typeof value.checksum !== 'string' || value.checksum !== checksumOf(payload)) {
        throw new Error('Watcher PSBT bundle checksum does not match its transactions.');
    }
    return { ...payload, checksum: value.checksum };
}

export function splitWatcherBundle(bundle) {
    const whole = decodeWatcherBundle(encodeWatcherBundle(bundle));
    return ['commit', 'reveal'].map((phase) => {
        const phased = watcherBundleFromParts({ ...whole, phase });
        return {
            phase,
            fileName: phase === 'commit' ? 'xchain-commit.xcw' : 'xchain-reveal.xcw',
            psbtHex: phase === 'commit' ? whole.commitPsbtHex : whole.revealPsbtHex,
            contents: encodeWatcherBundle(phased),
        };
    });
}

export function isWatcherBundleInput(value) {
    return typeof value === 'string' && value.trim().startsWith(WATCHER_BUNDLE_PREFIX);
}

function signedArtifact(value) {
    const artifact = value && typeof value === 'object' ? value : {};
    return {
        signedPsbtHex: typeof artifact.signedPsbtHex === 'string' ? artifact.signedPsbtHex : '',
        txHex: typeof artifact.txHex === 'string' ? artifact.txHex : '',
        txid: typeof artifact.txid === 'string' ? artifact.txid : '',
    };
}

function signedPayloadOf(value) {
    return {
        type: 'xchain-watcher-signed-bundle',
        version: WATCHER_BUNDLE_VERSION,
        bundleChecksum: value.bundleChecksum,
        commit: signedArtifact(value.commit),
        reveal: signedArtifact(value.reveal),
    };
}

function assertSignedPayload(payload) {
    if (!payload || payload.type !== 'xchain-watcher-signed-bundle'
        || payload.version !== WATCHER_BUNDLE_VERSION
        || typeof payload.bundleChecksum !== 'string' || !TXID.test(payload.bundleChecksum)
        || !payload.commit || !payload.reveal) {
        throw new Error('Signed watcher bundle is incomplete or malformed.');
    }
    for (const artifact of [payload.commit, payload.reveal]) {
        if ((!artifact.signedPsbtHex && !artifact.txHex)
            || (artifact.signedPsbtHex && !HEX.test(artifact.signedPsbtHex))
            || (artifact.txHex && !HEX.test(artifact.txHex))
            || (artifact.txid && !TXID.test(artifact.txid))) {
            throw new Error('Signed watcher bundle is incomplete or malformed.');
        }
    }
}

function transactionTemplate(psbtHex) {
    const psbt = Psbt.fromHex(psbtHex);
    return Transaction.fromBuffer(psbt.data.globalMap.unsignedTx.toBuffer());
}

function sameTransactionTemplate(left, right) {
    return left.version === right.version
        && left.locktime === right.locktime
        && left.ins.length === right.ins.length
        && left.outs.length === right.outs.length
        && left.ins.every((input, index) => {
            const other = right.ins[index];
            return input.hash.equals(other.hash)
                && input.index === other.index
                && input.sequence === other.sequence;
        })
        && left.outs.every((output, index) => {
            const other = right.outs[index];
            return output.value === other.value && output.script.equals(other.script);
        });
}

function normalizeSignedArtifact(artifact, expectedPsbtHex) {
    const input = signedArtifact(artifact);
    let signedTx = null;
    if (input.signedPsbtHex) {
        signedTx = Psbt.fromHex(input.signedPsbtHex).extractTransaction();
    }
    if (input.txHex) {
        const rawTx = Transaction.fromHex(input.txHex);
        if (signedTx
            && signedTx.toBuffer().toString('hex') !== rawTx.toBuffer().toString('hex')) {
            throw new Error('Signed watcher bundle contains conflicting transaction formats.');
        }
        signedTx = rawTx;
    }
    if (!signedTx || !sameTransactionTemplate(signedTx, transactionTemplate(expectedPsbtHex))) {
        throw new Error('Signed watcher bundle does not match the exported bundle.');
    }
    const txid = signedTx.getId();
    if (input.txid && input.txid !== txid) {
        throw new Error('Signed watcher bundle transaction id does not match its bytes.');
    }
    return {
        signedPsbtHex: input.signedPsbtHex,
        txHex: signedTx.toBuffer().toString('hex'),
        txid,
    };
}

export function validateSignedWatcherBundle({ bundle, signed }) {
    const expected = decodeWatcherBundle(encodeWatcherBundle(bundle));
    const commit = normalizeSignedArtifact(signed?.commit, expected.commitPsbtHex);
    const reveal = normalizeSignedArtifact(signed?.reveal, expected.revealPsbtHex);
    if (commit.txid !== expected.commitTxid) {
        throw new Error('Signed watcher bundle commit does not match the exported bundle.');
    }
    return { commit, reveal };
}

export function matchSignedWatcherLeg({ bundle, signedPsbtHex }) {
    const expected = decodeWatcherBundle(encodeWatcherBundle(bundle));
    for (const phase of ['commit', 'reveal']) {
        try {
            const artifact = normalizeSignedArtifact(
                { signedPsbtHex },
                phase === 'commit' ? expected.commitPsbtHex : expected.revealPsbtHex,
            );
            if (phase === 'commit' && artifact.txid !== expected.commitTxid) continue;
            return { phase, artifact };
        } catch {
            // Try the other phase before reporting that the signed PSBT differs.
        }
    }
    throw new Error('Signed watcher bundle does not match the exported bundle.');
}

export function encodeSignedWatcherBundle({ bundle, signed }) {
    const expected = decodeWatcherBundle(encodeWatcherBundle(bundle));
    const normalized = validateSignedWatcherBundle({ bundle: expected, signed });
    const payload = signedPayloadOf({
        bundleChecksum: expected.checksum,
        ...normalized,
    });
    const checksum = checksumOf(payload);
    return `${SIGNED_WATCHER_BUNDLE_PREFIX}${JSON.stringify({ ...payload, checksum })}`;
}

export function decodeSignedWatcherBundle(encoded, expectedBundle) {
    if (typeof encoded !== 'string' || !encoded.trim().startsWith(SIGNED_WATCHER_BUNDLE_PREFIX)) {
        throw new Error('Signed watcher bundle prefix is missing.');
    }
    let value;
    try {
        value = JSON.parse(encoded.trim().slice(SIGNED_WATCHER_BUNDLE_PREFIX.length));
    } catch {
        throw new Error('Signed watcher bundle is not valid JSON.');
    }
    const payload = signedPayloadOf(value);
    assertSignedPayload(payload);
    if (typeof value.checksum !== 'string' || value.checksum !== checksumOf(payload)) {
        throw new Error('Signed watcher bundle checksum does not match its transactions.');
    }
    const expected = decodeWatcherBundle(encodeWatcherBundle(expectedBundle));
    if (payload.bundleChecksum !== expected.checksum) {
        throw new Error('Signed watcher bundle does not match the exported bundle.');
    }
    return validateSignedWatcherBundle({ bundle: expected, signed: payload });
}

export function isSignedWatcherBundleInput(value) {
    return typeof value === 'string' && value.trim().startsWith(SIGNED_WATCHER_BUNDLE_PREFIX);
}
