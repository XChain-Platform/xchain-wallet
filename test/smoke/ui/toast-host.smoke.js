// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §37.2 / G119: ToastHost + useToast + integration into
// ContactsList delete and History "Clear filters" + App.jsx wrapping.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { en } from '../../../packages/core/src/i18n/locales/en/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const desktop = join(wsRoot, 'packages', 'desktop');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const components = join(core, 'src', 'shared', 'components');
const routes = join(core, 'src', 'shared', 'routes');

// --- 1. ToastHost.jsx + .module.css exist + the named exports -------------

const thPath = join(components, 'ToastHost.jsx');
const thCss = join(components, 'ToastHost.module.css');
assert.ok(existsSync(thPath), 'ToastHost.jsx exists');
assert.ok(existsSync(thCss), 'ToastHost.module.css exists');

const th = readFileSync(thPath, 'utf8');
assert.ok(/export function ToastHost\b/.test(th), 'ToastHost is a named export');
assert.ok(/export function useToast\b/.test(th), 'useToast is a named export');
for (const field of ['showToast', 'dismissToast', 'clearToasts']) {
    assert.ok(
        new RegExp(`\\b${field}\\b`).test(th),
        `useToast API exposes ${field}`,
    );
}
// Auto-dismiss timer is the spec's "after the timeout, the action is
// final" contract; ToastHost has to clean its timers up on unmount.
assert.ok(/clearTimeout/.test(th), 'ToastHost clears its setTimeout timers');
// Default 8s per §37.2.
assert.ok(/8000/.test(th), 'ToastHost defaults durationMs to 8000 per §37.2');

// One duration: the host owns it. A caller that passes its own durationMs
// gives one toast a different lifetime from the rest.
{
    const { execFileSync } = await import('node:child_process');
    const callers = execFileSync('git', ['-C', wsRoot, 'grep', '-l', 'showToast', '--', 'packages'], { encoding: 'utf8' })
        .split('\n').filter((f) => f && !/ToastHost\.jsx$|\.test\./.test(f));
    const offenders = callers.filter((f) => {
        const src = readFileSync(join(wsRoot, f), 'utf8');
        return /showToast\(\{[^)]*durationMs\s*:/s.test(src);
    });
    assert.deepEqual(offenders, [], 'no production toast sets its own duration');
}
assert.ok(/role="status"[\s\S]*aria-live="polite"/.test(th),
    'ToastHost exposes notifications through one polite status region');

// --- 2. CSS includes the reduced-motion guard + viewport positioning -----

const thCssSrc = readFileSync(thCss, 'utf8');
// The card rules load with the cards after first paint (ToastStack.jsx).
const stackCss = join(components, 'ToastStack.module.css');
assert.ok(existsSync(stackCss), 'ToastStack.module.css exists');
const stackCssSrc = readFileSync(stackCss, 'utf8');
assert.ok(
    /@media \(prefers-reduced-motion: reduce\)/.test(stackCssSrc),
    'ToastHost CSS guards animation under prefers-reduced-motion',
);
assert.ok(/position:\s*fixed/.test(thCssSrc),
    'ToastHost viewport is position: fixed');
assert.ok(/pointer-events:\s*none/.test(thCssSrc),
    'ToastHost viewport sets pointer-events: none so it never traps clicks');
// The card itself passes taps through as well (a toast floats over a phone
// screen's bottom controls); only its buttons take them.
assert.ok(/\.toast\s*\{[^}]*pointer-events:\s*none/.test(stackCssSrc),
    'a toast card passes taps through to the control beneath it');
assert.ok(/\.controls\s*\{[^}]*pointer-events:\s*none/.test(stackCssSrc),
    'the toast controls box passes taps through, so it never becomes a tap-catching strip');
for (const button of ['actionBtn', 'dismissBtn']) {
    assert.ok(new RegExp(`\\.${button}\\s*\\{[^}]*pointer-events:\\s*auto`).test(stackCssSrc),
        `the toast ${button} still takes taps`);
}
assert.ok(!/@media[^{]*max-width[^{]*\{\s*\.toast\s*\{[^}]*flex-wrap:\s*wrap/.test(stackCssSrc),
    'the toast stays one row on narrow phones instead of wrapping its controls onto a strip of their own');

// --- 3. ContactsList delete shows an Undo toast --------------------------

const cl = readFileSync(join(routes, 'ContactsList.jsx'), 'utf8');
const rawCl = await readFile(join(routes, 'ContactsList.jsx'), 'utf8');
assert.ok(/from\s*['"]\.\.\/components\/ToastHost\.jsx['"]/.test(cl)
    || /from\s*['"]\.\.\/components\/ToastHost\.jsx['"]/.test(cl),
    'ContactsList imports useToast from ToastHost');
assert.ok(/useToast\(\)/.test(cl),
    'ContactsList instantiates the useToast hook');
assert.ok(/showToast\(/.test(cl),
    'ContactsList shows a toast after delete');
assert.ok(/actionLabel:\s*t\('settings\.connectedSites\.undo'/.test(rawCl),
    'ContactsList toast labels its action "Undo"');
assert.equal(en['settings.connectedSites.undo'], 'Undo',
    'ContactsList toast action keeps its English copy');
assert.ok(/saveContact/.test(cl),
    'ContactsList undo path re-saves the contact');

// --- 4. History "Clear filters" emits an Undo toast ----------------------

const hist = readFileSync(join(routes, 'History.jsx'), 'utf8');
assert.ok(/useToast\b/.test(hist),
    'History imports / uses the useToast hook');
assert.ok(/showToast\(/.test(hist),
    'History.clearAllFilters shows a toast');

// --- 5. Every shell wraps its unlocked tree in <ToastHost> ---------------

for (const appPath of [
    join(web, 'src', 'App.jsx'),
    join(ext, 'src', 'popup', 'App.jsx'),
    join(desktop, 'renderer', 'App.jsx'),
]) {
    const src = readFileSync(appPath, 'utf8');
    assert.ok(
        /from '@xchain-wallet\/core\/shared\/components\/ToastHost\.jsx'/.test(src),
        `${appPath} imports ToastHost`,
    );
    assert.ok(/<ToastHost\b/.test(src),
        `${appPath} wraps its tree in <ToastHost>`);
}

console.log('toast-host smoke OK');

// The style guide's toast example names the real prop (variant), so code
// copied from it shows the intended tone.
{
    const guide = readFileSync(join(web, 'src', 'style-guide', 'sections', 'StatesSection.jsx'), 'utf8');
    assert.ok(!/showToast\(\{\s*kind:/.test(guide), 'style guide toast example does not use a kind prop');
    assert.ok(/showToast\(\{\s*variant:/.test(guide), 'style guide toast example uses the variant prop');
}
