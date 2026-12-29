// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// updateCoSignerAccount (§22, P4 passive co-signer, management).
//
// Edit a stored CoSignerAccount: rename, enable/disable, or replace the
// policy / allowedOutputs. The cryptographic identity of the account (agent
// + daemon pubkeys, key order, aggregate address, derivation path) is
// immutable: changing any of those produces a different aggregate address,
// which is a NEW account, not an edit. So this flow only accepts the mutable
// fields and re-validates the whole record before persisting.
//
// Disabling (enabled:false) is the soft off-switch: the daemon refuses every
// request for a disabled account and the bridge resolver treats it as
// unknown (see coSignerAccountQueries.findCoSignerAccountByAddress).

import { validateCoSignerAccount, normalizeStoredPolicy } from '../schemas/coSignerAccount.js';
import { withAccountLock } from '../cosigner/accountLock.js';
import { WINDOW_STATE_VERSION } from '../cosigner/vaultWindowStore.js';
import { restartedCoverageStart } from '../cosigner/windowCoverage.js';

export class CoSignerAccountNotFoundError extends Error {
    constructor(id) {
        super(`cosigner account not found: ${id}`);
        this.name = 'CoSignerAccountNotFoundError';
        this.id = id;
    }
}

/**
 * @typedef {Object} UpdateCoSignerAccountOpts
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {string} id                                            account id
 * @property {Object} [patch]
 * @property {string} [patch.name]
 * @property {boolean} [patch.enabled]
 * @property {import('../schemas/coSignerAccount.js').CoSignerAccountPolicy} [patch.policy]
 * @property {Array<{ address?: string, script?: string, maxValue?: number }>} [patch.allowedOutputs]
 * @property {{ name: string, policy: object, allowedOutputs: object[] }} [patch.expectedEditable]
 * @property {() => number} [now]
 */

/**
 * @param {UpdateCoSignerAccountOpts} opts
 * @returns {Promise<import('../schemas/coSignerAccount.js').CoSignerAccount>}
 */
export async function updateCoSignerAccount(opts = {}) {
    const { vault, id, patch = {}, now } = opts;
    const readNow = typeof now === 'function' ? now : Date.now;

    if (!vault || !vault.coSignerAccounts) throw new Error('updateCoSignerAccount: vault is required');
    if (typeof id !== 'string' || id.length === 0) throw new Error('updateCoSignerAccount: id is required');

    // The read-validate-write below holds the account lock so a co-sign decision
    // persisting its window entry cannot overwrite the edit, or be overwritten by it.
    return withAccountLock(id, () => applyUpdate(vault, id, patch, readNow));
}

async function applyUpdate(vault, id, patch, readNow) {
    const existing = await vault.coSignerAccounts.get(id);
    if (!existing) throw new CoSignerAccountNotFoundError(id);

    if (patch.expectedEditable !== undefined) {
        const currentEditable = {
            name: existing.name,
            policy: existing.policy,
            allowedOutputs: existing.allowedOutputs,
        };
        if (JSON.stringify(currentEditable) !== JSON.stringify(patch.expectedEditable)) {
            throw new Error('This agent account changed after you opened the editor. Review the latest policy, then save again.');
        }
    }

    // Preserve provable coverage under the pre-edit duration.
    const next = { ...existing, updatedAt: new Date().toISOString() };
    const oldHours = existing.policy?.maxPerWindow?.hours;
    if (existing.window && typeof existing.window === 'object'
        && !Object.prototype.hasOwnProperty.call(existing.window, 'coverageStart')
        && Number.isFinite(oldHours) && oldHours > 0) {
        next.window = {
            ...existing.window,
            coverageStart: Math.max(0, readNow() - oldHours * 3600 * 1000),
        };
    }

    if (patch.name !== undefined) {
        if (typeof patch.name !== 'string' || patch.name.trim().length === 0) {
            throw new Error('updateCoSignerAccount: name must be a non-empty string');
        }
        next.name = patch.name.trim();
    }

    if (patch.enabled !== undefined) {
        if (typeof patch.enabled !== 'boolean') throw new Error('updateCoSignerAccount: enabled must be a boolean');
        next.enabled = patch.enabled;
    }

    if (patch.policy !== undefined) {
        if (!patch.policy || !Array.isArray(patch.policy.allowedActions) || patch.policy.allowedActions.length === 0) {
            throw new Error('updateCoSignerAccount: policy.allowedActions is required');
        }
        // Normalize through the same path createCoSignerAccount uses so the
        // stored shape (uppercase actions, arrays not Sets) stays identical.
        next.policy = normalizeStoredPolicy(patch.policy);
    }

    // Approvals made while uncapped are never recorded, so removing a cap or adding
    // one back starts recorded history at this edit, and so does a longer window. The
    // coverage check then refuses approvals until one full window has passed since.
    const newHours = next.policy?.maxPerWindow?.hours;
    const hadCap = Number.isFinite(oldHours) && oldHours > 0;
    const hasCap = Number.isFinite(newHours) && newHours > 0;
    const lengthened = hadCap && hasCap && newHours > oldHours;
    if ((hadCap !== hasCap || lengthened) && (existing.window || hasCap)) {
        next.window = {
            ...(existing.window ?? { version: WINDOW_STATE_VERSION, entries: [] }),
            coverageStart: restartedCoverageStart(existing.window, readNow()),
        };
    }

    if (patch.allowedOutputs !== undefined) {
        if (!Array.isArray(patch.allowedOutputs)) throw new Error('updateCoSignerAccount: allowedOutputs must be an array');
        next.allowedOutputs = patch.allowedOutputs;
    }

    const check = validateCoSignerAccount(next);
    if (!check.ok) {
        throw new Error(`updateCoSignerAccount: invalid record: ${check.errors.join('; ')}`);
    }

    await vault.coSignerAccounts.put(next);
    return next;
}
