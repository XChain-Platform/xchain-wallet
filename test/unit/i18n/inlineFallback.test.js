// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { parse } from '@babel/parser';
import { describe, expect, it } from 'vitest';

import { t } from '../../../packages/core/src/i18n/index.js';
import { en } from '../../../packages/core/src/i18n/locales/en/index.js';

const sources = import.meta.glob(
    '../../../packages/core/src/shared/**/*.{js,jsx}',
    { query: '?raw', import: 'default', eager: true },
);

function literal(node) {
    if (node?.type === 'StringLiteral') return node.value;
    if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) {
        return node.quasis[0]?.value.cooked ?? node.quasis[0]?.value.raw;
    }
    return null;
}

function fallbackCalls(file, source) {
    const ast = parse(source, {
        sourceType: 'unambiguous',
        plugins: ['jsx', 'importAttributes'],
    });
    const calls = [];

    function visit(node) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'CallExpression'
            && node.callee?.type === 'Identifier'
            && node.callee.name === 't'
            && node.arguments.length >= 3) {
            const key = literal(node.arguments[0]);
            const fallback = literal(node.arguments[2]);
            if (key !== null && fallback !== null) {
                calls.push({ file, line: node.loc?.start.line ?? 1, key, fallback });
            }
        }
        for (const [name, child] of Object.entries(node)) {
            if (name === 'loc' || name === 'start' || name === 'end' || name === 'extra') continue;
            if (Array.isArray(child)) child.forEach(visit);
            else if (child && typeof child === 'object') visit(child);
        }
    }
    visit(ast);
    return calls;
}

describe('inline English fallbacks', () => {
    it('never overrides dictionary lookup or missing-key behavior', () => {
        expect(t('common.cancel', undefined, 'Not the dictionary value')).toBe('Cancel');
        expect(t('inlineFallback.missing', undefined, 'Rendered fallback')).toBe('inlineFallback.missing');
    });

    it('match the English dictionary value', () => {
        const mismatches = Object.entries(sources)
            .flatMap(([file, source]) => fallbackCalls(file, source))
            .filter(({ key, fallback }) => en[key] !== fallback)
            .map(({ file, line, key, fallback }) => ({
                file,
                line,
                key,
                fallback,
                english: en[key],
            }));

        expect(mismatches).toEqual([]);
    });
});
