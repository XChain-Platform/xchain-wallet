// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Build-time guards for the MV3 bundle.
//
// Chrome refuses `import()` on ServiceWorkerGlobalScope, and no extension
// context can resolve a bare module specifier. Either one left in a built
// chunk stays invisible until a user reaches it (or, for a bare specifier,
// until the worker fails to start), so both fail the build instead.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { parseAst } from 'rollup/parseAst';

/**
 * Offsets of every `import()` call expression in `code`. Strings, comments
 * and JSDoc types are not call expressions, so they never match.
 *
 * @param {string} code
 * @param {object} [ast]  ESTree program for `code`, when the caller has one
 * @returns {Array<{ start: number, end: number }>}
 */
export function dynamicImportSites(code, ast = parseAst(code)) {
    const sites = [];
    const visit = (node) => {
        if (!node || typeof node.type !== 'string') return;
        if (node.type === 'ImportExpression') sites.push({ start: node.start, end: node.end });
        for (const key of Object.keys(node)) {
            const child = node[key];
            if (Array.isArray(child)) child.forEach(visit);
            else if (child && typeof child === 'object') visit(child);
        }
    };
    visit(ast);
    return sites;
}

/** Module specifiers named by the static import and re-export statements of `ast`. */
export function staticSpecifiers(ast) {
    return ast.body
        .filter((node) => (node.type === 'ImportDeclaration'
            || node.type === 'ExportAllDeclaration'
            || node.type === 'ExportNamedDeclaration') && node.source)
        .map((node) => node.source.value);
}

/** Every chunk reachable from `entryFileName` through static imports. */
export function staticGraph(bundle, entryFileName) {
    const seen = new Set();
    const queue = [entryFileName];
    while (queue.length) {
        const name = queue.shift();
        const chunk = bundle[name];
        if (!chunk || chunk.type !== 'chunk' || seen.has(name)) continue;
        seen.add(name);
        queue.push(...chunk.imports);
    }
    return [...seen];
}

/**
 * Problems in a rollup output bundle, as plain strings.
 *
 * @param {Record<string, object>} bundle
 * @param {{ workerEntry?: string, parse?: (code: string) => object }} [opts]
 *        workerEntry: file name of the service worker entry; when set, no
 *        chunk in its static graph may contain an `import()` call.
 */
export function bundleProblems(bundle, { workerEntry, parse = parseAst } = {}) {
    const problems = [];
    for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const id of [...chunk.imports, ...chunk.dynamicImports]) {
            if (!bundle[id]) problems.push(`${fileName} imports ${id}, which is not part of the bundle (an unresolved bare specifier cannot load in an extension)`);
        }
    }
    if (workerEntry) {
        for (const fileName of staticGraph(bundle, workerEntry)) {
            const { code } = bundle[fileName];
            for (const { start } of dynamicImportSites(code, parse(code))) {
                const line = code.slice(0, start).split('\n').length;
                problems.push(`${fileName}:${line} calls import(), which is disallowed on ServiceWorkerGlobalScope`);
            }
        }
    }
    return problems;
}

/**
 * Vite plugin: fail the build on any problem `bundleProblems` reports.
 *
 * @param {{ workerEntry?: string }} [opts]
 */
export function bundleGuardPlugin({ workerEntry } = {}) {
    return {
        name: 'xchain-bundle-guard',
        apply: 'build',
        generateBundle(_options, bundle) {
            const problems = bundleProblems(bundle, { workerEntry, parse: (code) => this.parse(code) });
            if (problems.length) this.error(problems.join('\n'));
        },
    };
}

/**
 * The same checks on a BUILT dist/: the service worker named by its
 * manifest.json, and every file it reaches through static imports. Reads
 * the artifact itself, so it holds for whatever produced it.
 *
 * @param {string} distDir
 * @returns {{ entry: string, files: string[], problems: string[] }}
 */
export function auditBuiltWorker(distDir) {
    const manifest = JSON.parse(readFileSync(join(distDir, 'manifest.json'), 'utf8'));
    const entry = manifest.background.service_worker;
    const bundle = {};
    const queue = [entry];
    while (queue.length) {
        const fileName = queue.shift();
        if (bundle[fileName] || !existsSync(join(distDir, fileName))) continue;
        const code = readFileSync(join(distDir, fileName), 'utf8');
        const imports = staticSpecifiers(parseAst(code))
            .map((specifier) => (specifier.startsWith('.') ? posix.join(dirname(fileName), specifier) : specifier));
        bundle[fileName] = { type: 'chunk', code, imports, dynamicImports: [] };
        queue.push(...imports);
    }
    return { entry, files: Object.keys(bundle), problems: bundleProblems(bundle, { workerEntry: entry }) };
}
