// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// guard: both browser shells must shim `http` AND `https` to the
// no-op Agent module. xchain-sdk's explorer/encoder clients pick
// `require('https').Agent` for any https endpoint (every mainnet
// default); with only `http` aliased, constructing the real SDK threw
// "Agent is not a constructor" in the browser, and wallet creation
// silently never completed (G163). Asserting on the resolved config
// (not a source grep) keeps this honest across refactors.
//
// Node environment: importing the vite configs pulls in esbuild, which
// refuses to load under jsdom's patched TextEncoder.
// @vitest-environment node

import { describe, it, expect } from 'vitest';

const CONFIGS = [
    ['web', '../../../packages/web/vite.config.js'],
    ['extension', '../../../packages/extension/vite.config.js'],
];

/**
 * The replacement for an exact-string alias, from either shape Vite accepts.
 *
 * The web config moved to the array form when the build-profile surface swaps
 * arrived: those are regex finds, which the object form cannot hold.
 * The two forms mean the same thing to Rollup, so this asserts the guarantee
 * rather than the notation - the previous version read `alias.http` and went
 * green-to-undefined the moment the shape changed, which is the failure mode
 * this whole file exists to prevent.
 */
function aliasFor(alias, name) {
    if (Array.isArray(alias)) {
        return alias.find((entry) => entry.find === name)?.replacement;
    }
    return alias?.[name];
}

// Require the real file for the SDK's bare musig subpath, which the package exports map does not resolve.
describe.each([...CONFIGS, ['desktop', '../../../packages/desktop/vite.config.js']])('%s shell musig alias', (_name, path) => {
    it('points @brandonblack/musig/base_crypto at its shipped file', async () => {
        const mod = await import(path);
        expect(aliasFor(mod.default?.resolve?.alias, '@brandonblack/musig/base_crypto'), 'musig alias missing')
            .toMatch(/[\\/]musig[\\/]lib[\\/]base_crypto\.js$/);
    });
});

describe.each(CONFIGS)('%s shell vite config', (_name, path) => {
    it('aliases http and https to the browser Agent shim', async () => {
        const mod = await import(path);
        const config = mod.default;
        const alias = config?.resolve?.alias;
        expect(alias, 'resolve.alias missing from config').toBeTruthy();
        const http = aliasFor(alias, 'http');
        const https = aliasFor(alias, 'https');
        expect(http, 'http alias missing').toMatch(/http-browser\.js$/);
        expect(https, 'https alias missing').toBe(http);
    });

    // The SDK's carrier verifier inflates a compressed rawData push with
    // zlib.inflateRawSync. Without this alias the bundle hands it an empty
    // module and every compressed P2SH/P2WSH compose is refused as tampered.
    it('aliases zlib to the browser inflate shim', async () => {
        const mod = await import(path);
        expect(aliasFor(mod.default?.resolve?.alias, 'zlib'), 'zlib alias missing').toMatch(/zlib-browser\.js$/);
    });

    it('defines require.main as undefined for browser bundles', async () => {
        const mod = await import(path);
        expect(mod.default?.define?.['require.main']).toBe('undefined');
    });
});
