// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// With a fresh change address for every send, a refused build gives its address
// back: over the real background host, a real vault and a real software signer.
// Recovery phrases are generated at run time and never printed.

import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateBip39Mnemonic } from '../../../packages/core/src/crypto/mnemonic.js';
import { importMnemonic } from '../../../packages/core/src/flows/importMnemonic.js';
import { submitAction } from '../../../packages/core/src/flows/submitAction.js';
import { unlockWallet } from '../../../packages/core/src/flows/unlockWallet.js';
import { waitForTrackerReady } from '../../../packages/core/src/flows/waitForTrackerReady.js';
import { DISCOVERY_GAP_LIMIT, discoverWalletAddresses } from '../../../packages/core/src/flows/walletAddressDiscovery.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { adaptXChainSDK } from '../../../packages/core/src/sdk/defaultFactory.js';
import { SDKRegistry } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { InMemoryBackend } from '../../../packages/core/src/storage/backend.js';
import { Vault } from '../../../packages/core/src/storage/Vault.js';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { hydrateEnvelopeError } from '../../../packages/extension/src/background/MessageHost.js';
import { coinReadRefusal } from '../../helpers/trackerRefusals.js';

const { XChainSDK } = createRequire(import.meta.url)('xchain-sdk');
const CHAIN_ID = 'bitcoin-regtest';
const PASSWORD = 'change-address-test-pw';
const KDF = { algorithm: 'argon2id', salt: Buffer.alloc(16, 7).toString('base64'), iterations: 1, memory: 8192, parallelism: 1 };
const REFUSE = async () => { throw coinReadRefusal(); };

async function restore(mnemonic) {
    const chainRegistry = defaultRegistry();
    const sdkRegistry = new SDKRegistry({ chainRegistry, sdkFactory: adaptXChainSDK(XChainSDK), rateLimiter: null });
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: randomBytes(32), autoSave: false });
    await vault.open();
    const { wallet } = await importMnemonic({
        password: PASSWORD, mnemonic, vault, chainRegistry, sdkRegistry, activeChainIds: [CHAIN_ID], kdfParams: KDF,
    });
    const signer = await unlockWallet({ vault, walletId: wallet.id, password: PASSWORD, chainRegistry, sdkRegistry });
    return { chainRegistry, vault, walletId: wallet.id, signer };
}

/** The wallet with the setting on, and an encoder that answers with \`build\`. */
async function rotatingWallet({ build = REFUSE, mnemonic = generateBip39Mnemonic(128) } = {}) {
    const wallet = await restore(mnemonic);
    const { vault, chainRegistry, signer, walletId } = wallet;
    const settings = await vault.settings.get();
    await vault.settings.put({
        ...settings, activeNetwork: 'regtest', privacy: { ...settings.privacy, changeAddressRotation: true },
    });
    const [source] = await vault.addresses.list();
    const createTx = vi.fn(build);
    const actionString = 'SEND|0|JDOG|1|dest';
    const sdk = {
        encoder: { createTx, getUTXOs: async () => ({ utxos: [{ txid: 'aa'.repeat(32), vout: 0, value: 100_000 }] }) },
        actions: { createAction: () => ({ actionString, action: 'SEND', version: 0 }) },
        voting: { castBallotParams: () => ({}) },
        betting: { placeBetParams: () => ({}) },
        wallet: {
            decomposePsbt: (psbt) => ({
                inputs: [{ value: 5000 }],
                outputs: [
                    { address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 },
                    { address: String(psbt).split(':')[1], scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 4000 },
                ],
            }),
        },
        decoder: {
            decodeActionStringFromPsbt: () => ({ ok: true, actionString, pushes: ['action'] }),
            rawDataMatches: () => true,
            describe: () => ({ summary: 'send', details: [], warnings: [] }),
        },
    };
    const open = () => createBackgroundHost({
        vault, chainRegistry, sdkRegistry: { get: () => sdk }, signerPool: { get: () => signer, has: () => true },
        broadcastQueueStorage: null, signThrottleStorage: null, logConsoleStorage: null,
    });
    let host = open();
    const from = {
        address: source.address, publicKey: source.publicKey, derivationPath: source.derivationPath, addressId: source.id, source: source.source,
    };
    return {
        ...wallet,
        source,
        sdk,
        createTx,
        reopen: () => { host = open(); },
        ask: async (type, extra = {}) => {
            const reply = await host.handle({ type, request: { walletId, chainId: CHAIN_ID, from, to: 'bcrt1qdest', tick: 'JDOG', amount: '1', ...extra } });
            if (!reply.ok) throw hydrateEnvelopeError(reply.error);
            return reply.result;
        },
        changeAddresses: async () => (await vault.addresses.list()).filter((a) => a.role === 'change'),
    };
}

/** An unsigned transaction that names the change address it pays. */
const BUILT = async ({ change }) => ({ psbt: `PSBT:${change}`, encoding: 'OP_RETURN' });
const REVIEW = 'action.composeForConfirm';

afterEach(() => { vi.useRealTimers(); });

describe('a refused build and its change address', () => {
    it('leaves none after a whole wait, and the next tap takes the same one', async () => {
        const w = await rotatingWallet();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        for (let tap = 0; tap < 3; tap += 1) {
            let ended = null;
            let underWay;
            waitForTrackerReady(() => { underWay = w.ask(REVIEW); return underWay; }).catch((error) => { ended = error; });
            for (let s = 0; s < 60 && !ended; s += 1) {
                // Time stands still until the request under way has its answer, however slow the machine.
                await Promise.allSettled([underWay]);
                await new Promise((done) => { setImmediate(done); });
                await vi.advanceTimersByTimeAsync(1_000);
            }
            expect(ended?.message).toMatch(/not reconverged/);
            expect(await w.changeAddresses()).toEqual([]);
        }
        const asked = w.createTx.mock.calls.map(([request]) => request.change);
        expect(asked.length).toBeGreaterThan(15);
        expect(new Set(asked).size).toBe(1);
        expect(asked[0]).not.toBe(w.source.address);

        w.createTx.mockImplementation(BUILT);
        await w.ask(REVIEW);
        expect(w.createTx.mock.calls.at(-1)[0].change).toBe(asked[0]);
        expect((await w.changeAddresses()).map((a) => a.address)).toEqual([asked[0]]);
    });

    it('is taken again after the background restarts', async () => {
        const w = await rotatingWallet();
        await expect(w.ask(REVIEW)).rejects.toThrow();
        w.reopen();
        await expect(w.ask(REVIEW)).rejects.toThrow();
        const [first, second] = w.createTx.mock.calls.map(([request]) => request.change);
        expect(second).toBe(first);
    });

    it('is not what the refusal waits for: a vault that cannot take it back leaves the reason as it was', async () => {
        const w = await rotatingWallet();
        vi.spyOn(w.vault.addresses, 'delete').mockRejectedValue(new Error('locked'));
        await expect(w.ask(REVIEW)).rejects.toThrow(/not reconverged/);
    });

    it.each([
        ['a vote', 'action.vote.composeForConfirm', { builder: 'castBallotParams', params: {} }],
        ['a bet', 'action.bet.composeForConfirm', { builder: 'placeBetParams', params: {} }],
        ['a gated file', 'action.gatedPublish.composeForConfirm', {
            gateTicker: 'JDOG', name: 'a.txt', type: 'text/plain', plainData: new Uint8Array([1, 2, 3]),
        }],
        ['a message', 'action.message.composeForConfirm', { destination: 'recipient', message: 'hi', method: null }],
    ])('comes back from %s too', async (_name, type, extra) => {
        const w = await rotatingWallet();
        const put = vi.spyOn(w.vault.addresses, 'put');
        await expect(w.ask(type, extra)).rejects.toThrow();
        expect(put.mock.calls.filter(([record]) => record.role === 'change')).toHaveLength(1);
        expect(await w.changeAddresses()).toEqual([]);
    });

    it('comes back from every Max question, which never becomes a payment', async () => {
        const w = await rotatingWallet();
        for (let i = 0; i < 3; i += 1) await w.ask('action.quoteMaxSendable');
        w.sdk.encoder.getUTXOs = REFUSE;
        await expect(w.ask('action.quoteMaxSendable')).resolves.toMatchObject({ trackerCatchingUp: 'UTXO_TRACKER_NOT_READY' });
        expect(new Set(w.createTx.mock.calls.map(([request]) => request.change)).size).toBe(1);
        expect(await w.changeAddresses()).toEqual([]);
    });
});

describe('every route that records a change address', () => {
    it('is on the list of routes that give it back', () => {
        const read = (name) => readFileSync(join(import.meta.dirname, '../../../packages/extension/src/background', name), 'utf8');
        const host = read('createBackgroundHost.js');
        const recording = [host, read('bettingHostRoutes.js')].flatMap((text) => (
            [...text.matchAll(/await confirmChangeAndOwnAddresses\(/g)].map(({ index }) => (
                [...text.slice(0, index).matchAll(/host\.register\('([^']+)'/g)].at(-1)[1]))));
        const listed = host.match(/const CHANGE_ROTATING_ROUTES = \[([^\]]+)\]/)[1].match(/[\w.]+(?=')/g);
        expect(recording).toHaveLength(6);
        expect(recording.sort()).toEqual(listed.sort());
    });
});

describe('a change address that a transaction pays', () => {
    it('is never handed out again while its review is open or another build runs', async () => {
        const w = await rotatingWallet({ build: BUILT });
        await w.ask(REVIEW);
        const first = w.createTx.mock.calls[0][0].change;
        // A build under way beside a refused one keeps its own address.
        let answer;
        w.createTx.mockImplementationOnce((request) => new Promise((done) => { answer = () => done(BUILT(request)); }));
        const slow = w.ask(REVIEW);
        await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
        w.createTx.mockImplementationOnce(REFUSE);
        await expect(w.ask(REVIEW)).rejects.toThrow();
        await w.ask('action.quoteMaxSendable');
        answer();
        await slow;
        await w.ask(REVIEW);
        const [, second, refused, , next] = w.createTx.mock.calls.map(([request]) => request.change);
        expect(new Set([first, second, refused]).size).toBe(3);
        expect(next).toBe(refused);
        expect((await w.changeAddresses()).map((a) => a.address)).toEqual([first, second, next]);
    });

    it.each([
        ['refused before the signature', null, 0],
        ['refused once signing began', new Error('device left'), 1],
    ])('is kept only when a direct send was %s', async (_name, signError, kept) => {
        const w = await rotatingWallet({ build: signError ? BUILT : REFUSE });
        const signer = Object.assign(Object.create(w.signer), {
            signPsbt: async () => { throw signError; },
        });
        await expect(submitAction({
            vault: w.vault, walletId: w.walletId, chainId: CHAIN_ID, chainRegistry: w.chainRegistry,
            sdkRegistry: { get: () => w.sdk }, signer,
            actionData: { action: 'SEND', params: { TICK: 'JDOG', AMOUNT: '1', DESTINATION: 'dest' } },
            encoderOpts: { pubkey: w.source.publicKey, change: w.source.address, sourceAddress: w.source.address },
            signingPaths: [{ inputIndex: 0, path: w.source.derivationPath }],
        })).rejects.toThrow(signError ? /device left/ : /not reconverged/);
        expect(await w.changeAddresses()).toHaveLength(kept);
    });
});

describe('a phrase restore', () => {
    it('finds the change of the first send that got through after many refused tries', async () => {
        const mnemonic = generateBip39Mnemonic(128);
        const w = await rotatingWallet({ mnemonic });
        for (let i = 0; i < DISCOVERY_GAP_LIMIT + 5; i += 1) await expect(w.ask(REVIEW)).rejects.toThrow();
        w.createTx.mockImplementation(BUILT);
        await w.ask(REVIEW);
        const paid = w.createTx.mock.calls.at(-1)[0].change;

        const other = await restore(mnemonic);
        const read = (address) => {
            const used = address === paid ? '0.5' : '0';
            return {
                balances: { data: [], total: 0 },
                address: {
                    address, tracker_available: true,
                    balances: { confirmed: used, pending: '0', received: used },
                    utxos: { confirmed: used === '0' ? 0 : 1, pending: 0 },
                },
            };
        };
        const explorer = { getBalancesBatch: async (list) => Object.fromEntries(list.map((address) => [address, read(address)])) };
        await discoverWalletAddresses({ ...other, sdkRegistry: { get: () => explorer } });
        expect((await other.vault.addresses.list()).map((a) => a.address)).toContain(paid);
    });
});
