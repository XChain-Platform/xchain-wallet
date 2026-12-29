// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Another surface locks the wallet while a send is broadcasting. The lock
// closes the vault at once, the send still lands, and its last write to its
// pending record is refused. The next unlock builds a second host over the same
// vault table: it finishes the record from the outcome the first host kept
// outside the vault, and lists that outcome for the unlocked surface. The flow
// is stubbed to settle the way submitAction does after a refused write.

import { describe, it, expect, vi } from 'vitest';

const stubs = vi.hoisted(() => ({ run: null }));

vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, flows: { ...actual.flows, issueToken: (...args) => stubs.run(...args) } };
});

const { createBackgroundHost } = await import(
    '../../../packages/extension/src/background/createBackgroundHost.js'
);
const { createLockedSendOutcomeStore, finishPatchFor } = await import(
    '../../../packages/extension/src/background/lockedSendOutcomes.js'
);
const { flows } = await import('@xchain-wallet/core');
const { refusalMayMeanSent } = await import('../../../packages/core/src/flows/broadcastPermanence.js');
const { maybeSentHelpFor, pendingCopyFor } = await import('../../../packages/core/src/shared/routes/HistoryShared.jsx');
const { pendingTxToEntry } = await import('../../../packages/core/src/shared/utils/pendingHistory.js');

const CHAIN = 'bitcoin-regtest';
const W = 'w1';

/** A chrome.storage.session double: one per test, shared by both hosts. */
function sessionArea() {
    const items = {};
    return {
        get: (key, cb) => cb({ [key]: items[key] }),
        set: (patch, cb) => { Object.assign(items, JSON.parse(JSON.stringify(patch))); cb(); },
    };
}

/** The vault's PendingTx rows: both hosts' vaults read this one table, as on disk. */
function pendingTable() {
    const rows = new Map();
    return rows;
}

function vaultOver(rows, { wallets = [W] } = {}) {
    let open = true;
    const assertOpen = () => { if (!open) throw new Error('Vault is closed (masterKey cleared)'); };
    return {
        get isOpen() { return open; },
        close() { open = false; },
        pendingTxs: {
            get: async (id) => { assertOpen(); return rows.has(id) ? { ...rows.get(id) } : null; },
            put: async (rec) => { assertOpen(); rows.set(rec.id, { ...rec }); },
            update: async (id, decide) => {
                assertOpen();
                const next = decide(rows.has(id) ? { ...rows.get(id) } : null);
                if (next == null) return false;
                rows.set(id, { ...next });
                return true;
            },
            findBy: async (k, v) => { assertOpen(); return [...rows.values()].filter((r) => r[k] === v); },
            list: async () => { assertOpen(); return [...rows.values()]; },
            delete: async (id) => { assertOpen(); rows.delete(id); },
        },
        wallets: {
            get: async (id) => { assertOpen(); return wallets.includes(id) ? { id } : null; },
            list: async () => wallets.map((id) => ({ id })),
        },
        settings: {
            get: async () => ({ schemaVersion: 2, ads: { enabled: false, perChain: {} } }),
            put: async () => {},
        },
    };
}

function makeHost(vault, area) {
    const sdk = { encoder: { broadcastTx: vi.fn() }, waitForAction: vi.fn() };
    const host = createBackgroundHost({
        vault,
        chainRegistry: { get: () => ({ id: CHAIN, coin: 'bitcoin', networkKind: 'regtest' }), list: () => [] },
        sdkRegistry: { get: () => sdk, for: () => sdk },
        signerPool: { get: () => null, has: () => false },
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
        broadcastQueueStorage: { load: async () => ({}), save: async () => {}, clear: async () => {} },
        signThrottleStorage: null,
        logConsoleStorage: null,
        lockedSendOutcomes: createLockedSendOutcomeStore({ area }),
    });
    return async (type, request) => host.handle({ type, request });
}

const RECORD = {
    id: 'ptx-1',
    status: 'broadcasting',
    txid: 'aa'.repeat(32),
    txHex: 'beef',
    revealTxHex: 'feed',
    revealTxid: 'reveal-txid',
    fromAddress: 'bcrt1qsource',
    actionSummary: 'Send 0.0003 BTC to bcrt1qdest',
};

const NOTHING_SENT = 'pending.detail.failedHelp';
const CHECK_FIRST = 'shell.queuedBroadcastBanner.permanentFailureRemoved';

const entryOf = (pendingTx) => pendingTxToEntry({
    chainId: CHAIN, address: RECORD.fromAddress, pendingTx, ownAddresses: new Set(), observedAtMs: 1,
});
/** The key of the sentence History shows for a failed record. */
const historyHelp = (pendingTx) => pendingCopyFor('failed', entryOf(pendingTx)).help;

describe('a failure an earlier build stored without its reason', () => {
    it('says to check activity first', () => {
        const stored = { ...RECORD, status: 'failed', error: null };
        expect(historyHelp(stored)).toBe(CHECK_FIRST);
        // The detail page shows its own sentence instead of the recorded reason.
        expect(maybeSentHelpFor(entryOf(stored))).not.toBeNull();
    });

    it('says the same once this build finishes the record', () => {
        const record = { ...RECORD, error: null };
        expect(historyHelp({ ...record, ...finishPatchFor({ kind: 'failed', at: 1 }, record) })).toBe(CHECK_FIRST);
    });

    // The transaction ID is written just before the broadcast, and a refused write stops the send.
    it('still says nothing was sent when the record never got a transaction ID', () => {
        expect(historyHelp({ ...RECORD, txid: null, status: 'failed', error: null })).toBe(NOTHING_SENT);
    });
});

describe('finishPatchFor', () => {
    const entry = { kind: 'failed', at: 1, commitLanded: true, commitTxid: 'commit-txid' };

    it('keeps a commit-landed permanent failure broadcast on the commit txid', () => {
        expect(finishPatchFor(entry, { status: 'broadcasting', txid: 'reveal-txid' })).toEqual({
            status: 'broadcast',
            txid: 'commit-txid',
            broadcastAt: new Date(1).toISOString(),
        });
    });

    it('still fails a single-phase permanent failure', () => {
        expect(finishPatchFor({ kind: 'failed', at: 1 }, { status: 'broadcasting' }))
            .toEqual({ status: 'failed' });
    });

    it('does not rewrite a commit-landed record already broadcast or indexed', () => {
        expect(finishPatchFor(entry, { status: 'broadcast' })).toBeNull();
        expect(finishPatchFor(entry, { status: 'indexed' })).toBeNull();
    });

    it('carries the commit mark only for a commit-landed queued failure', () => {
        expect(finishPatchFor({ ...entry, kind: 'queued', txid: 'reveal-txid' }, { status: 'broadcasting' }))
            .toMatchObject({
                status: 'queued', txid: 'reveal-txid', commitLanded: true, commitTxid: 'commit-txid',
            });
        expect(finishPatchFor({ kind: 'queued', at: 1, txid: 'single-txid' }, { status: 'broadcasting' }))
            .toEqual({ status: 'queued', txid: 'single-txid' });
    });

    it('promotes stored reveal bytes on a commit-landed queued failure', () => {
        const patch = finishPatchFor(
            { ...entry, kind: 'queued', txid: 'reveal-txid' },
            { status: 'broadcasting', txHex: 'commit-hex', revealTxHex: 'reveal-hex' },
        );
        expect(patch).toMatchObject({ commitLanded: true, txHex: 'reveal-hex' });
    });

    it('does not overwrite txHex when an older record has no reveal bytes', () => {
        const patch = finishPatchFor(
            { ...entry, kind: 'queued', txid: 'reveal-txid' },
            { status: 'broadcasting', txHex: 'commit-hex' },
        );
        expect(patch).not.toHaveProperty('txHex');
    });
});

/** The first host's send: the record reaches its checkpoint, then the lock closes the vault mid-broadcast. */
async function sendAcrossLock({ settle, record = RECORD }) {
    const rows = pendingTable();
    const area = sessionArea();
    const first = vaultOver(rows);
    const call = makeHost(first, area);
    stubs.run = async () => {
        rows.set(RECORD.id, { ...record });
        first.close();
        return settle();
    };
    const outcome = await call('action.issue', { walletId: W, chainId: CHAIN, amount: '0.0003', tick: 'BTC' })
        .catch((err) => ({ thrown: err }));
    return { rows, area, outcome };
}

describe('a send that settles after another surface locks the wallet', () => {
    it('finishes the record and lists the outcome at the next unlock', async () => {
        const { rows, area, outcome } = await sendAcrossLock({
            settle: () => ({ txid: RECORD.txid, pendingTxId: RECORD.id, pendingTxWriteError: 'Vault is closed (masterKey cleared)' }),
        });
        expect(outcome.ok).toBe(true);
        expect(outcome.result.txid).toBe(RECORD.txid);
        expect(rows.get(RECORD.id).status).toBe('broadcasting');

        const call = makeHost(vaultOver(rows), area);
        const listed = await call('send.lockedOutcomes.list', { walletId: W });
        expect(listed.ok).toBe(true);
        expect(listed.result).toEqual([expect.objectContaining({
            id: RECORD.id,
            kind: 'sent',
            txid: RECORD.txid,
            amount: '0.0003',
            tick: 'BTC',
            summary: RECORD.actionSummary,
        })]);
        expect(rows.get(RECORD.id)).toMatchObject({ status: 'broadcast', txid: RECORD.txid });
        expect(rows.get(RECORD.id).broadcastAt).toBeTruthy();
        // The note outside the vault carries no signed bytes.
        expect(JSON.stringify(listed.result)).not.toContain(RECORD.txHex);

        await call('send.lockedOutcomes.clear', { ids: [RECORD.id] });
        expect((await call('send.lockedOutcomes.list', { walletId: W })).result).toEqual([]);
    });

    it('keeps a transient failure as queued and hands the error back unchanged', async () => {
        const failure = new Error('connection refused');
        failure.name = flows.BROADCAST_FAILED_TRANSIENT_NAME;
        failure.txid = RECORD.txid;
        failure.pendingTxId = RECORD.id;
        failure.pendingTxWriteError = 'Vault is closed (masterKey cleared)';
        const { rows, area, outcome } = await sendAcrossLock({ settle: () => { throw failure; } });
        expect(outcome.ok).toBe(false);
        expect(outcome.error.name).toBe(flows.BROADCAST_FAILED_TRANSIENT_NAME);

        const call = makeHost(vaultOver(rows), area);
        const listed = await call('send.lockedOutcomes.list', { walletId: W });
        expect(listed.result).toEqual([expect.objectContaining({ id: RECORD.id, kind: 'queued' })]);
        expect(rows.get(RECORD.id).status).toBe('queued');
        expect(rows.get(RECORD.id).commitLanded).toBeUndefined();
    });

    it('finishes a late policy refusal as failed after unlock', async () => {
        const failure = Object.assign(new Error('network changed'), {
            name: 'ActiveNetworkChangedError',
            pendingTxId: RECORD.id,
            pendingTxWriteError: 'Vault is closed (masterKey cleared)',
        });
        const { rows, area, outcome } = await sendAcrossLock({ settle: () => { throw failure; } });

        expect(outcome.ok).toBe(false);
        expect(outcome.error.name).toBe('ActiveNetworkChangedError');
        expect((await createLockedSendOutcomeStore({ area }).list())[0])
            .toMatchObject({ kind: 'failed', pendingTxId: RECORD.id });

        await makeHost(vaultOver(rows), area)('send.lockedOutcomes.list', { walletId: W });

        expect(rows.get(RECORD.id)).toMatchObject({ status: 'failed' });
    });

    it.each([
        ['Missing inputs', true],
        ['txn-mempool-conflict', true],
        ['txn-already-known', true],
        ['Transaction already in block chain', true],
        ['conflicting transaction already confirmed', true],
        ['dust', false],
    ])('tells a refusal the payment itself may explain from one it cannot: %s', async (reason, mayHaveSent) => {
        const message = `broadcast failed (phase1): ${reason}`;
        const failure = Object.assign(new Error(message), {
            name: flows.BROADCAST_FAILED_PERMANENT_NAME,
            txid: RECORD.txid,
            pendingTxId: RECORD.id,
            pendingTxWriteError: 'Vault is closed (masterKey cleared)',
        });
        const { rows, area } = await sendAcrossLock({ settle: () => { throw failure; } });
        const listed = await makeHost(vaultOver(rows), area)('send.lockedOutcomes.list', { walletId: W });

        expect(listed.result[0]).toMatchObject({ kind: 'failed', mayHaveSent });
        // History reads the record, so it needs the reason to say the same thing.
        expect(rows.get(RECORD.id).status).toBe('failed');
        expect(refusalMayMeanSent(rows.get(RECORD.id).error)).toBe(mayHaveSent);
        expect(historyHelp(rows.get(RECORD.id))).toBe(mayHaveSent ? CHECK_FIRST : NOTHING_SENT);
    });

    it.each([
        ['a freeze before anything went out', RECORD, { name: 'PanicModeActiveError' }, false, NOTHING_SENT],
        ['a freeze after the first half went out', RECORD, { name: 'PanicModeActiveError', commitLanded: true }, true, CHECK_FIRST],
        ['a stop before the broadcast', { ...RECORD, status: 'signed', txid: null }, {}, false, NOTHING_SENT],
    ])('says nothing was sent only when that is known: %s', async (_name, record, fields, mayHaveSent, help) => {
        const failure = Object.assign(new Error('stopped'), {
            pendingTxId: RECORD.id, pendingTxWriteError: 'Vault is closed (masterKey cleared)', ...fields,
        });
        const { rows, area } = await sendAcrossLock({
            record: { ...record, error: null }, settle: () => { throw failure; },
        });
        const listed = await makeHost(vaultOver(rows), area)('send.lockedOutcomes.list', { walletId: W });

        expect(listed.result[0]).toMatchObject({ mayHaveSent });
        expect(rows.get(RECORD.id).status).toBe('failed');
        expect(historyHelp(rows.get(RECORD.id))).toBe(help);
    });

    it('keeps a commit-landed permanent failure broadcast after unlock', async () => {
        const failure = Object.assign(new Error('reveal refused'), {
            name: flows.BROADCAST_FAILED_PERMANENT_NAME,
            txid: 'reveal-txid',
            pendingTxId: RECORD.id,
            pendingTxWriteError: 'Vault is closed (masterKey cleared)',
            commitLanded: true,
            commitTxid: RECORD.txid,
        });
        const { rows, area } = await sendAcrossLock({ settle: () => { throw failure; } });
        expect((await createLockedSendOutcomeStore({ area }).list())[0]).toMatchObject({
            kind: 'failed', commitLanded: true, commitTxid: RECORD.txid,
        });
        const listed = await makeHost(vaultOver(rows), area)('send.lockedOutcomes.list', { walletId: W });

        expect(listed.result[0]).toMatchObject({ kind: 'failed' });
        expect(rows.get(RECORD.id)).toMatchObject({ status: 'broadcast', txid: RECORD.txid });
    });

    it('keeps the commit mark on a transient failure after unlock', async () => {
        const failure = Object.assign(new Error('connection refused'), {
            name: flows.BROADCAST_FAILED_TRANSIENT_NAME,
            txid: 'reveal-txid',
            pendingTxId: RECORD.id,
            pendingTxWriteError: 'Vault is closed (masterKey cleared)',
            commitLanded: true,
            commitTxid: RECORD.txid,
        });
        const { rows, area } = await sendAcrossLock({ settle: () => { throw failure; } });
        await makeHost(vaultOver(rows), area)('send.lockedOutcomes.list', { walletId: W });

        expect(rows.get(RECORD.id)).toMatchObject({
            status: 'queued', txid: 'reveal-txid', txHex: RECORD.revealTxHex,
            commitLanded: true, commitTxid: RECORD.txid,
        });
    });

    it('drops the outcome of a wallet removed before the unlock', async () => {
        const { rows, area } = await sendAcrossLock({
            settle: () => ({ txid: RECORD.txid, pendingTxId: RECORD.id, pendingTxWriteError: 'closed' }),
        });
        const call = makeHost(vaultOver(rows, { wallets: [] }), area);
        expect((await call('send.lockedOutcomes.list', { walletId: W })).result).toEqual([]);
        expect(await createLockedSendOutcomeStore({ area }).list()).toEqual([]);
    });

    it('keeps nothing when the vault is still open', async () => {
        const rows = pendingTable();
        const area = sessionArea();
        const call = makeHost(vaultOver(rows), area);
        stubs.run = async () => ({ txid: RECORD.txid, pendingTxId: RECORD.id, pendingTxWriteError: 'disk full' });
        await call('action.issue', { walletId: W, chainId: CHAIN });
        expect(await createLockedSendOutcomeStore({ area }).list()).toEqual([]);
    });
});
