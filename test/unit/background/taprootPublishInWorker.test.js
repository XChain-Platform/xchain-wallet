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

// Publish a file with the default upload method through the extension's own host
// routes, vault, signer and SDK, in a worker that has chrome.storage and no
// localStorage. Only the encoder, node and explorer are faked, and the fake node
// keeps its coins, so it lists, spends and refuses them as a real one does.

import { createRequire } from 'node:module';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import {
    Psbt, Transaction, address as baddress, initEccLib, opcodes, script as bscript,
} from 'bitcoinjs-lib';
import { encode as encodeWif } from 'wif';
import { requireSdkDeep, resolveSdkDeep } from '../../helpers/sdkDeepPaths.js';
import { workerChromeStorage } from '../../helpers/workerChromeStorage.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
initEccLib(createRequire(resolveSdkDeep('wallet').filename)('@bitcoinerlab/secp256k1'));
const { deriveEnvelopeCommit, tapleafHash } = requireSdkDeep('cosignerEnvelope');

const RECORDS = 'xc:envelopeCommits';
const PASSWORD = 'worker-publish-test';
const KDF = {
    algorithm: 'argon2id', salt: Buffer.alloc(16, 23).toString('base64'), iterations: 1, memory: 8192, parallelism: 1,
};
const COIN = 5_000_000;
const COMMIT_VALUE = 40_546;
const NEVER = new Promise(() => {});

/** Load the wallet's modules fresh, the way a started worker does. */
async function loadWallet() {
    vi.resetModules();
    const [registry, factory, sdks, pool, vaults, backend, host, settings, wif, prebuilt, file, method, copy, wire] = await Promise.all([
        import('../../../packages/core/src/registry/index.js'),
        import('../../../packages/core/src/sdk/defaultFactory.js'),
        import('../../../packages/core/src/sdk/SDKRegistry.js'),
        import('../../../packages/core/src/signers/SignerPool.js'),
        import('../../../packages/core/src/storage/Vault.js'),
        import('../../../packages/extension/src/storage/ChromeStorageBackend.js'),
        import('../../../packages/extension/src/background/createBackgroundHost.js'),
        import('../../../packages/core/src/schemas/settings.js'),
        import('../../../packages/core/src/flows/importSingleWif.js'),
        import('../../../packages/core/src/flows/prebuiltPsbtFromComposed.js'),
        import('../../../packages/core/src/flows/fileAction.js'),
        import('../../../packages/core/src/flows/uploadMethod.js'),
        import('../../../packages/core/src/shared/utils/submitFailureMessage.js'),
        import('../../../packages/extension/src/background/MessageHost.js'),
    ]);
    return {
        ...registry, ...factory, ...sdks, ...pool, ...vaults, ...backend, ...host, ...settings, ...wif, ...prebuilt,
        ...file, ...method, ...copy, ...wire,
    };
}

/** A node and encoder over one coin. `onSend(txid, accept)` may hold or refuse a broadcast. */
function fakeNode({ network, address, publicKey }) {
    const ownScript = baddress.toOutputScript(address, network);
    const funding = new Transaction();
    funding.version = 2;
    funding.addInput(Buffer.alloc(32, 7), 0);
    funding.addOutput(ownScript, COIN);
    const txs = new Map([[funding.getId(), funding]]);
    const spent = new Set();
    const node = { sent: [], onSend: async (_txid, accept) => accept() };
    const outpoint = (input) => `${Buffer.from(input.hash).reverse().toString('hex')}:${input.index}`;
    node.encoder = {
        async createTx(params) {
            const payload = bscript.compile([Buffer.from(params.data, 'utf8'), Buffer.from(params.rawData, 'binary')]);
            const internalXOnly = Buffer.from(publicKey, 'hex').subarray(1);
            const chunks = [];
            for (let at = 0; at < payload.length; at += 520) chunks.push(payload.subarray(at, at + 520));
            const envelopeScript = bscript.compile([
                opcodes.OP_0, opcodes.OP_IF, Buffer.from('XCHN'), Buffer.from([0]), ...chunks,
                opcodes.OP_ENDIF, internalXOnly, opcodes.OP_CHECKSIG,
            ]);
            const spend = deriveEnvelopeCommit({ internalXOnly, envelopeScript, network });
            const commit = new Psbt({ network });
            commit.addInput({
                hash: funding.getId(), index: 0, sequence: 0xfffffffd, witnessUtxo: { script: ownScript, value: COIN },
            });
            commit.addOutput({ script: spend.output, value: COMMIT_VALUE });
            commit.addOutput({ script: ownScript, value: COIN - COMMIT_VALUE - 20_000 });
            const commitTxid = commit.data.globalMap.unsignedTx.tx.getId();
            const reveal = new Psbt({ network });
            reveal.addInput({
                hash: commitTxid,
                index: 0,
                sequence: 0xfffffffd,
                witnessUtxo: { script: spend.output, value: COMMIT_VALUE },
                tapLeafScript: [{ leafVersion: 0xc0, script: spend.script, controlBlock: spend.controlBlock }],
            });
            reveal.addOutput({ script: ownScript, value: 546 });
            return {
                psbt: commit.toHex(),
                revealPsbt: reveal.toHex(),
                encoding: 'TAPROOT',
                envelope: {
                    commitTxid,
                    commitVout: 0,
                    commitValue: COMMIT_VALUE,
                    commitAddress: spend.address,
                    internalPubkey: internalXOnly.toString('hex'),
                    tapleafHash: Buffer.from(tapleafHash(spend.script)).toString('hex'),
                },
            };
        },
        async broadcastTx(txHex) {
            const tx = Transaction.fromHex(txHex);
            const txid = tx.getId();
            return node.onSend(txid, () => {
                if (txs.has(txid)) throw new Error('txn-already-in-mempool');
                const inputs = tx.ins.map(outpoint);
                const known = tx.ins.every((input) => txs.get(outpoint(input).split(':')[0])?.outs[input.index]);
                if (!known || inputs.some((key) => spent.has(key))) throw new Error('bad-txns-inputs-missingorspent');
                inputs.forEach((key) => spent.add(key));
                txs.set(txid, tx);
                node.sent.push(txid);
                return { txid };
            });
        },
        async getUTXOs(wanted) {
            const utxos = [];
            for (const [txid, tx] of txs) {
                tx.outs.forEach((out, vout) => {
                    if (spent.has(`${txid}:${vout}`) || baddress.fromOutputScript(out.script, network) !== wanted) return;
                    utxos.push({ txid, vout, value: out.value, scriptPubKey: out.script.toString('hex') });
                });
            }
            return { utxos };
        },
        async getTxBlock() { return null; },
        async getFeeTiers() { return { high: { rate: 2 } }; },
        async releaseInputs() { return { released: true }; },
    };
    return node;
}

/** Start a worker over whatever chrome.storage holds; the first one also makes the wallet. */
async function startWorker(chainId, prior = null, chromeStorage = undefined) {
    const w = await loadWallet();
    const chainRegistry = w.defaultRegistry();
    const realSdks = new w.SDKRegistry({ chainRegistry, sdkFactory: w.adaptXChainSDK(XChainSDK), rateLimiter: null });
    const vault = new w.Vault({ backend: new w.ChromeStorageBackend({ chromeStorage }), masterKey: new Uint8Array(32).fill(29) });
    await vault.open();
    const real = realSdks.get(chainId);
    let { wallet, address, node } = prior ?? {};
    if (!prior) {
        const settings = w.createDefaultSettings();
        await vault.settings.put({ ...settings, activeNetwork: 'regtest', ads: { ...settings.ads, enabled: false } });
        ({ wallet, address } = await w.importSingleWif({
            vault,
            password: PASSWORD,
            chainRegistry,
            sdkRegistry: realSdks,
            chainId,
            wif: encodeWif({
                version: chainRegistry.get(chainId).wifVersionByte, privateKey: Buffer.alloc(32, 0x21), compressed: true,
            }),
            addressType: 'p2wpkh',
            kdfParams: KDF,
        }));
        node = fakeNode({ network: real.wallet.resolveNet(), address: address.address, publicKey: address.publicKey });
    }
    const sdk = Object.create(real);
    Object.defineProperty(sdk, 'encoder', { value: node.encoder, configurable: true, writable: true });
    Object.defineProperty(sdk, 'getTransaction', { value: async () => null, configurable: true, writable: true });
    const sdkRegistry = { get: () => sdk, for: () => sdk };
    const signerPool = new w.SignerPool();
    await signerPool.populate({ vault, password: PASSWORD, chainRegistry, sdkRegistry });
    const host = w.createBackgroundHost({
        vault,
        chainRegistry,
        sdkRegistry,
        signerPool,
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} },
        getDiagnosticContext: () => ({}),
    });
    const call = (type, request) => host.handle({ type, request: { walletId: wallet.id, ...request } });
    const publish = async () => {
        const from = {
            address: address.address,
            publicKey: address.publicKey,
            derivationPath: address.derivationPath,
            addressId: address.id,
            source: address.source,
            signerId: address.signerId,
        };
        const reasons = {
            taproot: w.taprootUnavailableReason({ descriptor: chainRegistry.get(chainId), fromAddress: address }), standard: null,
        };
        const rawData = Buffer.alloc(3000, 7).toString('binary');
        const meta = { name: 'photo.png', type: 'image/png', title: 'Photo', memo: '' };
        const composed = await call('action.composeForConfirm', {
            chainId,
            from,
            actionData: { action: 'FILE', params: w.fileActionParams(meta) },
            encoderOpts: { rawData, ...w.uploadMethodEncoderOpts(w.resolveUploadMethod({ reasons }), address) },
        });
        if (!composed.ok) throw new Error(composed.error.message);
        expect(composed.result.encoding).toBe('TAPROOT');
        return call('action.file', {
            chainId, from, ...meta, rawData, prebuiltPsbt: w.prebuiltPsbtFromComposed(composed.result),
        });
    };
    /** The sentence a page shows for a refused answer. */
    const shown = (answer) => {
        const error = w.hydrateEnvelopeError(answer.error);
        return w.submitFailureMessage(error, { chainId, coinTicker: 'BTC', fallback: error.message });
    };
    return { call, publish, shown, vault, wallet, address, node };
}

/** Wait for the worker to stop mid-send; an answer first means it never got that far. */
const stopsDuring = (answer, stopped) => Promise.race([
    stopped, answer.then((early) => { throw new Error(`answered before it stopped: ${JSON.stringify(early)}`); }),
]);

describe.each(['bitcoin-regtest', 'litecoin-regtest'])('publishing a file from the extension worker on %s', (chainId) => {
    let store;

    beforeEach(() => {
        store = workerChromeStorage();
        vi.stubGlobal('chrome', store.chrome);
        expect(typeof localStorage).toBe('undefined');
        expect(typeof window).toBe('undefined');
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('saves the recovery record before the first transaction, sends both, then closes the record', async () => {
        const worker = await startWorker(chainId);
        const saved = [];
        worker.node.onSend = async (txid, accept) => {
            saved.push((store.items.get(RECORDS) ?? []).map((record) => record.commitTxid));
            return accept(txid);
        };

        const answer = await worker.publish();

        expect(answer.ok, JSON.stringify(answer.error)).toBe(true);
        expect(worker.node.sent).toHaveLength(2);
        expect(answer.result.txid).toBe(worker.node.sent[1]);
        expect(saved[0]).toEqual([worker.node.sent[0]]);
        expect(store.items.get(RECORDS)).toEqual([]);
    });

    it.each([
        ['refuses the write', () => store.refuse('set', RECORDS)],
        ['refuses the read', () => store.refuse('get', RECORDS)],
        ['accepts the write and keeps nothing', () => store.dropWrites(RECORDS)],
    ])('sends nothing and says why when storage %s', async (_label, arrange) => {
        const earlier = [{ commitTxid: 'ee'.repeat(32), commitVout: 0 }];
        store.items.set(RECORDS, earlier);
        const worker = await startWorker(chainId);
        arrange();

        const answer = await worker.publish();

        expect(answer.ok).toBe(false);
        expect(worker.node.sent).toEqual([]);
        expect(worker.shown(answer)).toBe(
            "Nothing was sent, because the wallet couldn't save the recovery details for this transaction. "
            + 'Check that this device has free storage space and try again, or choose another upload method if the form offers one.',
        );
        expect(store.items.get(RECORDS)).toEqual(earlier);
        const queued = await worker.call('broadcast.queue.list', {});
        expect(queued.result).toEqual([]);
    });

    it.each([
        ['before the first transaction got out', 'commit', false],
        ['before the first transaction was answered', 'commit', true],
        ['before the second transaction got out', 'reveal', false],
    ])('finishes the pair in a new worker when the last one stopped %s', async (_label, at, reached) => {
        const first = await startWorker(chainId);
        const stopped = new Promise((resolve) => {
            let sends = 0;
            first.node.onSend = async (_txid, accept) => {
                sends += 1;
                if (at === 'commit' || sends === 2) {
                    if (reached) accept();
                    resolve();
                    return NEVER;
                }
                return accept();
            };
        });
        await stopsDuring(first.publish(), stopped);
        first.node.onSend = async (_txid, accept) => accept();
        const [record] = store.items.get(RECORDS);

        const second = await startWorker(chainId, first);
        const listed = await second.call('broadcast.queue.list', {});
        expect(listed.result).toHaveLength(1);
        const answer = await second.call('broadcast.queue.broadcast', { id: listed.result[0].id });

        expect(answer.ok, JSON.stringify(answer.error)).toBe(true);
        expect(second.node.sent).toHaveLength(2);
        expect(second.node.sent[0]).toBe(record.commitTxid);
        expect(answer.result.txid).toBe(second.node.sent[1]);
        expect((await second.call('broadcast.queue.list', {})).result).toEqual([]);
        const [pending] = await second.vault.pendingTxs.list();
        expect(pending).toMatchObject({ status: 'broadcast', txid: second.node.sent[1] });
    });

    it('closes a pair that got out in full without sending it again', async () => {
        const first = await startWorker(chainId);
        const stopped = new Promise((resolve) => {
            let sends = 0;
            first.node.onSend = async (_txid, accept) => {
                sends += 1;
                const answer = accept();
                if (sends < 2) return answer;
                resolve();
                return NEVER;
            };
        });
        await stopsDuring(first.publish(), stopped);

        const second = await startWorker(chainId, first);
        const listed = await second.call('broadcast.queue.list', {});

        expect(listed.result).toEqual([]);
        expect(second.node.sent).toHaveLength(2);
        const [pending] = await second.vault.pendingTxs.list();
        expect(pending).toMatchObject({ status: 'broadcast', txid: second.node.sent[1] });
    });

    it('leaves the record open once a new worker has sent the second transaction', async () => {
        const first = await startWorker(chainId);
        const stopped = new Promise((resolve) => {
            first.node.onSend = async (_txid, accept) => { accept(); resolve(); return NEVER; };
        });
        await stopsDuring(first.publish(), stopped);
        first.node.onSend = async (_txid, accept) => accept();

        const second = await startWorker(chainId, first);
        const [entry] = (await second.call('broadcast.queue.list', {})).result;
        expect((await second.call('broadcast.queue.broadcast', { id: entry.id })).ok).toBe(true);

        expect(store.items.get(RECORDS).map((record) => record.commitTxid)).toEqual([second.node.sent[0]]);
    });

    it('keeps what cancels the first transaction across a restart', async () => {
        const first = await startWorker(chainId);
        const stopped = new Promise((resolve) => {
            first.node.onSend = async (_txid, accept) => { accept(); resolve(); return NEVER; };
        });
        await stopsDuring(first.publish(), stopped);

        await startWorker(chainId, first);
        const { listPendingCommits } = await import('../../../packages/core/src/shared/utils/envelopeRecoveryMemory.js');
        const [record, ...others] = await listPendingCommits();

        expect(others).toEqual([]);
        expect(record).toMatchObject({
            commitTxid: first.node.sent[0], commitVout: 0, commitValue: COMMIT_VALUE, coin: chainId,
        });
        expect(record.tapleafHash).toMatch(/^[0-9a-f]{64}$/);
        expect(record.internalKeyPath).toBeTruthy();
    });

    it('stores no signed bytes and no key in the recovery record', async () => {
        const worker = await startWorker(chainId);
        let atSend;
        worker.node.onSend = async (_txid, accept) => {
            atSend ??= structuredClone(store.items.get(RECORDS));
            return accept();
        };

        await worker.publish();

        expect(Object.keys(atSend[0]).sort()).toEqual([
            'coin', 'commitAddress', 'commitTxid', 'commitValue', 'commitVout', 'createdAt', 'internalKeyPath', 'tapleafHash',
        ]);
        expect(JSON.stringify(atSend)).not.toContain(Buffer.alloc(32, 0x21).toString('hex'));
    });
});

describe('publishing a file from a page that has localStorage', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    it('keeps the record there, next to the ones already saved', async () => {
        const chainId = 'bitcoin-regtest';
        const area = workerChromeStorage();
        const earlier = {
            commitTxid: 'ee'.repeat(32),
            commitVout: 0,
            commitValue: 1000,
            commitAddress: 'bcrt1pearlier',
            internalKeyPath: "m/86'/1'/0'/0/7",
            tapleafHash: 'cc'.repeat(32),
            coin: chainId,
            createdAt: 5,
        };
        const items = new Map([[RECORDS, JSON.stringify([earlier])]]);
        vi.stubGlobal('localStorage', {
            get length() { return items.size; },
            key: (at) => [...items.keys()][at] ?? null,
            getItem: (key) => items.get(key) ?? null,
            setItem: (key, value) => { items.set(key, String(value)); },
            removeItem: (key) => { items.delete(key); },
        });
        // An ordinary page in Chrome has a chrome object with no storage area.
        vi.stubGlobal('chrome', { runtime: undefined });
        const page = await startWorker(chainId, null, area.chrome.storage.local);
        const saved = [];
        page.node.onSend = async (_txid, accept) => {
            saved.push(JSON.parse(items.get(RECORDS)).map((record) => record.commitTxid));
            return accept();
        };

        const answer = await page.publish();

        expect(answer.ok, JSON.stringify(answer.error)).toBe(true);
        expect(page.node.sent).toHaveLength(2);
        expect(saved[0]).toEqual([earlier.commitTxid, page.node.sent[0]]);
        expect(JSON.parse(items.get(RECORDS))).toEqual([earlier]);
        expect(area.items.has(RECORDS)).toBe(false);
    });
});
