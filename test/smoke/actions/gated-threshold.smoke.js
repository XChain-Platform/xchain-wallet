// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for PC-29 (unlock threshold, GATE_MIN_AMOUNT). Two properties:
//
// 1. THE MAP IS TESTNET-0 AND NULL EVERYWHERE ELSE. A height landing on
//    a mainnet or regtest entry outside a real activation decision makes
//    the wallet emit a ninth FILE field an unupgraded network silently
//    DROPS (the wire is trailing-tolerant; verified 2026-07-25 against
//    the real SDK validator + indexer setActionParams), publishing an
//    immutable file whose threshold is unenforced forever. The three
//    testnets are exempt because the 2026-08-10 fresh testnet genesis
//    reseeds them from block 0 against services that ship PC-29 ungated,
//    so there is no pre-extension history left there to protect. When a
//    mainnet height is finally pinned, update this assertion IN THE SAME
//    CHANGE.
// 2. The publish leg is wired behind the deployment interlock, while the
//    send guard follows thresholds the indexer has already recorded:
//    publish flow emission + form field, below-threshold plain-SEND lane,
//    readiness mirroring, and the TokenDetail display leg.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const read = (...p) => readFileSync(join(wsRoot, ...p), 'utf8');

// ---- 1. Activation map: present, frozen, testnet-0, rest null ---------
const activations = read('packages', 'core', 'src', 'flows', 'protocolActivations.js');
assert.match(activations, /export const GATE_MIN_AMOUNT_ACTIVATION_HEIGHTS = Object\.freeze\(/,
    'activation map exists and is frozen');
const mapBody = activations.split('Object.freeze({')[1].split('})')[0];
const entries = mapBody.split('\n').map((l) => l.trim()).filter((l) => /^'[a-z-]+':/.test(l));
assert.equal(entries.length, 9, 'all nine chain ids enumerated');
const testnetEntries = entries.filter((l) => /^'[a-z]+-testnet':/.test(l));
assert.equal(testnetEntries.length, 3, 'three testnet chain ids enumerated');
for (const line of testnetEntries) {
    assert.match(line, /: 0,?$/,
        `TESTNET GENESIS INVARIANT VIOLATED: ${line} is not active from block 0`);
}
for (const line of entries.filter((l) => !/^'[a-z]+-testnet':/.test(l))) {
    if (/^'[a-z]+-mainnet':/.test(line)) {
        assert.match(line, /: 0,?$/,
            `MAINNET ARMED INVARIANT VIOLATED: ${line} is not active from block 0`);
    } else {
        assert.match(line, /: null,?$/,
            `ACTIVATION INVARIANT VIOLATED: ${line} pins a height outside a real activation decision`);
    }
}
assert.match(activations, /export async function resolveGateMinAmountActive/, 'async resolver exported');

// ---- 2a. Publish flow: gated emission --------------------------------
const publish = read('packages', 'core', 'src', 'flows', 'gatedPublishAction.js');
assert.match(publish, /resolveGateMinAmountActive\(/, 'publish flow checks activation itself (not just the form)');
assert.match(publish, /not active on this chain yet/, 'early emission refused with a reason');
assert.match(publish, /\.\.\.\(gateMinAmount !== null \? \[gateMinAmount\] : \[\]\)/,
    'GATE_MIN_AMOUNT rides as an optional ninth FILE field');
// The second argument is the picked upload method's ceiling (Taproot or Standard).
assert.match(publish, /gateMinAmount,\s*\}(, envelope \? \{ encoding: 'TAPROOT' \} : \{\})?\);/, 'threshold counted in the plaintext ceiling');

// ---- 2b. Size math ----------------------------------------------------
const limits = read('packages', 'core', 'src', 'flows', 'fileSizeLimits.js');
assert.match(limits, /gateMinAmount != null && String\(gateMinAmount\)\.length > 0/,
    'gatedBatchActionString mirrors the optional ninth field');

// ---- 2c. Send guard: below-threshold plain-SEND lane -------------------
const guard = read('packages', 'core', 'src', 'flows', 'gatedSendGuard.js');
assert.match(guard, /export function gatedGroupThreshold/, 'pack-minimum threshold helper exported');
assert.match(guard, /export async function splitGroupsByThreshold/, 'threshold split helper exported');
assert.match(guard, /splitGroupsByThreshold\(\{\s*\n?\s*sdk, to/,
    'prepareGatedSend routes groups through the threshold lane');
assert.doesNotMatch(guard, /resolveGateMinAmountActive/,
    'send-side threshold decisions follow indexer records, not the publish interlock');
assert.ok(guard.split('splitGroupsByThreshold({').length >= 3,
    'gatedSendReadiness mirrors the same lane');
assert.match(guard, /if \(groups\.length === 0\) return null;/,
    'all-below-threshold composes a plain SEND');
assert.match(guard, /GATED_SEND_BELOW_THRESHOLD/, 'dropped packs surface as a warning, not silence');
// 18909: all-required on a failed read attached every key to a recipient
// who may sit below the threshold; the split now refuses the send instead.
assert.doesNotMatch(guard, /return allRequired;\s*\n\s*\}\s*\n\n\s*const requiredGroups/,
    'unreadable destination balance must not degrade to all-required');
assert.match(guard, /if \(amountScaled === null\) throw new Error\(/,
    'an unreadable send amount refuses the send');

// ---- 2d. Readiness plumbing: Send.jsx -> messaging -> host -------------
const send = read('packages', 'core', 'src', 'shared', 'routes', 'Send.jsx');
assert.match(send, /gatedSendReadiness\(\{\s*\n\s*walletId,[\s\S]*?to: toAddress\.trim\(\) \|\| undefined/,
    'Send.jsx feeds destination into the readiness probe');
const host = read('packages', 'extension', 'src', 'background', 'createBackgroundHost.js');
assert.match(host, /gatedSendReadiness\(\{[\s\S]*?to: req\.to,\s*\n\s*amount: req\.amount,/,
    'host handler forwards to/amount to the threshold lane');

// ---- 2e. Publisher form: field behind the gate -------------------------
const form = read('packages', 'core', 'src', 'shared', 'routes', 'GatedPublishForm.jsx');
// The form network follows the picked gate token, so the threshold reads that chain.
assert.match(form, /gateMinAmountScheduledHeight\(selectedChainId\)/, 'form reads the scheduled height (null = hidden)');
assert.match(form, /getIndexerWatermark\(\{ chainId: selectedChainId \}\)/, 'scheduled chains check the live watermark');
assert.match(form, /\{thresholdActive \? \(/, 'threshold input renders only when ACTIVE');
// The copy lives in the English locale; the form renders it through t().
const { en } = await import(join(wsRoot, 'packages', 'core', 'src', 'i18n', 'locales', 'en', 'index.js'));
assert.match(form, /t\('gatedPublish\.thresholdHint'/, 'threshold hint renders through t()');
assert.match(en['gatedPublish.thresholdHint'], /first-access lock, not copy protection/, 'honest security-model copy present');
assert.match(form, /thresholdActive && gateMinAmount\.trim\(\)\s*\n?\s*\? \{ gateMinAmount: gateMinAmount\.trim\(\) \}/,
    'threshold submitted only when active and set');

// ---- 2f. Display leg: listGatedFiles + TokenDetail ---------------------
const content = read('packages', 'core', 'src', 'flows', 'gatedContent.js');
assert.match(content, /row\.gate_min_amount \?\? row\.gateMinAmount/, 'listGatedFiles carries the threshold through');
const detail = read('packages', 'core', 'src', 'shared', 'routes', 'TokenDetail.jsx');
assert.match(detail, /t\('screen\.TokenDetail\.holdAmount', \{ amount: formatWithThousands\(f\.gateMinAmount \|\| '1'\) \}, 'Hold \{amount\}'\)/,
    'locked gallery tiles show the formatted hold-N requirement');
assert.equal(en['screen.TokenDetail.holdAmount'], 'Hold {amount}',
    'locked gallery hold-N copy remains in the English dictionary');
assert.match(detail, /file\.gateMinAmount[\s\S]{0,180}t\('screen\.TokenDetail\.atLeastAmount'[\s\S]{0,180}t\('screen\.TokenDetail\.atLeastOne'/,
    'locked-access copy names the real threshold');
assert.equal(en['screen.TokenDetail.atLeastAmount'], 'at least {amount}',
    'threshold amount copy remains in the English dictionary');
assert.equal(en['screen.TokenDetail.atLeastOne'], 'at least 1',
    'default threshold copy remains in the English dictionary');

console.log('gated-threshold smoke: OK');
