// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for: the sentence a user reads before signing comes from the
// SDK's describer, applied to what was actually COMPOSED.
//
// Two halves, and each was a real defect:
//
//   1. PROVENANCE. §1.1 requires the confirm surface to render "from
//      decoder.parse() of an action string, never from form state or a
//      caller's claimed intent". Every migrated form used to build its own
//      `decoded` from ITS OWN form params and pass it down, so a surface that
// hand-builds wire params (the VOTE mirror hazard) would describe
//      the form's version of events while signing the encoder's. The host now
//      describes the composed action string and carries it in the envelope.
//
//   2. WHICH DESCRIBER. The wallet kept a local copy of the describer the SDK
//      owns (§3.2). It had drifted: 13 actions to the SDK's 30, so a dApp
//      asking to sign an ORDER, a STAKE or a VOTE got "no plain-English
//      summary is available" on the approval screen - and it applies none of
//      §3.5's display hardening, on the one signing surface whose params an
//      ATTACKER writes.
//
// The local describer legitimately survives as the in-form DRAFT preview
// (synchronous, form state by definition, nothing signs from it). What this
// smoke forbids is a SIGNING surface reading it.

import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const shared = join(wsRoot, 'packages', 'core', 'src', 'shared');
const read = (...p) => readFileSync(join(wsRoot, ...p), 'utf8');

// --- 1. the host describes the COMPOSED action, via the SDK ----------

const composeSrc = read('packages', 'core', 'src', 'flows', 'composeActionForConfirm.js');
assert.match(composeSrc, /sdk\.decoder\.describe\(parsed,/,
    'composeActionForConfirm describes via sdk.decoder.describe');
assert.match(composeSrc, /ownAddresses: \[\.\.\.own\]/,
    '§3.2 extended ctx: own addresses reach the describer so a self-send is marked');
assert.ok(!/from '\.\.\/decoder\/actionDecoder\.js'/.test(composeSrc),
    'the host no longer imports the wallet-local describer');
// The describer must read what parse() returned, not the caller's actionData:
// that ordering IS the guarantee.
const describeIdx = composeSrc.indexOf('sdk.decoder.describe(');
const parseIdx = composeSrc.indexOf('sdk.decoder.parse(');
assert.ok(parseIdx > -1 && describeIdx > parseIdx,
    'describe consumes the parse of the composed action string');

// --- 2. no confirm call site re-describes from form state ------------

const routesDir = join(shared, 'routes');
const files = [
    ...readdirSync(routesDir).filter((f) => f.endsWith('.jsx')).map((f) => join(routesDir, f)),
    join(shared, 'components', 'PlaceOrderPanel.jsx'),
];

const offenders = [];
let confirmScreens = 0;
for (const path of files) {
    const src = readFileSync(path, 'utf8');
    const idx = src.indexOf('<ActionConfirmScreen');
    if (idx === -1) continue;
    confirmScreens++;
    const el = src.slice(idx, src.indexOf('/>', idx) + 2);
    if (/\bdecoded=/.test(el)) offenders.push(path.split('/').pop());
}
assert.equal(offenders.length, 0,
    `these confirm surfaces still pass a locally-described intent:\n  ${offenders.join('\n  ')}`);
// A floor, so a broken locator cannot make this pass by finding nothing.
assert.ok(confirmScreens >= 25,
    `expected 25+ confirm call sites in the sweep, saw ${confirmScreens}`);

// --- 3. the screen prefers the envelope, and has no other source -----

const screenSrc = read('packages', 'core', 'src', 'shared', 'components', 'ActionConfirmScreen.jsx');
// (c) narrowed this from "the envelope verbatim" to "the envelope, or a
// derivation of it that adds nothing of its own". A BET action carries its
// outcome as an INDEX, so the host's decode can only ever say "outcome 0",
// and a market's own labels are the one thing a caller genuinely knows that
// the composed bytes do not. withOutcomeLabels annotates that index and
// cannot replace it - the index stays in the sentence, the label is
// neutralized and quoted, and a decode with no outcome row comes back
// untouched (test/unit/shared/utils/betOutcomeLabels.test.js).
assert.match(screenSrc, /const decoded = withOutcomeLabels\(composed\?\.decoded, outcomeLabels\);/,
    'the intent the screen renders is derived from the HOST envelope and nothing else');
assert.match(screenSrc, /decoded=\{decoded\}/,
    'the confirm screen passes that derived intent down');
// No OTHER source may reach the prop: the whole was a caller-
// supplied intent standing in for the composed one.
const decodedSources = screenSrc.match(/^\s*(const decoded|decoded=).*$/gm) || [];
assert.equal(decodedSources.length, 2,
    `exactly one derivation and one use of \`decoded\`, saw:\n  ${decodedSources.join('\n  ')}`);

// Send keeps its form mounted while compose is pending. Its confirmation
// summary must therefore use the same frozen request as compose, not whatever
// recipients the draft holds when the host answers.
const sendSrc = read('packages', 'core', 'src', 'shared', 'routes', 'Send.jsx');
const sendSnapshotIdx = sendSrc.indexOf('confirmSendSnapshotRef.current = createSendConfirmSnapshot({');
const sendComposeIdx = sendSrc.indexOf('compose: () => messaging.composeForConfirm(sendBase)');
assert.ok(sendSnapshotIdx > -1 && sendComposeIdx > sendSnapshotIdx,
    'Send freezes confirmation fields from sendBase before composing that request');
const sendConfirmBlock = sendSrc.slice(
    sendSrc.indexOf('if (confirmModalOpen) {'),
    sendSrc.indexOf('// Why the review', sendSrc.indexOf('if (confirmModalOpen) {')),
);
assert.match(sendConfirmBlock, /const snapshot = confirmSendSnapshotRef\.current;/,
    'Send confirmation reads the frozen compose snapshot');
assert.match(sendConfirmBlock, /recipients: snapshotLegs\.map/,
    'Send confirmation recipient rows come from the frozen compose snapshot');
assert.ok(!/recipients: sendLegs\.map/.test(sendConfirmBlock),
    'Send confirmation does not rebuild recipient rows from the live draft');

const sweepSrc = read('packages', 'core', 'src', 'shared', 'routes', 'SweepForm.jsx');
const sweepSnapshotIdx = sweepSrc.indexOf('sweepConfirmSnapshotRef.current = { destination: actionParams.DESTINATION };');
const sweepComposeIdx = sweepSrc.indexOf('compose: () => messaging.composeForConfirm');
assert.ok(sweepSnapshotIdx > -1 && sweepComposeIdx > sweepSnapshotIdx,
    'Sweep freezes its destination before composing the request');
const sweepConfirmBlock = sweepSrc.slice(
    sweepSrc.indexOf('if (confirmModalOpen) {'),
    sweepSrc.indexOf('// Why the review', sweepSrc.indexOf('if (confirmModalOpen) {')),
);
assert.match(sweepConfirmBlock, /const snapshot = sweepConfirmSnapshotRef\.current;/,
    'Sweep confirmation reads the frozen compose snapshot');
assert.ok(!/recipient: actionParams\.DESTINATION/.test(sweepConfirmBlock),
    'Sweep confirmation does not read the live destination');

for (const [route, snapshotName] of [
    ['DestroyForm.jsx', 'destroyConfirmSnapshotRef'],
    ['MintForm.jsx', 'mintConfirmSnapshotRef'],
]) {
    const routeSrc = read('packages', 'core', 'src', 'shared', 'routes', route);
    const snapshotIdx = routeSrc.indexOf(`${snapshotName}.current =`);
    const composeIdx = routeSrc.indexOf('await confirmAction.confirm({', snapshotIdx);
    assert.ok(snapshotIdx > -1 && composeIdx > snapshotIdx,
        `${route} freezes its compose and confirmation fields before composing`);
    const confirmStart = routeSrc.indexOf('if (confirmModalOpen) {');
    const confirmEnd = routeSrc.indexOf('if (sourcePickerOpen) {', confirmStart);
    const confirmBlock = routeSrc.slice(confirmStart, confirmEnd);
    assert.ok(confirmBlock.includes(`const snapshot = ${snapshotName}.current;`),
        `${route} reads its frozen snapshot in the confirmation block`);
    assert.ok(!/actionParams\.|String\(amount\)|ticker\.trim\(\)|destination\.trim\(\)/.test(confirmBlock),
        `${route} confirmation does not rebuild signed intent from live form state`);
}

const messageSrc = read('packages', 'core', 'src', 'shared', 'routes', 'ComposeMessage.jsx');
assert.match(messageSrc, /messageConfirmSnapshotRef\.current = \{ destination: base\.destination \};[\s\S]*?actionConfirm\.run/,
    'Message freezes the composed destination before opening confirmation');
assert.match(messageSrc, /handshakeConfirmSnapshotRef\.current = \{ destination \};[\s\S]*?handshakeLane\.run/,
    'The handshake lane freezes the destination it composes');
for (const [start, end, snapshot] of [
    ['if (handshakeLane.open) {', '// confirm page, rendered', 'handshakeConfirmSnapshotRef'],
    ['if (actionConfirm.open) {', '// Address-book picker', 'messageConfirmSnapshotRef'],
]) {
    const block = messageSrc.slice(messageSrc.indexOf(start), messageSrc.indexOf(end, messageSrc.indexOf(start)));
    assert.ok(block.includes(`const snapshot = ${snapshot}.current;`), `${snapshot} is read by its confirm block`);
    assert.ok(!block.includes('toAddress.trim()'), `${snapshot} confirm block does not read the live destination`);
}

const listSrc = read('packages', 'core', 'src', 'shared', 'routes', 'ListCreateForm.jsx');
const transferSnapshotIdx = listSrc.indexOf(
    'transferConfirmSnapshotRef.current = { destination: params.DESTINATION };',
);
const transferComposeIdx = listSrc.indexOf('const next = await lane.run({', transferSnapshotIdx);
assert.ok(transferSnapshotIdx > -1 && transferComposeIdx > transferSnapshotIdx,
    'List transfer freezes its destination before composing the request');
const transferKindIdx = listSrc.indexOf("kind: 'listTransfer'");
const transferConfirmStart = listSrc.lastIndexOf('if (lane.open) {', transferKindIdx);
const transferConfirmBlock = listSrc.slice(
    transferConfirmStart,
    listSrc.indexOf('if (sourcePickerOpen) {', transferKindIdx),
);
assert.match(transferConfirmBlock, /const snapshot = transferConfirmSnapshotRef\.current;/,
    'List transfer confirmation reads the frozen compose snapshot');
assert.ok(!/recipient: newOwner/.test(transferConfirmBlock),
    'List transfer confirmation does not read the live destination');

const pollSrc = read('packages', 'core', 'src', 'shared', 'routes', 'CreatePollForm.jsx');
const pollConfirmStart = pollSrc.indexOf('if (actionConfirm.open) {');
const pollConfirmBlock = pollSrc.slice(
    pollConfirmStart,
    pollSrc.indexOf('if (sourcePickerOpen) {', pollConfirmStart),
);
assert.match(pollConfirmBlock, /confirmAction\.composed\?\.voteParams/,
    'Create Poll confirmation reads the host-composed vote params');
assert.ok(!/pollParams\.|pollConfirmFacts|question\.trim\(\)/.test(pollConfirmBlock),
    'Create Poll confirmation does not rebuild facts from live editor state');

const betSrc = read('packages', 'core', 'src', 'shared', 'routes', 'BetFeedDetail.jsx');
const betConfirmBlock = betSrc.slice(
    betSrc.indexOf('if (actionConfirm.open) {'),
    betSrc.indexOf('// The market fixes the network', betSrc.indexOf('if (actionConfirm.open) {')),
);
assert.ok(!/String\(amount\)|outcomeLabels\[Number\(outcome\)\]/.test(betConfirmBlock),
    'Bet confirmation does not rebuild its signed stake or outcome from live form state');
assert.match(betSrc, /const params = betParams\(\);[\s\S]*params,[\s\S]*onApprove:[\s\S]*params, prebuiltPsbt/,
    'Bet compose and Approve share one frozen params object');

// --- 4. the dApp approval window describes host-side too -------------

const approval = read('packages', 'core', 'src', 'shared', 'approval', 'SignApproval.jsx');
assert.ok(!/decoderLib\.decodeAction/.test(approval),
    'the approval window no longer describes attacker-supplied params with the local describer');
assert.match(approval, /describeActionOnHost\(/,
    'the approval window describes via the action.describe host route');
// Both kinds that show an action intent must go through it.
assert.match(approval, /kind === 'signAction'\n\s*\? \{ action: resolvedPayload\?\.action/,
    'signAction params are described host-side');
assert.match(approval, /coSignPreviewDecodedFrom\(coSignPreview\)/,
    'a co-sign request describes the action the HOST decoded out of the PSBT');

// --- 5. the local describer is preview-only ---------------------------
//
// It may still serve draft previews inside forms. It may not be reachable
// from anything that signs, and no non-form module may import it.

const decoderIdx = read('packages', 'core', 'src', 'decoder', 'index.js');
assert.match(decoderIdx, /export \{ decodeAction \} from '\.\/actionDecoder\.js'/,
    'the local describer is still exported for in-form previews');

const flowsDir = join(wsRoot, 'packages', 'core', 'src', 'flows');
const flowOffenders = readdirSync(flowsDir)
    .filter((f) => f.endsWith('.js'))
    .filter((f) => /actionDecoder\.js|decodeAction\(/.test(readFileSync(join(flowsDir, f), 'utf8')));
assert.equal(flowOffenders.length, 0,
    `flows must describe through the SDK, not the local copy:\n  ${flowOffenders.join('\n  ')}`);

console.log(
    'OK: confirm intent provenance smoke (host describes the COMPOSED action via sdk.decoder.describe;'
    + `${confirmScreens} confirm call sites pass no locally-described intent; the approval window and co-sign both `
    + 'describe host-side; the wallet-local describer is reachable only from in-form draft previews)',
);
