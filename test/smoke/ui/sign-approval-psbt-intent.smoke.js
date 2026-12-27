// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §21.2 / §48: signPsbt approval intent cross-check.
//
// A signPsbt approval that showed only a truncated raw hex string would be
// unverifiable, so a compromised dApp could swap in a drain PSBT
// undetected. The approval decodes the PSBT (via the psbt.parse host
// route) and feeds the decoded action into Confirm Standard. A bare payment
// becomes a native send after wallet-owned change is removed. Source-level
// checks pin that wiring and ensure the raw lists stay gone.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const signPath = join(wsRoot, 'packages', 'core', 'src', 'shared', 'approval', 'SignApproval.jsx');
const approvalMsgPath = join(wsRoot, 'packages', 'extension', 'src', 'approval', 'messaging.js');

const signSrc = readFileSync(signPath, 'utf8');
const msgSrc = readFileSync(approvalMsgPath, 'utf8');

// --- 1. Approval messaging exposes parsePsbt -> psbt.parse ---------------

assert.match(msgSrc, /export function parsePsbt\(/, 'approval/messaging.js exports parsePsbt');
assert.match(msgSrc, /sendMessage\('psbt\.parse'/, 'parsePsbt routes to the psbt.parse host handler');

// --- 2. SignApproval imports + decodes the PSBT --------------------------

assert.match(signSrc, /\n\s*parsePsbt,\n/, 'imports parsePsbt from messaging');
assert.match(
    signSrc,
    /if \(kind !== 'signPsbt'\) return undefined;/,
    'PSBT-decode effect short-circuits for non-signPsbt kinds',
);
assert.match(signSrc, /parsePsbt\(\{ chainId, psbtHex: psbtHexForSign \}\)/, 'decodes via parsePsbt');
assert.match(
    signSrc,
    /getAddressesByChain\(walletId\)/,
    'fetches own addresses to distinguish change from external recipients',
);

// --- 3. The opaque truncated-hex summary is gone -------------------------

assert.doesNotMatch(
    signSrc,
    /truncate\(inner\.psbtHex/,
    'the signPsbt SignSummary branch no longer dumps a truncated psbtHex string',
);
assert.doesNotMatch(signSrc, /function truncate\(/, 'the now-unused truncate helper is removed');

// --- 4. Decoded intent renders, gated on signPsbt ------------------------

assert.match(
    signSrc,
    /const confirmationDecoded = kind === 'signPsbt'[\s\S]{0,300}barePayment\?\.decoded/,
    'decoded actions and bare payments enter the shared confirm model',
);
assert.match(signSrc, /barePsbtSendPresentation/, 'uses the shared bare-payment decoder');
assert.doesNotMatch(signSrc, /<PsbtIntentPanel/, 'does not render a raw PSBT inventory');
assert.doesNotMatch(signSrc, /PsbtIntentSummary/, 'the legacy local summary is gone');

const panelSrc = readFileSync(join(wsRoot, 'packages', 'core', 'src', 'shared', 'components', 'PsbtIntentPanel.jsx'), 'utf8');

assert.match(signSrc, /exactNetworkFeeSats\(psbtIntent\.decomposed\)/,
    'derives the exact fee from the PSBT that will be signed');
assert.match(panelSrc, /!own\.has\(output\.address\)/,
    'leaves wallet-owned change out of a bare payment');
assert.doesNotMatch(panelSrc, /data-testid="psbt-input"/, 'raw input rows are removed');
assert.doesNotMatch(panelSrc, /data-testid="psbt-output"/, 'raw output rows are removed');

// --- 5. Fails loud when decode is impossible -----------------------------

// A parse failure must warn (role="alert"), never silently fall back to hex.
assert.match(panelSrc, /role="alert"/, 'undecodable PSBT renders an alert');
assert.match(
    panelSrc,
    /psbtIntentPanel\.thisTransactionCouldNotBe|This transaction couldn't be decoded, so the wallet can't show you what it does/,
    'alert explains the transaction could not be decoded',
);

// --- 6. Approval is held until the decode settles (F1) -------------------
// Approving before the intent renders would be approving un-verified
// effects, and a failed decode must hard-block. Both gates funnel through
// approvalBlocked, which is used in the Approve handler AND the button.
assert.match(signSrc, /psbtDecodePending\s*=\s*\n?\s*kind === 'signPsbt' &&[\s\S]*psbtIntent\.loading/,
    'holds approval while the PSBT decode is still in flight');
assert.match(signSrc, /psbtApprovalBlocked = psbtDecodeFailed \|\| psbtDecodePending/,
    'combines the failed and pending gates');
// G130, reaffirmed by the operator 2026-11-29 over the 2026-11-23 ruling:
// Approve is never disabled; every gate, a blocking pre-flight finding
// included, answers a blocked tap with the reason and sends nothing.
const blockReason = signSrc.slice(
    signSrc.indexOf('function approveBlockReason()'),
    signSrc.indexOf('async function handleApprove()'),
);
assert.match(blockReason, /if \(psbtApprovalBlocked \|\| coSignApprovalBlocked\)/,
    'the shared Approve block reason includes the decode gate');
assert.match(signSrc, /const blocked = approveBlockReason\(\);\s*if \(blocked\) \{[\s\S]{0,500}?return;/,
    'a blocked tap says why and sends nothing');
assert.deepEqual(
    signSrc.match(/approveDisabled=/g) || [],
    [],
    'Approve is never disabled, a blocking pre-flight finding included (G130)',
);

// --- 7. Co-sign approvals get the same gate (WYSIWYS parity) -------------
// A coSign request the wallet already knows is undecodable or out-of-policy
// (the summary even says the co-signer will refuse it) must not leave
// Approve clickable; the pending-preview state also holds approval.
assert.match(signSrc, /coSignApprovalBlocked\s*=\s*\n?\s*kind === 'coSign' &&/,
    'derives a coSign approval gate');
assert.match(signSrc, /coSignApprovalBlocked[\s\S]*coSignPreview\.loading/,
    'coSign gate holds while the preview is loading');
assert.match(signSrc, /coSignApprovalBlocked[\s\S]*decodeOk/,
    'coSign gate blocks on a failed decode');
assert.match(signSrc, /coSignApprovalBlocked[\s\S]*policyOk/,
    'coSign gate blocks on an out-of-policy request');
assert.match(blockReason, /if \(psbtApprovalBlocked \|\| coSignApprovalBlocked\)/,
    'both kind gates funnel into the one Approve block reason (G130)');

console.log('sign-approval-psbt-intent smoke OK');
