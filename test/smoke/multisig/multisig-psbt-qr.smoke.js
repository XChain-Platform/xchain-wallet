// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Phase 4, Step 20 of 23: Multisig PSBT-QR cosigner
// round-trip (§22.3 reuses §20 chunked-QR transport).

import { strict as assert } from 'node:assert';
import { webcrypto } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (!globalThis.crypto) {
    globalThis.crypto = webcrypto;
}

import {
    fingerprintSessionRef,
    buildRequestEnvelope,
    buildReplyEnvelope,
    buildFinalizedEnvelope,
    validateMultisigEnvelope,
    encodeMultisigEnvelope,
    decodeMultisigEnvelope,
    MULTISIG_ENVELOPE_KINDS,
    MultisigEnvelopeError,
    encodeXcwChunks,
    decodeXcwChunks,
} from '../../../packages/core/src/uri/index.js';
import { MULTISIG_SESSION_STATUSES } from '../../../packages/core/src/schemas/multisigSigningSession.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

const alice = '02' + 'a'.repeat(64);
const bob = '03' + 'b'.repeat(64);
const carol = '02' + 'c'.repeat(64);

const sessionRef = {
    scheme: 'taproot-musig2',
    threshold: 2,
    cosignerPubkeys: [alice, bob, carol],
    msgHash: 'aa'.repeat(32),
    psbtHex: '70736274ff0100',
};

// ─── Envelope kinds + fingerprint ──────────────────────────────

assert.deepEqual(
    [...MULTISIG_ENVELOPE_KINDS],
    [
        'multisig-request-nonce',
        'multisig-round-1-reply',
        'multisig-request-partial',
        'multisig-round-2-reply',
        'multisig-request-signature',
        'multisig-classical-reply',
        'multisig-finalized',
    ],
    'envelope kinds enumerate the full coordinator+cosigner protocol',
);

const fp1 = fingerprintSessionRef(sessionRef);
const fp2 = fingerprintSessionRef({
    ...sessionRef,
    cosignerPubkeys: sessionRef.cosignerPubkeys.map((p) => p.toUpperCase()),
});
assert.equal(fp1, fp2, 'fingerprint is case-insensitive on pubkey hex');
assert.equal(fp1.length, 64, 'fingerprint is 32-byte hex (64 chars)');

const fp3 = fingerprintSessionRef({ ...sessionRef, msgHash: 'bb'.repeat(32) });
assert.notEqual(fp1, fp3, 'fingerprint changes when msgHash changes');

// ─── Request / reply / finalized envelopes ─────────────────────

const reqNonce = buildRequestEnvelope({
    kind: 'multisig-request-nonce',
    sessionRef,
});
assert.equal(reqNonce.kind, 'multisig-request-nonce');
assert.equal(reqNonce.fingerprint, fp1);
assert.deepEqual(reqNonce.sessionRef.cosignerPubkeys, [alice, bob, carol]);

const reqPartial = buildRequestEnvelope({
    kind: 'multisig-request-partial',
    sessionRef,
    aggNonceHex: 'cd'.repeat(66),
});
assert.equal(reqPartial.aggNonce, 'cd'.repeat(66));

assert.throws(
    () => buildRequestEnvelope({
        kind: 'multisig-request-partial',
        sessionRef,
        // missing aggNonceHex
    }),
    /aggNonceHex must be 66-byte hex/,
);

const replyNonce = buildReplyEnvelope({
    kind: 'multisig-round-1-reply',
    fingerprint: fp1,
    contribution: { pubkey: alice, publicNonce: '11'.repeat(66) },
});
assert.equal(replyNonce.kind, 'multisig-round-1-reply');
assert.equal(replyNonce.contribution.publicNonce, '11'.repeat(66));

assert.throws(
    () => buildReplyEnvelope({
        kind: 'multisig-round-1-reply',
        fingerprint: fp1,
        contribution: { pubkey: alice, publicNonce: 'short' },
    }),
    /publicNonce must be 66-byte hex/,
);

const replyPartial = buildReplyEnvelope({
    kind: 'multisig-round-2-reply',
    fingerprint: fp1,
    contribution: { pubkey: alice, sig: '11'.repeat(32) },
});
assert.equal(replyPartial.contribution.sig.length, 64,
    'MuSig2 partial sig is 32 bytes (64 hex chars)');

const replyClassical = buildReplyEnvelope({
    kind: 'multisig-classical-reply',
    fingerprint: fp1,
    contribution: { pubkey: alice, sig: '30' + '44'.repeat(35) + '01' },
});
assert.equal(replyClassical.kind, 'multisig-classical-reply');

const finalized = buildFinalizedEnvelope({
    sessionRef,
    txHex: '0200000001abcd',
    txid: 'd34db33f',
});
assert.equal(finalized.kind, 'multisig-finalized');
assert.equal(finalized.contribution.txHex, '0200000001abcd');
assert.equal(finalized.contribution.txid, 'd34db33f');

// ─── Encode / decode round-trip via XCW chunks ─────────────────

for (const envelope of [reqNonce, reqPartial, replyNonce, replyPartial, replyClassical, finalized]) {
    const bytes = encodeMultisigEnvelope(envelope);
    const frames = encodeXcwChunks(bytes);
    assert.ok(frames.length >= 1, 'XCW chunks produced at least one frame');
    const { psbt: reassembled } = decodeXcwChunks(frames);
    const decoded = decodeMultisigEnvelope(reassembled);
    assert.equal(decoded.kind, envelope.kind);
    assert.equal(decoded.fingerprint, envelope.fingerprint);
    if (envelope.contribution) {
        assert.deepEqual(decoded.contribution, envelope.contribution);
    }
    if (envelope.aggNonce) {
        assert.equal(decoded.aggNonce, envelope.aggNonce);
    }
    if (envelope.sessionRef) {
        assert.deepEqual(decoded.sessionRef.cosignerPubkeys, envelope.sessionRef.cosignerPubkeys);
        assert.equal(decoded.sessionRef.scheme, envelope.sessionRef.scheme);
    }
}

// ─── Tampered envelope detection ───────────────────────────────

const tampered = {
    ...reqNonce,
    sessionRef: { ...reqNonce.sessionRef, msgHash: 'bb'.repeat(32) },
};
assert.throws(
    () => validateMultisigEnvelope(tampered),
    /fingerprint does not match sessionRef/,
);

assert.throws(
    () => validateMultisigEnvelope({ ...reqNonce, v: 99 }),
    /unsupported envelope version/,
);

assert.throws(
    () => validateMultisigEnvelope({ ...reqNonce, kind: 'something-else' }),
    /unknown envelope kind/,
);

assert.throws(
    () => decodeMultisigEnvelope(new TextEncoder().encode('{"v":1,"kind":"multisig-request-nonce"}')),
    /fingerprint must be 32-byte hex/,
);

assert.ok(MultisigEnvelopeError.prototype instanceof Error,
    'MultisigEnvelopeError extends Error');

// Sign-screen route: step labels + QR + paste inbox

const routePath = join(sharedRoutes, 'MultisigSigningSession.jsx');
assert.ok(existsSync(routePath), 'MultisigSigningSession.jsx exists');
const route = readFileSync(routePath, 'utf8');

assert.ok(/AnimatedQrFrames/.test(route),
    'route renders the animated-QR component');
assert.ok(/Step 1.{0,2}Collect cosigner replies/.test(route),
    'route labels the §22.3 nonce step in plain language: "Step 1: Collect cosigner replies"');
assert.ok(/Step 2.{0,2}Collect signatures/.test(route),
    'route uses §22.3 "Step 2: Collect signatures" label for MuSig2 partial step');
assert.ok(/Collect signatures/.test(route),
    'route uses single-step "Collect signatures" label for P2SH/P2WSH');
assert.ok(/Export transaction QR|Export Signing Request|Export Signed Transaction|Scan cosigner reply|Import Cosigner Reply/.test(route),
    'route surfaces both export + paste-inbox controls');
assert.ok(/buildRequestEnvelope|buildFinalizedEnvelope/.test(route),
    'route builds outbound multisig envelopes');
assert.ok(/decodeMultisigEnvelope/.test(route),
    'route decodes inbound multisig envelopes');
assert.ok(/contributeMultisigNonce|contributeMultisigSignature/.test(route),
    'route pipes parsed envelopes into the contribution APIs');
assert.ok(/encodeXcwChunks/.test(route),
    'route runs the chunked §20.3 transport on outbound envelopes');
assert.ok(/createXcwCollector|addChunkToCollector/.test(route),
    'route ingests chunks via the §20.3 collector');

// ─── Sign-screen copy carries no raw crypto jargon (#3879/#3880/#3881) ──

// Strip the code identifiers first: publicNonceHex, contributeMultisigNonce,
// aggregatedSchnorrSig and the STATUS_LABELS keys are wire/API vocabulary and
// are allowed to say "nonce"/"Schnorr". Only the remaining text is user copy.
//
// js/incomplete-multi-character-sanitization no-change: CodeQL flags this
// block as though it were an HTML sanitizer that could still leave an "on"
// (event-handler) attribute behind. `route` here is source-file TEXT read
// for a jargon-in-copy assertion, never HTML and never rendered; `routeCopy`
// is only ever passed to `.test()` below. There is no DOM/HTML involved, so
// the "on" it flags is the shared substring inside "[Nn]once", not an
// event-handler attribute.
const routeCopy = route
    .replace(/\b\w*[Nn]once\w*\b(?=\s*[:,)\]}.=])/g, '')
    .replace(/\bcontributeMultisigNonce\b|\bpublicNonceHex\b|\baggregatedSchnorrSig\b|\baggNonce\b/g, '')
    .replace(/'collecting-nonces'/g, '');

assert.ok(!/Step 1 nonce from/.test(routeCopy),
    'paste-inbox results say "Step 1 reply", not "Step 1 nonce" (#3879)');
assert.ok(!/aggregated Schnorr signature/.test(routeCopy),
    'step-2 progress hint reads " (combined)" like step 1, with no scheme name (#3880)');
assert.ok(!/\{'? ?·'? ?'\}\{(?:s|active)\.status\}|\{' · status: '\}/.test(route),
    'session status renders through statusLabel(), never as the raw enum token (#3881)');
assert.ok(/const STATUS_LABELS = \{([\s\S]*?)\};/.test(route),
    'route declares a STATUS_LABELS humanization map (#3881)');
const statusLabelMap = route.match(/const STATUS_LABELS = \{([\s\S]*?)\};/)[1];
for (const status of MULTISIG_SESSION_STATUSES) {
    assert.ok(statusLabelMap.includes(`'${status}'`),
        `STATUS_LABELS covers the "${status}" session status (#3881)`);
}

// The local-sign success line names the contribution in plain words, never
// the flow's contributionKind enum ("round-1-nonce").
const signFlow = readFileSync(join(core, 'src', 'flows', 'multisigSignLocally.js'), 'utf8');
const contributionKinds = [...signFlow.matchAll(/contributionKind: '([^']+)'/g)].map((m) => m[1]);
assert.ok(contributionKinds.length >= 3, 'found the contribution kinds multisigSignLocally returns');
assert.ok(!/\$\{[^}]*contributionKind[^}]*\}/.test(route.replace(/contributionLabel\([^)]*\)/g, '')),
    'success line renders the contribution through contributionLabel(), never the raw enum');
const contributionLabelMap = (route.match(/const CONTRIBUTION_LABELS = \{([\s\S]*?)\};/) || [])[1] || '';
for (const kind of contributionKinds) {
    assert.ok(contributionLabelMap.includes(`'${kind}'`),
        `CONTRIBUTION_LABELS covers the "${kind}" contribution kind`);
}

// The same pass, one layer out: `collector` and `envelope` are the names of
// CODE objects (createXcwCollector, encodeMultisigEnvelope), and the screen
// teaches the user neither. "chunk" and "frame" are exempt on purpose - the
// copy defines them in place ("paste each XCW chunk on its own line") and the
// pasted lines literally begin with XCW:, so they name what the user is
// holding rather than an object only the source knows about.
const INTERNAL_OBJECT_NAMES = /\b(collector|envelope)s?\b/i;

for (const [, accessibleName] of route.matchAll(/(?:aria-label|alt)="([^"]*)"/g)) {
    assert.ok(!INTERNAL_OBJECT_NAMES.test(accessibleName),
        `accessible name "${accessibleName}" names an internal object; screen-reader ` +
        'users get the same copy pass as everyone else');
}
for (const label of ['Reset collector', 'Export envelope', 'broadcast envelope']) {
    assert.ok(!route.includes(label),
        `sign-screen copy no longer reads "${label}" (internal object name)`);
}

// The same rule applied to the protocol's own verbs and algorithm names
// (#6214/#6215): "aggregate", the raw envelope kind and "ECDSA" are MuSig2 /
// transport vocabulary, and the screen that humanizes its status enum must
// not reintroduce them one line down. Each entry is a string this screen
// renders; the code identifiers (handleAggregate,
// aggregateMultisigSession, decodeMultisigEnvelope) stay untouched.
for (const label of [
    'Aggregate the round',
    'Aggregate the current round',
    'Aggregate failed.',
    "'Aggregate'",
    "'Aggregating…'",
    'ECDSA signature from',
    'partial sig from',
    'envelope kind "',
    'Envelope kind "',
]) {
    assert.ok(!route.includes(label),
        `sign-screen copy no longer reads "${label}" (protocol vocabulary, #6214/#6215)`);
}
// The wrong-kind branches still have to say something, and the wire tag has
// to survive for support: it belongs in console.error, not in the message.
assert.ok(
    (route.match(/console\.error\('Multisig (?:scan|paste): unsupported reply kind:', envelope\.kind\)/g) || []).length === 2,
    'both wrong-kind branches log the raw envelope kind to the console (#6215)',
);
assert.ok(
    /fail\(t\('screen\.MultisigSigningSession\.invalidQrReplyError', \{\}, "That QR code isn't a cosigner reply for this session\. Ask your cosigner to scan the request code from this session, then scan the code their wallet shows\."\), null\)/.test(route)
        && /fail\(t\('screen\.MultisigSigningSession\.invalidPastedReplyError', \{\}, "That code isn't a cosigner reply for this session\. Ask your cosigner to load the request code from this session, then paste the code their wallet shows\."\), null\)/.test(route),
    'both wrong-kind branches show the user actionable copy instead of the wire tag (#6215)');

// ─── AnimatedQrFrames is exported from core/ui ──────────────────

const uiBarrel = readFileSync(join(core, 'src', 'ui', 'index.js'), 'utf8');
assert.ok(/AnimatedQrFrames/.test(uiBarrel),
    'core/ui barrel exports AnimatedQrFrames');

// ─── uri barrel exposes the multisig envelope helpers ──────────

const uriBarrel = readFileSync(join(core, 'src', 'uri', 'index.js'), 'utf8');
for (const name of [
    'fingerprintSessionRef',
    'buildRequestEnvelope',
    'buildReplyEnvelope',
    'buildFinalizedEnvelope',
    'validateMultisigEnvelope',
    'encodeMultisigEnvelope',
    'decodeMultisigEnvelope',
    'MULTISIG_ENVELOPE_KINDS',
    'MultisigEnvelopeError',
]) {
    assert.ok(uriBarrel.includes(name),
        `core/uri barrel exports ${name}`);
}

// ─── Sanity: shells unchanged besides their existing wiring ────

for (const [shell, msgPath] of [
    ['popup', join(ext, 'src', 'popup', 'messaging.js')],
    ['web', join(web, 'src', 'messaging.js')],
    ['desktop', join(desktop, 'renderer', 'messaging.js')],
]) {
    const m = readFileSync(msgPath, 'utf8');
    // Step 19 helpers stay present; Step 20 didn't change the
    // bg-handler surface (envelope work happens entirely in the route
    // + core uri layer).
    assert.ok(/export function contributeMultisigNonce\b/.test(m),
        `${shell} still exports contributeMultisigNonce`);
    assert.ok(/export function contributeMultisigSignature\b/.test(m),
        `${shell} still exports contributeMultisigSignature`);
}

console.log(
    'OK: multisig PSBT-QR smoke (envelope kinds + canonicalized fingerprint + request/reply/finalized builders + shape guards + XCW round-trip per kind + tampered-envelope detection + version-bump rejection + AnimatedQrFrames export + sign-screen round labels + paste-inbox + envelope decoder pipes contributions through messaging + uri barrel exposes 9 helpers)',
);
