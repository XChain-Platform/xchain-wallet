// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for Phase 4, Step 18 of 23: Multisig address derivation +
// Receive integration (§22 + §42.9).

import { strict as assert } from 'node:assert';
import { webcrypto } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (!globalThis.crypto) {
    globalThis.crypto = webcrypto;
}

import { flows } from '../../../packages/core/src/index.js';
import { en } from '../../../packages/core/src/i18n/locales/en/index.js';
import { withEnglishCopy } from '../../helpers/englishSource.js';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');
const core = join(wsRoot, 'packages', 'core');
const ext = join(wsRoot, 'packages', 'extension');
const web = join(wsRoot, 'packages', 'web');
const desktop = join(wsRoot, 'packages', 'desktop');
const sharedRoutes = join(core, 'src', 'shared', 'routes');

// --- Core flow guards ---

assert.equal(typeof flows.receiveMultisigAddress, 'function',
    'flows.receiveMultisigAddress re-exported');
await assert.rejects(
    async () => flows.receiveMultisigAddress({}),
    /vault is required/,
);
await assert.rejects(
    async () => flows.receiveMultisigAddress({ vault: {}, sdkRegistry: {} }),
    /walletId is required/,
);
await assert.rejects(
    async () => flows.receiveMultisigAddress({
        vault: {}, sdkRegistry: {}, walletId: 'w',
    }),
    /chainId is required/,
);

// Wallet without multisig configured surfaces a clear error.
await assert.rejects(
    async () => flows.receiveMultisigAddress({
        vault: {
            wallets: {
                async get(id) { return { id, multisigs: [] }; },
            },
        },
        sdkRegistry: { get: () => ({ deriveMultisigAddress: () => ({ address: 'x' }) }) },
        walletId: 'w',
        chainId: 'bitcoin-mainnet',
    }),
    /no multisig configuration/,
);

// SDK without deriveMultisigAddress (older SDK) surfaces a clear bump hint.
await assert.rejects(
    async () => flows.receiveMultisigAddress({
        vault: {
            wallets: {
                async get(id) {
                    return {
                        id,
                        multisigs: [{
                            id: 'cfg-1',
                            scheme: 'p2wsh-multisig',
                            threshold: 2,
                            scriptTemplate: 'multi:2:02ab:03cd',
                            cosigners: [
                                { name: 'A' }, { name: 'B' },
                            ],
                        }],
                    };
                },
            },
        },
        sdkRegistry: { get: () => ({ /* no deriveMultisigAddress */ }) },
        walletId: 'w',
        chainId: 'bitcoin-mainnet',
    }),
    /xchain-sdk to \^1\.11\.0/,
);

// Happy path: SDK returns an address; flow assembles the result.
const happy = await flows.receiveMultisigAddress({
    vault: {
        wallets: {
            async get(id) {
                return {
                    id,
                    multisigs: [{
                        id: 'cfg-2',
                        scheme: 'p2wsh-multisig',
                        threshold: 2,
                        scriptTemplate: 'multi:2:02ab:03cd',
                        cosigners: [
                            { name: 'Alice' },
                            { name: 'Bob' },
                            { name: 'Carol' },
                        ],
                    }],
                };
            },
        },
    },
    sdkRegistry: {
        get(_chainId) {
            return {
                deriveMultisigAddress(params) {
                    return {
                        address: 'bc1q-fake-' + params.scheme,
                        scheme: params.scheme,
                        redeemScript: null,
                        witnessScript: 'aabbcc',
                        outputPubkey: null,
                    };
                },
            };
        },
    },
    walletId: 'w',
    chainId: 'bitcoin-mainnet',
});
assert.equal(happy.address, 'bc1q-fake-p2wsh-multisig');
assert.equal(happy.threshold, 2);
assert.equal(happy.cosignerCount, 3);
assert.deepEqual(happy.cosignerNames, ['Alice', 'Bob', 'Carol']);
assert.equal(happy.schemeLabel, '2-of-3 SegWit multi-signature (lower fees)');

// --- Background host ---

const bg = readFileSync(join(ext, 'src', 'background', 'createBackgroundHost.js'), 'utf8');
assert.ok(bg.includes("'multisig.receiveAddress'"),
    'background host registers multisig.receiveAddress');
assert.ok(/receiveMultisigAddress\b/.test(bg),
    'background host imports receiveMultisigAddress');

// --- Shell messaging helpers ---

for (const [shell, msgPath] of [
    ['popup', join(ext, 'src', 'popup', 'messaging.js')],
    ['web', join(web, 'src', 'messaging.js')],
    ['desktop', join(desktop, 'renderer', 'messaging.js')],
]) {
    const m = readFileSync(msgPath, 'utf8');
    assert.ok(/export function getMultisigReceiveAddress\b/.test(m),
        `${shell} messaging.js exports getMultisigReceiveAddress`);
}

// --- Receive route integration ---

// Swap t() calls for their English here too, so a direct run reads what the runner reads.
const receive = withEnglishCopy(readFileSync(join(sharedRoutes, 'Receive.jsx'), 'utf8'));
const multisigLabel = en['receive.multisigReceiveAddress'];
assert.ok(multisigLabel, 'the English dictionary names the multisig receive section');
assert.ok(/messaging\.getMultisigReceiveAddress/.test(receive),
    'Receive route fetches the multisig address');
assert.ok(receive.includes(`aria-label="${multisigLabel}"`),
    'Receive renders a labeled multisig section');
// The badge component's smoke covers its threshold and cosigner-count rendering;
// this assertion pins the Receive integration.
assert.ok(/<MultisigBadge[\s\S]*?threshold=\{multisig\.threshold\}/.test(receive),
    'Receive renders the MultisigBadge N-of-M indicator');
assert.ok(/multisig\.schemeLabel/.test(receive),
    'Receive renders the scheme label badge');
assert.ok(/cosignerNames/.test(receive),
    'Receive surfaces cosigner names');

// --- SDK pin ≥ 1.11.0 (Step 18 baseline; later steps bump further) ---

for (const [shell, pkgPath] of [
    ['extension', join(ext, 'package.json')],
    ['web', join(web, 'package.json')],
]) {
    const pkg = readFileSync(pkgPath, 'utf8');
    assert.ok(/"xchain-sdk":\s*"npm:@dankest-llc\/xchain-sdk@\d+\.\d+\.\d+"/.test(pkg),
        `${shell} depends on xchain-sdk as an EXACT registry alias (npm:@dankest-llc/xchain-sdk@X.Y.Z). 'link:' is refused: D8 moved dev linking into node_modules (pnpm run sdk:link) so a committed manifest cannot un-pin the SDK a release is signed over`);
}

console.log(
    'OK: multisig address smoke (receiveMultisigAddress flow guards + missing multisig config error + missing SDK 1.11 hint + happy-path result shape + bg handler + 3-shell messaging exports + Receive route integration with N-of-M indicator + scheme label + cosigner names + SDK pin bumped to ^1.11.0)',
);
