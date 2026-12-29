// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';

const CHAIN = 'bitcoin-regtest';
const TXID = 'ab'.repeat(32);
const ADDRESS = 'bcrt1qwallet';

function hostWith(utxos) {
    const now = new Date().toISOString();
    const record = {
        schemaVersion: 3,
        id: 'legacy-signed-broadcast',
        chain: 'bitcoin',
        network: 'regtest',
        fromAddress: 'unknown',
        toAddress: 'unknown',
        action: 'BROADCAST_SIGNED_TX',
        actionSummary: 'Raw signed transaction broadcast via broadcast.signedTx',
        psbtHex: '',
        txHex: '00',
        txid: TXID,
        status: 'broadcast',
        createdAt: now,
        broadcastAt: now,
        confirmedAt: null,
        rbfReplacement: null,
        error: null,
        rbf: null,
    };
    const getUTXOs = vi.fn(async () => ({ utxos }));
    const host = createBackgroundHost({
        vault: {
            pendingTxs: { list: vi.fn(async () => [record]), delete: vi.fn() },
        },
        chainRegistry: {
            get: (id) => (id === CHAIN ? {
                id: CHAIN, coin: 'bitcoin', networkKind: 'regtest', feeStrategy: { rbfSupported: true },
            } : null),
        },
        sdkRegistry: { get: () => ({ encoder: { getUTXOs } }) },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return { host, getUTXOs };
}

describe('pending signed-broadcast CPFP eligibility', () => {
    it.each([
        ['offers CPFP when the address has an unspent output from the transaction', [{ txid: TXID, vout: 1 }], true],
        ['withholds Speed up when the address has no output from the transaction', [], false],
    ])('%s', async (_label, utxos, expected) => {
        const { host, getUTXOs } = hostWith(utxos);
        const response = await host.handle({
            type: 'pendingTxs.forAddress',
            request: { chainId: CHAIN, address: ADDRESS, walletId: 'wallet-1' },
        });

        expect(response.ok, JSON.stringify(response.error ?? {})).toBe(true);
        expect(response.result[0]).toMatchObject({
            id: 'legacy-signed-broadcast',
            hasStoredPlan: false,
            hasWalletChange: expected,
        });
        expect(getUTXOs).toHaveBeenCalledWith(ADDRESS);
    });
});
