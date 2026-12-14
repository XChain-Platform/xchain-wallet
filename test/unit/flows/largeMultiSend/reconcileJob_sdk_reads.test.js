// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';

import { reconcileJob } from '../../../../packages/core/src/flows/largeMultiSend/reconcileJob.js';

const COMMIT = 'c'.repeat(64);
const REVEAL = 'd'.repeat(64);
const CARRIER = 'e'.repeat(64);
const FUNDING = Object.freeze({ txid: 'f'.repeat(64), vout: 0, address: 'nZsource' });

function notFound(txid, type) {
    return Object.assign(new Error(`Explorer returned HTTP 404 for /transaction/${txid}/${type}`), {
        code: 'EXPLORER_HTTP_404',
    });
}

// The SDK's own read surface: the explorer route takes `tx_hash` or `tx_index`
// and knows only mined transactions that carry an action; the encoder's
// get_tx_block knows every mined transaction and answers null otherwise.
function sdkReads({ mined = [], actions = [], encoder = true, utxos = [] } = {}) {
    const getTransaction = vi.fn(async (txid, type) => {
        if (type !== 'tx_hash' && type !== 'tx_index') throw notFound(txid, String(type));
        if (!mined.includes(txid) || !actions.includes(txid)) throw notFound(txid, type);
        return { tx_hash: txid, block_index: 900, actions: [{ status: 'valid' }] };
    });
    const getTxBlock = vi.fn(async (txid) => (mined.includes(txid) ? { block_height: 900 } : null));
    return {
        getTransaction,
        getUTXOs: vi.fn(async () => ({ utxos })),
        ...(encoder ? { encoder: { getTxBlock } } : {}),
        getTxBlock,
    };
}

function batch(overrides = {}) {
    return {
        index: 0,
        state: 'signed',
        signedHex: 'stored-hex',
        txHex: 'stored-hex',
        txid: CARRIER,
        txids: [CARRIER],
        fundingOutpoint: FUNDING,
        ...overrides,
    };
}

describe('reconcileJob over the SDK read surface', () => {
    it('reads a mined action carrier through the explorer by tx_hash', async () => {
        const chainRead = sdkReads({ mined: [CARRIER], actions: [CARRIER], encoder: false });
        delete chainRead.getTxBlock;

        const result = await reconcileJob({ carrier: 'data', batches: [batch()] }, chainRead);

        expect(result.batches).toEqual([{ index: 0, verdict: 'done' }]);
        expect(chainRead.getTransaction).toHaveBeenCalledWith(CARRIER, 'tx_hash');
        expect(chainRead.getTransaction.mock.calls.every(([, type]) => type === 'tx_hash')).toBe(true);
    });

    it('places a bare commit through the encoder and leaves an unmined carrier unknown, never stopped', async () => {
        const chainRead = sdkReads({ mined: [COMMIT] });
        const orphan = batch({
            index: 4, state: 'broadcast', encoding: 'P2SH', txid: COMMIT, txids: [COMMIT],
        });
        const unmined = batch({ index: 5 });

        const result = await reconcileJob({ carrier: 'data', batches: [orphan, unmined] }, chainRead);

        expect(result.batches).toEqual([
            { index: 4, verdict: 'done' },
            { index: 5, verdict: 'unknown' },
        ]);
        expect(chainRead.encoder.getTxBlock).toHaveBeenCalledWith(COMMIT);
        expect(chainRead.getUTXOs).not.toHaveBeenCalled();
    });

    it('judges a chunk batch by its reveal once it holds one, not by its mined commit', async () => {
        const chainRead = {
            transaction: vi.fn(async (txid) => (txid === COMMIT ? { block_height: 900 } : null)),
            utxos: vi.fn(async () => []),
        };
        const revealed = batch({
            state: 'signed',
            encoding: 'P2SH',
            txid: REVEAL,
            txids: [COMMIT, REVEAL],
            commitTxid: COMMIT,
            commitTxHex: 'commit-hex',
            revealTxid: REVEAL,
            revealTxHex: 'stored-hex',
        });

        const result = await reconcileJob({ carrier: 'data', batches: [revealed] }, chainRead);

        expect(result.batches).not.toContainEqual({ index: 0, verdict: 'done' });
        expect(chainRead.transaction).toHaveBeenCalledWith(REVEAL, expect.anything());
    });
});
