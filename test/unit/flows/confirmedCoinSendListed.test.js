// @vitest-environment node

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -

// A plain coin send confirmed by the balance read still shows in History.

import { describe, expect, it } from 'vitest';
import { addressBalances } from '../../../packages/core/src/flows/balances.js';
import { livePendingTxs } from '../../../packages/core/src/flows/pendingTxFeed.js';
import { pendingDisplayState, pendingTxToEntry } from '../../../packages/core/src/shared/utils/pendingHistory.js';

const CHAIN_ID = 'bitcoin-regtest';
const SOURCE = 'bcrt1qsource';
const TXID = 'aa'.repeat(32);
const descriptor = { id: CHAIN_ID, coin: 'bitcoin', networkKind: 'regtest' };
const chainRegistry = { get: () => descriptor, descriptorFor: () => descriptor, chainIdFor: () => CHAIN_ID };
const sdkRegistry = {
    get: () => ({
        getBalances: async () => [],
        getAddress: async () => ({ address: SOURCE, balances: { confirmed: '1' } }),
        encoder: { getTxBlock: async () => ({ block_height: 7 }) },
    }),
};

function vaultOf(record) {
    const rows = new Map([[record.id, record]]);
    return {
        rows,
        pendingTxs: {
            list: async () => [...rows.values()],
            get: async (id) => rows.get(id) ?? null,
            findBy: async (key, value) => [...rows.values()].filter((row) => row[key] === value),
            put: async (row) => { rows.set(row.id, row); },
        },
    };
}

const sent = (over = {}) => ({
    id: 'p1', chain: 'bitcoin', network: 'regtest', fromAddress: SOURCE, toAddress: 'bcrt1qdest',
    action: 'SEND', actionSummary: 'Send 0.002 BTC', status: 'broadcast', txid: TXID,
    tick: 'BTC', amount: '0.002', nativeDebitSats: '200546',
    createdAt: '2026-12-25T00:00:00.000Z', broadcastAt: new Date().toISOString(), ...over,
});

/** Read the balance the way Home does, then list what History shows. */
async function historyAfterBalanceRead(record) {
    const vault = vaultOf(record);
    await addressBalances({ sdkRegistry, chainRegistry, chainId: CHAIN_ID, address: SOURCE, vault });
    expect(vault.rows.get('p1').status).toBe('indexed');
    const listed = await livePendingTxs({ vault, chainRegistry, chainId: CHAIN_ID, address: SOURCE });
    return listed.map((pendingTx) => pendingDisplayState(pendingTxToEntry({
        chainId: CHAIN_ID, address: SOURCE, pendingTx, ownAddresses: new Set([SOURCE]), observedAtMs: Date.now(),
    }), Date.now()));
}

describe('a send the balance read finds in a block', () => {
    it('keeps a plain coin send in History as confirmed', async () => {
        expect(await historyAfterBalanceRead(sent())).toEqual(['confirmed']);
    });

    it('leaves a token send to its explorer row', async () => {
        expect(await historyAfterBalanceRead(sent({ tick: 'XCHAIN', amount: '5' }))).toEqual([]);
    });
});
