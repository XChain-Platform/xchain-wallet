// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Order and budget the label-sync restore's same-name candidate fetches.
//
// A row's `source` is an explorer field, not proof of who published it. The
// decoder walks a spent P2SH or P2WSH output back to the funder of its first
// input, so whoever controls a script address this wallet once paid can
// publish a row whose source is this wallet's address. Source therefore only
// orders the walk; AES-256-GCM authentication alone decides what is ours.
//
// Rows from this wallet's addresses are tried first, newest first, and the
// first one that authenticates becomes the floor. When the vault holds the
// publishing address and no newer row comes from another source, that is one
// fetch; otherwise up to the attempt cap. A flood of rows from other sources
// cannot take away a body already in hand. The floor trusts index order: a replay
// of an old ciphertext under a forged own source, newer than the genuine
// publish, becomes the floor and hides the genuine row behind it.
//
// Rows from other or unknown sources still matter. A later publish may come
// from an address the restoring vault has not rediscovered yet, and an
// explorer may omit `source`. Such rows cannot be told apart from a third
// party's copy of an old ciphertext, so they are fetched in small parallel
// batches and ranked by the sealed `updatedAt` against the floor. Only rows
// newer than the floor are fetched.

/** Raw fetches in flight at once while ranking rows from unknown sources. */
export const LABEL_SYNC_FETCH_CONCURRENCY = 4;

const EXPIRED = Symbol('expired');

/** An unparseable or missing timestamp sorts oldest, never ahead of a real one. */
function isoToMs(iso) {
    const ms = Date.parse(String(iso ?? ''));
    return Number.isFinite(ms) ? ms : -Infinity;
}

/** Resolve to the row's body, or EXPIRED once `deadlineAt` passes first. */
async function settleBefore(promise, deadlineAt) {
    if (!Number.isFinite(deadlineAt)) return promise;
    const left = deadlineAt - Date.now();
    if (left <= 0) return EXPIRED;
    let timer;
    const clock = new Promise((resolve) => {
        timer = setTimeout(() => resolve(EXPIRED), left);
    });
    return Promise.race([promise, clock]).finally(() => clearTimeout(timer));
}

async function openSafely(openRow, row) {
    try {
        return (await openRow(row)) || null;
    } catch {
        return null;
    }
}

/** Fetch `rows` in batches and return the freshest authenticating body, `floor` included. */
async function rankByUpdatedAt(rows, floor, openRow, deadlineAt) {
    let newest = floor;
    for (let i = 0; i < rows.length; i += LABEL_SYNC_FETCH_CONCURRENCY) {
        const batch = rows.slice(i, i + LABEL_SYNC_FETCH_CONCURRENCY);
        const bodies = await Promise.all(
            batch.map((row) => settleBefore(openSafely(openRow, row), deadlineAt)),
        );
        for (const body of bodies) {
            if (!body || body === EXPIRED) continue;
            if (!newest || isoToMs(body.updatedAt) > isoToMs(newest.updatedAt)) newest = body;
        }
        if (bodies.includes(EXPIRED)) break;
    }
    return newest;
}

/**
 * Pick the body to restore from the same-name candidates.
 *
 * At most `maxAttempts` rows are fetched across both phases. Past
 * `deadlineAt` the walk stops and returns the best body found so far, so a
 * slow or flooded explorer cannot turn a body already in hand into a
 * timeout error.
 *
 * @param {Object} opts
 * @param {Array<{ actionIndex: string, source: string | null }>} opts.candidates  newest first
 * @param {Set<string>} [opts.preferredSources]  this wallet's address strings
 * @param {(row: object) => Promise<object | null>} opts.openRow  fetch and authenticate one row
 * @param {number} [opts.maxAttempts]  most rows fetched in total
 * @param {number} [opts.deadlineAt]  epoch ms after which no further result is awaited
 * @returns {Promise<object | null>}
 */
export async function walkLabelSyncCandidates({
    candidates,
    preferredSources,
    openRow,
    maxAttempts = Infinity,
    deadlineAt = Infinity,
}) {
    const preferred = preferredSources instanceof Set ? preferredSources : new Set();
    const isOwn = (row) => row.source !== null && preferred.has(row.source);
    let attempts = 0;
    let floor = null;
    let floorIndex = -Infinity;
    for (const row of candidates.filter(isOwn)) {
        if (attempts >= maxAttempts) break;
        attempts += 1;
        const body = await settleBefore(openSafely(openRow, row), deadlineAt);
        if (body === EXPIRED) return null;
        if (body) {
            floor = body;
            floorIndex = Number(row.actionIndex);
            break;
        }
    }
    const rest = candidates.filter((row) => !isOwn(row) && Number(row.actionIndex) > floorIndex);
    const budget = Math.max(0, maxAttempts - attempts);
    return rankByUpdatedAt(rest.slice(0, budget), floor, openRow, deadlineAt);
}
