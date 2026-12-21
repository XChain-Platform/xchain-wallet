// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The toolbar popup must appear at once (issue #135).
//
// Chrome shows an action popup only after the popup document's first load
// stops. Every script and stylesheet fetch started before the load event
// counts against that load, so the popup's first load must be the boot
// screen alone: the logo and progress bar drawn by popup.html itself, and
// the wallet bundle requested only after the load event. Before this guard,
// src/popup/boot.js started the wallet import at module evaluation, the
// build turned it into modulepreload and stylesheet links for every wallet
// chunk, and the popup stayed hidden for as long as about 15 MB of script
// took to fetch and parse (up to 10 s on a busy machine).
//
// Source half always runs. Built half runs when packages/extension/dist
// exists (the extension build), so the smoke stays runnable without a build.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ext = join(here, '..', '..', '..', 'packages', 'extension');

function bodyOf(html) {
    const match = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html);
    assert.ok(match, 'popup.html has a body');
    return match[1];
}

// The boot screen is static markup inside the app root, ahead of any script
// in the body, so it paints before a single script runs.
function assertBootScreen(html, where) {
    const body = bodyOf(html);
    const root = body.indexOf('id="xchain-popup-root"');
    const boot = body.indexOf('class="xc-boot"');
    const logo = body.search(/<img[^>]+src="data:image\/png;base64,/);
    const bar = body.indexOf('role="progressbar"');
    const firstScript = body.search(/<script\b/i);
    assert.ok(root !== -1, `${where}: #xchain-popup-root is in the body`);
    assert.ok(boot > root, `${where}: the boot screen sits inside the app root`);
    assert.ok(logo > boot, `${where}: the boot screen carries the inline logo`);
    assert.ok(bar > logo, `${where}: the boot screen carries the progress bar`);
    assert.match(body, /class="xc-boot" role="status" aria-label="Opening your wallet"/,
        `${where}: the boot screen is a named status`);
    if (firstScript !== -1) {
        assert.ok(firstScript > bar, `${where}: the boot screen comes before any script in the body`);
    }
    assert.match(html, /\.xc-boot\s*\{[^}]*position:\s*fixed/, `${where}: the boot screen styles are inline`);
}

// Every script is either a module (deferred, so it never blocks the parser
// or first paint) or one of the two tiny classic startup scripts.
function assertScriptsNonBlocking(html, where) {
    const scripts = [...html.matchAll(/<script\b([^>]*)>/gi)].map((m) => m[1]);
    assert.ok(scripts.length > 0, `${where}: popup.html has a script`);
    for (const attrs of scripts) {
        const isModule = /\btype="module"/.test(attrs);
        const isDefer = /\bdefer\b/.test(attrs);
        const isStartup = /\bsrc="\/(?:theme-init|popup-size)\.js"/.test(attrs);
        assert.ok(isModule || isDefer || isStartup,
            `${where}: script <script${attrs}> must be a module, deferred, or a startup script`);
    }
}

// --- Source -----------------------------------------------------------------

const popupHtml = readFileSync(join(ext, 'popup.html'), 'utf8');
assertBootScreen(popupHtml, 'popup.html');
assertScriptsNonBlocking(popupHtml, 'popup.html');

const bootJs = readFileSync(join(ext, 'src', 'popup', 'boot.js'), 'utf8')
    .replace(/^\s*\/\/.*$/gm, '');
assert.ok(!/^import\(\s*'\.\/main\.jsx'\s*\)/m.test(bootJs),
    'boot.js must not import the wallet at module evaluation');
assert.match(bootJs, /function loadWallet\(\)\s*\{\s*wakeWorker\(\);\s*import\('\.\/main\.jsx'\);\s*\}/,
    'boot.js wakes the worker and imports the wallet only from loadWallet()');
assert.ok(!/^wakeWorker\(\)/m.test(bootJs), 'boot.js must not wake the worker at module evaluation');
assert.match(bootJs, /document\.readyState === 'complete'/,
    'boot.js loads the wallet at once when the load event has passed');
assert.match(bootJs, /addEventListener\('load',\s*\(\)\s*=>\s*\{\s*setTimeout\(loadWallet,\s*0\);\s*\},\s*\{\s*once:\s*true\s*\}\)/,
    'boot.js starts the wallet import after the load event, on a timer (no rAF)');

// --- Built ------------------------------------------------------------------

const dist = join(ext, 'dist');
const builtHtmlPath = join(dist, 'popup.html');
let builtChecked = false;
if (existsSync(builtHtmlPath)) {
    const built = readFileSync(builtHtmlPath, 'utf8');
    assertBootScreen(built, 'dist/popup.html');
    assertScriptsNonBlocking(built, 'dist/popup.html');

    // Nothing the HTML itself fetches may be wallet-sized: no modulepreload
    // of a wallet chunk and no large stylesheet ahead of the load event.
    const links = [...built.matchAll(/<link\b([^>]*)>/gi)].map((m) => m[1]);
    for (const attrs of links) {
        const href = /\bhref="\/([^"]+)"/.exec(attrs)?.[1];
        if (!href) continue;
        const size = statSync(join(dist, href)).size;
        assert.ok(size < 64 * 1024,
            `dist/popup.html: <link${attrs}> fetches ${size} bytes before the load event (limit 64 KiB)`);
    }
    const moduleSrcs = [...built.matchAll(/<script\b[^>]*\bsrc="\/([^"]+)"[^>]*>/gi)].map((m) => m[1]);
    for (const src of moduleSrcs) {
        const size = statSync(join(dist, src)).size;
        assert.ok(size < 64 * 1024,
            `dist/popup.html: script ${src} is ${size} bytes; the popup's first load must stay small`);
    }

    // The built boot chunk keeps the wallet preload inside loadWallet(),
    // reached only from the load listener.
    const bootChunkName = readdirSync(join(dist, 'chunks')).find((name) => /^boot-.*\.js$/.test(name));
    assert.ok(bootChunkName, 'dist/chunks has the boot chunk');
    assert.ok(moduleSrcs.includes(`chunks/${bootChunkName}`), 'dist/popup.html loads the boot chunk');
    const bootChunk = readFileSync(join(dist, 'chunks', bootChunkName), 'utf8');
    const walletImport = /import\("\.\/main-[^"]+\.js"\)/.exec(bootChunk);
    assert.ok(walletImport, 'the boot chunk imports the wallet main chunk');
    const loadWalletAt = bootChunk.indexOf('function loadWallet()');
    const loadWalletEnd = bootChunk.indexOf('\n}', loadWalletAt);
    assert.ok(loadWalletAt !== -1 && walletImport.index > loadWalletAt && walletImport.index < loadWalletEnd,
        'the built wallet import sits inside loadWallet()');
    const wakeCall = bootChunk.indexOf('wakeWorker();', loadWalletAt);
    assert.ok(wakeCall > loadWalletAt && wakeCall < walletImport.index,
        'the built boot chunk wakes the worker inside loadWallet(), ahead of the wallet import');
    assert.match(bootChunk, /addEventListener\("load",/, 'the built boot chunk waits for the load event');
    builtChecked = true;
}

console.log(`OK: popup first paint (boot screen before scripts, wallet import after load${
    builtChecked ? ', built popup checked' : ', no dist so built half skipped'})`);
