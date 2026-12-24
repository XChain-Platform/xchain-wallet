// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { checkInputLiveness } from '../inputLiveness.js';
import { inclusionOf, utxoListOf } from '../txInclusionProbe.js';

export const RECONCILE_JOB_CHAIN_READ_INCOMPLETE = 'RECONCILE_JOB_CHAIN_READ_INCOMPLETE';

const DEFAULT_READ_TIMEOUT_MS = 5_000;
const ABSENT_STATUSES = new Set(['absent', 'missing', 'not_found', 'not found']);

function requireChainRead(chainRead) {
    if (!chainRead || (typeof chainRead !== 'object' && typeof chainRead !== 'function')) {
        throw new TypeError('reconcileJob: chainRead is required');
    }
}

// The SDK answers "is this in a block" from two services. The encoder's tracker
// knows every transaction in a block, a bare commit included; the explorer knows
// only transactions that carry a decoded action, looked up by `tx_hash`. Neither
// sees a mempool, so a transaction neither places in a block reads unknown here,
// never absent.
function sdkInclusionReader(chainRead) {
    const encoder = chainRead.encoder;
    const reads = [];
    if (typeof encoder?.getTxBlock === 'function') {
        reads.push((txid) => encoder.getTxBlock(txid));
    } else if (typeof chainRead.getTxBlock === 'function') {
        reads.push((txid) => chainRead.getTxBlock(txid));
    }
    if (typeof chainRead.getTransaction === 'function') {
        reads.push((txid) => chainRead.getTransaction(txid, 'tx_hash'));
    }
    if (reads.length === 0) return null;
    return async (txid) => {
        for (const read of reads) {
            let value;
            try {
                value = await read(txid);
            } catch {
                continue;
            }
            if (inclusionOf(value) || reportsMempool(value, txid)) return value;
        }
        return undefined;
    };
}

function transactionReader(chainRead) {
    if (typeof chainRead === 'function') return chainRead;
    for (const name of ['transaction', 'inclusion', 'tx']) {
        if (typeof chainRead[name] === 'function') return chainRead[name].bind(chainRead);
    }
    if (chainRead.transactions && typeof chainRead.transactions === 'object') {
        return async (txid) => chainRead.transactions[txid] ?? null;
    }
    return sdkInclusionReader(chainRead);
}

function utxoReader(chainRead) {
    for (const name of ['utxos', 'getUTXOs', 'getUtxos']) {
        if (typeof chainRead[name] === 'function') return chainRead[name].bind(chainRead);
    }
    if (chainRead.utxosByAddress && typeof chainRead.utxosByAddress === 'object') {
        return async (address) => chainRead.utxosByAddress[address] ?? null;
    }
    return null;
}

function mempoolReader(chainRead) {
    for (const name of ['mempool', 'inMempool', 'hasMempoolTx']) {
        if (typeof chainRead[name] === 'function') return chainRead[name].bind(chainRead);
    }
    return null;
}

// Read the encoder's get_tx_status, where "unknown" is the node's own not-found.
async function nodeStatusOf(chainRead, txid) {
    const encoder = chainRead.encoder;
    const read = typeof encoder?.getTxStatus === 'function'
        ? () => encoder.getTxStatus(txid)
        : () => encoder.rpc('get_tx_status', { txid });
    try {
        const value = await readWithTimeout(read, [], timeoutMs(chainRead));
        const status = String(value?.status ?? '').toLowerCase();
        if (status === 'mempool' || status === 'chain') return 'done';
        return status === 'unknown' ? 'absent' : 'unknown';
    } catch {
        return 'unknown';
    }
}

function reportsMempool(value, txid) {
    if (Array.isArray(value)) {
        const wanted = String(txid).toLowerCase();
        return value.some((row) => {
            const found = row?.txid ?? row?.tx_hash ?? row?.hash;
            return typeof found === 'string' && found.toLowerCase() === wanted;
        });
    }
    if (!value || typeof value !== 'object') return false;
    const data = value.data && typeof value.data === 'object' ? value.data : value;
    const status = String(data.status || '').toLowerCase();
    return data.mempool === true
        || data.inMempool === true
        || status === 'mempool'
        || status === 'unconfirmed';
}

function timeoutMs(chainRead) {
    const value = Number(chainRead?.timeoutMs);
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_READ_TIMEOUT_MS;
}

async function readWithTimeout(read, args, ms) {
    let timer;
    try {
        return await Promise.race([
            Promise.resolve().then(() => read(...args)),
            new Promise((resolve, reject) => {
                timer = setTimeout(() => reject(new Error('chain read timed out')), ms);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

function absenceOf(value) {
    if (value === null) return true;
    if (Array.isArray(value)) return value.length === 0;
    if (!value || typeof value !== 'object') return false;
    const data = value.data && typeof value.data === 'object' && !Array.isArray(value.data)
        ? value.data
        : value;
    const status = String(data.status || '').trim().toLowerCase();
    return ABSENT_STATUSES.has(status) || data.found === false || data.exists === false;
}

function observationOf(value, txid) {
    if (inclusionOf(value) || reportsMempool(value, txid)) return 'done';
    return absenceOf(value) ? 'absent' : 'unknown';
}

// The transaction that carries the action: the reveal once a chunk batch has
// one, since its commit alone delivers nothing.
function carrierTxid(job, batch) {
    const txids = Array.isArray(batch.txids) ? batch.txids : [];
    if (txids.length === 0) return null;
    if (typeof batch.revealTxid === 'string' && txids.includes(batch.revealTxid)) return batch.revealTxid;
    const carrier = batch.carrier ?? job.approvedPlan?.carrier ?? job.carrier;
    return carrier === 'envelope' ? txids.at(-1) : txids[0];
}

function carriesReveal(batch, carrier) {
    return typeof batch.commitTxid === 'string' && batch.commitTxid !== carrier;
}

// Settle a signed batch no block read could place. A reveal is resent only on the
// node's not-found, with its commit found or, if never confirmed, absent as well.
async function signedInclusion(batch, carrier, chainRead, readTransaction) {
    const node = await nodeStatusOf(chainRead, carrier);
    if (node !== 'absent') return node;
    if (!carriesReveal(batch, carrier)) return 'unknown';
    const commitStatus = await nodeStatusOf(chainRead, batch.commitTxid);
    if (commitStatus === 'done') return 'resend';
    if (commitStatus === 'absent') return batch.commitConfirmed ? 'unknown' : 'resend';
    try {
        const commit = await readWithTimeout(
            readTransaction,
            [batch.commitTxid, batch],
            timeoutMs(chainRead),
        );
        return observationOf(commit, batch.commitTxid) === 'done' ? 'resend' : 'unknown';
    } catch {
        return 'unknown';
    }
}

async function inclusionState(job, batch, chainRead) {
    const readTransaction = transactionReader(chainRead);
    const readMempool = mempoolReader(chainRead);
    const carrier = carrierTxid(job, batch);
    if (!readTransaction || !carrier) return 'unknown';
    // Only the carrier decides the verdict, so only the carrier is read.
    const observations = new Map();
    for (const txid of [carrier]) {
        let observation;
        try {
            const transaction = await readWithTimeout(
                readTransaction,
                [txid, batch],
                timeoutMs(chainRead),
            );
            observation = observationOf(transaction, txid);
        } catch {
            observation = 'unknown';
        }
        if (observation === 'absent' && readMempool) {
            try {
                const mempool = await readWithTimeout(
                    readMempool,
                    [txid, batch],
                    timeoutMs(chainRead),
                );
                if (mempool === true || reportsMempool(mempool, txid)) {
                    observation = 'done';
                } else if (mempool !== false && !absenceOf(mempool)) {
                    observation = 'unknown';
                }
            } catch {
                observation = 'unknown';
            }
        }
        observations.set(txid, observation);
    }
    const observed = observations.get(carrier) ?? 'unknown';
    if (observed === 'done' || batch.state !== 'signed') return observed;
    if (observed === 'absent' && !carriesReveal(batch, carrier)) return observed;
    return signedInclusion(batch, carrier, chainRead, readTransaction);
}

async function livenessOf(batch, chainRead) {
    const point = batch.fundingOutpoint;
    const readUtxos = utxoReader(chainRead);
    if (!point || typeof point.txid !== 'string' || !Number.isInteger(point.vout)
        || typeof point.address !== 'string' || !point.address || !readUtxos) {
        return checkInputLiveness({
            inputs: [{
                prevTxHash: point?.txid,
                prevTxIndex: point?.vout,
                address: point?.address ?? null,
            }],
            utxosByAddress: {},
        });
    }
    let response;
    try {
        response = await readWithTimeout(
            readUtxos,
            [point.address, batch],
            timeoutMs(chainRead),
        );
    } catch {
        response = null;
    }
    const utxos = utxoListOf(response);
    return checkInputLiveness({
        inputs: [{ prevTxHash: point.txid, prevTxIndex: point.vout, address: point.address }],
        utxosByAddress: utxos === null ? {} : { [point.address]: utxos },
    });
}

export async function reconcileJob(job, chainRead) {
    if (!job || !Array.isArray(job.batches)) {
        throw new TypeError('reconcileJob: job.batches is required');
    }
    requireChainRead(chainRead);
    const verdicts = [];
    for (const batch of job.batches) {
        if (batch?.state !== 'signed' && batch?.state !== 'broadcast') continue;
        if (typeof batch.signedHex !== 'string' || batch.signedHex.length === 0) {
            throw new TypeError(`reconcileJob: batch ${batch.index} has no stored signed hex`);
        }
        const inclusion = await inclusionState(job, batch, chainRead);
        if (inclusion === 'done') {
            verdicts.push({ index: batch.index, verdict: 'done' });
            continue;
        }
        if (inclusion === 'unknown') {
            verdicts.push({ index: batch.index, verdict: 'unknown' });
            continue;
        }
        if (inclusion === 'resend') {
            verdicts.push({ index: batch.index, verdict: 'rebroadcast' });
            continue;
        }
        const liveness = await livenessOf(batch, chainRead);
        if (liveness.verdict === 'unknown') {
            verdicts.push({ index: batch.index, verdict: 'unknown' });
            continue;
        }
        verdicts.push({
            index: batch.index,
            verdict: liveness.verdict === 'live' ? 'rebroadcast' : 'stop',
        });
    }
    const waitingToRetry = verdicts.some(({ verdict }) => verdict === 'unknown');
    return {
        status: waitingToRetry ? 'waiting-to-retry' : 'ready',
        waitingToRetry,
        batches: verdicts,
        actions: waitingToRetry
            ? []
            : verdicts.filter(({ verdict }) => verdict === 'rebroadcast' || verdict === 'stop'),
    };
}
