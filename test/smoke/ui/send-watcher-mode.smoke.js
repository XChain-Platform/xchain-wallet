// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §20 / G040: Send.jsx watcher-mode branch (Step 2 of 3).
//
// After Cluster X Step 3, the ResultScreen is a shared component
// This smoke pins the Send.jsx integration only (hook + submit handler
// + done-stage routing). The component's render shape lives in the
// dedicated `watcher-result-panel.smoke.js`.
//
// Pins:
//   - flows/buildSendPsbt.js exports an encode-only helper that requires
//     the encoder, not a signer / password / vault.
//   - flows/index.js re-exports buildSendPsbt.
//   - createBackgroundHost destructures buildSendPsbt and registers
//     `action.send.psbt`.
//   - All three messaging shims expose `buildSendPsbtRequest` calling
//     `action.send.psbt`.
//   - Send.jsx waits for and reads this wallet's own walletMode (§20),
//     branches the submit handler to `messaging.buildSendPsbtRequest`,
//     swaps the password / HW block for an explanatory hint at review,
//     and renders the shared `<ResultScreen>` in the done stage
//     when the result envelope carries `psbtHex` instead of a `txid`.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');

const flowSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'flows', 'buildSendPsbt.js'),
    'utf8',
);
const flowsIndexSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'flows', 'index.js'),
    'utf8',
);
const hostSrc = readFileSync(
    join(wsRoot, 'packages', 'extension', 'src', 'background', 'createBackgroundHost.js'),
    'utf8',
);
const popupShimSrc = readFileSync(
    join(wsRoot, 'packages', 'extension', 'src', 'popup', 'messaging.js'),
    'utf8',
);
const webShimSrc = readFileSync(
    join(wsRoot, 'packages', 'web', 'src', 'messaging.js'),
    'utf8',
);
const desktopShimSrc = readFileSync(
    join(wsRoot, 'packages', 'desktop', 'renderer', 'messaging.js'),
    'utf8',
);
const sendSrc = readFileSync(
    join(wsRoot, 'packages', 'core', 'src', 'shared', 'routes', 'Send.jsx'),
    'utf8',
);

// ─── 1. flows/buildSendPsbt.js ------------------------------------

assert.match(flowSrc, /export async function buildSendPsbt\(opts\)/, 'flow exports buildSendPsbt');
// PC-26: the SEND actionData first passes the gated-send guard, which
// rewrites a gated tick's send into BATCH(SEND, MESSAGE); createAction
// then serializes whichever shape survived.
assert.match(flowSrc, /let actionData = \{ action: 'SEND', params \}/, 'builds SEND action data');
assert.match(flowSrc, /prepareGatedSend\(\{/, 'runs the gated-send guard (PC-26)');
assert.match(flowSrc, /sdk\.actions\.createAction\(actionData\)/, 'creates the action string from the guarded actionData');
assert.match(flowSrc, /encoder\.createTx\(\{/, 'calls encoder.createTx');
assert.match(flowSrc, /psbtHex: encoded\.psbt,/, 'returns psbtHex');
// Watcher mode never broadcasts. Guard against accidental signing / broadcast.
assert.doesNotMatch(flowSrc, /import [\s\S]*signers\//, 'flow does not import any signer module');
assert.doesNotMatch(flowSrc, /signer\.signPsbt/, 'no signer.signPsbt call in the flow');
assert.doesNotMatch(flowSrc, /\.broadcastTx\(/, 'no broadcastTx call in the flow');
assert.doesNotMatch(flowSrc, /\bunlockWallet\(/, 'no unlockWallet call in the flow');

// ─── 2. flows/index.js re-export --------------------------------

assert.match(
    flowsIndexSrc,
    /export \{ buildSendPsbt \} from '\.\/buildSendPsbt\.js';/,
    'flows/index re-exports buildSendPsbt',
);

// ─── 3. createBackgroundHost wiring -----------------------------

assert.match(hostSrc, /\n\s*buildSendPsbt,\n/, 'host destructures buildSendPsbt from flows');
const handlerIdx = hostSrc.indexOf("host.register('action.send.psbt'");
assert.notEqual(handlerIdx, -1, 'action.send.psbt handler registered');
const handlerBlock = hostSrc.slice(handlerIdx, handlerIdx + 320);
// PC-26: the handler also passes the vault - read-only gatedKeys access
// for the send guard. Still no unlock, no signer, no broadcast.
assert.match(handlerBlock, /vault, chainRegistry, sdkRegistry/, 'handler uses vault (gatedKeys read) + chainRegistry + sdkRegistry deps');
assert.match(handlerBlock, /buildSendPsbt\(\{ \.\.\.req, vault, chainRegistry, sdkRegistry: exportSdkRegistry\(sdkRegistry\) \}\)/, 'handler forwards to buildSendPsbt');
// The old "no vault at all" guard became "vault but no unlock": the
// watcher path must still never unlock, sign, or broadcast.
assert.doesNotMatch(handlerBlock, /unlockWallet|sessionSigner|signerPool/, 'handler never unlocks or signs');

// ─── 4. Three messaging shims -----------------------------------

for (const [name, src] of [
    ['popup', popupShimSrc],
    ['web', webShimSrc],
    ['desktop', desktopShimSrc],
]) {
    assert.match(
        src,
        /export function buildSendPsbtRequest\(opts\)/,
        `${name} shim exports buildSendPsbtRequest`,
    );
    assert.match(
        src,
        /sendMessage\('action\.send\.psbt', opts\)/,
        `${name} shim routes to action.send.psbt`,
    );
}

// ─── 5. Send.jsx watcher branch ---------------------------------

// Send reads readiness and mode from one settings snapshot so the signing
// form cannot render while a watcher setting is still loading. §20 Cluster X
// Step 3: ResultScreen extracted to
// `shared/components/ResultScreen.jsx`.
assert.match(
    sendSrc,
    /import \{ ResultScreen \} from '\.\.\/components\/ResultScreen\.jsx';/,
    'Send.jsx imports the shared ResultScreen',
);
assert.match(
    sendSrc,
    /walletModeKnown: walletModeReady,\s*\} = useWalletMode\(walletId\);/,
    'waits for and derives watcher mode from this wallet\'s own mode (§20)',
);
assert.match(
    sendSrc,
    /if \(!walletModeReady\) \{\s*return wrap\(<ListPage><p className=\{styles\.hint\}>\{t\('common\.loading'\)\}<\/p><\/ListPage>\);\s*\}/,
    'does not render a signing-capable route before wallet mode is known',
);
assert.match(
    sendSrc,
    /messaging\.buildSendPsbtRequest\(base\)/,
    'submit handler routes through buildSendPsbtRequest in watcher mode',
);
assert.match(
    sendSrc,
    /<FormAction[\s\S]{0,600}>\s*\{t\('send\.title'\)\}\s*<\/FormAction>/,
    'the standard form action remains Send in watcher mode',
);
assert.match(
    sendSrc,
    /<ConfirmStandard[\s\S]{0,1000}\{isWatcherMode \? \([\s\S]{0,220}t\('common\.watcherBuildsUnsigned'\)/,
    'Confirm Standard explains that watcher approval builds an unsigned transaction',
);
assert.match(sendSrc, /<ConfirmStandard\b[\s\S]{0,800}warning=\{reviewWarning\}/,
    'watcher review keeps its short warning after the details (G127 revised 2026-11-16)');
assert.match(sendSrc, /<ConfirmDecisionFooter\b[\s\S]{0,400}approveLoading=\{stage === 'submitting'\}/,
    'watcher review docks the shared button pair, Approve never disabled (G130)');
// §20 Cluster W FOLLOWUP 3 (closed at v0.239.0): when the source address is
// HW-paired AND watcher mode is on, an extra StatusMessage explains that the
// pairing here is decorative and the same HW device must be paired on the
// Signer-mode wallet to actually sign the PSBT.
assert.match(
    sendSrc,
    /t\('send\.watcherHardware'/,
    'watcher-mode HW-source hint pins vendor name',
);
assert.match(
    sendSrc,
    /device: fromAddress\.source === 'trezor'[\s\S]{0,160}t\('send\.device\.ledger'\)/,
    'hint redirects user to pair on Signer wallet',
);
assert.match(
    sendSrc,
    /if \(result\?\.psbtHex && !txid\) \{[\s\S]+?<ResultScreen/,
    'done stage renders the shared ResultScreen when result.psbtHex is set',
);

// ─── 6. ResultScreen no longer defined inline ------------

assert.doesNotMatch(
    sendSrc,
    /function ResultScreen\(/,
    'ResultScreen must be the shared component, not a local function',
);
assert.doesNotMatch(
    sendSrc,
    /encodeXcwChunks/,
    'Send.jsx no longer imports / uses encodeXcwChunks (lives in ResultScreen)',
);
assert.doesNotMatch(
    sendSrc,
    /encodeBbqrPsbtFrames/,
    'Send.jsx no longer imports / uses encodeBbqrPsbtFrames (lives in ResultScreen)',
);

console.log('send-watcher-mode smoke OK');
