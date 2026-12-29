// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The stored flag that says an attempt ended without an answer: the submit path
// writes it, and the core drain reads it before it retires a queued record.

import { beforeEach, describe, it, expect, vi } from 'vitest';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { validatePendingTx } from '../../../packages/core/src/schemas/pendingTx.js';
import { signedTxFor } from '../../helpers/signedTx.js';

const submitWithSignerMock = vi.fn();
vi.mock('../../../packages/core/src/sdk/submitWithSigner.js', async (importOriginal) => ({
    ...(await importOriginal()),
    submitWithSigner: (...args) => submitWithSignerMock(...args),
}));

const { submitAction } = await import('../../../packages/core/src/flows/submitAction.js');
const { drainQueuedBroadcast } = await import('../../../packages/core/src/flows/queuedBroadcast.js');
const { BroadcastFailedError } = await import('../../../packages/core/src/sdk/submitWithSigner.js');

const TX = signedTxFor({ inputs: [{ type: 'p2wpkh' }] });
const TXID = rawTxid(TX.txHex);

function collection(rows = []) {
    const m = new Map(rows.map((r) => [r.id, structuredClone(r)]));
    return {
        get: async (id) => (m.has(id) ? structuredClone(m.get(id)) : null),
        put: async (r) => { m.set(r.id, structuredClone(r)); },
        list: async () => [...m.values()].map((r) => structuredClone(r)),
        findBy: async (k, v) => [...m.values()].filter((r) => r[k] === v),
        delete: async (id) => m.delete(id),
    };
}

describe('submitAction stores how the attempt ended', () => {
    beforeEach(() => { submitWithSignerMock.mockReset(); });

    it.each([
        ['a timeout', new Error('Encoder request timed out'), true],
        ['a clear node refusal', new Error('mempool min fee not met'), false],
    ])('on the record and the queue entry after %s', async (_name, cause, expected) => {
        submitWithSignerMock.mockRejectedValue(new BroadcastFailedError({
            cause, signedTxHex: TX.txHex, txid: TXID, chainId: 'bitcoin-regtest', signedAt: 1, encoding: 'OP_RETURN', phase: 'phase1',
        }));
        const pendingTxs = collection();
        const onBroadcastFailure = vi.fn(async () => true);

        await submitAction({
            vault: { pendingTxs, settings: { get: async () => ({}), put: async () => {} } },
            walletId: 'w1',
            chainRegistry: { get: () => ({ coin: 'bitcoin', networkKind: 'regtest' }) },
            sdkRegistry: {},
            chainId: 'bitcoin-regtest',
            actionData: { action: 'BROADCAST', params: { MESSAGE: 'hello' } },
            encoderOpts: { pubkey: 'ab' },
            prebuiltPsbt: { psbtHex: 'psbt', encoding: 'OP_RETURN', actionString: 'BROADCAST|0|hello', version: 0 },
            signingPaths: [{ inputIndex: 0, path: 'm/0' }],
            signer: { id: 's1', kind: 'hardware' },
            pendingTxMeta: { fromAddress: 'bcrt1qsource', toAddress: null, actionSummary: 'Broadcast' },
            onBroadcastFailure,
        }).catch(() => {});

        const [record] = await pendingTxs.list();
        expect(record).toMatchObject({ status: 'queued', broadcastUnanswered: expected });
        expect(validatePendingTx(record).ok).toBe(true);
        expect(validatePendingTx({ ...record, broadcastUnanswered: 'no' }).ok).toBe(false);
        expect(onBroadcastFailure.mock.calls[0][0].broadcastUnanswered).toBe(expected);
    });
});

describe('drainQueuedBroadcast and the stored flag', () => {
    const missing = async () => { throw new Error('bad-txns-inputs-missingorspent'); };
    async function drain({ flag, broadcastTx = missing, getTxBlock = async () => null, status = 'queued' }) {
        const pendingTxs = collection([{
            id: 'p1', chain: 'bitcoin', network: 'regtest', fromAddress: 'a', status, txHex: TX.txHex, txid: TXID,
            ...(flag === undefined ? {} : { broadcastUnanswered: flag }),
        }]);
        const encoder = { broadcastTx: vi.fn(broadcastTx), getTxBlock };
        const out = await drainQueuedBroadcast({
            vault: { pendingTxs },
            sdkRegistry: { get: () => ({ encoder }) },
            chainRegistry: { chainIdFor: () => 'bitcoin-regtest' },
            pendingTxId: 'p1',
        });
        return { out, encoder, record: await pendingTxs.get('p1') };
    }

    it('retires a refused record only when every attempt was refused', async () => {
        expect((await drain({ flag: false })).record.status).toBe('failed');
        expect((await drain({ flag: true })).record).toMatchObject({ status: 'queued', broadcastUnanswered: true });
        expect((await drain({ flag: undefined })).record.status).toBe('queued');
        expect((await drain({ flag: false, status: 'broadcasting' })).record.status).toBe('queued');
    });

    it('settles as sent, unsent, a record the network already has', async () => {
        const { out, encoder, record } = await drain({ flag: true, getTxBlock: async () => ({ block_height: 9 }) });
        expect(encoder.broadcastTx).not.toHaveBeenCalled();
        expect(out).toMatchObject({ broadcast: true, alreadyOnNetwork: true });
        expect(record).toMatchObject({ status: 'broadcast', txid: TXID });
    });

    it('marks a timed-out attempt', async () => {
        const { record } = await drain({ flag: false, broadcastTx: async () => { throw new Error('Encoder request timed out'); } });
        expect(record).toMatchObject({ status: 'queued', broadcastUnanswered: true });
    });
});
