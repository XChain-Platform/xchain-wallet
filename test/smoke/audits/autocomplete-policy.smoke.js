// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withEnglishCopy } from '../../helpers/englishSource.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const routes = join(root, 'packages', 'core', 'src', 'shared', 'routes');
const settings = join(root, 'packages', 'core', 'src', 'shared', 'components', 'settings');
const ui = join(root, 'packages', 'core', 'src', 'ui');

// The runner reads wallet source with t('key') calls swapped for their English text;
// applying the same swap here gives the same text when this file runs alone.
function source(directory, file) {
    return withEnglishCopy(readFileSync(join(directory, file), 'utf8'));
}

const createWallet = source(routes, 'CreateWallet.jsx');
const importWallet = source(routes, 'ImportWallet.jsx');
const migrateWallet = source(routes, 'MigrateToBip39.jsx');
const pairWallet = source(routes, 'PairPartnerWallet.jsx');
const locked = source(routes, 'Locked.jsx');
const addressList = source(routes, 'AddressList.jsx');
const backupSection = source(settings, 'BackupSection.jsx');
const addressField = source(ui, 'AddressField.jsx');
const addressCombobox = source(ui, 'AddressCombobox.jsx');

// Create and Import also run in add mode, where the one Vault password field asks for the
// open vault's existing password: current-password there, new-password when creating the vault.
const ADD_AWARE = String.raw`autoComplete=\{mode === 'add' \? 'current-password' : 'new-password'\}`;
for (const [name, text] of [
    ['create password', createWallet],
    ['import password', importWallet],
]) {
    assert.match(text, new RegExp(String.raw`value=\{password\}[\s\S]{0,300}?${ADD_AWARE}`),
        `${name} uses current-password in add mode and new-password otherwise`);
    assert.match(
        text,
        /value=\{confirm\}[\s\S]{0,300}?autoComplete="new-password"/,
        `${name} confirmation uses new-password`,
    );
}

// The recovery phrase upgrade adds to the open vault under its existing
// password, with no confirmation.
assert.match(
    migrateWallet,
    /value=\{password\}[\s\S]{0,300}?autoComplete="current-password"/,
    'migration password uses current-password',
);
assert.doesNotMatch(migrateWallet, /value=\{confirm\}/, 'the migration asks for no confirmation');

// The two-phone pairing opens from Settings with the vault already open, so
// its field is the vault's existing password, with no confirmation.
assert.match(
    pairWallet,
    /value=\{password\}[\s\S]{0,300}?autoComplete="current-password"/,
    'paired-wallet password uses current-password',
);
assert.doesNotMatch(pairWallet, /value=\{confirm\}/, 'paired-wallet password has no confirmation field');

assert.match(
    locked,
    /name="username"[\s\S]{0,120}?value="xchain-wallet"[\s\S]{0,120}?autoComplete="username"[\s\S]{0,120}?hidden/,
    'unlock supplies a hidden username token',
);
assert.match(
    locked,
    /name="password"[\s\S]{0,420}?autoComplete="current-password"/,
    'unlock uses current-password',
);

// The field's own props end where its in-box actions (Paste, Scan QR) begin,
// or at its closing tag when it has none.
const recoveryPhrase = importWallet.match(/<Textarea[\s\S]{0,1200}?id="xc-mnemonic"[\s\S]{0,2400}?(?:actions=|\/>)/)?.[0] || '';
assert.match(recoveryPhrase, /autoComplete="off"/, 'recovery phrase disables autocomplete');
assert.match(recoveryPhrase, /spellCheck=\{false\}/, 'recovery phrase disables spellcheck');
assert.match(recoveryPhrase, /autoCapitalize="off"/, 'recovery phrase disables autocapitalize');
assert.match(recoveryPhrase, /autoCorrect="off"/, 'recovery phrase disables autocorrect');

const backupPhrase = backupSection.match(
    /<Textarea[\s\S]{0,500}?placeholder="Recovery phrase, words separated by spaces"[\s\S]{0,500}?\/>/,
)?.[0] || '';
assert.match(backupPhrase, /autoComplete="off"/, 'backup test phrase disables autocomplete');
assert.match(backupPhrase, /spellCheck=\{false\}/, 'backup test phrase disables spellcheck');

const privateKey = addressList.match(/<Input[\s\S]{0,1200}?label="WIF private key"[\s\S]{0,1200}?\/>/)?.[0] || '';
assert.match(privateKey, /autoComplete="off"/, 'private key disables autocomplete');
assert.match(privateKey, /spellCheck=\{false\}/, 'private key disables spellcheck');

assert.match(addressField, /autoComplete="off"/, 'address fields disable autocomplete');
assert.match(addressCombobox, /autoComplete="off"/, 'address comboboxes disable autocomplete');

console.log('autocomplete-policy smoke OK');
