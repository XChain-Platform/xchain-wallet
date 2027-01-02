// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Web SPA entry. Vite serves this from `/src/main.jsx`, referenced by
// the root `index.html`. Imports tokens.css once at the entry so the
// design-token custom properties install on `:root` for every route.

import './bootCsp.js';
import { createRoot } from 'react-dom/client';
import { defaultRegistry } from '../../core/src/registry/index.js';
import { enableLocaleChunkRetry } from '../../core/src/i18n/index.js';
import { logConsole } from '@xchain-wallet/core/shared/utils/logConsole.js';
import '@xchain-wallet/core/ui/tokens.css';
import { App } from './App.jsx';
import {
    checkWebViewFloor,
    floorFailureMessage,
    floorStaleMessage,
} from './platform/webviewFloor.js';
import { BROKEN_SHELL_MESSAGE, hasNativeVault, nativeShellIsBroken } from './storage/nativeVault.js';
import { installKeyboardViewport } from './platform/keyboardViewport.js';
import { installShellErrorCapture } from './errorCapture.js';
import { deferNonCriticalWork } from './deferNonCriticalWork.js';
import { hideNativeSplash, NativeShellReady } from './platform/nativeShellReady.jsx';
import { installNativeFontScale } from './platform/nativeFontScale.js';
import { installNativeFold } from './platform/nativeFold.js';
import { chunkFailureClaimed, noteChunkFailure, recoverFailedChunk } from './chunkRecovery.js';
import { importDevLocaleChunk } from './localeChunkRetry.js';
import { startTokenIcons } from '@xchain-wallet/core/shared/tokenIcons.js';
import { sendMessage } from './messagingTransport.js';

logConsole.attach();

// Register the crash hook before anything else can throw.
installShellErrorCapture();
installNativeFontScale();
installNativeFold();

// The dev server's chunks carry no integrity pin, so a failed locale chunk is
// retried in the page under a fresh URL. A built page pins each chunk by its
// exact URL, so it never registers this and recovers a locale chunk through
// the pinned check in the preload handler below.
if (import.meta.env.DEV) enableLocaleChunkRetry(importDevLocaleChunk);

// Install before React mounts so every mobile KDF entry uses the native
// provider, including callers that do not request session status first. A
// browser has no provider to install, so it does not load the KDF module here.
if (hasNativeVault()) {
    try {
        const { installNativeKdfProvider } = await import('./storage/nativeKdfProvider.js');
        installNativeKdfProvider();
    } catch { /* core retains its JS fallback */ }
}

// §9.7 / G007: refresh chain descriptors from the hub's signed public
// registry snapshot after the first screen paints. The signature must verify
// against the pinned federation key or nothing changes, and any failure
// leaves the bundled descriptors serving. The sync module and its Ed25519
// verifier load here rather than with the first screen; a failed chunk load
// is one more failure that leaves the bundled descriptors serving.
function syncChainRegistry() {
    import('../../core/src/registry/remote.js')
        .then(({ syncChainRegistryFromHub }) => syncChainRegistryFromHub({ registry: defaultRegistry() }))
        .then((r) => {
            if (!r.ok) console.info('web: chain-registry sync skipped:', r.reason);
        })
        .catch(() => { /* soft enhancement; bundled descriptors keep serving */ });
}

// §47.1 / G143: register this origin as a handler for `xchain:` URIs so
// the OS / browser can open the web wallet when the user clicks an
// `xchain:` link. Browsers expose this via `navigator.registerProtocolHandler`.
// The user is prompted once on first call. Only effective on https:
// origins (and localhost during dev); browsers silently ignore the call
// otherwise. We swallow exceptions so a stricter browser policy doesn't
// crash the SPA at boot.
try {
    if (typeof navigator?.registerProtocolHandler === 'function') {
        const target = `${location.origin}/?uri=%s`;
        // `web+xchain` is always safelisted by browsers per the
        // registerProtocolHandler spec.
        navigator.registerProtocolHandler('web+xchain', target);
        // Some browsers also accept the bare `xchain` scheme; others reject
        // it as not in the safelist. Try and ignore the resulting throw.
        try {
            navigator.registerProtocolHandler('xchain', target);
        } catch { /* not safelisted in this browser; web+xchain still works */ }
    }
} catch { /* registration is a soft enhancement; never block app boot */ }

try { installKeyboardViewport(); } catch { /* layout aid only; never block app boot */ }

const container = document.getElementById('xchain-web-root');
if (!container) {
    throw new Error('web: #xchain-web-root missing. Check index.html.');
}

// The capability floor, checked BEFORE React mounts.
//
// Before, not after, and not inside a component: everything the app does
// from its first render - reading the vault, deriving a key, drawing an
// unlock screen - assumes a secure context, crypto.getRandomValues and
// IndexedDB are there. An engine missing one of them does not fail cleanly at
// the point of use; it gets far enough to ask for a password and then breaks
// somewhere the user reads as "my wallet is gone". This is the only screen
// such a device should see, and it is deliberately plain HTML: the failure
// might be in the very primitives
// the app needs to render anything richer.
/** The one screen a device that must not open the wallet ever sees. */
function renderBlockingPanel(heading, message) {
    container.textContent = '';
    const panel = document.createElement('div');
    panel.setAttribute('role', 'alert');
    panel.style.cssText = 'max-width:42rem;margin:3rem auto;padding:1.5rem;'
        + 'font:16px/1.6 system-ui,sans-serif';
    const title = document.createElement('h1');
    title.textContent = heading;
    title.style.cssText = 'font-size:1.25rem;margin:0 0 1rem';
    const body = document.createElement('p');
    body.textContent = message;
    panel.append(title, body);
    container.append(panel);
}

let preloadRecoveryRunning = false;

/**
 * End a recovery that found no loadable chunk. A route screen that claimed
 * the failure already shows its in-app card, so only an unclaimed failure
 * replaces the app with the full-page load error.
 */
async function finishFailedRecovery(failure) {
    if (await chunkFailureClaimed(failure)) {
        preloadRecoveryRunning = false;
        return;
    }
    renderBlockingPanel(
        'XChain Wallet could not finish loading',
        'Part of the wallet did not load. Reload the page to try again.',
    );
    hideNativeSplash();
}

// Vite emits this event when a lazy chunk or one of its preload dependencies
// fails. A brief host-side rate limit should not immediately strand the app on
// an error screen: verify the failed asset without executing it, then restart
// boot so the browser imports JavaScript through the page's pinned URL.
window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    const failure = noteChunkFailure(event.payload);
    if (preloadRecoveryRunning) return;
    preloadRecoveryRunning = true;
    recoverFailedChunk(event.payload).catch(() => finishFailedRecovery(failure));
});

// A NATIVE shell whose vault plugin never registered.
//
// Checked beside the capability floor and for the same reason, but it is a
// different failure: the engine is fine, the BUILD is broken. Without this the
// app boots happily and stores the only copy of the vault in WebView storage,
// which the OS may reclaim and the user may clear from Settings - on a build
// whose backup posture (`allowBackup=false`, the iOS backup exclusion)
// guarantees there is no second copy anywhere. It works perfectly right up to
// the moment the wallet is gone, so it must not be allowed to work at all.
// In a browser this is false and nothing changes.
const floor = checkWebViewFloor();

// public/boot-check.js already refused this engine and drew the panel: same
// verdict, from the tier that runs BEFORE this bundle is parsed (the tier
// that exists because an engine too old for `type="module"` never runs a line
// of this file). Nothing to do here but leave its panel alone.
if (globalThis.__xchainBootFloor?.blocked) {
    console.warn('web: boot floor refused this engine before the bundle loaded');
    hideNativeSplash();
} else if (nativeShellIsBroken()) {
    renderBlockingPanel('XChain Wallet cannot open on this device', BROKEN_SHELL_MESSAGE);
    hideNativeSplash();
} else if (!floor.usable) {
    renderBlockingPanel(
        'This device cannot run XChain Wallet safely',
        floorFailureMessage(floor),
    );
    hideNativeSplash();
} else {
    if (floor.stale) {
        // Advice, not a gate. Logged rather than modal: the wallet works, and
        // the direct-APK audience includes de-Googled ROMs where the engine
        // ships with the OS and "just update it" is not one tap.
        console.warn(`[web] ${floorStaleMessage(floor)}`);
    }
    // The dev server's mock venue has no explorer to read icons from.
    if (import.meta.env.PROD || import.meta.env.VITE_XCHAIN_REAL_SDK === '1') startTokenIcons(sendMessage);
    createRoot(container).render(<><App /><NativeShellReady /></>);
    deferNonCriticalWork(syncChainRegistry);
}
