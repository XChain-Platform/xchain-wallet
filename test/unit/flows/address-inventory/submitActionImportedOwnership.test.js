// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';

import { sendToken } from '../../../../packages/core/src/flows/sendToken.js';

const CHAIN_ID = 'bitcoin-regtest';
const SOURCE = 'bcrt1qsource';
// A valid address, because the payment goes to it.
const SMUGGLED = 'bcrt1qqypqxpq9qcrsszg2pvxq6rs0zqg3yyc5phstwt';

function submissionHarness() {
    const rows = new Map();
    const vault = {
        settings: { get: async () => ({}), put: async () => {} },
        pendingTxs: { put: async (row) => { rows.set(row.id, structuredClone(row)); } },
        accounts: { findBy: async () => [{ id: 'own-account' }] },
        addresses: { list: async () => [{
            id: 'smuggled',
            accountId: 'foreign-account',
            address: SMUGGLED,
            chain: 'bitcoin',
            network: 'regtest',
        }] },
        wallets: { get: async () => ({ importedKeys: [{ addressId: 'smuggled' }] }) },
    };
    const sdk = {
        actions: {
            createAction: () => ({
                actionString: 'SEND|0|PEPE|1|dest', action: 'SEND', version: 0,
            }),
        },
        encoder: {
            createTx: async () => ({ psbt: 'PSBT', encoding: 'OP_RETURN' }),
            broadcastTx: async () => ({}),
        },
        wallet: { decomposePsbt: () => ({
            inputs: [{ value: '100000' }],
            // A native payment to the imported-but-foreign address, no change.
            outputs: [
                { address: SMUGGLED, value: '79000' },
            ],
        }) },
    };
    return { rows, sdk, vault };
}

describe('submitAction imported-address ownership', () => {
    it('counts a foreign-account output even when its id is listed as imported', async () => {
        const { rows, sdk, vault } = submissionHarness();
        await sendToken({
            vault,
            walletId: 'wallet-1',
            chainRegistry: {
                get: () => ({ id: CHAIN_ID, coin: 'bitcoin', networkKind: 'regtest' }),
            },
            sdkRegistry: { get: () => sdk },
            chainId: CHAIN_ID,
            from: { address: SOURCE, publicKey: 'pub', derivationPath: 'm/0' },
            to: SMUGGLED,
            tick: 'BTC',
            amount: '0.00079',
            change: SOURCE,
            signer: {
                kind: 'software',
                signPsbt: async () => ({ signedPsbtHex: 'SIGNED', txHex: 'TX', txid: 'txid-1' }),
            },
        });

        const [stored] = Array.from(rows.values());
        expect(stored.nativeDebitSats).toBe('100000');
    });
});
