// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { COLOR_TOKENS } from '../../../packages/core/src/theme/format/colorTokens.js';
import { parseColor, validateTheme } from '../../../packages/core/src/theme/format/validateTheme.js';

const schema = JSON.parse(readFileSync(
    resolve(process.cwd(), 'packages/core/src/theme/format/theme.schema.json'),
    'utf8',
));
const schemaColorPattern = new RegExp(schema.$defs.color.pattern);

const FOREGROUNDS = [
    '--xc-text',
    '--xc-text-muted',
    '--xc-accent-text',
    '--xc-danger-fg',
    '--xc-warning',
    '--xc-success',
];
const SURFACES = ['--xc-bg', '--xc-bg-muted', '--xc-surface', '--xc-surface-raised'];

function tokens() {
    const values = Object.fromEntries(COLOR_TOKENS.map((token) => [token, '#123456']));
    for (const token of FOREGROUNDS) values[token] = '#000000';
    for (const token of SURFACES) values[token] = '#ffffff';
    return values;
}

function goodTheme() {
    return {
        id: 'safe-theme',
        name: 'Safe theme',
        version: '900.0.0',
        author: 'Theme Author',
        license: 'MIT',
        modes: {
            light: { tokens: tokens() },
            dark: { tokens: tokens() },
        },
    };
}

describe('validateTheme', () => {
    it('accepts a complete token-only theme', () => {
        expect(validateTheme(goodTheme())).toEqual({ ok: true, errors: [] });
        expect(validateTheme(JSON.stringify(goodTheme()))).toEqual({ ok: true, errors: [] });
    });

    it('refuses unknown and missing tokens with specific reasons', () => {
        const unknown = goodTheme();
        unknown.modes.light.tokens['--xc-not-a-token'] = '#ffffff';
        expect(validateTheme(unknown)).toMatchObject({
            ok: false,
            errors: expect.arrayContaining([
                expect.objectContaining({ reason: expect.stringContaining('unknown token --xc-not-a-token') }),
            ]),
        });

        const missing = goodTheme();
        delete missing.modes.dark.tokens['--xc-bg'];
        expect(validateTheme(missing)).toMatchObject({
            ok: false,
            errors: expect.arrayContaining([
                expect.objectContaining({ reason: expect.stringContaining('missing required token --xc-bg') }),
            ]),
        });
    });

    it.each(['url(https://example.test/a)', 'red; color: black', '{x}', '<script>', 'expression(alert(1))', '@import'])(
        'refuses unsafe CSS-like token value %s',
        (value) => {
            const theme = goodTheme();
            theme.modes.light.tokens['--xc-accent-primary'] = value;
            expect(validateTheme(theme)).toMatchObject({
                ok: false,
                errors: expect.arrayContaining([
                    expect.objectContaining({ reason: expect.stringContaining('supported color literal') }),
                ]),
            });
        },
    );

    it('refuses a failing contrast pair in dark mode', () => {
        const theme = goodTheme();
        theme.modes.dark.tokens['--xc-text'] = '#ffffff';
        const result = validateTheme(theme);
        expect(result.ok).toBe(false);
        expect(result.errors).toEqual(expect.arrayContaining([
            expect.objectContaining({
                path: '/modes/dark',
                reason: expect.stringMatching(/contrast for --xc-text on --xc-bg.*below WCAG AA 4\.5:1/),
            }),
        ]));
    });

    it.each(['rgb(1,2)', '#12345', 'hsl(10,foo,5%)'])(
        'rejects malformed color %s in the schema grammar and validator',
        (value) => {
            expect(schemaColorPattern.test(value)).toBe(false);
            const theme = goodTheme();
            theme.modes.light.tokens['--xc-bg'] = value;
            expect(validateTheme(theme)).toMatchObject({
                ok: false,
                errors: expect.arrayContaining([
                    expect.objectContaining({ reason: expect.stringContaining('supported color literal') }),
                ]),
            });
        },
    );

    it('range-checks values that pass the schema grammar', () => {
        for (const value of ['rgb(300,0,0)', 'rgba(0,0,0,1.1)', 'hsl(10,101%,5%)']) {
            expect(schemaColorPattern.test(value), value).toBe(true);
            const theme = goodTheme();
            theme.modes.light.tokens['--xc-bg'] = value;
            expect(validateTheme(theme).errors).toEqual(expect.arrayContaining([
                expect.objectContaining({ reason: expect.stringContaining('invalid color value or component range') }),
            ]));
        }
    });

    it.each([
        '#abc', '#abcd', '#aabbcc', '#aabbccdd',
        'rgb(1, 2, 3)', 'RGB(1, 2, 3)', 'rgb(10%, 20%, 30%)', 'rgba(1, 2, 3, 50%)',
        'hsl(10, 20%, 30%)', 'hsla(-10.5, 20.5%, 30.5%, .4)',
    ])('parses supported color %s', (value) => {
        expect(schemaColorPattern.test(value)).toBe(true);
        expect(parseColor(value)).not.toBeNull();
    });

    it('reports structural schema errors and invalid JSON', () => {
        expect(validateTheme({ ...goodTheme(), extra: true }).errors).toEqual(expect.arrayContaining([
            expect.objectContaining({ path: '/extra', reason: expect.stringContaining('additional property') }),
        ]));
        expect(validateTheme('{')).toMatchObject({
            ok: false,
            errors: [expect.objectContaining({ reason: expect.stringContaining('invalid JSON') })],
        });
    });
});
