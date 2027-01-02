// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Phase 2, Step 26 (piece 11): FreeWallet migration UI
// (§40.13).
//
// Asserts:
//   1. Onboarding has one Import entry and no separate FreeWallet button.
//   2. ImportWallet offers a Wallet type IconSelect. The legacy
//      `variant="freewallet"` route preselects FreeWallet / Dogewallet / PartyWallet there.
//   3. MigrateToBip39.jsx exists, exports a single component, runs
//      through setup, phrase backup, verification, persistence, and
//      sweep review, reuses IssueTokenForm CSS, and adds the wallet.
//   4. The shared walletAlerts.js list carries the legacy-wallet alert
//      when the active wallet has format === 'counterwallet-legacy' and
//      onMigrateToBip39 is supplied; Home and the web menu build from it.
//   5. All three shells: App.jsx imports MigrateToBip39, tracks the
//      'migrate-bip39' sub-route + 'import-freewallet' onboarding
//      step and wires onMigrateToBip39 on Home.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnglishCopy } from '../_localized-source.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

// --- 1. One onboarding import entry ---------------------------------

const onboarding = withEnglishCopy(readFileSync(join(sharedRoutes, 'Onboarding.jsx'), 'utf8'));
assert.ok(!/onImportFromFreeWallet/.test(onboarding), 'Onboarding has no separate FreeWallet callback');
assert.ok(!/freeWalletButton/.test(onboarding), 'Onboarding has no separate FreeWallet button');

// --- 2. ImportWallet freewallet variant ------------------------------

const importWallet = withEnglishCopy(readFileSync(join(sharedRoutes, 'ImportWallet.jsx'), 'utf8'));
assert.ok(
    /variant:\s*importVariant\s*=\s*['"]default['"]/.test(importWallet),
    'ImportWallet accepts a variant prop defaulting to "default"',
);
assert.ok(
    /importVariant\s*===\s*['"]freewallet['"]\s*\?\s*['"]freewallet['"]\s*:\s*['"]bip39['"]/.test(importWallet),
    'ImportWallet maps the old route to the FreeWallet wallet type',
);
// The control is shared: the route draws it, the component holds the IconSelect.
const walletTypeSelect = withEnglishCopy(
    readFileSync(join(core, 'src', 'shared', 'components', 'WalletTypeSelect.jsx'), 'utf8'),
);
assert.ok(
    /import\s*\{\s*WalletTypeSelect\s*\}\s*from\s*['"]\.\.\/components\/WalletTypeSelect\.jsx['"]/.test(importWallet)
        && /<WalletTypeSelect\b/.test(importWallet),
    'ImportWallet draws the shared WalletTypeSelect',
);
assert.ok(/<IconSelect[\s\S]*label="Wallet type"/.test(walletTypeSelect), 'WalletTypeSelect renders the Wallet type IconSelect');
for (const type of ["'bip39'", "'freewallet'"]) {
    assert.ok(walletTypeSelect.includes(`value: ${type}`), `WalletTypeSelect offers ${type} wallet type`);
}
for (const src of [importWallet, walletTypeSelect]) {
    assert.ok(!src.includes("value: 'counterwallet'"), 'ImportWallet has no duplicate Counterwallet wallet type');
}
assert.ok(
    /findPhraseWallet\(/.test(importWallet) && /<PhraseWalletQuestion\b/.test(importWallet),
    'ImportWallet tells a FreeWallet phrase from a standard one, or asks',
);
assert.ok(
    /defaultWalletName\s*=\s*['"]Imported Wallet['"]/.test(importWallet),
    'ImportWallet keeps the standard imported wallet name for every type',
);

// The variant is the same route as a plain import, so it ends where every
// import ends: on the Automatic Donations notice, whose Continue is the
// only thing that calls onImported (ads-onboarding-notice.smoke.js pins the
// rest).
assert.ok(
    /<AdsNotice[\s\S]*onContinue=\{continueAfterNotice\}/.test(importWallet)
        && /const continueAfterNotice = \(\) => \{[^}]*onImported\(\);[^}]*\}/.test(importWallet),
    'ImportWallet (FreeWallet variant included) hands over to onImported only from the ADS notice',
);

// --- 3. MigrateToBip39 ----------------------------------------------

const migratePath = join(sharedRoutes, 'MigrateToBip39.jsx');
assert.ok(existsSync(migratePath), 'MigrateToBip39.jsx exists');
const migrate = readFileSync(migratePath, 'utf8');
assert.ok(/export function MigrateToBip39\b/.test(migrate), 'MigrateToBip39 is a named export');
assert.equal(
    (migrate.match(/^export\s+(function|const|class)\b/gm) || []).length,
    1,
    'MigrateToBip39.jsx only exports the component',
);
assert.ok(/IssueTokenForm\.module\.css/.test(migrate), 'MigrateToBip39 reuses IssueTokenForm CSS');
// Upgrade lands on its first real step: there is no intro (explain) stage.
for (const stage of ['create', 'backup', 'verify', 'submitting', 'done']) {
    assert.ok(migrate.includes(`'${stage}'`), `MigrateToBip39 tracks stage "${stage}"`);
}
assert.ok(!migrate.includes("'explain'"), 'MigrateToBip39 has no intro stage in front of its first step');
// This wizard runs on a device that ALREADY holds the legacy wallet, so the
// fresh-install `wallet.create` handler refuses it outright ("a wallet
// already exists"). It must persist through the add path instead.
assert.ok(
    !/messaging\.createWallet\s*\(/.test(migrate),
    'MigrateToBip39 does NOT call the fresh-install messaging.createWallet',
);
assert.ok(
    /messaging\.addImportedWallet\s*\(/.test(migrate),
    'MigrateToBip39 persists via messaging.addImportedWallet (add path)',
);
// It generates the phrase itself, and must SHOW it: the next screen tells the
// user to sweep real balances into this wallet, and the phrase is the only
// way to restore it.
assert.ok(
    /generateBip39Mnemonic\s*\(/.test(migrate),
    'MigrateToBip39 generates the new BIP39 phrase',
);
assert.ok(
    /MnemonicGrid/.test(migrate),
    'MigrateToBip39 displays the new recovery phrase before the sweep step',
);
assert.ok(
    /wroteItDown/.test(migrate),
    'MigrateToBip39 gates the sweep step on a written-down confirmation',
);
assert.ok(/messaging\.getAddressesByChain\s*\(/.test(migrate), 'MigrateToBip39 fetches addresses for the side-by-side preview');
assert.ok(/Legacy FreeWallet format|Counterwallet/.test(migrate), 'MigrateToBip39 references the legacy format in copy');

// --- 4. Home legacy alert -------------------------------------------

const home = readFileSync(join(sharedRoutes, 'Home.jsx'), 'utf8');
// Home takes no migration prop; the legacy alert reaches the user through the
// menu's Alerts panel each shell builds, and through Wallet details.
assert.ok(!/onMigrateToBip39/.test(home), 'Home.jsx takes no onMigrateToBip39 prop');
// The legacy alert is defined once in core and built by each shell's menu.
const walletAlerts = readFileSync(join(core, 'src', 'shared', 'walletAlerts.js'), 'utf8');
assert.ok(
    /activeWallet\?\.format\s*===\s*['"]counterwallet-legacy['"]/.test(walletAlerts),
    'walletAlerts.js gates the legacy alert on active wallet format',
);
assert.ok(/legacy-format/.test(walletAlerts), 'walletAlerts.js registers the legacy-format alert entry');
assert.ok(/onMigrateToBip39/.test(walletAlerts), 'walletAlerts.js arms the legacy alert with onMigrateToBip39');
for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const shellSrc = readFileSync(appPath, 'utf8');
    assert.ok(
        /buildWalletAlerts\(\{[^}]*\},\s*\{[\s\S]*?onMigrateToBip39: \(\) => setUnlockedView\('migrate-bip39'\)/.test(shellSrc),
        `${shell} App.jsx builds the menu Alerts panel from walletAlerts.js and arms the legacy alert`,
    );
}

// --- 5. Three-shell App.jsx wiring ----------------------------------

for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const app = readFileSync(appPath, 'utf8');
    assert.ok(app.includes('MigrateToBip39'), `${shell} App.jsx imports MigrateToBip39`);
    assert.ok(
        app.includes("'import-freewallet'"),
        `${shell} App.jsx tracks the import-freewallet onboarding step`,
    );
    assert.ok(
        app.includes("'migrate-bip39'"),
        `${shell} App.jsx tracks the migrate-bip39 sub-route`,
    );
    assert.ok(
        /variant=['"]freewallet['"]/.test(app),
        `${shell} App.jsx renders ImportWallet with variant="freewallet"`,
    );
    assert.ok(
        /<WalletDetails[\s\S]*?onMigrateToBip39=\{/.test(app),
        `${shell} App.jsx threads onMigrateToBip39 to Wallet details`,
    );
    assert.ok(
        /unlockedView\s*===\s*['"]migrate-bip39['"]/.test(app),
        `${shell} App.jsx renders the migrate-bip39 branch`,
    );
}

console.log(
    'OK: freewallet migration smoke (one onboarding import entry + ImportWallet wallet type + legacy deep route + MigrateToBip39 verified-backup wizard + shared legacy alert + unlocked sub-route)',
);
