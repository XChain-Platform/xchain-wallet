// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §26 Lock & Panic: Step 2: G066: Locked.jsx wiring
// for failed-attempts escalating delay.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { englishDictionarySource } from '../../helpers/englishNamespaces.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');

const lockedSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'Locked.jsx'),
    'utf8',
);
const cssSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'Locked.module.css'),
    'utf8',
);
const flowsIndexSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'flows', 'index.js'),
    'utf8',
);

// --- imports -----------------------------------------------------------

assert.match(lockedSrc, /getLockoutState/, 'imports getLockoutState');
assert.match(lockedSrc, /getRemainingMs/, 'imports getRemainingMs');
assert.match(lockedSrc, /recordLockoutFailure/, 'imports recordLockoutFailure');
assert.match(lockedSrc, /recordLockoutSuccess/, 'imports recordLockoutSuccess');

assert.match(
    flowsIndexSrc,
    /recordFailure as recordLockoutFailure/,
    'flows/index re-exports recordFailure under namespaced name',
);

// --- state hooks -------------------------------------------------------

assert.match(lockedSrc, /useState\(getLockoutState\)/, 'lockout state seeded from storage');
assert.match(lockedSrc, /useState\(\(\) =>\s*getRemainingMs/, 'remainingMs initialised lazily');
assert.match(lockedSrc, /isLockedOut = remainingMs > 0/, 'derives isLockedOut');

// --- countdown ticker --------------------------------------------------

assert.match(lockedSrc, /setInterval/, 'countdown ticker via setInterval');
assert.match(lockedSrc, /clearInterval\(handle\)/, 'cleans up interval on unmount');
assert.match(lockedSrc, /if \(remainingMs <= 0\) return undefined/, 'ticker no-ops when not locked');

// --- submit gating -----------------------------------------------------

assert.match(
    lockedSrc,
    /if \(unlockInFlightRef\.current \|\| busy \|\| isLockedOut\) return/,
    'submit aborted while locked out',
);
assert.match(
    lockedSrc,
    /if \(password\.length === 0\) \{[\s\S]{0,250}unlockErrors\.validate\(\{ \[UNLOCK_PASSWORD_ID\]:/,
    'an empty submit reports the password field error instead of disabling the action',
);

// --- success path clears lockout --------------------------------------

assert.match(lockedSrc, /recordLockoutSuccess\(\)/, 'success clears persisted lockout');
assert.match(
    lockedSrc,
    /setLockout\(\{ failedAttempts: 0, lockedUntilMs: 0 \}\)/,
    'success resets local state too',
);

// --- failure path increments only on bad password ---------------------

assert.match(lockedSrc, /isBadPassword/, 'distinguishes bad-password from other errors');
assert.match(
    lockedSrc,
    /const next = recordLockoutFailure\(\)/,
    'increments only inside bad-password branch',
);
assert.match(
    lockedSrc,
    /nextRemaining > 0\s*\? null\s*(?:\/\/[^\n]*\s*)?\s*: t\([^\n]*'Incorrect password\.'\)/,
    'field error yields to the live banner during lockout',
);

// --- input + button disabled while locked ------------------------------

assert.match(
    lockedSrc,
    /disabled=\{busy \|\| isLockedOut\}/,
    'input disabled while locked',
);
assert.match(
    lockedSrc,
    /disabled=\{busy \|\| isLockedOut\}/,
    'submit button stays active when empty and is disabled only while busy or locked out',
);
assert.doesNotMatch(
    lockedSrc,
    /locked\.locked'?, \{ formatCountdownValue: formatCountdown\(remainingMs\) \}|Locked \(\$\{formatCountdown\(remainingMs\)\}\)/,
    'the banner alone says how long to wait; the button does not repeat the countdown',
);

// --- banner aria + countdown formatting -------------------------------

// The shared warning notice carries role="status" and aria-live="polite".
assert.match(lockedSrc, /<StatusMessage variant="warning" className=\{styles\.lockoutBanner\}>/, 'banner is the shared warning notice');
assert.match(lockedSrc, /className=\{styles\.lockoutCountdown\} aria-live="off"/, 'the countdown ticks without re-announcing the notice');
// Run alone the screen names its locale key; the smoke runner swaps in the
// English copy. Either way the English locale carries the sentence.
const localeSrc = englishDictionarySource();
assert.match(lockedSrc, /Too many incorrect passwords|t\('locked\.tooManyIncorrectPasswordsOn'\)/, 'banner copy present');
assert.match(localeSrc, /'locked\.tooManyIncorrectPasswordsOn':\s*'Too many incorrect passwords/, 'banner copy in the English locale');

assert.match(
    lockedSrc,
    /function formatCountdown\(ms\)/,
    'countdown formatter defined locally',
);
assert.match(
    lockedSrc,
    /Math\.ceil\(ms \/ 1000\)/,
    'countdown rounds UP so it never shows 0 prematurely',
);
assert.match(
    lockedSrc,
    /locked\.countdown\.seconds', \{ count: totalSec \}/,
    'countdown uses plain-language time units',
);

// --- CSS slot ----------------------------------------------------------

assert.match(cssSrc, /\.lockoutBanner\b/, 'lockoutBanner style class present');
assert.match(cssSrc, /\.lockoutCountdown\b/, 'lockoutCountdown style class present');
assert.match(cssSrc, /tabular-nums/, 'countdown uses tabular numerals');

console.log('locked-lockout smoke OK');
