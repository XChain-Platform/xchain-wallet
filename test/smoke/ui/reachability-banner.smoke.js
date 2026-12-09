// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §49.1 / §49.2 / G152 + G153: reachability poll + banner.
// Cluster G Step 1 of 2.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');

// --- 1. useReachability hook ---------------------------------------------

const hookPath = join(core, 'src', 'shared', 'hooks', 'useReachability.js');
assert.ok(existsSync(hookPath), 'useReachability.js exists');
const hook = readFileSync(hookPath, 'utf8');
assert.ok(/export function useReachability\b/.test(hook),
    'useReachability is a named export');
assert.ok(/checkReachabilityRequest\(/.test(hook),
    'hook calls messaging.checkReachabilityRequest');
// The poll runs through the shared startVisibleInterval helper, which skips
// beats while the app is hidden and probes once on return; the hook keeps
// its stop function and calls it on unmount.
assert.ok(/pollRef\.current = startVisibleInterval\(probe,\s*intervalMs\)/.test(hook),
    'hook polls on a setInterval');
assert.ok(/pollRef\.current\(\);\s*\n\s*pollRef\.current = null;/.test(hook),
    'hook clears its interval on unmount');
assert.ok(/mountedRef/.test(hook),
    'hook tracks an unmount flag so late-arriving probes do not setState');
// An unmount flag alone was not enough. The flag was reset by the next
// effect run, so a probe about a previous chain set could still land on top of
// a newer verdict and pin a false "You're offline" until the user hit Retry.
// Each probe now carries a generation id and only the newest may write.
assert.ok(/seqRef/.test(hook),
    'hook stamps each probe with a generation so a stale answer cannot overwrite a fresh one');
assert.ok(/chainIds\.length === 0/.test(hook),
    'hook skips the probe entirely when no chain set is seeded (empty maps to offline host-side)');

// --- 2. ReachabilityBanner component ------------------------------------

const bannerPath = join(core, 'src', 'shared', 'components', 'ReachabilityBanner.jsx');
const cssPath = join(core, 'src', 'shared', 'components', 'ReachabilityBanner.module.css');
assert.ok(existsSync(bannerPath), 'ReachabilityBanner.jsx exists');
assert.ok(existsSync(cssPath), 'ReachabilityBanner.module.css exists');
const banner = readFileSync(bannerPath, 'utf8');
// The message line (with its Details control) lives in ReachabilityLine, which the banner and a form's merged notice share.
const line = readFileSync(join(core, 'src', 'shared', 'components', 'ReachabilityLine.jsx'), 'utf8');
assert.ok(/export function ReachabilityBanner\b/.test(banner),
    'ReachabilityBanner is a named export');
assert.ok(/useReachability/.test(banner),
    'ReachabilityBanner consumes useReachability');
// Only a true offline verdict gets a banner. Normal and degraded verdicts are silent.
assert.ok(/overall === ['"]offline['"]/.test(banner) && /!unreachable\) return null/.test(banner),
    'ReachabilityBanner hides unless overall is offline');
assert.ok(/<StatusMessage\b/.test(banner) && /<ReachabilityLine\b/.test(banner) && /role="status"/.test(line),
    'ReachabilityBanner renders through StatusMessage with role="status" for screen readers');
assert.ok(/aria-atomic="true"/.test(line),
    'ReachabilityBanner announces each complete state message');
assert.ok(/t\(['"]common\.tryAgain['"]\)/.test(banner)
    && /t\(['"]common\.checking['"]\)/.test(banner),
    'ReachabilityBanner exposes translated retry button labels');
assert.ok(/const variant = 'error'/.test(banner) && /variant=\{variant\}/.test(banner),
    'ReachabilityBanner uses the shared StatusMessage error tone for offline');

const css = readFileSync(cssPath, 'utf8');
assert.ok(!/\.degraded\b|\.offline\b/.test(css), 'CSS leaves the tone styles to StatusMessage');
assert.ok(/prefers-reduced-motion/.test(css),
    'CSS respects prefers-reduced-motion');

// --- 3. Background handler + messaging shims ----------------------------

const bg = readFileSync(join(ext, 'src', 'background', 'createBackgroundHost.js'), 'utf8');
assert.ok(/host\.register\(\s*['"]reachability\.check['"]/.test(bg),
    'background registers reachability.check handler');
assert.ok(/checkReachability,/.test(bg),
    'background pulls checkReachability off the flows namespace');

for (const file of [
    join(ext, 'src', 'popup', 'messaging.js'),
    join(web, 'src', 'messaging.js'),
    join(desktop, 'renderer', 'messaging.js'),
]) {
    const src = readFileSync(file, 'utf8');
    assert.ok(/export function checkReachabilityRequest\b/.test(src),
        `${file.includes('extension') ? 'extension' : (file.includes('desktop') ? 'desktop' : 'web')} messaging exports checkReachabilityRequest`);
    assert.ok(/sendMessage\(\s*['"]reachability\.check['"]/.test(src),
        `${file.includes('extension') ? 'extension' : (file.includes('desktop') ? 'desktop' : 'web')} messaging routes to "reachability.check"`);
}

// --- 4. Both shells mount the banner above the route surface ------------

for (const [name, file] of [
    ['extension', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const src = readFileSync(file, 'utf8');
    assert.ok(/from ['"]@xchain-wallet\/core\/shared\/components\/ReachabilityBanner\.jsx['"]/.test(src),
        `${name} App imports ReachabilityBanner`);
    assert.ok(/<ReachabilityBanner\b/.test(src),
        `${name} App renders <ReachabilityBanner />`);
}

const desktopApp = readFileSync(join(desktop, 'renderer', 'App.jsx'), 'utf8');
assert.ok(/<ToastHost>[\s\S]*?<AppInner \/>[\s\S]*?<\/ToastHost>/.test(desktopApp),
    'desktop mounts the notification host used by queued send feedback');

console.log('reachability-banner smoke OK');
