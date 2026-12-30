// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Keeps Taproot commit-recovery records (core envelopeRecoveryMemory.js) in
// chrome.storage.local, since a service worker has no localStorage. A refused
// read or write rejects, so a record is never taken as saved when it is not.

const STORAGE_KEY = 'xc:envelopeCommits';

/**
 * Run one chrome.storage call; chrome reports a refusal through `lastError`
 * inside the callback, not by throwing.
 *
 * @template T
 * @param {(done: (value?: T) => void) => void} start
 * @returns {Promise<T | undefined>}
 */
function settle(start) {
    return new Promise((resolve, reject) => {
        start((value) => {
            const lastError = chrome.runtime?.lastError;
            if (lastError) reject(new Error(lastError.message || 'chrome.storage.local failed'));
            else resolve(value);
        });
    });
}

/**
 * @returns {import('@xchain-wallet/core/shared/utils/envelopeRecoveryMemory.js').EnvelopeRecoveryStorage | null}
 *   null without chrome.storage.local, where core keeps the records in localStorage
 */
export function createEnvelopeRecoveryStorage() {
    if (typeof chrome === 'undefined' || !chrome?.storage?.local) return null;
    return {
        async load() {
            const items = await settle((done) => chrome.storage.local.get(STORAGE_KEY, done));
            return items?.[STORAGE_KEY] ?? null;
        },
        async save(records) {
            await settle((done) => chrome.storage.local.set({ [STORAGE_KEY]: records }, done));
        },
    };
}
