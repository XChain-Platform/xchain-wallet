// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Vite build for the MV3 extension shell: §9.5 / §51.
//
// Multi-entry rollup producing four bundles + one HTML asset at the paths
// manifest.json references:
//
//     background.js                       ← src/background.js
//     content/contentScript.js            ← src/content/contentScript.js
//     inject/xchainProvider.js            ← src/inject/xchainProvider.js
//     popup.html + assets/popup-<hash>.js ← popup.html + src/popup/main.jsx
//
// Workspace `@xchain-wallet/core` is split into a shared chunk so the
// entries don't duplicate it. The popup + its React tree are the only
// JSX/ESM-module consumers; background/content/inject stay vanilla ESM.
//
// Static assets handled by custom plugins:
//   - copyManifestPlugin: the canonical `manifest.json` lives at the
//     package root; this plugin copies it verbatim into dist/ on close.
//   - iconResizePlugin:  copies the pre-sized extension icons (icons-src/) into
//     the four PNG sizes the MV3 manifest expects (`icons` + `action.default_icon`).

import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { deterministicCssModuleOrderPlugin } from '../web/cssDeterminism.js';
// The web shell's mechanism, imported rather than reimplemented: a second
// copy of "what does this profile stamp say" is how the two shells would
// come to disagree about what a `store` build even is.
import {
    PROFILE_STAMP_FILE, profileStampFor, resolveBuildProfile,
} from '../web/buildProfile.js';
// Same reasoning, same mechanism: a `store` build carries no regtest full-node
// sidecar. Imported from the web shell rather than copied, so the two shells
// cannot come to disagree about what a `store` build contains.
import { regtestSidecarPlugin } from '../web/regtestSidecar.js';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { EXTENSION_ICON_SIZES, EXTENSION_ICON_SOURCE_DIR } from './iconConfig.js';
import { serviceWorkerStaticImportsPlugin } from './serviceWorkerStaticImports.js';
import { bundleGuardPlugin } from './bundleGuard.js';

// Absolute paths for our workspace-local Node shims that xchain-sdk
// pulls in at module load. Vite resolves these via resolve.alias below.
const wsBrowserShim = fileURLToPath(
    new URL('../core/src/shims/ws-browser.js', import.meta.url),
);
const httpBrowserShim = fileURLToPath(
    new URL('../core/src/shims/http-browser.js', import.meta.url),
);
const replBrowserShim = fileURLToPath(
    new URL('../core/src/shims/repl-browser.js', import.meta.url),
);
const zlibBrowserShim = fileURLToPath(
    new URL('../core/src/shims/zlib-browser.js', import.meta.url),
);
// Supply the Ed25519 createPublicKey and verify that crypto-browserify lacks.
const cryptoBrowserShim = fileURLToPath(
    new URL('../core/src/shims/crypto-browser.js', import.meta.url),
);
const startupThemeUrl = new URL('../web/public/theme-init.js', import.meta.url);

/**
 * Which build this run is. `scripts/build.mjs` runs the default `all` build,
 * then a `worker` build of the service worker alone over the same dist/,
 * replacing background.js with a self-contained file. Chrome refuses
 * `import()` on ServiceWorkerGlobalScope, so the worker cannot share the
 * lazily loaded chunks the pages use.
 */
const BUILD_PASS = process.env.XCHAIN_EXTENSION_PASS || 'all';
const WORKER_ENTRY = 'background.js';

const PRELOAD_HELPER_ID = '\0vite/preload-helper.js';
const CORE_ENTRY_SUFFIX = '/packages/core/src/index.js';

/**
 * The chunks the object form `{ core: ['@xchain-wallet/core'] }` made, plus
 * one: Vite's dynamic-import helper gets a chunk of its own. The object form
 * pulled the helper into core (core's own dynamic imports use it), so
 * src/popup/boot.js, which loads the wallet with one dynamic import, made the
 * popup's first load wait for the whole 2.8 MB core chunk.
 *
 * Core keeps exactly the object form's members: the core entry and every
 * module it reaches by static import, except modules already given a chunk.
 */
function coreManualChunks(id, { getModuleIds, getModuleInfo }) {
    if (id === PRELOAD_HELPER_ID) return 'preload-helper';
    if (!coreManualChunks.members) {
        const members = new Set();
        const entry = [...getModuleIds()].find((moduleId) => moduleId.endsWith(CORE_ENTRY_SUFFIX));
        const queue = entry ? [entry] : [];
        while (queue.length) {
            const next = queue.pop();
            if (members.has(next) || next === PRELOAD_HELPER_ID) continue;
            members.add(next);
            for (const dep of getModuleInfo(next)?.importedIds || []) queue.push(dep);
        }
        coreManualChunks.members = members;
    }
    return coreManualChunks.members.has(id) ? 'core' : undefined;
}
// Toolbar popup only: sizes the popup and shows a load failure before the
// module bundle runs. See the header of popup-size.js.
const popupSizeUrl = new URL('./popup-size.js', import.meta.url);

const STARTUP_SCRIPTS = [
    { fileName: 'theme-init.js', url: startupThemeUrl },
    { fileName: 'popup-size.js', url: popupSizeUrl },
];

/**
 * True when Vite is transforming popup.html (the toolbar popup and its
 * full-tab view), and false for the side panel and the approval window.
 *
 * @param {{ filename?: string, path?: string } | undefined} ctx
 */
export function isPopupHtml(ctx) {
    const name = ctx?.filename || ctx?.path || '';
    return /(^|[\\/])popup\.html$/.test(name);
}

/**
 * Install the shared parser-blocking theme bootstrap on every extension page.
 * The inline background rules cover the interval before the module bundle and
 * tokens load, while the external script remains compatible with MV3 CSP.
 * popup.html also gets popup-size.js right after it; theme-init.js stays the
 * file the web shell ships, untouched.
 */
function startupThemePlugin() {
    return {
        name: 'xchain-startup-theme',
        async buildStart() {
            for (const { fileName, url } of STARTUP_SCRIPTS) {
                this.emitFile({
                    type: 'asset',
                    fileName,
                    source: await readFile(url, 'utf8'),
                });
            }
        },
        configureServer(server) {
            for (const { fileName, url } of STARTUP_SCRIPTS) {
                server.middlewares.use(`/${fileName}`, async (_request, response, next) => {
                    try {
                        response.statusCode = 200;
                        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
                        response.end(await readFile(url, 'utf8'));
                    } catch {
                        next();
                    }
                });
            }
        },
        transformIndexHtml: {
            order: 'pre',
            handler(_html, ctx) {
                const popupTags = isPopupHtml(ctx)
                    ? [{
                        tag: 'script',
                        attrs: { src: '/popup-size.js' },
                        injectTo: 'head-prepend',
                    }]
                    : [];
                return [
                    {
                        tag: 'style',
                        children: `html, body { background: #FFFFFF; }
@media (prefers-color-scheme: dark) {
    html:not([data-xc-theme="light"]),
    html:not([data-xc-theme="light"]) body { background: #0B0F17; }
}
html[data-xc-theme="dark"], html[data-xc-theme="dark"] body { background: #0B0F17; }
html[data-xc-theme="light"], html[data-xc-theme="light"] body { background: #FFFFFF; }`,
                        injectTo: 'head-prepend',
                    },
                    {
                        tag: 'script',
                        attrs: { src: '/theme-init.js' },
                        injectTo: 'head-prepend',
                    },
                    ...popupTags,
                ];
            },
        },
    };
}

// (mirrors packages/web/vite.config.js): vite-plugin-node-polyfills
// rewrites Buffer/process/global inside transformed CJS to bare
// `vite-plugin-node-polyfills/shims/*` specifiers, which cannot resolve
// from the `link:`-resolved xchain-sdk directory under pnpm's strict
// layout. Resolve them from THIS package's context instead.
const shimRequire = createRequire(import.meta.url);
const polyfillShimResolver = {
    name: 'xchain-polyfill-shim-resolver',
    enforce: 'pre',
    resolveId(source, importer, options) {
        // The SDK's browser branch in bitcoinjs_compat/internals.js asks for
        // `bitcoinjs-lib/src/cjs/<name>.cjs`, a path bitcoinjs-lib 7 does not
        // export. Left alone it stays a bare specifier in the built chunks, which
        // no extension context can resolve, so the worker never starts. The
        // exported subpath names the same shipped CJS file (the web config
        // aliases it the same way).
        const cjsSubpath = /^bitcoinjs-lib\/src\/cjs\/(bufferutils|types)\.cjs$/.exec(source);
        if (cjsSubpath) {
            return this.resolve(`bitcoinjs-lib/src/${cjsSubpath[1]}`, importer, { ...options, skipSelf: true });
        }
        if (source.startsWith('vite-plugin-node-polyfills/shims/')) {
            return shimRequire.resolve(source);
        }
        // xchain-sdk/src/cli/repl.js carries a top-level `require.main ===
        // module` CLI-entry check that the commonjs transform leaves as a
        // bare `require`, which throws on load in a browser. The wallet
        // never uses the SDK REPL, so route the module to the repl browser
        // shim (startREPL resolves to undefined, which nothing calls).
        if (
            /(^|\/)repl\.js$/.test(source)
            && importer && importer.includes('xchain-sdk')
        ) {
            return replBrowserShim;
        }
        return null;
    },
};

// xchain-sdk's musig2.js does `require('@brandonblack/musig/base_crypto')`;
// resolve the subpath from the SDK's own context (see the web config),
// through node_modules rather than a sibling directory.
const musigBaseCrypto = createRequire(
    createRequire(import.meta.url).resolve('xchain-sdk/package.json'),
).resolve('@brandonblack/musig/base_crypto');

// The SDK's bitcoinjs-lib patch assigns onto `require('uint8array-tools')`,
// and a browser build would hand it the getter-only ESM namespace, so the
// SDK import rejects (see the web config). Pin the CommonJS build, resolved
// from bitcoinjs-lib's own context, so both share one mutable exports object.
const uint8ArrayToolsCjs = createRequire(
    createRequire(createRequire(import.meta.url).resolve('xchain-sdk/package.json')).resolve('bitcoinjs-lib'),
).resolve('uint8array-tools');

/**
 * Emit `build-profile.txt` into the extension bundle.
 *
 * The web shell has done this, for a reason that reads as
 * mobile-specific and is not: `packages/mobile` stages `packages/web/dist`
 * verbatim, so without a stamp travelling INSIDE the bundle there is nothing
 * to stop a `default` build being wrapped in a store artifact and labelled
 * `store` in a signed manifest.
 *
 * The extension shell has the same exposure by a different route. Measured
 * 2026-08-06 against the real v0.336.0 release zip: it carries no stamp, the
 * release workflow sets `XCHAIN_BUILD_PROFILE: store` on the mobile lane and
 * on no other, and the artifact bound for the Chrome Web Store therefore
 * contains the review-hidden DEX surfaces with nothing in it saying so. The
 * upload ceremony could assert nothing about which of the two builds it was
 * submitting, and Chrome assigns a permanent extension ID to whatever is
 * uploaded first.
 *
 * `resolveBuildProfile` THROWS on an unrecognized value rather than falling
 * back, which is the whole point of the shared helper: a typo that silently
 * produced a `default` build for a lane that then labelled it `store` is the
 * failure this mechanism exists to prevent.
 */
function stampBuildProfilePlugin() {
    const profile = resolveBuildProfile();
    return {
        name: 'xchain-stamp-build-profile',
        generateBundle() {
            this.emitFile({
                type: 'asset',
                fileName: PROFILE_STAMP_FILE,
                source: profileStampFor(profile),
            });
        },
    };
}

function copyManifestPlugin() {
    return {
        name: 'xchain-copy-manifest',
        apply: 'build',
        async closeBundle() {
            const manifest = await readFile(
                fileURLToPath(new URL('./manifest.json', import.meta.url)),
                'utf8',
            );
            // Ensure dist/ exists in case rollup tree-shook everything
            // away; the plugin's own output still needs a parent dir.
            await mkdir(
                fileURLToPath(new URL('./dist/', import.meta.url)),
                { recursive: true },
            );
            await writeFile(
                fileURLToPath(new URL('./dist/manifest.json', import.meta.url)),
                manifest,
                'utf8',
            );
        },
    };
}

// Copy the per-chain branding icons the dApp bridge's getSupportedChains
// hands out. Chain descriptors carry a bare filename (e.g.
// `bitcoin-mainnet-icon-20.png`); the bridge resolves it to
// `chrome-extension://<id>/chain-icons/<file>`, so the files must land at
// dist/chain-icons/ AND be listed under manifest web_accessible_resources.
// We copy every small (`*-icon-20.png`) icon so a new chain descriptor
// doesn't need a build change.
/**
 * @param {{ sourceDir: URL, outDir: URL }} opts
 */
function copyChainIconsPlugin({ sourceDir, outDir }) {
    return {
        name: 'xchain-copy-chain-icons',
        apply: 'build',
        async closeBundle() {
            const srcAbs = fileURLToPath(sourceDir);
            const outAbs = fileURLToPath(outDir);
            await mkdir(outAbs, { recursive: true });
            const entries = await readdir(srcAbs);
            const icons = entries.filter((f) => f.endsWith('-icon-20.png'));
            for (const file of icons) {
                await copyFile(
                    fileURLToPath(new URL(file, sourceDir)),
                    fileURLToPath(new URL(file, outDir)),
                );
            }
        },
    };
}

/**
 * @param {{ sourceDir: URL, outDir: URL, sizes: number[] }} opts
 */
function iconResizePlugin({ sourceDir, outDir, sizes }) {
    return {
        name: 'xchain-icon-resize',
        apply: 'build',
        async closeBundle() {
            await mkdir(fileURLToPath(outDir), { recursive: true });
            for (const size of sizes) {
                await copyFile(
                    fileURLToPath(new URL(`./icon-${size}.png`, sourceDir)),
                    fileURLToPath(new URL(`./icon-${size}.png`, outDir)),
                );
            }
        },
    };
}

/**
 * The worker build inlines modules whose styles only the pages use. Those
 * styles land in a stylesheet nothing references, so the build drops it
 * rather than shipping dead weight.
 */
function workerBuildDropsStylesPlugin() {
    return {
        name: 'xchain-worker-build-drops-styles',
        apply: 'build',
        enforce: 'post',
        generateBundle(_options, bundle) {
            if (BUILD_PASS !== 'worker') return;
            for (const [fileName, item] of Object.entries(bundle)) {
                if (item.type === 'asset' && fileName.endsWith('.css')) delete bundle[fileName];
            }
        },
    };
}

/** Rollup inputs for `pass` (see BUILD_PASS). */
function extensionInputs(pass) {
    const worker = {
        background: fileURLToPath(new URL('./src/background.js', import.meta.url)),
    };
    if (pass === 'worker') return worker;
    return {
        ...worker,
        contentScript: fileURLToPath(new URL('./src/content/contentScript.js', import.meta.url)),
        xchainProvider: fileURLToPath(new URL('./src/inject/xchainProvider.js', import.meta.url)),
        popup: fileURLToPath(new URL('./popup.html', import.meta.url)),
        approval: fileURLToPath(new URL('./approval.html', import.meta.url)),
        sidepanel: fileURLToPath(new URL('./sidepanel.html', import.meta.url)),
    };
}

export default defineConfig({
    define: {
        'require.main': 'undefined',
    },
    // Keep MV3-friendly: no eval, no dynamic imports in SW / content / inject,
    // stable output paths that match what manifest.json references.
    //
    // xchain-sdk is CJS and pulls in `ws` + `crypto` + Buffer at module load.
    // `ws` is aliased to our browser shim (packages/core/src/shims/ws-browser.js);
    // `crypto`/`Buffer`/`process`/`stream`/`events` are handled by
    // vite-plugin-node-polyfills. The polyfills add ~20–30 KB to the
    // popup + background chunks: acceptable for a wallet that needs to
    // sign PSBTs. Content + inject scripts don't touch the SDK, so
    // tree-shaking keeps the polyfills out of those bundles.
    resolve: {
        alias: {
            ws: wsBrowserShim,
            // xchain-sdk's encoder.js + explorer.js use `new http.Agent`
            // for connection pooling; browser manages its own pool, so
            // our tiny no-op shim avoids pulling in stream-http (~30 KB).
            http: httpBrowserShim,
            // The same clients pick `require('https').Agent` for
            // https endpoints (every mainnet default); without this alias
            // real-SDK construction throws in the browser and wallet
            // creation never completes.
            https: httpBrowserShim,
            // repl is loaded transitively via xchain-sdk/index.js →
            // src/cli/repl.js. The wallet never calls startREPL, so the
            // shim throws loudly if anything does.
            repl: replBrowserShim,
            // xchain-sdk's carrier verifier inflates a compressed rawData push
            // with zlib.inflateRawSync; unshimmed, the bundle hands it an empty
            // module and every compressed chunk-lane compose reads as tampered.
            zlib: zlibBrowserShim,
            // Point the bare musig subpath at its real file (see note above).
            '@brandonblack/musig/base_crypto': musigBaseCrypto,
            // One writable uint8array-tools for the SDK patch (see note above).
            'uint8array-tools': uint8ArrayToolsCjs,
        },
    },
    build: {
        outDir: 'dist',
        // The worker build replaces background.js inside the first build's dist.
        emptyOutDir: BUILD_PASS !== 'worker',
        target: 'es2022',
        sourcemap: false,
        minify: false,
        // Xchain-sdk is a `link:` dep living outside every
        // node_modules dir, so Rollup's commonjs pass (default include
        // /node_modules/) skipped it and the bundle kept literal require()
        // calls; evaluating those throws in the worker and the extension
        // silently fell back to the dev-mock SDK. Include the SDK explicitly;
        // polyfillShimResolver above resolves the bare shim specifiers the
        // transform surfaces.
        commonjsOptions: {
            include: [/node_modules/, /xchain-sdk/],
            transformMixedEsModules: true,
            // SDK 0.28.2's bitcoinjs-lib 6 fallback names two bip174 v2 internals that
            // bip174 3 does not export. The wallet loads bitcoinjs-lib 7, so that branch
            // never runs; ignoring the ids keeps the resolver from failing the build.
            ignore: ['bip174/src/lib/converter/tools', 'bip174/src/lib/converter/input/witnessUtxo'],
        },
        rollupOptions: {
            input: extensionInputs(BUILD_PASS),
            output: {
                // Fixed output paths so manifest.json's string references
                // survive bundling. The HTML-backed popup entry goes through
                // Vite's HTML pipeline and lands at `dist/popup.html`; its
                // JS chunk is hash-named under `assets/`.
                entryFileNames: (chunk) => {
                    switch (chunk.name) {
                        case 'background':
                            return 'background.js';
                        case 'contentScript':
                            return 'content/contentScript.js';
                        case 'xchainProvider':
                            return 'inject/xchainProvider.js';
                        default:
                            return 'assets/[name]-[hash].js';
                    }
                },
                chunkFileNames: 'chunks/[name]-[hash].js',
                assetFileNames: 'assets/[name]-[hash][extname]',
                // One self-contained file: no chunks to import, lazy or not.
                ...(BUILD_PASS === 'worker' ? { inlineDynamicImports: true } : { manualChunks: coreManualChunks }),
            },
        },
    },
    // manifest.json at the package root is copied via the plugin below.
    publicDir: false,
    plugins: [
        deterministicCssModuleOrderPlugin(),
        // The service worker cannot import() a chunk; bundle the background
        // host's lazy loaders into it statically (see the plugin header).
        serviceWorkerStaticImportsPlugin(),
        workerBuildDropsStylesPlugin(),
        bundleGuardPlugin({ workerEntry: BUILD_PASS === 'worker' ? WORKER_ENTRY : undefined }),
        polyfillShimResolver,
        startupThemePlugin(),
        stampBuildProfilePlugin(),
        regtestSidecarPlugin(resolveBuildProfile()),
        react(),
        nodePolyfills({
            include: ['buffer', 'process', 'crypto', 'events', 'stream', 'util'],
            globals: { Buffer: true, process: true, global: true },
            protocolImports: true,
            overrides: { crypto: cryptoBrowserShim },
        }),
        copyManifestPlugin(),
        copyChainIconsPlugin({
            sourceDir: new URL(
                '../core/src/branding/images/',
                import.meta.url,
            ),
            outDir: new URL('./dist/chain-icons/', import.meta.url),
        }),
        iconResizePlugin({
            sourceDir: new URL(EXTENSION_ICON_SOURCE_DIR, import.meta.url),
            outDir: new URL('./dist/icons/', import.meta.url),
            sizes: EXTENSION_ICON_SIZES,
        }),
    ],
});
