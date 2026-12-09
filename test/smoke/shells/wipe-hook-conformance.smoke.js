// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Per-shell "wipe wallet data" conformance.
//
// Core's `wipeWalletStorage()` clears the two renderer stores itself and
// then hands off to `globalThis.xchainWalletBridge.wipeStorage()` if a
// shell published one. That feature-detect is FAIL-OPEN: a shell that
// keeps its state where the renderer cannot reach it and publishes no hook
// gets a silent, successful-looking no-op. That is precisely how the
// extension shipped a "Forgot password" wipe that erased nothing while the
// vault, the session master key and the CACHED PLAINTEXT PASSWORD all
// stayed in chrome.storage for the rest of the browser session.
//
// This census is the fail-closed half, moved to build time where it costs
// nothing at runtime: every shell that owns out-of-renderer state must
// publish the hook, and every extension page entry must install it. A new
// page entry that forgets is a red test here, not a silent regression.

import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const packages = join(here, '..', '..', '..', 'packages');

// --- 1. core still routes the wipe through the shell hook -------------

const coreWipe = readFileSync(
    join(packages, 'core', 'src', 'shared', 'utils', 'wipeWalletStorage.js'),
    'utf8',
);
assert.ok(
    /bridge\.wipeStorage\(\)/.test(coreWipe),
    'core wipeWalletStorage() still hands off to the shell hook',
);
// Flattened first: the sentence this catches wraps across comment lines,
// so a raw-source regex silently matches nothing and passes forever.
const coreWipeFlat = coreWipe.replace(/\n\s*\*\s?/g, ' ');
assert.ok(
    /their stores having already been cleared above/.test(
        'Web and extension expose no such hook and no-op here, their stores having already been cleared above',
    ),
    'self-check: the flattening probe is looking for a sentence that really existed',
);
assert.ok(
    !/Web and extension expose no such hook/.test(coreWipeFlat),
    'the docstring no longer claims the extension has nothing shell-side to clear',
);

// --- 2. every shell with out-of-renderer state publishes a hook -------

const publishers = [
    ['desktop preload', join(packages, 'desktop', 'preload.cjs'), /wipeStorage\(\)\s*\{/],
    ['native mobile shell', join(packages, 'web', 'src', 'storage', 'backends.js'), /wipeStorage:\s*async/],
    ['extension pages', join(packages, 'extension', 'src', 'storage', 'wipeHook.js'), /wipeStorage:\s*async/],
];
for (const [label, file, needle] of publishers) {
    const src = readFileSync(file, 'utf8');
    assert.ok(needle.test(src), `${label} publishes xchainWalletBridge.wipeStorage`);
    assert.ok(
        /xchainWalletBridge/.test(src),
        `${label} publishes it on the bridge core feature-detects`,
    );
}

// The extension's hook is argument-free, the same un-aimable contract
// test/integration/shells/desktop-preload-contract.test.js pins for
// desktop: the page says "wipe", the worker decides what that means.
const extHook = readFileSync(
    join(packages, 'extension', 'src', 'storage', 'wipeHook.js'),
    'utf8',
);
assert.ok(
    /wipeStorage:\s*async\s*\(\)\s*=>/.test(extHook),
    'the extension wipe hook takes no arguments',
);

// --- 3. every extension page entry installs it ------------------------
//
// Driven off the shipped HTML entries rather than a hand-list, so a new
// page cannot be added without either installing the hook or reddening
// this smoke.

const extension = join(packages, 'extension');
const htmlEntries = readdirSync(extension).filter((f) => f.endsWith('.html'));
assert.ok(htmlEntries.length >= 3, 'found the extension HTML page entries to check');

const missing = [];
const checked = [];
for (const html of htmlEntries) {
    const src = readFileSync(join(extension, html), 'utf8');
    const m = src.match(/<script[^>]*type="module"[^>]*src="\.\/([^"]+)"/);
    assert.ok(m, `${html} declares a module entry script`);
    const entry = join(extension, m[1]);
    let entrySrc = readFileSync(entry, 'utf8');
    let label = `${html} -> ${m[1]}`;
    // A boot entry (src/popup/boot.js) loads the app with one dynamic
    // import so the page's first load stays small; follow that one hop.
    const boot = entrySrc.match(/^\s*import\('\.\/([^']+)'\);$/m);
    if (boot && !/installExtensionWipeHook\(\)/.test(entrySrc)) {
        const next = join(dirname(entry), boot[1]);
        entrySrc = readFileSync(next, 'utf8');
        label += ` -> ${boot[1]}`;
    }
    checked.push(label);
    if (!/installExtensionWipeHook\(\)/.test(entrySrc)) missing.push(label);
}
assert.equal(
    missing.join(', '),
    '',
    `every extension page entry must call installExtensionWipeHook(); missing in: ${missing.join(', ')}`,
);
assert.ok(checked.length > 0, 'the page-entry census ran over at least one entry');

// --- 4. the worker owns the clear, and tears the host down ------------

const wipeModule = readFileSync(
    join(extension, 'src', 'background', 'wipeExtensionStorage.js'),
    'utf8',
);
for (const key of [
    'xchain-wallet:vault',
    'xchain-wallet:vault-meta',
    'xchain:unlockThrottle',
]) {
    assert.ok(wipeModule.includes(`'${key}'`), `the wipe clears ${key}`);
}
// The pruned-wallet ledger is one key per walletId, so it is swept by prefix,
// and a worker or page that never built a queue store has no seal to erase it.
assert.ok(
    /WALLET_LOCAL_KEY_PREFIXES\s*=\s*Object\.freeze\(\[\s*BROADCAST_QUEUE_PRUNED_PREFIX\b/.test(wipeModule),
    'the extension wipe sweeps the pruned-wallet ledger prefix',
);
assert.ok(
    /sweepLocalStoragePrefix\(BROADCAST_QUEUE_PRUNED_PREFIX\)/.test(coreWipe),
    'core\'s renderer wipe sweeps the pruned-wallet ledger prefix',
);
for (const [record, clearCall] of [
    ['panic freeze', 'clearPanicModeState()'],
    ['duress password', 'clearDuressPassphrase()'],
]) {
    assert.ok(
        coreWipe.includes(clearCall),
        `core's renderer wipe clears the ${record} after the shell wipe succeeds`,
    );
}
assert.ok(
    /session\.clear\(\)/.test(wipeModule),
    'the wipe clears chrome.storage.session wholesale (master key + cached password)',
);
assert.ok(
    /isTrustedExtensionSender/.test(wipeModule),
    'the wipe message is gated: a web origin cannot erase a wallet',
);

const background = readFileSync(join(extension, 'src', 'background.js'), 'utf8');
assert.ok(
    /attachWipeStorageListener\(\{\s*beforeWipe:\s*\(\)\s*=>\s*sealBroadcastQueues\(\),\s*onWiped:\s*(?:async\s*)?\(\)\s*=>\s*\{\s*(?:await\s+)?tearDownHost\(\);\s*clearErasedWalletRuntimeState\(\);\s*renewBroadcastQueueStore\(\);(?:\s*void surfaceStateEvents\.publish\('session', \{ state: 'no-wallet' \}\);)?\s*\},?\s*\}\)/.test(background),
    'background.js seals the broadcast queue before the wipe, then tears the host down and starts a fresh queue store',
);
assert.ok(
    /clearUserAddedChains\(chainRegistry\)/.test(background)
        && /applyEndpointOverridesFromSettings\(\{\}\)/.test(background),
    'background.js clears erased-wallet chain and endpoint state after the wipe',
);
// The live host and every host a lock tore down share one store, so sealing
// it reaches them all; a per-host seal would miss a torn-down host's late write.
assert.ok(
    /sealBroadcastQueueStore\(broadcastQueueStore\)/.test(background)
        && /createBackgroundHost\(\{[\s\S]*?\bbroadcastQueueStore,[\s\S]*?\}\);/.test(background),
    'background.js hands every host one queue store and seals that store, not only the live host',
);

// --- 5. every key the worker persists itself is on the wipe list -------

// The watcher keys are named once, in the wipe module, and background.js
// imports them; a key the worker writes under any other name survives a wipe.
const wipeImport = background.match(/import\s*\{([^}]*)\}\s*from\s*'\.\/background\/wipeExtensionStorage\.js'/);
const importedKeys = new Set((wipeImport ? wipeImport[1] : '').split(',').map((s) => s.trim()).filter(Boolean));
const watcherList = wipeModule.match(/WATCHER_STATE_LOCAL_KEYS\s*=\s*Object\.freeze\(\[([^\]]*)\]/);
const watcherListed = new Set((watcherList ? watcherList[1] : '').split(',').map((s) => s.trim()).filter(Boolean));
const KEPT_LOCAL_KEYS = new Set(["'xchain.layoutMode'"]);
const workerKeyRefs = [
    ...background.matchAll(/chrome\.storage\.local\.(?:get|set)\(\s*(?:\{\s*\[?\s*)?([^\s,:)\]}]+)/g),
    ...background.matchAll(/createRestartStringSetStorage\(\s*([^\s,)]+)/g),
].map((m) => m[1]);
assert.ok(workerKeyRefs.length >= 5, `the worker key census found its watcher writers (${workerKeyRefs.length})`);
const unwiped = [...new Set(workerKeyRefs)].filter((ref) => !KEPT_LOCAL_KEYS.has(ref)
    && !(importedKeys.has(ref) && watcherListed.has(ref)));
assert.equal(
    unwiped.join(', '),
    '',
    `every chrome.storage.local key background.js writes is on the wipe list; missing: ${unwiped.join(', ')}`,
);
assert.ok(
    /WALLET_LOCAL_KEYS\s*=\s*Object\.freeze\(\[[^\]]*\.\.\.WATCHER_STATE_LOCAL_KEYS/.test(wipeModule),
    'the extension wipe list carries the watcher state keys',
);

console.log(
    `OK: wipe-hook conformance smoke (core still routes through xchainWalletBridge.wipeStorage; desktop preload, native mobile shell and the extension all publish one; ${checked.length} extension page entries install it (${checked.join(', ')}); the worker-side clear covers the vault, meta, throttle and the whole session store, is sender-gated, seals the broadcast queue before the clear, and tears the host down)`,
);
