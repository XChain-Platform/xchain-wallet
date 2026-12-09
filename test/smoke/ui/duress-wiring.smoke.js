// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §26 Lock & Panic, Step 6, G068 part 2: UI wiring of
// the duress passphrase: Locked.jsx silent-arm + Settings → Safety
// row mounting.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');

const lockedSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'Locked.jsx'),
    'utf8',
);
const safetySrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'components', 'settings', 'SafetySection.jsx'),
    'utf8',
);
const rowSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'components', 'settings', 'DuressPassphraseRow.jsx'),
    'utf8',
);
const rowEnglishSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'screens', 'g02a.js'),
    'utf8',
);
const flowsIndex = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'flows', 'index.js'),
    'utf8',
);

// --- flows/index re-exports -------------------------------------------

for (const name of [
    'isDuressConfigured',
    'setDuressPassphrase',
    'clearDuressPassphrase',
    'isDuressMatch',
    'tripDuressIfMatch',
    'DuressNotConfiguredError',
]) {
    assert.match(flowsIndex, new RegExp(`\\b${name}\\b`), `flows/index re-exports ${name}`);
}

// --- Locked.jsx silent-arm wiring -------------------------------------

assert.match(lockedSrc, /tripDuressIfMatch/, 'Locked imports tripDuressIfMatch');
// Trip must run INSIDE the InvalidPasswordError branch so the UI
// presents the same wrong-password message either way.
assert.match(
    lockedSrc,
    /isBadPassword[\s\S]*tripDuressIfMatch\(password\)/,
    'duress trip lives inside the bad-password branch',
);
// Trip must NOT run on the success path; a duress passphrase that
// happens to match the real password must NOT arm panic mode.
assert.equal(
    /messaging\.unlockWallet\(password\);[\s\S]{0,200}tripDuressIfMatch/.test(lockedSrc),
    false,
    'duress is not tripped on the success path',
);
// Lockout still increments after a duress trip; observer must not
// see any difference.
// The bad-password branch now records the failure before it checks the duress
// passphrase, so nothing the trip does can skip the increment. Both calls must
// sit inside that branch, before its `} else {`.
assert.match(
    lockedSrc,
    /if \(isBadPassword\) \{(?:(?!\} else \{)[\s\S])*recordLockoutFailure\(\)(?:(?!\} else \{)[\s\S])*tripDuressIfMatch\(password\)/,
    'duress trip does not skip lockout increment',
);

// --- SafetySection mounts the new row ---------------------------------

assert.match(
    safetySrc,
    /import \{ DuressPassphraseRow \}/,
    'SafetySection imports DuressPassphraseRow',
);
// The Duress passphrase row page opens straight on its form (`direct`).
assert.match(safetySrc, /<DuressPassphraseRow direct=\{only === 'duress'\} \/>/, 'SafetySection renders the row');

// --- DuressPassphraseRow logic ----------------------------------------

assert.match(rowSrc, /isDuressConfigured/, 'row reads configuration state');
assert.match(rowSrc, /setDuressPassphrase/, 'row imports setter');
assert.match(rowSrc, /clearDuressPassphrase/, 'row imports clear');
assert.match(rowSrc, /pass !== confirm/, 'set form requires matching confirm');
assert.match(
    rowSrc,
    /t\('screen\.DuressPassphraseRow\.passphrasesDontMatch'/,
    'mismatch error uses its translation key',
);
assert.match(
    rowEnglishSrc,
    /"screen\.DuressPassphraseRow\.passphrasesDontMatch": "Passphrases don't match\."/,
    'mismatch error English copy is present',
);
// Errors surface through SettingsInlineForm, which draws the error
// StatusMessage (role="alert" at runtime) above the form card. The storage-write failure records a "Try again" retry; the
// validation messages leave retryRef null so no misleading button renders.
assert.match(rowSrc, /<SettingsInlineForm\s+error=\{error\}/, 'errors surface via the shared inline form error (a StatusMessage variant=error, role=alert)');
assert.match(rowSrc, /label: (?:'Try Again'|t\('common\.tryAgain'\)), onAction: retryRef\.current/, 'save-failure error offers a Try again recovery affordance');
assert.match(rowSrc, /retryRef\.current = attemptSet/, 'storage-write failure records the set attempt as the retry action');
assert.match(rowSrc, /autoComplete="new-password"/, 'inputs hint as new-password to managers');

console.log('duress-wiring smoke OK');
