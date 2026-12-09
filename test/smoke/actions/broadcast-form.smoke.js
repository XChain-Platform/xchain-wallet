// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Phase 2, Step 20 (piece 6): BROADCAST form (§40.6).
//
// Asserts:
//   1. packages/core/src/shared/routes/BroadcastForm.jsx exists and
//      exports a single component. Reuses IssueTokenForm.module.css
//      styles for visual parity with the Piece 3 forms.
//   2. Two-stage state machine (form → review/submitting → done).
//   3. Review runs the composed BROADCAST params through
//      decoder.decodeAction with action: "BROADCAST".
//   4. Sign wires through messaging.broadcastAction (the new Step-20
//      helper).
//   5. Validation requires one message and measures its String.length.
//   6. Params composer always emits format 0 with MESSAGE only.
//   7. Core flow broadcastAction exists, is re-exported from
//      @xchain-wallet/core flows, and guards required inputs.
//   8. Decoder covers BROADCAST: v0 message, v1 oracle, v2 feed URL,
//      v3 feed results. Each summary differentiates the lane so the
//      sign screen matches the user's intent.
//   9. Background host registers action.broadcast; all three shell
//      messaging.js files export broadcastAction(opts).
//  10. ActionsMenu entries include a 'broadcast' item; popup + web +
//      desktop App.jsx track the 'broadcast' sub-route and pass
//      onBroadcast to buildActionEntries.

import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { flows, decoder } from '../../../packages/core/src/index.js';
import { surfacesEntry } from '../_action-entries.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

const formPath = join(sharedRoutes, 'BroadcastForm.jsx');
assert.ok(existsSync(formPath), 'BroadcastForm.jsx exists');

const src = readFileSync(formPath, 'utf8');
const routesMessagesSrc = readFileSync(join(core, 'src', 'i18n', 'locales', 'en', 'routes.js'), 'utf8');
const verifySignatureMessagesSrc = readFileSync(join(core, 'src', 'i18n', 'locales', 'en', 'verifySignature.js'), 'utf8');
const confirmModalSrc = readFileSync(
    join(core, 'src', 'shared', 'components', 'ConfirmActionModal.jsx'),
    'utf8',
);

// --- 1. Public surface + CSS reuse ------------------------------------

assert.ok(
    /export function BroadcastForm\b/.test(src),
    'BroadcastForm is a named export',
);
const exportCount = (src.match(/^export\s+(function|const|class)\b/gm) || []).length;
assert.equal(exportCount, 1, 'BroadcastForm.jsx only exports the component');
assert.ok(
    /IssueTokenForm\.module\.css/.test(src),
    'BroadcastForm reuses IssueTokenForm CSS module (same visual shape)',
);

// --- 2. Two-stage state machine ---------------------------------------

for (const stage of ['form', 'review', 'submitting', 'done']) {
    assert.ok(src.includes(`'${stage}'`), `BroadcastForm tracks stage "${stage}"`);
}

// --- 3. Review runs through decoder.decodeAction ----------------------

assert.ok(
    /action:\s*['"]BROADCAST['"]/.test(src),
    'BroadcastForm calls decoder with action: "BROADCAST"',
);
assert.ok(
    /decoderLib\.decodeAction/.test(src),
    'BroadcastForm invokes decoder.decodeAction',
);
assert.ok(/decoded=\{decoded\}/.test(src), 'BroadcastForm gives decoded warnings to the shared confirm screen');
assert.ok(
    /decodedWarnings: variant === 'action'[\s\S]*?formattedDecoded\?\.warnings/.test(confirmModalSrc),
    'ConfirmActionModal puts decoded action warnings in the Confirm Standard warning slot',
);

// --- 4. Sign wires through messaging.broadcastAction ------------------

assert.ok(
    /messaging\.broadcastAction\s*\(/.test(src),
    'BroadcastForm calls messaging.broadcastAction from the sign stage',
);
assert.ok(
    src.includes("'InvalidPasswordError'"),
    'BroadcastForm distinguishes wrong-password from other errors',
);

// --- 5. Validation ----------------------------------------------------

assert.ok(
    /Message is required\./.test(src),
    'BroadcastForm rejects an empty message',
);
assert.ok(/message\.length > MAX_BROADCAST_MESSAGE_LENGTH/.test(src),
    'BroadcastForm measures the message with String.length');
assert.ok(/<Textarea[\s\S]*?label=\{t\('verifySignature\.message', \{\}, 'Message'\)\}[\s\S]*?required[\s\S]*?rows=\{4\}[\s\S]*?maxLength=\{MAX_BROADCAST_MESSAGE_LENGTH\}/.test(src)
    && /['"]verifySignature\.message['"]:\s*['"]Message['"]/.test(verifySignatureMessagesSrc),
    'BroadcastForm renders the required multi-line Message field with the shared counter');
for (const removed of ['What do you want to broadcast?', 'Signed transaction code', 'Prepend UTC timestamp', 'Feed name', 'Feed fee']) {
    assert.ok(!src.includes(removed), `BroadcastForm removes ${removed}`);
}

// --- 6. Params composer -----------------------------------------------

assert.ok(
    /\{ VERSION: '0', MESSAGE: message \}/.test(src),
    'BroadcastForm composes format 0 with MESSAGE',
);
assert.ok(!/\.VALUE\s*=|\.FEE\s*=|\.MEMO\s*=|toISOString/.test(src),
    'BroadcastForm does not compose feed, oracle, memo, or timestamp fields');
assert.ok(/<FormAction\s+icon=\{<Icon\.BroadcastIcon \/>\}[\s\S]*?>\s*\{t\('routes\.manageToken\.broadcast', \{\}, 'Announce'\)\}\s*<\/FormAction>/.test(src)
    && /['"]routes\.manageToken\.broadcast['"]:\s*['"]Announce['"]/.test(routesMessagesSrc),
    'BroadcastForm uses the green Announce button and broadcast icon');

// --- 7. Core flow -----------------------------------------------------

assert.equal(
    typeof flows.broadcastAction,
    'function',
    'flows.broadcastAction is re-exported from core',
);
await assert.rejects(
    async () => flows.broadcastAction(),
    /broadcastAction: opts is required/,
    'broadcastAction rejects missing opts',
);
await assert.rejects(
    async () => flows.broadcastAction({}),
    /broadcastAction: params is required/,
    'broadcastAction rejects missing params',
);
await assert.rejects(
    async () => flows.broadcastAction({ params: {} }),
    /MESSAGE or params\.BROADCAST_ACTION_INDEX is required/,
    'broadcastAction rejects when neither MESSAGE nor BROADCAST_ACTION_INDEX present',
);
await assert.rejects(
    async () => flows.broadcastAction({ params: { MESSAGE: 'hi' } }),
    /broadcastAction: from is required/,
    'broadcastAction rejects missing source',
);

const flowSrc = readFileSync(join(core, 'src', 'flows', 'broadcastAction.js'), 'utf8');
assert.ok(
    /action:\s*'BROADCAST'/.test(flowSrc),
    'broadcastAction flow forwards action: "BROADCAST" to submitAction',
);
assert.ok(
    /normalizeSource/.test(flowSrc),
    'broadcastAction flow reuses normalizeSource from sendToken',
);

// --- 8. Decoder coverage ----------------------------------------------

{
    // v0: plain message
    const v0 = decoder.decodeAction({
        action: 'BROADCAST',
        params: { VERSION: '0', MESSAGE: 'hello world' },
    });
    assert.ok(/Announce\s+"hello world"/.test(v0.summary), 'v0 summary quotes the message');
    assert.ok(v0.details.some((d) => d.label === 'Message'), 'v0 surfaces Message detail');

    // v0 empty message warns
    const v0empty = decoder.decodeAction({
        action: 'BROADCAST',
        params: { VERSION: '0', MESSAGE: '' },
    });
    assert.ok(v0empty.warnings.some((w) => /Message is empty/.test(w)), 'v0 warns on empty MESSAGE');

    // v1: oracle
    const v1 = decoder.decodeAction({
        action: 'BROADCAST',
        params: { VERSION: '1', MESSAGE: 'BTC-USD', VALUE: '84860', FEE: '1' },
    });
    assert.ok(/Publish oracle value/.test(v1.summary), 'v1 summary identifies the oracle lane');
    assert.ok(v1.details.some((d) => d.label === 'Feed'), 'v1 uses Feed label');
    assert.ok(v1.details.some((d) => d.label === 'Feed fee'), 'v1 surfaces Feed fee');

    // v2: feed URL
    const v2 = decoder.decodeAction({
        action: 'BROADCAST',
        params: { VERSION: '2', MESSAGE: 'https://feeds.example/feed.json', FEE: '1' },
    });
    assert.ok(/Publish feed/.test(v2.summary), 'v2 summary identifies the feed lane');

    // v3: feed results
    const v3 = decoder.decodeAction({
        action: 'BROADCAST',
        params: { VERSION: '3', BROADCAST_ACTION_INDEX: '1234', VALUE: '7' },
    });
    assert.ok(/Publish feed result/.test(v3.summary), 'v3 summary identifies the feed-results lane');
    assert.ok(/feed #1234/.test(v3.summary), 'v3 summary includes the feed index');

    // pipe/semicolon in MESSAGE gets flagged
    const bad = decoder.decodeAction({
        action: 'BROADCAST',
        params: { VERSION: '0', MESSAGE: 'bad|message' },
    });
    assert.ok(
        bad.warnings.some((w) => /\| or ;/.test(w)),
        'decoder flags pipe/semicolon in MESSAGE',
    );
}

// --- 9. Background handler + messaging helpers -------------------------

const bg = readFileSync(
    join(ext, 'src', 'background', 'createBackgroundHost.js'), 'utf8',
);
assert.ok(
    /host\.register\('action\.broadcast'/.test(bg),
    'background host registers action.broadcast',
);
assert.ok(
    /broadcastAction\(\{\s*\.\.\.req,\s*signer:[^}]+vault,\s*chainRegistry,\s*sdkRegistry,\s*onBroadcastFailure: enqueueOnBroadcastFailure\(req\?\.walletId\)\s*\}\)/.test(bg),
    'action.broadcast handler forwards deps to broadcastAction',
);

for (const [shell, msgPath] of [
    ['popup', join(ext, 'src', 'popup', 'messaging.js')],
    ['web', join(web, 'src', 'messaging.js')],
    ['desktop', join(desktop, 'renderer', 'messaging.js')],
]) {
    const m = readFileSync(msgPath, 'utf8');
    assert.ok(
        /export function broadcastAction\b/.test(m),
        `${shell} messaging.js exports broadcastAction`,
    );
    assert.ok(
        /sendMessage\('action\.broadcast'/.test(m),
        `${shell} messaging.js routes broadcastAction via action.broadcast`,
    );
}

// --- 10. ActionsMenu + App.jsx sub-routes ------------------------------

for (const [shell, appPath] of [
    ['popup', join(ext, 'src', 'popup', 'App.jsx')],
    ['web', join(web, 'src', 'App.jsx')],
    ['desktop', join(desktop, 'renderer', 'App.jsx')],
]) {
    const app = readFileSync(appPath, 'utf8');
    assert.ok(
        app.includes('BroadcastForm'),
        `${shell} App.jsx imports BroadcastForm`,
    );
    assert.ok(
        app.includes("'broadcast'"),
        `${shell} App.jsx tracks the broadcast sub-route`,
    );
    assert.ok(
        surfacesEntry(app, 'broadcast', 'Announce'),
        `${shell} App.jsx registers the broadcast entry in buildActionEntries`,
    );
    assert.ok(
        /onBroadcast:\s*\(\)\s*=>\s*setUnlockedView\('broadcast'\)/.test(app),
        `${shell} App.jsx wires onBroadcast to the broadcast sub-route`,
    );
}

console.log(
    'OK: broadcast form smoke (BroadcastForm §40.6 + broadcastAction core flow + action.broadcast handler + three messaging helpers + ActionsMenu entry + popup/web/desktop wiring + decoder coverage for v0/v1/v2/v3)',
);
