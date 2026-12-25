// @vitest-environment node

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Look up a finalized multisig transaction by the txid of its own bytes when its
// broadcast ends without an answer or meets "missing inputs". Only "found" closes it.

import { describe, expect, it, vi } from 'vitest';
import { finalizeMultisigSigningSession } from '../../../packages/core/src/flows/multisigSigning.js';
import { rawTxid } from '../../../packages/core/src/signers/verifySignedTx.js';
import { signedTxFor } from '../../helpers/signedTx.js';

const SIGNED = signedTxFor({ inputs: [{ type: 'p2wsh-multisig' }] });
const TXID = rawTxid(SIGNED.txHex);

const timedOut = () => Object.assign(new Error('Encoder request timed out'), { code: 'ENCODER_TIMEOUT' });
const refusedWith = (nodeCode, message) => Object.assign(new Error(`Encoder RPC error: ${message}`), {
    code: 'ENCODER_RPC_ERROR',
    details: { rpcError: { code: -32010, message, data: { reason: 'NODE_REJECTED', node_code: nodeCode } } },
});
const missingInputs = () => refusedWith(-25, 'bad-txns-inputs-missingorspent');

/** Hold one finalized session; `statusOf` answers the encoder's lookup of a txid. */
function harness({ broadcastTx, statusOf }) {
    const records = new Map([['session-1', {
        id: 'session-1', walletId: 'wallet-1', chainId: 'bitcoin-regtest', status: 'finalized',
        psbtHex: '70736274ff01', finalizedTxHex: SIGNED.txHex, txid: null, cosignerPubkeys: [],
    }]]);
    const rpc = vi.fn(async (_method, { txid }) => ({ status: statusOf(txid) }));
    const sdk = {
        encoder: { broadcastTx: vi.fn(broadcastTx), rpc },
        wallet: { decomposePsbt: () => ({ inputs: SIGNED.prevouts }) },
    };
    return {
        rpc,
        broadcastTx: sdk.encoder.broadcastTx,
        session: () => records.get('session-1'),
        run: () => finalizeMultisigSigningSession({
            vault: { multisigSigningSessions: {
                get: async (id) => structuredClone(records.get(id) ?? null),
                put: async (next) => { records.set(next.id, structuredClone(next)); },
            } },
            sdkRegistry: { get: () => sdk },
            sessionId: 'session-1',
            broadcast: true,
        }),
    };
}

describe('a finalized multisig transaction whose broadcast timed out', () => {
    it('is recorded as sent when the retry meets "missing inputs" and the network shows its txid', async () => {
        let mined = false;
        const answers = [timedOut(), missingInputs()];
        const h = harness({
            broadcastTx: async () => { throw answers.shift(); },
            statusOf: (txid) => (mined && txid === TXID ? 'chain' : 'unknown'),
        });
        await expect(h.run()).rejects.toThrow(/timed out/);
        expect(h.session().status).toBe('finalized');

        mined = true;
        expect(await h.run()).toMatchObject({ status: 'broadcast', txid: TXID });
        expect(h.session()).toMatchObject({ status: 'broadcast', txid: TXID });
    });

    it('is recorded as sent at once when the network already shows its txid', async () => {
        const h = harness({
            broadcastTx: async () => { throw timedOut(); },
            statusOf: (txid) => (txid === TXID ? 'mempool' : 'unknown'),
        });
        expect(await h.run()).toMatchObject({ status: 'broadcast', txid: TXID });
        expect(h.broadcastTx).toHaveBeenCalledTimes(1);
    });

    it('stays finalized with the node\'s own error when the network does not show its txid', async () => {
        const h = harness({ broadcastTx: async () => { throw missingInputs(); }, statusOf: () => 'unknown' });
        await expect(h.run()).rejects.toThrow(/missingorspent/);
        expect(h.rpc).toHaveBeenCalledWith('get_tx_status', { txid: TXID });
        expect(h.session()).toMatchObject({ status: 'finalized', txid: null });
    });

    it('is not looked up after a clear refusal that can pass later', async () => {
        const h = harness({
            broadcastTx: async () => { throw refusedWith(-26, 'mempool min fee not met'); }, statusOf: () => 'chain',
        });
        await expect(h.run()).rejects.toThrow(/min fee/);
        expect(h.rpc).not.toHaveBeenCalled();
        expect(h.session().status).toBe('finalized');
    });
});
