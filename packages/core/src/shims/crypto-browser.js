// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Add Node's createPublicKey and verify to crypto-browserify for the Ed25519 SPKI keys
// the SDK checkpoint verifier uses; verify with strict RFC 8032 rules and throw on any other shape.

import { ed25519 } from '@noble/curves/ed25519';

export * from 'crypto-browserify';

const SPKI_ED25519_PREFIX = Uint8Array.from([
    0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
]);
const ED25519_PUBLIC_KEY_BYTES = 32;
const ED25519_SIGNATURE_BYTES = 64;

/** @type {WeakMap<object, Uint8Array>} */
const publicKeyBytes = new WeakMap();

class Ed25519PublicKey {
    get type() { return 'public'; }
    get asymmetricKeyType() { return 'ed25519'; }
}

/**
 * Copy a byte view into a plain Uint8Array, refusing anything else.
 * @param {unknown} value
 * @param {string} name
 * @returns {Uint8Array}
 */
function plainBytes(value, name) {
    if (!ArrayBuffer.isView(value)) {
        throw new TypeError(`crypto shim: ${name} must be a Buffer, TypedArray or DataView`);
    }
    return Uint8Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
}

/**
 * Import an Ed25519 public key given as `{ key, format: 'der', type: 'spki' }`.
 * @param {{ key: Uint8Array, format: string, type: string }} input
 * @returns {Ed25519PublicKey}
 */
export function createPublicKey(input) {
    if (!input || typeof input !== 'object' || ArrayBuffer.isView(input)
        || input.format !== 'der' || input.type !== 'spki') {
        throw new TypeError('crypto shim: only { key, format: "der", type: "spki" } keys are supported');
    }
    const der = plainBytes(input.key, 'key');
    const prefixLength = SPKI_ED25519_PREFIX.length;
    if (der.length !== prefixLength + ED25519_PUBLIC_KEY_BYTES
        || SPKI_ED25519_PREFIX.some((byte, i) => der[i] !== byte)) {
        throw new TypeError('crypto shim: only Ed25519 SPKI public keys are supported');
    }
    const key = new Ed25519PublicKey();
    publicKeyBytes.set(key, der.slice(prefixLength));
    return Object.freeze(key);
}

/**
 * Verify an Ed25519 signature the way Node's `crypto.verify(null, ...)` does.
 * @param {null | undefined} algorithm
 * @param {Uint8Array} data
 * @param {Ed25519PublicKey | { key: Uint8Array, format: string, type: string }} key
 * @param {Uint8Array} signature
 * @param {(err: Error | null, ok?: boolean) => void} [callback]
 * @returns {boolean | undefined}
 */
export function verify(algorithm, data, key, signature, callback) {
    if (algorithm !== null && algorithm !== undefined) {
        throw new TypeError('crypto shim: Ed25519 verify takes a null algorithm');
    }
    const raw = publicKeyBytes.get(key) || publicKeyBytes.get(createPublicKey(key));
    const message = plainBytes(data, 'data');
    const sig = plainBytes(signature, 'signature');
    const ok = sig.length === ED25519_SIGNATURE_BYTES
        && ed25519.verify(sig, message, raw, { zip215: false });
    if (typeof callback !== 'function') return ok;
    queueMicrotask(() => callback(null, ok));
    return undefined;
}
