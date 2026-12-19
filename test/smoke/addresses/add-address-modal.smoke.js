// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Smoke: the "Add address" affordance opens a batch-generate page with
// four fields (coin, type, purpose, count) and derives that many
// addresses sequentially, as receive or dispenser addresses per the
// selected purpose.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const sharedRoutes = join(here, '..', '..', '..', 'packages', 'core', 'src', 'shared', 'routes');

const modalPath = join(sharedRoutes, 'AddAddressModal.jsx');
assert.ok(existsSync(modalPath), 'AddAddressModal.jsx exists');
const modal = readFileSync(modalPath, 'utf8');
const localeRoot = join(sharedRoutes, '..', '..', 'i18n', 'locales', 'en');
const screenCopy = readFileSync(join(localeRoot, 'screens', 'g02b.js'), 'utf8');
const importWalletCopy = readFileSync(join(localeRoot, 'importWallet.js'), 'utf8');
const addressListCopy = readFileSync(join(localeRoot, 'addressList.js'), 'utf8');

// Four fields: coin (the icon-bearing NetworkField, U59), type, purpose,
// number of addresses.
assert.ok(/<NetworkField\b/.test(modal) && /label=\{t\('importWallet\.wif\.coin'/.test(modal),
    'modal has a Coin field rendered via NetworkField (shows coin icons)');
assert.match(importWalletCopy, /'importWallet\.wif\.coin': 'Coin'/, 'the Coin field keeps its English copy');
assert.ok(/label=\{t\('addressList\.detail\.type'/.test(modal), 'modal has a Type field');
assert.match(addressListCopy, /'addressList\.detail\.type': 'Type'/, 'the Type field keeps its English copy');
assert.ok(/label=\{t\('screen\.AddAddressModal\.purpose'/.test(modal), 'modal has a Purpose field');
assert.match(screenCopy, /"screen\.AddAddressModal\.purpose": "Purpose"/, 'the Purpose field keeps its English copy');
assert.ok(/label=\{t\('screen\.AddAddressModal\.numberOfAddresses'/.test(modal), 'modal has a count field');
assert.match(screenCopy, /"screen\.AddAddressModal\.numberOfAddresses": "Number of addresses"/, 'the count field keeps its English copy');

// Purpose offers receive (default) and dispenser, and only renders when
// the shell's messaging exposes generateDispenserAddress.
assert.ok(/useState\(\/\*\* @type \{'receive' \| 'dispenser'\} \*\/ \('receive'\)\)/.test(modal),
    'purpose defaults to receive');
assert.ok(/value="receive"/.test(modal) && /value="dispenser"/.test(modal),
    'purpose offers Receive and Dispenser options');
assert.ok(/typeof messaging\.generateDispenserAddress === 'function'/.test(modal),
    'the Purpose field is gated on the shell exposing generateDispenserAddress');

// Coin options come from the account's chains; type options follow the
// selected chain's address types; changing the coin resets the type.
assert.ok(/coinOptions/.test(modal) && /chainRegistry\.get\(cid\)/.test(modal),
    'coin options derive from the account chainIds via the registry');
assert.ok(/useSupportedAddressTypes\(selected/.test(modal) && /offeredTypes\.map/.test(modal),
    'type options follow the selected coin address types the SDK can generate');
assert.ok(/function changeCoin/.test(modal) && /defaultAddressType/.test(modal),
    'changing the coin resets the type to that chain default');

// Sequential batch generation (parallel would race on the next BIP44
// index), branching to the dispenser flow when that purpose is picked.
assert.ok(/for \(let i = 0; i < n; i \+= 1\)/.test(modal),
    'generates count addresses in a sequential loop');
assert.ok(/purpose === 'dispenser'[\s\S]*?messaging\.generateDispenserAddress[\s\S]*?messaging\.generateReceiveAddress/.test(modal),
    'the generate call branches on purpose between dispenser and receive flows');
assert.ok(/await generate\(\{[\s\S]*?walletId,[\s\S]*?chainId: effectiveChainId,[\s\S]*?accountId,[\s\S]*?addressType: effectiveAddressType,[\s\S]*?\}\)/.test(modal),
    'each iteration awaits the selected flow with walletId + chainId + accountId + addressType');

// An account with no addresses must still be offered the chains
// that are active on the current network, or it can never derive a first
// address anywhere. a later change moved the union into flows.offerableChainIds so
// the Import-WIF picker can share it instead of re-deriving it.
assert.ok(/flowsLib\.offerableChainIds\(\{ occupied: chainIds, settings, chainRegistry \}\)/.test(modal),
    'coin options are the union of the account chains and the active chains');
assert.ok(/offeredChainIds/.test(modal),
    'the union feeds the coin option list');

// Page semantics (0375b8f): renders as its own Screen with a back-arrow
// PageHeader, same pattern as Import address, not an overlay dialog.
assert.ok(/<Screen variant=\{variant\} header=\{header\} footer=\{footer\}>/.test(modal)
    && /<PageHeader[\s\S]*?title=\{t\('screen\.AddAddressModal\.title'/.test(modal),
    'renders as a page with a back-navigable header');
assert.match(screenCopy, /"screen\.AddAddressModal\.title": "Add Addresses"/, 'the page title keeps its English copy');
assert.ok(/const footer = coinOptions\.length > 0 \? \([\s\S]*?<form aria-label=\{t\('screen\.AddAddressModal\.generateAddresses'[\s\S]*?onSubmit=\{handleGenerate\}>/.test(modal)
    && /<FormPage[\s\S]*?onSubmit=\{handleGenerate\}/.test(modal),
    'keeps Generate pinned in the Screen footer while both submit paths share one handler');
assert.match(screenCopy, /"screen\.AddAddressModal\.generateAddresses": "Generate addresses"/,
    'the footer form label keeps its English copy');

// AddressList opens the modal from the "Add address" menu item and
// refreshes the list after a successful batch.
const alPath = join(sharedRoutes, 'AddressList.jsx');
const al = readFileSync(alPath, 'utf8');
assert.ok(/import \{ AddAddressModal[^}]*\}/.test(al), 'AddressList imports AddAddressModal');
assert.ok(/setShowAddModal\(true\)/.test(al), 'the Add-address menu item opens the modal');
assert.ok(/<AddAddressModal[\s\S]*?onGenerated=\{\(\) => setReloadKey/.test(al),
    'AddressList renders the modal and refreshes the list on generate');

// The Import-WIF picker offered only occupied chains, so import
// dead-ended on an empty account exactly as Add-address used to.
assert.ok(/flowsLib\.offerableChainIds\(\{[\s\S]*?occupied: Object\.keys\(addressesByChain \|\| \{\}\)/.test(al),
    'the Import-WIF chain picker offers the active chains too');
assert.ok(/chainIds=\{wifChainIds\}/.test(al),
    'the Import-WIF ChainPicker is fed the widened list');

// Home and Receive both name the empty state; both must now
// offer the cure rather than pointing at each other.
const home = readFileSync(join(sharedRoutes, 'Home.jsx'), 'utf8');
assert.ok(!/Use Receive to generate one/.test(home),
    'Home no longer dead-ends the empty state on a pointer to Receive');
assert.ok(/<AddAddressModal[\s\S]*?onGenerated=\{\(\) => setHomeReloadKey/.test(home),
    'Home opens Add addresses and refetches balances once one lands');

const receive = readFileSync(join(sharedRoutes, 'Receive.jsx'), 'utf8');
// The smoke runner swaps t('key') for its English text; a direct run reads the key.
assert.ok(/noAddresses \?[\s\S]*?actionLabel=(?:\{t\('receive\.generateAnAddress'\)\}|"Generate an Address")[\s\S]*?setAddAddressOpen\(true\)/.test(receive),
    'Receive renders a generate CTA when the account holds no address anywhere');
assert.ok(readFileSync(join(sharedRoutes, '..', '..', 'i18n', 'locales', 'en', 'receive.js'), 'utf8')
    .includes("'receive.generateAnAddress': 'Generate an Address'"),
    'the generate CTA reads Generate an Address');
assert.ok(/function handleAddressesGenerated|const handleAddressesGenerated/.test(receive)
    && /if \(chainId\) selectReceiveChain\(chainId\)/.test(receive)
    && /setReloadKey\(\(k\) => k \+ 1\)/.test(receive)
    && /<AddAddressModal[\s\S]*?onGenerated=\{handleAddressesGenerated\}/.test(receive),
    'Receive switches to a generated receive chain and reloads its address list');

console.log('add-address-modal smoke OK');
