// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Guard for the extension build's service worker rewrite: every import() in
// the background host becomes a static import with the same promise shape,
// destructured barrels import only the names they read, and the extension
// config wires the plugin so the web shell keeps its lazy loaders.
// @vitest-environment node

import { describe, it, expect } from 'vitest';
import { parseAst } from 'rollup/parseAst';
import {
    rewriteDynamicImports,
    SERVICE_WORKER_ONLY_MODULES,
} from '../../../packages/extension/serviceWorkerStaticImports.js';

const rewrite = (code) => rewriteDynamicImports(code, parseAst(code));

describe('rewriteDynamicImports', () => {
    it('turns a bare import() into a namespace import behind a resolved promise', () => {
        const out = rewrite("const load = () => import('./routes.js');\n");
        expect(out).toContain("import * as __swStatic0 from \"./routes.js\";");
        expect(out).toContain('const load = () => Promise.resolve(__swStatic0);');
        expect(parseAst(out).body.filter((node) => node.type === 'ImportDeclaration')).toHaveLength(1);
    });

    it('imports only the destructured names of a .then(({ ... }) =>) callback', () => {
        const out = rewrite("const f = () => import('@x/core').then(({ flows }) => flows);\n");
        expect(out).toContain("import { flows as __swStatic0_flows } from \"@x/core\";");
        expect(out).toContain('Promise.resolve({ flows: __swStatic0_flows }).then(({ flows }) => flows)');
        expect(out).not.toContain('import * as');
    });

    it('rewrites every call in a module and leaves comments untouched', () => {
        const code = [
            "/** @returns {Promise<import('./types.js').T>} */",
            "const a = () => import('./a.js');",
            "const b = () => import('./b.js').then((module) => module.run);",
        ].join('\n');
        const out = rewrite(code);
        expect(out).toContain("import('./types.js').T");
        expect(out).toContain('const a = () => Promise.resolve(__swStatic0);');
        expect(out).toContain('const b = () => Promise.resolve(__swStatic1).then((module) => module.run);');
        expect(out).not.toMatch(/=>\s*import\(/);
    });

    it('resolves to the same namespace an import() would', async () => {
        const out = rewrite("export const load = () => import('node:path');\n");
        const url = `data:text/javascript,${encodeURIComponent(out)}`;
        const { load } = await import(/* @vite-ignore */ url);
        const ns = await load();
        expect(Object.prototype.toString.call(ns)).toBe('[object Module]');
        expect(ns.join('a', 'b')).toBe('a/b');
    });

    it('returns the source unchanged when there is no import()', () => {
        const code = 'export const x = 1;\n';
        expect(rewrite(code)).toBe(code);
    });
});

describe('extension service worker wiring', () => {
    it('targets the background host modules and is installed in the extension config only', async () => {
        expect(SERVICE_WORKER_ONLY_MODULES.some((file) => file.endsWith('/src/background/createBackgroundHost.js'))).toBe(true);
        expect(SERVICE_WORKER_ONLY_MODULES.some((file) => file.endsWith('/src/background/lazyCoreFlows.js'))).toBe(true);
        const ext = (await import('../../../packages/extension/vite.config.js')).default;
        const web = (await import('../../../packages/web/vite.config.js')).default;
        const names = (config) => (config.plugins || []).flat(Infinity).map((plugin) => plugin?.name);
        expect(names(ext)).toContain('xchain-service-worker-static-imports');
        expect(names(web)).not.toContain('xchain-service-worker-static-imports');
    });
});
