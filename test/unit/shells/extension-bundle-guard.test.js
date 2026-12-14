// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Guard for the extension build's two bundle checks: no import() call and no
// unresolvable specifier reachable from the service worker, and the config
// that builds the worker as one self-contained file.
// @vitest-environment node

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    auditBuiltWorker,
    bundleProblems,
    dynamicImportSites,
    staticGraph,
} from '../../../packages/extension/bundleGuard.js';

const chunk = (code, imports = []) => ({ type: 'chunk', code, imports, dynamicImports: [] });

describe('dynamicImportSites', () => {
    it('finds import() call expressions, literal or computed', () => {
        expect(dynamicImportSites("const a = () => import('./x.js');")).toHaveLength(1);
        expect(dynamicImportSites('const a = (p) => import(p);')).toHaveLength(1);
        expect(dynamicImportSites("__vitePreload(() => import('./x.js'), []).then((n) => n.y);")).toHaveLength(1);
    });

    it('ignores strings, comments, JSDoc types, import.meta and static imports', () => {
        const code = [
            "import { a } from './a.js';",
            "const s = \"import('./x.js')\";",
            "// import('./y.js')",
            "/** @type {import('./z.js').T} */",
            'const u = import.meta.url;',
            'const o = { import: 1 }; o.import(1);',
        ].join('\n');
        expect(dynamicImportSites(code)).toEqual([]);
    });
});

describe('bundleProblems', () => {
    it('passes a worker whose graph is static and self-contained', () => {
        const bundle = {
            'background.js': chunk("import { a } from './chunks/a.js';", ['chunks/a.js']),
            'chunks/a.js': chunk('export const a = 1;'),
        };
        expect(bundleProblems(bundle, { workerEntry: 'background.js' })).toEqual([]);
    });

    it('flags an import() in the worker entry and in a chunk it imports', () => {
        const bundle = {
            'background.js': chunk("import { a } from './chunks/a.js'; const f = () => import('./chunks/b.js');", ['chunks/a.js']),
            'chunks/a.js': chunk("export const a = () => import('./b.js');"),
            'chunks/b.js': chunk('export const b = 1;'),
        };
        const problems = bundleProblems(bundle, { workerEntry: 'background.js' });
        expect(problems.map((p) => p.split(' ')[0])).toEqual(['background.js:1', 'chunks/a.js:1']);
    });

    it('lets a page-only chunk keep its import() when it is outside the worker graph', () => {
        const bundle = {
            'background.js': chunk('export {};'),
            'chunks/page.js': chunk("export const lazy = () => import('./b.js');"),
        };
        expect(bundleProblems(bundle, { workerEntry: 'background.js' })).toEqual([]);
    });

    it('flags a bare specifier that is not a chunk of the bundle, with or without a worker entry', () => {
        const bundle = {
            'background.js': chunk('export {};', ['bitcoinjs-lib/src/cjs/types.cjs']),
        };
        expect(bundleProblems(bundle)).toHaveLength(1);
        expect(bundleProblems(bundle, { workerEntry: 'background.js' })[0]).toContain('bitcoinjs-lib/src/cjs/types.cjs');
    });

    it('does not check for import() without a worker entry', () => {
        const bundle = { 'popup.js': chunk("export const lazy = () => import('./b.js');") };
        expect(bundleProblems(bundle)).toEqual([]);
    });
});

describe('staticGraph', () => {
    it('follows static imports only and tolerates cycles', () => {
        const bundle = {
            'background.js': chunk('', ['a.js']),
            'a.js': { ...chunk('', ['background.js']), dynamicImports: ['lazy.js'] },
            'lazy.js': chunk(''),
        };
        expect(staticGraph(bundle, 'background.js').sort()).toEqual(['a.js', 'background.js']);
    });
});

describe('auditBuiltWorker', () => {
    let root;
    const dist = (name, files) => {
        const dir = join(root, name);
        mkdirSync(join(dir, 'chunks'), { recursive: true });
        writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ background: { service_worker: 'background.js', type: 'module' } }));
        for (const [file, code] of Object.entries(files)) writeFileSync(join(dir, file), code);
        return dir;
    };

    beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'xc-worker-audit-')); });
    afterAll(() => { rmSync(root, { recursive: true, force: true }); });

    it('passes a clean built worker and reads the entry from manifest.json', () => {
        const dir = dist('clean', {
            'background.js': "import { a } from './chunks/a.js';\nexport const b = a;\n",
            'chunks/a.js': "export const a = 'import(\"./x.js\")';\n",
        });
        expect(auditBuiltWorker(dir)).toEqual({ entry: 'background.js', files: ['background.js', 'chunks/a.js'], problems: [] });
    });

    it('fails on a planted import() in a chunk the worker imports', () => {
        const dir = dist('planted', {
            'background.js': "import { a } from './chunks/a.js';\nexport const b = a;\n",
            'chunks/a.js': "export const a = () => import('./b.js');\n",
        });
        const { problems } = auditBuiltWorker(dir);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('chunks/a.js:1 calls import()');
    });

    it('fails on a bare specifier and on a missing chunk', () => {
        const dir = dist('bare', {
            'background.js': "import 'bitcoinjs-lib/src/cjs/types.cjs';\nimport './chunks/gone.js';\n",
        });
        expect(auditBuiltWorker(dir).problems).toHaveLength(2);
    });
});

describe('extension build config', () => {
    const load = async (pass) => {
        vi.resetModules();
        if (pass) process.env.XCHAIN_EXTENSION_PASS = pass;
        else delete process.env.XCHAIN_EXTENSION_PASS;
        try {
            return (await import('../../../packages/extension/vite.config.js')).default;
        } finally {
            delete process.env.XCHAIN_EXTENSION_PASS;
        }
    };
    const names = (config) => (config.plugins || []).flat(Infinity).map((plugin) => plugin?.name);

    it('builds every entry with shared chunks by default', async () => {
        const config = await load();
        const { input, output } = config.build.rollupOptions;
        expect(Object.keys(input).sort()).toEqual(['approval', 'background', 'contentScript', 'popup', 'sidepanel', 'xchainProvider']);
        expect(output.manualChunks).toBeTypeOf('function');
        expect(output.inlineDynamicImports).toBeUndefined();
        expect(config.build.emptyOutDir).toBe(true);
        expect(names(config)).toContain('xchain-bundle-guard');
    });

    it('builds the service worker alone, inlined, over the existing dist in the worker pass', async () => {
        const config = await load('worker');
        const { input, output } = config.build.rollupOptions;
        expect(Object.keys(input)).toEqual(['background']);
        expect(output.inlineDynamicImports).toBe(true);
        expect(output.manualChunks).toBeUndefined();
        expect(config.build.emptyOutDir).toBe(false);
    });

    it('resolves the SDK bitcoinjs-lib cjs subpaths to their exported names', async () => {
        const config = await load();
        const resolver = config.plugins.flat(Infinity).find((plugin) => plugin?.name === 'xchain-polyfill-shim-resolver');
        const resolve = vi.fn(async (id) => ({ id: `/resolved/${id}` }));
        const context = { resolve };
        const asked = (source, options) => resolver.resolveId.call(context, source, '/sdk/internals.js', options);
        expect(await asked('bitcoinjs-lib/src/cjs/bufferutils.cjs')).toEqual({ id: '/resolved/bitcoinjs-lib/src/bufferutils' });
        expect(await asked('bitcoinjs-lib/src/cjs/types.cjs')).toEqual({ id: '/resolved/bitcoinjs-lib/src/types' });
        expect(resolve).toHaveBeenCalledWith('bitcoinjs-lib/src/types', '/sdk/internals.js', { skipSelf: true });
        // The commonjs plugin marks its require() lookups in the options; they must reach the real resolver.
        const options = { custom: { 'commonjs--resolver': { isRequire: true } } };
        await asked('bitcoinjs-lib/src/cjs/types.cjs', options);
        expect(resolve).toHaveBeenLastCalledWith('bitcoinjs-lib/src/types', '/sdk/internals.js', { ...options, skipSelf: true });
        resolve.mockClear();
        await asked('bitcoinjs-lib/src/cjs/other.cjs');
        expect(resolve).not.toHaveBeenCalled();
    });
});
