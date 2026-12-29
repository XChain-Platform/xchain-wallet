// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Refusals that mean the network already has the transaction, or a confirmed
// one spending the same coins: no screen may say nothing was sent.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { BROADCAST_FAILED_PERMANENT_NAME } from '../../../packages/core/src/flows/broadcastPermanence.js';
import { broadcastWatcherBundle } from '../../../packages/core/src/flows/broadcastWatcherBundle.js';
import { t } from '../../../packages/core/src/i18n/index.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ActionDetail } from '../../../packages/core/src/shared/routes/ActionDetail.jsx';
import { pendingCopyFor } from '../../../packages/core/src/shared/routes/HistoryShared.jsx';
import { pendingDisplayState, pendingTxToEntry } from '../../../packages/core/src/shared/utils/pendingHistory.js';
import { isSpentCoinsRefusal, submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const CHAIN = 'litecoin-regtest';
const ADDR = 'rltc1qsrc';
const TXID = '11'.repeat(32);
const REVEAL_TXID = '22'.repeat(32);
const NOTHING_SENT = 'pending.detail.failedHelp';
const CHECK_FIRST = {
    row: 'history.status.failed',
    headline: 'pending.detail.failedSectionLabel',
    help: 'shell.queuedBroadcastBanner.permanentFailureRemoved',
};

const MAY_HAVE_SENT = [
    'txn-already-known',
    'txn-already-in-mempool',
    'Transaction already in block chain',
    'Transaction outputs already in utxo set',
    'transaction already known',
    'already in mempool',
    'already have transaction',
    'conflicting transaction already confirmed',
    'conflict-confirmed',
    'txn-mempool-conflict: conflicting transaction is now confirmed',
];
const NEVER_SENT = [
    'dust',
    'mandatory-script-verify-flag-failed',
    'conflict with an unconfirmed draft',
    'Wrong password',
];

afterEach(cleanup);

const entryOf = (record) => pendingTxToEntry({
    chainId: CHAIN, address: ADDR, pendingTx: { id: 'p1', fromAddress: ADDR, txid: TXID, ...record },
    ownAddresses: new Set([ADDR]), observedAtMs: Date.now(),
});
const stored = (reason) => ({ action: 'SEND', status: 'failed', error: `broadcast failed (phase1): ${reason}` });
const copyOf = (record) => {
    const entry = entryOf(record);
    return pendingCopyFor(pendingDisplayState(entry, Date.now()), entry);
};
const refused = (reason, phase = 'phase1') => ({
    name: BROADCAST_FAILED_PERMANENT_NAME, message: `broadcast failed (${phase}): ${reason}`,
});

describe('a stored failed send', () => {
    it.each(MAY_HAVE_SENT)('says to check activity first in History: %s', (reason) => {
        expect(copyOf(stored(reason))).toEqual(CHECK_FIRST);
    });

    it.each(MAY_HAVE_SENT)('says to check activity first on its own page: %s', (reason) => {
        render(
            <MessagingProvider
                shell="web"
                messaging={{
                    getSettings: vi.fn().mockResolvedValue({}),
                    listContacts: vi.fn().mockResolvedValue([]),
                    listWallets: vi.fn().mockResolvedValue([]),
                }}
            >
                <ActionDetail entry={entryOf(stored(reason))} walletId="w1" onBack={() => {}} />
            </MessagingProvider>,
        );

        expect(screen.getByRole('alert')).toHaveTextContent(t(CHECK_FIRST.help));
    });

    it.each(NEVER_SENT)('still says nothing was sent: %s', (reason) => {
        expect(copyOf(stored(reason)).help).toBe(NOTHING_SENT);
    });
});

describe('the send form after a final refusal', () => {
    it.each(MAY_HAVE_SENT)('says to check activity first: %s', (reason) => {
        expect(submitFailureMessage(refused(reason), { verb: 'send' })).toBe(t(CHECK_FIRST.help));
    });

    it.each(MAY_HAVE_SENT)('keeps its own copy for a second phase: %s', (reason) => {
        expect(submitFailureMessage(refused(reason, 'phase2'), { verb: 'send' })).not.toBe(t(CHECK_FIRST.help));
    });

    it.each(NEVER_SENT)('keeps the plain reason: %s', (reason) => {
        expect(submitFailureMessage(refused(reason), { verb: 'send' })).not.toBe(t(CHECK_FIRST.help));
    });

    it('does not count an already-known answer as spent coins', () => {
        expect(isSpentCoinsRefusal(refused('txn-already-known'))).toBe(false);
    });
});

const ALREADY_KNOWN = [
    ['txn-already-known', () => new Error('Encoder RPC error: txn-already-known')],
    ['Transaction already in block chain', () => new Error('Transaction already in block chain')],
    ['a node code beside a generic message', () => Object.assign(
        new Error('Encoder RPC error: Transaction broadcast failed'),
        { details: { context: { reason: 'TX_ALREADY_IN_CHAIN', node_code: -27 } } },
    )],
];

/** Send a two-transaction bundle and keep the record and the booked legs it leaves. */
async function sendBundle(broadcastTx) {
    const out = { record: { action: 'BROADCAST_WATCHER_BUNDLE' }, legs: [], result: null, error: null };
    const patch = async (fields) => { out.record = { ...out.record, ...fields }; };
    try {
        out.result = await broadcastWatcherBundle({
            bundle: {
                carrier: 'P2SH', commitPsbtHex: '70736274ff0100', commitTxid: TXID, revealPsbtHex: '70736274ff0101',
            },
            signed: { commit: { txHex: '0200', txid: TXID }, reveal: { txHex: '0300', txid: REVEAL_TXID } },
            broadcastTx,
            waitForCommit: async () => {},
            persistPending: patch,
            patchPending: patch,
            onLegAccepted: ({ phase, txid }) => { out.legs.push([phase, txid]); },
        });
    } catch (error) {
        out.error = error;
    }
    return out;
}

describe('a watcher bundle the network already has', () => {
    const SENT = { record: { status: 'broadcast', phase: 'reveal-accepted', txid: REVEAL_TXID }, legs: [['commit', TXID], ['reveal', REVEAL_TXID]] };

    it.each(ALREADY_KNOWN)('counts its commit as sent and goes on to the reveal: %s', async (_name, refuse) => {
        const broadcastTx = vi.fn(async (txHex) => {
            if (txHex === '0200') throw refuse();
            return { txid: REVEAL_TXID };
        });
        const out = await sendBundle(broadcastTx);

        expect(out.error).toBeNull();
        expect(broadcastTx.mock.calls).toEqual([['0200'], ['0300']]);
        expect(out).toMatchObject(SENT);
        expect(out.record.error).toBeUndefined();
    });

    it.each(ALREADY_KNOWN)('counts its reveal as sent: %s', async (_name, refuse) => {
        const out = await sendBundle(async (txHex) => {
            if (txHex === '0300') throw refuse();
            return { txid: TXID };
        });

        expect(out.error).toBeNull();
        expect(out).toMatchObject(SENT);
        expect(out.result).toEqual({ txid: REVEAL_TXID, commitTxid: TXID });
    });

    it('stops at a commit whose coins a confirmed transaction spent, and says to check first', async () => {
        const broadcastTx = vi.fn(async () => { throw new Error('conflicting transaction already confirmed'); });
        const out = await sendBundle(broadcastTx);

        expect(out.error).toBeInstanceOf(Error);
        expect(broadcastTx).toHaveBeenCalledTimes(1);
        expect(out.record).toMatchObject({ status: 'failed', phase: 'commit-failed' });
        expect(copyOf(out.record)).toEqual(CHECK_FIRST);
    });
});
