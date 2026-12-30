// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Who a job has paid and who it has not, in the groups its page shows.

import {
    canStillRun, hasIndexerVerdict, isUnrevealedChunk, LARGE_MULTI_SEND_JOB_KIND, STOP_ENDED_BY_OWNER,
} from './jobStore.js';
import { sendLegsOf } from './planBatches.js';
import {
    awaitsReplacement, findPriorPayments, holdsSignedBytes, isLeftToPay, paymentsLeft, paymentTxid,
} from './priorPayments.js';
import { STOP_SET_ASIDE_COIN_TAKEN } from './runJob.js';

// The stops that prove a batch sent nothing more.
const CLEAN_STOPS = [STOP_ENDED_BY_OWNER, STOP_SET_ASIDE_COIN_TAKEN];

/**
 * Whether a job is over although some of its payments were never made: its owner
 * ended it, or another transaction took its coin.
 *
 * @param {object} job
 * @returns {boolean}
 */
export function isOver(job) {
    return Boolean(job.endedAt) || job.batches.some((batch) => batch.stopReason === STOP_SET_ASIDE_COIN_TAKEN);
}

// Read a job that is over as it was before, so the payments it never made can
// still be listed.
function beforeItsEnd(job) {
    if (!Array.isArray(job.batches) || !isOver(job)) return job;
    const { endedAt, ...open } = job;
    return {
        ...open,
        batches: job.batches.map((batch) => (CLEAN_STOPS.includes(batch?.stopReason)
            ? { ...batch, state: 'planned' }
            : batch)),
    };
}

/**
 * Give the stored records with one job as it was before its end, so what other
 * sends paid of it can still be found.
 *
 * @param {object[]} records  every pending record in the vault
 * @param {string} recordId
 * @returns {object[]}
 */
export function recordsBeforeItsEnd(records, recordId) {
    return records.map((record) => {
        const job = record?.id === recordId ? record.params?.[LARGE_MULTI_SEND_JOB_KIND] : null;
        return job ? { ...record, params: { ...record.params, [LARGE_MULTI_SEND_JOB_KIND]: beforeItsEnd(job) } } : record;
    });
}

/**
 * List the payments a job that is over sent without learning how they ended.
 *
 * @param {object} job
 * @returns {{ txid: string, legs: number }[]}
 */
export function unsettledPayments(job) {
    if (!isOver(job) || !Array.isArray(job.batches)) return [];
    return job.batches
        .filter((batch) => paymentTxid(batch) && !isUnrevealedChunk(batch) && !hasIndexerVerdict(batch))
        .map((batch) => ({ txid: paymentTxid(batch), legs: sendLegsOf(batch.actionString)?.length ?? 0 }))
        .filter(({ legs }) => legs > 0);
}

/**
 * Group the payments of a stored job by what is known about them. With the ones
 * it leaves out, the groups add up to the list its owner approved.
 *
 * `own` holds what this job sent, `paid` what other sends sent, and `coming` what
 * a running job has yet to send. `unpaid` holds only people who are safe to pay
 * from a new list. When the job cannot go on, a payment it signed is `unclear`
 * until the network shows it paid, since nothing sends it again.
 *
 * @param {object[]} records  every pending record in the vault
 * @param {string} recordId
 * @param {object} [options]  goesOn: the job itself can still pay the others; the
 *   rest is what findPriorPayments takes
 * @returns {{ found: object|null, groups: { own: object[], paid: object[], coming: object[],
 *   unclear: object[], unpaid: object[] }|null }}
 */
export function peopleLeft(records, recordId, { goesOn = true, ...comparison } = {}) {
    const { proofOf = () => null } = comparison;
    const all = recordsBeforeItsEnd(records, recordId);
    const record = all.find((entry) => entry?.id === recordId);
    const job = record?.params?.[LARGE_MULTI_SEND_JOB_KIND];
    if (!job || !canStillRun(job)) return { found: null, groups: null };
    const found = findPriorPayments(all, recordId, comparison);
    const rows = found ? found.rows : paymentsLeft(record, comparison);
    if (!rows || (found && rows.length === 0)) return { found, groups: null };
    const willGoOn = goesOn && found?.canSplit !== false;
    const isOwn = (batch) => hasIndexerVerdict(batch) || proofOf(paymentTxid(batch)) === 'paid';
    // What a signed batch says about its rows when nothing sends it again.
    const signed = new Map(willGoOn ? [] : job.batches
        .filter((batch) => awaitsReplacement(batch) || (holdsSignedBytes(batch) && !isUnrevealedChunk(batch)))
        .map((batch) => [batch.index, isOwn(batch) ? 'own' : 'unclear']));
    const groups = { own: [], paid: [], coming: [], unclear: [], unpaid: [] };
    for (const batch of job.batches) {
        if (batch.state === 'skipped' || isLeftToPay(batch)) continue;
        groups[willGoOn || isOwn(batch) ? 'own' : 'unclear'].push(...sendLegsOf(batch.actionString) ?? []);
    }
    for (const row of rows) {
        const own = signed.get(row.index);
        const answer = own === 'own' ? own : row.answer ?? own ?? 'unpaid';
        groups[answer === 'paid' && row.coming ? 'coming' : answer].push(row.leg);
    }
    return { found, groups };
}

/**
 * Count the payments left out of a job since its owner approved it.
 *
 * @param {object} job
 * @returns {number}
 */
export function leftOutCount(job) {
    const planned = new Map((job.approvedPlan?.batches ?? []).map((batch) => [batch.index, batch.rowCount]));
    return job.batches.reduce((sum, batch) => {
        const kept = batch.state === 'skipped' ? 0 : batch.rowCount;
        const left = planned.get(batch.index) - kept;
        return left > 0 ? sum + left : sum;
    }, 0);
}

/**
 * List the payments left out of a job since its owner approved it.
 *
 * @param {object} job
 * @returns {Array<{ address: string, tick: string, amount: string }>}
 */
export function peopleLeftOut(job) {
    const planned = new Map((job.approvedPlan?.batches ?? []).map((batch) => [batch.index, batch]));
    return job.batches.flatMap((batch) => {
        const kept = batch.state === 'skipped' ? [] : sendLegsOf(batch.actionString) ?? [];
        const open = kept.map((leg) => JSON.stringify([leg.address, leg.tick, leg.amount]));
        return (sendLegsOf(planned.get(batch.index)?.actionString) ?? []).filter((leg) => {
            const position = open.indexOf(JSON.stringify([leg.address, leg.tick, leg.amount]));
            if (position < 0) return true;
            open.splice(position, 1);
            return false;
        });
    });
}
