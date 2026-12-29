// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke test for Batch 4 piece 13 (Send view).
//
// Send's happy path (sign + broadcast) depends on the real xchain-sdk
// which isn't bundled yet. This smoke exercises what CAN be verified
// deterministically today:
//
//   1. Static wiring: Send.jsx exists with the expected stages
//      (form / review / submitting / done), validation rules (memo,
//      amount, word counts), messaging.sendToken helper present, App
//      sub-route + Home onSend prop activated.
//   2. Messaging round-trip: `sendToken` goes through `action.send`
//      which reaches the core flow, which blows up on the dev-SDK
//      stub at the encoder step. The flow still wraps the error in
//      the host's response envelope, so the popup side gets a
//      structured error (not a hang). Verifying this guarantees the
//      UX "Send failed: <reason>" path stays wired.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { webcrypto } from 'node:crypto';

if (!globalThis.crypto) {
    globalThis.crypto = webcrypto;
}

import { crypto as cryptoLib } from '../../../packages/core/src/index.js';
import { IndexedDBStorageBackend } from '../../../packages/web/src/storage/IndexedDBStorageBackend.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const webPkg = join(wsRoot, 'packages', 'web');

// --- 1. Static wiring -------------------------------------------------

// Send is shared at @xchain-wallet/core/shared/routes/Send.jsx. Review
// stage now runs through decoder.decodeAction so the warnings banner
// matches SignApproval's sign-screen.
const sharedRoutes = join(webPkg, '..', 'core', 'src', 'shared', 'routes');
const send = readFileSync(join(sharedRoutes, 'Send.jsx'), 'utf8');
for (const stage of ['form', 'review', 'submitting', 'done']) {
    assert.ok(send.includes(`'${stage}'`), `shared Send.jsx handles stage "${stage}"`);
}
assert.ok(
    /messaging\.sendToken\(\{/.test(send),
    'shared Send.jsx calls messaging.sendToken',
);
assert.ok(
    /decoder\s*as\s*decoderLib|decoderLib\.decodeAction/.test(send),
    'shared Send.jsx runs review through the action decoder',
);
assert.ok(
    /\[\|;\]/.test(send),
    'shared Send.jsx rejects | and ; in memo (protocol constraint)',
);
// The amount gate is a strict decimal-string check (isPositiveDecimalAmount),
// not Number(amt) <= 0, which accepted "1e3", "0x10" and "Infinity".
assert.ok(
    /if \(!isPositiveDecimalAmount\(amt\)\)/.test(send)
        && /Amount must be a positive number\./.test(send),
    'shared Send.jsx validates positive amount',
);
assert.ok(
    send.includes("'InvalidPasswordError'"),
    'shared Send.jsx distinguishes wrong password from other errors',
);
assert.ok(
    /AmountField/.test(send),
    'amount entry uses the shared AmountField (decimal input)',
);

const app = readFileSync(join(webPkg, 'src', 'App.jsx'), 'utf8');
assert.ok(app.includes('<Send'), 'web App.jsx renders Send route');
assert.ok(
    app.includes("'send'"),
    'web App.jsx tracks unlockedView === send sub-route',
);
assert.ok(
    app.includes('activeWalletId'),
    'web App.jsx caches activeWalletId for Send',
);

const home = readFileSync(join(sharedRoutes, 'Home.jsx'), 'utf8');
assert.ok(
    !/onSend/.test(home) && !/onClick=\{onSend\}/.test(home),
    'shared Home.jsx has no Send quick action; Send is reached from the navigation',
);

const msg = readFileSync(join(webPkg, 'src', 'messaging.js'), 'utf8');
assert.ok(
    /export function sendToken\b/.test(msg),
    'messaging.js exports sendToken',
);
assert.ok(
    msg.includes("'action.send'"),
    'sendToken helper targets action.send',
);

// --- 2. End-to-end: sendToken through the host lands on the SDK stub
//        and surfaces the error cleanly (not a crash / not a hang) -----

function makeFakeLocalStorage() {
    let store = {};
    return {
        getItem(k) { return store[k] ?? null; },
        setItem(k, v) { store[k] = String(v); },
        removeItem(k) { delete store[k]; },
    };
}
function makeFakeKvStore() {
    const map = new Map();
    return {
        async get(k) { return map.get(k); },
        async set(k, v) { map.set(k, v); },
        async delete(k) { map.delete(k); },
    };
}

globalThis.localStorage = makeFakeLocalStorage();
const fakeKv = makeFakeKvStore();
const originalOpen = IndexedDBStorageBackend.prototype._openStore;
IndexedDBStorageBackend.prototype._openStore = function _openStore() {
    this._store = fakeKv;
    return Promise.resolve(fakeKv);
};

const hostBridge = await import('../../../packages/web/src/hostBridge.js');

// Create a wallet so `action.send` has something to resolve against.
const password = 'testpassword123';
await hostBridge.createWalletLocal({
    password,
    name: 'Sender',
    strengthBits: 128,
});

const wallets = /** @type {any[]} */ (await hostBridge.sendMessage('wallet.list'));
const walletId = wallets[0].id;

const byChain = /** @type {any} */ (
    await hostBridge.sendMessage('addresses.byChain', { walletId })
);
const chainId = 'bitcoin-mainnet';
const [src] = byChain[chainId] || [];
assert.ok(src, 'bitcoin-mainnet has a derived source address');

let thrown = null;
try {
    await hostBridge.sendMessage('action.send', {
        walletId,
        password,
        chainId,
        from: {
            address: src.address,
            publicKey: src.publicKey,
            derivationPath: src.derivationPath,
            addressId: src.id,
        },
        // A real address: outside a development build the dev-mock ones are refused
        // before the stub SDK is reached.
        to: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        tick: 'BTC',
        amount: '100',
    });
} catch (err) {
    thrown = err;
}
assert.ok(thrown, 'Send against dev-SDK stub surfaces an error');
// The error message varies by exactly which step the stub trips on;
// accept any of the obvious "SDK not wired" surfaces.
assert.match(
    thrown.message,
    /xchain-sdk|not yet wired|encoder|createAction/i,
    `expected SDK-stub error, got: ${thrown.message}`,
);

IndexedDBStorageBackend.prototype._openStore = originalOpen;

console.log(
    'OK: web send smoke (static wiring + sendToken error surface against dev-SDK stub)',
);
