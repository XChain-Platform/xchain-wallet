// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Static imports for the MV3 service worker.
//
// createBackgroundHost.js loads its heavy flows (multipart file publish, large
// multi-send, bets, hardware wallet, label sync, decoder, backup file) through
// `import()`. The web shell shares that module and relies on the split to keep
// its first-load JS under budget. Chrome, however, refuses `import()` on
// ServiceWorkerGlobalScope, so in the extension build every one of those calls
// would reject the first time a user reached the feature.
//
// This plugin rewrites each `import('x')` in the listed modules into a static
// import plus a resolved promise of the same shape, for the extension build
// only. The loaders keep their promise contract, so the shared source and the
// web shell's lazy loading stay as they are.

import { fileURLToPath } from 'node:url';

/** Modules the extension build reaches only from the service worker entry. */
export const SERVICE_WORKER_ONLY_MODULES = [
    fileURLToPath(new URL('./src/background/createBackgroundHost.js', import.meta.url)),
    fileURLToPath(new URL('./src/background/lazyCoreFlows.js', import.meta.url)),
];

const BINDING_PREFIX = '__swStatic';

function isNode(value) {
    return Boolean(value) && typeof value === 'object' && typeof value.type === 'string';
}

function forEachImportExpression(node, ancestors, visit) {
    if (node.type === 'ImportExpression') visit(node, ancestors);
    ancestors.push(node);
    for (const key of Object.keys(node)) {
        const child = node[key];
        if (Array.isArray(child)) {
            for (const item of child) if (isNode(item)) forEachImportExpression(item, ancestors, visit);
        } else if (isNode(child)) {
            forEachImportExpression(child, ancestors, visit);
        }
    }
    ancestors.pop();
}

/**
 * The names read by `import(x).then(({ a, b }) => ...)`, or null when the
 * namespace is used some other way. Importing only those names keeps a barrel
 * such as `@xchain-wallet/core` tree-shakable, as the dynamic form was.
 */
function destructuredNames(importNode, ancestors) {
    const member = ancestors[ancestors.length - 1];
    const call = ancestors[ancestors.length - 2];
    if (member?.type !== 'MemberExpression' || member.object !== importNode || member.computed) return null;
    if (member.property?.type !== 'Identifier' || member.property.name !== 'then') return null;
    if (call?.type !== 'CallExpression' || call.callee !== member) return null;
    const callback = call.arguments[0];
    if (callback?.type !== 'ArrowFunctionExpression' && callback?.type !== 'FunctionExpression') return null;
    const pattern = callback.params[0];
    if (pattern?.type !== 'ObjectPattern' || pattern.properties.length === 0) return null;
    const names = [];
    for (const property of pattern.properties) {
        if (property.type !== 'Property' || property.computed || property.key.type !== 'Identifier') return null;
        names.push(property.key.name);
    }
    return names;
}

/**
 * Rewrite every `import('literal')` in `code` into a static import.
 *
 * @param {string} code
 * @param {object} ast  ESTree program for `code` (Rollup's `this.parse`)
 * @returns {string} the rewritten source, or `code` when nothing matched
 */
export function rewriteDynamicImports(code, ast) {
    const found = [];
    forEachImportExpression(ast, [], (node, ancestors) => {
        if (node.options) return;
        if (node.source?.type !== 'Literal' || typeof node.source.value !== 'string') return;
        found.push({ node, names: destructuredNames(node, ancestors) });
    });
    if (found.length === 0) return code;

    const declarations = [];
    let out = code;
    // Splice from the end so earlier offsets stay valid.
    const ordered = found.map((entry, index) => ({ ...entry, index }))
        .sort((left, right) => right.node.start - left.node.start);
    for (const { node, names, index } of ordered) {
        const binding = `${BINDING_PREFIX}${index}`;
        const specifier = JSON.stringify(node.source.value);
        let replacement;
        if (names) {
            const unique = [...new Set(names)];
            declarations[index] = `import { ${unique.map((name) => `${name} as ${binding}_${name}`).join(', ')} } from ${specifier};`;
            replacement = `Promise.resolve({ ${unique.map((name) => `${name}: ${binding}_${name}`).join(', ')} })`;
        } else {
            declarations[index] = `import * as ${binding} from ${specifier};`;
            replacement = `Promise.resolve(${binding})`;
        }
        out = out.slice(0, node.start) + replacement + out.slice(node.end);
    }
    return `${declarations.join('\n')}\n${out}`;
}

/**
 * Vite plugin: statically bundle the lazy loaders of `modules` into the
 * service worker entry, and fail the build if any of them ends up in a chunk
 * another entry shares (where the rewrite would make that shell load eagerly).
 *
 * @param {{ modules?: string[], entryName?: string }} [opts]
 */
export function serviceWorkerStaticImportsPlugin({
    modules = SERVICE_WORKER_ONLY_MODULES,
    entryName = 'background',
} = {}) {
    const targets = new Set(modules);
    const fileOf = (id) => id.split('?')[0];
    return {
        name: 'xchain-service-worker-static-imports',
        apply: 'build',
        enforce: 'pre',
        transform(code, id) {
            if (!targets.has(fileOf(id))) return null;
            const out = rewriteDynamicImports(code, this.parse(code));
            return out === code ? null : { code: out, map: null };
        },
        generateBundle(_options, bundle) {
            for (const chunk of Object.values(bundle)) {
                if (chunk.type !== 'chunk' || (chunk.isEntry && chunk.name === entryName)) continue;
                const stray = Object.keys(chunk.modules).find((id) => targets.has(fileOf(id)));
                if (stray) {
                    this.error(`${stray} is bundled into ${chunk.fileName}, outside the ${entryName} entry; `
                        + 'its import() calls were made static for the service worker only');
                }
            }
        },
    };
}
