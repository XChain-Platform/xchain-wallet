// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Large Send from start to finish: the real background host, vault, signer and SDK
// over an in-memory Dogecoin regtest node that verifies signatures and spent coins.

import { createRequire } from 'node:module';
import { Psbt, Transaction, address as baddress, crypto as bcrypto, script as bscript } from 'bitcoinjs-lib';
import { encode as encodeWif } from 'wif';
import { importSingleWif } from '../../packages/core/src/flows/importSingleWif.js';
import { defaultRegistry } from '../../packages/core/src/registry/index.js';
import { createDefaultSettings } from '../../packages/core/src/schemas/settings.js';
import { adaptXChainSDK } from '../../packages/core/src/sdk/defaultFactory.js';
import { SDKRegistry } from '../../packages/core/src/sdk/SDKRegistry.js';
import { SignerPool } from '../../packages/core/src/signers/SignerPool.js';
import { InMemoryBackend } from '../../packages/core/src/storage/backend.js';
import { Vault } from '../../packages/core/src/storage/Vault.js';
import { createBackgroundHost } from '../../packages/extension/src/background/createBackgroundHost.js';
import { createRealPsbtEncoder } from './realPsbtEncoder.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const { parse } = require('xchain-sdk/src/decoder/parse.js');

export const CHAIN = 'dogecoin-regtest';
const PASSWORD = 'large-send-world';
const KDF = { algorithm: 'argon2id', salt: Buffer.alloc(16, 23).toString('base64'), iterations: 1, memory: 8192, parallelism: 1 };
export const chainRegistry = defaultRegistry();
const realSdks = new SDKRegistry({ chainRegistry, sdkFactory: adaptXChainSDK(XChainSDK), rateLimiter: null });
const RATE = 2;

export async function world({ sourceValue, exactInputsRefused = false }) {
    const vault = new Vault({ backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(29), autoSave: false });
    await vault.open();
    const settings = createDefaultSettings();
    await vault.settings.put({ ...settings, activeNetwork: 'regtest', ads: { ...settings.ads, enabled: false } });
    const real = realSdks.get(CHAIN);
    const network = real.wallet.resolveNet();
    const { wallet, address } = await importSingleWif({
        vault, password: PASSWORD, chainRegistry, sdkRegistry: realSdks, chainId: CHAIN,
        wif: encodeWif({ version: chainRegistry.get(CHAIN).wifVersionByte, privateKey: Buffer.alloc(32, 0x21), compressed: true }),
        addressType: 'p2pkh', kdfParams: KDF,
    });
    const own = address.address;
    const node = createRealPsbtEncoder({ network, address: own, sourceValue });
    const { encoder } = node;

    // Raw transactions, the first coin included, so any coin can be an input.
    const raws = new Map();
    const seed = new Transaction();
    seed.version = 2;
    seed.addInput(Buffer.alloc(32, 7), 0);
    seed.addOutput(baddress.toOutputScript(own, network), sourceValue);
    raws.set(seed.getId(), seed);

    const sent = [];
    // The action each inline carrier was built for, by its output script.
    const inline = new Map();
    const paid = new Map();
    const hooks = { beforeCarrier: null, txStatus: null };
    const selections = [];

    const relay = encoder.broadcastTx;
    encoder.broadcastTx = async (txHex) => {
        const tx = Transaction.fromHex(txHex);
        let answer;
        try { answer = await relay(txHex); } catch (error) {
            throw Object.assign(new Error(`Encoder RPC error: ${error.message}`), {
                code: 'ENCODER_RPC_ERROR', details: { rpcError: { message: error.message } },
            });
        }
        raws.set(tx.getId(), tx);
        sent.push(tx.getId());
        const plain = inline.get(tx.outs[0].script.toString('hex'));
        if (plain) creditAction(plain); else credit(tx);
        return answer;
    };

    // Read the SEND out of a reveal's own scripts, as a block explorer would.
    function credit(tx) {
        const redeems = tx.ins.map((input) => bscript.decompile(input.script)).filter((parts) => parts?.length === 3);
        if (redeems.length !== tx.ins.length) return;
        const payload = Buffer.concat(redeems.map((parts) => bscript.decompile(parts[2])[0]));
        creditAction(bscript.decompile(payload)[0].toString('utf8'));
    }

    function creditAction(action) {
        const decoded = parse(action, { validate: false });
        for (const leg of decoded.legs?.length ? decoded.legs : [decoded.params]) {
            const to = leg.DESTINATION ?? decoded.params.DESTINATION;
            const got = `${leg.AMOUNT ?? decoded.params.AMOUNT} ${leg.TICK ?? decoded.params.TICK}`;
            paid.set(to, [...(paid.get(to) ?? []), got]);
        }
    }

    const buildCarrier = encoder.createTx;
    encoder.createTx = async (params) => {
        if (!params.customOutputs) {
            if (hooks.beforeCarrier) await hooks.beforeCarrier(params);
            const free = new Set((await encoder.getUTXOs()).utxos.map((c) => `${c.txid}:${c.vout}`));
            if (exactInputsRefused && params.utxos.some((c) => !free.has(`${c.txid}:${c.vout}`))) {
                throw new Error('Encoder RPC error: options.exactInputs names 1 outpoint(s) that are spent or unknown');
            }
            // An ordinary send lets the encoder pick its coins.
            const utxos = params.utxos ?? (await encoder.getUTXOs()).utxos.sort((a, b) => b.value - a.value);
            const built = await buildCarrier({ ...params, utxos });
            if (built.encoding === 'OP_RETURN') {
                inline.set(Psbt.fromHex(built.psbt, { network }).txOutputs[0].script.toString('hex'), params.data);
            }
            return built;
        }
        // Largest coins first, as many as the payment needs.
        const pool = (params.utxos ?? (await encoder.getUTXOs()).utxos).slice().sort((a, b) => b.value - a.value);
        const want = params.customOutputs.reduce((sum, out) => sum + Number(out.value), 0);
        const picked = [];
        let total = 0;
        const rate = Number(params.feePerKb) > 0 ? Number(params.feePerKb) / 1000 : RATE;
        const feeFor = (n) => rate * (10 + 148 * n + 34 * (params.customOutputs.length + 1));
        for (const coin of pool) {
            if (picked.length && total >= want + feeFor(picked.length)) break;
            picked.push(coin);
            total += coin.value;
        }
        const fee = feeFor(picked.length);
        if (total < want + fee) throw new Error('Encoder RPC error: insufficient funds');
        selections.push({ utxosNamed: params.utxos === undefined ? null : params.utxos.length, picked: picked.map((c) => `${c.txid}:${c.vout}`) });
        const psbt = new Psbt({ network });
        psbt.setVersion(2);
        for (const coin of picked) psbt.addInput({ hash: coin.txid, index: coin.vout, sequence: 0xfffffffd, nonWitnessUtxo: raws.get(coin.txid).toBuffer() });
        for (const out of params.customOutputs) psbt.addOutput({ address: out.address, value: Number(out.value) });
        const change = total - want - fee;
        if (change > 0) psbt.addOutput({ address: own, value: change });
        return { psbt: psbt.toHex(), encoding: null };
    };
    encoder.getTxStatus = async (txid) => hooks.txStatus?.(txid) ?? { status: raws.has(txid) ? 'chain' : 'unknown' };
    encoder.releaseInputs = async () => ({ released: true });

    const sdk = Object.create(node.wrapSdk(real));
    Object.defineProperty(sdk, 'encoder', { value: encoder, configurable: true, writable: true, enumerable: true });
    const sdkRegistry = { get: () => sdk, for: () => sdk };
    const signerPool = new SignerPool();
    await signerPool.populate({ vault, password: PASSWORD, chainRegistry, sdkRegistry });
    const host = createBackgroundHost({
        vault, chainRegistry, sdkRegistry, signerPool,
        approvals: { request: async () => ({ approved: true }) },
        bridgeEvents: { emit() {} }, getDiagnosticContext: () => ({}),
        broadcastQueueStorage: null, signThrottleStorage: null, logConsoleStorage: null,
    });
    const call = async (type, request) => host.handle({ type, request: { walletId: wallet.id, ...request } });
    const from = {
        address: own, publicKey: address.publicKey, derivationPath: address.derivationPath,
        addressId: address.id, source: address.source, signerId: address.signerId,
    };
    return { wallet, vault, sdk, network, own, from, encoder, node, hooks, sent, paid, selections, call, raws };
}

export function people(network, count, first = 0) {
    return Array.from({ length: count }, (_unused, i) => (
        baddress.toBase58Check(bcrypto.hash160(Buffer.from(`person-${first + i}`)), network.pubKeyHash)
    ));
}

export function rowsFor(addresses, tick = 'XCHAIN') {
    return addresses.map((address, i) => ({ address, tick, amount: String(i + 1) }));
}

/** How many people were paid never, once and more than once. */
export function tally(paid, addresses) {
    const out = { never: 0, once: 0, twice: 0 };
    for (const a of addresses) {
        const n = paid.get(a)?.length ?? 0;
        if (n === 0) out.never += 1;
        else if (n === 1) out.once += 1;
        else out.twice += 1;
    }
    return out;
}

export async function jobRecords(vault) {
    return (await vault.pendingTxs.list()).filter((record) => record.params?.largeMultiSendJob);
}

export async function storedJob(vault, jobId) {
    return (await jobRecords(vault)).map((record) => record.params.largeMultiSendJob)
        .find((job) => job.jobId === jobId);
}

/** Start a list and let its connection fail at one group, which leaves the job paused there. */
export async function startAndPause(w, rows, { atGroup = 2 } = {}) {
    let builds = 0;
    w.hooks.beforeCarrier = async () => {
        builds += 1;
        if (builds === atGroup) throw new Error('fetch failed');
    };
    const known = new Set((await jobRecords(w.vault)).map((record) => record.id));
    await w.call('largeMultiSend.start', { chainId: CHAIN, from: w.own, feeRate: 2, rows });
    w.hooks.beforeCarrier = null;
    return (await jobRecords(w.vault)).find((record) => !known.has(record.id)).params.largeMultiSendJob.jobId;
}

/** Start a list and run it to its end. */
export async function sendList(w, rows) {
    const answer = await w.call('largeMultiSend.start', { chainId: CHAIN, from: w.own, feeRate: 2, rows });
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.result.jobId;
}

export async function statusOf(w, jobId, extra = {}) {
    const answer = await w.call('largeMultiSend.status', { jobId, ...extra });
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.result;
}
