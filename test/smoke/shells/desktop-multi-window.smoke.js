// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// §24.6 / G057 smoke: desktop multi-window support.
//
// Asserts (static-source level; Electron isn't booted in smokes):
//   1. packages/desktop/main/index.js no longer holds a singleton
//      `mainWindow`; instead a `windows` Set tracks every open
//      BrowserWindow, and `liveWindows()` filters out destroyed ones.
//   2. `createWindow()` factory replaces `createMainWindow`. Each call
//      registers itself with the `windows` Set and unregisters on
//      `closed`. Show on `ready-to-show`.
//   3. `buildApplicationMenu()` wires `File → New Window` with
//      CmdOrCtrl+Shift+N → `openWindowAfterIdleCheck()` so the user can open
//      additional windows without restarting the app.
//   4. Deep-link forwarder targets the focused window (or last-created
//      fallback) instead of a singleton; updater events broadcast to
//      every live window.
//   5. Closing the last window ends the app, dock activation reveals a window
//      that is not visible, and showing one goes through the idle auto-lock gate.
//   6. Successful session and wallet-selection changes notify sibling
//      renderers, and normal window bounds survive close and reopen.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const mainPath = join(wsRoot, 'packages', 'desktop', 'main', 'index.js');
const preloadPath = join(wsRoot, 'packages', 'desktop', 'preload.cjs');
const rendererPath = join(wsRoot, 'packages', 'desktop', 'renderer', 'App.jsx');
assert.ok(existsSync(mainPath), 'packages/desktop/main/index.js exists');

const src = readFileSync(mainPath, 'utf8');
const preload = readFileSync(preloadPath, 'utf8');
const renderer = readFileSync(rendererPath, 'utf8');

// --- 1. windows Set replaces singleton ----------------------------------

assert.ok(/const windows = .*new Set\(\)/.test(src),
    'windows Set tracks every open BrowserWindow');
assert.ok(/function liveWindows\(\)\s*\{[\s\S]*?\.filter\(\(w\)\s*=>\s*!w\.isDestroyed\(\)\)/.test(src),
    'liveWindows() filters out destroyed windows');
assert.ok(!/^let mainWindow\b/m.test(src),
    'no top-level singleton mainWindow remains');

// --- 2. createWindow factory --------------------------------------------

assert.ok(/function createWindow\([^)]*\)\s*\{[\s\S]*?new BrowserWindow/.test(src),
    'createWindow() factory creates fresh BrowserWindow instances');
assert.ok(/windows\.add\(win\)/.test(src),
    'createWindow registers the new window with the windows Set');
assert.ok(/win\.on\('closed',\s*\(\)\s*=>\s*\{\s*windows\.delete\(win\)/.test(src),
    'window unregisters from the Set on closed');
assert.ok(/win\.once\('ready-to-show',[\s\S]*?showWindow\(win\)/.test(src),
    'each window shows itself on ready-to-show');
assert.ok(/return win;/.test(src),
    'createWindow returns the new window so callers can pin behaviour');

// --- 3. Application menu with File → New Window -------------------------

assert.ok(/function buildApplicationMenu\(\)/.test(src),
    'buildApplicationMenu() exists');
assert.ok(/Menu\.setApplicationMenu\(Menu\.buildFromTemplate\(template\)\)/.test(src),
    'application menu is installed from the template');
assert.ok(/label:\s*'New Window',\s*accelerator:\s*'CmdOrCtrl\+Shift\+N',\s*click:\s*\(\)\s*=>\s*\{\s*void openWindowAfterIdleCheck\(\);\s*\}/.test(src),
    'File → New Window (Cmd/Ctrl+Shift+N) opens through the idle-check helper');
// macOS-aware app-name submenu shape.
assert.ok(/process\.platform === 'darwin'/.test(src),
    'menu template branches on macOS for the app-name submenu');

// --- 4. Deep-link + updater multi-window routing ------------------------

assert.ok(/function forwardDeepLink\(event\)\s*\{[\s\S]*?pickDeepLinkTarget\(live,\s*BrowserWindow\.getFocusedWindow\(\),\s*\(w\) => detachedWindows\.has\(w\)\)/.test(src),
    'forwardDeepLink targets the focused window that is not detached (pickDeepLinkTarget)');
assert.ok(/if \(opts\.initialView \|\| opts\.initialContext\) detachedWindows\.add\(win\)/.test(src),
    'createWindow marks a window opened on a pinned view as detached');
assert.ok(/function broadcastToWindows\(channel,\s*payload,\s*excludedContents = null\)/.test(src),
    'broadcastToWindows() helper iterates live sibling windows with optional sender exclusion');
// The handler retains the event before broadcasting it (row 148), so
// what this pins is that every live window still gets it - not that the
// broadcast is the first statement in the body. `[^}]` keeps that loose
// reading from wandering out of the handler into unrelated code.
assert.ok(/onEvent:\s*\(event\)\s*=>\s*\{[^}]*?broadcastToWindows\('xchain:updater',\s*event\)/.test(src),
    'updater events broadcast to every live window via broadcastToWindows');

// --- 5. activate hook + first-window bootstrap --------------------------

assert.ok(/buildApplicationMenu\(\);[\s\S]*?canCreateWindows = true;\s*\n\s*installTray\(\);\s*\n\s*createWindow\(\);/.test(src),
    'whenReady installs the menu and tray, then opens the primary window');
assert.ok(/app\.on\('activate',[\s\S]*?restoreWindowAfterIdleCheck\(\)/.test(src),
    'app.activate reveals a hidden window or opens one through the idle-check helper');

// An app with no visible window keeps the vault open, and a renderer re-stamps
// the idle clock on its first message, so the check must finish first.
const helper = src.slice(src.indexOf('function openWindowAfterIdleCheck('));
assert.ok(helper.length > 0 && src.includes('function openWindowAfterIdleCheck('),
    'openWindowAfterIdleCheck() exists');
const idleGate = src.slice(src.indexOf('function runWindowlessIdleGate('));
assert.ok(idleGate.indexOf('await enforceIdleAutoLock(runtime)') !== -1
    && idleGate.indexOf('await enforceIdleAutoLock(runtime)') < idleGate.indexOf('action();'),
    'the shared windowless gate awaits the idle check before its window action');
assert.ok(/function openWindowAfterIdleCheck\([\s\S]*?runWindowlessIdleGate\([\s\S]*?createWindow\(\)/.test(src),
    'the windowless reopen creates its window through the idle gate');
const restoreHelper = src.slice(src.indexOf('function restoreWindowAfterIdleCheck('));
assert.ok(restoreHelper.indexOf('runWindowlessIdleGate(') !== -1
    && restoreHelper.indexOf('runWindowlessIdleGate(') < restoreHelper.indexOf('revealWindow(target)'),
    'restoring a hidden window reveals it through the idle gate');
assert.ok(/win\.on\('close',[\s\S]*?holdCloseForActiveWork\(win\)[\s\S]*?startWindowlessIdleLock\(\)/.test(src),
    'closing the last visible window starts the windowless idle check for the minimized ones');
assert.ok(!/\.hide\(\)/.test(src),
    'no window is hidden instead of closed');
assert.ok(/win\.on\('closed',[\s\S]*?endAfterLastWindow/.test(src)
    && /app\.on\('window-all-closed',[\s\S]*?endAfterLastWindow/.test(src),
    'the app ends once its last window is closed');
assert.ok(/function installTray\([\s\S]*?platform === 'darwin'[\s\S]*?new Tray\([\s\S]*?restoreWindowAfterIdleCheck\(\)/.test(src),
    'Windows and Linux install a tray that restores the wallet through the idle gate');
assert.ok(/function createWindow\([^)]*\)\s*\{\s*\/\/[^\n]*\n\s*stopWindowlessIdleLock\(\);/.test(src),
    'a live window stops the windowless idle check');

// --- 6. shared state + remembered bounds -------------------------------

assert.ok(/stateChangeForMessage\(message,\s*response\)/.test(src)
    && /broadcastToWindows\('xchain:state-changed',\s*change,\s*event\.sender\)/.test(src),
    'successful state-changing messages notify every sibling window');
assert.ok(/onStateChange\(listener\)[\s\S]*?ipcRenderer\.on\(STATE_CHANGE_CHANNEL,\s*wrapped\)/.test(preload),
    'the preload exposes a narrow state-change subscription');
assert.ok(/bridge\.onStateChange\(\(change\)[\s\S]*?change\?\.kind === 'session'[\s\S]*?refresh\(\)/.test(renderer),
    'a sibling session change refreshes the renderer state machine');
assert.ok(/messaging\.setActiveWallet\(id\)/.test(renderer)
    && /change\?\.kind !== 'active-wallet'[\s\S]*?setActiveWalletId\(walletId\)/.test(renderer),
    'wallet selection announces through main and applies in sibling renderers');
assert.ok(/new FileWindowBoundsStore\(windowBoundsPathFor\(app\.getPath\('userData'\)\)\)/.test(src)
    && /win\.getNormalBounds\(\)/.test(src)
    && /cascadeWindowBounds\(rememberedWindowBounds,\s*displays\)/.test(src)
    && /restoreWindowBounds\(rememberedWindowBounds,\s*displays\)/.test(src),
    'normal window bounds persist, restore, and cascade against the current displays');

console.log(
    'OK: desktop-multi-window smoke (§24.6 / G057 window creation, routing, sibling state sync, close ends the app, dock and tray raise, and remembered bounds)',
);
