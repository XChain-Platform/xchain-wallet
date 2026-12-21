// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The only module script of popup.html and sidepanel.html. Chrome shows the
// toolbar popup once the page's first load finishes, and a module script in
// the page holds that load until it and every module it imports statically
// have run: with main.jsx as the page script, the popup stayed hidden for as
// long as the whole wallet took to compile, which on a busy machine left the
// toolbar icon highlighted with nothing on screen (operator 2026-11-21).
//
// A dynamic import started before the load event still holds it: the build
// turns import('./main.jsx') into a preload that appends a modulepreload link
// for every wallet chunk (about 15 MB unminified) and a stylesheet link for
// every wallet CSS file, and Chrome counts each of those fetches against the
// page's first load. Measured on a loaded machine (issue #135), the popup
// stayed hidden for as long as the whole wallet took to fetch and parse.
//
// So the wallet import starts only after the load event: the page's first
// load is then just this file and the boot screen, Chrome shows the popup at
// its fixed size (popup-size.js) with the logo and progress bar at once, and
// the wallet loads behind it. setTimeout rather than requestAnimationFrame,
// because a hidden document (the popup before Chrome shows it, a background
// tab) runs no frames. A failed import rejects unhandled, which popup-size.js
// turns into the "couldn't start" notice.
//
// The side panel tells the worker it is open before the wallet bundle loads,
// so a reloading panel reconnects quickly and the toolbar icon keeps toggling
// it (popup/sidePanelPresence.js).
if (globalThis.location?.pathname?.endsWith('/sidepanel.html')) {
    import('./sidePanelPresence.js').then((m) => m.holdSidePanelPresence(), () => {});
}

// Wake a stopped worker with the read-only session read the wallet sends first,
// so the worker's start overlaps the wallet bundle load instead of following it.
function wakeWorker() {
    const runtime = globalThis.chrome?.runtime;
    if (typeof runtime?.sendMessage !== 'function') return;
    try {
        runtime.sendMessage({ type: 'session.status' }, () => { void runtime.lastError; });
    } catch {
        // An invalidated extension context; the wallet reports it on its own read.
    }
}

function loadWallet() {
    wakeWorker();
    import('./main.jsx');
}

if (document.readyState === 'complete') {
    loadWallet();
} else {
    window.addEventListener('load', () => { setTimeout(loadWallet, 0); }, { once: true });
}
