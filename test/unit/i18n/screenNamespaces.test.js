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
import {
    existsSync,
    mkdirSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import { loadScreenNamespaces } from '../../../packages/core/src/i18n/locales/en/index.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const fixtureDirectory = resolve(repoRoot, 'test/fixtures/i18n/screens');
const screenDirectory = resolve(repoRoot, 'packages/core/src/i18n/locales/en/screens');
const probeFile = resolve(screenDirectory, 'zz-index-probe.test-only.js');
const indexPath = '/packages/core/src/i18n/locales/en/index.js';
const probeKey = 'screenProbe.uniqueIndexKey';
const probeValue = 'Real screen index probe';
const probeEnvironment = 'XCHAIN_I18N_SCREEN_PROBE';
let createdDirectory = false;

beforeAll(() => {
    process.env[probeEnvironment] = '1';
    createdDirectory = !existsSync(screenDirectory);
    mkdirSync(screenDirectory, { recursive: true });
    writeFileSync(
        probeFile,
        `export default globalThis.process?.env.${probeEnvironment} ? { '${probeKey}': '${probeValue}' } : {};\n`,
    );
});

afterAll(() => {
    delete process.env[probeEnvironment];
    rmSync(probeFile, { force: true });
    if (createdDirectory) rmSync(screenDirectory, { recursive: true, force: true });
});

describe('English screen namespaces', () => {
    it('loads a checked-in namespace from a supplied directory', () => {
        const dictionary = loadScreenNamespaces(fixtureDirectory);
        expect(dictionary['fixtureScreen.onlyHere']).toBe('Fixture screen namespace');
    });

    it('includes a screen file through the real Vite index glob', async () => {
        vi.resetModules();
        const module = await import(`${indexPath}?probe=${Date.now()}`);
        expect(module.en[probeKey]).toBe(probeValue);
    });

    it('includes a screen file through the plain Node path', () => {
        const indexUrl = pathToFileURL(resolve(repoRoot, indexPath.slice(1)));
        indexUrl.searchParams.set('probe', `${Date.now()}`);
        const script = [
            `const module = await import(${JSON.stringify(indexUrl.href)});`,
            `process.stdout.write(String(module.en[${JSON.stringify(probeKey)}]));`,
        ].join('\n');
        const output = execFileSync(process.execPath, ['--input-type=module', '--eval', script], {
            cwd: repoRoot,
            encoding: 'utf8',
        });
        expect(output).toBe(probeValue);
    });
});
