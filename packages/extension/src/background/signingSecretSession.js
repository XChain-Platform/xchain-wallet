// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Signing-key session slot: the enabler for "password only at unlock".
//
// The MV3 background is a service worker Chrome can terminate at any time.
// The session master key survives in chrome.storage.session, but the
// in-memory SignerPool does not. The master key alone CANNOT rebuild
// the pool, because each wallet's seed is encrypted under a password-derived
// key (its own kdfParams), not under the vault master key.
//
// So to keep the wallet able to sign for the whole unlocked session, including
// after a service-worker restart, this slot stores versioned per-wallet derived
// keys. It never stores the reusable password or BIP39 passphrase. Wallets
// sealed under the vault key need no duplicate entry and reopen from that key.
//
// SECURITY: chrome.storage.session is readable by trusted extension pages, not
// only by the service worker. Its access-level API cannot narrow the slot below
// that set. The cached keys remain signing-capable and are cleared on lock, but
// they cannot satisfy password-gated export, reveal, or password-change routes.
//
// Extension-only: desktop's main process and the web page persist for the
// whole session, so their pools stay populated without this slot.

const SIGNING_SECRET_ENCODER = new TextEncoder();
const SIGNING_SECRET_DECODER = new TextDecoder();

/** chrome.storage.session key for the cached per-wallet signing keys. */
export const SIGNING_SECRET_SESSION_KEY = 'xchain-wallet:session-signing-secret';

// Legacy password slots remain readable only for a one-time worker-restart
// upgrade. Current writers emit JSON version 2 and no credential marker.
const CREDENTIALS_MARKER = '\u0000xchain-creds:';
const SESSION_VERSION = 2;

function bytesToBase64(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return typeof btoa === 'function'
        ? btoa(binary)
        : Buffer.from(binary, 'binary').toString('base64');
}

function base64ToBytes(value) {
    const binary = typeof atob === 'function'
        ? atob(value)
        : Buffer.from(value, 'base64').toString('binary');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

function sameKdfParams(a, b) {
    return a?.algorithm === b?.algorithm
        && a?.salt === b?.salt
        && a?.iterations === b?.iterations
        && a?.memory === b?.memory
        && a?.parallelism === b?.parallelism;
}

/**
 * Encode the signing keys whose wallet KDF differs from the vault KDF.
 *
 * @param {Array<{ id: string, kdfParams: object }>} wallets
 * @param {{ get: (walletId: string) => any }|undefined|null} signerPool
 * @param {object} masterKeyKdfParams
 * @param {Map<string, Uint8Array>} [knownWalletKeys]
 * @returns {Uint8Array}
 */
export function encodeSigningKeySession(wallets, signerPool, masterKeyKdfParams, knownWalletKeys) {
    const keys = {};
    for (const wallet of Array.isArray(wallets) ? wallets : []) {
        if (!wallet?.id || sameKdfParams(wallet.kdfParams, masterKeyKdfParams)) continue;
        let key = knownWalletKeys instanceof Map ? knownWalletKeys.get(wallet.id) : null;
        if (!key) {
            const signer = signerPool?.get?.(wallet.id);
            try { key = signer?.getMasterKey?.(); } catch { key = null; }
        }
        if (!ArrayBuffer.isView(key) || key.BYTES_PER_ELEMENT !== 1 || key.length !== 32) continue;
        keys[wallet.id] = { kdfParams: wallet.kdfParams, key: bytesToBase64(key) };
    }
    return SIGNING_SECRET_ENCODER.encode(JSON.stringify({ v: SESSION_VERSION, keys }));
}

/**
 * Persist an already-encoded versioned key session.
 *
 * @param {{ save: (blob: Uint8Array) => Promise<void> }|undefined|null} backend
 * @param {Uint8Array|undefined|null} blob
 */
export async function saveSigningKeySession(backend, blob) {
    if (!backend || !ArrayBuffer.isView(blob) || blob.BYTES_PER_ELEMENT !== 1) return;
    await backend.save(blob);
}

function legacyCredentials(text) {
    if (!text.startsWith(CREDENTIALS_MARKER)) {
        return { password: text, bip39Passphrase: '' };
    }
    try {
        const parsed = JSON.parse(text.slice(CREDENTIALS_MARKER.length));
        if (typeof parsed?.password !== 'string' || parsed.password.length === 0) return null;
        return {
            password: parsed.password,
            bip39Passphrase: typeof parsed.bip39Passphrase === 'string' ? parsed.bip39Passphrase : '',
        };
    } catch {
        return null;
    }
}

/**
 * Read a current key session or a legacy credential session.
 *
 * @param {{ load: () => Promise<Uint8Array | null> } | undefined | null} backend
 * @returns {Promise<{ kind: 'keys', walletKeys: Map<string, { key: Uint8Array, kdfParams: object }> }|{ kind: 'legacy', password: string, bip39Passphrase: string }|null>}
 */
export async function loadSigningSession(backend) {
    if (!backend) return null;
    const bytes = await backend.load();
    if (!bytes) return null;
    const text = SIGNING_SECRET_DECODER.decode(bytes);
    bytes.fill?.(0);
    try {
        const parsed = JSON.parse(text);
        if (parsed?.v === SESSION_VERSION && parsed.keys && typeof parsed.keys === 'object') {
            const walletKeys = new Map();
            for (const [walletId, entry] of Object.entries(parsed.keys)) {
                if (!entry || typeof entry !== 'object' || typeof entry.key !== 'string') continue;
                const key = base64ToBytes(entry.key);
                if (key.length !== 32 || bytesToBase64(key) !== entry.key) continue;
                walletKeys.set(walletId, { key, kdfParams: entry.kdfParams });
            }
            return { kind: 'keys', walletKeys };
        }
    } catch { /* legacy password text */ }
    const credentials = legacyCredentials(text);
    return credentials ? { kind: 'legacy', ...credentials } : null;
}

/** Legacy-only reader retained for upgrade tests and compatibility. */
export async function loadSigningCredentials(backend) {
    const session = await loadSigningSession(backend);
    if (session?.kind === 'keys') zeroSigningSession(session);
    return session?.kind === 'legacy'
        ? { password: session.password, bip39Passphrase: session.bip39Passphrase }
        : null;
}

/** Legacy-only password reader retained for compatibility. */
export async function loadSigningSecret(backend) {
    const credentials = await loadSigningCredentials(backend);
    return credentials?.password ?? null;
}

/** Zero every decoded key owned by a loaded session. */
export function zeroSigningSession(session) {
    if (session?.kind !== 'keys') return;
    for (const entry of session.walletKeys.values()) entry.key.fill(0);
    session.walletKeys.clear();
}

/**
 * Restore a fresh worker's signer pool from session storage.
 *
 * @param {object} opts
 * @param {any} opts.pool
 * @param {any} opts.vault
 * @param {any} opts.chainRegistry
 * @param {any} opts.sdkRegistry
 * @param {{ load: () => Promise<Uint8Array|null> }} opts.sessionBackend
 * @param {{ load: () => Promise<{ kdfParams?: object }|null> }} opts.metaBackend
 * @param {{ load: () => Promise<Uint8Array|null>, save: (blob: Uint8Array) => Promise<void>, clear: () => Promise<void> }} opts.signingBackend
 * @param {() => boolean} [opts.isCurrent]
 */
export async function rehydrateSignerPoolFromSession({
    pool, vault, chainRegistry, sdkRegistry, sessionBackend, metaBackend, signingBackend,
    isCurrent = () => true,
}) {
    let cached = null;
    let rehydrateKey = null;
    try {
        cached = await loadSigningSession(signingBackend);
        rehydrateKey = await sessionBackend.load();
        const meta = await metaBackend.load();
        if (!rehydrateKey || !meta?.kdfParams) {
            throw new Error('SignerPool rehydrate session is incomplete');
        }
        const summary = await pool.populate({
            vault, chainRegistry, sdkRegistry,
            masterKey: rehydrateKey,
            masterKeyKdfParams: meta.kdfParams,
            ...(cached?.kind === 'keys' ? { walletKeys: cached.walletKeys } : {}),
            ...(cached?.kind === 'legacy' ? {
                password: cached.password,
                bip39Passphrase: cached.bip39Passphrase,
            } : {}),
        });
        if (cached?.kind === 'legacy' && isCurrent()) {
            const upgraded = encodeSigningKeySession(await vault.wallets.list(), pool, meta.kdfParams);
            try {
                await saveSigningKeySession(signingBackend, upgraded);
            } catch (err) {
                await signingBackend.clear().catch(() => {});
                throw err;
            }
        }
        return summary;
    } finally {
        rehydrateKey?.fill(0);
        zeroSigningSession(cached);
    }
}

/**
 * Clear the cached signing secret (on lock / teardown). No-op when absent.
 *
 * @param {{ clear: () => Promise<void> } | undefined | null} backend
 */
export async function clearSigningSecret(backend) {
    if (!backend) return;
    await backend.clear();
}

