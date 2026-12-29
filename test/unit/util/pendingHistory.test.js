// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit tests for the M2.1 pending-history merge.

import { describe, it, expect } from 'vitest';
import {
    compareMergedEntries,
    directionFor,
    DROPPED_GRACE_MS,
    entryOrderTimeMs,
    firstSeenToMs,
    isInFlightEntry,
    isLivePendingStatus,
    mempoolRowToEntry,
    mergeMonotonicChainHeights,
    mergePendingEntries,
    NETWORK_SEEN_WINDOW_MS,
    pendingDisplayState,
    pendingTxToEntry,
} from '../../../packages/core/src/shared/utils/pendingHistory.js';
import {
    applyHistoryFilters,
    classifyEntryStatus,
} from '../../../packages/core/src/shared/utils/historyFilter.js';
import { normalizeHistoryRow } from '../../../packages/core/src/shared/utils/historyRow.js';
import { isEntryReplaceable } from '../../../packages/core/src/flows/rbfReplace.js';

const CHAIN = 'litecoin-regtest';
const OURS = 'mtkx2FQownAddress';
const THEIRS = 'moV6MFmTheirAddress';
const OWN = new Set([OURS.toLowerCase()]);
const NOW = 1787886764000;

function mempoolRow(over = {}) {
    return {
        tx_hash: 'AABBCC',
        source: THEIRS,
        action: 'SEND',
        data: 'SEND|2|XCHAIN|100|' + OURS,
        first_seen: 1787886764,
        destinations: [OURS],
        ...over,
    };
}

function pendingTx(over = {}) {
    return {
        id: 'ptx-1',
        chain: 'LTC',
        network: 'regtest',
        fromAddress: OURS,
        toAddress: THEIRS,
        action: 'SEND',
        actionSummary: 'Send 100 XCHAIN',
        txid: 'DDEEFF',
        status: 'broadcast',
        createdAt: '2026-08-27T00:00:00.000Z',
        broadcastAt: '2026-08-27T00:00:10.000Z',
        mempoolSeenAt: null,
        rbfReplacement: null,
        tick: 'XCHAIN',
        amount: '100',
        ...over,
    };
}

const fromMempool = (over = {}, observedAtMs = NOW) => mempoolRowToEntry({
    chainId: CHAIN, address: OURS, row: mempoolRow(over), ownAddresses: OWN, observedAtMs,
});
const fromLocal = (over = {}, observedAtMs = NOW) => pendingTxToEntry({
    chainId: CHAIN, address: OURS, pendingTx: pendingTx(over), ownAddresses: OWN, observedAtMs,
});

describe('firstSeenToMs', () => {
    it('reads unix seconds, the wire form the decoder column carries', () => {
        expect(firstSeenToMs(1787886764)).toBe(1787886764000);
    });
    it('passes a value already in milliseconds through unscaled', () => {
        expect(firstSeenToMs(1787886764000)).toBe(1787886764000);
    });
    it('treats absent / zero / non-numeric as no network sighting', () => {
        expect(firstSeenToMs(null)).toBeNull();
        expect(firstSeenToMs(0)).toBeNull();
        expect(firstSeenToMs('nope')).toBeNull();
    });
});

describe('isLivePendingStatus', () => {
    it('admits only the statuses that mean "on the network, not confirmed"', () => {
        for (const s of ['broadcasting', 'broadcast', 'rbf-replaced']) {
            expect(isLivePendingStatus(s)).toBe(true);
        }
        for (const s of ['composing', 'awaiting-signature', 'signed', 'queued', 'indexed', 'failed']) {
            expect(isLivePendingStatus(s)).toBe(false);
        }
    });
});

describe('directionFor', () => {
    it('reads out when the source is ours', () => {
        expect(directionFor({ source: OURS, destinations: [THEIRS] }, OWN)).toBe('out');
    });
    it('reads in when a destination is ours', () => {
        expect(directionFor({ source: THEIRS, destinations: [OURS] }, OWN)).toBe('in');
    });
    it('reads out for a self-send: what the user did beats what they received', () => {
        expect(directionFor({ source: OURS, destinations: [OURS] }, OWN)).toBe('out');
    });
    it('shows no badge when neither party is ours, rather than guessing', () => {
        expect(directionFor({ source: THEIRS, destinations: [THEIRS] }, OWN)).toBeNull();
    });
    it('matches case-insensitively, the way the wallet address set is keyed', () => {
        expect(directionFor({ source: OURS.toUpperCase(), destinations: [] }, OWN)).toBe('out');
    });
});

describe('mempoolRowToEntry', () => {
    it('carries the network sighting as the entry timestamp', () => {
        expect(fromMempool().timestamp).toBe(1787886764000);
    });
    it('falls back to our own first sighting when first_seen is absent', () => {
        const e = fromMempool({ first_seen: null });
        expect(e.timestamp).toBe(NOW);
        expect(e.pending.firstSeenMs).toBeNull();
    });
    it('lowercases the hash so the merge key is stable across sources', () => {
        expect(fromMempool().txHash).toBe('aabbcc');
    });
    it('rejects a row with no transaction hash', () => {
        expect(fromMempool({ tx_hash: '' })).toBeNull();
    });
    it('keeps the raw action string for the pending detail branch', () => {
        expect(fromMempool().pending.data).toBe('SEND|2|XCHAIN|100|' + OURS);
    });
});

describe('pendingTxToEntry', () => {
    it('times the entry from our broadcast until the network sees it', () => {
        expect(fromLocal().timestamp).toBe(Date.parse('2026-08-27T00:00:10.000Z'));
        expect(fromLocal().pending.firstSeenMs).toBeNull();
    });
    it('prefers a recorded network sighting over our broadcast time', () => {
        const e = fromLocal({ mempoolSeenAt: '2026-08-27T00:01:00.000Z' });
        expect(e.timestamp).toBe(Date.parse('2026-08-27T00:01:00.000Z'));
        expect(e.pending.firstSeenMs).toBe(Date.parse('2026-08-27T00:01:00.000Z'));
    });
    it('drops a record that has not been sent yet or is already indexed', () => {
        expect(fromLocal({ status: 'queued' })).toBeNull();
        expect(fromLocal({ status: 'indexed' })).toBeNull();
    });
    it('drops a live record with no txid: there is nothing to merge on', () => {
        expect(fromLocal({ txid: null })).toBeNull();
    });
    it('keeps a failed record as a Failed row, because nothing else will ever report it', () => {
        const e = fromLocal({ status: 'failed', error: 'Insufficient funds' });
        expect(e).not.toBeNull();
        expect(e.pending.failed).toBe(true);
        expect(e.pending.error).toBe('Insufficient funds');
        expect(e.raw.status).toBe('failed');
        expect(classifyEntryStatus(e)).toBe('failed');
        expect(pendingDisplayState(e, NOW)).toBe('failed');
    });
    it('keeps a failed record with NO txid (it died in compose or signing), keyed by its own id', () => {
        const e = fromLocal({ status: 'failed', txid: null, error: 'Fee estimate unavailable' });
        expect(e).not.toBeNull();
        expect(e.txHash).toBe('');
        expect(e.key).toBe(`pending:${CHAIN}:ptx-ptx-1`);
        expect(e.pending.pendingTxId).toBe('ptx-1');
        expect(classifyEntryStatus(e)).toBe('failed');
    });
    it('dates a failure by the send, never by a mempool that never saw it', () => {
        const e = fromLocal({ status: 'failed', txid: null, mempoolSeenAt: '2026-08-27T00:01:00.000Z' });
        expect(e.timestamp).toBe(Date.parse('2026-08-27T00:00:10.000Z'));
        expect(e.pending.firstSeenMs).toBe(Date.parse('2026-08-27T00:01:00.000Z'));
    });
    it('drops a failed record that has neither txid nor id: it has no identity to render', () => {
        expect(fromLocal({ status: 'failed', txid: null, id: null })).toBeNull();
    });
    it('marks an RBF-replaced record and names its replacement', () => {
        const e = fromLocal({ status: 'rbf-replaced', rbfReplacement: 'FFEEDD' });
        expect(e.pending.replaced).toBe(true);
        expect(e.pending.replacementTxHash).toBe('ffeedd');
    });
});

describe('mergePendingEntries', () => {
    const confirmed = (txHash, over = {}) => ({
        key: 'k', chainId: CHAIN, address: OURS, actionIndex: '10', action: 'SEND',
        blockIndex: 5, timestamp: NOW, txHash, source: THEIRS, raw: {}, link: null, ...over,
    });

    it('drops a pending entry the confirmed feed already carries', () => {
        const out = mergePendingEntries({
            confirmed: [confirmed('aabbcc')],
            pending: [fromMempool()],
        });
        expect(out.pending).toHaveLength(0);
        expect(out.entries).toHaveLength(1);
        expect(out.entries[0].blockIndex).toBe(5);
    });

    it('matches the confirmed hash case-insensitively', () => {
        const out = mergePendingEntries({
            confirmed: [confirmed('AABBCC')],
            pending: [fromMempool()],
        });
        expect(out.pending).toHaveLength(0);
    });

    it('replaces a local pending row with a reason-qualified invalid explorer row as Failed', () => {
        const explorerRow = normalizeHistoryRow({
            action_index: 17,
            action: 'ISSUE',
            status: 'invalid: TICK (length)',
            block_index: 7707,
            tx_hash: 'DDEEFF',
        }, { chainId: CHAIN, address: OURS });
        const out = mergePendingEntries({
            confirmed: [explorerRow],
            pending: [fromLocal()],
        });

        expect(out.pending).toHaveLength(0);
        expect(out.entries).toHaveLength(1);
        expect(out.entries[0]).toBe(explorerRow);
        expect(classifyEntryStatus(out.entries[0])).toBe('failed');
        expect(isInFlightEntry(out.entries[0])).toBe(false);
        expect(classifyEntryStatus(out.entries[0])).not.toBe('confirmed');
    });

    it('deduplicates one confirmed action returned for two wallet addresses', () => {
        const out = mergePendingEntries({
            confirmed: [
                confirmed('', { address: OURS }),
                confirmed('AABBCC', { address: 'secondOwnAddress' }),
            ],
            pending: [fromMempool()],
        });
        expect(out.pending).toHaveLength(0);
        expect(out.entries).toEqual([confirmed('', { address: OURS })]);
    });

    it('keeps a pending entry whose hash confirmed on a DIFFERENT chain', () => {
        const out = mergePendingEntries({
            confirmed: [confirmed('aabbcc', { chainId: 'dogecoin-regtest' })],
            pending: [fromMempool()],
        });
        expect(out.pending).toHaveLength(1);
    });

    it('folds our local record into the network row, keeping both halves', () => {
        const local = fromLocal({ txid: 'AABBCC' }, NOW - 5000);
        const out = mergePendingEntries({ confirmed: [], pending: [local, fromMempool()] });
        expect(out.pending).toHaveLength(1);
        const e = out.pending[0];
        expect(e.pending.origin).toBe('both');
        // Network facts win.
        expect(e.pending.firstSeenMs).toBe(1787886764000);
        expect(e.pending.data).toBe('SEND|2|XCHAIN|100|' + OURS);
        // Local facts the network cannot know survive.
        expect(e.pending.pendingTxId).toBe('ptx-1');
        expect(e.pending.broadcastAtMs).toBe(Date.parse('2026-08-27T00:00:10.000Z'));
        expect(e.pending.direction).toBe('out');
        expect(e.pending.observedAtMs).toBe(NOW - 5000);
        // The local record's own fields stay reachable for the amount annotation.
        expect(e.raw.tick).toBe('XCHAIN');
        expect(e.raw.amount).toBe('100');
    });

    it('folds the same way whichever order the two sources arrive in', () => {
        const local = fromLocal({ txid: 'AABBCC' }, NOW - 5000);
        const a = mergePendingEntries({ confirmed: [], pending: [local, fromMempool()] });
        const b = mergePendingEntries({ confirmed: [], pending: [fromMempool(), local] });
        expect(a.pending[0]).toEqual(b.pending[0]);
    });

    it('collapses one transaction seen from two of our own addresses', () => {
        const first = mempoolRowToEntry({
            chainId: CHAIN, address: OURS, row: mempoolRow(), ownAddresses: OWN, observedAtMs: NOW,
        });
        const second = mempoolRowToEntry({
            chainId: CHAIN, address: 'otherOwnAddr', row: mempoolRow(), ownAddresses: OWN, observedAtMs: NOW + 9000,
        });
        const out = mergePendingEntries({ confirmed: [], pending: [first, second] });
        expect(out.pending).toHaveLength(1);
        // The earlier sighting wins, so the row does not jump between polls.
        expect(out.pending[0].address).toBe(OURS);
    });

    it('ignores null candidates rather than throwing on them', () => {
        const out = mergePendingEntries({ confirmed: [], pending: [null, fromMempool()] });
        expect(out.pending).toHaveLength(1);
    });
});

describe('the own addresses an entry was read for', () => {
    const SECOND = 'mtkx2FQsecondOwnAddress';

    it('names the address each row was asked for, in its own spelling', () => {
        expect(fromMempool().pending.ownAddresses).toEqual([OURS]);
        expect(fromLocal().pending.ownAddresses).toEqual([OURS]);
    });

    it('keeps both when one transaction is read for two of them', () => {
        const second = mempoolRowToEntry({
            chainId: CHAIN, address: SECOND, row: mempoolRow(), ownAddresses: OWN, observedAtMs: NOW,
        });
        const { pending: [entry, ...more] } = mergePendingEntries({
            confirmed: [], pending: [fromMempool(), second],
        });
        expect(more).toEqual([]);
        expect(entry.pending.ownAddresses).toEqual([OURS, SECOND]);
    });
});

describe('a merged pending entry satisfies the contracts History already has', () => {
    it('classifies as pending', () => {
        expect(classifyEntryStatus(fromMempool())).toBe('pending');
    });

    it('survives the default 30-day date filter, which drops null timestamps', () => {
        const e = fromMempool();
        const kept = applyHistoryFilters([e], {
            dateFromMs: e.timestamp - 30 * 24 * 3600 * 1000,
            dateToMs: e.timestamp + 24 * 3600 * 1000,
        });
        expect(kept).toHaveLength(1);
    });

    it('survives the date filter on the local-observed fallback too', () => {
        const e = fromMempool({ first_seen: null });
        const kept = applyHistoryFilters([e], { dateFromMs: NOW - 1000, dateToMs: NOW + 1000 });
        expect(kept).toHaveLength(1);
    });

    it('offers RBF only when the local signing record says it was enabled', () => {
        const descriptor = { displayName: 'Bitcoin', feeStrategy: { rbfSupported: true } };
        const merged = mergePendingEntries({
            confirmed: [],
            pending: [fromMempool(), fromLocal({
                txid: 'AABBCC',
                rbf: true,
                hasStoredPlan: true,
            })],
        }).pending[0];
        const disabled = mergePendingEntries({
            confirmed: [],
            pending: [fromMempool(), fromLocal({
                txid: 'AABBCC',
                rbf: false,
                hasStoredPlan: true,
            })],
        }).pending[0];
        expect(isEntryReplaceable(merged, { descriptor }).ok).toBe(true);
        expect(isEntryReplaceable(disabled, { descriptor })).toEqual({
            ok: false,
            canSpeedUp: false,
            canCancel: false,
            reason: 'This transaction did not allow fee replacement.',
        });
    });

    it('is not offered for RBF when the action is not coin-moving', () => {
        expect(isEntryReplaceable(fromMempool({ action: 'MINT' })).ok).toBe(false);
    });
});

describe('pendingDisplayState', () => {
    const local = (meta = {}) => ({
        pending: {
            origin: 'local',
            firstSeenMs: null,
            observedAtMs: NOW,
            broadcastAtMs: NOW,
            lastMempoolSeenMs: null,
            direction: 'out',
            destinations: [],
            data: null,
            localStatus: 'broadcast',
            pendingTxId: 'ptx-1',
            replaced: false,
            replacementTxHash: null,
            ...meta,
        },
    });

    it('calls a live mempool row healthy, whatever else is true of it', () => {
        expect(pendingDisplayState(fromMempool(), NOW)).toBe('seen');
        expect(pendingDisplayState(fromMempool({ first_seen: null }), NOW)).toBe('seen');
    });

    it('does not cry wolf inside the window: the decoder polls once a minute', () => {
        // 85s is the measured worst case with nothing at all wrong.
        expect(pendingDisplayState(local(), NOW + 85000)).toBe('awaiting-network');
        expect(pendingDisplayState(local(), NOW + NETWORK_SEEN_WINDOW_MS)).toBe('awaiting-network');
    });

    it('warns once the window has passed with no sighting', () => {
        expect(pendingDisplayState(local(), NOW + NETWORK_SEEN_WINDOW_MS + 1)).toBe('not-seen');
    });

    it('times the window from our broadcast, not from when the view opened', () => {
        // A wallet reopened long after a broadcast must warn immediately
        // rather than restart the clock and look healthy.
        const stale = local({ broadcastAtMs: NOW - 10 * 60 * 1000, observedAtMs: NOW });
        expect(pendingDisplayState(stale, NOW)).toBe('not-seen');
    });

    it('falls back to our own first sighting when there is no broadcast time', () => {
        const noBroadcast = local({ broadcastAtMs: null, observedAtMs: NOW });
        expect(pendingDisplayState(noBroadcast, NOW + NETWORK_SEEN_WINDOW_MS + 1)).toBe('not-seen');
    });

    it('holds a vanished row at healthy through the grace window', () => {
        const gone = local({ lastMempoolSeenMs: NOW });
        expect(pendingDisplayState(gone, NOW + DROPPED_GRACE_MS)).toBe('seen');
    });

    it('reports a vanished row as dropped once the grace window passes', () => {
        const gone = local({ lastMempoolSeenMs: NOW });
        expect(pendingDisplayState(gone, NOW + DROPPED_GRACE_MS + 1)).toBe('dropped');
        expect(classifyEntryStatus(gone, NOW + DROPPED_GRACE_MS + 1)).toBe('failed');
    });

    it('keeps a recently vanished row pending during the grace window', () => {
        const gone = local({ lastMempoolSeenMs: NOW });
        expect(classifyEntryStatus(gone, NOW + DROPPED_GRACE_MS)).toBe('pending');
    });

    it('never reports "not seen" for something that WAS seen', () => {
        // The distinction the two windows exist to make.
        const gone = local({ lastMempoolSeenMs: NOW, broadcastAtMs: NOW - 3600000 });
        expect(pendingDisplayState(gone, NOW + DROPPED_GRACE_MS + 1)).toBe('dropped');
    });

    it('uses a recorded sighting on our own record when no row is live', () => {
        const seenThenGone = local({ firstSeenMs: NOW });
        expect(pendingDisplayState(seenThenGone, NOW + 1000)).toBe('seen');
        expect(pendingDisplayState(seenThenGone, NOW + DROPPED_GRACE_MS + 1)).toBe('dropped');
    });

    it('lets replaced outrank every other reading', () => {
        expect(pendingDisplayState(local({ replaced: true, lastMempoolSeenMs: null }), NOW + 1e9))
            .toBe('replaced');
    });

    it('honours a per-venue window override', () => {
        expect(pendingDisplayState(local(), NOW + 6000, { seenWindowMs: 5000 })).toBe('not-seen');
        expect(pendingDisplayState(local({ lastMempoolSeenMs: NOW }), NOW + 6000, { droppedGraceMs: 5000 }))
            .toBe('dropped');
    });

    it('does not throw on an entry with no pending metadata', () => {
        expect(pendingDisplayState({}, NOW)).toBe('awaiting-network');
        expect(pendingDisplayState(null, NOW)).toBe('awaiting-network');
    });
});

describe('mergeMonotonicChainHeights', () => {
    it('keeps the highest observed height through lagging and missing indexer reads', () => {
        const previous = { [CHAIN]: 500, 'bitcoin-mainnet': 900 };
        expect(mergeMonotonicChainHeights(previous, {
            [CHAIN]: 498,
            'dogecoin-mainnet': 1200,
        })).toEqual({
            [CHAIN]: 500,
            'bitcoin-mainnet': 900,
            'dogecoin-mainnet': 1200,
        });
    });

    it('advances a chain when the indexer reports a higher height', () => {
        expect(mergeMonotonicChainHeights({ [CHAIN]: 500 }, { [CHAIN]: 503 }))
            .toEqual({ [CHAIN]: 503 });
    });
});

describe('compareMergedEntries', () => {
    const conf = (blockIndex, actionIndex) => ({
        blockIndex, actionIndex: String(actionIndex), timestamp: NOW,
    });

    it('sorts every pending entry above every confirmed one', () => {
        const list = [conf(9, 90), fromMempool(), conf(3, 30)].sort(compareMergedEntries);
        expect(list[0].blockIndex).toBe(0);
    });

    it('sorts pending entries newest first', () => {
        const older = fromMempool({ tx_hash: '11', first_seen: 1787886000 });
        const newer = fromMempool({ tx_hash: '22', first_seen: 1787887000 });
        const list = [older, newer].sort(compareMergedEntries);
        expect(list[0].txHash).toBe('22');
    });

    it('leaves the confirmed order exactly as History has always had it', () => {
        const list = [conf(3, 30), conf(9, 91), conf(9, 92)].sort(compareMergedEntries);
        expect(list.map((e) => e.actionIndex)).toEqual(['92', '91', '30']);
    });

    // The reported defect: History merges every chain into one list, and a
    // block height is a per-chain counter. Dogecoin's heights run millions
    // above Bitcoin's, so height alone parked a three-day-old DOGE send above
    // sends made today and kept it there.
    describe('across chains', () => {
        const SEC = Math.floor(NOW / 1000);
        const DAY = 86400;
        // Heights on the scale each chain actually runs at, so the test fails
        // for the original reason rather than on a contrived pair.
        const doge = (secs) => ({
            chainId: 'dogecoin', blockIndex: 5900000, actionIndex: '10', timestamp: secs,
        });
        const btc = (secs) => ({
            chainId: 'bitcoin', blockIndex: 920000, actionIndex: '20', timestamp: secs,
        });

        it('orders by time, not by the taller chain’s block height', () => {
            const list = [doge(SEC - 3 * DAY), btc(SEC)].sort(compareMergedEntries);
            expect(list.map((e) => e.chainId)).toEqual(['bitcoin', 'dogecoin']);
        });

        it('orders the other way round when the DOGE row really is newer', () => {
            const list = [btc(SEC - 3 * DAY), doge(SEC)].sort(compareMergedEntries);
            expect(list.map((e) => e.chainId)).toEqual(['dogecoin', 'bitcoin']);
        });

        it('reads a confirmed second and a pending millisecond on one clock', () => {
            // Both rows land at the same instant on different scales. Raw
            // subtraction would call the pending row fifty thousand years
            // newer; only the pending-first rule may separate them.
            const pending = fromMempool({ first_seen: SEC - 10 * DAY });
            const confirmed = btc(SEC);
            const list = [confirmed, pending].sort(compareMergedEntries);
            expect(list[0].blockIndex).toBe(0);
        });

        it('keeps block and action index as the tie-break within one chain', () => {
            const sameBlockTime = [
                { chainId: 'bitcoin', blockIndex: 920000, actionIndex: '30', timestamp: SEC },
                { chainId: 'bitcoin', blockIndex: 920001, actionIndex: '31', timestamp: SEC },
                { chainId: 'bitcoin', blockIndex: 920000, actionIndex: '29', timestamp: SEC },
            ].sort(compareMergedEntries);
            expect(sameBlockTime.map((e) => e.actionIndex)).toEqual(['31', '30', '29']);
        });

        it('sinks a confirmed row with no usable timestamp below every dated one', () => {
            const undated = { chainId: 'litecoin', blockIndex: 3100000, actionIndex: '1', timestamp: 0 };
            const list = [undated, btc(SEC - 30 * DAY)].sort(compareMergedEntries);
            expect(list.map((e) => e.chainId)).toEqual(['bitcoin', 'litecoin']);
        });
    });
});

// ---------------------------------------------------------------------------
// A record the wallet itself proved into a block: still blockless in shape,
// confirmed in every reading.
// ---------------------------------------------------------------------------

describe('a chain-confirmed local record', () => {
    const settled = (over = {}) => fromLocal({
        status: 'indexed',
        chainConfirmed: true,
        confirmedBlockIndex: 67881853,
        confirmedAt: '2026-08-27T00:05:00.000Z',
        broadcastAt: '2026-08-26T00:00:10.000Z',
        ...over,
    });

    it('builds an entry although its status is indexed, carrying the proof in its meta', () => {
        const e = settled();
        expect(e).not.toBeNull();
        expect(e.blockIndex).toBe(0);
        expect(e.pending.chainConfirmed).toBe(true);
        expect(e.pending.confirmedBlockIndex).toBe(67881853);
        expect(e.pending.confirmedAtMs).toBe(Date.parse('2026-08-27T00:05:00.000Z'));
        // An indexed record WITHOUT the proof is the explorer row's to show.
        expect(fromLocal({ status: 'indexed' })).toBeNull();
        // A live record carries no proof.
        const live = fromLocal();
        expect(live.pending.chainConfirmed).toBe(false);
        expect(live.pending.confirmedBlockIndex).toBeNull();
    });

    it('reads as confirmed, outranking the warning states it would otherwise fall into', () => {
        // Broadcast a day ago with no sighting: not-seen, were it not in a block.
        const days = 24 * 3600 * 1000;
        expect(pendingDisplayState(settled(), NOW + days)).toBe('confirmed');
        expect(pendingDisplayState(settled({ mempoolSeenAt: '2026-08-26T00:01:00.000Z' }), NOW + days)).toBe('confirmed');
        // A block wins over our own replacement attempt: the original is what got mined.
        expect(pendingDisplayState(settled({ status: 'indexed', rbfReplacement: 'ff'.repeat(32) }), NOW)).toBe('confirmed');
        // Inclusion without a named block is still inclusion.
        expect(pendingDisplayState(settled({ confirmedBlockIndex: null }), NOW + days)).toBe('confirmed');
    });

    it('classifies as confirmed and is not offered for replacement', () => {
        const e = settled();
        expect(classifyEntryStatus(e)).toBe('confirmed');
        expect(isEntryReplaceable(e)).toEqual({
            ok: false,
            canSpeedUp: false,
            canCancel: false,
            reason: 'Already confirmed.',
        });
        expect(applyHistoryFilters([e], { statusSet: new Set(['confirmed']) })).toHaveLength(1);
        expect(applyHistoryFilters([e], { statusSet: new Set(['pending']) })).toHaveLength(0);
    });

    it('carries the proof through a fold with a mempool row and yields to a confirmed feed row', () => {
        const local = settled({ txid: 'AABBCC' });
        const folded = mergePendingEntries({ confirmed: [], pending: [fromMempool(), local] });
        expect(folded.pending).toHaveLength(1);
        expect(folded.pending[0].pending.chainConfirmed).toBe(true);
        expect(folded.pending[0].pending.confirmedBlockIndex).toBe(67881853);

        const replaced = mergePendingEntries({
            confirmed: [{ chainId: CHAIN, txHash: 'aabbcc', blockIndex: 7707, actionIndex: '9' }],
            pending: [local],
        });
        expect(replaced.pending).toHaveLength(0);
    });
});

describe('failed local records in the merged list', () => {
    it('keeps two txid-less failures apart instead of collapsing them on an empty hash', () => {
        const a = fromLocal({ id: 'ptx-a', status: 'failed', txid: null, error: 'first' });
        const b = fromLocal({ id: 'ptx-b', status: 'failed', txid: null, error: 'second' });
        const merged = mergePendingEntries({ confirmed: [], pending: [a, b] });
        expect(merged.pending).toHaveLength(2);
        expect(merged.pending.map((e) => e.pending.error).sort()).toEqual(['first', 'second']);
    });
    it('lets the mempool overrule a "failed" broadcast that actually landed', () => {
        // A permanent-looking broadcast error can still have gone through;
        // the network row folds the local record in and the failure clears.
        const local = fromLocal({ status: 'failed', txid: 'AABBCC', error: 'timeout' });
        const merged = mergePendingEntries({ confirmed: [], pending: [fromMempool(), local] });
        expect(merged.pending).toHaveLength(1);
        expect(merged.pending[0].pending.failed).toBe(false);
        expect(pendingDisplayState(merged.pending[0], NOW)).toBe('seen');
    });
    it('drops a failed record the confirmed feed already lists', () => {
        const local = fromLocal({ status: 'failed', txid: 'AABBCC' });
        const merged = mergePendingEntries({
            confirmed: [{ chainId: CHAIN, txHash: 'aabbcc', blockIndex: 7707, actionIndex: '9' }],
            pending: [local],
        });
        expect(merged.pending).toHaveLength(0);
    });
});

describe('malformed mempool rows', () => {
    const own = new Set(['mine']);
    const entry = (row) => mempoolRowToEntry({
        chainId: 'c', address: 'mine', row, ownAddresses: own, observedAtMs: 1234,
    });

    it('falls back to the first sighting for a stamp no Date can hold', () => {
        expect(firstSeenToMs(1e30)).toBeNull();
        expect(entry({ tx_hash: 'ab', first_seen: 1e30 }).timestamp).toBe(1234);
    });

    it('refuses a transaction hash that is not text', () => {
        expect(entry({ tx_hash: {} })).toBeNull();
        expect(entry({ tx_hash: ['ab'] })).toBeNull();
    });
});

describe('a send another transaction spent around', () => {
    const spentAround = (over = {}) => fromLocal({ replacedElsewhere: true, ...over });

    it('carries the host verdict onto the entry, and an older host reads as not replaced', () => {
        expect(spentAround().pending.replacedElsewhere).toBe(true);
        expect(fromLocal().pending.replacedElsewhere).toBe(false);
    });

    it('reads as replaced, not pending and not the unseen timeout', () => {
        const later = NOW + NETWORK_SEEN_WINDOW_MS * 4;
        expect(pendingDisplayState(spentAround(), later)).toBe('replaced-elsewhere');
        expect(pendingDisplayState(fromLocal(), later)).toBe('not-seen');
    });

    it('still reads as seen while a mempool lists it', () => {
        const { pending } = mergePendingEntries({
            confirmed: [],
            pending: [fromMempool({ tx_hash: 'DDEEFF' }), spentAround()],
        });
        expect(pending).toHaveLength(1);
        expect(pending[0].pending.replacedElsewhere).toBe(true);
        expect(pendingDisplayState(pending[0], NOW)).toBe('seen');
    });

    it('offers no speed up', () => {
        const descriptor = { coin: 'litecoin', networkKind: 'regtest', rbf: true };
        expect(isEntryReplaceable(spentAround({ rbf: true }), { descriptor }).ok).toBe(false);
    });

    it('says plainly that another transaction spent the same coins', async () => {
        const { pendingCopyFor, PENDING_WARNING_STATES } = await import('../../../packages/core/src/shared/routes/HistoryShared.jsx');
        const { t } = await import('../../../packages/core/src/i18n/index.js');
        const copy = pendingCopyFor('replaced-elsewhere', spentAround());
        expect(t(copy.row)).toBe('replaced');
        expect(t(copy.headline)).toBe('Replaced');
        expect(t(copy.help)).toBe("Another transaction spent the same coins. This one won't confirm.");
        expect(PENDING_WARNING_STATES.has('replaced-elsewhere')).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// A row sits with the rows its status pill names: only an in-flight row ranks
// with the pending ones, and a settled blockless row (Confirmed or Failed)
// orders among the settled rows by its own time.
// ---------------------------------------------------------------------------

describe('isInFlightEntry and the settled order', () => {
    const SEC = Math.floor(NOW / 1000);
    const LATER = NOW + NETWORK_SEEN_WINDOW_MS * 4;
    const indexed = (secs, over = {}) => ({
        chainId: CHAIN, blockIndex: 7700, actionIndex: '1', timestamp: secs, raw: {}, ...over,
    });
    const proved = (confirmedAt) => fromLocal({
        status: 'indexed',
        chainConfirmed: true,
        confirmedBlockIndex: 7701,
        confirmedAt,
        broadcastAt: new Date(NOW - 3_600_000).toISOString(),
    });

    it('reads in flight exactly when classifyEntryStatus reads pending, in every display state', () => {
        const cases = [
            ['seen in a mempool', fromMempool(), NOW],
            ['awaiting the network', fromLocal({ broadcastAt: new Date(NOW).toISOString() }), NOW],
            ['not seen past the window', fromLocal(), LATER],
            ['seen, then dropped', fromLocal({ mempoolSeenAt: new Date(NOW).toISOString() }), NOW + DROPPED_GRACE_MS + 1],
            ['seen, inside the grace', fromLocal({ mempoolSeenAt: new Date(NOW).toISOString() }), NOW + 1000],
            ['replaced by our RBF', fromLocal({ status: 'rbf-replaced', rbfReplacement: 'EE' }), NOW],
            ['coins spent elsewhere', fromLocal({ replacedElsewhere: true }), LATER],
            ['failed before the network', fromLocal({ status: 'failed', txid: null, error: 'x' }), NOW],
            ['proved into a block', proved(new Date(NOW).toISOString()), NOW],
            ['indexed', indexed(SEC), NOW],
            ['indexed but rejected', indexed(SEC, { raw: { status: 'invalid' } }), NOW],
            ['blockless reason-qualified rejection', {
                chainId: CHAIN,
                blockIndex: 0,
                timestamp: NOW,
                raw: { status: '  InVaLiD: TICK (length)  ' },
            }, NOW],
            ['blockless with no meta', { chainId: CHAIN, blockIndex: 0, timestamp: NOW, raw: {} }, NOW],
        ];
        for (const [name, entry, at] of cases) {
            expect([name, isInFlightEntry(entry, at)])
                .toEqual([name, classifyEntryStatus(entry, at) === 'pending']);
        }
    });

    it('dates a proved row by when its block was learned, falling back to its own clock', () => {
        const at = Date.parse('2026-08-27T00:05:00.000Z');
        // One clock: the row shows, sorts and files under the same time.
        expect(proved('2026-08-27T00:05:00.000Z').timestamp).toBe(at);
        expect(entryOrderTimeMs(proved('2026-08-27T00:05:00.000Z'))).toBe(at);
        const noStamp = proved(null);
        expect(entryOrderTimeMs(noStamp)).toBe(noStamp.timestamp);
        expect(entryOrderTimeMs(indexed(SEC))).toBe(SEC * 1000);
    });

    it('orders a proved row among the confirmed rows by its block time, below every in-flight row', () => {
        const list = [
            indexed(SEC - 120, { actionIndex: 'older' }),
            proved(new Date(NOW - 60_000).toISOString()),
            fromMempool({ first_seen: SEC - 3600 }),
            indexed(SEC - 10, { actionIndex: 'newer' }),
        ].sort((a, b) => compareMergedEntries(a, b, NOW));
        expect(list.map((e) => (e.pending?.chainConfirmed ? 'proved' : e.actionIndex || 'in-flight')))
            .toEqual(['in-flight', 'newer', 'proved', 'older']);
    });

    it('orders failed and dropped rows among the settled rows by their own time', () => {
        const at = NOW + DROPPED_GRACE_MS + 1;
        const failed = fromLocal({
            id: 'ptx-failed', status: 'failed', txid: null, error: 'x',
            updatedAt: new Date(NOW - 30_000).toISOString(),
        });
        const dropped = fromLocal({ txid: 'D1', mempoolSeenAt: new Date(NOW - 90_000).toISOString() });
        const list = [
            indexed(SEC - 200, { actionIndex: 'older' }),
            dropped,
            failed,
            indexed(SEC - 10, { actionIndex: 'newer' }),
        ].sort((a, b) => compareMergedEntries(a, b, at));
        expect(list.map((e) => (e.pending?.failed ? 'failed' : e.pending ? 'dropped' : e.actionIndex)))
            .toEqual(['newer', 'failed', 'dropped', 'older']);
    });

    it('keeps a send that has not dropped yet at the top while it waits out the grace', () => {
        const waiting = fromLocal({ mempoolSeenAt: new Date(NOW - 60_000).toISOString() });
        const list = [indexed(SEC), waiting].sort((a, b) => compareMergedEntries(a, b, NOW));
        expect(list[0]).toBe(waiting);
    });
});
