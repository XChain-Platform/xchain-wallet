// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Phase 4, Step 3 of 23: Contract detail page (§42.3).
//
// Asserts:
//   1. ContractDetail.jsx exists and is a single-component named export.
//   2. Loads contract / deploy action / state / balances / executions +
//      addresses for ownership in parallel via messaging helpers.
//   3. Renders the spec-mandated facts (Owner / Published / Gas limit /
//      Status / Holdings) on Details, the code hash and State on their own
//      pages, the execution history (paginated) on Activity, and the
//      action rows.
//   4. Action buttons disable when their optional on* props are omitted
//      Step 3 ships with read-only surface; Steps 5+6 wire signing.
//   5. Core flows guard inputs + call the right SDK method, re-exported
//      from the flows barrel.
//   6. Background host registers five new passthroughs; three shell
//      messaging files expose matching getters.
//   7. App.jsx (popup + web + desktop) tracks 'contract-detail' sub-route;
//      ContractsList.onOpenContract sets contractRef and navigates.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { flows } from '../../../packages/core/src/index.js';
import { en } from '../../../packages/core/src/i18n/locales/en/index.js';
import { withEnglishCopy } from '../_localized-source.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

const detailPath = join(sharedRoutes, 'ContractDetail.jsx');
assert.ok(existsSync(detailPath), 'ContractDetail.jsx exists');

const detailSrc = withEnglishCopy(readFileSync(detailPath, 'utf8'));
const rawDetailSrc = await readFile(detailPath, 'utf8');

// --- 1. Single-component export --------------------------------------

assert.ok(/export function ContractDetail\b/.test(detailSrc), 'ContractDetail is a named export');
assert.equal(
    (detailSrc.match(/^export\s+(function|const|class)\b/gm) || []).length,
    1,
    'ContractDetail.jsx only exports the component',
);

// --- 2. Load path -----------------------------------------------------

for (const fn of [
    'messaging.getContractByActionIndex',
    'messaging.getActionByIndex',
    'messaging.getContractState',
    'messaging.getContractBalance',
    'messaging.getExecutionsForContract',
    'messaging.getAddressesByChain',
]) {
    assert.ok(detailSrc.includes(fn), `ContractDetail calls ${fn}`);
}

// --- 3. Spec-mandated sections ---------------------------------------

// Layout 3 (screen walk 2026-11-14): the facts sit on the Details tab, with
// the code hash on the View code page and the State table on its own page;
// the execution history is the Activity tab.
for (const label of [
    "['Published'",
    "['Gas limit'",
    "['Status'",
    "['Holdings'",
    "factRow('Code hash'",
    'title="View code"',
    'title="View state"',
    '<StateTable state={state} />',
    'aria-label="Contract activity"',
    "id: 'activity'",
]) {
    assert.ok(detailSrc.includes(label), `ContractDetail renders "${label}"`);
}
assert.ok(
    /\[isOwner\s*\?\s*t\('screen\.ContractDetail\.ownerYou'[\s\S]*?:\s*t\('screen\.SharedListDirectory\.owner'/.test(rawDetailSrc),
    'ContractDetail renders the Owner row',
);
assert.equal(en['screen.SharedListDirectory.owner'], 'Owner',
    'ContractDetail Owner row keeps its English copy');

// Owner "(you)" flag when address matches.
assert.ok(/\(you\)/.test(detailSrc), 'ContractDetail flags owner-matches-wallet as "(you)"');
// Pagination uses the shared directional icons so RTL mirrors both controls.
assert.ok(/<Icon\.BackIcon\s*\/>\s*Prev/.test(detailSrc)
    && /Next\s*<Icon\.ForwardIcon\s*\/>/.test(detailSrc),
    'ContractDetail paginates execution history with RTL-aware icons');
// Action rows: the standard actions, then the contract's functions and
// Call by name under a Contract Functions heading.
for (const label of ['title="Deposit"', 'title="Withdraw"', 'title="Contract Functions"', 'title="Call by name"']) {
    assert.ok(detailSrc.includes(label), `ContractDetail renders "${label}" row`);
}

// --- 4. Action rows disable without signing props ---------------------

assert.ok(
    /onExecute\s*\?\s*\(\)\s*=>\s*onExecute\(\{\s*chainId,\s*contractActionIndex\s*\}\)\s*:\s*undefined/.test(detailSrc),
    'Call by name only fires onExecute when the prop is passed',
);
assert.ok(
    /onExecute\s*\?\s*\(\)\s*=>\s*onExecute\(\{\s*chainId,\s*contractActionIndex,\s*method:\s*fn\.name\s*\}\)\s*:\s*undefined/.test(detailSrc),
    'a function row opens the call form with that function chosen',
);
assert.ok(
    /disabled=\{!onExecute\}/.test(detailSrc),
    'function rows and Call by name disable when onExecute is absent',
);
assert.ok(
    /disabled=\{!onDeposit\}/.test(detailSrc) && /disabled=\{!onWithdraw\b/.test(detailSrc),
    'Deposit / Withdraw buttons disable without their props',
);
assert.ok(
    /Contract call, deposit, and withdraw forms are coming/.test(detailSrc),
    'ContractDetail surfaces the "forms are coming" note when no signing props passed',
);

// --- 5. Core flows + guards -------------------------------------------

for (const name of [
    'contractByActionIndex',
    'actionByIndex',
    'contractState',
    'contractBalance',
    'executionsForContract',
]) {
    assert.equal(typeof flows[name], 'function', `flows.${name} is re-exported from core`);
}

await assert.rejects(
    async () => flows.contractByActionIndex({ chainId: 'bitcoin-mainnet' }),
    /contractByActionIndex: sdkRegistry is required/,
    'contractByActionIndex guards sdkRegistry',
);
await assert.rejects(
    async () => flows.contractByActionIndex({ sdkRegistry: {}, chainId: 'bitcoin-mainnet' }),
    /contractByActionIndex: contractActionIndex is required/,
    'contractByActionIndex guards contractActionIndex',
);
await assert.rejects(
    async () => flows.contractState({ sdkRegistry: {}, chainId: 'bitcoin-mainnet' }),
    /contractState: contractActionIndex is required/,
    'contractState guards contractActionIndex',
);
await assert.rejects(
    async () => flows.contractBalance({ sdkRegistry: {}, chainId: 'bitcoin-mainnet' }),
    /contractBalance: contractActionIndex is required/,
    'contractBalance guards contractActionIndex',
);
await assert.rejects(
    async () => flows.executionsForContract({ sdkRegistry: {}, chainId: 'bitcoin-mainnet' }),
    /executionsForContract: contractActionIndex is required/,
    'executionsForContract guards contractActionIndex',
);
await assert.rejects(
    async () => flows.actionByIndex({ sdkRegistry: {}, chainId: 'bitcoin-mainnet' }),
    /actionByIndex: actionIndex is required/,
    'actionByIndex guards actionIndex',
);

// Positive paths: each flow calls the matching SDK method with the
// right argument shape.
{
    let called = null;
    const fakeSdk = { getContract: (...a) => { called = a; return { data: {} }; } };
    await flows.contractByActionIndex({
        sdkRegistry: { get: () => fakeSdk },
        chainId: 'bitcoin-mainnet', contractActionIndex: '42',
    });
    assert.deepEqual(called, ['42']);
}
{
    let called = null;
    const fakeSdk = { getContractState: (...a) => { called = a; return { data: [] }; } };
    await flows.contractState({
        sdkRegistry: { get: () => fakeSdk },
        chainId: 'bitcoin-mainnet', contractActionIndex: '42', key: 'foo',
    });
    assert.deepEqual(called, ['42', 'foo']);
}
{
    let called = null;
    const fakeSdk = { getContractBalance: (...a) => { called = a; return { data: [] }; } };
    await flows.contractBalance({
        sdkRegistry: { get: () => fakeSdk },
        chainId: 'bitcoin-mainnet', contractActionIndex: '42',
    });
    // tick undefined → forwarded undefined to match SDK's default-arg branch
    assert.equal(called[0], '42');
}
{
    let called = null;
    const fakeSdk = { getExecutions: (...a) => { called = a; return { data: [] }; } };
    await flows.executionsForContract({
        sdkRegistry: { get: () => fakeSdk },
        chainId: 'bitcoin-mainnet', contractActionIndex: '42', opts: { page: 3 },
    });
    // getExecutions is (query, type, opts): the explorer route /executions/{QUERY}/{TYPE}
    // REQUIRES the type segment, so a contract's calls must pass 'contract' explicitly.
    // (Passing opts in the type slot sent "[object Object]" and 404'd every load.)
    assert.deepEqual(called, ['42', 'contract', { page: 3 }]);
}

// --- 6. Background host + shell messaging helpers ---------------------

const bg = readFileSync(
    join(ext, 'src', 'background', 'createBackgroundHost.js'), 'utf8',
);
for (const h of [
    "'contracts.byActionIndex'",
    "'actions.byIndex'",
    "'contracts.state'",
    "'contracts.balance'",
    "'executions.forContract'",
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
        'getContractByActionIndex',
        'getActionByIndex',
        'getContractState',
        'getContractBalance',
        'getExecutionsForContract',
    ]) {
        assert.ok(
            new RegExp(`export function ${fn}\\b`).test(m),
            `${shell} messaging.js exports ${fn}`,
        );
    }
}

// --- 7. App.jsx wiring ------------------------------------------------

for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const app = readFileSync(appPath, 'utf8');
    assert.ok(app.includes('ContractDetail'), `${shell} App.jsx imports ContractDetail`);
    assert.ok(app.includes("'contract-detail'"),
        `${shell} tracks the contract-detail sub-route`);
    assert.ok(/setContractRef\(\{\s*chainId:\s*cid,\s*contractActionIndex:/.test(app),
        `${shell} ContractsList.onOpenContract threads chainId + contractActionIndex`);
    // Back is the shell's one navigation history, which returns to the list
    // the detail was opened from.
    assert.ok(/<ContractDetail[\s\S]*?onBack=\{goBack\}/.test(app),
        `${shell} ContractDetail back pops the navigation history`);
}

console.log(
    'OK: contract detail smoke (ContractDetail shared route + five read-only passthroughs + messaging helpers in popup/web/desktop + list to detail nav + function, Call by name, Deposit and Withdraw rows disabled without their handlers)',
);
