#!/usr/bin/env node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFile, spawn } from 'node:child_process';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { createJobStore, LARGE_MULTI_SEND_JOB_KIND } from '../../packages/core/src/flows/largeMultiSend/jobStore.js';
import { parseSendCsv } from '../../packages/core/src/flows/largeMultiSend/parseSendCsv.js';
import { estimateJobFee, planBatches } from '../../packages/core/src/flows/largeMultiSend/planBatches.js';
import { runJob } from '../../packages/core/src/flows/largeMultiSend/runJob.js';
import { sendBatchCapacity } from '../../packages/core/src/flows/sendBatchCapacity.js';
import { defaultRegistry } from '../../packages/core/src/registry/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = fileURLToPath(import.meta.url);
const STORE_KIND = LARGE_MULTI_SEND_JOB_KIND;
const WALLET_ID = 'large-multisend-proof';
// The SDK accepts at most 20 addresses per batch balance read.
const SDK_BATCH_ADDRESS_LIMIT = 20;
const MAX_BALANCE_READ_ATTEMPTS = 20;
const DEFAULT_BALANCE_RETRY_MS = 10_000;
const BALANCE_RETRY_PADDING_MS = 1_000;
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const REGTEST_UTXO_INTERVAL_MS = 5_000;
const REGTEST_UTXO_TIMEOUT_MS = 180_000;
const REGTEST_INDEX_TIMEOUT_MS = 240_000;
const TESTNET_INDEX_TIMEOUT_MS = 60 * 60_000;
const MAX_UNCONFIRMED_CHAIN_TRANSACTIONS = 50;
const DEFAULT_XCHAIN_MINT_AMOUNT = 1_000n;
const execFileAsync = promisify(execFile);

function sha256(value) {
    return createHash('sha256').update(value).digest();
}

function base58Check(payload) {
    const bytes = Buffer.concat([payload, sha256(sha256(payload)).subarray(0, 4)]);
    let value = BigInt(`0x${bytes.toString('hex')}`);
    let encoded = '';
    while (value > 0n) {
        encoded = BASE58[Number(value % 58n)] + encoded;
        value /= 58n;
    }
    for (const byte of bytes) {
        if (byte !== 0) break;
        encoded = `1${encoded}`;
    }
    return encoded;
}

function deterministicP2pkh(label) {
    return base58Check(Buffer.concat([Buffer.from([0x6f]), sha256(label).subarray(0, 20)]));
}

function amountFor(index) {
    return String((index % 97) + 1);
}

function sumAmounts(rows) {
    return rows.reduce((sum, row) => sum + BigInt(row.amount), 0n).toString();
}

function chainId(network, chain) {
    if (chain !== 'BTC') throw new Error(`unsupported --chain ${chain}; expected BTC`);
    return `bitcoin-${network}`;
}

export function parseArgs(argv = process.argv.slice(2)) {
    const values = {
        network: 'regtest', rows: 17_000, chain: 'BTC', interruptAfter: null,
        report: '', store: '', csv: '',
    };
    for (let index = 0; index < argv.length; index += 2) {
        const flag = argv[index];
        const value = argv[index + 1];
        if (!flag?.startsWith('--') || value === undefined) throw new Error(`invalid argument ${flag ?? ''}`);
        if (flag === '--network') values.network = value;
        else if (flag === '--rows') values.rows = Number(value);
        else if (flag === '--chain') values.chain = value.toUpperCase();
        else if (flag === '--interrupt-after') values.interruptAfter = Number(value);
        else if (flag === '--report') values.report = path.resolve(value);
        else if (flag === '--store') values.store = path.resolve(value);
        else if (flag === '--csv') values.csv = path.resolve(value);
        else throw new Error(`unknown flag ${flag}`);
    }
    if (!['regtest', 'testnet'].includes(values.network)) {
        throw new Error('--network must be regtest or testnet');
    }
    if (!Number.isSafeInteger(values.rows) || values.rows < 1) throw new Error('--rows must be a positive integer');
    if (values.interruptAfter !== null
        && (!Number.isSafeInteger(values.interruptAfter) || values.interruptAfter < 1)) {
        throw new Error('--interrupt-after must be a positive integer');
    }
    if (!values.report) throw new Error('--report is required');
    return values;
}

async function saveJson(file, value) {
    await mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, file);
}

async function loadJson(file, fallback = []) {
    try {
        return JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
        if (error?.code === 'ENOENT') return structuredClone(fallback);
        throw error;
    }
}

function fileCollection(file) {
    return {
        async get(id) {
            return structuredClone((await loadJson(file)).find((record) => record.id === id) ?? null);
        },
        async list() {
            return structuredClone(await loadJson(file));
        },
        async put(record) {
            const records = await loadJson(file);
            const position = records.findIndex((item) => item.id === record.id);
            if (position < 0) records.push(structuredClone(record));
            else records[position] = structuredClone(record);
            await saveJson(file, records);
            return structuredClone(record);
        },
        async update(id, updater) {
            const records = await loadJson(file);
            const position = records.findIndex((item) => item.id === id);
            if (position < 0) return null;
            const next = await updater(structuredClone(records[position]));
            if (!next) return null;
            records[position] = structuredClone(next);
            await saveJson(file, records);
            return structuredClone(next);
        },
    };
}

function storesFor(file) {
    const collection = fileCollection(file);
    const jobs = createJobStore({ vault: { pendingTxs: collection }, walletId: WALLET_ID });
    const snapshots = {
        async get(jobId) {
            const stored = await jobs.get(jobId);
            return stored ? { ...stored.approvedPlan, ...stored } : null;
        },
        async put(job) {
            const records = await collection.list();
            const position = records.findIndex((record) => (
                record?.params?.[STORE_KIND]?.walletId === WALLET_ID
                && record.params[STORE_KIND].jobId === job.jobId
            ));
            if (position < 0) throw new Error(`job ${job.jobId} is absent from the proof store`);
            const record = records[position];
            const prior = record.params[STORE_KIND];
            await collection.put({
                ...record,
                params: {
                    ...record.params,
                    [STORE_KIND]: {
                        ...structuredClone(job),
                        walletId: WALLET_ID,
                        approvedPlan: prior.approvedPlan,
                    },
                },
            });
        },
    };
    return { jobs, snapshots };
}

function compactSize(value) {
    if (value < 0xfd) return Buffer.from([value]);
    if (value <= 0xffff) {
        const encoded = Buffer.allocUnsafe(3);
        encoded[0] = 0xfd;
        encoded.writeUInt16LE(value, 1);
        return encoded;
    }
    const encoded = Buffer.allocUnsafe(5);
    encoded[0] = 0xfe;
    encoded.writeUInt32LE(value, 1);
    return encoded;
}

function scriptPush(value) {
    const data = Buffer.from(value);
    if (data.length < 0x4c) return Buffer.concat([Buffer.from([data.length]), data]);
    if (data.length <= 0xff) return Buffer.concat([Buffer.from([0x4c, data.length]), data]);
    const length = Buffer.allocUnsafe(3);
    length[0] = 0x4d;
    length.writeUInt16LE(data.length, 1);
    return Buffer.concat([length, data]);
}

function fakeActionPsbt(request) {
    const inputHash = sha256(JSON.stringify(request));
    const inputTxid = Buffer.from(inputHash).reverse().toString('hex');
    const plain = Buffer.concat([
        Buffer.from('XCHN'),
        scriptPush(Buffer.from(request.data)),
    ]);
    const cipher = createCipheriv('aes-128-ctr', inputTxid.slice(0, 16), inputTxid.slice(16, 32));
    const payload = Buffer.concat([cipher.update(plain), cipher.final()]);
    const outputScript = Buffer.concat([Buffer.from([0x6a]), scriptPush(payload)]);
    const transaction = Buffer.concat([
        Buffer.from('02000000', 'hex'),
        Buffer.from([1]), inputHash, Buffer.alloc(4), Buffer.from([0]), Buffer.from('ffffffff', 'hex'),
        Buffer.from([1]), Buffer.alloc(8), compactSize(outputScript.length), outputScript,
        Buffer.alloc(4),
    ]);
    return Buffer.concat([
        Buffer.from('70736274ff0100', 'hex'), compactSize(transaction.length), transaction,
        Buffer.from([0, 0, 0]),
    ]).toString('hex');
}

// The miner fee every fake transaction pays, under the runner's ceiling at 1 sat/vB.
const FAKE_FEE_SATS = 200;

function fakePsbt(request) {
    if (request.data) return fakeActionPsbt(request);
    return Buffer.from(JSON.stringify(request)).toString('base64url');
}

function decodeFakePsbt(psbt) {
    return JSON.parse(Buffer.from(psbt, 'base64url').toString('utf8'));
}

function actionRows(actionString) {
    const fields = actionString.split('|');
    const version = fields[1];
    if (fields[0] !== 'SEND') return [];
    if (version === '0') return [{ tick: fields[2], amount: fields[3], address: fields[4] }];
    const tick = fields[2];
    const values = fields.slice(3);
    if (version !== '1' || values.length % 2 !== 0) throw new Error('invalid fake SEND action');
    return Array.from({ length: values.length / 2 }, (_unused, index) => ({
        tick, amount: values[index * 2], address: values[index * 2 + 1],
    }));
}

function fakeRuntime({ network, storedJob = null }) {
    // An action PSBT is real bytes, so its request comes from this map; a
    // funding PSBT is base64url JSON and decodes itself.
    const requests = new Map();
    for (const batch of storedJob?.batches ?? []) {
        if (!batch.actionString) continue;
        const carried = { data: batch.actionString };
        for (const encoded of [batch.signedHex, batch.txHex, batch.revealTxHex]) {
            if (encoded) requests.set(encoded, carried);
        }
    }
    const requestFor = (psbt) => requests.get(psbt) ?? decodeFakePsbt(psbt);
    const balances = new Map();
    const source = storedJob?.from ?? deterministicP2pkh('large-proof-source');
    const total = storedJob?.proof?.total ?? '0';
    balances.set(source, BigInt(total));
    const apply = (actionString) => {
        for (const row of actionRows(actionString)) {
            balances.set(row.address, (balances.get(row.address) ?? 0n) + BigInt(row.amount));
            balances.set(source, (balances.get(source) ?? 0n) - BigInt(row.amount));
        }
    };
    for (const batch of storedJob?.batches ?? []) {
        if (['broadcast', 'confirmed'].includes(batch.state)) apply(batch.actionString);
    }
    // The fake explorer indexes each carrier as one valid SEND action, so the
    // runner reads every leg back as valid.
    const indexed = [];
    const actionIndexByTxid = new Map();
    const index = (txid, actionString) => {
        if (!txid || !actionString || actionIndexByTxid.has(txid)) return;
        indexed.push(actionString);
        actionIndexByTxid.set(txid, indexed.length - 1);
    };
    for (const batch of storedJob?.batches ?? []) {
        for (const txid of [batch.txid, ...(batch.txids ?? [])]) index(txid, batch.actionString);
    }
    const broadcasts = [];
    let signCalls = 0;
    const sdk = {
        config: { network },
        encoder: {
            async getFeeTiers() { return { high: { rate: 2 } }; },
            async getTxBlock() { return { block_height: 1 }; },
            async createTx(request) {
                const psbt = fakePsbt(request);
                requests.set(psbt, request);
                if (request.customOutputs) {
                    return {
                        psbt,
                        outputs: request.customOutputs.map((output, vout) => ({
                            ...output, vout, scriptPubKey: `fake-script-${vout}`,
                        })),
                    };
                }
                return { psbt, encoding: 'OP_RETURN' };
            },
            async broadcastTx(txHex) {
                broadcasts.push(txHex);
                const request = requestFor(txHex);
                if (request.data) {
                    apply(request.data);
                    index(sha256(txHex).toString('hex'), request.data);
                }
            },
        },
        wallet: {
            decomposePsbt(psbt) {
                const request = requestFor(psbt);
                const funding = request.utxos?.[0];
                const outputs = request.customOutputs
                    ? request.customOutputs.map((output, vout) => ({ ...output, vout }))
                    : [
                        { address: null, value: 0, scriptPubKeyHex: '6a00', vout: 0 },
                        { address: request.change, value: 1, vout: 1 },
                    ];
                const value = outputs.reduce((sum, output) => sum + Number(output.value), FAKE_FEE_SATS);
                return {
                    // A batch spends exactly its funding output and pays a data output plus change.
                    inputs: [{
                        value,
                        ...(funding ? { prevTxHash: funding.txid, prevTxIndex: funding.vout } : {}),
                    }],
                    outputs,
                };
            },
        },
        decoder: {
            assertCarrierBinding({ psbt, actionString }) {
                if (requestFor(psbt).data !== actionString) throw new Error('fake carrier mismatch');
            },
        },
        async getTransaction(txid) {
            const actionIndex = actionIndexByTxid.get(txid);
            return {
                tx_hash: txid,
                block_index: 1,
                actions: actionIndex === undefined ? [] : [{ action_index: actionIndex, status: 'valid' }],
            };
        },
        async getAction(actionIndex) {
            const actionString = indexed[actionIndex];
            return {
                action_index: actionIndex,
                action: 'SEND',
                sends: actionRows(actionString ?? '').map((row) => ({
                    destination: row.address, tick: row.tick, amount: row.amount, status: 'valid',
                })),
            };
        },
        async getBalancesBatch(addresses) {
            return Object.fromEntries(addresses.map((address) => [address, {
                balances: { data: [{ tick: storedJob?.proof?.tick ?? 'PROOF', quantity: String(balances.get(address) ?? 0n) }] },
            }]));
        },
    };
    return {
        tick: 'PROOF',
        source: { address: source, publicKey: `02${'11'.repeat(32)}`, addressId: 'proof-source' },
        sdk,
        signer: {
            kind: 'software',
            async signPsbt({ psbtHex }) {
                signCalls += 1;
                return { txHex: psbtHex, txid: sha256(psbtHex).toString('hex') };
            },
        },
        signCalls: () => signCalls,
        broadcasts,
        capacity: { carrier: 'data', maxBytes: 7_500 },
        async prepare({ total: preparedTotal }) { return { senderBefore: preparedTotal }; },
        async finish() {},
    };
}

async function sdkModule() {
    const configured = process.env.XCHAIN_LARGE_MULTISEND_SDK_PATH;
    if (configured) return import(pathToFileURL(path.resolve(configured)).href);
    const candidate = path.resolve(HERE, '../../packages/web/node_modules/xchain-sdk/index.js');
    return import(pathToFileURL(candidate).href);
}

async function remoteBitcoin(args, { host, container }) {
    const command = ['docker', 'exec', container, 'bitcoin-cli',
        '-conf=/etc/bitcoin/bitcoin.conf', '-rpcport=18444', ...args].join(' ');
    const result = await execFileAsync('ssh', [host, command], { timeout: 120_000, encoding: 'utf8' });
    return result.stdout.trim();
}

function shellQuote(value) {
    const text = String(value);
    if (text.includes('\0')) throw new Error('cannot quote a shell argument containing NUL');
    return `'${text.replaceAll("'", `'"'"'`)}'`;
}

function positiveNumber(value, label) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) throw new Error(`${label} must be a positive number`);
    return number;
}

function positiveInteger(value, label) {
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number <= 0) {
        throw new Error(`${label} must be a positive integer`);
    }
    return number;
}

function nonNegativeNumber(value, label) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) throw new Error(`${label} must be a non-negative number`);
    return number;
}

export function buildTestnetTopUpRemoteCommand({
    address,
    amount,
    cli,
    feeRate = process.env.XCHAIN_TESTNET_TOPUP_FEE_RATE || 3,
}) {
    const rate = String(positiveNumber(feeRate, 'XCHAIN_TESTNET_TOPUP_FEE_RATE'));
    const script = [
        'set -eu',
        'address="$1"',
        'amount="$2"',
        'cli="$3"',
        'fee_rate="$4"',
        'chain="$($cli getblockchaininfo | node -e "let s=\'\';process.stdin.on(\'data\',c=>s+=c).on(\'end\',()=>process.stdout.write(JSON.parse(s).chain))")"',
        '[ "$chain" = testnet4 ] || [ "$chain" = test ]',
        'valid="$($cli validateaddress "$address" | node -e "let s=\'\';process.stdin.on(\'data\',c=>s+=c).on(\'end\',()=>process.stdout.write(String(JSON.parse(s).isvalid)))")"',
        '[ "$valid" = true ]',
        '$cli -rpcwallet=testnet-distribution-stash sendtoaddress "$address" "$amount" "" "" false false null unset null "$fee_rate"',
    ].join('; ');
    return ['sh', '-c', script, 'large-multisend-topup', address, amount, cli, rate]
        .map(shellQuote)
        .join(' ');
}

async function guardedTestnetTopUp(address, amount, env = process.env) {
    const host = env.XCHAIN_TESTNET_SSH;
    const cli = env.XCHAIN_TESTNET_BITCOIN_CLI;
    if (!host || !cli) {
        throw new Error('TBTC top-up needs XCHAIN_TESTNET_SSH and XCHAIN_TESTNET_BITCOIN_CLI');
    }
    const command = buildTestnetTopUpRemoteCommand({
        address, amount, cli, feeRate: env.XCHAIN_TESTNET_TOPUP_FEE_RATE || 3,
    });
    await execFileAsync('ssh', [host, command], {
        timeout: 120_000, encoding: 'utf8',
    });
}

export async function waitForEncoderUtxo({
    sdk,
    address,
    expectedTxid,
    label,
    intervalMs = REGTEST_UTXO_INTERVAL_MS,
    timeoutMs = REGTEST_UTXO_TIMEOUT_MS,
    now = Date.now,
    sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}) {
    const deadline = now() + timeoutMs;
    const wanted = String(expectedTxid ?? '').toLowerCase();
    while (true) {
        const response = await sdk.getUTXOs(address);
        const utxos = Array.isArray(response) ? response : [];
        const visible = expectedTxid
            ? utxos.some((utxo) => String(utxo.txid ?? utxo.txId ?? '').toLowerCase() === wanted)
            : utxos.length > 0;
        if (visible) return utxos;
        const remaining = deadline - now();
        if (remaining <= 0) {
            throw new Error(`${label} did not reach the encoder UTXO tracker before timeout`);
        }
        await sleep(Math.min(intervalMs, remaining));
    }
}

export function xchainMintAmount(tokenInfo) {
    const row = Array.isArray(tokenInfo) ? tokenInfo[0] : tokenInfo;
    const value = row?.mints?.max ?? row?.mintMax ?? row?.MAX_MINT;
    try {
        const text = String(value ?? '').trim();
        if (!/^[+-]?\d+(?:\.\d+)?$/.test(text)) throw new TypeError('invalid mint amount');
        const amount = BigInt(text.split('.')[0]);
        return amount > 0n ? amount.toString() : DEFAULT_XCHAIN_MINT_AMOUNT.toString();
    } catch {
        return DEFAULT_XCHAIN_MINT_AMOUNT.toString();
    }
}

function transactionConfirmed(value) {
    const row = value?.data && typeof value.data === 'object' ? value.data : value;
    const height = Number(row?.block_height ?? row?.block_index ?? row?.blockIndex);
    return Number.isSafeInteger(height) && height > 0;
}

async function waitForTransactionConfirmation({
    sdk,
    txid,
    timeoutMs,
    intervalMs = 15_000,
    now = Date.now,
    sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}) {
    if (!txid) throw new Error('cannot keep the transaction chain within 50 without a prior txid');
    const getTxBlock = sdk?.encoder?.getTxBlock;
    const getTransaction = sdk?.getTransaction;
    if (typeof getTxBlock !== 'function' && typeof getTransaction !== 'function') {
        throw new Error('cannot wait for transaction confirmation: the SDK has no inclusion reader');
    }
    const deadline = now() + timeoutMs;
    while (true) {
        let confirmed = false;
        if (typeof getTxBlock === 'function') {
            try { confirmed = transactionConfirmed(await getTxBlock.call(sdk.encoder, txid)); } catch {}
        }
        if (!confirmed && typeof getTransaction === 'function') {
            try { confirmed = transactionConfirmed(await getTransaction.call(sdk, txid, 'tx_hash')); } catch {}
        }
        if (confirmed) return;
        const remaining = deadline - now();
        if (remaining <= 0) throw new Error(`transaction ${txid} did not confirm before timeout`);
        await sleep(Math.min(intervalMs, remaining));
    }
}

function storedBroadcastTransactionCount(storedJob) {
    if (!storedJob) return 0;
    const txids = new Set();
    for (const batch of storedJob.batches ?? []) {
        if (batch.fundingState === 'broadcast' && batch.fundingTxid) txids.add(batch.fundingTxid);
        if (batch.state === 'broadcast') {
            for (const txid of batch.txids ?? [batch.txid]) if (txid) txids.add(txid);
        }
    }
    return txids.size;
}

export async function liveRuntime({ network, storedJob = null }, dependencies = {}) {
    const XChainSDK = dependencies.XChainSDK ?? (await sdkModule()).XChainSDK;
    const env = dependencies.env ?? process.env;
    const id = chainId(network, 'BTC');
    const sdkOptions = { network: id, preflight: false };
    if (network === 'regtest') {
        Object.assign(sdkOptions, {
            explorerUrl: 'localhost', explorerPort: Number(env.XCHAIN_REGTEST_EXPLORER_PORT || 18080),
            encoderUrl: 'localhost', encoderPort: Number(env.XCHAIN_REGTEST_ENCODER_PORT || 3023),
            hubUrl: 'localhost', hubPort: Number(env.XCHAIN_REGTEST_HUB_PORT || 10000),
        });
    }
    const sdk = new XChainSDK(sdkOptions);
    let key;
    if (network === 'testnet') {
        if (typeof dependencies.loadTestnetKey === 'function') {
            key = await dependencies.loadTestnetKey(sdk);
        } else {
            const phrase = (await readFile(path.join(homedir(), '.xchain-release/k51-test-wallet.seed'), 'utf8')).trim();
            const [{ mnemonicToSeedSync }, { HDKey }, wifModule] = await Promise.all([
                import('@scure/bip39'), import('@scure/bip32'), import('wif'),
            ]);
            const seed = mnemonicToSeedSync(phrase);
            const child = HDKey.fromMasterSeed(seed).derive("m/44'/1'/0'/0/0");
            const encode = wifModule.default?.encode ?? wifModule.encode;
            const wif = encode({ version: 0xef, privateKey: Buffer.from(child.privateKey), compressed: true });
            key = sdk.wallet.importWIF(wif);
            key.wif = wif;
            seed.fill(0);
        }
    } else if (storedJob?.proof?.regtestWif) {
        key = sdk.wallet.importWIF(storedJob.proof.regtestWif);
        key.wif = storedJob.proof.regtestWif;
    } else {
        key = sdk.wallet.generateKeyPair();
    }
    const publicKey = key.publicKeyHex ?? key.publicKey;
    const address = sdk.wallet.deriveAddress(publicKey, { type: 'p2wpkh' });
    const tick = `LMP${Date.now().toString(36).toUpperCase()}`;
    const indexTimeoutMs = positiveInteger(
        env.XCHAIN_PROOF_INDEX_TIMEOUT_MS
            || (network === 'regtest' ? REGTEST_INDEX_TIMEOUT_MS : TESTNET_INDEX_TIMEOUT_MS),
        'XCHAIN_PROOF_INDEX_TIMEOUT_MS',
    );
    const regtestRemote = {
        host: env.XCHAIN_REGTEST_SSH || 'localhost',
        container: env.XCHAIN_REGTEST_NODE || 'xchain-node-bitcoin-regtest-node',
    };
    const callRemoteBitcoin = dependencies.remoteBitcoin ?? remoteBitcoin;
    const waitOptions = dependencies.waitForUtxoOptions ?? {};
    const confirmationOptions = dependencies.waitForConfirmationOptions ?? {};
    const mineRegtest = async ({ blocks, expectedTxid, label }) => {
        for (let block = 1; block <= blocks; block += 1) {
            await callRemoteBitcoin(['-generate', '1'], regtestRemote);
            await waitForEncoderUtxo({
                sdk, address, expectedTxid, label: `${label} block ${block}`, ...waitOptions,
            });
        }
    };
    const capacity = sendBatchCapacity({
        chain: defaultRegistry().get(id), signerSupportsEnvelope: true,
    });
    const secret = {
        ...(network === 'regtest' ? { regtestWif: key.wif } : {}),
        unconfirmedTransactions: Number(storedJob?.proof?.unconfirmedTransactions ?? 0)
            + storedBroadcastTransactionCount(storedJob),
        lastUnconfirmedTxid: storedJob?.proof?.lastUnconfirmedTxid ?? null,
    };
    let pendingTransactions = secret.unconfirmedTransactions;
    let lastUnconfirmedTxid = secret.lastUnconfirmedTxid;
    const rememberLastTxid = (value) => {
        const txid = value?.txid ?? value?.tx_hash ?? value?.hash
            ?? value?.revealTxid ?? value?.revealTxHash;
        if (txid) {
            lastUnconfirmedTxid = String(txid);
            secret.lastUnconfirmedTxid = lastUnconfirmedTxid;
        }
    };
    const reserveBroadcasts = async (count, txid) => {
        if (pendingTransactions + count > MAX_UNCONFIRMED_CHAIN_TRANSACTIONS) {
            if (network === 'regtest') {
                await mineRegtest({ blocks: 1, label: 'regtest cluster-limit confirmation' });
            } else {
                await waitForTransactionConfirmation({
                    sdk, txid: lastUnconfirmedTxid, timeoutMs: indexTimeoutMs, ...confirmationOptions,
                });
            }
            pendingTransactions = 0;
        }
        pendingTransactions += count;
        secret.unconfirmedTransactions = pendingTransactions;
        if (txid) rememberLastTxid({ txid });
    };
    const submit = async (action, params) => {
        await reserveBroadcasts(2);
        const result = await sdk.submitAction(
            { action, params },
            { pubkey: publicKey, change: address, utxos: await sdk.getUTXOs(address) },
            { wif: key.wif, waitForIndexer: true, requireValid: true, timeout: indexTimeoutMs },
        );
        rememberLastTxid(result);
        return result;
    };
    const batchTransactionCount = capacity.carrier === 'envelope' ? 2 : 1;
    return {
        tick,
        source: { address, publicKey, addressId: 'proof-source' },
        secret,
        sdk,
        signer: {
            kind: 'software',
            async signPsbt({ psbtHex }) { return sdk.wallet.signPsbt(psbtHex, key.wif); },
        },
        capacity,
        async beforeRun() {
            if (!storedJob) return;
            const signedFunding = new Set((storedJob.batches ?? [])
                .filter((batch) => batch.fundingState === 'signed' && batch.fundingTxid)
                .map((batch) => batch.fundingTxid));
            const signedBatches = (storedJob.batches ?? [])
                .filter((batch) => batch.state === 'signed');
            const count = signedFunding.size + signedBatches.reduce(
                (sum, batch) => sum + Math.max(1, batch.txids?.length ?? batchTransactionCount),
                0,
            );
            if (count > 0) {
                const last = signedBatches.at(-1)?.txids?.at(-1) ?? [...signedFunding].at(-1);
                await reserveBroadcasts(count, last);
            }
        },
        async onProgress(phase, data) {
            if (phase === 'funding-signed') await reserveBroadcasts(1, data?.txid);
            if (phase === 'signed') await reserveBroadcasts(batchTransactionCount, data?.txid);
            if (['funding-broadcast', 'funding-rebroadcast', 'broadcast', 'rebroadcast'].includes(phase)) {
                rememberLastTxid(data);
            }
        },
        async prepare({ total, plan }) {
            if (network === 'regtest') {
                const fundingTxid = await callRemoteBitcoin(['sendtoaddress', address, '10'], regtestRemote);
                await mineRegtest({ blocks: 3, expectedTxid: fundingTxid, label: 'regtest funding output' });
                pendingTransactions = 0;
                secret.unconfirmedTransactions = 0;
                let tokenInfo = null;
                try {
                    if (typeof sdk.getToken === 'function') tokenInfo = await sdk.getToken('XCHAIN');
                } catch {}
                await submit('MINT', {
                    VERSION: '0', TICK: 'XCHAIN', AMOUNT: xchainMintAmount(tokenInfo),
                });
            } else {
                const quote = estimateJobFee(plan, 2);
                const required = BigInt(quote.fundingTotal + quote.fee);
                const available = (await sdk.getUTXOs(address)).reduce((sum, utxo) => (
                    sum + BigInt(utxo.value ?? utxo.satoshis ?? 0)
                ), 0n);
                if (available < required) {
                    const shortfall = Number(required - available) / 1e8;
                    await guardedTestnetTopUp(
                        address, Math.max(shortfall * 1.25, 0.001).toFixed(8), env,
                    );
                    const fundingDeadline = Date.now() + 1_800_000;
                    let funded = false;
                    while (Date.now() < fundingDeadline) {
                        const confirmed = (await sdk.getUTXOs(address)).reduce((sum, utxo) => (
                            sum + BigInt(utxo.value ?? utxo.satoshis ?? 0)
                        ), 0n);
                        if (confirmed >= required) {
                            funded = true;
                            break;
                        }
                        await new Promise((resolve) => setTimeout(resolve, 15_000));
                    }
                    if (!funded) throw new Error('TBTC top-up did not confirm before timeout');
                }
                const balances = await sdk.getBalancesBatch([address], { fresh: true });
                const xchainBalance = Number(tokenQuantity(balances?.[address], 'XCHAIN'));
                if (!Number.isFinite(xchainBalance) || xchainBalance < 1) {
                    let tokenInfo = null;
                    try {
                        if (typeof sdk.getToken === 'function') tokenInfo = await sdk.getToken('XCHAIN');
                    } catch {}
                    await submit('MINT', {
                        VERSION: '0', TICK: 'XCHAIN', AMOUNT: xchainMintAmount(tokenInfo),
                    });
                }
            }
            await submit('ISSUE', {
                VERSION: '0', TICK: tick, DECIMALS: '0', MAX_SUPPLY: total, MINT_SUPPLY: total,
            });
            const deadline = Date.now() + 300_000;
            let senderBefore = '0';
            while (Date.now() < deadline) {
                const response = await sdk.getBalancesBatch([address], { fresh: true });
                senderBefore = tokenQuantity(response?.[address], tick);
                if (BigInt(senderBefore) >= BigInt(total)) return { senderBefore };
                await new Promise((resolve) => setTimeout(resolve, 3_000));
            }
            throw new Error(`issued ${tick} did not reach the sender balance before timeout`);
        },
        async finish() {
            if (network === 'regtest') {
                await mineRegtest({ blocks: 3, label: 'regtest mined output' });
                pendingTransactions = 0;
                secret.unconfirmedTransactions = 0;
            }
        },
    };
}

async function runtimeFor(options) {
    if (process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK === '1') return fakeRuntime(options);
    return liveRuntime(options);
}

export async function generateRecipientRows(options = {}) {
    const count = Number(options.rows ?? 17_000);
    const network = options.network ?? 'regtest';
    const runtime = options.runtime ?? await runtimeFor({ network });
    const rows = [];
    for (let index = 0; index < count; index += 1) {
        let address;
        if (process.env.XCHAIN_LARGE_MULTISEND_FAKE_SDK === '1') {
            address = deterministicP2pkh(`large-proof-recipient-${index}`);
        } else {
            const key = runtime.sdk.wallet.generateKeyPair();
            address = runtime.sdk.wallet.deriveAddress(
                key.publicKeyHex ?? key.publicKey,
                { type: 'p2wpkh' },
            );
        }
        rows.push({ address, amount: amountFor(index) });
    }
    const csv = `address,amount\n${rows.map((row) => `${row.address},${row.amount}`).join('\n')}\n`;
    return { rows, csv };
}

function tokenQuantity(slot, tick) {
    const body = slot?.balances ?? slot;
    const rows = Array.isArray(body) ? body : (body?.data ?? body?.tokens ?? []);
    const row = rows.find((item) => String(item.tick ?? item.asset ?? '').toUpperCase() === tick);
    return String(row?.quantity ?? row?.amount ?? row?.balance ?? '0');
}

function rateLimitDelayMs(error) {
    if (!error || typeof error !== 'object') return null;
    const message = String(error.message ?? '');
    const status = Number(error.status ?? error.statusCode ?? error.response?.status);
    const limited = error.name === 'SDKRateLimitedError'
        || error.code === 'RATE_LIMITED'
        || status === 429
        || /\bHTTP 429\b/i.test(message);
    if (!limited) return null;
    if (error.retryAfterSeconds !== null && error.retryAfterSeconds !== undefined) {
        const seconds = Number(error.retryAfterSeconds);
        if (Number.isFinite(seconds) && seconds >= 0) {
            return (seconds * 1000) + BALANCE_RETRY_PADDING_MS;
        }
    }
    if (error.retryAfterMs !== null && error.retryAfterMs !== undefined) {
        const milliseconds = Number(error.retryAfterMs);
        if (Number.isFinite(milliseconds) && milliseconds >= 0) {
            return milliseconds + BALANCE_RETRY_PADDING_MS;
        }
    }
    const match = /retry after\s+(\d+(?:\.\d+)?)\s*seconds?/i.exec(message);
    if (match) return (Number(match[1]) * 1000) + BALANCE_RETRY_PADDING_MS;
    const headers = error.response?.headers ?? error.headers;
    const header = typeof headers?.get === 'function'
        ? headers.get('retry-after')
        : headers?.['retry-after'] ?? headers?.['Retry-After'];
    if (header !== null && header !== undefined) {
        const seconds = Number(header);
        if (Number.isFinite(seconds) && seconds >= 0) {
            return (seconds * 1000) + BALANCE_RETRY_PADDING_MS;
        }
    }
    return DEFAULT_BALANCE_RETRY_MS;
}

async function getBalanceChunk(sdk, chunk) {
    for (let attempt = 1; attempt <= MAX_BALANCE_READ_ATTEMPTS; attempt += 1) {
        try {
            return await sdk.getBalancesBatch(chunk, { fresh: true });
        } catch (error) {
            const delayMs = rateLimitDelayMs(error);
            if (delayMs === null || attempt === MAX_BALANCE_READ_ATTEMPTS) throw error;
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
    }
    throw new Error('balance chunk retry loop exhausted');
}

async function bulkQuantities(sdk, addresses, tick) {
    if (typeof sdk?.getBalancesBatch !== 'function') {
        throw new Error('the SDK has no bulk balance read; refusing a per-recipient fallback');
    }
    const paceMs = nonNegativeNumber(
        process.env.XCHAIN_PROOF_BALANCE_PACE_MS ?? 0,
        'XCHAIN_PROOF_BALANCE_PACE_MS',
    );
    const quantities = new Map();
    for (let start = 0; start < addresses.length; start += SDK_BATCH_ADDRESS_LIMIT) {
        const chunk = addresses.slice(start, start + SDK_BATCH_ADDRESS_LIMIT);
        const response = await getBalanceChunk(sdk, chunk);
        for (const address of chunk) quantities.set(address, tokenQuantity(response?.[address], tick));
        if (paceMs > 0 && start + SDK_BATCH_ADDRESS_LIMIT < addresses.length) {
            await new Promise((resolve) => setTimeout(resolve, paceMs));
        }
    }
    return quantities;
}

export async function reconcileRecipients(options = {}) {
    const network = options.network ?? 'regtest';
    const tick = String(options.tick ?? 'XCHAIN').toUpperCase();
    const descriptor = defaultRegistry().get(chainId(network, options.chain ?? 'BTC'));
    const csv = options.csv ?? await readFile(options.csvPath, 'utf8');
    const parsed = parseSendCsv(csv, { chain: descriptor, defaultTick: tick, divisibilityByTick: { [tick]: 0 } });
    if (parsed.invalid.length) throw new Error(`CSV has ${parsed.invalid.length} invalid row(s)`);
    const expected = new Map(parsed.rows.map((row) => [row.address, row.amount]));
    if (expected.size !== parsed.rows.length) throw new Error('CSV recipients are not unique');
    const sdk = options.sdk ?? (await runtimeFor({ network })).sdk;
    const senderBefore = String(options.senderBefore ?? sumAmounts(parsed.rows));
    const addresses = [...expected.keys(), options.sender];
    const quantities = await bulkQuantities(sdk, addresses, tick);
    const failures = [];
    let creditedOnce = 0;
    for (const [address, amount] of expected) {
        const actual = quantities.get(address) ?? '0';
        if (actual === amount) creditedOnce += 1;
        else failures.push(`${address}: expected ${amount}, got ${actual}`);
    }
    const total = sumAmounts(parsed.rows);
    const senderAfter = quantities.get(options.sender) ?? '0';
    const senderDebited = BigInt(senderBefore) - BigInt(senderAfter);
    if (senderDebited !== BigInt(total)) {
        failures.push(`sender debit: expected ${total}, got ${senderDebited}`);
    }
    return {
        recipients: parsed.rows.length, creditedOnce, failures, total, senderBefore, senderAfter,
    };
}

function jobReconciler() {
    return async (job) => job.batches.map((batch) => {
        if (batch.state === 'confirmed' || batch.state === 'broadcast') return 'done';
        if (batch.state === 'signed') return 'rebroadcast';
        return null;
    });
}

async function prepareWorker(options) {
    const runtime = await runtimeFor({ network: options.network });
    const generated = await generateRecipientRows({ ...options, runtime });
    await mkdir(path.dirname(options.csv), { recursive: true });
    await writeFile(options.csv, generated.csv, { mode: 0o600 });
    const tick = runtime.tick;
    const descriptor = defaultRegistry().get(chainId(options.network, options.chain));
    const parsed = parseSendCsv(generated.csv, {
        chain: descriptor, defaultTick: tick, divisibilityByTick: { [tick]: 0 },
    });
    if (parsed.invalid.length) throw new Error(`generated CSV has ${parsed.invalid.length} invalid row(s)`);
    const total = sumAmounts(parsed.rows);
    const plan = planBatches({
        rows: parsed.rows, chain: descriptor, from: runtime.source.address, capacity: runtime.capacity,
    });
    const prepared = await runtime.prepare({ total, rows: parsed.rows, plan });
    plan.publicKey = runtime.source.publicKey;
    plan.addressId = runtime.source.addressId;
    plan.proof = {
        tick, total, senderBefore: prepared?.senderBefore ?? total,
        rows: parsed.rows.length, preparePid: process.pid,
        prepareNonce: randomBytes(16).toString('hex'), interruptAfter: options.interruptAfter,
        ...runtime.secret,
    };
    const { jobs, snapshots } = storesFor(options.store);
    const job = await jobs.create(plan);
    let signed = 0;
    await runJob({
        job: { ...plan, ...job }, store: snapshots, reconcile: jobReconciler(),
        estimateFee: (current, rate) => estimateJobFee(current, rate),
        signer: runtime.signer, sdk: runtime.sdk,
        async onProgress(phase, data) {
            await runtime.onProgress?.(phase, data);
            if (phase !== 'signed') return;
            signed += 1;
            if (options.interruptAfter !== null && signed === options.interruptAfter) process.exit(75);
        },
    });
}

export async function resumeWorker(options, dependencies = {}) {
    const started = Date.now();
    const { jobs, snapshots } = storesFor(options.store);
    const listed = await jobs.list();
    if (listed.length !== 1) throw new Error(`resume expected one stored job, found ${listed.length}`);
    const stored = await snapshots.get(listed[0].jobId);
    const signedAtResume = stored.batches.filter((batch) => batch.state === 'signed').length;
    const runtime = await runtimeFor({ network: options.network, storedJob: stored });
    await runtime.beforeRun?.();
    const result = await runJob({
        job: stored, store: snapshots, reconcile: jobReconciler(),
        estimateFee: (current, rate) => estimateJobFee(current, rate),
        signer: runtime.signer, sdk: runtime.sdk,
        onProgress: runtime.onProgress,
    });
    if (result.status !== 'complete') throw new Error(`resumed job ended ${result.status}`);
    await runtime.finish(result.job);
    const csv = await readFile(options.csv, 'utf8');
    const reconcileOptions = {
        network: options.network, chain: options.chain, csv, sdk: runtime.sdk,
        sender: stored.from, senderBefore: stored.proof.senderBefore, tick: stored.proof.tick,
    };
    const reconcile = dependencies.reconcile ?? reconcileRecipients;
    let reconciliation = await reconcile(reconcileOptions);
    const indexTimeoutMs = positiveInteger(
        process.env.XCHAIN_PROOF_INDEX_TIMEOUT_MS
            || (options.network === 'regtest' ? 600_000 : TESTNET_INDEX_TIMEOUT_MS),
        'XCHAIN_PROOF_INDEX_TIMEOUT_MS',
    );
    const intervalMs = options.network === 'regtest' ? 5_000 : 30_000;
    const deadline = Date.now() + indexTimeoutMs;
    while (reconciliation.failures.length && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
        reconciliation = await reconcile(reconcileOptions);
    }
    const finalJob = await snapshots.get(stored.jobId);
    const txids = finalJob.batches.flatMap((batch) => batch.txids ?? []).filter(Boolean);
    const failures = reconciliation.failures;
    const lines = [
        `# Large multi-send proof: ${options.network}`,
        '',
        `rows=${reconciliation.recipients}`,
        `batches=${finalJob.batches.length}`,
        `txids=${txids.join(',')}`,
        `time_to_index_ms=${Date.now() - started}`,
        `prepare_pid=${stored.proof.preparePid}`,
        `resume_pid=${process.pid}`,
        `resume_input=store,csv`,
        `resume_plan_source=job_store`,
        `resume_received_plan=false`,
        `resumed_stored_signed=${signedAtResume}`,
        `resume_sign_calls=${runtime.signCalls?.() ?? 'live'}`,
        `interrupt_after=${stored.proof.interruptAfter ?? 'none'}`,
        ...failures.map((failure) => `FAIL ${failure}`),
        '',
        `large multisend ${options.network}: ${failures.length ? 'FAIL' : 'PASS'}`,
        `recipients=${reconciliation.recipients} credited_once=${reconciliation.creditedOnce}`,
    ];
    await mkdir(path.dirname(options.report), { recursive: true });
    await writeFile(options.report, `${lines.join('\n')}\n`);
    if (failures.length) process.exitCode = 1;
}

function childArgs(options, phase) {
    const args = [SCRIPT,
        '--network', options.network,
        '--chain', options.chain,
        '--report', options.report,
        '--store', options.store,
        '--csv', options.csv,
    ];
    if (phase === 'prepare') {
        args.push('--rows', String(options.rows));
        if (options.interruptAfter !== null) args.push('--interrupt-after', String(options.interruptAfter));
    }
    return args;
}

async function child(options, phase) {
    return new Promise((resolve, reject) => {
        const subprocess = spawn(process.execPath, childArgs(options, phase), {
            cwd: process.cwd(),
            env: { ...process.env, XCHAIN_LARGE_MULTISEND_INTERNAL_PHASE: phase },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let output = '';
        subprocess.stdout.on('data', (chunk) => { output += chunk; });
        subprocess.stderr.on('data', (chunk) => { output += chunk; });
        subprocess.on('error', reject);
        subprocess.on('close', (code, signal) => resolve({ code, signal, output, pid: subprocess.pid }));
    });
}

async function parent(options) {
    const stem = options.report.replace(/\.[^./]+$/, '');
    options.store ||= `${stem}.store.json`;
    options.csv ||= `${stem}.csv`;
    const existing = await loadJson(options.store);
    if (existing.length > 0) {
        throw new Error(`refusing fresh run: --store ${options.store} already holds a job`);
    }
    const first = await child(options, 'prepare');
    const wanted = options.interruptAfter === null ? 0 : 75;
    if (first.code !== wanted) {
        throw new Error(`prepare worker exited ${first.code ?? first.signal}; expected ${wanted}\n${first.output}`);
    }
    const second = await child(options, 'resume');
    if (second.code !== 0) throw new Error(`resume worker exited ${second.code ?? second.signal}\n${second.output}`);
}

export async function main(argv = process.argv.slice(2)) {
    const options = parseArgs(argv);
    const phase = process.env.XCHAIN_LARGE_MULTISEND_INTERNAL_PHASE;
    if (phase === 'prepare') return prepareWorker(options);
    if (phase === 'resume') return resumeWorker(options);
    return parent(options);
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) {
    main().catch((error) => {
        console.error(error?.stack ?? error);
        process.exitCode = 1;
    });
}
