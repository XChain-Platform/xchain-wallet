// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The screens that spoke of a send as never sent after a refusal or an answer
// that leaves that open: the send form, a watcher bundle's commit, a fee bump
// that lost to its original, and the action detail page.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { BROADCAST_FAILED_PERMANENT_NAME } from '../../../packages/core/src/flows/broadcastPermanence.js';
import { broadcastWatcherBundle } from '../../../packages/core/src/flows/broadcastWatcherBundle.js';
import { t } from '../../../packages/core/src/i18n/index.js';
import { markPendingTxIndexed } from '../../../packages/core/src/notifications/pendingTxBridge.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ActionDetail } from '../../../packages/core/src/shared/routes/ActionDetail.jsx';
import { pendingCopyFor } from '../../../packages/core/src/shared/routes/HistoryShared.jsx';
import { pendingDisplayState, pendingTxToEntry } from '../../../packages/core/src/shared/utils/pendingHistory.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const CHAIN = 'litecoin-regtest';
const ADDR = 'rltc1qsrc';
const TXID = '11'.repeat(32);
const NOTHING_SENT = 'pending.detail.failedHelp';
const CHECK_FIRST = 'shell.queuedBroadcastBanner.permanentFailureRemoved';
const NOT_SEEN = {
    row: 'pending.row.notSeen',
    headline: 'pending.detail.notSeen',
    help: 'pending.detail.notSeenHelp',
};
const CLAIMS_UNSENT = /nothing was (?:sent|broadcast)|never sent|nothing left|not sent/i;

afterEach(cleanup);

const entryOf = (record) => pendingTxToEntry({
    chainId: CHAIN, address: ADDR, pendingTx: { id: 'p1', fromAddress: ADDR, txid: TXID, ...record },
    ownAddresses: new Set([ADDR]), observedAtMs: Date.now(),
});
const copyOf = (record) => {
    const entry = entryOf(record);
    return pendingCopyFor(pendingDisplayState(entry, Date.now()), entry);
};
const refused = (reason) => ({
    name: BROADCAST_FAILED_PERMANENT_NAME, message: `broadcast failed (phase1): ${reason}`,
});

describe('the send form after a refusal', () => {
    it.each(['Missing inputs', 'bad-txns-inputs-missingorspent', 'txn-mempool-conflict'])(
        'says to check activity first: %s', (reason) => {
            const message = submitFailureMessage(refused(reason), { verb: 'send' });

            expect(message).toBe(t(CHECK_FIRST));
            expect(message).not.toMatch(CLAIMS_UNSENT);
        },
    );
});

/** The record a watcher bundle leaves behind when its commit does not go through. */
async function commitRecord(broadcastTx) {
    let record = { action: 'BROADCAST_WATCHER_BUNDLE' };
    const patch = async (fields) => { record = { ...record, ...fields }; };
    const bundle = {
        carrier: 'P2SH', commitPsbtHex: '70736274ff0100', commitTxid: TXID, revealPsbtHex: '70736274ff0101',
    };
    await expect(broadcastWatcherBundle({
        bundle,
        signed: { commit: { txHex: '0200', txid: TXID }, reveal: { txHex: '0300', txid: '22'.repeat(32) } },
        broadcastTx, waitForCommit: async () => {}, persistPending: patch, patchPending: patch,
    })).rejects.toThrow();
    return record;
}

describe('History after a watcher bundle whose commit did not settle', () => {
    it.each(['Encoder request timed out', 'socket hang up'])(
        'claims nothing about a commit the network never answered for: %s', async (message) => {
            const record = await commitRecord(async () => { throw new Error(message); });

            expect(record).toMatchObject({ phase: 'commit-failed', status: 'failed' });
            expect(copyOf(record)).toEqual(NOT_SEEN);
        },
    );

    it('claims nothing about a commit accepted under another id', async () => {
        const record = await commitRecord(async () => ({ txid: 'ff'.repeat(32) }));

        expect(record).toMatchObject({ phase: 'commit-mismatch', status: 'failed' });
        expect(copyOf(record)).toEqual(NOT_SEEN);
    });

    it('says to check activity first when the commit was refused for used-up coins', async () => {
        const record = await commitRecord(async () => { throw new Error('txn-mempool-conflict'); });

        expect(copyOf(record).help).toBe(CHECK_FIRST);
    });

    it('still says nothing was sent when the refusal names a fault in the bytes', async () => {
        const record = await commitRecord(async () => { throw new Error('dust'); });

        expect(copyOf(record).help).toBe(NOTHING_SENT);
    });

    it('still says nothing was sent for another action that timed out before it was signed', () => {
        expect(copyOf({ action: 'SEND', status: 'failed', error: 'Encoder request timed out' }).help)
            .toBe(NOTHING_SENT);
    });

    it('uses sentences that claim nothing about the send', () => {
        for (const key of Object.values(NOT_SEEN)) expect(t(key)).not.toMatch(CLAIMS_UNSENT);
    });
});

describe('History after a fee bump that lost to its original', () => {
    it('says another transaction spent the same coins', async () => {
        const rows = [
            { id: 'orig', txid: 'aa', status: 'rbf-replaced', rbfReplacement: TXID },
            { id: 'bump', txid: TXID, status: 'broadcast' },
        ];
        await markPendingTxIndexed({
            pendingTxs: {
                findBy: async (key, value) => rows.filter((r) => r[key] === value),
                list: async () => rows,
                put: async (record) => { rows[rows.findIndex((r) => r.id === record.id)] = record; },
            },
        }, 'aa');
        const bump = rows.find((r) => r.id === 'bump');

        expect(bump.status).toBe('failed');
        expect(copyOf(bump)).toEqual({
            row: 'pending.row.replaced',
            headline: 'pending.detail.replacedElsewhere',
            help: 'pending.detail.replacedElsewhereHelp',
        });
    });
});

describe('the action detail page of a failed send', () => {
    const open = (record) => render(
        <MessagingProvider
            shell="web"
            messaging={{
                getSettings: vi.fn().mockResolvedValue({}),
                listContacts: vi.fn().mockResolvedValue([]),
                listWallets: vi.fn().mockResolvedValue([]),
            }}
        >
            <ActionDetail entry={entryOf({ action: 'SEND', ...record })} walletId="w1" onBack={() => {}} />
        </MessagingProvider>,
    );

    it('says to check activity first after a refusal for used-up coins, in its one notice', () => {
        open({ status: 'failed', error: 'broadcast failed (phase1): Missing inputs (code -25)' });

        expect(screen.getAllByRole('alert')).toHaveLength(1);
        expect(screen.getByRole('alert')).toHaveTextContent(t(CHECK_FIRST));
    });

    it('does not ask for a retry of a watcher commit the network never answered for', () => {
        open({ action: 'BROADCAST_WATCHER_BUNDLE', status: 'failed', error: 'Encoder request timed out' });

        expect(screen.getByRole('alert')).toHaveTextContent(t(NOT_SEEN.help));
    });

    it('says another transaction spent the coins of a fee bump that lost', () => {
        open({ status: 'failed', error: 'The original transaction confirmed before this replacement did.' });

        expect(screen.getByRole('alert')).toHaveTextContent(t('pending.detail.replacedElsewhereHelp'));
    });

    it('keeps the plain reason for a refusal that cannot come from the payment itself', () => {
        open({ status: 'failed', error: 'Insufficient funds' });

        expect(screen.getByRole('alert')).toHaveTextContent("You don't have enough funds for this transaction.");
    });
});
