// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Vite config: Electron renderer target.
//
// Produces `renderer/dist/` which `main/index.js`'s `loadFile` points
// at and electron-builder's `files` glob pulls into the asar. Kept
// narrow on purpose: no dev-server (Electron loads the bundle off
// disk) + no source maps in production (keeps the reproducible-build
// output stable + trims binary size).

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
// The surface mechanism the web shell uses, shared so both shells hide a
// surface the same way (packages/web/surfaceBuild.js).
import { surfaceAliasesFor, surfaceBuildPlugins } from '../web/surfaceBuild.js';
import {
    APPLE_STORE_BUILD_PROFILE,
    DEFAULT_BUILD_PROFILE,
    PROFILE_STAMP_FILE,
    profileStampFor,
} from '../web/buildProfile.js';
import { regtestSidecarPlugin } from '../web/regtestSidecar.js';

const here = fileURLToPath(new URL('.', import.meta.url));

// Which surfaces the renderer carries. The Mac App Store package is the only
// desktop build Apple reviews, and electron-builder builds it under
// XCHAIN_BUILD_MAS=1, so that switch selects the `apple-store` profile: the
// betting surface compiled out (operator ruling 2026-12-09, App Review
// 2.5.19). Every other desktop build (DMG, Windows, Linux) stays `default`
// and keeps it. Only the surface set follows the profile here; the desktop
// CSP and signer wiring are the desktop's own. The stamp lets the mas
// beforePack in electron-builder.config.cjs refuse any other renderer.
const RENDERER_PROFILE = process.env.XCHAIN_BUILD_MAS === '1'
    ? APPLE_STORE_BUILD_PROFILE
    : DEFAULT_BUILD_PROFILE;

const profileStampPlugin = {
    name: 'xchain-desktop-profile-stamp',
    apply: 'build',
    generateBundle() {
        this.emitFile({
            type: 'asset',
            fileName: PROFILE_STAMP_FILE,
            source: profileStampFor(RENDERER_PROFILE),
        });
    },
};

// THE RENDERER HAD NO NODE POLYFILLS AND THE OTHER TWO SHELLS BOTH DO
// (there, frontier row 102 here). xchain-sdk is CJS and touches
// `Buffer` at MODULE LOAD - bitcoinjs-lib runs `check({ script:
// Buffer.alloc(1), value: 1n })` while its module is still evaluating - and
// this window runs with `nodeIntegration: false`, `contextIsolation: true`
// and `sandbox: true`, so there is no `Buffer` for it to find and the
// preload exposes none.
//
// Measured 2026-08-07 by launching the real app under Playwright's Electron
// driver: `ReferenceError: Buffer is not defined` at module scope, the React
// tree never mounts, and the window is BLANK WHITE. The same bytes are in
// the shipped v0.336.0 `.deb`. Nothing caught it because nothing in this
// repo had ever launched the app and looked at it - "it starts" had been
// measured as "a window appeared".
//
// The shim resolver mirrors packages/web and packages/extension: the
// polyfill plugin rewrites Buffer/process/global inside transformed CJS to
// bare `vite-plugin-node-polyfills/shims/*` specifiers, which Rollup cannot
// resolve from a dependency's own directory under pnpm's strict layout, so
// they are resolved to absolute paths from THIS package's context, under the
// ESM condition (the CJS branch has no default export and dies at boot).
const shimRequire = createRequire(import.meta.url);
const polyfillShimResolver = {
    name: 'xchain-polyfill-shim-resolver',
    enforce: 'pre',
    resolveId(source) {
        if (source.startsWith('vite-plugin-node-polyfills/shims/')) {
            try {
                return fileURLToPath(import.meta.resolve(source));
            } catch {
                return shimRequire.resolve(source);
            }
        }
        return null;
    },
};

// xchain-sdk's bitcoinjs-lib 7 patch (src/utils/apply_bufferutils_patch/v7.js)
// assigns `uint8Tools.writeInt64 = ...` on `require('uint8array-tools')`. A
// browser build picks that package's ESM entry, whose CommonJS interop object
// is getter-only, so the assignment throws "Cannot set property writeInt64
// ... which has only a getter" when the SDK wallet module loads. The renderer
// loads it to pair a Ledger or a Trezor, so without this every hardware
// pairing fails.
// Pin the CJS build (the one Node loads), resolved from bitcoinjs-lib's own
// context, as packages/web and packages/extension do.
const sdkRequire = createRequire(shimRequire.resolve('xchain-sdk/package.json'));
const uint8ArrayToolsCjs = createRequire(sdkRequire.resolve('bitcoinjs-lib'))
    .resolve('uint8array-tools');

// Resolve the bare musig subpath from the SDK's context, as packages/web does.
const musigBaseCrypto = sdkRequire.resolve('@brandonblack/musig/base_crypto');
// Supply the Ed25519 createPublicKey and verify that crypto-browserify lacks.
const cryptoBrowserShim = fileURLToPath(new URL('../core/src/shims/crypto-browser.js', import.meta.url));

export default defineConfig({
    root: resolve(here, 'renderer'),
    resolve: {
        alias: [
            ...surfaceAliasesFor(RENDERER_PROFILE),
            { find: /^uint8array-tools$/, replacement: uint8ArrayToolsCjs },
            { find: '@brandonblack/musig/base_crypto', replacement: musigBaseCrypto },
        ],
    },
    build: {
        outDir: resolve(here, 'renderer', 'dist'),
        emptyOutDir: true,
        // Source maps off; see the module docstring + the reproducible-builds doc
        // (https://docs.xchain.io/components/wallet/reproducible-builds)
        // "non-determinism sources". Re-enable in a local dev config if
        // you need to debug a shipped bundle.
        sourcemap: false,
        // Disable asset inlining for deterministic chunk hashing;
        // small binary assets land as separate files with content-hash
        // names, which hash stably across builds.
        assetsInlineLimit: 0,
        // SDK 0.28.2's bitcoinjs-lib 6 fallback names two bip174 v2 internals that
        // bip174 3 does not export. The wallet loads bitcoinjs-lib 7, so that branch
        // never runs; ignoring the ids keeps the resolver from failing the build.
        commonjsOptions: {
            ignore: ['bip174/src/lib/converter/tools', 'bip174/src/lib/converter/input/witnessUtxo'],
        },
        rollupOptions: {
            output: {
                // Deterministic chunk names. Vite's default includes
                // a hash, which is fine (content-addressed), but we
                // pin the pattern here so changes surface via review.
                entryFileNames: 'assets/[name]-[hash].js',
                chunkFileNames: 'assets/[name]-[hash].js',
                assetFileNames: 'assets/[name]-[hash][extname]',
            },
        },
    },
    plugins: [
        ...surfaceBuildPlugins(RENDERER_PROFILE),
        regtestSidecarPlugin(RENDERER_PROFILE),
        profileStampPlugin,
        polyfillShimResolver,
        react(),
        nodePolyfills({
            include: ['buffer', 'process', 'crypto', 'events', 'stream', 'util'],
            globals: { Buffer: true, process: true, global: true },
            protocolImports: true,
            overrides: { crypto: cryptoBrowserShim },
        }),
    ],
    // Electron renderer runs under `file://` (via loadFile); no base
    // prefix or dev server needed.
    base: './',
});
