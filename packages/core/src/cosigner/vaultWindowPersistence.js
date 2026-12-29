// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Vault-backed persistence port for the co-signer spending window (§22, P4).
//
// The spending-window state lives on the CoSignerAccount record's `window`
// field (one collection to migrate, not two). This adapter satisfies the
// VaultWindowStore persistence port { read(), write() } against that field,
// and a small factory builds a ready-to-use store for an account.

import { VaultWindowStore } from './vaultWindowStore.js';
import { withAccountLock } from './accountLock.js';
import { WindowHistoryPendingError } from './windowCoverage.js';

/**
 * Persistence port reading/writing the `window` field of one CoSignerAccount.
 *
 * @param {import('../storage/Vault.js').Vault} vault
 * @param {string} accountId
 * @param {{ walletId?: string, chainId?: string }} [expectedScope]
 * @param {{ accountLocked?: boolean, hours?: number, now?: () => number }} [options]
 *        true when the caller already holds the account lock
 *        (the co-sign decision does), so write() does not queue behind its own caller
 * @returns {import('./vaultWindowStore.js').WindowPersistence}
 */
export function createVaultWindowPersistence(vault, accountId, expectedScope = {}, {
    accountLocked = false,
    hours,
    now,
} = {}) {
    if (!vault || !vault.coSignerAccounts
        || typeof vault.coSignerAccounts.get !== 'function'
        || typeof vault.coSignerAccounts.put !== 'function') {
        throw new Error('createVaultWindowPersistence: vault with coSignerAccounts is required');
    }
    if (typeof accountId !== 'string' || accountId.trim().length === 0) {
        throw new Error('createVaultWindowPersistence: accountId is required');
    }
    if (!expectedScope || typeof expectedScope !== 'object' || Array.isArray(expectedScope)) {
        throw new Error('createVaultWindowPersistence: expectedScope must be an object');
    }

    function requireAccountScope(acct) {
        if (!acct) throw new Error(`coSignerAccount "${accountId}" not found`);
        if (acct.id !== accountId) {
            throw new Error(`coSignerAccount "${accountId}" resolved to a different account`);
        }
        for (const field of ['walletId', 'chainId']) {
            if (expectedScope[field] !== undefined && acct[field] !== expectedScope[field]) {
                throw new Error(`coSignerAccount "${accountId}" ${field} changed`);
            }
        }
        return acct;
    }

    const tracksCoverage = Number.isFinite(hours) && hours > 0;
    const readNow = typeof now === 'function' ? now : Date.now;
    const coverageStart = () => Math.max(0, readNow() - hours * 3600 * 1000);

    function legacyCoverageStart(policyHours) {
        return Math.max(0, readNow() - policyHours * 3600 * 1000);
    }

    function writtenCoverageStart(acct, state) {
        if (tracksCoverage) {
            return Math.max(coverageStart(), Number.isFinite(acct.window?.coverageStart)
                ? acct.window.coverageStart : 0);
        }
        if (acct.window !== null && acct.window !== undefined
            && Object.prototype.hasOwnProperty.call(acct.window, 'coverageStart')) {
            return acct.window.coverageStart;
        }
        if (Object.prototype.hasOwnProperty.call(state, 'coverageStart')) return state.coverageStart;
        const policyHours = acct.policy?.maxPerWindow?.hours;
        if (!Number.isFinite(policyHours) || policyHours <= 0) return undefined;
        return legacyCoverageStart(policyHours);
    }

    async function read() {
        const acct = requireAccountScope(await vault.coSignerAccounts.get(accountId));
        const state = acct.window ?? null;
        if (!tracksCoverage || state === null) return state;
        if (!Object.prototype.hasOwnProperty.call(state, 'coverageStart')) {
            const start = legacyCoverageStart(hours);
            if (!Number.isFinite(start) || start < 0) {
                throw new Error('window coverage boundary is invalid');
            }
            const migrated = { ...state, coverageStart: start };
            await vault.coSignerAccounts.put({
                ...acct,
                window: migrated,
                updatedAt: new Date().toISOString(),
            });
            return migrated;
        }
        if (state.coverageStart === null) throw new Error('window coverage boundary is unknown');
        if (!Number.isFinite(state.coverageStart) || state.coverageStart < 0) {
            throw new Error('window coverage boundary is invalid');
        }
        if (coverageStart() < state.coverageStart) {
            throw new WindowHistoryPendingError(state.coverageStart + hours * 3600 * 1000, state);
        }
        return state;
    }

    return {
        // True when write() queues for the account lock itself. A caller already
        // holding that lock must not pair this port with a second lock of its own.
        locksAccount: !accountLocked,
        async read() {
            return tracksCoverage && !accountLocked ? withAccountLock(accountId, read) : read();
        },
        async write(state) {
            const store = async () => {
                const acct = requireAccountScope(await vault.coSignerAccounts.get(accountId));
                const start = writtenCoverageStart(acct, state);
                await vault.coSignerAccounts.put({
                    ...acct,
                    window: start === undefined ? state : { ...state, coverageStart: start },
                    updatedAt: new Date().toISOString(),
                });
            };
            // The record is rewritten whole, so a policy edit between the read and the
            // put would be overwritten with the old policy.
            await (accountLocked ? store() : withAccountLock(accountId, store));
        },
    };
}

/**
 * Build a VaultWindowStore for an account, or null when the account's policy
 * has no `maxPerWindow` cap (the SDK CoSigner needs a window store only then).
 * The window length comes from `policy.maxPerWindow.hours`. A null return
 * leaves any stored `window` on the record untouched.
 *
 * @param {object} args
 * @param {import('../storage/Vault.js').Vault} args.vault
 * @param {import('../schemas/coSignerAccount.js').CoSignerAccount} args.account
 * @param {() => number} [args.now]   injectable clock (ms) for tests
 * @param {boolean} [args.accountLocked]  true when the caller holds the account lock
 * @returns {VaultWindowStore | null}
 */
export function buildAccountWindowStore({ vault, account, now, accountLocked = false }) {
    if (!account || !account.policy) {
        throw new Error('buildAccountWindowStore: account with a policy is required');
    }
    const win = account.policy.maxPerWindow;
    if (win === null || win === undefined) return null;
    if (!win || typeof win !== 'object' || !Number.isFinite(win.hours) || win.hours <= 0) {
        throw new Error('buildAccountWindowStore: maxPerWindow.hours must be a positive number');
    }
    for (const field of ['id', 'walletId', 'chainId']) {
        if (typeof account[field] !== 'string' || account[field].trim().length === 0) {
            throw new Error(`buildAccountWindowStore: account.${field} is required`);
        }
    }
    return new VaultWindowStore({
        persistence: createVaultWindowPersistence(vault, account.id, {
            walletId: account.walletId,
            chainId: account.chainId,
        }, { accountLocked, hours: win.hours, now }),
        hours: win.hours,
        now,
    });
}
