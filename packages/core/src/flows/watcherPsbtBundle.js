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

export const WATCHER_BUNDLE_PREFIX = 'xcw-psbt-bundle:';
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
