// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// PC-02: Granular lock-matrix smoke (ISSUE v3). Replaces the coarse
// single "Lock" action (VERSION=3, hardcoded LOCK_MAX_SUPPLY +
// LOCK_MINT) with a matrix over all seven independent, one-way ISSUE
// v3 flags. Mirrors token-mint-settings-form.smoke.js's structure for
// the same 'lock' mode this smoke targets.
//
// Asserts:
//   1. LOCK_FLAGS lists all seven flags (key/field/label/hint), each
//      keyed to the getToken `locks` field name and its ISSUE wire param.
//   2. `composeAdminParams('lock', ...)` builds ISSUE VERSION=3 with
//      one LOCK_* field per newly-checked flag, never re-sending a flag
//      already locked on the token.
//   3. Current lock and owner state is read via useTokenInfo (getToken)
//      before every admin mode composes.
//   4. Already-locked flags render checked and disabled (cannot be
//      re-locked or unlocked); still-open flags are check-to-lock.
//   5. `hasAnyNewLock` / `allLocksSet` gate both the review-step
//      validation and the submit button, and the "everything already
//      locked" empty state renders when all seven are set.
//   6. Typed "LOCK" confirmation remains a safety gate on both the
//      single-encode and watcher review paths.
//   7. Reuses messaging.issueToken / issueTokenHw / buildActionPsbtRequest
//      (no new handler) through the shared HW / watcher / actionConfirm
//      signing path, same as every other TokenAdminForm mode.
//   8. ManageToken.jsx hides the Lock action only once ALL seven flags
//      are set (not the coarse four-flag `locked`), so it stays reachable
//      while any flag remains open.
//   9. All three shells' free Actions-menu entry describes the matrix
//      (no longer "Lock supply").

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { en } from '../../../packages/core/src/i18n/locales/en/index.js';
import { armsEntry, entryLabel } from '../_action-entries.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

const formPath = join(sharedRoutes, 'TokenAdminForm.jsx');
assert.ok(existsSync(formPath), 'TokenAdminForm.jsx exists');
const src = readFileSync(formPath, 'utf8');

// --- 1. LOCK_FLAGS: all seven flags -------------------------------------

// PC-06 moved the table into shared/utils/issueAdvancedFields.js so the
// admin lock matrix and the create wizard's advanced lock panel drive
// the same seven flags and cannot drift.
const lockFlagsPath = join(core, 'src', 'shared', 'utils', 'issueAdvancedFields.js');
assert.ok(existsSync(lockFlagsPath), 'issueAdvancedFields.js exists');
const lockFlagsSrc = readFileSync(lockFlagsPath, 'utf8');
assert.ok(
    /import \{ LOCK_FLAGS \} from '\.\.\/utils\/issueAdvancedFields\.js'/.test(src),
    'TokenAdminForm imports the shared LOCK_FLAGS rather than redeclaring it',
);
assert.ok(
    !/const LOCK_FLAGS = \[/.test(src),
    'TokenAdminForm no longer carries its own copy of the table',
);
const lockFlagsBlock = lockFlagsSrc.match(/export const LOCK_FLAGS = \[[\s\S]*?\n\];/);
assert.ok(lockFlagsBlock, 'LOCK_FLAGS constant found');
const lockFlags = lockFlagsBlock[0];
const EXPECTED_FLAGS = [
    ['max_supply', 'LOCK_MAX_SUPPLY'],
    ['max_mint', 'LOCK_MAX_MINT'],
    ['mint', 'LOCK_MINT'],
    ['mint_supply', 'LOCK_MINT_SUPPLY'],
    ['description', 'LOCK_DESCRIPTION'],
    ['sleep', 'LOCK_SLEEP'],
    ['callback', 'LOCK_CALLBACK'],
];
for (const [key, field] of EXPECTED_FLAGS) {
    assert.ok(
        new RegExp(`key:\\s*'${key}'[\\s\\S]{0,40}field:\\s*'${field}'`).test(lockFlags),
        `LOCK_FLAGS entry for ${key} maps to ${field}`,
    );
    assert.ok(
        new RegExp(`key:\\s*'${key}'(?:(?!key:)[\\s\\S]){0,400}hint:\\s*(?:'[^']+'|\x22[^\x22]+\x22|t\\([^)]*?,\\s*(?:'[^']+'|\x22[^\x22]+\x22)\\s*\\))`).test(lockFlags),
        `LOCK_FLAGS entry for ${key} carries a permanence hint`,
    );
}
assert.equal(EXPECTED_FLAGS.length, 7, 'all seven protocol lock flags are covered');

// --- 2. composeAdminParams: only newly-checked flags, never a full vector --

const composerBlock = src.match(/function composeAdminParams\([\s\S]*?\n\}\n/);
assert.ok(composerBlock, 'composeAdminParams function found');
const lockComposerBlock = composerBlock[0].match(/mode === 'lock'[\s\S]*?\n\s*\}\n/);
assert.ok(lockComposerBlock, "composeAdminParams branches on mode === 'lock'");
const lockComposer = lockComposerBlock[0];
assert.ok(/VERSION:\s*'3',\s*TICK\s*\}/.test(lockComposer), 'lock composer sets ISSUE VERSION=3');
assert.ok(/form\.lockChecks\s*\|\|\s*\{\}/.test(lockComposer), 'lock composer reads form.lockChecks');
assert.ok(
    /for\s*\(const f of LOCK_FLAGS\)/.test(lockComposer)
        && /if\s*\(checks\[f\.key\]\s*&&\s*!form\.currentLocks\?\.\[f\.key\]\)\s*p\[f\.field\]\s*=\s*'1'/.test(lockComposer),
    'lock composer sets one LOCK_* field per newly checked flag (a lock already on the token is not resent), driven by LOCK_FLAGS (not a hardcoded pair)',
);

// --- 3. Current lock and owner state via useTokenInfo -------------------

assert.ok(
    /const assetInfo = useTokenInfo\(\{ chainId, tick: ticker \}\)/.test(src),
    'every admin mode reads current token state before composing',
);
assert.ok(/const tokenLocks = currentAssetInfo\?\.locks \|\| \{\}/.test(src), 'reads the shared tokenLocks object for the current selection');

// --- 4. Already-locked disabling + check-to-lock ------------------------

assert.ok(/const hasAnyNewLock = LOCK_FLAGS\.some/.test(src), 'hasAnyNewLock derived from LOCK_FLAGS');
assert.ok(/const allLocksSet = LOCK_FLAGS\.every/.test(src), 'allLocksSet derived from LOCK_FLAGS');
assert.ok(/const isLocked = !!tokenLocks\[f\.key\]/.test(src), 'per-row isLocked reads the current on-chain flag');
assert.ok(
    /const checked = isLocked \|\| !!lockChecks\[f\.key\]/.test(src) && /checked=\{checked\}/.test(src),
    'lock switch is on when already locked OR newly switched on this session',
);
// It also holds still while the token's lock state is unread or failed to read.
assert.ok(/disabled=\{isLocked(?: \|\| lockStateUnknown)?\}/.test(src), 'lock switch is disabled once the flag is already locked (cannot re-lock or unlock)');
// Each lock row shows its item's own icon from the shared lockIcons map; the
// icon does not flip with the switch state.
assert.ok(
    /import \{ lockIconFor \} from '\.\/lockIcons\.js'/.test(src)
        && /const ItemIcon = lockIconFor\(f\.field\)/.test(src)
        && /icon=\{<ItemIcon \/>\}/.test(src),
    'each lock row shows its item icon from lockIcons.js (lockIconFor(f.field))',
);
assert.ok(
    !/checked \? Icon\.LockIcon : Icon\.UnlockIcon/.test(src),
    'the lock row icon no longer flips between lock and unlock with the switch state',
);
assert.ok(existsSync(join(core, 'src', 'shared', 'routes', 'lockIcons.js')), 'lockIcons.js exists');

// --- 5. Gating: review validation + submit button + empty state --------

assert.ok(
    /mode === 'lock' && !hasAnyNewLock/.test(src),
    'handleReview rejects submitting the lock form with nothing newly checked',
);
// G22: the button stays enabled when nothing new is checked (the press
// says what to change, asserted above); it disables only once every flag
// is already locked and there is nothing left to do (or while the token's
// lock state is still unread, since no switch can move until it is).
assert.ok(
    /\|\| \(mode === 'lock' && \(?allLocksSet(?: \|\| lockStateUnknown\))?\)/.test(src)
        && !/mode === 'lock' && \(allLocksSet \|\| !hasAnyNewLock\)/.test(src),
    'submit button disables when everything is already locked, and a press with nothing new checked is refused instead',
);
assert.ok(
    /allLocksSet \?[\s\S]{0,200}(?:nothing left to lock|Everything is already locked)/.test(src),
    'renders an all-locked empty state once every flag is set',
);

// --- 6. Typed LOCK confirmation remains on both signing paths ------------

assert.ok(/mode === 'lock' \? \(\s*<Input\s*\n\s*label=\{t\(["']screen\.SleepForm\.typeLOCKToConfirm["'], \{\}, ["']Type LOCK to confirm["']\)\}/.test(src), 'reuses the typed "Type LOCK to confirm" gate');
assert.equal(en['screen.SleepForm.typeLOCKToConfirm'], 'Type LOCK to confirm',
    'typed LOCK label remains in the English dictionary');
assert.ok(
    /typedConfirmOk = isExactTypedConfirmation\(typedConfirm, 'LOCK'\)/.test(src),
    'typed confirm uses the shared exact-match gate with the literal word LOCK',
);
assert.ok(
    /mode === 'lock' && singleEncode && !typedConfirmOk/.test(src),
    'single-encode submit stays disabled until the typed LOCK confirm matches',
);
assert.ok(
    /credentialsReady=\{mode !== 'lock' \|\| typedConfirmOk\}/.test(src),
    'watcher review keeps Approve gated on the typed LOCK confirmation',
);

// --- 7. Reuses the shared signing path (no new handler) -----------------

assert.ok(/messaging\.issueToken\s*\(/.test(src), 'TokenAdminForm reuses messaging.issueToken');
assert.ok(/messaging\.issueTokenHw\s*\(/.test(src), 'reuses the HW signing path (messaging.issueTokenHw)');
assert.ok(/buildActionPsbtRequest/.test(src), 'reuses the watcher-mode encode-only path');
// U63: Lock token is the main action, so it is green like every other one;
// the typed LOCK confirmation carries the permanence warning.
assert.ok(
    !/mode === 'lock' \? 'danger'/.test(src),
    'lock mode signs with the main (green) action, not the danger variant',
);

// --- 8. ManageToken: hidden only once ALL seven flags are set -----------

// The issuer's actions are groups on the one asset page (TokenOwnerActions.jsx).
const manageSrc = readFileSync(join(sharedRoutes, '..', 'components', 'TokenOwnerActions.jsx'), 'utf8');
assert.ok(
    /const LOCK_FLAG_KEYS = \[[^\]]*'max_supply'[^\]]*'callback'[^\]]*\]/.test(manageSrc),
    'ManageToken.jsx mirrors the seven lock-flag keys',
);
assert.ok(/const allLocksSet = LOCK_FLAG_KEYS\.every/.test(manageSrc), 'ManageToken derives allLocksSet from every flag');
assert.ok(
    /id:\s*'lock-settings'[\s\S]{0,180}?\.\.\.ownerAction\(options\.onLock\)[\s\S]{0,180}?disabled:\s*allLocksSet \|\| typeof options\.onLock !== 'function'/.test(manageSrc),
    'ManageToken gates the Lock action on allLocksSet (not the coarse four-flag `locked`)',
);

// --- 9. Actions-menu copy updated across all three shells ---------------

for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const app = readFileSync(appPath, 'utf8');
    assert.ok(
        entryLabel('lock') === 'Lock' && armsEntry(app, 'lock'),
        `${shell} App.jsx Actions-menu 'lock' entry label reflects the matrix (no longer "Lock supply")`,
    );
}

console.log(
    'OK: token lock-matrix form smoke (PC-02: ISSUE v3 granular lock matrix over all 7 flags; already-locked disabling + check-to-lock; typed LOCK confirm reused; messaging.issueToken/-Hw + watcher path reused; ManageToken all-locked gating; 3-shell Actions-menu copy)',
);
