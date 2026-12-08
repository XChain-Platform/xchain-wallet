// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Session invalidation token kept only in module memory. A worker restart
// already drops the in-memory vault, pool and every in-flight unlock.
let generation = 0;
const owners = new WeakMap();

/** Invalidate work that started against the current session generation. */
export function bumpSessionGeneration() {
    generation += 1;
    return generation;
}

/** Read the generation an asynchronous session operation must still match. */
export function currentSessionGeneration() {
    return generation;
}

/** Mark an in-memory pool or session backend as written by one generation. */
export function claimSessionGeneration(resource, ownerGeneration) {
    if (resource && (typeof resource === 'object' || typeof resource === 'function')) {
        owners.set(resource, ownerGeneration);
    }
}

/** Test whether cleanup still owns a resource that a newer session may claim. */
export function ownsSessionGeneration(resource, ownerGeneration) {
    return Boolean(resource) && owners.get(resource) === ownerGeneration;
}

/** Drop an ownership marker only when it still belongs to the caller. */
export function releaseSessionGeneration(resource, ownerGeneration) {
    if (!ownsSessionGeneration(resource, ownerGeneration)) return false;
    owners.delete(resource);
    return true;
}
