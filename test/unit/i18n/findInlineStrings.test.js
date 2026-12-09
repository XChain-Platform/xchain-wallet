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
import { parseExpression } from '@babel/parser';
import { describe, expect, it } from 'vitest';
import { findInlineStrings } from '../../../tools/i18n/find-inline-strings.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const tool = resolve(repoRoot, 'tools/i18n/find-inline-strings.mjs');
const fixtureDirectory = resolve(repoRoot, 'test/fixtures/i18n/screens/finder');
const allCases = resolve(fixtureDirectory, 'all-cases.jsx');
const zeroCases = resolve(fixtureDirectory, 'zero.js');

function run(...args) {
    return execFileSync(process.execPath, [tool, ...args], {
        cwd: repoRoot,
        encoding: 'utf8',
    });
}

function fixturePath(path) {
    return relative(repoRoot, path).replaceAll('\\', '/');
}

function matchesEnglish(sourceForm, english) {
    if (sourceForm === english) return true;
    let expression;
    try {
        expression = parseExpression(sourceForm);
    } catch {
        return false;
    }
    if (expression.type === 'StringLiteral') return expression.value === english;
    return expression.type === 'CallExpression'
        && expression.callee?.type === 'Identifier'
        && expression.callee.name === 't'
        && expression.arguments[0]?.type === 'StringLiteral'
        && expression.arguments[2]?.type === 'StringLiteral'
        && expression.arguments[2].value === english;
}

describe('inline string finder', () => {
    it('finds each supported JSX, object, setter, and Error form', () => {
        const output = run('--under', fixturePath(fixtureDirectory));
        const texts = output.trimEnd().split('\n').slice(0, -1)
            .map((line) => line.replace(/^.*?:\d+ /, ''));

        const expected = [
            'Object label',
            'Object title',
            'Object placeholder',
            'Object aria label',
            'Object alt text',
            'Object description',
            'Object message',
            'State setter text',
            'State setter template',
            'Visible error text',
            'Section label',
            'Visible JSX text',
            'Attribute title',
            'Single expression title',
            'Double expression title',
            'Template attribute title',
            'Field label',
            'Field placeholder',
            'Image description',
            'Aside description',
            'Aside message',
            'Nested fixture label',
        ];
        expect(texts).toHaveLength(expected.length);
        expected.forEach((english, index) => {
            expect(matchesEnglish(texts[index], english)).toBe(true);
        });
        expect(output).toContain('Total: 22\n');
    });

    it('matches English supplied as a translation fallback', () => {
        expect(matchesEnglish(
            "t('routes.fieldLabel', { field: 'name', compact: true }, 'Field label')",
            'Field label',
        )).toBe(true);
    });

    it('prints only the total with --count', () => {
        expect(run('--count', '--under', fixturePath(fixtureDirectory))).toBe('22\n');
    });

    it('prints per-file counts and limits named files', () => {
        expect(run(
            '--files',
            fixturePath(allCases),
            fixturePath(zeroCases),
        )).toBe(`${fixturePath(allCases)} 21\n${fixturePath(zeroCases)} 0\n`);
    });

    it('honors ignore markers and skips developer-only copy', () => {
        const ignored = resolve(fixtureDirectory, 'ignored.jsx');
        expect(run('--count', '--files', fixturePath(ignored))).toBe('0\n');
    });

    it('does not honor test-pinned ignores in product source', () => {
        const productFixtureDirectory = resolve(repoRoot, 'test/fixtures/i18n/finder-test-pins');
        const fixture = resolve(productFixtureDirectory, 'TestPins.jsx');
        const findings = findInlineStrings([fixture], { productRoot: productFixtureDirectory });

        expect(findings.map(({ text }) => text)).toEqual([
            'Line-above test pin',
            'Inline test pin',
            'Unmarked wording',
        ]);
    });
});
