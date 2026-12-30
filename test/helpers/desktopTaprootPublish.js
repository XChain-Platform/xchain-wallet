// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Starts the desktop main process's own runtime over real files in a userData
// folder and publishes a file through the IPC entry the preload reaches. Only
// the encoder, node and OS keychain are faked. Plain ESM with no test runner
// in it, so the same steps also run inside a real Electron main process.

import { createRequire } from 'node:module';
import {
    Psbt, Transaction, address as baddress, initEccLib, opcodes, script as bscript,
} from 'bitcoinjs-lib';
import { encode as encodeWif } from 'wif';
import { requireSdkDeep, resolveSdkDeep } from './sdkDeepPaths.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
initEccLib(createRequire(resolveSdkDeep('wallet').filename)('@bitcoinerlab/secp256k1'));
const { deriveEnvelopeCommit, tapleafHash } = requireSdkDeep('cosignerEnvelope');

const PASSWORD = 'desktop-publish-test';
const KDF = {
    algorithm: 'argon2id', salt: Buffer.alloc(16, 23).toString('base64'), iterations: 1, memory: 8192, parallelism: 1,
};
const COIN = 5_000_000;
export const COMMIT_VALUE = 40_546;
export const PRIVATE_KEY = Buffer.alloc(32, 0x21);

/** Stores the session key readable: the OS keychain is not what these runs are about. */
const plainKeychain = {
    isEncryptionAvailable: () => true,
    encryptString: (plain) => Buffer.from(plain, 'utf8'),
    decryptString: (cipher) => Buffer.from(cipher).toString('utf8'),
};

/**
 * A node and encoder over one coin. `onSend(txid, accept)` may hold or refuse a
 * broadcast; the node refuses unknown and spent coins as a real one does.
 */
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
            }, txHex);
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

/** The recovery store main/index.js builds, or nothing in a build that has none. */
async function recoveryStoreFor(userData) {
    const store = await import('../../packages/desktop/main/envelopeRecoveryStore.js').catch(() => null);
    return store ? { envelopeRecoveryStore: new store.FileEnvelopeRecoveryStore(store.envelopeRecoveryPathFor(userData)) } : {};
}

/**
 * Launch the desktop runtime over whatever `userData` holds. The first launch
 * also makes the wallet; a later one opens it from the files alone.
 *
 * @param {{ chainId: string, userData: string, node?: object }} options
 *   `node` keeps the fake chain of an earlier launch
 */
export async function launchDesktop({ chainId, userData, node = null }) {
    const [core, runtimes, storage, meta, keychain, queue, settings, wif, prebuilt, file, method, copy, wire, memory] = await Promise.all([
        import('../../packages/core/src/index.js'),
        import('../../packages/desktop/main/runtime.js'),
        import('../../packages/desktop/main/storage.js'),
        import('../../packages/desktop/main/meta.js'),
        import('../../packages/desktop/main/keychain.js'),
        import('../../packages/desktop/main/broadcastQueueStorage.js'),
        import('../../packages/core/src/schemas/settings.js'),
        import('../../packages/core/src/flows/importSingleWif.js'),
        import('../../packages/core/src/flows/prebuiltPsbtFromComposed.js'),
        import('../../packages/core/src/flows/fileAction.js'),
        import('../../packages/core/src/flows/uploadMethod.js'),
        import('../../packages/core/src/shared/utils/submitFailureMessage.js'),
        import('../../packages/extension/src/background/MessageHost.js'),
        import('../../packages/core/src/shared/utils/envelopeRecoveryMemory.js'),
    ]);
    const chainRegistry = core.registry.defaultRegistry();
    const realSdks = new core.sdk.SDKRegistry({
        chainRegistry, sdkFactory: core.sdk.adaptXChainSDK(XChainSDK), rateLimiter: null,
    });
    const real = realSdks.get(chainId);
    const sdk = Object.create(real);
    const own = (name, value) => Object.defineProperty(sdk, name, { value, configurable: true, writable: true });
    own('getTransaction', async () => null);
    const runtime = runtimes.createRuntime({
        storageBackend: new storage.FileStorageBackend(storage.vaultPathFor(userData)),
        metaBackend: new meta.FileMetaBackend(meta.metaPathFor(userData)),
        sessionBackend: new keychain.KeychainSessionBackend({
            safeStorage: plainKeychain, filePath: keychain.sessionKeyPathFor(userData),
        }),
        broadcastQueueStorage: new queue.FileBroadcastQueueStorage(queue.broadcastQueuePathFor(userData)),
        broadcastQueuePrunedLedger: new queue.FileBroadcastQueuePrunedLedger(queue.broadcastQueuePrunedPathFor(userData)),
        ...await recoveryStoreFor(userData),
        chainRegistry,
        sdkRegistry: { get: () => sdk, for: () => sdk },
    });
    const firstLaunch = await runtime.sessionBackend.load() === null;
    if (firstLaunch) await runtime.sessionBackend.save(new Uint8Array(32).fill(29));
    await runtimes.ensureHost(runtime);
    if (firstLaunch) {
        const defaults = settings.createDefaultSettings();
        await runtime.vault.settings.put({ ...defaults, activeNetwork: 'regtest', ads: { ...defaults.ads, enabled: false } });
        await wif.importSingleWif({
            vault: runtime.vault,
            password: PASSWORD,
            chainRegistry,
            sdkRegistry: realSdks,
            chainId,
            wif: encodeWif({ version: chainRegistry.get(chainId).wifVersionByte, privateKey: PRIVATE_KEY, compressed: true }),
            addressType: 'p2wpkh',
            kdfParams: KDF,
        });
    }
    const [wallet] = await runtime.vault.wallets.list();
    const [address] = await runtime.vault.addresses.list();
    const chain = node ?? fakeNode({ network: real.wallet.resolveNet(), address: address.address, publicKey: address.publicKey });
    own('encoder', chain.encoder);
    const unlock = async () => {
        await runtimes.ensureHost(runtime);
        await runtime.signerPool.populate({
            vault: runtime.vault, password: PASSWORD, chainRegistry, sdkRegistry: runtime.sdkRegistry,
        });
    };
    await unlock();
    const call = (type, request) => runtimes.handleIpcMessage(runtime, { type, request: { walletId: wallet.id, ...request } });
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
            taproot: method.taprootUnavailableReason({ descriptor: chainRegistry.get(chainId), fromAddress: address }), standard: null,
        };
        const rawData = Buffer.alloc(3000, 7).toString('binary');
        const details = { name: 'photo.png', type: 'image/png', title: 'Photo', memo: '' };
        const composed = await call('action.composeForConfirm', {
            chainId,
            from,
            actionData: { action: 'FILE', params: file.fileActionParams(details) },
            encoderOpts: { rawData, ...method.uploadMethodEncoderOpts(method.resolveUploadMethod({ reasons }), address) },
        });
        if (!composed.ok) throw new Error(composed.error.message);
        if (composed.result.encoding !== 'TAPROOT') throw new Error(`the default upload composed as ${composed.result.encoding}`);
        return call('action.file', {
            chainId, from, ...details, rawData, prebuiltPsbt: prebuilt.prebuiltPsbtFromComposed(composed.result),
        });
    };
    /** The sentence the window shows for a refused answer. */
    const shown = (answer) => {
        const error = wire.hydrateEnvelopeError(answer.error);
        return copy.submitFailureMessage(error, { chainId, coinTicker: 'BTC', fallback: error.message });
    };
    return {
        runtime,
        node: chain,
        call,
        publish,
        shown,
        unlock,
        lock: () => runtimes.tearDownHost(runtime),
        wipe: () => runtimes.wipeRuntimeStores(runtime),
        listPendingCommits: () => memory.listPendingCommits(),
    };
}
