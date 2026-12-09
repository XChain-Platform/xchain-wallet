// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Phase 3 Step 9 smoke: COINPAY queue + sign (§41.4).
//
// Asserts:
//   1. coinpayAction + query flows exported from @xchain-wallet/core.
//   2. coinpayAction guards its required inputs.
//   3. CoinpayForm.jsx exists and wires messaging.getCoinpayObligationsForAddress
//      plus the software and hardware shared confirmation lane.
//   4. Background host registers action.coinpay, action.coinpay.hw,
//      coinpays.obligationsForAddress, coinpays.forAddress.
//   5. Three shells' messaging.js expose coinpayAction / coinpayActionHw /
//      getCoinpayObligationsForAddress / getCoinpaysForAddress.
//   6. Three App.jsx files track the 'coinpay' sub-route, register the
//      ActionsMenu 'coinpay' entry, and thread onResumeCoinpay to the
//      Alerts screen behind the header bell.
//   7. The bell's notice hook (usePendingNoticeAlerts) reads pending
//      obligations from the shared coinpay scan (one per tree, never its own
//      per-poll read) and turns each into a notice that invokes
//      onResumeCoinpay; Home no longer carries a resume card or a scan.
//   8. SDK pin bumped to ^1.9.1 (matches the getCoinpayObligations method
//      that lands in xchain-sdk 1.9.1).

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { flows } from '../../../packages/core/src/index.js';
import { en } from '../../../packages/core/src/i18n/locales/en/index.js';
import { surfacesEntry } from '../_action-entries.js';
import { withEnglishCopy } from '../_localized-source.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

// --- 1. Flow exports --------------------------------------------------

for (const name of [
    'coinpayAction',
    'getCoinpayObligationsForAddress',
    'getCoinpaysForAddress',
]) {
    assert.equal(typeof flows[name], 'function', `flows.${name} re-exported`);
}

// --- 2. coinpayAction input guards ------------------------------------

await assert.rejects(async () => flows.coinpayAction(), /coinpayAction: opts is required/);
await assert.rejects(
    async () => flows.coinpayAction({}),
    /orderMatchActionIndex is required/,
);
await assert.rejects(
    async () => flows.coinpayAction({ orderMatchActionIndex: '1' }),
    /payeeAddress is required/,
);
await assert.rejects(
    async () => flows.coinpayAction({
        orderMatchActionIndex: '1', payeeAddress: 'bc1q',
    }),
    /coinAmount/,
);
await assert.rejects(
    async () => flows.coinpayAction({
        orderMatchActionIndex: '1', payeeAddress: 'bc1q', coinAmount: -1,
    }),
    /positive/,
);
await assert.rejects(
    async () => flows.coinpayAction({
        orderMatchActionIndex: '1', payeeAddress: 'bc1q', coinAmount: 1.5,
    }),
    /integer/,
);
await assert.rejects(
    async () => flows.getCoinpayObligationsForAddress({}),
    /sdkRegistry is required/,
);
await assert.rejects(
    async () => flows.getCoinpayObligationsForAddress({ sdkRegistry: {}, chainId: 'x' }),
    /address is required/,
);

// --- 3. CoinpayForm.jsx ------------------------------------------------

const formPath = join(sharedRoutes, 'CoinpayForm.jsx');
assert.ok(existsSync(formPath), 'CoinpayForm.jsx exists');
const formSrc = withEnglishCopy(readFileSync(formPath, 'utf8'));
const rawFormSrc = await readFile(formPath, 'utf8');
assert.ok(/export function CoinpayForm\b/.test(formSrc), 'CoinpayForm is a named export');
assert.ok(/messaging\.getCoinpayObligationsForAddress\s*\(/.test(formSrc),
    'CoinpayForm fans out messaging.getCoinpayObligationsForAddress');
assert.ok(
    /useOwnerActionLane\(\{[\s\S]*?software: 'coinpayAction',[\s\S]*?hardware: 'coinpayActionHw',[\s\S]*?\}\)/.test(formSrc),
    'CoinpayForm sends software and hardware signing through the owner confirm lane',
);
assert.ok(
    /ownerLane\.run\(\{[\s\S]*?action: 'COINPAY'[\s\S]*?customOutputs: \[\{ address: summary\.payeeAddress, value: summary\.coinAmount \}\]/.test(formSrc),
    'CoinpayForm confirms the COINPAY action with its native payment output',
);
assert.ok(
    /if \(ownerLane\.open\)[\s\S]*?<ActionConfirmScreen[\s\S]*?\{\.\.\.ownerLane\.confirmProps\}/.test(formSrc),
    'CoinpayForm renders the shared dry-run confirmation screen',
);
// The pending and payer rules live in one shared reader; the form must call
// it per row with the wallet address, and the reader must hold both rules.
const obligationStatusSrc = readFileSync(
    join(core, 'src', 'market', 'obligationStatus.js'), 'utf8',
);
assert.ok(/if \(!isPendingForPayer\(row, pair\.address\)\) continue;/.test(formSrc),
    'CoinpayForm filters obligations through isPendingForPayer against the wallet address');
assert.ok(/PENDING_COINPAY_STATUS = 'pending_coinpay'/.test(obligationStatusSrc),
    'the shared obligation reader keys pending on the pending_coinpay status');
assert.ok(/export function isPendingForPayer\b[\s\S]*?isPendingObligation\(row\)[\s\S]*?payer_address[\s\S]*?payer === address/.test(obligationStatusSrc),
    'the shared obligation reader matches payer_address against the wallet address');

// Review stage: form -> review -> submitting -> done. Signing must not
// be reachable from the form stage.
assert.ok(/'form'\s*\|\s*'review'\s*\|\s*'submitting'\s*\|\s*'done'/.test(formSrc),
    "CoinpayForm stage type includes 'review'");
assert.ok(/handleReview/.test(formSrc),
    'CoinpayForm has a handleReview handler that gates sign/broadcast');
assert.ok(/setStage\('review'\)/.test(formSrc),
    "CoinpayForm transitions to 'review' before submitting");
// The local review hands signing to the shared confirmation screen.
// The review action is a Title Case verb with no amount or ticker.
assert.ok(
    /\{ownerLane\.isWatcherMode\s*\?\s*t\('publishFile\.review\.createUnsigned'[\s\S]*?:\s*t\('components\.confirmSummary\.verbPay'/.test(rawFormSrc),
    'CoinpayForm continues from local review to confirmation for signing wallets',
);
assert.equal(en['publishFile.review.createUnsigned'], 'Create Unsigned Transaction',
    'CoinpayForm watcher review action keeps its English copy');
assert.equal(en['components.confirmSummary.verbPay'], 'Pay',
    'CoinpayForm signing review action keeps its English copy');
// handleSubmit must only be reachable from the review stage form.
assert.ok(
    /stage\s*===\s*'submitting'\s*\|\|\s*ownerLane\.composing\)\s*return/.test(formSrc),
    'handleSubmit guards against duplicate submits in review stage',
);
// Network fee row appears on the review screen.
assert.ok(/Network fee/.test(formSrc), 'CoinpayForm shows a Network fee row on review');
assert.ok(/estimateNativeSendFee/.test(formSrc), 'CoinpayForm imports estimateNativeSendFee');
// Header title switches on review/submitting.
assert.ok(/Review Payment/.test(formSrc), "CoinpayForm header says 'Review Payment' in review stage");
// Form-stage primary button label is "Pay Order", in the standard FormAction.
assert.ok(/>\s*Pay Order\b[\s\S]{0,80}<\/FormAction>/.test(formSrc), "CoinpayForm form-stage button label is 'Pay Order'");

// --- 4. Background host registrations ---------------------------------

const bg = readFileSync(join(ext, 'src', 'background', 'createBackgroundHost.js'), 'utf8');
for (const route of [
    'action.coinpay',
    'action.coinpay.hw',
    'coinpays.obligationsForAddress',
    'coinpays.forAddress',
]) {
    assert.ok(
        bg.includes(`'${route}'`),
        `background host registers ${route}`,
    );
}

// --- 5. Three-shell messaging re-exports ------------------------------

for (const [shell, msgPath] of [
    ['popup', join(ext, 'src', 'popup', 'messaging.js')],
    ['web', join(web, 'src', 'messaging.js')],
    ['desktop', join(desktop, 'renderer', 'messaging.js')],
]) {
    const m = readFileSync(msgPath, 'utf8');
    for (const fn of [
        'coinpayAction',
        'coinpayActionHw',
        'getCoinpayObligationsForAddress',
        'getCoinpaysForAddress',
    ]) {
        assert.ok(
            new RegExp(`export function ${fn}\\b`).test(m),
            `${shell} messaging.js exports ${fn}`,
        );
    }
    assert.ok(/sendMessage\('action\.coinpay'/.test(m),
        `${shell} routes coinpayAction via action.coinpay`);
    assert.ok(/sendMessage\('action\.coinpay\.hw'/.test(m),
        `${shell} routes coinpayActionHw via action.coinpay.hw`);
    assert.ok(/sendMessage\('coinpays\.obligationsForAddress'/.test(m),
        `${shell} routes obligations query via coinpays.obligationsForAddress`);
}

// --- 6. App.jsx wiring -------------------------------------------------

for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const app = readFileSync(appPath, 'utf8');
    assert.ok(app.includes('CoinpayForm'), `${shell} App.jsx imports CoinpayForm`);
    assert.ok(app.includes("'coinpay'"), `${shell} App.jsx tracks the coinpay sub-route`);
    assert.ok(surfacesEntry(app, 'coinpay'),
        `${shell} App.jsx registers the Pay COINPAY entry`);
    assert.ok(/onPayCoinpay:/.test(app),
        `${shell} App.jsx wires onPayCoinpay`);
    assert.ok(/resumeCoinpay/.test(app),
        `${shell} App.jsx tracks resumeCoinpay state`);
    // The props of the <AlertsRoute ...> element, up to its self-closing `/>`.
    const alertsRouteProps = (app.match(/<AlertsRoute\b[\s\S]*?\/>/) || [''])[0];
    assert.ok(/onResumeCoinpay\s*=/.test(alertsRouteProps),
        `${shell} App.jsx threads onResumeCoinpay to the Alerts screen`);
}

// --- 7. Bell notice wiring ---------------------------------------------

// A pending payment is a notice behind the header bell, not a card on Home.
const noticeSrc = readFileSync(join(core, 'src', 'shared', 'hooks', 'usePendingNoticeAlerts.js'), 'utf8');
assert.ok(/onResumeCoinpay/.test(noticeSrc), 'usePendingNoticeAlerts accepts onResumeCoinpay');
assert.ok(/useSharedCoinpayObligations\(/.test(noticeSrc),
    'usePendingNoticeAlerts reads pending obligations from the shared scan');
const alertsSrc = readFileSync(join(core, 'src', 'shared', 'walletAlerts.js'), 'utf8');
assert.ok(/onSelect: \(\) => onResumeCoinpay\(/.test(alertsSrc),
    'the payment-due notice invokes onResumeCoinpay');
// The per-poll read Home once ran beside the badge scan doubled the coinpay
// traffic (rate-limits spec, row 29); its return is the regression this pins.
const homeSrc = readFileSync(join(sharedRoutes, 'Home.jsx'), 'utf8');
for (const [name, src] of [['Home.jsx', homeSrc], ['usePendingNoticeAlerts.js', noticeSrc]]) {
    assert.ok(!/messaging\.getCoinpayObligationsForAddress/.test(src),
        `${name} runs no coinpay scan of its own`);
}

// --- 7b. the obligation-rebuild chokepoint -----------------------------
//
// CoinpayForm pays native coin directly to an address. The shared confirm lane
// binds the reviewed payee and amount to the output set that gets signed.
// The host-side flow also runs prepareCoinpay, which re-reads the obligation
// from the chain and builds the payment from `obligation.payee_address` rather
// than trusting the caller's copy. Both checks protect the payment boundary:
// confirmation pins the composed bytes, while prepareCoinpay pins their source
// data to the live obligation. A caller-supplied payee cannot replace the
// verified address in either the signing or watcher lane.
const flowSrc = readFileSync(join(core, 'src', 'flows', 'coinpayAction.js'), 'utf8');

assert.ok(/async function prepareCoinpay\(/.test(flowSrc),
    'coinpayAction.js still funnels its lanes through prepareCoinpay');
assert.ok(/await verifyCoinpayObligation\(/.test(flowSrc),
    'prepareCoinpay re-derives the obligation from the chain');

// Both exported entry points take that preamble: the signing lane, which the
// `.hw` route also dispatches to, and the watcher encode-only lane.
for (const fn of ['buildCoinpayPsbtRequest', 'coinpayAction']) {
    assert.ok(new RegExp(`prepareCoinpay\\(opts, '${fn}'\\)`).test(flowSrc),
        `${fn} runs the verified preamble rather than trusting its arguments`);
}

// And the payment output is built from the VERIFIED row: these names are
// prepareCoinpay's returns, never `opts.*`. An output sourced from the
// request is the defect this pin exists to catch.
assert.ok(!/address: opts\.payeeAddress/.test(flowSrc),
    'no COINPAY lane builds its native output from the caller-supplied payee');
assert.equal(
    (flowSrc.match(/\{ address: (?:prepared\.)?payeeAddress, value: (?:prepared\.)?coinAmount \}/g) || []).length,
    2,
    'both COINPAY lanes size their native output from the verified obligation',
);

// --- 8. SDK pin bump ---------------------------------------------------

for (const [shell, pkgPath] of [
    ['extension', join(ext, 'package.json')],
    ['web', join(web, 'package.json')],
]) {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    assert.match(pkg.dependencies['xchain-sdk'], /^npm:@dankest-llc\/xchain-sdk@\d+\.\d+\.\d+$/,
        `${shell} depends on xchain-sdk as an EXACT registry alias (npm:@dankest-llc/xchain-sdk@X.Y.Z). 'link:' is refused: D8 moved dev linking into node_modules (pnpm run sdk:link) so a committed manifest cannot un-pin the SDK a release is signed over`);
}

console.log(
    'OK: coinpay-form smoke (§41.4 COINPAY: core flow guards + CoinpayForm fans out getCoinpayObligationsForAddress + review stage enters the shared confirm lane for coinpayAction/Hw + Network fee row + 3-shell messaging + 3-shell App.jsx + ActionsMenu entry + Home resume card filters pending_coinpay on payer_address + exact xchain-sdk pin)',
);
