// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A broadcast that ends without an answer may still have reached the network,
// so the submit path asks for the txid before it reports the send as failed.

import { describe, it, expect, vi } from 'vitest';
import { submitWithSigner } from '../../../packages/core/src/sdk/submitWithSigner.js';
import { faithfulRegistry } from '../../helpers/atomicBuild/faithfulBuild.js';

const COMMIT = 'a1'.repeat(32);
const REVEAL = 'b2'.repeat(32);
const inBlock = { block_height: 94474 };
const timedOut = () => Object.assign(new Error('Encoder request timed out'), { code: 'ENCODER_TIMEOUT' });

const revealLegs = () => ({
    inputs: [{ prevTxHash: COMMIT, prevTxIndex: 0, scriptType: 'p2sh', redeemScriptHex: '0100' }],
    outputs: [{ scriptType: 'p2sh', scriptPubKeyHex: '6a00', value: 0 }],
});

function harness({ encoding = 'OP_RETURN', broadcastTx, reads = {}, getUnconfirmed }) {
    const encoder = {
        createTx: vi.fn(async () => ({ psbt: 'PHASE1', encoding })),
        spendP2sh: vi.fn(async () => ({ psbt: 'PHASE2' })),
        broadcastTx: vi.fn(broadcastTx),
        ...reads,
    };
    const args = {
        sdkRegistry: faithfulRegistry({
            encoder,
            actions: { createAction: () => ({ actionString: 'DEPLOY|0|x|1', action: 'DEPLOY', version: 0 }) },
            wallet: { decomposePsbt: () => revealLegs() },
            ...(getUnconfirmed ? { getUnconfirmed } : {}),
        }),
        chainId: 'litecoin-regtest',
        chainRegistry: { get: () => ({ id: 'litecoin-regtest', coin: 'litecoin' }) },
        actionData: { action: 'DEPLOY', params: { VERSION: '0', CODE: 'x', GAS_LIMIT: '1' } },
        encoderOpts: { pubkey: 'pub', sourceAddress: 'rltc1qsrc' },
        signer: {
            kind: 'software',
            signPsbt: vi.fn(async ({ psbtHex }) => ({ txHex: `TX(${psbtHex})`, txid: psbtHex === 'PHASE1' ? COMMIT : REVEAL })),
        },
        signingPaths: [{ inputIndex: 0, path: 'm/0' }],
    };
    return { encoder, args };
}

describe('submitWithSigner after a broadcast with no answer', () => {
    it.each([
        ['a block', { reads: { getTxBlock: async () => inBlock } }],
        ['the mempool', { reads: { getTxBlock: async () => null }, getUnconfirmed: async () => [{ tx_hash: COMMIT }] }],
        ['the encoder status read', { reads: { rpc: async (method) => (method === 'get_tx_status' ? { status: 'mempool' } : null) } }],
    ])('resolves as sent when %s has the transaction', async (_name, chain) => {
        const h = harness({ broadcastTx: async () => { throw timedOut(); }, ...chain });

        expect((await submitWithSigner(h.args)).txid).toBe(COMMIT);
        expect(h.encoder.broadcastTx).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['is unknown', async () => null],
        ['cannot be looked up', async () => { throw new Error('tracker down'); }],
    ])('fails with the signed bytes when the txid %s', async (_name, getTxBlock) => {
        const h = harness({ broadcastTx: async () => { throw timedOut(); }, reads: { getTxBlock } });

        await expect(submitWithSigner(h.args)).rejects.toMatchObject({
            name: 'BroadcastFailedError', phase: 'phase1', txid: COMMIT, signedTxHex: 'TX(PHASE1)',
        });
    });

    it('never looks up a transaction the node refused', async () => {
        const getTxBlock = vi.fn(async () => inBlock);
        const refusal = Object.assign(new Error('Encoder RPC error: dust'), { details: { context: { node_code: -26 } } });
        const h = harness({ broadcastTx: async () => { throw refusal; }, reads: { getTxBlock } });

        await expect(submitWithSigner(h.args)).rejects.toMatchObject({ name: 'BroadcastFailedError' });
        expect(getTxBlock).not.toHaveBeenCalled();
    });

    it('continues to the reveal, and resolves, when both legs timed out but landed', async () => {
        const h = harness({
            encoding: 'P2SH', broadcastTx: async () => { throw timedOut(); }, reads: { getTxBlock: async () => inBlock },
        });

        expect((await submitWithSigner(h.args)).txid).toBe(REVEAL);
        expect(h.encoder.broadcastTx.mock.calls.map(([hex]) => hex)).toEqual(['TX(PHASE1)', 'TX(PHASE2)']);
    });
});
