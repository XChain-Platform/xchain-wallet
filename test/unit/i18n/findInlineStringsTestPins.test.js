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
import { findInlineStrings } from '../../../tools/i18n/find-inline-strings.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const tool = resolve(repoRoot, 'tools/i18n/find-inline-strings.mjs');
const fixtureDirectory = resolve(repoRoot, 'test/fixtures/i18n/finder-test-pins');
const fixture = resolve(fixtureDirectory, 'TestPins.jsx');

function run(...args) {
    return execFileSync(process.execPath, [tool, ...args], {
        cwd: repoRoot,
        encoding: 'utf8',
    });
}

function fixturePath(path) {
    return relative(repoRoot, path).replaceAll('\\', '/');
}

function outputTexts(output) {
    return output.trimEnd().split('\n').slice(0, -1)
        .map((line) => line.replace(/^.*?:\d+ /, ''));
}

describe('inline string finder test-pinned ignore markers', () => {
    it('keeps test-pinned ignore markers effective by default', () => {
        const output = run('--under', fixturePath(fixtureDirectory));

        expect(outputTexts(output)).toEqual(['Unmarked wording']);
        expect(output).not.toContain('Line-above test pin');
        expect(output).not.toContain('Inline test pin');
        expect(output).not.toContain('Branded wording');
        expect(output).toContain('Total: 1\n');
    });

    it('reports test-pinned strings in strict mode but preserves other ignores', () => {
        const output = run(
            '--strict-test-pins',
            '--under',
            fixturePath(fixtureDirectory),
        );

        expect(outputTexts(output)).toEqual([
            'Line-above test pin',
            'Inline test pin',
            'Unmarked wording',
        ]);
        expect(output).not.toContain('Branded wording');
        expect(output).toContain('Total: 3\n');
    });

    it('prints the mode-specific totals with --count', () => {
        expect(run('--count', '--under', fixturePath(fixtureDirectory))).toBe('1\n');
        expect(run(
            '--count',
            '--strict-test-pins',
            '--under',
            fixturePath(fixtureDirectory),
        )).toBe('3\n');
    });

    it('exports the same strict findings as the CLI', () => {
        const cliOutput = run(
            '--strict-test-pins',
            '--under',
            fixturePath(fixtureDirectory),
        );
        const findings = findInlineStrings([fixture], { strictTestPins: true });

        expect(findings.map(({ text }) => text)).toEqual(outputTexts(cliOutput));
    });
});
