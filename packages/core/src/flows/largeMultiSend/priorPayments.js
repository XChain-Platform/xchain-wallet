// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const SENT_STATES = new Set(['broadcast', 'confirmed']);
const TERMINAL_AFTER_SEND_STATES = new Set(['failed', 'needs-attention', 'stopped']);

function text(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function networkOf(value) {
    const chain = text(typeof value === 'string' ? value : value?.chain ?? value?.id);
    if (['mainnet', 'testnet', 'regtest'].includes(chain)) return chain;
    return chain.match(/-(mainnet|testnet|regtest)$/)?.[1] || text(value?.network) || 'mainnet';
}

function sourceOf(job) {
    const source = job?.executionSource?.address ?? job?.from ?? job?.approvedPlan?.from;
    return text(typeof source === 'string' ? source : source?.address);
}

function wasSent(batch) {
    if (SENT_STATES.has(batch?.state)) return true;
    if (!TERMINAL_AFTER_SEND_STATES.has(batch?.state)) return false;
    return text(batch?.txid) !== '' || (Array.isArray(batch?.txids) && batch.txids.length > 0);
}

function actionRows(batch) {
    const fields = text(batch?.actionString).split('|');
    if (fields[0] !== 'SEND') return [];
    const count = Number(batch?.rowCount);
    if (!Number.isSafeInteger(count) || count <= 0) return [];
    const rows = [];
    const version = fields[1];
    for (let index = 0; index < count; index += 1) {
        let tick;
        let amount;
        let address;
        if (version === '0') {
            if (index > 0) break;
            [tick, amount, address] = fields.slice(2, 5);
        } else if (version === '1') {
            tick = fields[2];
            amount = fields[3 + index * 2];
            address = fields[4 + index * 2];
        } else if (version === '2') {
            tick = fields[2 + index * 3];
            amount = fields[3 + index * 3];
            address = fields[4 + index * 3];
        } else if (version === '3') {
            tick = fields[2 + index * 4];
            amount = fields[3 + index * 4];
            address = fields[4 + index * 4];
        } else {
            break;
        }
        const row = { tick: text(tick), amount: text(amount), address: text(address) };
        if (row.tick && row.amount && row.address) rows.push(row);
    }
    return rows;
}

function exactKey(address, amount) {
    return JSON.stringify([address, amount]);
}

function addJob(index, key, jobId) {
    let jobs = index.get(key);
    if (!jobs) {
        jobs = new Set();
        index.set(key, jobs);
    }
    jobs.add(jobId);
}

/**
 * Find recipients in a proposed list that a locally stored job already sent.
 *
 * @param {any[]} jobs
 * @param {{network: string, sourceAddress: string, token: string,
 *   rows: Array<{address?: string, to?: string, amount: string, tick?: string}>}} args
 * @returns {{overlapCount: number, priorJobIds: string[], alreadyPaidCount: number}}
 */
export function findPriorPayments(jobs, {
    network, sourceAddress, token, rows,
} = {}) {
    const wantedNetwork = networkOf(network);
    const wantedSource = text(sourceAddress);
    const wantedToken = text(token);
    const byAddress = new Map();
    const byExactPayment = new Map();

    for (const job of Array.isArray(jobs) ? jobs : []) {
        const jobId = text(job?.jobId);
        const plan = job?.approvedPlan ?? job;
        if (!jobId || networkOf(plan) !== wantedNetwork || sourceOf(job) !== wantedSource) continue;
        for (const batch of Array.isArray(job?.batches) ? job.batches : []) {
            if (!wasSent(batch)) continue;
            for (const row of actionRows(batch)) {
                if (row.tick !== wantedToken) continue;
                addJob(byAddress, row.address, jobId);
                addJob(byExactPayment, exactKey(row.address, row.amount), jobId);
            }
        }
    }

    let overlapCount = 0;
    let alreadyPaidCount = 0;
    const priorJobIds = new Set();
    for (const candidate of Array.isArray(rows) ? rows : []) {
        const address = text(candidate?.address ?? candidate?.to);
        const amount = text(candidate?.amount);
        if (!address || !amount) continue;
        const addressJobs = byAddress.get(address);
        if (addressJobs) {
            overlapCount += 1;
            for (const jobId of addressJobs) priorJobIds.add(jobId);
        }
        const exactJobs = byExactPayment.get(exactKey(address, amount));
        if (exactJobs) {
            alreadyPaidCount += 1;
            for (const jobId of exactJobs) priorJobIds.add(jobId);
        }
    }

    return { overlapCount, priorJobIds: [...priorJobIds], alreadyPaidCount };
}
