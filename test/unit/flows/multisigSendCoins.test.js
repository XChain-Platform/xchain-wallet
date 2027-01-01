// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Each payment from a shared address uses a coin of its own. A signing session
// uses its coin until it is cancelled, sent or left alone for SESSION_HOLD_MS, and
// a sent one until the network has had time to list its change.

import { createRequire } from 'node:module';
import { secp256k1 } from '@noble/curves/secp256k1';
import { describe, expect, it, vi } from 'vitest';
import { CHANGE_NOT_READY_CODE } from '../../../packages/core/src/flows/inputLiveness.js';
import { SENT_HOLD_MS, SESSION_HOLD_MS } from '../../../packages/core/src/flows/multisigCoins.js';
import { decodeMultisigSpend } from '../../../packages/core/src/flows/multisigSpend.js';
import { NO_SINGLE_COIN_MESSAGE, startMultisigSend } from '../../../packages/core/src/flows/multisigSend.js';
import { cancelMultisigSigningSession } from '../../../packages/core/src/flows/multisigSigning.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const realSdk = new XChainSDK({ network: 'bitcoin-testnet' });
const pubkeys = [1, 2, 3].map((byte) => Buffer.from(
    secp256k1.getPublicKey(new Uint8Array(32).fill(byte), true),
).toString('hex'));
const multisig = {
    id: 'multisig-1',
    scheme: 'p2wsh-multisig',
    threshold: 2,
    cosigners: pubkeys.map((pubkey, index) => ({ pubkey, name: `Signer ${index + 1}` })),
    scriptTemplate: `multi:2:${pubkeys.join(':')}`,
};
const A = 'a1'.repeat(32);
const B = 'b2'.repeat(32);
const COINS = [{ txid: A, vout: 0, value: 100000n }, { txid: B, vout: 1, value: 200000n }];
const IN_USE = /used by another signing session/;

function world({ utxos = COINS, seen = async () => false } = {}) {
    const records = new Map();
    const rpc = vi.fn(async (_method, { txid }) => ({ status: (await seen(txid)) ? 'mempool' : 'unknown' }));
    const sdk = {
        deriveMultisigAddress: realSdk.deriveMultisigAddress.bind(realSdk),
        validateAddress: realSdk.validateAddress.bind(realSdk),
        wallet: { getBitcoinNetwork: realSdk.wallet.getBitcoinNetwork.bind(realSdk.wallet) },
        encoder: { getUTXOs: async () => utxos, rpc },
    };
    const vault = {
        wallets: { get: async (id) => ({ id, multisigs: [multisig] }) },
        multisigSigningSessions: {
            get: async (id) => structuredClone(records.get(id)) ?? null,
            list: async () => [...records.values()].map((record) => structuredClone(record)),
            put: async (record) => { await Promise.resolve(); records.set(record.id, structuredClone(record)); },
        },
    };
    const start = (extra = {}) => startMultisigSend({
        vault,
        sdkRegistry: { get: () => sdk },
        walletId: 'wallet-1',
        chainId: 'bitcoin-testnet',
        multisigConfigId: multisig.id,
        destination: realSdk.wallet.deriveAddress(
            secp256k1.getPublicKey(new Uint8Array(32).fill(9), true), { type: 'p2pkh' },
        ),
        amountSats: 50000n,
        feeRate: 2,
        ...extra,
    });
    return {
        vault, records, rpc, start,
        change: (session, fields) => records.set(session.id, { ...records.get(session.id), ...fields }),
    };
}
const coinOf = (session) => decodeMultisigSpend(session.psbtHex).input.txid;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

describe('the coins of payments from a shared address', () => {
    it('gives the second payment another coin', async () => {
        const w = world();
        expect(coinOf(await w.start())).toBe(A);
        expect(coinOf(await w.start())).toBe(B);
    });

    it('gives two payments started at the same moment a coin each', async () => {
        const w = world();
        const sessions = await Promise.all([w.start(), w.start()]);
        expect(sessions.map(coinOf).sort()).toEqual([A, B]);
    });

    it('counts the sessions of another wallet that shares the address', async () => {
        const w = world();
        await w.start({ walletId: 'wallet-2' });
        expect(coinOf(await w.start())).toBe(B);
    });

    it('says which session to end when every covering coin is in use, and stores nothing', async () => {
        const w = world({ utxos: [COINS[0], { txid: B, vout: 1, value: 1000n }] });
        await w.start();
        await expect(w.start()).rejects.toThrow(IN_USE);
        expect(w.records.size).toBe(1);
    });

    it('keeps the plain refusal when no coin is large enough, in use or not', async () => {
        const w = world();
        await w.start();
        await expect(w.start({ amountSats: 900000n })).rejects.toThrow(NO_SINGLE_COIN_MESSAGE);
    });

    it('gives the coin of a cancelled session free again', async () => {
        const w = world({ utxos: [COINS[0]] });
        const session = await w.start();
        await cancelMultisigSigningSession({ vault: w.vault, sessionId: session.id });
        expect(coinOf(await w.start())).toBe(A);
    });

    it.each(['collecting-sigs', 'ready-to-finalize', 'finalized'])('holds the coin of a %s session until it runs out', async (status) => {
        const w = world({ utxos: [COINS[0]] });
        const session = await w.start();
        w.change(session, { status, updatedAt: ago(SESSION_HOLD_MS - 60_000) });
        await expect(w.start()).rejects.toThrow(IN_USE);
        w.change(session, { updatedAt: ago(SESSION_HOLD_MS + 60_000) });
        expect(coinOf(await w.start())).toBe(A);
    });

    it('does not hold a coin for a session dated far in the future', async () => {
        const w = world({ utxos: [COINS[0]] });
        w.change(await w.start(), { updatedAt: ago(-SESSION_HOLD_MS - 60_000) });
        expect(coinOf(await w.start())).toBe(A);
    });

    it('waits for the change of a payment that was just sent, without asking the network', async () => {
        const w = world({ utxos: [COINS[0]] });
        w.change(await w.start(), { status: 'broadcast', txid: 'c3'.repeat(32), updatedAt: ago(SENT_HOLD_MS - 60_000) });
        await expect(w.start()).rejects.toMatchObject({ code: CHANGE_NOT_READY_CODE });
        expect(w.rpc).not.toHaveBeenCalled();
    });

    it('holds an older sent payment only while the network knows it', async () => {
        let known = true;
        const w = world({ utxos: [COINS[0]], seen: async () => known });
        w.change(await w.start(), { status: 'broadcast', txid: 'c3'.repeat(32), updatedAt: ago(SENT_HOLD_MS + 60_000) });
        await expect(w.start()).rejects.toMatchObject({ code: CHANGE_NOT_READY_CODE });
        known = false;
        expect(coinOf(await w.start())).toBe(A);
    });

    it('holds an older sent payment while the network cannot be asked, for 14 days at most', async () => {
        const w = world({ utxos: [COINS[0]], seen: async () => { throw new Error('offline'); } });
        const session = await w.start();
        w.change(session, { status: 'broadcast', txid: 'c3'.repeat(32), updatedAt: ago(SESSION_HOLD_MS - 60_000) });
        await expect(w.start()).rejects.toMatchObject({ code: CHANGE_NOT_READY_CODE });
        w.change(session, { updatedAt: ago(SESSION_HOLD_MS + 60_000) });
        expect(coinOf(await w.start())).toBe(A);
    });

    it('leaves the coins alone that other sends hold', async () => {
        const w = world();
        expect(coinOf(await w.start({ heldCoins: [{ txid: A.toUpperCase(), vout: 0, sent: true }] }))).toBe(B);
        await expect(w.start({ heldCoins: [{ txid: A, vout: 0, sent: true }] })).rejects.toThrow(IN_USE);
    });

    it('goes on when a stored session cannot be read', async () => {
        const w = world();
        w.change(await w.start(), { psbtHex: 'zz' });
        expect(coinOf(await w.start())).toBe(A);
    });
});
