// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const fixtures = resolve(dirname(fileURLToPath(import.meta.url)), '../../e2e/fixtures');

describe('locale dictionary subprocess loading', () => {
    it('keeps core locale imports out of the test process', () => {
        const source = readFileSync(join(fixtures, 'localeDictionaries.js'), 'utf8');

        expect(source).not.toMatch(/\bimport\s*\(/);
        expect(source).not.toMatch(/^\s*import\b[^;]*packages\/core/m);
        expect(source).not.toContain('packages/core');
    });

    it('prints a non-empty English map from the helper', () => {
        const stdout = execFileSync(
            process.execPath,
            [join(fixtures, 'locale-dictionaries-dump.mjs'), 'en'],
            { maxBuffer: 256 * 1024 * 1024 },
        );
        const english = JSON.parse(stdout.toString('utf8'));

        expect(Object.keys(english).length).toBeGreaterThan(0);
        expect(english['common.back']).toBe('Back');
    });
});
