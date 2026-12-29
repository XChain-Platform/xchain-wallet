// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §29 Send/Receive, Step 6: rbfReplace flow.

import { strict as assert } from 'node:assert';
import {
    isEntryReplaceable,
    sendRbfRequest,
    replaceFromHistoryEntry,
    RbfNotSupportedError,
    RbfInvalidEntryError,
} from '../../../packages/core/src/flows/rbfReplace.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const registry = defaultRegistry();
const btc = { descriptor: registry.get('bitcoin-mainnet') };

// --- isEntryReplaceable -------------------------------------------------

assert.equal(isEntryReplaceable(null).ok, false);
assert.equal(isEntryReplaceable({}).ok, false);
assert.match(isEntryReplaceable({}).reason, /entry/i);

assert.deepEqual(
    isEntryReplaceable({ blockIndex: 100, action: 'SEND', txHash: 'abc' }),
    { ok: false, canSpeedUp: false, canCancel: false, reason: 'Already confirmed.' },
);

assert.deepEqual(
    isEntryReplaceable({ blockIndex: 0, action: 'SEND', txHash: '' }),
    { ok: false, canSpeedUp: false, canCancel: false, reason: 'No transaction hash on this entry.' },
);

assert.deepEqual(
    isEntryReplaceable({
        blockIndex: 0,
        action: 'ISSUE',
        txHash: 'abc',
        pending: { rbf: true, hasStoredPlan: true },
    }, btc),
    { ok: true, canSpeedUp: true, canCancel: true },
);

const ok = isEntryReplaceable({
    blockIndex: 0, action: 'SEND', txHash: 'abc', pending: { rbf: true, hasStoredPlan: true },
}, btc);
assert.deepEqual(ok, { ok: true, canSpeedUp: true, canCancel: true });

assert.deepEqual(
    isEntryReplaceable({ blockIndex: 0, action: 'SEND', txHash: 'abc', pending: { rbf: false } }, btc),
    {
        ok: false,
        canSpeedUp: false,
        canCancel: false,
        reason: 'This transaction did not allow fee replacement.',
    },
);
assert.deepEqual(
    isEntryReplaceable({
        blockIndex: 0,
        action: 'SEND',
        txHash: 'abc',
        pending: { rbf: false, hasWalletChange: true },
    }, btc),
    { ok: true, canSpeedUp: true, canCancel: false },
);
assert.deepEqual(
    isEntryReplaceable({ blockIndex: 0, action: 'SEND', txHash: 'abc', pending: { rbf: null } }, btc),
    {
        ok: false,
        canSpeedUp: false,
        canCancel: false,
        reason: 'This transaction did not allow fee replacement.',
    },
);
assert.deepEqual(
    isEntryReplaceable({ blockIndex: 0, action: 'SEND', txHash: 'abc', pending: { rbf: true, failed: true } }, btc),
    {
        ok: false,
        canSpeedUp: false,
        canCancel: false,
        reason: 'This transaction did not allow fee replacement.',
    },
);

// Keep action carriers replaceable; require Cancel acknowledgement before submission.
for (const action of ['SWEEP', 'DISPENSE', 'DIVIDEND', 'AIRDROP', 'EXECUTE', 'DEPOSIT', 'WITHDRAW']) {
    assert.deepEqual(
        isEntryReplaceable({
            blockIndex: 0, action, txHash: 'abc', pending: { rbf: true, hasStoredPlan: true },
        }, btc),
        { ok: true, canSpeedUp: true, canCancel: true },
        `${action} has both replacement verdicts`,
    );
}

// Case-insensitive action
assert.deepEqual(
    isEntryReplaceable({
        blockIndex: 0, action: 'send', txHash: 'abc', pending: { rbf: true, hasStoredPlan: true },
    }, btc),
    { ok: true, canSpeedUp: true, canCancel: true },
);

// The descriptor's rbfSupported cap: Dogecoin declares false, and a missing
// descriptor refuses rather than assuming the chain can replace.
assert.deepEqual(
    isEntryReplaceable(
        { blockIndex: 0, action: 'SEND', txHash: 'abc', chainId: 'dogecoin-mainnet', pending: { rbf: true } },
        { descriptor: registry.get('dogecoin-mainnet') },
    ),
    {
        ok: false,
        canSpeedUp: false,
        canCancel: false,
        reason: 'This transaction did not allow fee replacement.',
    },
);
assert.deepEqual(
    isEntryReplaceable({ blockIndex: 0, action: 'SEND', txHash: 'abc' }),
    {
        ok: false,
        canSpeedUp: false,
        canCancel: false,
        reason: "Changing the network fee later isn't supported on this chain.",
    },
);
assert.deepEqual(
    isEntryReplaceable(
        { blockIndex: 0, action: 'SEND', txHash: 'abc', pending: { rbf: true, hasStoredPlan: true } },
        { descriptor: registry.get('litecoin-mainnet') },
    ),
    { ok: true, canSpeedUp: true, canCancel: true },
);

// --- sendRbfRequest -----------------------------------------------------

await assert.rejects(
    () => sendRbfRequest({ messaging: {}, request: { chainId: 'btc', originalTxHash: 'abc', strategy: 'speedup' } }),
    RbfNotSupportedError,
    'no replaceTx → RbfNotSupportedError',
);

await assert.rejects(
    () => sendRbfRequest({
        messaging: { replaceTx: async () => ({}) },
        request: null,
    }),
    RbfInvalidEntryError,
);

await assert.rejects(
    () => sendRbfRequest({
        messaging: { replaceTx: async () => ({}) },
        request: { chainId: '', originalTxHash: 'abc', strategy: 'speedup' },
    }),
    /chainId is required/,
);

await assert.rejects(
    () => sendRbfRequest({
        messaging: { replaceTx: async () => ({}) },
        request: { chainId: 'btc', originalTxHash: '', strategy: 'speedup' },
    }),
    /originalTxHash is required/,
);

await assert.rejects(
    () => sendRbfRequest({
        messaging: { replaceTx: async () => ({}) },
        request: { chainId: 'btc', originalTxHash: 'abc', strategy: 'unknown' },
    }),
    /unknown strategy/,
);
// Happy path: passes through to messaging.replaceTx

let captured = null;
const fakeMessaging = {
    replaceTx: async (req) => {
        captured = req;
        return { replacementTxHash: 'def', broadcastedAt: '2026-04-26T00:00:00Z' };
    },
};
const result = await sendRbfRequest({
    messaging: fakeMessaging,
    request: { chainId: 'btc', originalTxHash: 'abc', strategy: 'speedup' },
});
assert.equal(result.replacementTxHash, 'def');
assert.equal(captured.chainId, 'btc');
assert.equal(captured.strategy, 'speedup');

// --- replaceFromHistoryEntry -------------------------------------------

await assert.rejects(
    () => replaceFromHistoryEntry({
        messaging: fakeMessaging,
        entry: { blockIndex: 100, action: 'SEND', txHash: 'abc' },
        strategy: 'speedup',
    }),
    RbfInvalidEntryError,
);

const goodResult = await replaceFromHistoryEntry({
    messaging: fakeMessaging,
    entry: {
        blockIndex: 0,
        action: 'SEND',
        txHash: 'orig123',
        chainId: 'bitcoin-mainnet',
        pending: { rbf: true, hasStoredPlan: true },
    },
    strategy: 'cancel',
    walletId: 'w1',
    descriptor: btc.descriptor,
});
assert.equal(goodResult.replacementTxHash, 'def');
assert.equal(captured.originalTxHash, 'orig123');
assert.equal(captured.chainId, 'bitcoin-mainnet');
assert.equal(captured.strategy, 'cancel');
assert.equal(captured.walletId, 'w1');

const actionEntry = {
    blockIndex: 0,
    action: 'DISPENSE',
    txHash: 'action123',
    chainId: 'bitcoin-mainnet',
    pending: { rbf: true, hasStoredPlan: true },
};
await assert.rejects(
    () => replaceFromHistoryEntry({
        messaging: fakeMessaging,
        entry: actionEntry,
        strategy: 'cancel',
        descriptor: btc.descriptor,
    }),
    /requires explicit acknowledgement/,
    'action Cancel refuses to discard the carrier without acknowledgement',
);
await replaceFromHistoryEntry({
    messaging: fakeMessaging,
    entry: actionEntry,
    strategy: 'cancel',
    descriptor: btc.descriptor,
    actionCancelAcknowledged: true,
});
assert.equal(captured.acknowledgeActionLoss, true);

let capturedCpfp = null;
const cpfpResult = await replaceFromHistoryEntry({
    messaging: {
        cpfpTx: async (req) => {
            capturedCpfp = req;
            return { replacementTxHash: 'child123', method: 'cpfp' };
        },
    },
    entry: {
        blockIndex: 0,
        action: 'SEND',
        txHash: 'parent123',
        chainId: 'bitcoin-mainnet',
        pending: { rbf: false, hasWalletChange: true },
    },
    strategy: 'speedup',
    walletId: 'w1',
    descriptor: btc.descriptor,
});
assert.equal(cpfpResult.method, 'cpfp');
assert.equal(capturedCpfp.txid, 'parent123');
assert.equal(capturedCpfp.walletId, 'w1');

console.log('rbf-replace smoke OK');
