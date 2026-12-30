// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A chrome.storage.local as an extension service worker sees it: callback and
// promise calls, values copied both ways with their keys sorted, and a refused
// call reported through runtime.lastError to a callback or as a rejection.

function sortedCopy(value) {
    if (Array.isArray(value)) return value.map(sortedCopy);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort()
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, sortedCopy(value[key])]));
}

/**
 * @param {Record<string, unknown>} [seed]
 * @returns {{ chrome: object, items: Map<string, unknown>,
 *   refuse: (op: 'get'|'set'|'remove', key: string | null) => void,
 *   dropWrites: (key: string) => void }}
 *   `refuse` makes calls that name `key` fail until it is called with null, and
 *   leaves a read of the whole area alone;
 *   `dropWrites` accepts writes of `key` and stores nothing
 */
export function workerChromeStorage(seed = {}) {
    const items = new Map(Object.entries(seed).map(([key, value]) => [key, sortedCopy(value)]));
    const refused = { get: null, set: null, remove: null };
    const dropped = new Set();
    const runtime = { lastError: undefined, id: 'test-extension' };
    const answer = (op, keys, work, done) => {
        const failed = refused[op] !== null && keys.includes(refused[op]);
        const value = failed ? undefined : work();
        if (typeof done !== 'function') {
            return failed ? Promise.reject(new Error('storage refused the call')) : Promise.resolve(value);
        }
        queueMicrotask(() => {
            runtime.lastError = failed ? { message: 'storage refused the call' } : undefined;
            done(value);
            runtime.lastError = undefined;
        });
        return undefined;
    };
    const keysOf = (query) => {
        if (query === null || query === undefined) return [...items.keys()];
        if (typeof query === 'string') return [query];
        return Array.isArray(query) ? query : Object.keys(query);
    };
    const local = {
        get: (query, done) => answer('get', query == null ? [] : keysOf(query), () => Object.fromEntries(
            keysOf(query).filter((key) => items.has(key)).map((key) => [key, sortedCopy(items.get(key))]),
        ), done),
        set: (next, done) => answer('set', Object.keys(next), () => {
            for (const [key, value] of Object.entries(next)) {
                if (!dropped.has(key)) items.set(key, sortedCopy(value));
            }
        }, done),
        remove: (query, done) => answer('remove', keysOf(query), () => {
            for (const key of keysOf(query)) items.delete(key);
        }, done),
    };
    return {
        chrome: { runtime, storage: { local, onChanged: { addListener() {}, removeListener() {} } } },
        items,
        refuse: (op, key) => { refused[op] = key; },
        dropWrites: (key) => { dropped.add(key); },
    };
}
