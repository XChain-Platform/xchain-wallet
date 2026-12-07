// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for PC-34 (dedicated SWEEP form + migrate gate): a SweepForm
// reachable from ActionsMenu + palette in all three shells, with the
// five category checkboxes at protocol defaults, an API-derived
// INDICATIVE preview, typed-SWEEP confirm, a loud third-party
// destination warning, force-close interplay with PC-16 (consents +
// reservation holds), and the MigrateToBip39 sweep step whose gated-key
// gate verifies vault custody (scan for software signers, degraded
// warning for HW / watch-only) and re-scopes keys to the new wallet.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { COMMON_ACTIONS, PROTOCOL_ONLY_ACTIONS } from '../../../packages/core/src/registry/actions.js';
import { en } from '../../../packages/core/src/i18n/locales/en/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const read = (...p) => readFileSync(join(wsRoot, ...p), 'utf8');

// ---- The form itself ----------------------------------------------------
const form = read('packages', 'core', 'src', 'shared', 'routes', 'SweepForm.jsx');
assert.match(form, /submitMethods: \{ hw: 'sweepTokenHw', software: 'sweepToken' \}/,
    'three-way signer dispatch rides useActionForm');
// The options are Switch rows (ruling G118): each CATEGORY_META row carries an
// icon between its label and defaultOn, and the list renders them as
// role=switch rows whose on/off is aria-checked, bound to the flags state.
for (const [key, labelKey, label, defaultOn] of [
    ['balances', 'screen.SweepForm.tokenBalances', 'Token balances', true],
    ['ownerships', 'screen.SweepForm.tokenOwnerships', 'Token ownerships', true],
    ['orders', 'screen.SweepForm.openOrdersForceClose', 'Open orders (force-close)', false],
    ['swaps', 'screen.SweepForm.openSwapsForceClose', 'Open swaps (force-close)', false],
    ['dispensers', 'screen.SweepForm.openDispensersForceClose', 'Open dispensers (force-close)', false],
]) {
    assert.match(
        form,
        new RegExp(`key: '${key}', label: t\\(["']${labelKey}["'][\\s\\S]{0,120}?\\), icon: '\\w+', defaultOn: ${defaultOn}`),
        `${key} defaults ${defaultOn ? 'ON' : 'OFF'}`,
    );
    assert.equal(en[labelKey], label, `${key} label remains in the English dictionary`);
}
assert.match(form, /<OptionSwitchList\b[^>]*data-sweep-what-list="">[\s\S]*?<OptionSwitch\b[\s\S]*?checked=\{flags\[c\.key\]\}/,
    'the sweep options are OptionSwitch rows inside [data-sweep-what-list] bound to flags');
assert.match(
    form,
    /const typedConfirmOk = isExactTypedConfirmation\(typedConfirm, 'SWEEP'\)/,
    'typed-SWEEP confirm uses the shared exact-match gate',
);
assert.match(form, /sweepPreview\(\{ chainId, address \}\)/, 'API-derived preview wired');
// U83: the item lists are gone; the counts are a snapshot and the typed
// confirm covers whatever the selected categories hold at confirmation.
assert.match(form, /typed confirm covers everything in the selected categories/,
    'typed-confirm copy covers everything in the selected categories (counts are a snapshot)');
assert.match(form, /The counts show what the address holds now; the sweep moves whatever it holds when the transaction confirms/,
    'the What to sweep help tip says the counts are a snapshot');
assert.match(form, /thirdPartyDestination/, 'third-party destination detection present');
assert.match(form, /t\("screen\.SweepForm\.thisDestinationIsNotOneOfThisWallets"/,
    'loud third-party warning copy present');
assert.equal(en['screen.SweepForm.thisDestinationIsNotOneOfThisWallets'],
    "This destination isn't one of this wallet's addresses.",
    'third-party warning remains in the English dictionary');
assert.match(form, /destinationAddressError/, 'checksum-level destination validation');
assert.match(form, /gatedTickWarningCopy\(tick, t\('screen\.SweepForm\.sweepRecipients'/,
    'PC-26 warning leg: sweep hands off no unlock keys');
assert.equal(en['screen.SweepForm.sweepRecipients'], 'sweep recipients',
    'sweep recipient copy remains in the English dictionary');
assert.match(form, /copyGatedKeysToWallet/, 'migrate gate re-scopes keys to the new wallet');
assert.match(form, /gatedContentScan/, 'migrate gate runs the PC-26 recovery scan');
assert.match(form, /listGatedKeys/, 'gate checks vault custody before prompting');
assert.match(form, /t\('screen\.SweepForm\.cannotRunKeyRecoveryScan'/,
    'HW / watch-only degrade to a per-tick warning (§5 signer note)');
assert.equal(en['screen.SweepForm.cannotRunKeyRecoveryScan'],
    "This wallet can't run the key recovery scan ({reason}, so no key can be exported). Unlock keys for {ticks} may be lost after migration.",
    'key recovery warning remains in the English dictionary');
assert.match(form, /missingKeysNotice/, 'missing keys are said as a confirm-step notice');
assert.doesNotMatch(form, /ackMissingKeys/, 'the form carries no acknowledgement gate');
assert.match(form, /ResultScreen/, 'watcher (encode-only) result surface');
assert.match(
    form,
    /<ConfirmActionModal[\s\S]*?decoded=\{sweepReviewDecoded\}[\s\S]*?credentialsReady=\{typedConfirmOk\}[\s\S]*?watcherBuildsUnsigned/,
    'Confirm Standard keeps sweep warnings, typed confirmation, and watcher guidance',
);
assert.match(form, /prebuiltPsbt/, 'single-encode confirm path forwards the composed PSBT');
assert.match(form, /1-hour (close )?window/, 'dispenser close-window delay stated');

// ---- Flow layer ---------------------------------------------------------
const flow = read('packages', 'core', 'src', 'flows', 'sweepToken.js');
assert.match(flow, /disableAutopayForAddress/, 'force-close disables the address consents');
assert.match(flow, /releaseByAddress/, 'force-close releases address-tagged holds');
assert.match(flow, /orders && broadcastTxid/, 'cleanup runs only after a broadcast with ORDERS=1');
assert.match(flow, /prebuiltPsbt: opts.prebuiltPsbt/, 'prebuilt PSBT rides to submitAction');

const preview = read('packages', 'core', 'src', 'flows', 'sweepPreview.js');
assert.match(preview, /getTokens\(trimmed, 'address'\)/, 'ownerships from the owner-scoped tokens endpoint');
assert.match(preview, /getDispensers\(trimmed, 'source'\)/, 'dispensers scoped to the source');
assert.match(preview, /error: e\?\.message/, 'per-category degradation, never a whole-preview failure');
assert.match(preview, /gatedTicks/, 'gated-tick detection feeds the warning leg + migrate gate');

const ledger = read('packages', 'core', 'src', 'flows', 'reservationLedger.js');
assert.match(ledger, /releaseByAddress/, 'ledger gains the address-scoped release');
const watcher = read('packages', 'core', 'src', 'notifications', 'CoinpayAutopayWatcher.js');
assert.match(watcher, /address: consent.sourceAddress/, 'auto-pay holds carry the paying address tag');

// ---- Host + messaging ---------------------------------------------------
const host = read('packages', 'extension', 'src', 'background', 'createBackgroundHost.js');
assert.match(host, /host.register\('sweep.preview'/, 'preview host route registered');
assert.match(host, /registerHwHandler\('action.sweep.hw', async \(opts\) => \{[\s\S]*?await assertActiveSendNetwork\(opts, REVIEW_ACTION_AGAIN\);[\s\S]*?beforeBroadcast: \(\) => assertActiveSendNetwork\(opts, REVIEW_ACTION_AGAIN\)/,
    'HW sweep checks the active network before signing and again before broadcast');
assert.match(host, /host.register\('gatedKeys.copyToWallet'/, 'key re-scope route registered');
const softwareSweep = host.slice(host.indexOf("host.register('action.sweep'"), host.indexOf("host.register('sweep.preview'"));
assert.match(softwareSweep, /await assertActiveSendNetwork\(networkOpts, REVIEW_ACTION_AGAIN\)/,
    'software sweep checks the active network before signing');
assert.match(softwareSweep, /beforeBroadcast: \(\) => assertActiveSendNetwork\(networkOpts, REVIEW_ACTION_AGAIN\)/,
    'software sweep checks the active network again before broadcast');
assert.match(softwareSweep, /reservationLedger/,
    'software sweep route passes the shared reservation ledger');
assert.match(softwareSweep, /onBroadcastFailure: enqueueOnBroadcastFailure\(req\?\.walletId\)/,
    'software sweep keeps automatic broadcast-failure enqueue');

for (const shell of [
    ['packages', 'web', 'src', 'messaging.js'],
    ['packages', 'desktop', 'renderer', 'messaging.js'],
    ['packages', 'extension', 'src', 'popup', 'messaging.js'],
]) {
    const src = read(...shell);
    for (const route of ["'action.sweep'", "'action.sweep.hw'", "'sweep.preview'", "'gatedKeys.copyToWallet'"]) {
        assert.ok(src.includes(route), `${shell.join('/')} exposes ${route}`);
    }
}

// ---- Shell wiring -------------------------------------------------------
for (const shell of [
    ['packages', 'web', 'src', 'App.jsx'],
    ['packages', 'desktop', 'renderer', 'App.jsx'],
    ['packages', 'extension', 'src', 'popup', 'App.jsx'],
]) {
    const src = read(...shell);
    assert.ok(src.includes('SweepForm'), `${shell.join('/')} imports SweepForm`);
    assert.ok(src.includes("unlockedView === 'sweep'"), `${shell.join('/')} routes the sweep view`);
    assert.ok(src.includes('onSweep:'), `${shell.join('/')} ActionsMenu offers Sweep`);
    assert.ok(src.includes('onSweepChain='), `${shell.join('/')} wires the migrate sweep step`);
    assert.ok(src.includes('migrateTo:'), `${shell.join('/')} migrate lane passes the new-wallet target`);
}

// ---- Migrate wizard -----------------------------------------------------
const migrate = read('packages', 'core', 'src', 'shared', 'routes', 'MigrateToBip39.jsx');
assert.match(migrate, /onSweepChain/, 'wizard exposes the per-chain sweep step');
// The button copy lives in the migration dictionary; the wizard names its key.
assert.match(migrate, /t\('migration\.reviewSweep'/, 'done screen opens sweep review per chain');
assert.ok(!/doesn't\s+exist yet/.test(migrate) && !/SweepForm surface that doesn'?t/.test(migrate),
    'stale "SweepForm does not exist" claim removed (§14 rule 3)');

// ---- Palette + advanced decoration --------------------------------------
const palette = read('packages', 'core', 'src', 'shared', 'commandPalette', 'commandRegistry.js');
assert.match(palette, /id: 'create-sweep'/, 'command palette reaches the sweep form');
const advanced = read('packages', 'core', 'src', 'shared', 'routes', 'AdvancedActionsForm.jsx');
// Membership, not position: the set grows as forms land (PC-30 appended
// PRICE), and pinning SWEEP as the last entry made an unrelated addition
// look like this regression. The set is now derived from the registry, so
// pin the derivation plus SWEEP's place in the authorable, form-backed set.
assert.match(
    advanced,
    /const ACTIONS_WITH_DEDICATED_FORMS = dedicatedFormActions\(\{\s*authorable: \[\.\.\.COMMON_ACTIONS, \.\.\.BTC_EXCLUSIVE_ACTIONS\],\s*protocolOnly: PROTOCOL_ONLY_ACTIONS,/,
    'ACTIONS_WITH_DEDICATED_FORMS is derived from the registry authorable set',
);
assert.ok(
    COMMON_ACTIONS.includes('SWEEP') && !PROTOCOL_ONLY_ACTIONS.includes('SWEEP'),
    'SWEEP restored to ACTIONS_WITH_DEDICATED_FORMS (PC-56 stale-label fix closed)',
);

console.log('sweep-form smoke: all assertions passed');
