// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createPendingTx } from '../../schemas/pendingTx.js';

export const LARGE_MULTI_SEND_JOB_KIND = 'largeMultiSendJob';
export const LARGE_MULTI_SEND_BATCH_STATES = Object.freeze([
    'planned',
    'signed',
    'broadcast',
    'confirmed',
    'stopped',
    'failed',
    'needs-attention',
    'skipped',
]);

const HALTED_STATES = new Set(['stopped', 'failed', 'needs-attention']);
export const STOP_ENDED_BY_OWNER = 'ended-by-owner';

const NEXT_STATES = Object.freeze({
    planned: new Set(['signed', 'stopped', 'failed']),
    signed: new Set(['broadcast', 'confirmed', 'stopped', 'failed']),
    broadcast: new Set(['confirmed', 'stopped', 'failed', 'needs-attention']),
    confirmed: new Set(),
    stopped: new Set(),
    failed: new Set(),
    // Terminal: it never reads complete and is never sent again.
    'needs-attention': new Set(),
    // Terminal: another job makes every payment this batch was planned for.
    skipped: new Set(),
});

const NETWORKS = new Set(['mainnet', 'testnet', 'regtest']);

function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
}

function requireString(value, name) {
    if (typeof value !== 'string' || value.length === 0) {
        throw new TypeError(`largeMultiSend job store: ${name} is required`);
    }
    return value;
}

function storageKey(walletId, jobId) {
    return `large-multi-send:${encodeURIComponent(walletId)}:${encodeURIComponent(jobId)}`;
}

function chainParts(plan) {
    const chainId = requireString(plan?.chain, 'plan.chain');
    const pieces = chainId.match(/^(.*)-(mainnet|testnet|regtest)$/);
    const network = NETWORKS.has(plan.network) ? plan.network : pieces?.[2] ?? 'mainnet';
    const chain = pieces?.[1] || chainId;
    return { chain, network };
}

function normalizeTxids(txids, fallback = []) {
    const values = txids === undefined ? fallback : txids;
    if (!Array.isArray(values)) throw new TypeError('largeMultiSend job store: txids must be an array');
    const normalized = values.map((txid) => requireString(txid, 'txid'));
    return [...new Set(normalized)];
}

function normalizeOutpoint(outpoint) {
    if (outpoint === null || outpoint === undefined) return null;
    if (!outpoint || typeof outpoint !== 'object') {
        throw new TypeError('largeMultiSend job store: fundingOutpoint must be an object');
    }
    const txid = requireString(outpoint.txid, 'fundingOutpoint.txid');
    const vout = Number(outpoint.vout);
    if (!Number.isInteger(vout) || vout < 0) {
        throw new TypeError('largeMultiSend job store: fundingOutpoint.vout must be a non-negative integer');
    }
    const address = outpoint.address == null ? null : requireString(outpoint.address, 'fundingOutpoint.address');
    return { txid, vout, address };
}

/**
 * Report whether a stored job still holds every batch its approved plan has.
 *
 * @param {object} job
 * @returns {boolean}
 */
export function hasIntactBatches(job) {
    const batches = job?.batches;
    if (!Array.isArray(batches) || batches.length === 0) return false;
    const planned = job.approvedPlan?.batches;
    if (Array.isArray(planned) && planned.length !== batches.length) return false;
    const readable = batches.every((batch) => Number.isInteger(batch?.index) && batch.index >= 0
        && typeof batch.actionString === 'string' && batch.actionString.length > 0
        && LARGE_MULTI_SEND_BATCH_STATES.includes(batch.state));
    return readable && new Set(batches.map((batch) => batch.index)).size === batches.length;
}

/**
 * Report whether the indexer answered for a confirmed batch. Older versions
 * stored a mined batch as confirmed before they asked.
 *
 * @param {object} batch
 * @returns {boolean}
 */
export function hasIndexerVerdict(batch) {
    return batch?.state === 'confirmed'
        && Number.isSafeInteger(batch.indexerCarrierBlock) && batch.indexerCarrierBlock >= 0;
}

/**
 * Report whether a stored job holds the fee rate its owner chose.
 *
 * @param {object} job
 * @returns {boolean}
 */
export function hasFeeRate(job) {
    const feeRate = Number(job?.feeRate);
    return Number.isFinite(feeRate) && feeRate > 0;
}

/**
 * Report whether a chunk batch has no signed reveal yet: its commit alone pays nobody.
 *
 * @param {object} batch
 * @returns {boolean}
 */
export function isUnrevealedChunk(batch) {
    const encoding = String(batch?.encoding || '').toUpperCase();
    return (encoding === 'P2SH' || encoding === 'P2WSH') && !batch.revealTxHex;
}

/**
 * Report whether a stored job may still send something.
 *
 * @param {object} job
 * @returns {boolean}
 */
export function canStillRun(job) {
    return hasIntactBatches(job) && !job.endedAt
        && !job.batches.some((batch) => HALTED_STATES.has(batch.state));
}

// Whether a batch still needs the coin set aside for it.
function needsItsCoin(batch) {
    return (batch.state === 'planned' || batch.state === 'signed' || batch.state === 'broadcast')
        && batch.commitConfirmed !== true && !Number.isSafeInteger(batch.indexerCarrierBlock);
}

/**
 * List the coins a job still plans to use: the ones set aside for its unfinished
 * batches and the ones that pay for setting them aside.
 *
 * @param {object} job
 * @param {(txHex: string) => Array<{txid: string, vout: number}>} outpointsOfRawTx
 * @param {{ exceptTxid?: string }} [options]  leaves out what this transaction of the job itself spends
 * @returns {Array<{txid: string, vout: number, address: string|null}>}
 */
export function setAsideCoins(job, outpointsOfRawTx = () => [], { exceptTxid = '' } = {}) {
    if (!canStillRun(job)) return [];
    const from = job.executionSource?.address ?? job.from ?? job.approvedPlan?.from;
    const source = typeof from === 'string' ? from : from?.address ?? null;
    const except = String(exceptTxid || '').toLowerCase();
    const isExcept = (txid) => except !== '' && String(txid ?? '').toLowerCase() === except;
    const coins = new Map();
    // Batches funded together share one funding transaction, so read it once.
    const fundings = new Map();
    const add = (point) => {
        const txid = typeof point?.txid === 'string' ? point.txid.toLowerCase() : '';
        const vout = Number(point?.vout);
        if (!txid || !Number.isInteger(vout) || vout < 0) return;
        coins.set(`${txid}:${vout}`, { txid, vout, address: point.address ?? source });
    };
    for (const batch of job.batches) {
        if (!needsItsCoin(batch)) continue;
        if (typeof batch.fundingTxHex === 'string' && batch.fundingTxHex && !isExcept(batch.fundingTxid)) {
            if (!fundings.has(batch.fundingTxHex)) {
                fundings.set(batch.fundingTxHex, outpointsOfRawTx(batch.fundingTxHex));
            }
            for (const input of fundings.get(batch.fundingTxHex)) add({ ...input, address: source });
        }
        const own = [batch.commitTxid, batch.txid, ...(Array.isArray(batch.txids) ? batch.txids : [])];
        if (batch.fundingOutpoint && !own.some(isExcept)) add(batch.fundingOutpoint);
    }
    return [...coins.values()];
}

/**
 * End a job for good. A batch that is already out stays as it is; every other
 * one, also a sent one the network no longer has, stops, so nothing more is sent
 * and its coin is free again.
 *
 * @param {object} job
 * @param {string} endedAt
 * @returns {object}
 */
export function endedJob(job, endedAt) {
    return {
        ...job,
        endedAt,
        batches: job.batches.map((batch) => {
            const out = (batch.state === 'confirmed' || (batch.state === 'broadcast' && !batch.absentTxid))
                && !isUnrevealedChunk(batch);
            return out || batch.state === 'skipped' || HALTED_STATES.has(batch.state)
                ? batch
                : { ...batch, state: 'stopped', stopReason: STOP_ENDED_BY_OWNER };
        }),
    };
}

function initialJob(walletId, plan) {
    requireString(plan?.jobId, 'plan.jobId');
    if (!Array.isArray(plan.batches) || plan.batches.length === 0) {
        throw new TypeError('largeMultiSend job store: plan.batches must be a non-empty array');
    }
    const indexes = new Set();
    const batches = plan.batches.map((plannedBatch, position) => {
        const index = plannedBatch?.index ?? position;
        if (!Number.isInteger(index) || index < 0 || indexes.has(index)) {
            throw new TypeError('largeMultiSend job store: batch indexes must be unique non-negative integers');
        }
        indexes.add(index);
        return {
            ...clone(plannedBatch),
            index,
            state: 'planned',
            signedHex: null,
            txids: [],
            fundingOutpoint: null,
            stoppedReason: null,
        };
    });
    return {
        walletId,
        jobId: plan.jobId,
        approvedPlan: clone(plan),
        batches,
    };
}

function pendingRecord(walletId, plan, job, now) {
    const { chain, network } = chainParts(plan);
    return {
        ...createPendingTx({
            chain,
            network,
            fromAddress: requireString(plan.from, 'plan.from'),
            toAddress: null,
            action: 'LARGE_MULTI_SEND',
            actionSummary: '',
            psbtHex: '',
            params: { [LARGE_MULTI_SEND_JOB_KIND]: job },
        }),
        id: storageKey(walletId, plan.jobId),
        createdAt: now(),
    };
}

function jobFromRecord(record, walletId, jobId) {
    const job = record?.params?.[LARGE_MULTI_SEND_JOB_KIND];
    if (!job || job.walletId !== walletId || job.jobId !== jobId) return null;
    return clone(job);
}

function findBatch(job, batchIndex) {
    if (!Number.isInteger(batchIndex) || batchIndex < 0) {
        throw new TypeError('largeMultiSend job store: batchIndex must be a non-negative integer');
    }
    const position = job.batches.findIndex((batch) => batch.index === batchIndex);
    if (position < 0) throw new Error(`largeMultiSend job store: no batch ${batchIndex}`);
    return position;
}

function transitionBatch(job, batchIndex, state, patch) {
    if (!LARGE_MULTI_SEND_BATCH_STATES.includes(state)) {
        throw new TypeError(`largeMultiSend job store: invalid batch state "${state}"`);
    }
    const position = findBatch(job, batchIndex);
    const current = job.batches[position];
    if (!NEXT_STATES[current.state]?.has(state)) {
        throw new Error(`largeMultiSend job store: cannot transition ${current.state} to ${state}`);
    }
    const next = { ...current, ...clone(patch), state };
    if (state !== 'planned' && next.fundingOutpoint === undefined) next.fundingOutpoint = null;
    if (state === 'signed' || state === 'broadcast' || state === 'confirmed') {
        requireString(next.signedHex, 'signedHex');
        if (!next.fundingOutpoint) {
            throw new TypeError('largeMultiSend job store: signed batches require a fundingOutpoint');
        }
    }
    if (state === 'broadcast' && next.txids.length === 0) {
        throw new TypeError('largeMultiSend job store: broadcast batches require at least one txid');
    }
    const batches = [...job.batches];
    batches[position] = next;
    return { ...job, batches };
}

export class LargeMultiSendJobStore {
    constructor({ vault, walletId, now = () => new Date().toISOString() } = {}) {
        if (!vault?.pendingTxs) throw new TypeError('largeMultiSend job store: vault.pendingTxs is required');
        this.collection = vault.pendingTxs;
        this.walletId = requireString(walletId, 'walletId');
        this.now = now;
    }

    // Write the plan and the choices made with it as one record.
    async create(plan, choices = {}) {
        const job = { ...initialJob(this.walletId, plan), ...clone(choices) };
        const id = storageKey(this.walletId, job.jobId);
        const existing = await this.collection.get(id);
        if (existing) {
            const stored = jobFromRecord(existing, this.walletId, job.jobId);
            if (!stored || JSON.stringify(stored.approvedPlan) !== JSON.stringify(job.approvedPlan)) {
                throw new Error(`largeMultiSend job store: jobId "${job.jobId}" already has a different plan`);
            }
            return stored;
        }
        await this.collection.put(pendingRecord(this.walletId, plan, job, this.now));
        return clone(job);
    }

    async get(jobId) {
        requireString(jobId, 'jobId');
        const record = await this.collection.get(storageKey(this.walletId, jobId));
        return jobFromRecord(record, this.walletId, jobId);
    }

    async remove(jobId) {
        requireString(jobId, 'jobId');
        await this.collection.delete(storageKey(this.walletId, jobId));
    }

    async list() {
        const records = await this.collection.list();
        return records
            .map((record) => record?.params?.[LARGE_MULTI_SEND_JOB_KIND])
            .filter((job) => job?.walletId === this.walletId)
            .map(clone);
    }

    async transition(jobId, batchIndex, state, patch = {}) {
        requireString(jobId, 'jobId');
        const id = storageKey(this.walletId, jobId);
        let result = null;
        if (typeof this.collection.update === 'function') {
            const written = await this.collection.update(id, (record) => {
                const job = jobFromRecord(record, this.walletId, jobId);
                if (!job) return null;
                result = transitionBatch(job, batchIndex, state, patch);
                return {
                    ...record,
                    params: { ...record.params, [LARGE_MULTI_SEND_JOB_KIND]: result },
                };
            });
            if (!written || !result) throw new Error(`largeMultiSend job store: no job "${jobId}"`);
            return clone(result);
        }
        const record = await this.collection.get(id);
        const job = jobFromRecord(record, this.walletId, jobId);
        if (!job) throw new Error(`largeMultiSend job store: no job "${jobId}"`);
        result = transitionBatch(job, batchIndex, state, patch);
        await this.collection.put({
            ...record,
            params: { ...record.params, [LARGE_MULTI_SEND_JOB_KIND]: result },
        });
        return clone(result);
    }

    setFundingOutpoint(jobId, batchIndex, fundingOutpoint) {
        return this.updateJob(jobId, (job) => {
            const position = findBatch(job, batchIndex);
            const batches = [...job.batches];
            batches[position] = { ...batches[position], fundingOutpoint: normalizeOutpoint(fundingOutpoint) };
            return { ...job, batches };
        });
    }

    // Keep a rate that is already stored: it is the one the job runs at.
    async setFeeRate(jobId, feeRate) {
        if (!hasFeeRate({ feeRate })) {
            throw new TypeError('largeMultiSend job store: feeRate must be positive');
        }
        return this.updateJob(jobId, (job) => (
            hasFeeRate(job) ? job : { ...job, feeRate: Number(feeRate) }
        ));
    }

    async updateJob(jobId, change) {
        requireString(jobId, 'jobId');
        const id = storageKey(this.walletId, jobId);
        let result = null;
        const update = (record) => {
            const job = jobFromRecord(record, this.walletId, jobId);
            if (!job) return null;
            result = change(job);
            return { ...record, params: { ...record.params, [LARGE_MULTI_SEND_JOB_KIND]: result } };
        };
        if (typeof this.collection.update === 'function') {
            const written = await this.collection.update(id, update);
            if (!written || !result) throw new Error(`largeMultiSend job store: no job "${jobId}"`);
        } else {
            const record = await this.collection.get(id);
            const nextRecord = update(record);
            if (!nextRecord) throw new Error(`largeMultiSend job store: no job "${jobId}"`);
            await this.collection.put(nextRecord);
        }
        return clone(result);
    }

    markSigned(jobId, batchIndex, { signedHex, txids = [], fundingOutpoint } = {}) {
        return this.transition(jobId, batchIndex, 'signed', {
            signedHex: requireString(signedHex, 'signedHex'),
            txids: normalizeTxids(txids),
            ...(fundingOutpoint === undefined ? {} : { fundingOutpoint: normalizeOutpoint(fundingOutpoint) }),
        });
    }

    markBroadcast(jobId, batchIndex, { txids } = {}) {
        return this.transition(jobId, batchIndex, 'broadcast', {
            ...(txids === undefined ? {} : { txids: normalizeTxids(txids) }),
        });
    }

    markConfirmed(jobId, batchIndex, { txids } = {}) {
        return this.transition(jobId, batchIndex, 'confirmed', {
            ...(txids === undefined ? {} : { txids: normalizeTxids(txids) }),
        });
    }

    // The indexer refused the mined SEND (its status string is the reason),
    // or a stored batch carries more legs than one SEND may.
    markFailed(jobId, batchIndex, reason) {
        return this.transition(jobId, batchIndex, 'failed', {
            failedReason: reason == null ? null : String(reason),
        });
    }

    // The carrier was mined but the indexer gave no verdict in time.
    markNeedsAttention(jobId, batchIndex, reason) {
        return this.transition(jobId, batchIndex, 'needs-attention', {
            attentionReason: reason == null ? null : String(reason),
        });
    }

    markStopped(jobId, batchIndex, reason) {
        return this.transition(jobId, batchIndex, 'stopped', {
            stoppedReason: reason == null ? null : String(reason),
        });
    }
}

export function createJobStore(options) {
    return new LargeMultiSendJobStore(options);
}
