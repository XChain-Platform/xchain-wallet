// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The startup trim (first-paint modules off the core barrels, the palette,
// help and variant badge and the header chain filter loaded on demand)
// measured 765,361 bytes of JavaScript and 92,488 bytes of CSS, so both
// ceilings are back at their long-standing values. The English dictionary
// has since grown from 66,604 to 191,859 source bytes as screen copy moved
// into it; with the action catalogue loading beside the Actions menu and the
// signed chain-registry sync after first paint, the entry measured 865,629
// bytes of JavaScript, and later screens grew it to 868,224 beside 85,584
// bytes of CSS. Splitting the dictionary by namespace, so first paint carries
// only the startup copy and each later screen brings its own, brings the
// entry to 711,797 bytes of JavaScript. Deferring the complete web messaging
// facade, native-only KDF setup, deep-link parser, lock-screen crypto helpers
// and the first-paint UI subset brings the entry to 783,233 bytes of
// JavaScript. Keeping the duress check static and its SHA-256 compression
// local to that security path leaves the current entry at 829,728 bytes.
export const WEB_INITIAL_JS_SIZE_LIMIT = 900_000;
export const WEB_INITIAL_CSS_SIZE_LIMIT = 100_000;

function sourceBytes(source) {
    return typeof source === 'string' ? Buffer.byteLength(source) : source.byteLength;
}

/** Measure only assets fetched through the entry's static import graph. */
export function initialBundleSizes(bundle, entryName = 'index') {
    const entry = Object.values(bundle).find((output) => (
        output.type === 'chunk'
        && output.isEntry
        && output.name === entryName
    ));
    if (!entry) throw new Error(`web entry chunk ${JSON.stringify(entryName)} was not emitted`);

    const chunkFiles = new Set();
    const cssFiles = new Set();
    const visit = (chunk) => {
        if (chunkFiles.has(chunk.fileName)) return;
        chunkFiles.add(chunk.fileName);
        for (const fileName of chunk.viteMetadata?.importedCss ?? []) cssFiles.add(fileName);
        for (const fileName of chunk.imports) {
            const dependency = bundle[fileName];
            if (dependency?.type === 'chunk') visit(dependency);
        }
    };
    visit(entry);

    const jsBytes = [...chunkFiles].reduce(
        (total, fileName) => total + Buffer.byteLength(bundle[fileName].code),
        0,
    );
    const cssBytes = [...cssFiles].reduce((total, fileName) => {
        const asset = bundle[fileName];
        if (asset?.type !== 'asset') {
            throw new Error(`initial CSS asset ${JSON.stringify(fileName)} was not emitted`);
        }
        return total + sourceBytes(asset.source);
    }, 0);

    return { jsBytes, cssBytes };
}
