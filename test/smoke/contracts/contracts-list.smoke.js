// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Phase 4, Step 2 of 23: Contracts nav item + browse
// landing (§42.2).
//
// Asserts:
//   1. ContractsList.jsx exists and is a single-component named export.
//   2. Three sections render: "My contracts (published by me)",
//      "My interactions (deposits / withdrawals)", "Browse all contracts".
//   3. Wiring uses messaging.getContractsForSource per BTC address,
//      getDepositsForAddress + getWithdrawalsForAddress for the
//      interactions union, getContractsBrowseAll for the browse section.
//      Deduplicates by CONTRACT_ACTION_INDEX; sorts newest-block-first.
//   4. Chain gating: the no-address-on-a-DEPLOY-chain state surfaces a clear message.
//   5. Core flows guard inputs + call the right SDK methods per lane,
//      re-exported from the flows barrel.
//   6. Background host registers five explorer passthroughs; three
//      shell messaging files expose matching getters.
//   7. App.jsx (popup + web + desktop) imports ContractsList, tracks
//      'contracts-list' sub-route, and wires Home's onContracts prop
//      through a BTC-address gate (useBtcAddressesPresent).

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { flows } from '../../../packages/core/src/index.js';
import { en } from '../../../packages/core/src/i18n/locales/en/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');
const sharedHooks = join(core, 'src', 'shared', 'hooks');

const listPath = join(sharedRoutes, 'ContractsList.jsx');
const hookPath = join(sharedHooks, 'useBtcAddressesPresent.js');
assert.ok(existsSync(listPath), 'ContractsList.jsx exists');
assert.ok(existsSync(hookPath), 'useBtcAddressesPresent.js exists');

const listSrc = readFileSync(listPath, 'utf8');
const rawListSrc = await readFile(listPath, 'utf8');
const hookSrc = readFileSync(hookPath, 'utf8');

// --- 1. Single-component export --------------------------------------

assert.ok(/export function ContractsList\b/.test(listSrc), 'ContractsList is a named export');
assert.equal(
    (listSrc.match(/^export\s+(function|const|class)\b/gm) || []).length,
    1,
    'ContractsList.jsx only exports the component',
);

// --- 2. Three sections ------------------------------------------------

// One list at a time, picked by the operator-ruled icon tabs above it.
assert.ok(
    /<Icon\.GridIcon \/>\{t\('components\.listPickerScreen\.tabAll'/.test(rawListSrc),
    'All contracts tab uses its translation key',
);
assert.equal(en['components.listPickerScreen.tabAll'], 'All',
    'All contracts tab keeps its English copy');
// The smoke runner's English-copy loader swaps t('key') for its English text,
// and a bare node run reads the call itself, so either form passes.
assert.ok(
    /<Icon\.UserIcon \/>(?:\{t\('routes\.contractsList\.myContracts'\)\}|My Contracts)</.test(listSrc),
    'My Contracts tab uses its translation key',
);
assert.ok(
    /<Icon\.DollarIcon \/>\{t\('screen\.ContractsList\.interactions'/.test(rawListSrc),
    'Interactions tab uses its translation key',
);
assert.equal(en['screen.ContractsList.interactions'], 'Interactions',
    'Interactions tab keeps its English copy');

// --- 3. Messaging wiring + row merging --------------------------------

assert.ok(
    /messaging\.getContractsForSource/.test(listSrc),
    'ContractsList calls messaging.getContractsForSource for the My contracts section',
);
assert.ok(
    /messaging\.getDepositsForAddress/.test(listSrc)
        && /messaging\.getWithdrawalsForAddress/.test(listSrc),
    'ContractsList calls both deposits + withdrawals for the interactions union',
);
assert.ok(
    /messaging\.getContractsBrowseAll/.test(listSrc),
    'ContractsList calls messaging.getContractsBrowseAll for the Browse all section',
);
assert.ok(
    /messaging\.getAddressesByChain/.test(listSrc),
    'ContractsList loads wallet addresses before querying per network',
);
assert.ok(
    /contract_action_index/.test(listSrc),
    'ContractsList dedupes interactions by CONTRACT_ACTION_INDEX',
);
assert.ok(
    /b\.latestBlock\s*-\s*a\.latestBlock|newestFirst/.test(listSrc),
    'ContractsList sorts rows newest-block-first',
);
assert.ok(
    /searchPlaceholder=\{t\('routes\.addressList\.search'[\s\S]*?searchLabel="Search contracts"/.test(rawListSrc),
    'ContractsList renders a client-side search input',
);
assert.equal(en['routes.addressList.search'], 'Search',
    'ContractsList search input keeps its English placeholder');

// --- 4. Chain gating + empty states -----------------------------------

// a later change flipped this from a pin to a ban. The gate has ONE home, the
// descriptor's supportedActions as registry/actions.js builds it (DEPLOY sits
// in COMMON_ACTIONS today, so contracts cover BTC, LTC and DOGE); a private
// VM_COIN copy here is what made the browse surface miss the day contracts
// opened to LTC/DOGE, so the constant must not come back. The list is asked of
// the LIVE registry through useChainIdsWithAction('DEPLOY'), never snapshotted
// at module scope, so a synced descriptor reaches it without a restart.
assert.ok(
    !/VM_COIN\s*=/.test(listSrc) && !/byCoin\(/.test(listSrc),
    'ContractsList must not re-pin a hard-coded VM_COIN or select networks byCoin; ask the registry',
);
assert.ok(
    /useChainIdsWithAction\('DEPLOY'\)/.test(listSrc),
    'ContractsList derives its network list from descriptors advertising DEPLOY',
);
assert.ok(
    !/^const\s+\w+\s*=\s*chainRegistry\s*\.?\s*supportedChains\(\)/m.test(listSrc),
    'ContractsList must not freeze the network list at module scope; the registry hot-swaps after import',
);
assert.ok(
    /Contracts require an address on a network that supports them/.test(listSrc),
    'ContractsList explains the no-address state without naming a single coin',
);
// Action labels are names, not sentence parts: a parenthesised list of them or
// a label with "-only" glued on reads as jargon once rendered.
assert.ok(
    !/\(\{actionDisplayLabel\('DEPLOY'\)\}/.test(listSrc)
        && !/\{actionDisplayLabel\('EXECUTE'\)\}-only/.test(listSrc),
    'ContractsList does not build its explanatory sentences out of action labels',
);
assert.ok(
    !/Contract calls that don&apos;t move funds aren&apos;t listed/.test(listSrc),
    'ContractsList no longer carries the fund-neutral calls note under the Interactions tab',
);
assert.ok(
    /Published contracts appear here after you publish one\./.test(listSrc),
    'ContractsList surfaces the empty "My contracts" state once for the section',
);
assert.ok(
    /emptyText=\{t\('screen\.ContractsList\.noContractInteractionsBody',\s*\{\s*deposit:\s*actionDisplayLabel\('DEPOSIT'\),\s*withdraw:\s*actionDisplayLabel\('WITHDRAW'\)\.toLowerCase\(\)/.test(rawListSrc),
    'ContractsList surfaces the empty "My interactions" state once for the section',
);
assert.equal(
    en['screen.ContractsList.noContractInteractionsBody'],
    '{deposit} and {withdraw} actions appear here after one of your addresses interacts with a contract.',
    'ContractsList My interactions empty state keeps its English copy',
);
assert.ok(
    /Published and indexed contracts appear here after one is created\./.test(listSrc),
    'ContractsList surfaces the empty "Browse all" state once for the section',
);
assert.ok(
    /Couldn't load contracts/.test(listSrc),
    'ContractsList surfaces per-chain load errors without blocking other networks',
);

// --- 4b. useBtcAddressesPresent hook ----------------------------------

assert.ok(/export function useBtcAddressesPresent/.test(hookSrc),
    'useBtcAddressesPresent is a named export');
assert.ok(/byCoin\(['"]bitcoin['"]\)/.test(hookSrc),
    'hook resolves BTC network IDs from the registry');
assert.ok(/messaging\.getAddressesByChain/.test(hookSrc),
    'hook loads addresses via messaging.getAddressesByChain');
assert.ok(/return present|setPresent/.test(hookSrc),
    'hook exposes a boolean/null gate');

// --- 5. Core flows ----------------------------------------------------

for (const name of [
    'contractsForSource',
    'contractsForAddress',
    'contractsBrowseAll',
    'depositsForAddress',
    'withdrawalsForAddress',
]) {
    assert.equal(typeof flows[name], 'function', `flows.${name} is re-exported from core`);
}

await assert.rejects(
    async () => flows.contractsForSource({ chainId: 'bitcoin-mainnet' }),
    /contractsForSource: sdkRegistry is required/,
    'contractsForSource guards sdkRegistry',
);
await assert.rejects(
    async () => flows.contractsForSource({ sdkRegistry: {}, chainId: 'bitcoin-mainnet' }),
    /contractsForSource: address is required/,
    'contractsForSource guards address',
);
await assert.rejects(
    async () => flows.contractsBrowseAll({ sdkRegistry: {} }),
    /contractsBrowseAll: chainId is required/,
    'contractsBrowseAll guards chainId',
);
await assert.rejects(
    async () => flows.depositsForAddress({ sdkRegistry: {}, chainId: 'bitcoin-mainnet' }),
    /depositsForAddress: address is required/,
    'depositsForAddress guards address',
);
await assert.rejects(
    async () => flows.withdrawalsForAddress({ sdkRegistry: {}, chainId: 'bitcoin-mainnet' }),
    /withdrawalsForAddress: address is required/,
    'withdrawalsForAddress guards address',
);

// Positive path: contractsForSource calls sdk.getContracts(addr, 'source', opts).
{
    let called = null;
    const fakeSdk = { getContracts: (...args) => { called = args; return { data: [] }; } };
    const sdkRegistry = { get: () => fakeSdk };
    await flows.contractsForSource({
        sdkRegistry, chainId: 'bitcoin-mainnet', address: 'bc1qfake', opts: { limit: 5 },
    });
    assert.deepEqual(called, ['bc1qfake', 'source', { limit: 5 }]);
}
// contractsBrowseAll calls sdk.getContracts(null, null, opts).
{
    let called = null;
    const fakeSdk = { getContracts: (...args) => { called = args; return { data: [] }; } };
    const sdkRegistry = { get: () => fakeSdk };
    await flows.contractsBrowseAll({
        sdkRegistry, chainId: 'bitcoin-mainnet', opts: { page: 2 },
    });
    assert.deepEqual(called, [null, null, { page: 2 }]);
}
// deposits/withdrawals route through their SDK methods with 'address' type.
{
    let dep = null; let wth = null;
    const fakeSdk = {
        getDeposits: (...a) => { dep = a; return { data: [] }; },
        getWithdrawals: (...a) => { wth = a; return { data: [] }; },
    };
    const sdkRegistry = { get: () => fakeSdk };
    await flows.depositsForAddress({ sdkRegistry, chainId: 'bitcoin-mainnet', address: 'bc1q' });
    await flows.withdrawalsForAddress({ sdkRegistry, chainId: 'bitcoin-mainnet', address: 'bc1q' });
    assert.equal(dep[1], 'address');
    assert.equal(wth[1], 'address');
}

// --- 6. Background host + shell messaging helpers ---------------------

const bg = readFileSync(
    join(ext, 'src', 'background', 'createBackgroundHost.js'), 'utf8',
);
for (const h of [
    "'contracts.forSource'",
    "'contracts.forAddress'",
    "'contracts.browseAll'",
    "'deposits.forAddress'",
    "'withdrawals.forAddress'",
]) {
    assert.ok(bg.includes(h), `background host registers ${h}`);
}

for (const [shell, msgPath] of [
    ['popup', join(ext, 'src', 'popup', 'messaging.js')],
    ['web', join(web, 'src', 'messaging.js')],
    ['desktop', join(desktop, 'renderer', 'messaging.js')],
]) {
    const m = readFileSync(msgPath, 'utf8');
    for (const fn of [
        'getContractsForSource',
        'getContractsForAddress',
        'getContractsBrowseAll',
        'getDepositsForAddress',
        'getWithdrawalsForAddress',
    ]) {
        assert.ok(
            new RegExp(`export function ${fn}\\b`).test(m),
            `${shell} messaging.js exports ${fn}`,
        );
    }
    assert.ok(/sendMessage\('contracts\.forSource'/.test(m),
        `${shell} messaging routes forSource via contracts.forSource`);
    assert.ok(/sendMessage\('contracts\.browseAll'/.test(m),
        `${shell} messaging routes browse via contracts.browseAll`);
}

// --- 7. App.jsx wiring + contract-chain gate --------------------------

// The Contracts nav came off the shared BTC-address hook and on to
// useVmAddressesPresent, which asks the registry which chains advertise DEPLOY.
// The shared hook is still right for Staking / multisig / co-signer accounts,
// which stay Bitcoin-exclusive, so both hooks are expected in these files - the
// gate that must NOT be hasBtcAddress is the Contracts one specifically.
for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const app = readFileSync(appPath, 'utf8');
    assert.ok(app.includes('ContractsList'), `${shell} App.jsx imports ContractsList`);
    assert.ok(app.includes('useVmAddressesPresent'),
        `${shell} App.jsx uses the contract-chain address gate hook`);
    assert.ok(app.includes("'contracts-list'"),
        `${shell} tracks the contracts-list sub-route`);
    assert.ok(/\bhasVmAddress\b/.test(app),
        `${shell} keeps the contract-chain address gate for the Contracts row`);
    assert.ok(!/onContracts=\{/.test(app),
        `${shell} passes no onContracts to Home`);
}

// --- 8. Contracts is a wallet menu row gated on a contract-chain address --
// Home has no bottom action row; the wallet menu's Contracts row carries
// the contract-chain gate.

const homeSrc = readFileSync(join(sharedRoutes, 'Home.jsx'), 'utf8');
assert.ok(!/\bonContracts\b/.test(homeSrc), 'Home carries no Contracts button of its own');
const walletMenuSrc = readFileSync(join(sharedRoutes, '..', 'walletMenu.js'), 'utf8');
assert.ok(/id: 'contracts-list', labelKey: 'walletMenu\.row\.contracts', icon: 'ContractIcon', gate: 'vm'/.test(walletMenuSrc),
    'the wallet menu Contracts row is gated on a contract-chain address');

console.log(
    'OK: contracts list smoke (ContractsList shared route + five explorer passthroughs + messaging helpers in popup/web/desktop + BTC-address gate via useBtcAddressesPresent + Home onContracts wiring)',
);
