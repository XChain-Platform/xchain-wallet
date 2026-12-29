/**
 * @vitest-environment node
 */

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The desktop main process and preload must reach other workspace packages
// by package name, never by a relative path that climbs out of
// packages/desktop. electron-builder packs this package as app.asar and the
// workspace packages under app.asar/node_modules, so a repo-layout path
// such as '../../core/src/...' resolves in the source tree and in every unit
// test, then points outside the archive once packaged. v0.344.0 shipped
// exactly that in main/messageHost.js, and every packaged desktop build died
// at launch with ERR_MODULE_NOT_FOUND.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const desktopRoot = resolve(here, '..', '..', '..', 'packages', 'desktop');

function jsFilesUnder(dir) {
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...jsFilesUnder(full));
        else if (/\.(?:m|c)?js$/.test(entry.name)) out.push(full);
    }
    return out;
}

// Comments are dropped first: a JSDoc `import('../x.js').Type` is a type
// reference that never runs. A `//` preceded by ':' is left alone so a URL in
// a string is not read as a comment.
function stripComments(source) {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
        .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const SPECIFIER_PATTERNS = [
    /\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

/** Relative specifiers in `source` that resolve outside `packageRoot`. */
function escapingImports(source, filePath, packageRoot) {
    const code = stripComments(source);
    const found = [];
    for (const pattern of SPECIFIER_PATTERNS) {
        for (const match of code.matchAll(pattern)) {
            const spec = match[1];
            if (!spec.startsWith('.')) continue;
            const target = resolve(dirname(filePath), spec);
            if (target !== packageRoot && !target.startsWith(packageRoot + sep)) found.push(spec);
        }
    }
    return found;
}

describe('desktop main and preload stay inside packages/desktop', () => {
    const files = [...jsFilesUnder(join(desktopRoot, 'main')), join(desktopRoot, 'preload.cjs')];

    it('scans the whole main process and the preload', () => {
        expect(files.length).toBeGreaterThan(20);
        expect(files).toContain(join(desktopRoot, 'main', 'messageHost.js'));
    });

    it('has no relative import or require that leaves the package', () => {
        const offenders = [];
        for (const file of files) {
            for (const spec of escapingImports(readFileSync(file, 'utf8'), file, desktopRoot)) {
                offenders.push(`${relative(desktopRoot, file)}: ${spec}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('catches the v0.344.0 shape and every import form', () => {
        const file = join(desktopRoot, 'main', 'messageHost.js');
        const src = [
            "import { createInAppApprovals } from '../../core/src/site_request/inAppApprovals.js';",
            "export * from '../../extension/src/x.js';",
            "import '../../core/src/side.js';",
            "const lazy = await import('../../core/src/lazy.js');",
            "const cjs = require('../../core/src/cjs.cjs');",
        ].join('\n');
        expect(escapingImports(src, file, desktopRoot)).toHaveLength(5);
    });

    it('allows in-package paths, package names and comments', () => {
        const file = join(desktopRoot, 'main', 'trezorBridge', 'x.js');
        const src = [
            "import { a } from '../messageHost.js';",
            "import { b } from './local.js';",
            "import { c } from '@xchain-wallet/core/site_request/inAppApprovals.js';",
            "const pkg = require('../../package.json');",
            "/** @returns {import('../../../core/src/t.js').T} */",
            "// import { d } from '../../../core/src/d.js';",
            "const url = 'https://example.com//x';",
        ].join('\n');
        expect(escapingImports(src, file, desktopRoot)).toEqual([]);
    });
});
