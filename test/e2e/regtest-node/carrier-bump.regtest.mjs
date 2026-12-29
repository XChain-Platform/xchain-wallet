// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { execFile, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CHAIN_ID = 'bitcoin-regtest';
const COIN = 'RBTC';
const ALL_CARRIERS = ['OP_RETURN', 'P2SH', 'P2WSH', 'MULTISIGN', 'TAPROOT'];
const TWO_TX = new Set(['P2SH', 'P2WSH', 'TAPROOT']);

const env = process.env;
const SSH_TARGET = env.XC_REGTEST_SSH || '';
const VENUE_LOCK = env.XC_REGTEST_VENUE_LOCK || '';
const NODE_CONTAINER = env.XC_REGTEST_NODE_CONTAINER || 'xchain-node-bitcoin-regtest-node';
const NODE_WALLET = env.XC_REGTEST_NODE_WALLET || 'xchain_regtest_wallet';
const PORT_BASE = Number(env.XC_REGTEST_LOCAL_PORT_BASE || 47000);
const CARRIERS = (env.XC_CARRIERS || ALL_CARRIERS.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
const MODES = (env.XC_MODES ?? 'speedup,cpfp').split(',').map((s) => s.trim()).filter(Boolean);
const COMMIT_BUMP_CARRIERS = (env.XC_COMMIT_BUMP_CARRIER ?? 'P2SH,P2WSH,TAPROOT').split(',').map((s) => s.trim()).filter(Boolean);
const FUNDED_REVEAL_CARRIERS = (env.XC_FUNDED_REVEAL_CARRIERS ?? 'P2SH,P2WSH,TAPROOT').split(',').map((s) => s.trim()).filter(Boolean);
const FUNDED_REVEAL_SATS = Number(env.XC_FUNDED_REVEAL_SATS || 3000);
const REBUILD_SELFTEST = env.XC_REBUILD_SELFTEST === '1';
const ORIGINAL_RATE = Number(env.XC_ORIGINAL_SAT_VB || 1);
const RETRY_RATE = Number(env.XC_RETRY_SAT_VB || 2);
const TARGET_RATE = Number(env.XC_TARGET_SAT_VB || 5);
const FUND_BTC = Number(env.XC_FUND_BTC || 0.01);
const SPARE_COINS = Number(env.XC_SPARE_COINS ?? 1);
const SEND_TICK = env.XC_SEND_TICK || 'XCHAIN';
const RUN_BUDGET_MS = Number(env.XC_RUN_BUDGET_MIN || 25) * 60_000;
const REQUIRE_VALID = env.XC_REQUIRE_VALID !== '0';
const DECODE_BUDGET_MS = Number(env.XC_DECODE_BUDGET_MIN || 8) * 60_000;
const LOCK_WAIT_STEPS = 30;

const REMOTE_PORTS = { explorer: 18080, hub: 10000, encoder: 3023, miner: 3025 };
const LOCAL_PORTS = { explorer: PORT_BASE + 80, hub: PORT_BASE + 100, encoder: PORT_BASE + 23, miner: PORT_BASE + 25 };
const url = (name) => `http://127.0.0.1:${LOCAL_PORTS[name]}`;
const started = Date.now();

const log = (line) => process.stdout.write(`${line}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class StageError extends Error {
    constructor(stage, message) {
        super(message);
        this.stage = stage;
    }
}
class CommitOnlyStop extends Error {}

function guardBudget(label) {
    if (Date.now() - started > RUN_BUDGET_MS) throw new StageError('budget', `run budget spent before ${label}`);
}

async function withTimeout(promise, ms, label) {
    let timer;
    try {
        return await Promise.race([
            promise,
            new Promise((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

function sshRun(command, timeoutMs = 30_000) {
    return new Promise((resolve, reject) => {
        execFile('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', SSH_TARGET, command],
            { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' },
            (err, stdout, stderr) => {
                if (err) reject(new Error(String(stderr || err.message).trim().slice(0, 300)));
                else resolve(stdout.trim());
            });
    });
}

// Allow only node reads, so the wrapper can never mutate the shared node.
const NODE_READS = new Set(['getblockcount', 'getbestblockhash', 'getblock', 'getmempoolentry', 'getrawmempool']);
async function nodeRead(...args) {
    if (!NODE_READS.has(args[0])) throw new Error(`node call ${args[0]} is not a read`);
    if (!args.every((arg) => /^[A-Za-z0-9_]+$/.test(String(arg)))) throw new Error('node call argument is unsafe');
    const out = await sshRun(`docker exec ${NODE_CONTAINER} bitcoin-cli -conf=/etc/bitcoin/bitcoin.conf `
        + `-datadir=/root/.bitcoin/ -rpcwallet=${NODE_WALLET} ${args.join(' ')}`);
    try { return JSON.parse(out); } catch { return out; }
}

async function mempoolEntry(txid) {
    try { return await nodeRead('getmempoolentry', txid); } catch { return null; }
}

// Hold the venue flock through a read fd for exactly the tunnel's lifetime: stdin EOF ends cat and frees it.
function remoteHoldScript() {
    if (!VENUE_LOCK) return 'echo LOCKED; exec timeout 2700 cat >/dev/null';
    return [
        `exec 9<"${VENUE_LOCK}" || exit 66`,
        'i=0',
        `until flock -n 9; do i=$((i+1)); if [ $i -gt ${LOCK_WAIT_STEPS} ]; then echo GAVEUP; exit 75; fi; echo BUSY; sleep 60; done`,
        'echo LOCKED',
        'exec timeout 2700 cat >/dev/null',
    ].join('\n');
}

function openVenue() {
    const forwards = Object.keys(REMOTE_PORTS)
        .flatMap((name) => ['-L', `127.0.0.1:${LOCAL_PORTS[name]}:127.0.0.1:${REMOTE_PORTS[name]}`]);
    const child = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=15',
        '-o', 'ConnectTimeout=15', ...forwards, SSH_TARGET, remoteHoldScript()], { stdio: ['pipe', 'pipe', 'pipe'] });
    const venue = { child, pid: child.pid, exited: false };
    child.on('exit', () => { venue.exited = true; });
    log(`venue: ssh tunnel pid ${venue.pid}`);
    return new Promise((resolve, reject) => {
        let stderr = '';
        const timer = setTimeout(() => reject(Object.assign(new Error('venue lock wait timed out'), { venue })),
            (LOCK_WAIT_STEPS + 2) * 60_000);
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        child.stdout.on('data', (chunk) => {
            for (const line of String(chunk).split('\n').map((s) => s.trim()).filter(Boolean)) {
                if (line === 'BUSY') log('venue: lock busy, waiting one minute');
                if (line === 'GAVEUP') { clearTimeout(timer); reject(Object.assign(new Error('venue lock busy for 30 minutes'), { venue })); }
                if (line === 'LOCKED') { clearTimeout(timer); resolve(venue); }
            }
        });
        child.on('exit', (code) => {
            clearTimeout(timer);
            reject(Object.assign(new Error(`ssh tunnel exited ${code}: ${stderr.trim().slice(0, 300)}`), { venue }));
        });
    });
}

async function closeVenue(venue) {
    if (!venue) return;
    try { venue.child.stdin.end(); } catch { /* already closed */ }
    for (let i = 0; i < 20 && !venue.exited; i += 1) await sleep(250);
    if (!venue.exited && Number.isInteger(venue.pid) && venue.pid > 1) {
        try { process.kill(venue.pid, 'SIGTERM'); } catch { /* already gone */ }
    }
    log(`venue: ssh tunnel pid ${venue.pid} closed`);
}

async function rpc(name, method, params = {}, timeoutMs = 60_000) {
    const res = await fetch(`${url(name)}/`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await res.json();
    if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error).slice(0, 300)}`);
    if (body.result && typeof body.result === 'object' && body.result.error) {
        throw new Error(`${method}: ${String(body.result.error).slice(0, 300)}`);
    }
    return body.result;
}
const miner = (method, params) => rpc('miner', method, params);
const encoderRpc = (method, params) => rpc('encoder', method, params);

async function explorerGet(pathname, timeoutMs = 15_000) {
    const res = await fetch(`${url('explorer')}/${COIN}/api/${pathname}`, { signal: AbortSignal.timeout(timeoutMs) });
    let body = null;
    try { body = await res.json(); } catch { body = null; }
    return { status: res.status, body };
}

async function mineOne() {
    await miner('generate_blocks', { count: 1 });
    const hash = await nodeRead('getbestblockhash');
    return nodeRead('getblock', hash, 1);
}

// Stand in for browser storage, which the envelope commit record needs.
function memoryStorage() {
    const store = new Map();
    return {
        getItem: (key) => (store.has(String(key)) ? store.get(String(key)) : null),
        setItem: (key, value) => { store.set(String(key), String(value)); },
        removeItem: (key) => { store.delete(String(key)); },
        clear: () => store.clear(),
        key: (index) => [...store.keys()][index] ?? null,
        get length() { return store.size; },
    };
}

async function loadWallet() {
    const core = (rel) => import(pathToFileURL(path.join(ROOT, 'packages/core/src', rel)).href);
    const requireWeb = createRequire(path.join(ROOT, 'packages/web/package.json'));
    const { XChainSDK } = requireWeb('xchain-sdk');
    const { Transaction } = requireWeb('bitcoinjs-lib');
    const { defaultRegistry } = await core('registry/index.js');
    const { SDKRegistry } = await core('sdk/SDKRegistry.js');
    const { adaptXChainSDK } = await core('sdk/defaultFactory.js');
    const { submitWithSigner } = await core('sdk/submitWithSigner.js');
    const rbfPlan = await core('flows/rbfPlan.js');
    const replacementBuild = await core('flows/replacementBuild.js');
    const cpfpBuild = await core('flows/cpfpBuild.js');
    const cpfpPlan = await core('flows/cpfpPlan.js');
    if (typeof globalThis.localStorage === 'undefined') globalThis.localStorage = memoryStorage();
    const chainRegistry = defaultRegistry();
    const sdkRegistry = new SDKRegistry({
        chainRegistry,
        sdkFactory: adaptXChainSDK(XChainSDK),
        endpointOverrides: {
            [CHAIN_ID]: { encoderUrl: url('encoder'), explorerUrl: url('explorer'), hubUrl: url('hub') },
        },
    });
    return {
        chainRegistry, sdkRegistry, sdk: sdkRegistry.get(CHAIN_ID), submitWithSigner,
        rbfPlan, replacementBuild, cpfpBuild, cpfpPlan, Transaction,
    };
}

function throwaway(sdk) {
    const kp = sdk.wallet.generateKeyPair();
    return { wif: kp.wif, publicKey: kp.publicKeyHex, address: sdk.wallet.deriveAddress(kp.publicKeyHex, { type: 'p2wpkh' }) };
}

// Sign the way SoftwareSigner does, from a throwaway key held only in memory.
function testSigner(sdk, wallet) {
    return {
        kind: 'software',
        async signPsbt({ psbtHex, signingPaths, reveal, envelopeReveal }) {
            const inputIndices = (signingPaths || []).map((entry) => entry.inputIndex);
            const out = envelopeReveal
                ? sdk.wallet.signEnvelopeRevealPsbt(psbtHex, wallet.wif)
                : (reveal ? sdk.wallet.signRevealPsbt(psbtHex, wallet.wif)
                    : sdk.wallet.signPsbt(psbtHex, wallet.wif, { inputIndices }));
            return { signedPsbtHex: out.psbtHex, txHex: out.txHex, txid: out.txid };
        },
    };
}

// Give each cell address spare confirmed coins for CPFP funding, as a real wallet holds several.
async function fundAll(wallets, spares = new Set()) {
    let sent = 0;
    for (const wallet of wallets) {
        const coins = 1 + (spares.has(wallet) ? SPARE_COINS : 0);
        for (let i = 0; i < coins; i += 1) {
            // Mine every 20 sends, so funding never reaches the node's 25 transaction chain limit.
            if (sent > 0 && sent % 20 === 0) await mineOne();
            await miner('send_funds', { address: wallet.address, amount: FUND_BTC });
            sent += 1;
        }
    }
    await mineOne();
    const deadline = Date.now() + 90_000;
    for (const wallet of wallets) {
        for (;;) {
            const got = await encoderRpc('get_utxos', { address: wallet.address });
            if (Array.isArray(got?.utxos) && got.utxos.length > 0) break;
            if (Date.now() > deadline) throw new Error(`funding never reached ${wallet.address}`);
            await sleep(1_000);
        }
    }
}

function sendAction(ctx) {
    return { action: 'SEND', params: { TICK: SEND_TICK, AMOUNT: '1', DESTINATION: throwaway(ctx.sdk).address } };
}

// Ask for reveal change: a P2WSH reveal carries an own-address output, the other carriers take it as dust.
function revealFunding(wallet, carrier, sats) {
    if (!sats) return {};
    return carrier === 'P2WSH' ? { customOutputs: [{ address: wallet.address, value: sats }] } : { dust: sats };
}

function composeOpts(wallet, carrier, rate, rbf, revealSats = 0) {
    return {
        pubkey: wallet.publicKey,
        sourceAddress: wallet.address,
        change: wallet.address,
        encoding: carrier,
        compressedPubKey: wallet.publicKey,
        feePerKb: Math.round(rate * 1000),
        rbf,
        ...revealFunding(wallet, carrier, revealSats),
    };
}

async function proveCarriers(ctx, wallet) {
    const proven = {};
    for (const carrier of CARRIERS) {
        try {
            const actionString = ctx.sdk.actions.createAction(sendAction(ctx)).actionString;
            const built = await withTimeout(ctx.sdk.encoder.createTx({
                data: actionString, ...composeOpts(wallet, carrier, ORIGINAL_RATE, true),
            }), 60_000, `create_tx ${carrier}`);
            const reservationId = built?.reservation?.id;
            let released = 'no reservation';
            if (reservationId) {
                const out = await encoderRpc('release_inputs', { reservationId });
                released = `released ${JSON.stringify(out).slice(0, 80)}`;
            }
            proven[carrier] = built?.encoding === carrier;
            log(`PROVE ${carrier}: encoder built ${built?.encoding}${built?.revealPsbt ? ' with reveal' : ''}; ${released}`);
        } catch (err) {
            proven[carrier] = false;
            log(`PROVE ${carrier}: refused (${String(err.message).slice(0, 200)})`);
        }
    }
    return proven;
}

async function composeOriginal(ctx, cell) {
    const { sdk, sdkRegistry, chainRegistry } = ctx;
    const captured = {};
    let actionString = null;
    const actionData = sendAction(ctx);
    const attempt = async (rate) => {
        try {
            await ctx.submitWithSigner({
                sdkRegistry, chainId: CHAIN_ID, chainRegistry, actionData,
                encoderOpts: composeOpts(cell.wallet, cell.carrier, rate, cell.mode === 'speedup', cell.revealSats),
                signer: testSigner(sdk, cell.wallet),
                signingPaths: [{ inputIndex: 0, addressId: 'throwaway' }],
                onProgress: (step, info) => { if (step === 'encoding' && info?.actionString) actionString = info.actionString; },
                beforeBroadcast: (txs) => {
                    Object.assign(captured, txs);
                    if (cell.commitOnly) throw new CommitOnlyStop('commit only');
                },
            });
        } catch (err) {
            if (!(err instanceof CommitOnlyStop)) throw err;
            await sdk.encoder.broadcastTx(captured.signed.txHex);
        }
    };
    try {
        await withTimeout(attempt(ORIGINAL_RATE), 120_000, 'compose original');
    } catch (err) {
        if (!/min relay fee|mempool min fee|insufficient fee/i.test(String(err.message))) throw err;
        cell.notes.push(`original at ${ORIGINAL_RATE} sat/vB refused (${String(err.message).slice(0, 120)}); retried at ${RETRY_RATE}`);
        await withTimeout(attempt(RETRY_RATE), 120_000, 'compose original retry');
    }
    if (!captured.signed) throw new Error('submitWithSigner returned without a signed transaction');
    // Keep the unsigned PSBTs the host stores as commitPsbtHex and revealPsbtHex beside the signed bytes.
    return {
        actionString,
        commit: { ...captured.signed, psbtHex: captured.psbtHex },
        reveal: captured.revealSigned ? { ...captured.revealSigned, psbtHex: captured.finalPsbtHex } : null,
    };
}

function signReplacement(ctx, cell, psbtHex, role) {
    const decomposed = ctx.sdk.wallet.decomposePsbt(psbtHex);
    const signingPaths = decomposed.inputs.map((_input, inputIndex) => ({ inputIndex, addressId: 'throwaway' }));
    const isReveal = role === 'reveal';
    return testSigner(ctx.sdk, cell.wallet).signPsbt({
        psbtHex, signingPaths,
        reveal: isReveal && cell.carrier !== 'TAPROOT',
        envelopeReveal: isReveal && cell.carrier === 'TAPROOT',
    });
}

async function speedUp(ctx, cell, target, role) {
    const { sdk, rbfPlan, replacementBuild } = ctx;
    const targetRate = cell.targetRate ?? TARGET_RATE;
    let stage = 'plan';
    try {
        const conflict = sdk.wallet.decomposePsbt(target.psbtHex);
        const transaction = ctx.Transaction.fromHex(target.txHex);
        const prevouts = conflict.inputs.map((input) => ({
            script: Buffer.from(input.scriptPubKeyHex, 'hex'),
            value: Number(input.value),
        }));
        const network = sdk.wallet.getBitcoinNetwork();
        let plan;
        try {
            plan = rbfPlan.planRbfReplacement({
                strategy: 'speedup', conflict, template: conflict,
                sourceAddress: cell.wallet.address, ownAddresses: [cell.wallet.address],
                feeRate: targetRate, transactionBytes: Math.ceil(target.txHex.length / 2),
                transaction, prevouts, network,
            });
        } catch (err) {
            if (!(err instanceof rbfPlan.RbfPlanError)) throw err;
            // Hand over to CPFP the way the host's RBF_UNAVAILABLE answer moves Speed up on to tx.cpfp.
            if (role === 'commit') throw new Error(`planner refused an RBF-signalled commit: ${err.message}`);
            cell.notes.push(`replacement refused (${err.message}); Speed up used CPFP`);
            return { cpfpFallback: true };
        }
        stage = 'recover-action';
        const data = replacementBuild.recoverReplacementActionString({
            carrier: cell.carrier,
            template: conflict,
            templatePsbtHex: target.psbtHex,
            decodeActionStringFromPsbt: (hex) => sdk.decoder.decodeActionStringFromPsbt(hex),
            chainId: CHAIN_ID,
        });
        stage = 'build';
        const encoded = await replacementBuild.buildReplacementPsbt({
            strategy: 'speedup',
            conflictPsbtHex: target.psbtHex,
            templatePsbtHex: target.psbtHex,
            plan,
            network,
            encoder: sdk.encoder,
            encoding: cell.carrier,
        });
        stage = 'final-check';
        const replacement = sdk.wallet.decomposePsbt(encoded.psbt);
        replacementBuild.assertReplacementPsbt({
            replacement,
            plan,
            actionString: data,
            psbtHex: encoded.psbt,
            decodeActionStringFromPsbt: (hex) => sdk.decoder.decodeActionStringFromPsbt(hex),
            network,
        });
        if (role === 'reveal' && TWO_TX.has(cell.carrier)) {
            replacementBuild.assertStoredRevealReplacement({
                carrier: cell.carrier,
                sdk,
                commitPsbtHex: cell.originalTxs.commit.psbtHex,
                commitTxid: cell.originalTxs.commit.txid,
                commitTxHex: cell.originalTxs.commit.txHex,
                originalRevealPsbtHex: target.psbtHex,
                replacementRevealPsbtHex: encoded.psbt,
                ownAddresses: [cell.wallet.address],
                chainId: CHAIN_ID,
                network: sdk.wallet.getBitcoinNetwork(),
                networkName: 'regtest',
            });
        }
        stage = 'sign';
        const signed = await signReplacement(ctx, cell, encoded.psbt, role);
        stage = 'broadcast';
        await sdk.encoder.broadcastTx(signed.txHex);
        stage = 'mempool-swap';
        if (await mempoolEntry(target.txid)) throw new Error('original is still in the mempool');
        const entry = await mempoolEntry(signed.txid);
        if (!entry) throw new Error('replacement is not in the mempool');
        const rate = (Number(entry.fees.base) * 1e8) / Number(entry.vsize);
        cell.notes.push(`replacement ${rate.toFixed(2)} sat/vB over sigop-adjusted ${entry.vsize} vB, change ${plan.replacementOutputs[plan.changeIndex].value} sat`);
        if (rate + 1e-9 < targetRate) throw new Error(`replacement pays ${rate.toFixed(2)} sat/vB, under the ${targetRate} target`);
        return { ...signed, psbtHex: encoded.psbt };
    } catch (err) {
        throw new StageError(`speedup-${role}:${stage}`, String(err.message).slice(0, 240));
    }
}

async function cpfp(ctx, cell, parent) {
    const { sdk, cpfpBuild } = ctx;
    let stage = 'plan';
    try {
        const conflict = sdk.wallet.decomposePsbt(parent.psbtHex);
        const parentTransaction = ctx.cpfpBuild.transactionForSizing(ctx.Transaction.fromHex(parent.txHex));
        const parentPrevouts = conflict.inputs.map((input) => ({
            script: Buffer.from(input.scriptPubKeyHex, 'hex'),
            value: Number(input.value),
        }));
        const response = await sdk.encoder.getUTXOs(cell.wallet.address);
        const listed = Array.isArray(response) ? response : (response?.utxos || []);
        const { commit, reveal } = cell.originalTxs;
        const pendingTxs = [commit, ...(reveal ? [reveal] : [])];
        const excludeOutpoints = ctx.cpfpPlan.pendingSpentOutpoints({
            txHexes: pendingTxs.map((tx) => tx.txHex),
            decomposed: pendingTxs.map((tx) => sdk.wallet.decomposePsbt(tx.psbtHex)),
        });
        const ancestors = reveal && parent.txid === reveal.txid ? [ctx.cpfpPlan.cpfpAncestor({
            txid: commit.txid,
            decomposed: sdk.wallet.decomposePsbt(commit.psbtHex),
            transaction: ctx.cpfpBuild.transactionForSizing(ctx.Transaction.fromHex(commit.txHex)),
        })] : [];
        const free = listed.filter((u) => !excludeOutpoints.includes(`${String(u.txid).toLowerCase()}:${u.vout}`));
        cell.notes.push(`funding listed ${listed.length}, ${free.length} not spent by a pending tx`);
        const plan = ctx.cpfpPlan.planCpfpChild({
            parent: conflict, parentTxid: parent.txid, sourceAddress: cell.wallet.address, ownAddresses: [cell.wallet.address],
            feeRate: TARGET_RATE, network: sdk.wallet.getBitcoinNetwork(),
            fundingUtxos: listed,
            parentTransaction,
            parentPrevouts,
            ancestors,
            excludeOutpoints,
        });
        stage = 'build';
        const encoded = {
            psbt: cpfpBuild.buildCpfpChildPsbt({
                plan,
                network: sdk.wallet.getBitcoinNetwork(),
                parentTxHex: parent.txHex,
            }),
        };
        stage = 'final-check';
        const child = sdk.wallet.decomposePsbt(encoded.psbt);
        cpfpBuild.assertCpfpChildPsbt(child, plan);
        stage = 'sign';
        const signed = await signReplacement(ctx, cell, encoded.psbt, 'child');
        stage = 'broadcast';
        await sdk.encoder.broadcastTx(signed.txHex);
        stage = 'package-rate';
        const entry = await mempoolEntry(signed.txid);
        if (!entry) throw new Error('child is not in the mempool');
        const pkgRate = (Number(entry.fees.ancestor) * 1e8) / Number(entry.ancestorsize);
        cell.notes.push(`package ${pkgRate.toFixed(2)} sat/vB over ${entry.ancestorcount} tx and sigop-adjusted ${entry.ancestorsize} vB`);
        if (pkgRate + 1e-9 < TARGET_RATE) throw new Error(`package pays ${pkgRate.toFixed(2)} sat/vB, under the ${TARGET_RATE} target`);
        return signed;
    } catch (err) {
        throw new StageError(`cpfp:${stage}`, String(err.message).slice(0, 240));
    }
}

async function rebuildReveal(ctx, cell, commit, originalReveal) {
    const { sdk, replacementBuild } = ctx;
    let stage = 'rebind';
    try {
        const psbt = replacementBuild.rebuildRevealPsbt({
            revealPsbtHex: originalReveal.psbtHex,
            replacementCommitTxid: commit.txid,
            replacementCommitTxHex: commit.txHex,
            network: sdk.wallet.getBitcoinNetwork(),
        });
        replacementBuild.assertStoredRevealReplacement({
            carrier: cell.carrier,
            sdk,
            commitPsbtHex: commit.psbtHex,
            commitTxid: commit.txid,
            commitTxHex: commit.txHex,
            originalRevealPsbtHex: originalReveal.psbtHex,
            replacementRevealPsbtHex: psbt,
            ownAddresses: [cell.wallet.address],
            chainId: CHAIN_ID,
            network: sdk.wallet.getBitcoinNetwork(),
            networkName: 'regtest',
        });
        stage = 'sign';
        const signed = await signReplacement(ctx, cell, psbt, 'reveal');
        stage = 'broadcast';
        await sdk.encoder.broadcastTx(signed.txHex);
        return signed;
    } catch (err) {
        throw new StageError(`rebuild-reveal:${stage}`, String(err.message).slice(0, 240));
    }
}

function failCell(cell, err, stage) {
    cell.stage = err instanceof StageError ? err.stage : stage;
    cell.error = String(err.message).slice(0, 240);
}

function revealMoney(ctx, reveal) {
    const { inputs, outputs } = ctx.sdk.wallet.decomposePsbt(reveal.psbtHex);
    const sum = (rows) => rows.reduce((total, row) => total + Number(row.value), 0);
    const change = outputs.filter((output) => output.address);
    return `reveal in ${sum(inputs)}, fee ${sum(inputs) - sum(outputs)}, change ${sum(change)} sat to ${change.map((output) => output.scriptType).join('+') || 'none'}`;
}

async function prepareCell(ctx, cell) {
    guardBudget(`${cell.carrier} ${cell.label}`);
    let stage = 'compose';
    try {
        const original = await composeOriginal(ctx, cell);
        cell.builtAt = Date.now();
        cell.expected = original.actionString;
        cell.originalTxs = original;
        cell.actionTx = original.reveal || original.commit;
        cell.original = cell.commitOnly ? original.commit.txid : cell.actionTx.txid;
        stage = 'pending';
        cell.pendingIds = cell.commitOnly ? [original.commit.txid]
            : [original.commit.txid, ...(original.reveal ? [original.reveal.txid] : [])];
        for (const txid of cell.pendingIds) {
            if (!(await mempoolEntry(txid))) throw new Error(`original ${txid} is not pending in the mempool`);
        }
        const bumped = cell.commitOnly ? original.commit : cell.actionTx;
        const signals = ctx.rbfPlan.signalsReplaceability(ctx.sdk.wallet.decomposePsbt(bumped.psbtHex));
        if (signals !== (cell.mode === 'speedup')) cell.notes.push(`original RBF signal is ${signals} though rbf was ${cell.mode === 'speedup'}`);
        const entry = await mempoolEntry(bumped.txid);
        cell.notes.push(`original ${Math.ceil(bumped.txHex.length / 2)} B raw, ${entry.vsize} vB sigop-adjusted, ${((Number(entry.fees.base) * 1e8) / entry.vsize).toFixed(2)} sat/vB`);
        if (cell.originalTxs.reveal) cell.notes.push(revealMoney(ctx, cell.originalTxs.reveal));
        cell.stage = 'ready';
    } catch (err) {
        failCell(cell, err, stage);
    }
}

async function bumpCell(ctx, cell) {
    guardBudget(`${cell.carrier} ${cell.label} bump`);
    try {
        const { originalTxs: original, actionTx } = cell;
        if (cell.mode === 'cpfp') {
            const child = await cpfp(ctx, cell, actionTx);
            cell.path = 'cpfp';
            cell.confirmed = actionTx.txid;
            cell.expectInBlock = [...cell.pendingIds, child.txid];
        } else if (cell.commitOnly) {
            const newCommit = REBUILD_SELFTEST ? original.commit : await speedUp(ctx, cell, original.commit, 'commit');
            cell.path = REBUILD_SELFTEST ? 'rebuild' : 'replacement';
            const reveal = await rebuildReveal(ctx, cell, newCommit, original.reveal);
            cell.confirmed = reveal.txid;
            cell.expectInBlock = [newCommit.txid, reveal.txid];
        } else {
            const replacement = await speedUp(ctx, cell, actionTx, TWO_TX.has(cell.carrier) ? 'reveal' : 'single');
            cell.path = replacement.cpfpFallback ? 'cpfp-fallback' : 'replacement';
            if (replacement.cpfpFallback) {
                const child = await cpfp(ctx, cell, actionTx);
                cell.viaCpfp = true;
                cell.confirmed = actionTx.txid;
                cell.expectInBlock = [...cell.pendingIds, child.txid];
            } else {
                cell.confirmed = replacement.txid;
                cell.expectInBlock = [...(original.reveal ? [original.commit.txid] : []), replacement.txid];
            }
        }
        cell.stage = 'mine';
        // Fail a Speed up that took another path, since both paths confirm and decode alike.
        if (cell.expectPath && cell.path !== cell.expectPath) {
            throw new StageError('path', `Speed up took ${cell.path} where ${cell.expectPath} was expected`);
        }
    } catch (err) {
        failCell(cell, err, 'bump');
    }
}

function checkBlock(cell, block) {
    const missing = cell.expectInBlock.filter((txid) => !block.tx.includes(txid));
    if (missing.length) {
        cell.stage = 'mine';
        cell.error = `block ${block.height} is missing ${missing.join(',')}`;
    } else if (cell.mode === 'speedup' && !cell.viaCpfp && !(cell.commitOnly && REBUILD_SELFTEST) && block.tx.includes(cell.original)) {
        cell.stage = 'mine';
        cell.error = 'the replaced original was mined';
    } else {
        cell.minedAt = block.height;
        cell.stage = 'decode';
    }
}

function txDataOf(body) {
    const actions = Array.isArray(body?.actions) ? body.actions : (Array.isArray(body?.data) ? body.data : []);
    const first = actions[0] || {};
    return { txData: body?.tx_data ?? first.tx_data ?? first.details?.tx_data ?? null, status: first.status ?? body?.status ?? null };
}

async function readDecodes(cells) {
    const waiting = cells.filter((cell) => cell.stage === 'decode');
    const deadline = Date.now() + DECODE_BUDGET_MS;
    let lastNudge = Date.now();
    while (waiting.some((cell) => cell.txData === undefined) && Date.now() < deadline) {
        for (const cell of waiting.filter((c) => c.txData === undefined)) {
            try {
                const { status, body } = await explorerGet(`transaction/${cell.confirmed}/tx_hash`);
                if (status === 200 && body) {
                    const read = txDataOf(body);
                    if (read.txData && read.status) { cell.txData = read.txData; cell.actionStatus = read.status; }
                }
            } catch { /* still indexing */ }
        }
        if (Date.now() - lastNudge > 20_000) {
            lastNudge = Date.now();
            try {
                const { body } = await explorerGet('status');
                if (Number(body?.decoder_lag_blocks?.[COIN] ?? 0) <= 3) await mineOne();
            } catch { /* venue status is advisory here */ }
        }
        await sleep(3_000);
    }
    for (const cell of waiting) {
        if (cell.txData === undefined) { cell.stage = 'decode:timeout'; cell.error = 'decoder never served the confirmed txid'; continue; }
        cell.equal = cell.txData === cell.expected;
        const valid = !REQUIRE_VALID || cell.actionStatus === 'valid';
        cell.stage = !cell.equal ? 'decode:differs' : (valid ? 'ok' : 'decode:not-valid');
        if (!cell.equal) cell.error = `decoded ${cell.txData} but composed ${cell.expected}`;
        else if (!valid) cell.error = `action indexed as ${cell.actionStatus}`;
    }
}

async function premint(ctx, cells) {
    for (const cell of cells) {
        try {
            const done = await withTimeout(ctx.submitWithSigner({
                sdkRegistry: ctx.sdkRegistry, chainId: CHAIN_ID, chainRegistry: ctx.chainRegistry,
                actionData: { action: 'MINT', params: { TICK: SEND_TICK, AMOUNT: '10' } },
                encoderOpts: composeOpts(cell.wallet, 'OP_RETURN', 2, false),
                signer: testSigner(ctx.sdk, cell.wallet),
                signingPaths: [{ inputIndex: 0, addressId: 'throwaway' }],
            }), 120_000, 'premint');
            cell.mintTxid = done.txid;
        } catch (err) {
            cell.notes.push(`premint refused (${String(err.message).slice(0, 120)})`);
        }
    }
    await mineOne();
    const deadline = Date.now() + 90_000;
    for (const cell of cells.filter((c) => c.mintTxid)) {
        for (;;) {
            const got = await encoderRpc('get_utxos', { address: cell.wallet.address });
            if ((got?.utxos || []).some((u) => u.txid === cell.mintTxid || u.fullTxid === cell.mintTxid)) break;
            if (Date.now() > deadline) throw new Error(`premint change never confirmed for ${cell.wallet.address}`);
            await sleep(1_000);
        }
    }
}

async function readMintStatus(cells) {
    for (const cell of cells.filter((c) => c.mintTxid)) {
        try {
            const { body } = await explorerGet(`transaction/${cell.mintTxid}/tx_hash`);
            cell.notes.push(`premint ${txDataOf(body).status ?? 'unread'}`);
        } catch { cell.notes.push('premint unread'); }
    }
}

function resultLine(cell) {
    const txData = cell.stage === 'ok' ? 'equal' : (cell.txData ? 'differs' : 'unread');
    return `RESULT carrier=${cell.carrier} mode=${cell.label} path=${cell.path || '-'} original=${cell.original || '-'} confirmed=${cell.confirmed || '-'} `
        + `tx_data=${txData} ${cell.stage === 'ok' ? 'PASS' : `FAIL stage=${cell.stage} error="${cell.error || ''}"`}`
        + `${cell.notes.length ? ` notes="${cell.notes.join('; ')}"` : ''}`
        + `${cell.hostCheck ? ` host="${cell.hostCheck}"` : ''}${cell.actionStatus ? ` action_status=${cell.actionStatus}` : ''}`;
}

// Name the path Speed up takes at the default rates: a P2SH reveal's own coins cannot pay a replacement.
function defaultSpeedUpPath(carrier) {
    if (ORIGINAL_RATE !== 1 || TARGET_RATE !== 5) return null;
    return carrier === 'P2SH' ? 'cpfp-fallback' : 'replacement';
}

function planCells(ctx) {
    const cells = [];
    for (const carrier of CARRIERS) {
        for (const mode of MODES) {
            cells.push({ carrier, mode, label: mode, wallet: throwaway(ctx.sdk), notes: [],
                expectPath: mode === 'speedup' ? defaultSpeedUpPath(carrier) : 'cpfp' });
        }
    }
    const twoTx = (carrier) => CARRIERS.includes(carrier) && TWO_TX.has(carrier);
    for (const carrier of FUNDED_REVEAL_CARRIERS.filter(twoTx)) {
        cells.push({ carrier, mode: 'speedup', label: 'speedup-funded', revealSats: FUNDED_REVEAL_SATS, expectPath: 'replacement',
            // Aim above the rate the larger funding starts P2WSH at, so the target sets the fee.
            targetRate: carrier === 'TAPROOT' ? TARGET_RATE : TARGET_RATE * 2,
            wallet: throwaway(ctx.sdk), notes: [] });
    }
    for (const carrier of COMMIT_BUMP_CARRIERS.filter(twoTx)) {
        cells.push({ carrier, mode: 'speedup', label: REBUILD_SELFTEST ? 'rebuild-selftest' : 'speedup-commit', commitOnly: true,
            expectPath: REBUILD_SELFTEST ? 'rebuild' : 'replacement', wallet: throwaway(ctx.sdk), notes: [] });
    }
    return cells;
}

const session = { venue: null, paused: false, released: null };

// Resume mining and close the tunnel exactly once, from the normal path or a signal.
function releaseVenue() {
    session.released ??= (async () => {
        if (session.paused) {
            try { await miner('continue_mining', {}); log('venue: mining resumed'); } catch (err) { log(`venue: continue_mining FAILED ${err.message}`); }
        }
        await closeVenue(session.venue);
    })();
    return session.released;
}

async function main() {
    if (!SSH_TARGET) throw new Error('set XC_REGTEST_SSH to the ssh target of the regtest venue host');
    if (VENUE_LOCK && !/^\/[A-Za-z0-9._/-]+$/.test(VENUE_LOCK)) throw new Error('XC_REGTEST_VENUE_LOCK must be an absolute path');
    if (!/^[A-Za-z0-9._-]+$/.test(NODE_CONTAINER) || !/^[A-Za-z0-9_]+$/.test(NODE_WALLET)) throw new Error('node container or wallet name is unsafe');
    const unknown = CARRIERS.filter((c) => !ALL_CARRIERS.includes(c));
    if (unknown.length) throw new Error(`unknown carrier ${unknown.join(',')}`);

    const ctx = await loadWallet();
    log('wallet: core planners and builders loaded');
    const cells = planCells(ctx);
    process.once('SIGINT', () => { releaseVenue().finally(() => process.exit(130)); });
    process.once('SIGTERM', () => { releaseVenue().finally(() => process.exit(143)); });
    try {
        session.venue = await openVenue().catch((err) => { session.venue = err.venue || null; throw err; });
        log(`venue: ${VENUE_LOCK ? 'lock held' : 'no lock configured'}; tunnel up`);
        const tip = await nodeRead('getblockcount');
        const status = await explorerGet('status');
        log(`venue: node tip ${tip}, explorer tip ${status.body?.chain_tip?.[COIN]}, decoder lag ${status.body?.decoder_lag_blocks?.[COIN]}`);
        session.paused = true;
        await miner('pause_mining', {});
        const minerStatus = await miner('status', {});
        if (minerStatus?.mining_paused !== true) throw new Error('miner did not accept pause_mining');
        const pending = await nodeRead('getrawmempool');
        if (Array.isArray(pending) && pending.length) {
            log(`venue: mempool held ${pending.length} tx before the run; mining one block to clear it`);
            await mineOne();
        }
        const prover = throwaway(ctx.sdk);
        await fundAll([prover, ...cells.map((cell) => cell.wallet)], new Set(cells.map((cell) => cell.wallet)));
        log(`venue: funded ${cells.length + 1} throwaway addresses`);
        if (env.XC_PREMINT !== '0') {
            await premint(ctx, cells);
            log(`venue: preminted ${cells.filter((c) => c.mintTxid).length} of ${cells.length} addresses`);
        }
        const proven = await proveCarriers(ctx, prover);
        for (const cell of cells) {
            if (!proven[cell.carrier]) { cell.stage = 'prove'; cell.error = 'encoder did not build this carrier'; continue; }
            await prepareCell(ctx, cell);
            log(`original: ${cell.carrier} ${cell.label} -> ${cell.stage}${cell.error ? ` (${cell.error})` : ''}`);
        }
        const pendingCells = cells.filter((cell) => cell.stage === 'ready');
        for (const cell of pendingCells) {
            await bumpCell(ctx, cell);
            log(`bump: ${cell.carrier} ${cell.label} -> ${cell.stage}${cell.error ? ` (${cell.error})` : ''}`);
        }
        const block = await mineOne();
        log(`venue: mined block ${block.height} with ${block.tx.length} tx`);
        for (const cell of pendingCells.filter((c) => c.stage === 'mine')) checkBlock(cell, block);
        const left = await nodeRead('getrawmempool');
        if (Array.isArray(left) && left.length) log(`venue: ${left.length} tx still pending after the block`);
        await readDecodes(cells);
        await readMintStatus(cells);
    } finally {
        await releaseVenue();
    }
    for (const cell of cells) log(resultLine(cell));
    const passed = cells.filter((cell) => cell.stage === 'ok').length;
    log(`SUMMARY ${passed} of ${cells.length} cells passed; ${cells.length - passed} failed; `
        + `${Math.round((Date.now() - started) / 1000)} s`);
    return passed === cells.length ? 0 : 1;
}

main().then((code) => { process.exitCode = code; }, (err) => {
    log(`E2E ERROR: ${err.message}`);
    process.exitCode = 2;
});
