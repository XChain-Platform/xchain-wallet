// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    readdirSync,
    rmSync,
    rmdirSync,
    writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
} from 'vitest';

import { DICTIONARIES } from '../../../packages/core/src/i18n/store.js';

const englishModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/*.js',
        '../../../packages/core/src/i18n/locales/en/screens/*.js',
        '!../../../packages/core/src/i18n/locales/en/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/*.test-only.js',
    ],
    { eager: true },
);
const spanishModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/es/*.js',
        '../../../packages/core/src/i18n/locales/es/screens/*.js',
        '!../../../packages/core/src/i18n/locales/es/index.js',
    ],
    { eager: true, import: 'default' },
);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const tool = resolve(repoRoot, 'tools/i18n/missing-keys.mjs');
const screenDirectory = resolve(repoRoot, 'packages/core/src/i18n/locales/en/screens');
const probeFile = resolve(screenDirectory, 'zz-missing-keys-probe.test-only.js');
const probeKey = 'screen.zzMissingKeysProbe.only';
const probeEnvironment = 'XCHAIN_I18N_MISSING_KEYS_PROBE';
const spanish = Object.assign({}, ...Object.values(spanishModules));
const expectedMissing = Object.keys(DICTIONARIES.en)
    .filter((key) => !Object.hasOwn(spanish, key))
    .sort();

function run(...args) {
    return execFileSync(process.execPath, [tool, ...args], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    });
}

function runWithProbe(...args) {
    return execFileSync(process.execPath, [tool, ...args], {
        cwd: repoRoot,
        encoding: 'utf8',
        env: { ...process.env, [probeEnvironment]: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
}

function outputLines(output) {
    return output === '' ? [] : output.trimEnd().split('\n');
}

describe('missing-keys tool', () => {
    it('prints the sorted Spanish keys that are absent', () => {
        expect(Object.keys(englishModules).length).toBeGreaterThan(0);
        expect(outputLines(run('es'))).toEqual(expectedMissing);
    });

    it('prints only the missing Spanish key count with --count', () => {
        expect(run('es', '--count')).toBe(`${expectedMissing.length}\n`);
    });

    it('reports no missing English keys', () => {
        expect(run('en')).toBe('');
        expect(run('en', '--count')).toBe('0\n');
    });

    it('exits 2 for an unknown locale', () => {
        expect.assertions(2);
        try {
            run('xx');
        } catch (error) {
            expect(error.status).toBe(2);
            expect(error.stderr).toContain('Unknown locale: xx');
        }
    });

    it('exits 2 when the locale argument is missing', () => {
        expect.assertions(2);
        try {
            run();
        } catch (error) {
            expect(error.status).toBe(2);
            expect(error.stderr).toContain('Missing locale argument');
        }
    });
});

describe('missing-keys tool with English screen namespaces', () => {
    let createdDirectory = false;

    beforeAll(() => {
        createdDirectory = !existsSync(screenDirectory);
        mkdirSync(screenDirectory, { recursive: true });
        writeFileSync(
            probeFile,
            `import { addEnglish } from '../../../store.js';\n\n`
            + `const messages = globalThis.process?.env.${probeEnvironment}\n`
            + `    ? { '${probeKey}': 'Missing keys probe' }\n`
            + '    : {};\n\n'
            + 'addEnglish(messages);\n\n'
            + 'export default messages;\n',
        );
    });

    afterAll(() => {
        rmSync(probeFile, { force: true });
        if (createdDirectory && readdirSync(screenDirectory).length === 0) {
            rmdirSync(screenDirectory);
        }
    });

    it('reports English screen keys missing from Spanish only', () => {
        expect(outputLines(runWithProbe('es'))).toContain(probeKey);
        expect(runWithProbe('en')).toBe('');
    });
});
