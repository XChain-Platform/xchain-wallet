// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { listTestPinnedIgnores } from '../../../tools/i18n/test-pinned-ignores.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const tool = resolve(repoRoot, 'tools/i18n/test-pinned-ignores.mjs');
const fixtureRoot = 'test/fixtures/i18n/test-pinned-tree';

describe('test-pinned i18n ignore scanner', () => {
    it('finds only test-pinned markers in eligible fixture files', () => {
        expect(listTestPinnedIgnores({ under: fixtureRoot })).toEqual([
            {
                file: `${fixtureRoot}/Pinned.jsx`,
                line: 14,
                reason: 'test/unit/routes/Fixture.test.jsx',
                testPaths: ['test/unit/routes/Fixture.test.jsx'],
            },
            {
                file: `${fixtureRoot}/Pinned.jsx`,
                line: 20,
                reason: 'test/unit/fixture.test.js pins this wording',
                testPaths: ['test/unit/fixture.test.js'],
            },
        ]);
    });

    it('prints only the fixture count from the CLI', () => {
        expect(execFileSync(process.execPath, [tool, '--count', '--under', fixtureRoot], {
            cwd: repoRoot,
            encoding: 'utf8',
        })).toBe('2\n');
    });

    it('keeps the default scan inside the live source tree and skips its i18n directory', () => {
        const entries = listTestPinnedIgnores();
        expect(entries.every(({ file }) => file.startsWith('packages/core/src/'))).toBe(true);
        expect(entries.every(({ file }) => !file.startsWith('packages/core/src/i18n/'))).toBe(true);
    });
});
