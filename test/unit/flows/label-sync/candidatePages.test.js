// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Pin how far a label-sync restore reads the explorer's same-name pages, what
// a row that merely claims a wallet source can cost, and the most raw fetches
// a restore with no flood can make.

import { describe, it, expect, vi } from 'vitest';

import { fetchAndDecryptLabelSync } from '../../../../packages/core/src/flows/labelSync.js';
import {
    LABEL_SYNC_LIST_PAGE_ROWS,
    LABEL_SYNC_MAX_LIST_PAGES,
} from '../../../../packages/core/src/flows/labelSyncRestore/candidatePages.js';
import {
    computeLabelSyncCommitmentKey,
    computeLabelSyncDiscoveryName,
    encodeLabelSyncPayload,
} from '../../../../packages/core/src/crypto/labelSync.js';

const SEED = new Uint8Array(64).fill(9);
const OWN = new Set(['ours']);

function bodyWith(label, updatedAt = '2026-08-21T00:00:00.000Z') {
    return { version: 1, updatedAt, labels: [{ id: 'a-1', address: 'xc1qexample', label }], contacts: [] };
}

async function sealed(body) {
    const key = computeLabelSyncCommitmentKey(SEED);
    try {
        return { name: computeLabelSyncDiscoveryName(key), ciphertext: await encodeLabelSyncPayload(key, body) };
    } finally {
        key.fill(0);
    }
}

function fileRow(actionIndex, name, source) {
    return { action: 'FILE', action_index: String(actionIndex), name, status: 'valid', source };
}

/** Serve `rows` newest first in explorer pages; `ignoreCursor` repeats page one. */
function pagedSdk(rows, raws, { ignoreCursor = false } = {}) {
    const sorted = [...rows].sort((a, b) => Number(b.action_index) - Number(a.action_index));
    return {
        getFiles: vi.fn(async (_name, _type, opts = {}) => {
            const older = opts.before === undefined || ignoreCursor
                ? sorted
                : sorted.filter((row) => Number(row.action_index) < Number(opts.before));
            const data = older.slice(0, LABEL_SYNC_LIST_PAGE_ROWS);
            const last = data.at(-1);
            return { data, ...(last ? { next_before: last.action_index } : {}) };
        }),
        getGatedFileRaw: vi.fn(async (actionIndex) => {
            const hit = raws[String(actionIndex)];
            if (hit === undefined) throw new Error('404 Not found');
            return hit;
        }),
    };
}

function foreignRows(name, from, count) {
    const rows = [];
    const raws = {};
    for (let i = 0; i < count; i += 1) {
        rows.push(fileRow(from - i, name, `foreign-${i}`));
        raws[from - i] = new Uint8Array(64).fill(i % 255);
    }
    return { rows, raws };
}

describe('label-sync restore: same-name pages', () => {
    it('reads an older page to reach an own-source row behind a full page of foreign rows', async () => {
        const genuine = await sealed(bodyWith('behind-the-page'));
        const flood = foreignRows(genuine.name, 1000, LABEL_SYNC_LIST_PAGE_ROWS);
        const rows = [...flood.rows, fileRow(10, genuine.name, 'ours')];
        const sdk = pagedSdk(rows, { ...flood.raws, 10: genuine.ciphertext });

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: OWN });

        expect(body.labels[0].label).toBe('behind-the-page');
        expect(sdk.getFiles).toHaveBeenCalledTimes(2);
        expect(sdk.getFiles.mock.calls[0]).toEqual([genuine.name, 'name']);
        expect(sdk.getFiles.mock.calls[1][2]).toEqual({ before: String(1000 - LABEL_SYNC_LIST_PAGE_ROWS + 1) });
        expect(sdk.getGatedFileRaw.mock.calls[0][0]).toBe('10');
    });

    it('reads one page when the first page is not full', async () => {
        const genuine = await sealed(bodyWith('on-page-one'));
        const flood = foreignRows(genuine.name, 1000, LABEL_SYNC_LIST_PAGE_ROWS - 1);
        const sdk = pagedSdk([...flood.rows, fileRow(10, genuine.name, 'ours')].slice(1), {
            ...flood.raws, 10: genuine.ciphertext,
        });

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: OWN });

        expect(body.labels[0].label).toBe('on-page-one');
        expect(sdk.getFiles).toHaveBeenCalledTimes(1);
    });

    it('keeps reading older pages past a page-one row that only claims the wallet source', async () => {
        const genuine = await sealed(bodyWith('behind-a-forged-row'));
        const flood = foreignRows(genuine.name, 1000, LABEL_SYNC_LIST_PAGE_ROWS);
        flood.rows[50].source = 'ours';
        const sdk = pagedSdk([...flood.rows, fileRow(10, genuine.name, 'ours')], {
            ...flood.raws, 10: genuine.ciphertext,
        });

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: OWN });

        expect(body.labels[0].label).toBe('behind-a-forged-row');
        expect(sdk.getFiles).toHaveBeenCalledTimes(2);
    });

    it('walks the first page when an older page never answers', async () => {
        const genuine = await sealed(bodyWith('page-one-body'));
        const flood = foreignRows(genuine.name, 1000, LABEL_SYNC_LIST_PAGE_ROWS - 1);
        const rows = [fileRow(1001, genuine.name, 'elsewhere'), ...flood.rows];
        const sdk = pagedSdk(rows, { ...flood.raws, 1001: genuine.ciphertext });
        const firstPage = sdk.getFiles;
        sdk.getFiles = vi.fn((name, type, opts) => (opts ? new Promise(() => {}) : firstPage(name, type)));

        const outcome = await Promise.race([
            fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: OWN, walkBudgetMs: 400 }),
            new Promise((resolve) => setTimeout(() => resolve('hung'), 3_000)),
        ]);

        expect(outcome).not.toBe('hung');
        expect(outcome.labels[0].label).toBe('page-one-body');
        expect(sdk.getFiles).toHaveBeenCalledTimes(2);
    });

    it('reads one page when the wallet has no addresses to look for', async () => {
        const genuine = await sealed(bodyWith('unreachable'));
        const flood = foreignRows(genuine.name, 1000, LABEL_SYNC_LIST_PAGE_ROWS);
        const sdk = pagedSdk([...flood.rows, fileRow(10, genuine.name, 'ours')], flood.raws);

        await fetchAndDecryptLabelSync({ sdk, seed: SEED });

        expect(sdk.getFiles).toHaveBeenCalledTimes(1);
    });

    it('stops at the page cap when no own-source row ever appears', async () => {
        const name = (await sealed(bodyWith('absent'))).name;
        const flood = foreignRows(name, 5000, LABEL_SYNC_LIST_PAGE_ROWS * (LABEL_SYNC_MAX_LIST_PAGES + 2));
        const sdk = pagedSdk(flood.rows, flood.raws);

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: OWN });

        expect(body).toBeNull();
        expect(sdk.getFiles).toHaveBeenCalledTimes(LABEL_SYNC_MAX_LIST_PAGES);
    });

    it('stops paging when the explorer ignores the cursor and repeats a page', async () => {
        const name = (await sealed(bodyWith('absent'))).name;
        const flood = foreignRows(name, 1000, LABEL_SYNC_LIST_PAGE_ROWS);
        const sdk = pagedSdk(flood.rows, flood.raws, { ignoreCursor: true });

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: OWN });

        expect(body).toBeNull();
        expect(sdk.getFiles).toHaveBeenCalledTimes(2);
    });
});

describe('label-sync restore: rows claiming a wallet source', () => {
    it('walks past newer rows that claim the wallet source but do not authenticate', async () => {
        const genuine = await sealed(bodyWith('genuine'));
        const rows = [];
        const raws = { 10: genuine.ciphertext };
        for (let i = 0; i < 6; i += 1) {
            rows.push(fileRow(20 - i, genuine.name, 'ours'));
            raws[20 - i] = new Uint8Array(64).fill(i + 1);
        }
        rows.push(fileRow(10, genuine.name, 'ours'));
        const sdk = pagedSdk(rows, raws);

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: OWN });

        expect(body.labels[0].label).toBe('genuine');
        expect(sdk.getGatedFileRaw).toHaveBeenCalledTimes(7);
    });

    // Open residual: the own-source floor trusts index order, so an
    // authenticating replay under a forged wallet source wins. Flip to `it`
    // when the walk ranks own-source rows by updatedAt.
    it.fails('restores the newest body when a forged own-source replay is newer than it', async () => {
        const old = await sealed(bodyWith('old', '2026-01-01T00:00:00.000Z'));
        const current = await sealed(bodyWith('current', '2026-08-01T00:00:00.000Z'));
        const rows = [fileRow(30, old.name, 'ours'), fileRow(20, old.name, 'ours'), fileRow(10, old.name, 'ours')];
        const sdk = pagedSdk(rows, { 30: old.ciphertext, 20: current.ciphertext, 10: old.ciphertext });

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: OWN });

        expect(body.labels[0].label).toBe('current');
    });
});

describe('label-sync restore: fetch bound without a flood', () => {
    it('fetches at most the attempt cap for many publishes from an address the vault lacks', async () => {
        const rows = [];
        const raws = {};
        let name = '';
        for (let i = 0; i < 40; i += 1) {
            const month = String(12 - (i % 12)).padStart(2, '0');
            const s = await sealed(bodyWith(`publish-${i}`, `2026-${month}-01T00:00:00.000Z`));
            name = s.name;
            rows.push(fileRow(500 - i, s.name, 'not-yet-derived'));
            raws[500 - i] = s.ciphertext;
        }
        const sdk = pagedSdk(rows, raws);

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: OWN });

        expect(body.labels[0].label).toBe('publish-0');
        expect(sdk.getGatedFileRaw).toHaveBeenCalledTimes(32);
        expect(sdk.getFiles).toHaveBeenCalledTimes(1);
        expect(sdk.getFiles.mock.calls[0][0]).toBe(name);
    });
});
