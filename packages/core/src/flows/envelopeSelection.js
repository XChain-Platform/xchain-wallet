// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// envelopeSelection. Whether the confirm lane asks the encoder for a Taproot
// envelope, decided once for every action rather than per form.
//
// A payload over the legacy compiled ceiling cannot ride one data carrier, and
// the encoder only reaches for the envelope when asked with `encoding: 'AUTO'`
// and the signer's tapscript capability asserted. Deciding it here, once,
// means no action (a long broadcast, a large list) fails at build time on a
// chain and signer that could have carried it because its form never opted in.

import { isDeviceAddressSource } from '../schemas/constants.js';
import { MAX_COMPILED_ACTION_BYTES, pushPrefixSize } from './fileSizeLimits.js';
import { signerSupportsTapscript } from './signerCapability.js';

function liveSignerSupportsTapscript(signer) {
    if (!signer || typeof signer !== 'object') return false;
    try {
        return signer.kind === 'software';
    } catch {
        return false;
    }
}

// UTF-8 byte length of a string, portable across the host (Node) and any
// worker/browser build of core. A MEMO or FILE payload can be multi-byte, and
// undercounting would size a legitimate payload below its real carrier cost.
function byteLen(value) {
    const string = String(value);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(string).length;
    if (typeof Buffer !== 'undefined') return Buffer.byteLength(string, 'utf8');
    return string.length;
}

/**
 * Byte length of rawData as the encoder reads it (Buffer.from(raw, 'binary')):
 * one byte per character, never UTF-8, which would loosen the carrier allowance.
 *
 * @param {unknown} rawData
 * @returns {number}
 */
export function rawDataByteLen(rawData) {
    if (rawData == null) return 0;
    if (typeof rawData.byteLength === 'number') return rawData.byteLength;
    return String(rawData).length;
}

/**
 * Size of script.compile([actionString, rawData]), the one sizer the confirm lane
 * and the atomic submit path share. A compression report's stored length may
 * only shrink rawData, since the encoder is what the carrier allowance polices.
 *
 * @param {string|null|undefined} actionString  null counts as no action bytes
 * @param {unknown} rawData
 * @param {{ compressed?: boolean, storedLength?: number|string }|null} [compression]
 * @returns {number}
 */
export function compiledPayloadByteLen(actionString, rawData, compression = null) {
    const actionBytes = actionString == null ? 0 : byteLen(actionString);
    if (rawData == null) return actionBytes + pushPrefixSize(actionBytes);
    let rawBytes = rawDataByteLen(rawData);
    const stored = compression && compression.compressed === true
        ? Number(compression.storedLength)
        : NaN;
    if (Number.isSafeInteger(stored) && stored >= 0) rawBytes = Math.min(rawBytes, stored);
    return actionBytes + pushPrefixSize(actionBytes) + rawBytes + pushPrefixSize(rawBytes);
}

/**
 * Whether this chain declares support for carrying a Taproot envelope.
 *
 * @param {{ taprootEnvelope?: boolean }|null|undefined} descriptor chain descriptor
 * @returns {boolean}
 */
export function chainCarriesEnvelope(descriptor) {
    return descriptor?.taprootEnvelope === true;
}

/**
 * Whether this chain can carry a Taproot envelope, either by an explicit
 * capability declaration or by listing Taproot among its address types.
 *
 * @param {{ taprootEnvelope?: boolean, addressTypes?: string[] }|null|undefined} descriptor chain descriptor
 * @returns {boolean}
 */
export function envelopeChainFor(descriptor) {
    return chainCarriesEnvelope(descriptor)
        || (Array.isArray(descriptor?.addressTypes) && descriptor.addressTypes.includes('p2tr'));
}

/**
 * Why the Upload method field cannot offer a Taproot envelope.
 *
 * @param {object} args
 * @param {{ coin?: string, taprootEnvelope?: boolean, addressTypes?: string[] }|null|undefined} args.descriptor
 * @param {{ source?: string }|null|undefined} args.fromAddress
 * @param {boolean} [args.isWatcherMode=false]
 * @returns {'noTaproot'|'chain'|'watcher'|'hardware'|'watchOnly'|'signer'|null}
 */
export function envelopeUnavailableReason({ descriptor, fromAddress, isWatcherMode = false }) {
    if (!envelopeChainFor(descriptor)) {
        return descriptor?.coin === 'dogecoin' ? 'noTaproot' : 'chain';
    }
    if (isWatcherMode) return 'watcher';
    if (!fromAddress || typeof fromAddress !== 'object') return 'signer';
    let source;
    try {
        source = fromAddress.source;
    } catch {
        return 'signer';
    }
    if (isDeviceAddressSource(source)) return 'hardware';
    if (source === 'watch-only') return 'watchOnly';
    if (!signerSupportsTapscript(fromAddress)) return 'signer';
    return null;
}

/**
 * Whether this chain and signer can carry a Taproot envelope at all.
 *
 * @param {{ taprootEnvelope?: boolean, addressTypes?: string[] }|null|undefined} descriptor chain descriptor
 * @param {{ source?: string, kind?: string }|null|undefined} signer the spending Address record or live Signer
 * @returns {boolean}
 */
export function envelopeAvailableFor(descriptor, signer) {
    if (!envelopeChainFor(descriptor)) return false;
    // The signer half: a reveal nobody can sign would strand the commit.
    return signerSupportsTapscript(signer) || liveSignerSupportsTapscript(signer);
}

// The envelope internal key the encoder requires: a compressed secp256k1 key.
const COMPRESSED_PUBKEY_RE = /^(02|03)[0-9a-fA-F]{64}$/;

/**
 * The encoder options that request the envelope, or null to leave the request as is.
 *
 * A payload over the legacy ceiling asks with `encoding: 'AUTO'`; below it the
 * request stays byte-identical to what it always was. A caller that already
 * asked for AUTO or TAPROOT gets the fields that make that request buildable,
 * and a caller that chose any other encoding keeps it.
 *
 * The encoder picks the envelope only when it also has the spender's compressed
 * public key, which becomes the envelope's internal key. Without it AUTO falls
 * back to P2WSH and refuses the payload at the legacy 8 KB ceiling.
 *
 * @param {object} args
 * @param {{ addressTypes?: string[] }|null|undefined} args.descriptor
 * @param {{ source?: string, kind?: string }|null|undefined} args.signer
 * @param {object} args.encoderOpts           the request's encoder options, pubkey included
 * @param {number} args.compiledBytes         compiled action-plus-data size, uncompressed
 * @returns {{ encoding: string, options: object, compressedPubKey: string } | null}
 */
export function envelopeEncoderOpts({ descriptor, signer, encoderOpts, compiledBytes }) {
    const requested = encoderOpts?.encoding ?? null;
    const asksEnvelope = requested === 'AUTO' || requested === 'TAPROOT';
    // A legacy encoding the caller chose is its decision, never overridden here.
    if (requested !== null && !asksEnvelope) return null;
    // Small payloads fit the legacy carrier; an unasked request stays as it was.
    const oversized = Number.isFinite(compiledBytes) && compiledBytes > MAX_COMPILED_ACTION_BYTES;
    if (!asksEnvelope && !oversized) return null;
    if (!envelopeAvailableFor(descriptor, signer)) return null;
    // No usable internal key means no envelope; the request stays as it was.
    const internalKey = [encoderOpts?.compressedPubKey, encoderOpts?.pubkey]
        .find((k) => typeof k === 'string' && COMPRESSED_PUBKEY_RE.test(k));
    if (!internalKey) return null;
    return {
        encoding: requested ?? 'AUTO',
        options: { ...(encoderOpts?.options || {}), signerSupportsTapscript: true },
        compressedPubKey: internalKey,
    };
}
