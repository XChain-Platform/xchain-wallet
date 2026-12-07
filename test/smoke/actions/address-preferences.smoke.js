// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for PC-32: ADDRESS v0 on-chain preferences. Pins the whole chain:
// flow (write-all-three + consensus fold) -> host routes -> 3-shell
// messaging -> form (confirm-time re-fetch) -> AddressList panel -> the
// declassification lockstep (registry + vendored manifest agree that
// ADDRESS is authorable, guarded byte-level by ActionManifestConformance).

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const read = (...p) => readFileSync(join(wsRoot, ...p), 'utf8');
const core = (...p) => read('packages', 'core', 'src', ...p);

// ---- flow ----
const flow = core('flows', 'addressPreferences.js');
assert.match(flow, /VERSION: '0'/, 'flow composes ADDRESS v0');
for (const f of ['FEE_PREFERENCE', 'REQUIRE_MEMO', 'DISPENSER_PREFERENCE']) {
    assert.match(flow, new RegExp(`${f} must be one of`), `flow refuses blank/invalid ${f} (write-all-three rail)`);
}
assert.match(flow, /VALID_FEE_PREFERENCE = \['0', '1', '2'\]/, 'fee valid set mirrors indexer validValues (no 3)');
assert.match(flow, /payFeeInNativeCoin/, 'flow threads the PC-51 native-fee opt-in');
assert.match(flow, /getAddresses\(/, 'fold reads the explorer ADDRESS-action history');
assert.match(flow, /isBlank\(row\.dispenser_preference\)/, 'dispenser null-guard mirrored');
assert.match(core('flows', 'index.js'), /addressPreferences\.js/, 'flow exported from flows index');

// ---- host + messaging ----
const host = read('packages', 'extension', 'src', 'background', 'createBackgroundHost.js');
assert.match(host, /'action\.addressPrefs'/, 'host software route');
assert.match(host, /'action\.addressPrefs\.hw'/, 'host HW route');
assert.match(host, /'address\.preferences'/, 'host read route');
for (const shell of [['web', 'src'], ['desktop', 'renderer'], ['extension', 'src', 'popup']]) {
    const m = read('packages', ...shell, 'messaging.js');
    assert.match(m, /addressPreferencesAction/, `${shell[0]} messaging exports the write`);
    assert.match(m, /addressPreferencesActionHw/, `${shell[0]} messaging exports the HW write`);
    assert.match(m, /getAddressPreferences/, `${shell[0]} messaging exports the read`);
}

// ---- form ----
const form = core('shared', 'routes', 'AddressPreferencesForm.jsx');
const screenCopy = core('i18n', 'locales', 'en', 'screens', 'g02b.js');
assert.match(form, /getAddressPreferences\(\{ chainId, address: editedAddress \}\)/, 'form reads current values');
assert.match(form, /handleReview/, 'form has a review gate');
assert.match(form, /explorerReadFailure\(err, t\('screen\.AddressPreferencesForm\.loadCurrentAction'/, 'review translates a failed fresh re-fetch');
assert.match(screenCopy, /"screen\.AddressPreferencesForm\.loadCurrentAction": "load the current preferences"/, 'the fresh re-fetch action keeps its English copy');
assert.match(form, /t\('screen\.AddressPreferencesForm\.liveReadRequired'/, 'review is blocked without a fresh re-fetch (stale-read rail)');
assert.match(screenCopy, /"screen\.AddressPreferencesForm\.liveReadRequired": "\{lead\} Review needs a live read, because every write resets all three preferences\."/, 'the stale-read warning keeps its English copy');
assert.match(form, /reviewBaseline/, 'review compares against the re-fetched baseline');
assert.match(
    form,
    /<ConfirmActionModal[\s\S]*?facts: \[[\s\S]*?\.\.\.rows\.map\(\(row\) => \(\{[\s\S]*?row\.changed[\s\S]*?t\('screen\.AddressPreferencesForm\.changedValue'[\s\S]*?t\('screen\.AddressPreferencesForm\.unchangedValue'/,
    'Confirm Standard facts mark changed and unchanged values from the fresh baseline',
);
assert.match(screenCopy, /"screen\.AddressPreferencesForm\.changedValue": "\{value\} - changed"/, 'the changed marker keeps its English copy');
assert.match(screenCopy, /"screen\.AddressPreferencesForm\.unchangedValue": "\{value\} \(unchanged\)"/, 'the unchanged marker keeps its English copy');
assert.doesNotMatch(form, /NativeFeeToggle/, 'ADDRESS shows no protocol-fee toggle');
assert.match(form, /nativeFeeForFeelessAction/, 'ADDRESS keeps the chain-required flag');
assert.match(form, /ResultScreen/, 'watcher encode-only lane');
assert.match(
    form,
    /useOwnerActionLane\(\{[\s\S]*?software: 'addressPreferencesAction',[\s\S]*?hardware: 'addressPreferencesActionHw',[\s\S]*?\}\)/,
    'form sends software and hardware signing through the owner confirm lane',
);
assert.match(
    form,
    /ownerLane\.run\(\{[\s\S]*?actionData: \{ action: 'ADDRESS', params: actionParams \}/,
    'form confirms the exact ADDRESS action data before signing',
);
assert.match(
    form,
    /if \(ownerLane\.open\)[\s\S]*?<ActionConfirmScreen[\s\S]*?\{\.\.\.ownerLane\.confirmProps\}/,
    'form renders the shared dry-run confirmation screen',
);

// ---- AddressList panel + shells ----
const list = core('shared', 'routes', 'AddressList.jsx');
assert.match(list, /onEditPreferences/, 'AddressList exposes the edit affordance');
assert.match(list, /getAddressPreferences/, 'AddressList loads current prefs for the panel');
// View Address (AddressDetail.jsx, rendered by AddressList) draws the rows.
const detailView = core('shared', 'routes', 'AddressDetail.jsx');
const detailCopy = core('i18n', 'locales', 'en', 'addressList.js');
assert.match(detailView, /t\('addressList\.detail\.preferences'\)/, 'panel rendered in the detail view');
assert.match(detailCopy, /'addressList\.detail\.preferences': 'On-chain preferences'/, 'the panel is titled On-chain preferences');
for (const shell of [['web', 'src'], ['desktop', 'renderer'], ['extension', 'src', 'popup']]) {
    const app = read('packages', ...shell, 'App.jsx');
    assert.match(app, /AddressPreferencesForm/, `${shell[0]} App mounts the form`);
    assert.match(app, /'address-preferences'/, `${shell[0]} App routes the view`);
}

// ---- declassification lockstep ----
const registry = core('registry', 'actions.js');
assert.match(registry, /COMMON_ACTIONS = \/\*\* @type \{const\} \*\/ \(\[\n    'ADDRESS',/, 'ADDRESS is authorable');
assert.doesNotMatch(registry, /PROTOCOL_ONLY_ACTIONS = [^\]]*'ADDRESS'/s, 'ADDRESS no longer protocol-only');
const manifest = JSON.parse(read('test', 'fixtures', 'action-manifest.json'));
assert.equal(manifest.actions.ADDRESS.walletForm, true, 'vendored manifest carries ADDRESS walletForm:true');
const advanced = core('shared', 'routes', 'AdvancedActionsForm.jsx');
// The dedicated-form set is derived from the registry, so the two lockstep
// assertions above plus the derivation are what list ADDRESS there.
assert.match(
    advanced,
    /const ACTIONS_WITH_DEDICATED_FORMS = dedicatedFormActions\(\{\s*authorable: \[\.\.\.COMMON_ACTIONS, \.\.\.BTC_EXCLUSIVE_ACTIONS\],\s*protocolOnly: PROTOCOL_ONLY_ACTIONS,/,
    'ADDRESS listed among dedicated-form actions',
);

console.log('address-preferences smoke: all assertions passed');
