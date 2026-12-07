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
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const tool = resolve(repoRoot, 'tools/i18n/find-inline-strings.mjs');
const fixtureDirectory = resolve(repoRoot, 'test/fixtures/i18n/finder-ignore-above');

function run(...args) {
    return execFileSync(process.execPath, [tool, ...args], {
        cwd: repoRoot,
        encoding: 'utf8',
    });
}

function fixturePath(path) {
    return relative(repoRoot, path).replaceAll('\\', '/');
}

describe('inline string finder line-above ignore markers', () => {
    it('ignores only strings directly below standalone comment markers', () => {
        const output = run('--under', fixturePath(fixtureDirectory));
        const texts = output.trimEnd().split('\n').slice(0, -1)
            .map((line) => line.replace(/^.*?:\d+ /, ''));

        expect(texts).toEqual([
            'Still found below',
            'Gap breaks the marker',
            'Plain visible text',
        ]);
        expect(output).not.toContain('Ignored statement');
        expect(output).not.toContain('Ignored setter');
        expect(output).not.toContain('Ignored attribute');
        expect(output).not.toContain('Ignored title');
        expect(output).toContain('Total: 3\n');
    });

    it('prints the exact remaining total with --count', () => {
        expect(run('--count', '--under', fixturePath(fixtureDirectory))).toBe('3\n');
    });
});
