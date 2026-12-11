// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The build half of the surface registry (`src/surfaces/registry.js`).
//
// BUILD-ONLY, like buildProfile.js beside it. Both shells that can build a
// profile which hides a surface import it: this package's vite.config.js
// (the iOS and Play bundles, which packages/mobile copies verbatim) and
// packages/desktop/vite.config.js (the Mac App Store renderer). One module,
// so the two cannot hide a surface differently.
//
// Three pieces, all inert when the profile hides nothing:
//
//   1. surfaceAliasesFor: the shell route module `surfaces/<name>.jsx` is
//      aliased to its `.hidden.jsx` twin.
//   2. surfaceTwinPlugin: every other module the surface lists in
//      SURFACE_TWINS is swapped for its twin by RESOLVED path, and any import
//      of a module in SURFACE_MODULES fails the build (the fail-shut guard
//      both shell configs share).
//   3. surfaceLocalePlugin: the surface's copy is dropped from every locale
//      module, and the shared keys whose namespace is surface vocabulary are
//      renamed at the entry and at every call site alike.
//
// Compile-time only. A hidden surface that a runtime switch could turn back
// on is an App Review guideline 2.3.1 hidden feature.

import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    SURFACE_LOCALE_KEYS,
    SURFACE_MODULES,
    SURFACE_TWINS,
    MAC_APP_STORE_TWINS,
    hiddenSurfacesFor,
} from './src/surfaces/registry.js';

/** `packages/`, the root every SURFACE_TWINS path is written against. */
export const PACKAGES_ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');

/** `a/b/c.js` -> `a/b/c.hidden.js`. */
export function twinPathOf(path) {
    return path.replace(/(\.[a-z]+)$/, '.hidden$1');
}

function posix(id) {
    return String(id).split('?')[0].replace(/\\/g, '/');
}

/**
 * Aliases for the shell route module of each hidden surface. The first
 * SURFACE_TWINS entry of a surface is its `surfaces/<name>.jsx` module.
 *
 * @param {string} profile
 * @returns {{ find: RegExp, replacement: string }[]}
 */
export function surfaceAliasesFor(profile) {
    return hiddenSurfacesFor(profile).map((surface) => ({
        find: new RegExp(`^(?:.*/)?surfaces/${surface}\\.jsx$`),
        replacement: resolvePath(PACKAGES_ROOT, twinPathOf(SURFACE_TWINS[surface][0])),
    }));
}

/**
 * Swap twins by resolved path and refuse a hidden surface's own modules.
 *
 * MUST be 'pre'. A 'post' plugin's resolveId never runs: Vite's own resolver
 * answers first and the first non-null answer wins, so the guard silently
 * passed everything (measured: it let a deliberate second import of
 * MarketsList straight through). 'pre' runs first, and `this.resolve` with
 * skipSelf hands the work to the normal chain and inspects the answer.
 *
 * @param {string} profile
 * @param {{ macAppStore?: boolean }} [options] macAppStore also swaps the
 *   Mac App Store only twins (MAC_APP_STORE_TWINS), whatever the profile.
 * @returns {import('vite').Plugin}
 */
export function surfaceTwinPlugin(profile, { macAppStore = false } = {}) {
    const hidden = hiddenSurfacesFor(profile);
    const twins = new Map();
    if (macAppStore) {
        for (const path of MAC_APP_STORE_TWINS) {
            twins.set(posix(resolvePath(PACKAGES_ROOT, path)), resolvePath(PACKAGES_ROOT, twinPathOf(path)));
        }
    }
    for (const surface of hidden) {
        for (const path of SURFACE_TWINS[surface] ?? []) {
            twins.set(posix(resolvePath(PACKAGES_ROOT, path)), resolvePath(PACKAGES_ROOT, twinPathOf(path)));
        }
    }
    return {
        name: 'xchain-hidden-surface-guard',
        enforce: 'pre',
        async resolveId(source, importer, options) {
            if (hidden.length === 0 && twins.size === 0) return null;
            const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
            if (!resolved || resolved.external) return null;
            const id = posix(resolved.id);
            const twin = twins.get(id);
            if (twin) return twin;
            for (const surface of hidden) {
                for (const mod of SURFACE_MODULES[surface] ?? []) {
                    if (id.endsWith(`/${mod}`)) {
                        this.error(
                            `build profile ${JSON.stringify(profile)} hides the`
                            + ` ${JSON.stringify(surface)} surface, but ${mod} was imported`
                            + ` by ${importer ?? '<entry>'}. Only the modules in`
                            + ` SURFACE_TWINS.${surface} may import it, and they are`
                            + ' swapped for their twins in this profile. See'
                            + ' packages/web/src/surfaces/registry.js.',
                        );
                    }
                }
            }
            return null;
        },
    };
}

// One locale entry: `'key': 'value',` or `"key": "value",`, the value on the
// key's line or on the next one. Locale modules hold nothing else between
// `const messages = {` and `};`, which the strip checks rather than assumes.
const LOCALE_ENTRY = /^[ \t]*(['"])([^'"\n]+)\1[ \t]*:[ \t]*(?:\r?\n[ \t]*)?(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")[ \t]*,?[ \t]*\r?\n/gm;

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The locale rules of every surface `profile` hides, merged.
 * @param {string} profile
 */
export function hiddenLocaleRulesFor(profile) {
    const rules = { prefixes: [], keys: new Set(), shared: new Set(), rename: [], modules: [] };
    for (const surface of hiddenSurfacesFor(profile)) {
        const r = SURFACE_LOCALE_KEYS[surface];
        if (!r) continue;
        rules.prefixes.push(...r.prefixes);
        rules.modules.push(...(r.modules ?? []));
        for (const k of r.keys) rules.keys.add(k);
        for (const k of r.shared) rules.shared.add(k);
        rules.rename.push(...Object.entries(r.rename));
    }
    return rules;
}

/** Does a hidden surface own `key` (and nothing outside it render it)? */
export function isHiddenLocaleKey(key, rules) {
    if (rules.shared.has(key)) return false;
    return rules.keys.has(key) || rules.prefixes.some((p) => key.startsWith(p));
}

/**
 * Drop the hidden surfaces' entries from one locale module's source.
 *
 * @returns {{ code: string, dropped: string[] }}
 */
export function stripLocaleSource(code, rules) {
    const dropped = [];
    const out = code.replace(LOCALE_ENTRY, (entry, _q, key) => {
        if (!isHiddenLocaleKey(key, rules)) return entry;
        dropped.push(key);
        return '';
    });
    return { code: out, dropped };
}

/**
 * Drop a hidden surface's whole locale modules from one locale index: its
 * default import, its spread, and (for an index that globs its directory) a
 * negative glob pattern, so the module is not even a key of the glob map.
 *
 * @returns {string}
 */
export function dropLocaleModules(code, rules) {
    let out = code;
    for (const name of rules.modules) {
        const file = escapeRegExp(`./${name}.js`);
        out = out
            .replace(new RegExp(`^[ \\t]*import ${name} from '${file}';[ \\t]*\\r?\\n`, 'gm'), '')
            .replace(new RegExp(`^[ \\t]*\\.\\.\\.${name},[ \\t]*\\r?\\n`, 'gm'), '')
            .replace(/'!\.\/index\.js'/g, `'!./index.js', '!./${name}.js'`);
    }
    return out;
}

/** Rename shared keys out of surface-vocabulary namespaces, in any module. */
export function renameSharedKeys(code, rules) {
    let out = code;
    for (const [from, to] of rules.rename) {
        out = out.replace(new RegExp(`(['"\`])${escapeRegExp(from)}`, 'g'), `$1${to}`);
    }
    return out;
}

/**
 * Strip and rename locale copy for the hidden surfaces.
 *
 * @param {string} profile
 * @returns {import('vite').Plugin}
 */
export function surfaceLocalePlugin(profile) {
    const rules = hiddenLocaleRulesFor(profile);
    const active = rules.prefixes.length > 0 || rules.keys.size > 0;
    const firstParty = `${posix(PACKAGES_ROOT)}/`;
    return {
        name: 'xchain-hidden-surface-locales',
        enforce: 'pre',
        transform(code, rawId) {
            if (!active) return null;
            const id = posix(rawId);
            if (!id.startsWith(firstParty) || id.includes('/node_modules/')) return null;
            if (!/\.(?:js|jsx|mjs)$/.test(id)) return null;
            let out = code;
            if (id.includes('/core/src/i18n/locales/')) {
                const { code: stripped, dropped } = stripLocaleSource(out, rules);
                out = stripped;
                // FAIL SHUT: a hidden key still quoted here is an entry the
                // pattern did not recognise (a concatenation, a template).
                for (const key of dropped) {
                    if (out.includes(`'${key}'`) || out.includes(`"${key}"`)) {
                        this.error(`surface locale strip left ${key} in ${id}`);
                    }
                }
                const left = [...out.matchAll(/(['"])([A-Za-z][\w.]*)\1\s*:/g)]
                    .map((m) => m[2])
                    .filter((key) => isHiddenLocaleKey(key, rules));
                if (left.length > 0) {
                    this.error(`surface locale strip could not remove ${left.join(', ')} from ${id}`);
                }
                if (/\/core\/src\/i18n\/locales\/[^/]+\/index\.js$/.test(id)) {
                    out = dropLocaleModules(out, rules);
                    // FAIL SHUT: a hidden module this index still names (an
                    // import or a glob the patterns above did not recognise).
                    for (const name of rules.modules) {
                        const named = out.replace(new RegExp(`'!\\./${escapeRegExp(name)}\\.js'`, 'g'), '');
                        if (named.includes(`./${name}.js`) || new RegExp(`\\b${escapeRegExp(name)}\\b`).test(named)) {
                            this.error(`surface locale strip left module ${name} in ${id}`);
                        }
                    }
                }
            }
            out = renameSharedKeys(out, rules);
            return out === code ? null : { code: out, map: null };
        },
    };
}

/**
 * Every surface plugin a shell build needs, in order.
 * @param {string} profile
 * @param {{ macAppStore?: boolean }} [options]
 * @returns {import('vite').Plugin[]}
 */
export function surfaceBuildPlugins(profile, options) {
    return [surfaceTwinPlugin(profile, options), surfaceLocalePlugin(profile)];
}
