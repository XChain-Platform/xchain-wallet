// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The fresh-URL locale retry exists only on the dev server. A built page pins
// each chunk by its exact URL, so a fresh query would run unpinned there: the
// importer refuses on any page with an import map or outside a dev build, and
// main.jsx registers it only in a dev build.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { importDevLocaleChunk } from '../../../packages/web/src/localeChunkRetry.js';

const CHUNK = `${location.origin}/assets/index-pseudo.js?locale-retry=1`;

afterEach(() => {
    document.head.innerHTML = '';
    vi.unstubAllEnvs();
});

describe('locale chunk retry under a fresh URL', () => {
    it('refuses on a page that pins its chunks in an import map', async () => {
        document.head.innerHTML = '<script type="importmap">'
            + '{"integrity":{"/assets/index-pseudo.js":"sha384-AAA"}}</script>';
        await expect(importDevLocaleChunk(CHUNK)).rejects.toThrow(/does not pin/);
    });

    it('refuses in a built page even with no import map present', async () => {
        vi.stubEnv('DEV', false);
        await expect(importDevLocaleChunk(CHUNK)).rejects.toThrow(/does not pin/);
    });

    it('is registered by the web shell only in a dev build', () => {
        const source = readFileSync(resolve('packages/web/src/main.jsx'), 'utf8');
        const registrations = source.match(/enableLocaleChunkRetry\(/g) || [];
        expect(registrations).toHaveLength(1);
        expect(source).toMatch(/if \(import\.meta\.env\.DEV\) enableLocaleChunkRetry\(importDevLocaleChunk\);/);
    });
});
