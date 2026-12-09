// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Pin what a same-name FILE flood may cost a label-sync restore: an own-source
// row that authenticates ends the walk, rows from unknown sources are fetched
// in bounded parallel batches, and a walk that runs out of time keeps the body
// it already found instead of losing it to the per-chain timeout.

import { describe, it, expect, vi } from 'vitest';

import { ARGON2ID_TEST_TIMEOUT_MS } from '../../../helpers/argon2idTimeout.js';
import {
    fetchAndDecryptLabelSync,
    restoreLabelSyncAfterImport,
} from '../../../../packages/core/src/flows/labelSync.js';
import {
    LABEL_SYNC_FETCH_CONCURRENCY,
} from '../../../../packages/core/src/flows/labelSyncRestore/candidateWalk.js';
import {
    computeLabelSyncCommitmentKey,
    computeLabelSyncDiscoveryName,
    encodeLabelSyncPayload,
} from '../../../../packages/core/src/crypto/labelSync.js';
import { persistHdWallet } from '../../../../packages/core/src/flows/_persistHdWallet.js';
import { generateBip39Mnemonic, bip39MnemonicToSeed } from '../../../../packages/core/src/crypto/mnemonic.js';
import { Vault } from '../../../../packages/core/src/storage/Vault.js';
import { InMemoryBackend } from '../../../../packages/core/src/storage/backend.js';
import { createAddress } from '../../../../packages/core/src/schemas/address.js';

vi.setConfig({ testTimeout: ARGON2ID_TEST_TIMEOUT_MS });

const SEED = new Uint8Array(64).fill(7);
const PASSWORD = 'candidate-walk-password';
const KDF_PARAMS = {
    algorithm: 'argon2id', salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    iterations: 2, memory: 8192, parallelism: 1,
};
const HUNG = Symbol('hung');

function bodyWith(label, updatedAt = '2026-08-21T00:00:00.000Z') {
    return { version: 1, updatedAt, labels: [{ id: 'a-1', address: 'xc1qexample', label }], contacts: [] };
}

async function sealed(seed, body) {
    const key = computeLabelSyncCommitmentKey(seed);
    try {
        return { name: computeLabelSyncDiscoveryName(key), ciphertext: await encodeLabelSyncPayload(key, body) };
    } finally {
        key.fill(0);
    }
}

function fileRow(actionIndex, name, source) {
    return { action: 'FILE', action_index: String(actionIndex), name, status: 'valid', source };
}

/** `raws` maps action_index to bytes, or HUNG for a fetch that never answers. */
function fakeSdk(rows, raws, delayMs = 5) {
    const stats = { inFlight: 0, peak: 0 };
    const sdk = {
        stats,
        getFiles: vi.fn(async () => rows),
        getGatedFileRaw: vi.fn(async (actionIndex) => {
            const hit = raws[String(actionIndex)];
            if (hit === HUNG) return new Promise(() => {});
            stats.inFlight += 1;
            stats.peak = Math.max(stats.peak, stats.inFlight);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
            stats.inFlight -= 1;
            if (hit === undefined) throw new Error('404 Not found');
            return hit;
        }),
    };
    return sdk;
}

async function floodBehind(ownSource, ownCount, foreignCount) {
    const rows = [];
    const raws = {};
    let index = 1000;
    for (let i = 0; i < foreignCount; i += 1, index -= 1) {
        rows.push(fileRow(index, '', `foreign-${i}`));
        raws[index] = new Uint8Array(390).fill(i % 255);
    }
    for (let i = 0; i < ownCount; i += 1, index -= 1) {
        const month = String(12 - (i % 12)).padStart(2, '0');
        const { name, ciphertext } = await sealed(SEED, bodyWith(`own-${i}`, `2026-${month}-01T00:00:00.000Z`));
        rows.push(fileRow(index, name, ownSource));
        raws[index] = ciphertext;
    }
    const name = rows.find((row) => row.name).name;
    for (const row of rows) row.name = name;
    return { rows, raws };
}

describe('label-sync candidate walk: flood cost', () => {
    it('keeps the own-source body when a newer foreign flood cannot authenticate', async () => {
        const { rows, raws } = await floodBehind('ours', 1, 31);
        const sdk = fakeSdk(rows, raws);

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: new Set(['ours']) });

        expect(body.labels[0].label).toBe('own-0');
        expect(sdk.getGatedFileRaw.mock.calls[0][0]).toBe(rows[31].action_index);
        expect(sdk.getGatedFileRaw).toHaveBeenCalledTimes(32);
        expect(sdk.stats.peak).toBe(LABEL_SYNC_FETCH_CONCURRENCY);
    });

    it('fetches no foreign row older than the own-source row that authenticated', async () => {
        const genuine = await sealed(SEED, bodyWith('newest-own'));
        const rows = [fileRow(500, genuine.name, 'ours')];
        const raws = { 500: genuine.ciphertext };
        for (let i = 499; i >= 469; i -= 1) {
            rows.push(fileRow(i, genuine.name, `foreign-${i}`));
            raws[i] = new Uint8Array(390).fill(i % 255);
        }
        const sdk = fakeSdk(rows, raws);

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: new Set(['ours']) });

        expect(body.labels[0].label).toBe('newest-own');
        expect(sdk.getGatedFileRaw).toHaveBeenCalledTimes(1);
    });

    it('returns a newer publish from an address the vault has not rediscovered', async () => {
        const v1 = await sealed(SEED, bodyWith('v1', '2026-03-01T00:00:00.000Z'));
        const v2 = await sealed(SEED, bodyWith('v2', '2026-09-01T00:00:00.000Z'));
        const rows = [fileRow(20, v1.name, 'not-yet-derived'), fileRow(10, v1.name, 'ours')];
        const sdk = fakeSdk(rows, { 20: v2.ciphertext, 10: v1.ciphertext });

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: new Set(['ours']) });

        expect(body.labels[0].label).toBe('v2');
        expect(sdk.getGatedFileRaw).toHaveBeenCalledTimes(2);
    });

    it('fetches one row for many own re-publishes when the source is known', async () => {
        const { rows, raws } = await floodBehind('ours', 40, 0);
        const sdk = fakeSdk(rows, raws);

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: new Set(['ours']) });

        expect(body.labels[0].label).toBe('own-0');
        expect(sdk.getGatedFileRaw).toHaveBeenCalledTimes(1);
    });

    it('lets an own-source row outrank a foreign replay of an older ciphertext', async () => {
        const old = await sealed(SEED, bodyWith('old', '2026-01-01T00:00:00.000Z'));
        const current = await sealed(SEED, bodyWith('current', '2026-08-01T00:00:00.000Z'));
        const rows = [fileRow(12, old.name, 'replayer'), fileRow(11, old.name, 'ours'), fileRow(10, old.name, 'ours')];
        const sdk = fakeSdk(rows, { 12: old.ciphertext, 11: current.ciphertext, 10: old.ciphertext });

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: new Set(['ours']) });

        expect(body.labels[0].label).toBe('current');
        expect(sdk.getGatedFileRaw).toHaveBeenCalledTimes(2);
    });

    it('falls through to ranked foreign rows when no own-source row authenticates', async () => {
        const genuine = await sealed(SEED, bodyWith('found', '2026-08-01T00:00:00.000Z'));
        const rows = [fileRow(20, genuine.name, 'ours'), fileRow(19, genuine.name, 'elsewhere')];
        const sdk = fakeSdk(rows, { 20: new Uint8Array(64).fill(1), 19: genuine.ciphertext });

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED, preferredSources: new Set(['ours']) });

        expect(body.labels[0].label).toBe('found');
        expect(sdk.getGatedFileRaw).toHaveBeenCalledTimes(2);
    });

    it('fetches unknown-source rows in bounded parallel batches', async () => {
        const { rows, raws } = await floodBehind(null, 1, 31);
        const sdk = fakeSdk(rows, raws);

        const body = await fetchAndDecryptLabelSync({ sdk, seed: SEED });

        expect(body.labels[0].label).toBe('own-0');
        expect(sdk.getGatedFileRaw).toHaveBeenCalledTimes(32);
        expect(sdk.stats.peak).toBe(LABEL_SYNC_FETCH_CONCURRENCY);
    });

    it('keeps the body already found when the walk budget runs out', async () => {
        const genuine = await sealed(SEED, bodyWith('kept'));
        const rows = [fileRow(30, genuine.name, null)];
        const raws = { 30: genuine.ciphertext };
        for (let i = 29; i >= 10; i -= 1) {
            rows.push(fileRow(i, genuine.name, null));
            raws[i] = HUNG;
        }
        const sdk = fakeSdk(rows, raws);

        const outcome = await Promise.race([
            fetchAndDecryptLabelSync({ sdk, seed: SEED, walkBudgetMs: 150 }),
            new Promise((resolve) => setTimeout(() => resolve('hung'), 3_000)),
        ]);

        expect(outcome).not.toBe('hung');
        expect(outcome.labels[0].label).toBe('kept');
    });
});

async function walletWithPublishAddress(vault, mnemonic) {
    const created = await persistHdWallet({
        mnemonic, format: 'bip39', origin: 'imported-mnemonic',
        passphraseEnabled: false, password: PASSWORD, name: 'Walk', accountName: 'Main',
        kdfParams: KDF_PARAMS, vault, chainRegistry: {}, sdkRegistry: {}, activeChainIds: [],
    });
    const publisher = createAddress({
        accountId: created.account.id, chain: 'bitcoin', network: 'regtest', source: 'hd',
        addressType: 'p2wpkh', derivationPath: "m/84'/1'/0'/0/0",
        address: 'bcrt1qpublisher0', publicKey: 'pub-publisher-0',
    });
    await vault.addresses.put(publisher);
    return { wallet: created.wallet, publisher };
}

describe('label-sync restore under a same-name flood', () => {
    it('restores from the wallet address when 31 newer slow foreign rows outlast the timeout', async () => {
        const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(3) });
        await vault.open();
        const mnemonic = generateBip39Mnemonic(128);
        const { wallet, publisher } = await walletWithPublishAddress(vault, mnemonic);
        const seed = await bip39MnemonicToSeed(mnemonic, '');
        const genuine = await sealed(seed, { version: 1, updatedAt: '2026-09-01T00:00:00.000Z', labels: [], contacts: [] });
        seed.fill(0);
        const rows = [];
        const raws = { 1: genuine.ciphertext };
        for (let i = 40; i >= 10; i -= 1) {
            rows.push(fileRow(i, genuine.name, `foreign-${i}`));
            raws[i] = new Uint8Array(390).fill(i);
        }
        rows.push(fileRow(1, genuine.name, publisher.address));
        const sdk = fakeSdk(rows, raws, 400);

        const r = await restoreLabelSyncAfterImport({
            vault, walletId: wallet.id, password: PASSWORD,
            chainIds: ['bitcoin-regtest'], sdkRegistry: { get: () => sdk }, perChainTimeoutMs: 3_000,
        });

        expect(r.errors).toEqual([]);
        expect(r.restored).toBe(true);
        expect(sdk.getGatedFileRaw.mock.calls[0][0]).toBe('1');
    });

    it('reports the body found before a slow flood exhausts the per-chain timeout', async () => {
        const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(4) });
        await vault.open();
        const mnemonic = generateBip39Mnemonic(128);
        const { wallet } = await walletWithPublishAddress(vault, mnemonic);
        const seed = await bip39MnemonicToSeed(mnemonic, '');
        const genuine = await sealed(seed, { version: 1, updatedAt: '2026-09-01T00:00:00.000Z', labels: [], contacts: [] });
        seed.fill(0);
        const rows = [fileRow(50, genuine.name, 'unknown-publisher')];
        const raws = { 50: genuine.ciphertext };
        for (let i = 49; i >= 20; i -= 1) {
            rows.push(fileRow(i, genuine.name, `foreign-${i}`));
            raws[i] = HUNG;
        }
        const sdk = fakeSdk(rows, raws);

        const r = await restoreLabelSyncAfterImport({
            vault, walletId: wallet.id, password: PASSWORD,
            chainIds: ['bitcoin-regtest'], sdkRegistry: { get: () => sdk }, perChainTimeoutMs: 2_000,
        });

        expect(r.errors).toEqual([]);
        expect(r.restored).toBe(true);
    });
});
