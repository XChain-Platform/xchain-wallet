// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §5.6 slice 4 and G127: the dApp-approval window reuses the
// Confirm Standard body, warning slot and decision buttons.
//
// The point of the slice is that a dApp request and a hand-signed one verify
// themselves through the SAME components, so a rule fixed on one surface is
// fixed on both. What this pins:
//
//   1. Confirm Standard and the bare-payment model are imported from core;
//   2. the whole <ConfirmActionModal> is deliberately NOT nested here - this
//      window already owns its Screen + origin block + Approve/Reject footer;
//   3. pre-flight for a dApp action runs HOST-side via an approval-scoped
//      route, and is never a bridge method a dApp could call itself;
//   4. the Approve gate is the shared predicate, not a second copy;
//   5. every new gate is ADDITIVE - the pre-existing decode/policy blocks
//      still hold, so the slice can never loosen an existing refusal.

import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const signPath = join(wsRoot, 'packages', 'core', 'src', 'shared', 'approval', 'SignApproval.jsx');
const approvalMsgPath = join(wsRoot, 'packages', 'extension', 'src', 'approval', 'messaging.js');
const bridgeSpecDir = join(wsRoot, 'packages', 'connect');

const signSrc = readFileSync(signPath, 'utf8');
const msgSrc = readFileSync(approvalMsgPath, 'utf8');

// Negative assertions run against CODE only. The file documents in prose why
// the modal shell is not reused here, and a naive string search would trip
// over that explanation - which is worth keeping.
const signCode = signSrc
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

// --- 1. Shared Confirm Standard imported from core -----------------------

assert.ok(
    signSrc.includes("barePsbtSendPresentation } from '@xchain-wallet/core/shared/components/PsbtIntentPanel.jsx'"),
    'SignApproval reuses the shared bare-payment model',
);
assert.match(
    signSrc,
    /import \{[\s\S]{0,120}ConfirmButtons,[\s\S]{0,120}ConfirmStandard,[\s\S]{0,120}\} from '@xchain-wallet\/core\/shared\/components\/ConfirmStandard\.jsx'/,
    'SignApproval imports the shared G127 body and decision buttons (the body draws the status and short warning)',
);
assert.match(
    signSrc,
    /import \{ psbtRefusalReason \} from '@xchain-wallet\/core\/shared\/components\/PsbtConfirmScreen\.jsx'/,
    'reuses the §5.5 refusal predicate rather than re-deriving the rule',
);

// --- 2. The modal shell is NOT nested -----------------------------------

assert.doesNotMatch(
    signCode,
    /import \{[^}]*ConfirmActionModal[^}]*\} from/,
    'does NOT import <ConfirmActionModal>: this window is already the confirm surface '
    + '(its own Screen + footer), which is why §5.5 exports the panels separately',
);
assert.doesNotMatch(
    signCode,
    /<ConfirmActionModal[\s/>]/,
    'does NOT render <ConfirmActionModal> (would nest two Screens and two footers)',
);
assert.match(
    signSrc,
    /<Screen\s+variant="small"/,
    'keeps its own popup Screen + approval chrome',
);

// --- 3. Pre-flight is approval-scoped, never a bridge method ------------

assert.match(msgSrc, /export function preflight\(/, 'approval/messaging.js exposes preflight');
assert.match(
    msgSrc,
    /sendMessage\('action\.preflight'/,
    'preflight routes to the host action.preflight handler (SDK stays host-side)',
);
assert.match(signSrc, /\n\s*preflight,\n/, 'SignApproval imports preflight from messaging');
assert.match(
    signSrc,
    /kind === 'signPsbt'[\s\S]{0,120}psbtIntent\.action\?\.actionString/,
    'pre-flight includes readable actions decoded from signPsbt requests',
);

// §4.8: a dApp that could call preflight itself could binary-search balances.
// It must not appear anywhere in the bridge's public surface.
function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === 'dist') continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full, out);
        else if (/\.(js|jsx|json|ts|d\.ts)$/.test(name)) out.push(full);
    }
    return out;
}
for (const file of walk(bridgeSpecDir)) {
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(
        src,
        /\bpreflight\b/,
        `bridge-spec must not expose preflight to dApps (${file})`,
    );
}

// --- 4. One Approve-gate predicate across surfaces ----------------------

assert.match(
    signSrc,
    /import \{ canApproveWithReport, toggleAcknowledged \} from '@xchain-wallet\/core\/shared\/hooks\/useConfirmAction\.js'/,
    'uses the shared §4.2 Approve-gate predicate AND the shared acknowledgement toggle',
);
// This window held its own add-only copy of the acknowledgement setter, which
// made the "Sign anyway" checkbox a one-way latch here exactly as it was in the
// hook. Unifying the GATE (below) while leaving the STATE duplicated is how
// that survived, so pin both.
assert.doesNotMatch(
    signSrc,
    /setAcknowledged\(\(prev\) => \{[\s\S]{0,160}next\.add\(code\)/,
    'the acknowledgement setter must go through toggleAcknowledged, not a local add-only copy',
);
assert.match(
    signSrc,
    /preflightBlocked[\s\S]{0,200}!canApproveWithReport\(preflightState\.report, acknowledged\)/,
    'a blocking pre-flight finding refuses an Approve tap',
);
assert.match(
    signSrc,
    /const acknowledge = \(code\)/,
    'an overridable finding can be acknowledged in-window (§4.2 override UX)',
);

// --- 5. New gates are ADDITIVE ------------------------------------------

// The gates are checked in one place, approveBlockReason, which says
// why a tap sends nothing; each gate still holds Approve. Compare positions
// inside that function so adding a new safety gate cannot age out a byte cap.
const blockReason = signSrc.slice(
    signSrc.indexOf('function approveBlockReason()'),
    signSrc.indexOf('async function handleApprove()'),
);
const orderedGates = [
    'psbtRefusal',
    'needsNativeProtocolFee',
    'preflightBlocked',
    'psbtApprovalBlocked || coSignApprovalBlocked',
    'signInBlocked',
];
assert.ok(
    orderedGates.every((gate, index) => blockReason.indexOf(gate)
        > (index === 0 ? -1 : blockReason.indexOf(orderedGates[index - 1]))),
    'the fee, pre-flight, decode and policy gates are additive and ordered',
);
assert.match(
    signSrc,
    /psbtApprovalBlocked = psbtDecodeFailed \|\| psbtDecodePending/,
    'the pre-existing signPsbt decode gate is untouched',
);

assert.match(
    signSrc,
    /preflightActionString = bareWebsitePayment \|\| websitePaymentError[\s\S]{0,80}?\? null/,
    'a plain coin payment is not sent through protocol pre-flight',
);
assert.match(
    signSrc,
    /const blocked = approveBlockReason\(\);\s*if \(blocked\) \{[\s\S]{0,200}?setBlockedTap\(blocked\)/,
    'Approve stays enabled and answers a blocked tap with its current reason',
);
assert.doesNotMatch(signSrc, /approveDisabled=/,
    'Approve is not disabled while a fee or pre-flight check is pending');
assert.match(
    blockReason,
    /confirmationStatus\?\.overrides\?\.length[\s\S]{0,180}?key: 'signAnyway'/,
    'overridable findings still ask for Sign anyway acknowledgement',
);

// The refusal must key on the decode REASON, not merely on "no action": an
// ordinary payment (NO_OP_RETURN) carries no action and must still sign.
assert.match(
    signSrc,
    /decodeReason: psbtIntent\.actionDecodeReason/,
    'refusal keys on the decode reason so ordinary payments are not false-blocked',
);

// --- 6. Unconditional, with the legacy path DELETED (slice 5) -----------

// The flags are gone (operator decision 2026-07-26): the confirm surface is
// the only path, so there is no slice to read and no legacy summary to fall
// back to. A reintroduced flag or a second local intent component would be a
// regression, not a rollout.
assert.doesNotMatch(
    signSrc,
    /confirmModalSlices|isConfirmModalSliceEnabled|confirmSlice/,
    'no slice flag survives in the approval window',
);
assert.doesNotMatch(
    signSrc,
    /<PsbtIntentPanel/,
    'the raw PSBT panel is not nested under Confirm Standard',
);
assert.match(
    signSrc,
    /const confirmationDecoded = kind === 'signPsbt'[\s\S]{0,300}barePayment\?\.decoded/,
    'a PSBT action or bare payment becomes the shared confirm decoded model',
);
assert.doesNotMatch(
    signSrc,
    /PsbtIntentSummary/,
    'the legacy local summary is deleted, not retained behind a flag',
);

console.log(
    'OK: sign-approval confirm-reuse smoke (§5.6 slice 4 + G127: ConfirmStandard + '
    + 'ConfirmButtons and the PSBT presentation model reused from core; modal shell '
    + 'deliberately not nested; preflight host-side and absent from bridge-spec; shared '
    + 'canApproveWithReport gate; new gates additive; reason-keyed refusal; '
    + 'unconditional with the legacy summary deleted)',
);
