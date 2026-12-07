// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Duress passphrase: §26.5 / G068 part 2.
//
// A second password the user can configure for emergencies. Entering
// it on the Locked screen silently arms panic mode (24-hour signing
// freeze) and shows the same "Incorrect password" UX a normal wrong
// guess produces, so an observer (someone forcing the user to
// unlock) cannot tell the duress flag was tripped.
//
// Verification is INTENTIONALLY checked AFTER the real unlock fails:
//
//   1. User enters password.
//   2. messaging.unlockWallet(password) runs first.
//   3. If it succeeds → real wallet unlocks, duress check is skipped.
//   4. If it throws InvalidPasswordError → compare the entered string
//      against the stored duress hash. If matched, arm panic mode and
//      surface the same UI a normal wrong password produces. If not
//      matched, treat it as a normal wrong password (lockout
//      increments).
//
// This ordering means a duress passphrase that happens to collide with
// the real password is effectively a no-op (the real wallet unlocks
// first); it also means a successful real unlock costs zero extra
// hashing.
//
// Storage shape (localStorage `xchain-wallet:duress`):
//   { salt: base64, hash: base64, createdAt: number }
//
// `hash = sha256(salt || passphrase_utf8)`. SHA-256 is sufficient
// because:
//   1. Verification only runs AFTER the real wallet KDF already
//      rejected the input; i.e., after the user already chose to type
//      a password.
//   2. Offline attacks on the duress hash from a stolen localStorage
//      blob aren't a meaningful threat: anyone with localStorage
//      already has the encrypted wallet vault to attack instead.
//
// The stored hash never leaves localStorage; the plaintext duress
// passphrase is never persisted.

import { __resetGuardStorageFailureForTests, noteGuardStorageFailure } from '../shared/utils/storageFailureNote.js';
import { activatePanicMode, PANIC_ARMED_DURESS } from './panicMode.js';

// Keep this synchronous so a wrong-password catch can trip duress without a
// fallible chunk boundary. This is the SHA-256 compression function only; the
// general SHA-2 module joins a large lazy-route shared chunk to first paint.
const SHA256_K = Uint32Array.from([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotateRight = (word, bits) => (word >>> bits) | (word << (32 - bits));

function sha256(bytes) {
    const bitLength = bytes.length * 8;
    const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLength);
    padded.set(bytes);
    padded[bytes.length] = 0x80;
    const paddedView = new DataView(padded.buffer);
    paddedView.setUint32(paddedLength - 8, Math.floor(bitLength / 0x1_0000_0000));
    paddedView.setUint32(paddedLength - 4, bitLength >>> 0);

    const state = new Uint32Array([
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    const schedule = new Uint32Array(64);
    for (let offset = 0; offset < paddedLength; offset += 64) {
        for (let i = 0; i < 16; i += 1) schedule[i] = paddedView.getUint32(offset + i * 4);
        for (let i = 16; i < 64; i += 1) {
            const x = schedule[i - 15];
            const y = schedule[i - 2];
            const sigma0 = rotateRight(x, 7) ^ rotateRight(x, 18) ^ (x >>> 3);
            const sigma1 = rotateRight(y, 17) ^ rotateRight(y, 19) ^ (y >>> 10);
            schedule[i] = (schedule[i - 16] + sigma0 + schedule[i - 7] + sigma1) >>> 0;
        }

        let [a, b, c, d, e, f, g, h] = state;
        for (let i = 0; i < 64; i += 1) {
            const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
            const choose = (e & f) ^ (~e & g);
            const temp1 = (h + sum1 + choose + SHA256_K[i] + schedule[i]) >>> 0;
            const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
            const majority = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (sum0 + majority) >>> 0;
            h = g;
            g = f;
            f = e;
            e = (d + temp1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (temp1 + temp2) >>> 0;
        }
        state[0] = (state[0] + a) >>> 0;
        state[1] = (state[1] + b) >>> 0;
        state[2] = (state[2] + c) >>> 0;
        state[3] = (state[3] + d) >>> 0;
        state[4] = (state[4] + e) >>> 0;
        state[5] = (state[5] + f) >>> 0;
        state[6] = (state[6] + g) >>> 0;
        state[7] = (state[7] + h) >>> 0;
    }

    const digest = new Uint8Array(32);
    const digestView = new DataView(digest.buffer);
    state.forEach((word, index) => digestView.setUint32(index * 4, word));
    return digest;
}

const STORAGE_KEY = 'xchain-wallet:duress';

/** The localStorage key, exported so the native shells can migrate off it. */
export const DURESS_STORAGE_KEY = STORAGE_KEY;

let memoryFallback = null;
let memoryFallbackActive = false;

// Whether the record this context answers from is the one storage holds. The
// Safety row reads it so the user is told when a passphrase works only until
// the app closes, or when removing it was refused and it stays armed:
//   saved          storage agrees with what isDuressMatch answers
//   unsaved        storage refused the record; it lives in memory only and a
//                  restart drops it without a word
//   clear-failed   storage refused the removal; the passphrase stays armed
export const DURESS_SAVE_SAVED = 'saved';
export const DURESS_SAVE_UNSAVED = 'unsaved';
export const DURESS_SAVE_CLEAR_FAILED = 'clear-failed';
let saveStatus = DURESS_SAVE_SAVED;

/** @returns {'saved'|'unsaved'|'clear-failed'} */
export function getDuressSaveStatus() {
    return saveStatus;
}

function keepMemoryFallback(record) {
    memoryFallback = record ? { ...record } : null;
    memoryFallbackActive = true;
    noteStorageFailure();
}

// The same line the lockout and panic records give (storageFailureNote.js),
// so the log never names the duress passphrase.
function noteStorageFailure() {
    noteGuardStorageFailure();
}

// Injected async persistence (native shells: the Keychain/Keystore-backed
// guard slot). When set it is authoritative and localStorage is bypassed.
//
// This is the record whose loss is worst, and it is worst because it is
// SILENT: a user who armed a duress passphrase and then lost the record has a
// wallet that no longer has the feature they armed, with nothing on screen to
// say so - they find out by typing it in front of the person they armed it
// for. WebView storage is not a safe home for that on a native shell (SSC-7).
/** @type {{ load: () => Promise<unknown>, save: (r: any) => Promise<void>, clear: () => Promise<void> } | null} */
let persistentStore = null;
let persistenceGeneration = 0;

function persistBestEffort(operation) {
    try {
        void Promise.resolve(operation()).catch(() => {});
    } catch (_err) { /* the synchronous cache remains authoritative */ }
}

export class DuressNotConfiguredError extends Error {
    constructor() {
        super('duressPassphrase: no duress passphrase has been configured');
        this.name = 'DuressNotConfiguredError';
    }
}

function getStorage() {
    try {
        if (typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage) {
            return globalThis.localStorage;
        }
    } catch (_err) { /* ignore */ }
    return null;
}

/**
 * Coerce an untrusted persisted record into a duress record or null.
 * @param {unknown} parsed
 */
function coerceRecord(parsed) {
    const p = /** @type {any} */ (parsed);
    if (!p || typeof p.salt !== 'string' || typeof p.hash !== 'string') return null;
    try {
        if (base64ToBytes(p.salt).length !== 16 || base64ToBytes(p.hash).length !== 32) {
            return null;
        }
        return p;
    } catch (_err) {
        return null;
    }
}

/**
 * Wire an async persistence backend and hydrate the synchronous cache. Call
 * once per context at boot and AWAIT it before the Locked screen can accept a
 * passphrase: `isDuressMatch` is synchronous, so an unhydrated cache answers
 * "not configured" and the duress passphrase silently does nothing, which is
 * the exact failure this store exists to prevent.
 *
 * @param {{ load: () => Promise<unknown>, save: (r: any) => Promise<void>, clear: () => Promise<void> } | null} store
 * @returns {Promise<void>}
 */
export async function configureDuressPersistence(store) {
    if (store != null && (
        typeof store.load !== 'function'
        || typeof store.save !== 'function'
        || typeof store.clear !== 'function'
    )) {
        throw new TypeError('configureDuressPersistence: store must implement load, save, and clear');
    }
    const generation = ++persistenceGeneration;
    persistentStore = store || null;
    memoryFallback = null;
    memoryFallbackActive = false;
    saveStatus = DURESS_SAVE_SAVED;
    if (!persistentStore) return;
    const configuredStore = persistentStore;
    try {
        const loaded = await configuredStore.load();
        if (generation === persistenceGeneration && persistentStore === configuredStore) {
            applyExternalDuressRecord(loaded);
        }
    } catch (_err) {
        // Leave the cache empty. Failing closed here is not an option: there
        // is nothing to fail closed TO, and a wallet that refuses to unlock
        // because a guard store was unreadable is worse than one whose duress
        // passphrase is inert for a session.
    }
}

/**
 * Apply a record observed from the persistent store into the sync cache.
 * @param {unknown} raw
 */
export function applyExternalDuressRecord(raw) {
    persistenceGeneration += 1;
    memoryFallback = coerceRecord(raw);
    memoryFallbackActive = false;
}

/** Test seam: forget any injected persistence. */
export function __resetDuressPersistenceForTests() {
    persistenceGeneration += 1;
    persistentStore = null;
    memoryFallback = null;
    memoryFallbackActive = false;
    __resetGuardStorageFailureForTests();
    saveStatus = DURESS_SAVE_SAVED;
}

function readRecord() {
    if (persistentStore) return memoryFallback ? { ...memoryFallback } : null;
    if (memoryFallbackActive) return memoryFallback ? { ...memoryFallback } : null;
    const store = getStorage();
    if (!store) return memoryFallback ? { ...memoryFallback } : null;
    try {
        const raw = store.getItem(STORAGE_KEY);
        if (!raw) return null;
        return coerceRecord(JSON.parse(raw));
    } catch (_err) {
        return null;
    }
}

function writeRecord(record) {
    if (persistentStore) {
        persistenceGeneration += 1;
        memoryFallback = record ? { ...record } : null;
        const store = persistentStore;
        persistBestEffort(() => (record === null ? store.clear() : store.save({ ...record })));
        saveStatus = DURESS_SAVE_SAVED;
        return;
    }
    const store = getStorage();
    if (!store) {
        keepMemoryFallback(record);
        saveStatus = record === null ? DURESS_SAVE_SAVED : DURESS_SAVE_UNSAVED;
        return;
    }
    try {
        if (record === null) {
            store.removeItem(STORAGE_KEY);
        } else {
            store.setItem(STORAGE_KEY, JSON.stringify(record));
        }
        memoryFallback = null;
        memoryFallbackActive = false;
        saveStatus = DURESS_SAVE_SAVED;
    } catch (_err) {
        if (record === null) {
            // The stored record survives a refused removal, so this context
            // keeps answering from it too: a passphrase that reads as removed
            // here and armed after a restart is the half state to avoid.
            noteStorageFailure();
            saveStatus = DURESS_SAVE_CLEAR_FAILED;
            return;
        }
        keepMemoryFallback(record);
        saveStatus = DURESS_SAVE_UNSAVED;
    }
}

/**
 * Write the record this context holds again after storage refused it: the
 * in-memory salt and hash for an unsaved passphrase, or the removal that was
 * refused. The plaintext is never needed.
 *
 * @returns {'saved'|'unsaved'|'clear-failed'}
 */
export function retryDuressSave() {
    if (saveStatus === DURESS_SAVE_UNSAVED) writeRecord(readRecord());
    else if (saveStatus === DURESS_SAVE_CLEAR_FAILED) writeRecord(null);
    return saveStatus;
}

function bytesToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    if (typeof btoa === 'function') return btoa(bin);
    return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(b64) {
    if (typeof atob === 'function') {
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
        return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
}

function hashWithSalt(saltBytes, passphrase) {
    const passBytes = new TextEncoder().encode(passphrase);
    const buf = new Uint8Array(saltBytes.length + passBytes.length);
    buf.set(saltBytes, 0);
    buf.set(passBytes, saltBytes.length);
    return sha256(buf);
}

/** Constant-time comparison of two equal-length Uint8Arrays. */
function constantTimeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
    return diff === 0;
}

/** @returns {boolean} */
export function isDuressConfigured() {
    return readRecord() !== null;
}

/**
 * Set the duress passphrase. The plaintext is hashed with a fresh
 * 16-byte salt and never persisted.
 *
 * @param {string} passphrase
 */
export function setDuressPassphrase(passphrase) {
    if (typeof passphrase !== 'string' || passphrase.length === 0) {
        throw new Error('setDuressPassphrase: passphrase is required');
    }
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const hash = hashWithSalt(salt, passphrase);
    writeRecord({
        salt: bytesToBase64(salt),
        hash: bytesToBase64(hash),
        createdAt: Date.now(),
    });
}

/** Discard the stored duress passphrase. */
export function clearDuressPassphrase() {
    writeRecord(null);
}

/**
 * @param {string} candidate
 * @returns {boolean}
 */
export function isDuressMatch(candidate) {
    if (typeof candidate !== 'string' || candidate.length === 0) return false;
    const record = readRecord();
    if (!record) return false;
    try {
        const salt = base64ToBytes(record.salt);
        const stored = base64ToBytes(record.hash);
        const computed = hashWithSalt(salt, candidate);
        return constantTimeEqual(stored, computed);
    } catch (_err) {
        return false;
    }
}

/**
 * The refusal every form gives when a wallet password it is about to set
 * equals the duress passphrase. The Locked screen tries the real unlock
 * before the duress check, so such a password opens the wallet when it is
 * typed under duress and arms nothing.
 */
export const DURESS_PASSWORD_COLLISION_MESSAGE = 'Choose a password that differs from your duress passphrase.';

/**
 * Whether a wallet password about to be set (create, import, pair, migrate,
 * change password) equals the configured duress passphrase.
 *
 * @param {string} password
 * @returns {boolean}
 */
export function walletPasswordCollidesWithDuress(password) {
    return isDuressMatch(password);
}

/**
 * Check whether `candidate` is the configured duress passphrase. If it
 * is, immediately arm panic mode (24-hour default) and return true so
 * the caller can present a normal-looking wrong-password UX without
 * leaking that the duress flag fired. If it isn't, return false.
 *
 * @param {string} candidate
 * @returns {boolean}
 */
export function tripDuressIfMatch(candidate) {
    if (!isDuressMatch(candidate)) return false;
    // Tagged 'duress' so the disclosure policy keeps Home and Send
    // silent about this freeze. Announcing it would hand the observer the
    // cue this whole flow is built to withhold.
    activatePanicMode({ armedBy: PANIC_ARMED_DURESS });
    return true;
}
