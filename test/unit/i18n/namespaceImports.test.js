// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The English dictionary loads by namespace (packages/core/src/i18n/locales/en/).
// i18n/index.js loads the startup files; every other file registers itself
// when a module that renders its keys imports it. A module that names a key
// from a namespace it does not import renders the raw key until something
// else happens to load that namespace, so this test holds the rules that keep
// the copy in place before any screen renders:
//   - each key lives in the file named after its first segment, or in a
//     startup file (errors.js for the error states, firstPaint.js for later
//     keys the first screens render);
//   - i18n/index.js imports exactly the startup files;
//   - every wallet module imports each non-startup namespace whose keys it
//     names;
//   - a module that imports a namespace has no other top-level side effect,
//     which the web build's i18nNamespacePlugin relies on to drop an unused
//     module together with its namespace import.

import { rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from '@babel/parser';
import {
    afterAll,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from 'vitest';

import { en } from '../../../packages/core/src/i18n/locales/en/index.js';

const namespaceSources = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/*.js',
        '../../../packages/core/src/i18n/locales/en/screens/*.js',
        '!../../../packages/core/src/i18n/locales/en/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/zz-index-probe.test-only.js',
        '!../../../packages/core/src/i18n/locales/en/screens/zz-missing-keys-probe.test-only.js',
    ],
    { query: '?raw', import: 'default', eager: true },
);
const otherLocaleSources = import.meta.glob(
    ['../../../packages/core/src/i18n/locales/**/*.js', '!../../../packages/core/src/i18n/locales/en/**'],
    { query: '?raw', import: 'default', eager: true },
);
const namespaceModules = import.meta.glob(
    [
        '../../../packages/core/src/i18n/locales/en/*.js',
        '../../../packages/core/src/i18n/locales/en/screens/*.js',
        '!../../../packages/core/src/i18n/locales/en/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/index.js',
        '!../../../packages/core/src/i18n/locales/en/screens/zz-index-probe.test-only.js',
        '!../../../packages/core/src/i18n/locales/en/screens/zz-missing-keys-probe.test-only.js',
    ],
    { import: 'default', eager: true },
);
const i18nIndexSource = import.meta.glob('../../../packages/core/src/i18n/index.js', {
    query: '?raw', import: 'default', eager: true,
});
const sources = import.meta.glob([
    '../../../packages/*/src/**/*.{js,jsx,mjs}',
    '../../../packages/desktop/renderer/**/*.{js,jsx,mjs}',
    '!../../../packages/core/src/i18n/locales/**',
    '!../../../packages/*/src/**/*.test.{js,jsx}',
    '!**/node_modules/**',
    '!**/dist/**',
], { query: '?raw', import: 'default', eager: true });

const STARTUP_PREFIX_FILES = ['common', 'home', 'locked', 'onboarding', 'shell'];
const ERROR_PREFIXES = ['encoder', 'loading', 'offline', 'reachability', 'routeNotFound', 'vaultUnavailable'];
const STARTUP_FILES = [...STARTUP_PREFIX_FILES, 'errors', 'firstPaint'].sort();
const probeFile = resolve(
    'packages/core/src/i18n/locales/en/screens/zz-namespace-probe.test-only.js',
);
const probeKey = 'screen.Probe.key';
const probeValue = 'Namespace count probe';
const probeEnvironment = 'XCHAIN_I18N_NAMESPACE_COUNT_PROBE';
const indexPath = '/packages/core/src/i18n/locales/en/index.js';
const testPath = '/test/unit/i18n/namespaceImports.test.js';
const isProbeImport = process.env[probeEnvironment] === '1';

const nameOf = (path) => {
    const name = path.slice(path.lastIndexOf('/') + 1, -'.js'.length);
    return path.includes('/screens/') ? `screens/${name}` : name;
};
const short = (path) => path.replace(/^(\.\.\/)+/, '');
export const namespaceSourceFiles = new Set(Object.keys(namespaceSources).map(nameOf));

if (!isProbeImport) beforeAll(() => {
    process.env[probeEnvironment] = '1';
    writeFileSync(
        probeFile,
        `export default globalThis.process?.env.${probeEnvironment} ? { '${probeKey}': '${probeValue}' } : {};\n`,
    );
});

if (!isProbeImport) afterAll(() => {
    delete process.env[probeEnvironment];
    rmSync(probeFile, { force: true });
});

export const fileOfKey = new Map();
for (const [path, messages] of Object.entries(namespaceModules)) {
    for (const key of Object.keys(messages)) fileOfKey.set(key, nameOf(path));
}
export const namespaceKeyCount = Object.values(namespaceModules)
    .reduce((total, messages) => total + Object.keys(messages).length, 0);
const keys = Object.keys(en);
// Every dotted prefix of a key (`settings.`, `settings.backup.`), so a module
// that builds a key from a literal prefix is held to every key under it.
const keyPrefixes = new Map();
for (const key of keys) {
    const parts = key.split('.');
    for (let i = 1; i < parts.length; i += 1) {
        const prefix = `${parts.slice(0, i).join('.')}.`;
        if (!keyPrefixes.has(prefix)) keyPrefixes.set(prefix, []);
        keyPrefixes.get(prefix).push(key);
    }
}

/** Keys a module names: quoted keys, plus every key under a quoted prefix. */
function keysNamedIn(source) {
    const named = new Set();
    const rendersCopy = /i18n/.test(source);
    const addPrefix = (prefix) => {
        if (rendersCopy) for (const key of keyPrefixes.get(prefix) ?? []) named.add(key);
    };
    for (const [, token] of source.matchAll(/['"`]([A-Za-z][\w-]*(?:\.[\w-]+)+)['"`]/g)) {
        if (fileOfKey.has(token)) named.add(token);
        addPrefix(`${token}.`);
    }
    for (const [, prefix] of source.matchAll(/`([A-Za-z][\w-]*(?:\.[\w-]+)*\.)\$\{/g)) addPrefix(prefix);
    for (const [, prefix] of source.matchAll(/['"]([A-Za-z][\w-]*(?:\.[\w-]+)*\.)['"]\s*\+/g)) addPrefix(prefix);
    return named;
}

const NAMESPACE_IMPORT = /^import '(?:[^']*\/)?locales\/en\/(?:(screens)\/)?([^/']+)\.js';$/gm;
const importedNamespaces = (source) => new Set(
    [...source.matchAll(NAMESPACE_IMPORT)]
        .map(([, directory, base]) => (directory ? `${directory}/${base}` : base)),
);

if (!isProbeImport) describe('English namespace files', () => {
    it('hold every key exactly once', () => {
        expect(namespaceKeyCount).toBe(keys.length);
        expect(fileOfKey.size).toBe(keys.length);
    });

    it('keep aggregate counts aligned when a screen namespace is added', async () => {
        vi.resetModules();
        const probeModule = await import(`${testPath}?namespace-count-probe=${Date.now()}`);
        const { en: enWithProbe } = await import(`${indexPath}?namespace-probe=${Date.now()}`);
        expect(probeModule.namespaceKeyCount).toBe(Object.keys(enWithProbe).length);
        expect(probeModule.fileOfKey.get(probeKey)).toBe('screens/zz-namespace-probe.test-only');
        expect(probeModule.namespaceSourceFiles).toContain('screens/zz-namespace-probe.test-only');
        expect(enWithProbe[probeKey]).toBe(probeValue);
    });

    it('keep each key in its own namespace file or in a startup file', () => {
        const misplaced = [];
        for (const [key, file] of fileOfKey) {
            const prefix = key.split('.')[0];
            const ok = file === prefix
                || file === 'firstPaint'
                || (file === 'errors' && ERROR_PREFIXES.includes(prefix))
                || (prefix === 'screen' && file.startsWith('screens/'));
            const startupPrefix = STARTUP_PREFIX_FILES.includes(prefix) || ERROR_PREFIXES.includes(prefix);
            if (!ok || (startupPrefix && file === 'firstPaint')) misplaced.push(`${key} in ${file}.js`);
        }
        expect(misplaced).toEqual([]);
    });

    it('register themselves into the shared store', () => {
        for (const [path, source] of Object.entries(namespaceSources)) {
            const storePath = path.includes('/screens/') ? '../../../store.js' : '../../store.js';
            expect(source, short(path)).toMatch(
                new RegExp(`^import \\{ addEnglish \\} from '${storePath.replaceAll('.', '\\.')}';$`, 'm'),
            );
            expect(source, short(path)).toMatch(/^addEnglish\(messages\);$/m);
        }
    });

    it('are the only locale files that write to the English store', () => {
        const writers = Object.entries(otherLocaleSources)
            .filter(([, source]) => /store\.js|addEnglish/.test(source))
            .map(([path]) => short(path));
        expect(Object.keys(otherLocaleSources).length).toBeGreaterThan(200);
        expect(writers).toEqual([]);
    });

    it('load at startup only for the startup namespaces', () => {
        const [indexSource] = Object.values(i18nIndexSource);
        expect([...importedNamespaces(indexSource)].sort()).toEqual(STARTUP_FILES);
    });
});

if (!isProbeImport) describe('modules that render English keys', () => {
    // A named import from a locale file is fixed English: it never goes
    // through t(), so it stays English in every language.
    it('take no text straight from a locale file', () => {
        const valueImports = [];
        for (const [path, source] of Object.entries(sources)) {
            if (!source.includes('i18n/locales/')) continue;
            const { program } = parse(source, { sourceType: 'module', plugins: ['jsx'] });
            for (const node of program.body) {
                if (node.type === 'ImportDeclaration' && node.specifiers.length > 0
                    && /i18n\/locales\//.test(node.source.value)) valueImports.push(short(path));
            }
        }
        expect(valueImports).toEqual([]);
    });

    // i18n/index.js is the loader: it imports the startup files on purpose.
    // web/src/surfaces/registry.js is a build-time table: it names the key
    // prefixes the locale strip removes from an apple-store bundle and renders
    // nothing.
    const modules = Object.entries(sources).filter(([path]) => !path.endsWith('core/src/i18n/index.js')
        && !path.endsWith('web/src/surfaces/registry.js'));

    it('scans the wallet shells', () => {
        expect(modules.length).toBeGreaterThan(500);
        expect(modules.some(([path]) => path.endsWith('core/src/shared/routes/Settings.jsx'))).toBe(true);
        expect(modules.some(([path]) => path.endsWith('core/src/shared/approval/SignApproval.jsx'))).toBe(true);
    });

    it('import every later namespace whose keys they name', () => {
        const missing = [];
        let checked = 0;
        for (const [path, source] of modules) {
            const named = keysNamedIn(source);
            if (!named.size) continue;
            checked += 1;
            const imported = importedNamespaces(source);
            const need = new Set();
            for (const key of named) {
                const file = fileOfKey.get(key);
                if (!STARTUP_FILES.includes(file) && !imported.has(file)) need.add(file);
            }
            if (need.size) missing.push(`${short(path)} needs ${[...need].sort().join(', ')}`);
        }
        expect(checked).toBeGreaterThan(150);
        expect(missing).toEqual([]);
    });

    it('import no namespace they do not use', () => {
        const unused = [];
        for (const [path, source] of modules) {
            const imported = importedNamespaces(source);
            if (!imported.size) continue;
            const used = new Set([...keysNamedIn(source)].map((key) => fileOfKey.get(key)));
            for (const file of imported) if (!used.has(file)) unused.push(`${short(path)} imports ${file}.js`);
        }
        expect(unused).toEqual([]);
    });

    it('have no other top-level side effect when they import a namespace', () => {
        const effects = [];
        for (const [path, source] of modules) {
            if (!importedNamespaces(source).size) continue;
            const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
            for (const node of ast.program.body) {
                if (node.type === 'ExpressionStatement') {
                    effects.push(`${short(path)}:${node.loc.start.line} top-level statement`);
                }
                if (node.type === 'ImportDeclaration' && node.specifiers.length === 0
                    && !/locales\/en\//.test(node.source.value)) {
                    effects.push(`${short(path)}:${node.loc.start.line} bare import ${node.source.value}`);
                }
            }
        }
        expect(effects).toEqual([]);
    });
});
