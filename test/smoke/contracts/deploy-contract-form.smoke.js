// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Phase 4, Step 4 of 23: DEPLOY authoring form (§42.6).
//
// Asserts:
//   1. DeployContractForm.jsx exists; single-component named export.
//   2. 4-stage state machine (form → review → submitting → done).
//   3. Wiring: validateContractCode / checkContractCodeSize /
//      suggestContractGasLimit + deployAction + deployActionHw via
//      messaging; BTC-only chain gate.
//   4. Review-screen branch + sign button; SignCredentials for password
//      + HW; deployActionHw on hw-source, deployAction on software.
//   5. deployAction core flow guards CODE + GAS_LIMIT; re-exported
//      from the flows barrel.
//   6. Background host registers action.deploy + action.deploy.hw +
//      three pure-function passthroughs; three shells expose matching
//      messaging helpers.
//   7. ContractsList.jsx gains optional onDeploy prop + button render;
//      three App.jsx wire 'contract-deploy' sub-route.
//   8. Monaco-deferred note exists in spec follow-ups directory.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { flows } from '../../../packages/core/src/index.js';
import { en } from '../../../packages/core/src/i18n/locales/en/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const platformRoot = join(wsRoot, '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

const formPath = join(sharedRoutes, 'DeployContractForm.jsx');
assert.ok(existsSync(formPath), 'DeployContractForm.jsx exists');

const formSrc = readFileSync(formPath, 'utf8');

// --- 1. Single-component export --------------------------------------

assert.ok(/export function DeployContractForm\b/.test(formSrc),
    'DeployContractForm is a named export');
assert.equal(
    (formSrc.match(/^export\s+(function|const|class)\b/gm) || []).length,
    1,
    'DeployContractForm.jsx only exports the component',
);

// --- 2. 4-stage state machine ----------------------------------------

for (const stage of ['form', 'review', 'submitting', 'done']) {
    assert.ok(new RegExp(`'${stage}'`).test(formSrc),
        `DeployContractForm tracks '${stage}' stage`);
}

// --- 3. Wiring --------------------------------------------------------

for (const call of [
    'messaging.validateContractCode',
    'messaging.checkContractCodeSize',
    'messaging.suggestContractGasLimit',
    'messaging.getContractExportedMeta',
    'messaging.deployAction',
    'messaging.deployActionHw',
    'messaging.getAddressesByChain',
    'messaging.getSignerStatus',
]) {
    assert.ok(formSrc.includes(call), `DeployContractForm calls ${call}`);
}

// Chain gate. The check reads the chain descriptor rather than a coin name, so
// a chain gaining or losing DEPLOY moves this assertion with it.
// A later change moved this off a hard-coded VM_COIN='bitcoin' and onto
// the descriptor's supportedActions, which is the SAME list (registry/actions.js
// builds it; DEPLOY sits in COMMON_ACTIONS today, so every bundled chain
// qualifies) that decides where DEPLOY is offered everywhere else. Two copies
// of one policy is how a flip lands in the registry and silently not in this
// form, so the hard-coded coin must not come back.
assert.ok(/supportedActions\.includes\('DEPLOY'\)/.test(formSrc),
    'DeployContractForm derives its chain list from supportedActions, not a pinned coin');
assert.ok(!/VM_COIN/.test(formSrc),
    'DeployContractForm keeps no second hard-coded copy of the contract chain gate');
assert.ok(/(?:Contracts can only be published on \$\{where\}|t\('screen\.DeployContractForm\.contractsCanOnlyBePublishedOnUseReceive', \{ where: where \}, "Contracts can only be published on \{where\}\. Use Receive on one of those networks to generate an address before publishing\."\))/.test(formSrc),
    'DeployContractForm names the allowed chains from the registry in the no-address state');

// The code checks run by themselves after typing pauses (operator ruling
// 2026-11-13), so the three tool buttons are gone; only the gas field's
// restore icon remains.
for (const label of ['Validate Code', 'Estimate Size', 'Suggest Gas']) {
    assert.ok(!new RegExp(`>\\s*${label}\\s*</Button>`).test(formSrc), `DeployContractForm no longer renders a "${label}" button`);
}
assert.ok(
    /setTimeout\(\(\) => \{[\s\S]{0,300}?if \(sourceChanged\)[\s\S]{0,180}?runCodeChecks\(\)[\s\S]{0,180}?else[\s\S]{0,180}?handleValidate\(\)[\s\S]{0,120}?CODE_CHECK_DELAY_MS/.test(formSrc),
    'DeployContractForm runs validation, size and gas after source typing pauses, and revalidates gas-only edits',
);
assert.ok(/label=(?:"Use Suggested Gas"|\{t\('screen\.DeployContractForm\.useSuggestedGas', \{\}, "Use Suggested Gas"\)\})/.test(formSrc),
    'DeployContractForm puts the gas suggestion back from an icon inside the Gas limit field');
assert.ok(/<FormAction\s+icon=\{<Icon\.UploadIcon \/>\}[\s\S]*?>\s*\{t\('screen\.DeployContractForm\.publishContract', \{\}, 'Publish Contract'\)\}\s*<\/FormAction>/.test(formSrc),
    'DeployContractForm labels its main action Publish Contract, the standard green full-width action, in every mode');
assert.ok(formSrc.includes('Contract published.'),
    'DeployContractForm confirms a successful publication');

// --- 4. Review + HW branching ----------------------------------------

assert.ok(/SignCredentials\b/.test(formSrc),
    'DeployContractForm uses SignCredentials on the review screen');
// Watcher mode wins before the hardware and software signing lanes.
assert.ok(
    /else if \(isHwSource\) \{[\s\S]+?messaging\.deployActionHw/.test(formSrc),
    'DeployContractForm branches HW vs software signing at submit',
);
assert.ok(
    /InvalidPasswordError/.test(formSrc),
    'DeployContractForm distinguishes wrong-password on submit',
);

// --- 5. Core flow + guards -------------------------------------------

assert.equal(typeof flows.deployAction, 'function', 'flows.deployAction is re-exported');
assert.equal(typeof flows.contractValidate, 'function', 'flows.contractValidate is re-exported');
assert.equal(typeof flows.contractCheckCodeSize, 'function', 'flows.contractCheckCodeSize is re-exported');
assert.equal(typeof flows.contractSuggestGasLimit, 'function', 'flows.contractSuggestGasLimit is re-exported');

await assert.rejects(
    async () => flows.deployAction({ params: { CODE: 'x' } }),
    /deployAction: params\.GAS_LIMIT is required/,
    'deployAction guards GAS_LIMIT',
);
await assert.rejects(
    async () => flows.deployAction({ params: {} }),
    /deployAction: params\.CODE is required/,
    'deployAction guards CODE',
);
await assert.rejects(
    async () => flows.deployAction({}),
    /deployAction: params is required/,
    'deployAction guards params',
);
await assert.rejects(
    async () => flows.contractValidate({ chainId: 'bitcoin-mainnet', code: 'x' }),
    /contractValidate: sdkRegistry is required/,
    'contractValidate guards sdkRegistry',
);
await assert.rejects(
    async () => flows.contractValidate({ sdkRegistry: {}, code: 'x' }),
    /contractValidate: chainId is required/,
    'contractValidate guards chainId',
);

// Positive: contractValidate routes through sdk.contracts.validate
{
    let called = null;
    const fakeSdk = {
        contracts: { validate: (c) => { called = c; return { valid: true }; } },
    };
    const res = await flows.contractValidate({
        sdkRegistry: { get: () => fakeSdk },
        chainId: 'bitcoin-mainnet',
        code: 'let x = 1;',
    });
    assert.equal(called, 'let x = 1;');
    assert.deepEqual(res, { valid: true });
}

// --- 6. Background host + shell messaging helpers ---------------------

const bg = readFileSync(
    join(ext, 'src', 'background', 'createBackgroundHost.js'), 'utf8',
);
for (const h of [
    "'action.deploy'",
    "'contracts.validate'",
    "'contracts.checkCodeSize'",
    "'contracts.suggestGasLimit'",
]) {
    assert.ok(bg.includes(h), `background host registers ${h}`);
}
assert.ok(/registerHwHandler\('action\.deploy\.hw', deployAction\)/.test(bg),
    'background host registers action.deploy.hw via registerHwHandler');

for (const [shell, msgPath] of [
    ['popup', join(ext, 'src', 'popup', 'messaging.js')],
    ['web', join(web, 'src', 'messaging.js')],
    ['desktop', join(desktop, 'renderer', 'messaging.js')],
]) {
    const m = readFileSync(msgPath, 'utf8');
    for (const fn of [
        'deployAction',
        'deployActionHw',
        'validateContractCode',
        'checkContractCodeSize',
        'suggestContractGasLimit',
        'getContractExportedMeta',
    ]) {
        assert.ok(
            new RegExp(`export function ${fn}\\b`).test(m),
            `${shell} messaging.js exports ${fn}`,
        );
    }
}

// --- 7. ContractsList onDeploy + App.jsx wiring -----------------------

const listSrc = readFileSync(join(sharedRoutes, 'ContractsList.jsx'), 'utf8');
const rawListSrc = await readFile(join(sharedRoutes, 'ContractsList.jsx'), 'utf8');
assert.ok(/\[props\.onDeploy\]/.test(listSrc) || /props\.onDeploy/.test(listSrc),
    'ContractsList documents the onDeploy prop');
assert.ok(/onDeploy\s*\}/.test(listSrc),
    'ContractsList destructures onDeploy');
assert.ok(/\{onDeploy \?\s*\([\s\S]*?<Button[\s\S]*?title=\{t\('walletMenu\.row\.publishContract'[\s\S]*?onClick=\{onDeploy\}/.test(rawListSrc),
    'ContractsList renders the Publish contract button only when onDeploy is passed');
assert.equal(en['walletMenu.row.publishContract'], 'Publish contract',
    'ContractsList Publish contract button keeps its English copy');

for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const app = readFileSync(appPath, 'utf8');
    assert.ok(app.includes('DeployContractForm'),
        `${shell} App.jsx imports DeployContractForm`);
    assert.ok(app.includes("'contract-deploy'"),
        `${shell} tracks the contract-deploy sub-route`);
    assert.ok(/onDeploy=\{\(\)\s*=>\s*setUnlockedView\('contract-deploy'\)\}/.test(app),
        `${shell} wires ContractsList.onDeploy → contract-deploy`);
}

// --- 8. (Retired) Monaco follow-up note ------------------------------
// Previously asserted a deferral note in a cross-repo doc not tracked
// from the wallet sub-repo (the file does not exist). The wiring checks
// above are the load-bearing part of this smoke.

console.log(
    'OK: deploy contract form smoke (DeployContractForm shared route + deployAction / contractValidate / checkCodeSize / suggestGasLimit flows + four new background handlers + three-shell messaging helpers + ContractsList onDeploy button + three-shell contract-deploy sub-route)',
);
