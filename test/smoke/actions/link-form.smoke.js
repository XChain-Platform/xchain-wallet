// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Phase 4, Step 13 of 23: LINK two-panel creation form
// (§42.8.1).

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { flows } from '../../../packages/core/src/index.js';
import { COMMON_ACTIONS, PROTOCOL_ONLY_ACTIONS } from '../../../packages/core/src/registry/actions.js';
import { surfacesEntry } from '../_action-entries.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

const formPath = join(sharedRoutes, 'LinkForm.jsx');
assert.ok(existsSync(formPath), 'LinkForm.jsx exists');
const src = readFileSync(formPath, 'utf8');

assert.ok(/export function LinkForm\b/.test(src),
    'LinkForm is a named export');

// Layout 3 (U93): Action 1 and Action 2 cards each carry a network picker
// and an action number; the old Network A / Network B panels are gone.
assert.ok(/function ActionCard\b/.test(src), 'LinkForm uses an ActionCard sub-component');
assert.ok(/number="1"/.test(src) && /number="2"/.test(src),
    'LinkForm renders the Action 1 and Action 2 cards');
assert.ok(!/Network A|Network B/.test(src), 'LinkForm no longer renders Network A / Network B panels');

// The form's own Network decides where the LINK is submitted; there is no
// submit-on choice.
assert.ok(/const submitChainId = formChainId;/.test(src),
    'LinkForm submits on the form Network');
assert.ok(!/submitOn|Submit the link on/.test(src),
    'LinkForm has no submit-on selector');

// Decoded preview: calls getActionByIndex per side.
for (const call of [
    'messaging.getActionByIndex',
    'messaging.getAddressesByChain',
    'messaging.linkAction',
    'messaging.linkActionHw',
]) {
    assert.ok(src.includes(call), `LinkForm calls ${call}`);
}

// HW vs software signing branches.
assert.ok(/SignCredentials/.test(src), 'LinkForm uses SignCredentials');
assert.ok(/isHwSource/.test(src), 'LinkForm imports isHwSource for HW branching');

// Review stage: form goes form -> review -> submitting, never directly
// to submitting. Signing is gated by the review stage.
assert.ok(/'form' \| 'review' \| 'submitting' \| 'done'/.test(src),
    "LinkForm stage type includes 'review'");
assert.ok(/handleReview/.test(src),
    'LinkForm has a handleReview handler (form submit goes to review, not directly to broadcast)');
assert.ok(/setStage\('review'\)/.test(src),
    "LinkForm transitions to 'review' stage on form submit");
// The sign/broadcast path must only be reachable from handleSubmit, not handleReview.
assert.ok(/handleSubmit/.test(src),
    'LinkForm has a handleSubmit handler for the actual broadcast');
// Extract just the handleReview function body by slicing from its declaration to the
// next top-level function declaration, then verify linkAction is absent from that slice.
const reviewFnStart = src.indexOf('function handleReview');
const submitFnStart = src.indexOf('function handleSubmit');
assert.ok(reviewFnStart !== -1 && submitFnStart !== -1 && reviewFnStart < submitFnStart,
    'handleReview is declared before handleSubmit');
const reviewFnBody = src.slice(reviewFnStart, submitFnStart);
assert.ok(!reviewFnBody.includes('linkAction'),
    'handleReview body does not call linkAction (signing is gated by review)');
// Confirm Standard carries the two decoded previews as facts, without the
// retired bespoke review rows.
assert.ok(/<ConfirmActionModal/.test(src),
    'watcher review uses the shared Confirm Standard modal');
assert.ok(/label: t\('screen\.linkForm\.action1', undefined, 'Action 1'\)[\s\S]*?decodePreview\(preview1\.action\)/.test(src),
    'Confirm facts show the first decoded action');
assert.ok(/label: t\('screen\.linkForm\.action2', undefined, 'Action 2'\)[\s\S]*?decodePreview\(preview2\.action\)/.test(src),
    'Confirm facts show the second decoded action');
assert.ok(!/Side [AB] decoded/.test(src),
    'Review stage carries no decoder jargon in its labels');
assert.ok(!/JSON\.stringify\(action\)/.test(src),
    'decodePreview never falls back to raw action JSON');
// Network fee row from estimateNativeSendFee.
assert.ok(/estimateNativeSendFee/.test(src),
    'LinkForm imports and uses estimateNativeSendFee for the Network fee row');
assert.ok(/networkFee=\{feeEstimate\?\.coinAmount && feeCoinTicker \? \{[\s\S]*?ticker: feeCoinTicker/.test(src),
    'Confirm Standard receives the known Network fee');

// --- Core flow ---

assert.equal(typeof flows.linkAction, 'function',
    'flows.linkAction re-exported');
await assert.rejects(
    async () => flows.linkAction({}),
    /linkAction: coin1 is required/,
    'linkAction guards coin1',
);
await assert.rejects(
    async () => flows.linkAction({ coin1: 'BTC' }),
    /linkAction: coin2 is required/,
    'linkAction guards coin2',
);
await assert.rejects(
    async () => flows.linkAction({ coin1: 'BTC', coin2: 'DOGE' }),
    /linkAction: coin1ActionIndex must be a non-empty integer string/,
    'linkAction guards coin1ActionIndex',
);
await assert.rejects(
    async () => flows.linkAction({ coin1: 'BTC', coin2: 'DOGE', coin1ActionIndex: '12' }),
    /linkAction: coin2ActionIndex must be a non-empty integer string/,
    'linkAction guards coin2ActionIndex',
);
await assert.rejects(
    async () => flows.linkAction({
        coin1: 'BTC', coin2: 'BTC', coin1ActionIndex: '5', coin2ActionIndex: '5',
    }),
    /linkAction: cannot link an action to itself/,
    'linkAction rejects identical (coin, action_index) pairs',
);

// --- Background host ---

const bg = readFileSync(join(ext, 'src', 'background', 'createBackgroundHost.js'), 'utf8');
assert.ok(bg.includes("'action.link'"),
    'background host registers action.link');
assert.ok(bg.includes("'action.link.hw'"),
    'background host registers action.link.hw');
assert.ok(/linkAction\b/.test(bg), 'background host imports linkAction');

// --- Shell messaging helpers ---

for (const [shell, msgPath] of [
    ['popup', join(ext, 'src', 'popup', 'messaging.js')],
    ['web', join(web, 'src', 'messaging.js')],
    ['desktop', join(desktop, 'renderer', 'messaging.js')],
]) {
    const m = readFileSync(msgPath, 'utf8');
    assert.ok(/export function linkAction\b/.test(m),
        `${shell} messaging.js exports linkAction`);
    assert.ok(/export function linkActionHw\b/.test(m),
        `${shell} messaging.js exports linkActionHw`);
}

// --- AdvancedActionsForm declares LINK as having a dedicated form ---

const advanced = readFileSync(join(sharedRoutes, 'AdvancedActionsForm.jsx'), 'utf8');
// The dedicated-form set is derived from the registry, so LINK is marked
// when the form derives the set and LINK is authorable and form-backed.
assert.ok(
    /const ACTIONS_WITH_DEDICATED_FORMS = dedicatedFormActions\(\{\s*authorable: \[\.\.\.COMMON_ACTIONS, \.\.\.BTC_EXCLUSIVE_ACTIONS\],\s*protocolOnly: PROTOCOL_ONLY_ACTIONS,/.test(advanced)
        && COMMON_ACTIONS.includes('LINK') && !PROTOCOL_ONLY_ACTIONS.includes('LINK'),
    'AdvancedActionsForm marks LINK as having a dedicated form');

// --- App.jsx wiring (all three shells) ---

for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const app = readFileSync(appPath, 'utf8');
    assert.ok(app.includes('LinkForm'),
        `${shell} App.jsx imports LinkForm`);
    assert.ok(app.includes("'link-form'"),
        `${shell} tracks 'link-form' sub-route`);
    assert.ok(/onLink: \(\) => setUnlockedView\('link-form'\)/.test(app),
        `${shell} ActionsMenu wires onLink → 'link-form'`);
    assert.ok(/<LinkForm\b[\s\S]*?walletId=\{activeWalletId\}/.test(app),
        `${shell} App.jsx mounts <LinkForm> with the active walletId`);
    assert.ok(surfacesEntry(app, 'link', 'Link cross-chain actions'),
        `${shell} ActionsMenu surfaces a "Link cross-chain actions" entry`);
}

console.log(
    'OK: link form smoke (LinkForm §42.8.1 two-panel composer + side-panel decoded preview + submit-on selector + linkAction core flow + bg handlers + 3-shell messaging + 3-shell App.jsx sub-route + ActionsMenu entry + Advanced form dedupe)',
);
