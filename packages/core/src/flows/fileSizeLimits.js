// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// fileSizeLimits (PC-28): encoding-aware upload ceilings for FILE
// publishes, replacing the flat "7000 bytes to be safe" guess.
//
// The real limit is consensus-side: every indexing decoder drops a
// transaction whose COMPILED ACTION push exceeds 8192 bytes
// (MAX_ACTION_DATA_LENGTH, xchain-documentation/protocol/constants.js),
// and the encoder enforces the same ceiling at encode time
// (MAX_COMPILED_ACTION_DATA_LENGTH, xchain-encoder/src/common/validator/constants.js).
// The embedding (OP_RETURN vs P2SH vs P2WSH) changes how the push rides
// the transaction, not this ceiling; the encoder auto-selects P2SH for
// anything past the 80-byte OP_RETURN lane, so file-sized payloads are
// always measured against the compiled 8192.
//
// The compiled push is bitcoin.script.compile([actionString, rawData]):
// two data pushes, each with a minimal-push length prefix (1 byte under
// 76, 2 bytes through 255, 3 bytes through 65535). So the exact budget
// for file bytes is 8192 minus the action string's own compiled size
// minus the raw push's prefix - computable per upload from the file's
// metadata, which is what the helpers below do.
//
// The action-string mirrors here are pinned against the real SDK
// serializer and bitcoinjs compile in unit tests; if the SDK's
// FormatSelector ever changes its trailing-empty trim, the pinned
// strings in fileSizeLimits.test.js catch the drift.

/**
 * Compiled-push ceiling, in bytes. Canonical source of truth:
 * xchain-documentation/protocol/constants.js MAX_ACTION_DATA_LENGTH.
 */
export const MAX_COMPILED_ACTION_BYTES = 8192;
export const OP_RETURN_MAX_PAYLOAD_BYTES = 80;
export const MULTISIGN_MAX_PAYLOAD_BYTES = 60;

/**
 * Taproot-envelope payload ceiling (§4). Vendored byte-equal from
 * xchain-documentation/protocol/constants.js ENVELOPE_MAX_PAYLOAD.
 *
 * It is DERIVED FROM WEIGHT, not chosen as a round number: the binding limit is
 * Bitcoin Core's MAX_STANDARD_TX_WEIGHT of 400,000 WU, and 400,000 payload bytes
 * build a 402,789 WU reveal that no node relays. Do not tidy it.
 *
 * It is measured on the SAME compiled stream as the 8192 above (the action push
 * plus the rawData push): §3.2 pins the reassembled envelope payload as
 * byte-identical to the compiled data stream the legacy lanes carry. Only the
 * envelope's own 520-byte chunk framing is excluded, and that is not part of
 * what these helpers count. So the two ceilings are interchangeable here and
 * only the NUMBER changes with the encoding.
 */
export const ENVELOPE_MAX_PAYLOAD = 390000;

/** The name a FILE action carries for a picked file the browser gave no name. */
export const FALLBACK_FILE_NAME = 'file.bin';

/** Multi-part FILE protocol bounds and exact per-piece stored-byte capacities. */
export const MULTIPART_FILE_MAX_PARTS = 65535;
export const MULTIPART_FILE_MAX_BYTES = 262_140_000_000;
export const GATED_MULTIPART_MAX_BYTES = 67_108_864;
export const MULTIPART_ENVELOPE_PART_CAPACITY = 389_920;
export const MULTIPART_STANDARD_PART_CAPACITY = 8_114;

export const MULTIPART_FILE_PART_CAPACITY = Object.freeze({
    envelope: MULTIPART_ENVELOPE_PART_CAPACITY,
    standard: MULTIPART_STANDARD_PART_CAPACITY,
});

const MULTIPART_TWO_DIGIT_ACTION_BYTES = 'FILE|2|'.length + 64 + '|'.length + 2;

export function multipartPartCapacity(carrier, indexDigits = 2) {
    const lane = String(carrier || 'TAPROOT').toUpperCase();
    const baseCapacity = lane === 'STANDARD' || lane === 'P2SH'
        ? MULTIPART_STANDARD_PART_CAPACITY
        : MULTIPART_ENVELOPE_PART_CAPACITY;
    const actionBytes = MULTIPART_TWO_DIGIT_ACTION_BYTES + indexDigits - 2;
    const baseCompiledAction = MULTIPART_TWO_DIGIT_ACTION_BYTES
        + pushPrefixSize(MULTIPART_TWO_DIGIT_ACTION_BYTES);
    const compiledAction = actionBytes + pushPrefixSize(actionBytes);
    return baseCapacity - (compiledAction - baseCompiledAction);
}

/** Activation time keyed by the trailing network segment of a chain id. */
export const FILE_MULTIPART_ACTIVATION_TIME = Object.freeze({
    mainnet: 0,
    testnet: 1_794_787_200,
    regtest: 0,
});

/** @param {string} chainId */
export function fileMultipartActivationTime(chainId) {
    const network = String(chainId ?? '').trim().toLowerCase().split('-').pop();
    return Object.hasOwn(FILE_MULTIPART_ACTIVATION_TIME, network)
        ? FILE_MULTIPART_ACTIVATION_TIME[network]
        : undefined;
}

/**
 * The compiled-push ceiling for an encoding. Anything that is not the Taproot
 * envelope keeps the legacy 8192: §4 raises the ceiling PER-ENCODING precisely
 * so the chunk lanes do not inherit a ~50x abuse ceiling for no benefit.
 *
 * @param {string} [encoding] - 'TAPROOT' for the envelope; anything else legacy
 * @returns {number}
 */
export function compiledCeilingFor(encoding) {
    return String(encoding ?? '').toUpperCase() === 'TAPROOT'
        ? ENVELOPE_MAX_PAYLOAD
        : MAX_COMPILED_ACTION_BYTES;
}

/**
 * AES-256-GCM envelope bytes prepended to gated ciphertext:
 * [iv 12][tag 16] (sdk.gatedFile.encryptWithKey layout).
 */
export const AES_GCM_ENVELOPE_BYTES = 28;

/**
 * Hex length of the ECIES key-handoff string riding the MESSAGE v2 leg
 * of a gated publish: version(1) + ephemeral pubkey(33) + iv(12) +
 * tag(16) + ct(33, the 0x01||K payload) = 95 bytes, hex-encoded.
 * Pinned against sdk.messaging.eciesEncryptBytes in unit tests.
 */
export const ECIES_HANDOFF_HEX_CHARS = 190;

/** KEY_HASH is always sha256 hex: 64 characters. */
const KEY_HASH_HEX_CHARS = 64;

/**
 * Minimal-push length-prefix size for an n-byte data push, matching
 * bitcoinjs script.compile. (A 1-byte push of 0x00-0x10/0x81 compiles
 * to a single opcode; treating it as prefix+byte over-counts by one,
 * which only ever makes the limit conservative.)
 *
 * @param {number} n
 * @returns {number}
 */
export function pushPrefixSize(n) {
    if (n < 0x4c) return 1;
    if (n <= 0xff) return 2;
    if (n <= 0xffff) return 3;
    return 5;
}

/** @param {string} s @returns {number} UTF-8 byte length */
function utf8Bytes(s) {
    return new TextEncoder().encode(s == null ? '' : String(s)).length;
}

/**
 * Largest raw push that still fits a byte budget once its own length
 * prefix is counted.
 *
 * @param {number} budget
 * @returns {number}
 */
function maxRawWithin(budget) {
    for (let cand = Math.max(0, budget - 1); cand >= 0; cand -= 1) {
        if (cand + pushPrefixSize(cand) <= budget) return cand;
    }
    return 0;
}

/**
 * The serialized public FILE v0 action string for the given metadata,
 * mirroring the SDK's FormatSelector.serialize (trailing empty fields
 * trimmed, so an untitled/unmemoed file is just `FILE|0|NAME|TYPE`)
 * and fileAction's field normalization (NAME/TYPE/TITLE trimmed, MEMO
 * kept verbatim).
 *
 * @param {{ name: string, type: string, title?: string, memo?: string }} meta
 * @returns {string}
 */
export function publicFileActionString({ name, type, title, memo, compression }) {
    const parts = [
        'FILE', '0',
        String(name ?? '').trim(),
        String(type ?? '').trim(),
        typeof title === 'string' ? title.trim() : '',
        typeof memo === 'string' ? memo : '',
    ];
    // COMPRESSION is the TENTH field. Setting it re-materializes every
    // optional field before it as an empty separator, because the trailing-empty
    // trim stops at the last non-empty value. So `FILE|0|N|T` becomes
    // `FILE|0|N|T|||||||1`. The marker therefore costs SIX TO EIGHT bytes, not
    // one, and how many depends on how much the trim had removed: a file with a
    // title and memo pays 6, a bare name+type pays 8. A budget that ignores this
    // overshoots exactly when the payload is already at the ceiling.
    if (String(compression ?? '') !== '') {
        while (parts.length < 10) parts.push('');
        parts.push(String(compression));
        return parts.join('|');
    }
    while (parts.length > 2 && parts[parts.length - 1] === '') parts.pop();
    return parts.join('|');
}

/**
 * Maximum raw file bytes for a PUBLIC FILE publish with this metadata.
 *
 * @param {{ name: string, type: string, title?: string, memo?: string }} meta
 * @returns {number}
 */
export function maxPublicFileBytes(meta, { encoding } = {}) {
    // Sized against BOTH worst cases at once, and they point in opposite
    // directions: compression GROWS the action string (§5.1, six to eight bytes)
    // but only ever SHRINKS the payload. So assume the marker IS present when
    // measuring the action, and assume it is NOT when measuring the file. The
    // result is a cap the upload cannot exceed whichever way try-and-keep lands.
    const a = utf8Bytes(publicFileActionString({ ...meta, compression: '1' }));
    return maxRawWithin(compiledCeilingFor(encoding) - (a + pushPrefixSize(a)));
}

/**
 * The gated-publish BATCH action string for the given metadata, with
 * KEY_HASH and the ECIES handoff as fixed-width placeholders (their
 * real values are only known at compose time but their lengths never
 * vary). Mirrors flows/gatedPublishAction.js exactly: the FILE sub-
 * command joins all 8 fields (no trailing trim; KEY_HASH is last and
 * non-empty), and the MESSAGE v2 leg is self-addressed. When a PC-29
 * unlock threshold is being emitted (post-flag-day only), the FILE
 * sub-command carries GATE_MIN_AMOUNT as a ninth field and the budget
 * shrinks by its width.
 *
 * @param {{ name: string, type: string, title?: string, memo?: string,
 *           gateTicker: string, coin: string, address: string,
 *           gateMinAmount?: string | null }} meta
 * @returns {string}
 */
export function gatedBatchActionString({ name, type, title, memo, gateTicker, coin, address, gateMinAmount }) {
    const fileCmd = [
        'FILE', '0',
        String(name ?? '').trim(),
        String(type ?? '').trim(),
        typeof title === 'string' ? title.trim() : '',
        typeof memo === 'string' ? memo : '',
        String(gateTicker ?? '').trim().toUpperCase(),
        '1',
        'k'.repeat(KEY_HASH_HEX_CHARS),
        ...(gateMinAmount != null && String(gateMinAmount).length > 0
            ? [String(gateMinAmount)]
            : []),
    ].join('|');
    const messageCmd = [
        'MESSAGE', '2',
        String(coin ?? ''),
        String(address ?? ''),
        'e'.repeat(ECIES_HANDOFF_HEX_CHARS),
    ].join('|');
    return `BATCH|0|${fileCmd};${messageCmd}`;
}

/**
 * Maximum PLAINTEXT bytes for a gated publish with this metadata: the
 * compiled budget left for the ciphertext push, minus the AES-GCM
 * envelope the ciphertext carries.
 *
 * @param {{ name: string, type: string, title?: string, memo?: string,
 *           gateTicker: string, coin: string, address: string,
 *           gateMinAmount?: string | null }} meta
 * @returns {number}
 */
export function maxGatedPlaintextBytes(meta, { encoding } = {}) {
    const a = utf8Bytes(gatedBatchActionString(meta));
    const maxCiphertext = maxRawWithin(compiledCeilingFor(encoding) - (a + pushPrefixSize(a)));
    return Math.max(0, maxCiphertext - AES_GCM_ENVELOPE_BYTES);
}
