// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Vault keyring: what the host needs from the shell to change the password
// the VAULT is sealed under.
//
// The host holds an open Vault and nothing about how its key was made. The
// key is derived from the unlock password under the kdfParams in the meta
// slot. The signing slot separately holds per-wallet derived keys for records
// that do not share the vault key. A password change clears those old keys and
// refreshes them from the newly pooled signers.
//
// The kdfParams are read, never written: a change keeps the vault's cost and
// salt, so the meta slot already describes the new seal.

import { crypto as cryptoLib } from '@xchain-wallet/core';
import {
    clearSigningSecret,
    encodeSigningKeySession,
    saveSigningKeySession,
} from './signingSecretSession.js';
import { bumpSessionGeneration } from './sessionGeneration.js';

/**
 * @typedef {Object} VaultKeyring
 * @property {{ load: () => Promise<any>, save: (meta: any) => Promise<void> } | null} metaBackend   the meta slot when writable, else null
 * @property {() => Promise<object | null>} kdfParams   the params the vault key is derived under
 * @property {(password: string, vault: import('@xchain-wallet/core').storage.Vault) => Promise<boolean>} verifyPassword
 *   derives the supplied password under the vault's KDF parameters and compares
 *   it with the key of the already-open vault without exposing either key
 * @property {(next: { masterKey: Uint8Array, previousKey: Uint8Array }) => Promise<boolean>} commit
 *   called once the vault blob is sealed under the new key; caches it and clears stale signing keys,
 *   but only while the session slot still holds `previousKey`. A lock clears that slot, so
 *   a change that finishes after a lock re-arms nothing. Resolves true when it wrote.
 *   The caller zeroes both keys afterwards, so a backend must keep its own copy.
 * @property {(vault: any, signerPool: any, knownWalletKeys?: Map<string, Uint8Array>) => Promise<boolean>} syncSigningKeys
 *   rewrites the derived-key session while the unlocked session still owns its master-key slot
 */

/** @param {unknown} a @param {unknown} b */
function sameKeyBytes(a, b) {
    if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
    return diff === 0;
}

/**
 * @param {Object} backends
 * @param {{ load: () => Promise<any>, save?: (meta: any) => Promise<void> }} backends.metaBackend
 * @param {{ load: () => Promise<Uint8Array | null>, save: (key: Uint8Array, options?: { expected?: Uint8Array | null }) => Promise<void>, clear: () => Promise<void> } | null} [backends.sessionBackend]
 * @param {{ save: (blob: Uint8Array) => Promise<void>, clear: () => Promise<void> } | null} [backends.signingSecretBackend]
 * @returns {VaultKeyring}
 */
export function createVaultKeyring({ metaBackend, sessionBackend = null, signingSecretBackend = null }) {
    if (!metaBackend || typeof metaBackend.load !== 'function') {
        throw new Error('createVaultKeyring: metaBackend is required');
    }
    return {
        // The meta slot itself, when it can be written: the recovery-phrase
        // reset record lives beside the kdfParams (flows/phraseRecovery.js).
        metaBackend: typeof metaBackend.save === 'function' ? metaBackend : null,
        async kdfParams() {
            const meta = /** @type {any} */ (await metaBackend.load());
            return meta?.kdfParams ?? null;
        },
        async verifyPassword(password, vault) {
            if (typeof password !== 'string' || password.length === 0) return false;
            if (!vault || typeof vault.keyMatches !== 'function') return false;
            const meta = /** @type {any} */ (await metaBackend.load());
            if (!meta?.kdfParams) return false;
            const key = await cryptoLib.deriveMasterKeyAsync(password, meta.kdfParams);
            try {
                return vault.keyMatches(key);
            } finally {
                key.fill(0);
            }
        },
        async syncSigningKeys(vault, signerPool, knownWalletKeys) {
            if (!signingSecretBackend || !vault?.wallets?.list) return false;
            const sessionKey = sessionBackend ? await sessionBackend.load() : null;
            if (sessionBackend && !sessionKey) return false;
            try {
                const meta = /** @type {any} */ (await metaBackend.load());
                if (!meta?.kdfParams) return false;
                const blob = encodeSigningKeySession(
                    await vault.wallets.list(), signerPool, meta.kdfParams, knownWalletKeys,
                );
                if (sessionBackend) {
                    const current = await sessionBackend.load();
                    if (!sameKeyBytes(current, sessionKey)) return false;
                }
                await saveSigningKeySession(signingSecretBackend, blob);
                if (sessionBackend && !(await sessionBackend.load())) {
                    await clearSigningSecret(signingSecretBackend);
                    return false;
                }
                return true;
            } finally {
                sessionKey?.fill(0);
            }
        },
        async commit({ masterKey, previousKey }) {
            // Session slot empty or on another key: the session was locked (or
            // never cached) while the change ran, and writing now would leave
            // an unlocked-looking session behind the lock.
            if (sessionBackend) {
                if (!sameKeyBytes(await sessionBackend.load(), previousKey)) return false;
                // The swap is conditional on the slot still holding the old key,
                // so a lock that clears it between the read above and this write
                // fails the swap instead of being overwritten.
                try {
                    await sessionBackend.save(masterKey, { expected: previousKey });
                } catch (err) {
                    if (/** @type {any} */ (err)?.name === 'VaultConflictError') return false;
                    throw err;
                }
            }
            await clearSigningSecret(signingSecretBackend);
            // A lock clears the session slot first and the signing slot second.
            // An emptied session slot after the write means a lock landed inside
            // this commit, so take back what the commit put in storage.
            if (sessionBackend && !(await sessionBackend.load())) {
                bumpSessionGeneration();
                await sessionBackend.clear();
                await clearSigningSecret(signingSecretBackend);
                return false;
            }
            return true;
        },
    };
}
