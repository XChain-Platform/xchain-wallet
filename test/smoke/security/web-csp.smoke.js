// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §9.5 / §51: the web SPA ships an app-controlled CSP.
//
// The SPA previously had no Content-Security-Policy of its own and relied
// entirely on a server-sent header. This checks the policy module defines
// the XSS-defining directives correctly and that vite.config.js injects it
// into the production build (and only the build, so dev HMR still works).

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    CONTENT_SECURITY_POLICY,
    buildMetaContentSecurityPolicyFor,
    cspMetaTag,
    metaContentSecurityPolicyFor,
} from '../../../packages/web/src/csp.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const viteConfigPath = join(wsRoot, 'packages', 'web', 'vite.config.js');
const indexPath = join(wsRoot, 'packages', 'web', 'index.html');
const mainPath = join(wsRoot, 'packages', 'web', 'src', 'main.jsx');
const hostBridgePath = join(wsRoot, 'packages', 'web', 'src', 'hostBridge.js');
const viteSrc = readFileSync(viteConfigPath, 'utf8');
const indexSrc = readFileSync(indexPath, 'utf8');
const mainSrc = readFileSync(mainPath, 'utf8');
const hostBridgeSrc = readFileSync(hostBridgePath, 'utf8');

// --- 1. The policy locks down the XSS-defining directives ----------------

// Parse before asserting. A substring match answers "is this text in there",
// which is the wrong question for a CSP: `object-src 'none' https://evil.example`
// matches /object-src 'none'/ and is not object-src 'none' at all. Every widening
// this file exists to catch is invisible to a substring, so the policy is split
// into a directive -> sources map and each directive compared source-for-source.
const parsePolicy = (policy) => Object.fromEntries(
    policy
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
            const [name, ...sources] = part.split(/\s+/);
            return [name, sources];
        }),
);

// Written out rather than imported from csp.js: importing the table to check the
// table passes for whatever the table happens to say. This second copy makes a
// widening a two-place edit that shows up as a failing diff.
const EXPECTED_DIRECTIVES = {
    'default-src': ["'self'"],
    'script-src': ["'self'", 'https://connect.trezor.io'],
    'style-src': ["'self'", "'unsafe-inline'"],
    'frame-src': ["'self'", 'https://connect.trezor.io'],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': [
        "'self'",
        'https://explorer.xchain.io',
        'https://encoder.xchain.io',
        'https://hub.xchain.io',
        'https://api.coingecko.com',
        'https://ipfs.io',
        'https://arweave.net',
        'https://downloads.xchain.io',
        'http://localhost:18080',
        'http://localhost:3023',
        'http://localhost:10000',
        'http://localhost:3123',
        'http://localhost:3223',
        'http://localhost:3005',
        'wss://explorer.xchain.io',
        'ws://localhost:18080',
    ],
    'worker-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    'frame-ancestors': ["'none'"],
};

const EXPECTED_BUILD_META_CONNECT_SOURCES = [
    "'self'",
    'https:',
    'wss:',
    'http://localhost:18080',
    'http://localhost:3023',
    'http://localhost:10000',
    'http://localhost:3123',
    'http://localhost:3223',
    'http://localhost:3005',
    'ws://localhost:18080',
];

const shipped = parsePolicy(CONTENT_SECURITY_POLICY);

// The directive SET first: a directive silently dropped is a directive that
// falls back to default-src, or (for form-action) to no restriction at all.
assert.deepEqual(
    Object.keys(shipped).sort(),
    Object.keys(EXPECTED_DIRECTIVES).sort(),
    'the shipped policy declares exactly the expected directives, no more and no fewer',
);

for (const [name, sources] of Object.entries(EXPECTED_DIRECTIVES)) {
    assert.deepEqual(
        shipped[name],
        sources,
        `${name} must be exactly [${sources.join(' ')}]; got [${(shipped[name] ?? []).join(' ')}]`,
    );
}

// form-action had no check here of any kind, which is the gap worth naming: a
// policy that forbids injected script but lets an injected <form> POST the
// page's contents to an attacker origin has left open the exfiltration route it
// closed everywhere else.
assert.deepEqual(shipped['form-action'], ["'none'"], "form-action is 'none'");

// No script-side code-injection escape hatches.
assert.doesNotMatch(
    CONTENT_SECURITY_POLICY,
    /script-src[^;]*'unsafe-inline'/,
    'script-src must not allow unsafe-inline',
);
assert.doesNotMatch(
    CONTENT_SECURITY_POLICY,
    /'unsafe-eval'/,
    'no unsafe-eval anywhere (argon2id is pure JS, no wasm-unsafe-eval needed)',
);
assert.ok(
    shipped['connect-src'].every((source) => !source.includes('*')),
    'connect-src contains no wildcard hosts or ports',
);
assert.ok(
    shipped['connect-src'].every((source) => source !== 'https:' && source !== 'wss:'),
    'connect-src contains no scheme-wide sources',
);

const sourceScripts = [...indexSrc.matchAll(/<script\b[^>]*>/gi)].map((match) => match[0]);
assert.ok(sourceScripts.length > 0, 'the source entry document contains scripts');
for (const script of sourceScripts) {
    assert.match(script, /\ssrc=["'][^"']+["']/i, `source entry script is external: ${script}`);
}

// --- 2. The meta-tag helper wraps the policy -----------------------------

assert.match(cspMetaTag(), /^<meta http-equiv="Content-Security-Policy" content="/, 'meta tag is well-formed');
// The meta policy is the full policy minus the header-only directives: a
// <meta> CSP ignores frame-ancestors by spec (and every supporting browser
// warns about it, once per document and again per extension content-script
// world), so shipping it there bought nothing but console noise. The header
// policy must still carry it, and the fronting server must send that header
// for framing protection to exist at all.
assert.ok(cspMetaTag().includes(metaContentSecurityPolicyFor()), 'meta tag embeds the meta policy');
assert.doesNotMatch(cspMetaTag(), /frame-ancestors/, 'meta tag omits header-only directives');
const metaShipped = parsePolicy(metaContentSecurityPolicyFor());
assert.deepEqual(
    Object.keys(metaShipped).sort(),
    Object.keys(EXPECTED_DIRECTIVES).filter((d) => d !== 'frame-ancestors').sort(),
    'the meta policy is exactly the full policy minus frame-ancestors',
);
for (const [name, sources] of Object.entries(metaShipped)) {
    assert.deepEqual(sources, EXPECTED_DIRECTIVES[name], `meta ${name} matches the full policy`);
}
assert.match(CONTENT_SECURITY_POLICY, /frame-ancestors 'none'/, 'the header policy still carries frame-ancestors');

const buildMetaShipped = parsePolicy(buildMetaContentSecurityPolicyFor());
assert.deepEqual(
    buildMetaShipped,
    { ...metaShipped, 'connect-src': EXPECTED_BUILD_META_CONNECT_SOURCES },
    'the built meta changes only connect-src to HTTPS/WSS plus the fixed local sources',
);

// --- 3. vite.config wires the injector, build-only -----------------------

assert.match(
    viteSrc,
    /import \{[^}]*\bbuildMetaContentSecurityPolicyFor\b[^}]*\} from '\.\/src\/csp\.js'/,
    'vite imports the meta policy builder',
);
// The injected policy is the one for THIS build's profile, and the
// profile is resolved once so the meta tag and the stamp written into the dist
// cannot disagree about which build this is.
assert.match(
    viteSrc,
    /const BUILD_PROFILE = resolveBuildProfile\(\)/,
    'vite resolves the build profile once',
);
assert.match(
    viteSrc,
    /STYLE_GUIDE_PASS\s*\? metaContentSecurityPolicyFor\(BUILD_PROFILE\)\s*: buildMetaContentSecurityPolicyFor\(BUILD_PROFILE\)/,
    'the injected CSP is the profile-specific meta policy, not always the default',
);
assert.match(
    viteSrc,
    /fileName: PROFILE_STAMP_FILE/,
    'the built dist carries its profile, since packages/mobile copies it verbatim',
);
assert.match(viteSrc, /name: 'xchain-csp'/, 'defines the csp plugin');
// Read from the cspPlugin literal alone: the style-guide plugin above it also
// says `apply: 'build'`, so a whole-file match passes with this one deleted.
const cspPluginStart = viteSrc.indexOf('const cspPlugin = {');
const cspPluginEnd = viteSrc.indexOf('\n};', cspPluginStart);
assert.ok(cspPluginStart >= 0 && cspPluginEnd > cspPluginStart, 'the cspPlugin literal is present');
assert.match(
    viteSrc.slice(cspPluginStart, cspPluginEnd),
    /^    apply: 'build',$/m,
    'csp plugin is build-only (dev HMR untouched)',
);
assert.match(viteSrc, /transformIndexHtml\(\)/, 'csp plugin injects via transformIndexHtml');
assert.match(viteSrc, /'http-equiv': 'Content-Security-Policy'/, 'injects the CSP meta tag');

const firstMainImport = mainSrc.match(/^import .*;$/m)?.[0];
assert.equal(firstMainImport, "import './bootCsp.js';", 'boot CSP is the first web entry import');
assert.match(
    hostBridgeSrc,
    /function applyEndpointSettingsUpdate\(\{[\s\S]*?reload = globalThis\.location\?\.reload\?\.bind\(globalThis\.location\)[\s\S]*?type !== 'settings\.update'[\s\S]*?hasOwnProperty\.call\(patch, 'sdkEndpoints'\)[\s\S]*?saveBootCspSettings\(settings, storage\)[\s\S]*?typeof reload !== 'function'[\s\S]*?reload\(\)[\s\S]*?applyEndpointSettingsUpdate\(\{ type, request, settings: response\.result \}\)/,
    'a saved web endpoint refreshes the boot CSP projection and reloads the page',
);

// The plugin must actually be registered in the plugins array.
assert.match(viteSrc, /plugins:\s*\[[\s\S]*?\n\s*cspPlugin,/, 'cspPlugin is registered in plugins');

const serverStart = viteSrc.indexOf('    server: {');
const previewStart = viteSrc.indexOf('    preview: {');
const pluginsStart = viteSrc.indexOf('    plugins: [');
assert.ok(serverStart >= 0 && previewStart > serverStart && pluginsStart > previewStart, 'vite server blocks are present');
const devServerConfig = viteSrc.slice(serverStart, previewStart);
const previewServerConfig = viteSrc.slice(previewStart, pluginsStart);
assert.doesNotMatch(
    devServerConfig,
    /Content-Security-Policy/,
    'the development server stays compatible with Vite HMR',
);
assert.match(
    previewServerConfig,
    /headers:\s*\{\s*'Content-Security-Policy':\s*"frame-ancestors 'none'"\s*\}/,
    'the preview server prevents framing with a response header',
);

console.log('web-csp smoke OK');
