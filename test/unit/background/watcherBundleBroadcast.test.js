// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it, vi } from 'vitest';
import { broadcastWatcherBundle } from '../../../packages/core/src/flows/broadcastWatcherBundle.js';

const bundle = {
    carrier: 'P2SH',
    commitPsbtHex: '70736274ff0100',
    commitTxid: '11'.repeat(32),
    revealPsbtHex: '70736274ff0101',
};

function signed() {
    return {
        commit: { txHex: '0200', txid: bundle.commitTxid },
        reveal: { txHex: '0300', txid: '22'.repeat(32) },
    };
}

describe('watcher bundle broadcast lifecycle', () => {
    it('broadcasts commit, waits for acceptance, then broadcasts reveal', async () => {
        const events = [];
        const broadcastTx = vi.fn(async (hex) => {
            events.push(`broadcast:${hex}`);
            return { txid: hex === '0200' ? bundle.commitTxid : '22'.repeat(32) };
        });
        const waitForCommit = vi.fn(async () => { events.push('accepted'); });
        const persistPending = vi.fn(async () => { events.push('persisted'); });
        const patchPending = vi.fn(async (patch) => { events.push(`patch:${patch.phase}`); });

        await broadcastWatcherBundle({ bundle, signed: signed(), broadcastTx, waitForCommit, persistPending, patchPending });

        expect(events).toEqual([
            'persisted',
            'broadcast:0200',
            'patch:commit-accepted',
            'accepted',
            'broadcast:0300',
            'patch:reveal-accepted',
        ]);
    });

    it('leaves the carrier recovery fields after a reveal failure', async () => {
        const records = [];
        const patchPending = vi.fn(async (patch) => { records.push(patch); });
        await expect(broadcastWatcherBundle({
            bundle,
            signed: signed(),
            broadcastTx: vi.fn()
                .mockResolvedValueOnce({ txid: bundle.commitTxid })
                .mockRejectedValueOnce(new Error('reveal refused')),
            waitForCommit: vi.fn(async () => {}),
            persistPending: vi.fn(async (record) => { records.push(record); }),
            patchPending,
        })).rejects.toThrow('reveal refused');

        expect(records.at(-1)).toMatchObject({
            phase: 'reveal-failed',
            status: 'broadcast',
            carrier: 'P2SH',
            commitPsbtHex: bundle.commitPsbtHex,
            commitTxid: bundle.commitTxid,
            revealPsbtHex: bundle.revealPsbtHex,
        });
    });

    it('refuses a signed commit with a different txid before persistence', async () => {
        const persistPending = vi.fn();
        await expect(broadcastWatcherBundle({
            bundle,
            signed: { ...signed(), commit: { txHex: '0200', txid: 'ff'.repeat(32) } },
            broadcastTx: vi.fn(),
            waitForCommit: vi.fn(),
            persistPending,
            patchPending: vi.fn(),
        })).rejects.toThrow(/commit/i);
        expect(persistPending).not.toHaveBeenCalled();
    });
});
