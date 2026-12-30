// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Which payments a job still has to make are already made by other sends.
//
// Sends are compared by what they pay, never by their files: every other job and
// every ordinary send from the same address, chain and network counts. A job
// that asked about earlier lists when it was made counts all of them; an older
// one counts only the payments made since it started. Payments are matched one to
// one, so a person listed twice is paid twice unless others paid them twice too.
//
// Each payment left to make gets one of three answers. `paid` means the network
// shows it sent, or a running job is sending it now. `unclear` means nothing
// settles it, and the person decides. Anything else is still to be paid.

import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { defaultRegistry } from '../../registry/index.js';
import { sumDecimalStrings, trimAmountTail } from '../../shared/utils/amountFormat.js';
import { buildSendParams } from '../sendLegs.js';
import { variadicActionString } from '../variadicActionSize.js';
import {
    canStillRun,
    hasIndexerVerdict,
    hasIntactBatches,
    isUnrevealedChunk,
    LARGE_MULTI_SEND_JOB_KIND,
} from './jobStore.js';
import { ordinaryPayments } from './ordinaryPayments.js';
import { addressIdentity, sendLegsOf } from './planBatches.js';

const NETWORK_SUFFIX = /^(.*)-(mainnet|testnet|regtest)$/;
// Stands for every payment of a job whose records cannot be read.
const UNREADABLE = '*';
// Parsed groups are kept up to this many payments, so a repeated read is cheap.
const CACHED_PAYMENTS = 200_000;
const RECENT_ANSWERS = 8;

function text(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function amountOf(values) {
    return values.length === 1 && /^(?:0|[1-9]\d*)$/.test(values[0])
        ? values[0] : trimAmountTail(sumDecimalStrings(values));
}

/**
 * Make the memory that keeps repeated comparisons cheap. It holds what the vault
 * holds, so it must not outlive the vault handle it was made for.
 */
export function priorPaymentsCache() {
    return { groups: new Map(), payments: 0, txids: new Map(), answers: [] };
}

// Read the payments of one stored group, each with the names it is matched by.
function readLegs(actionString, descriptor, cache) {
    if (typeof actionString !== 'string') return null;
    const key = `${descriptor?.id ?? ''} ${actionString}`;
    const known = cache.groups.get(key);
    if (known !== undefined) return known;
    const legs = sendLegsOf(actionString)?.map((leg) => ({
        leg,
        ...matchedBy(leg, descriptor),
        amount: amountOf([leg.amount]),
    })) ?? null;
    if (cache.payments > CACHED_PAYMENTS) {
        cache.groups.clear();
        cache.payments = 0;
    }
    cache.groups.set(key, legs);
    cache.payments += legs?.length ?? 1;
    return legs;
}

// Two spellings of one token name match, though only the same one is certain.
function matchedBy({ address, tick }, descriptor) {
    const identity = addressIdentity(address, descriptor);
    return { address: identity, tick, person: JSON.stringify([identity, tick.toUpperCase()]) };
}

function jobOf(record) {
    const job = record?.params?.[LARGE_MULTI_SEND_JOB_KIND];
    return job && typeof job === 'object' ? job : null;
}

// Read the coin and network a job runs on from its record, or from its plan for
// a record without them.
function placeOf(record, job) {
    const planned = text(job.chain ?? job.approvedPlan?.chain).match(NETWORK_SUFFIX);
    const chain = text(record.chain) || planned?.[1] || text(job.approvedPlan?.chain);
    const network = text(record.network) || planned?.[2] || 'mainnet';
    return chain ? `${chain}-${network}` : '';
}

function sourceOf(record, job) {
    const from = job.executionSource?.address ?? job.from ?? job.approvedPlan?.from ?? record.fromAddress;
    return text(typeof from === 'string' ? from : from?.address);
}

function scopeOf(record) {
    const job = jobOf(record);
    if (!job) return null;
    const chainId = placeOf(record, job);
    const descriptor = chainId ? defaultRegistry().get(chainId) : undefined;
    return {
        record,
        job,
        descriptor,
        chainId,
        source: addressIdentity(sourceOf(record, job), descriptor),
        startedAt: Date.parse(record.createdAt),
    };
}

// Whether two jobs pay from one address on one chain, or null when a record does
// not say.
function sameScope(one, other) {
    const answers = [[one.chainId, other.chainId], [one.source, other.source]]
        .map(([mine, theirs]) => (mine && theirs ? mine === theirs : null));
    if (answers.includes(false)) return false;
    return answers.includes(null) ? null : true;
}

/** Report whether a batch ever got a signed payment. */
export function holdsSignedBytes(batch) {
    return Boolean(batch.signedHex || batch.txHex || batch.txid
        || (Array.isArray(batch.txids) && batch.txids.length > 0));
}

/** Report whether a batch had a signed payment that its next one has yet to replace. */
export function awaitsReplacement(batch) {
    return batch.replacedTxids?.length > 0 && (isUnrevealedChunk(batch) || !holdsSignedBytes(batch));
}

/** The transaction that makes the payments of a batch, or null before it is signed. */
export function paymentTxid(batch) {
    return batch.txid ?? batch.txids?.at?.(-1) ?? null;
}

// How much a batch of another job says about its payments: 'paid', 'unclear', or
// null when it paid nobody and will not on its own. A group without a verdict is
// paid only when the network shows it, and a transaction still outside a block
// counts only while its job can send it again.
function answerOf(batch, { live, resends, proofOf }) {
    const unsent = isUnrevealedChunk(batch)
        || batch.state === 'planned' || batch.state === undefined;
    const halted = batch.state === 'failed' || batch.state === 'stopped' || batch.state === 'needs-attention';
    if (batch.state === 'skipped') return null;
    const nothing = awaitsReplacement(batch) ? 'unclear' : null;
    if (halted && (unsent || !holdsSignedBytes(batch))) return nothing;
    if (batch.state === 'failed') return batch.creditedLegs === 0 ? null : 'unclear';
    if (!halted && live) return 'paid';
    if (unsent) return nothing;
    if (hasIndexerVerdict(batch)) return 'paid';
    const proof = proofOf(paymentTxid(batch));
    if (proof === 'paid') return 'paid';
    if (proof === 'refused') return null;
    return proof === 'sending' && resends && !halted ? 'paid' : 'unclear';
}

// Whether a payment that counts as made is only waiting for its running job.
function isComing(batch, { live, proofOf }) {
    if (!live || ['failed', 'stopped', 'needs-attention', 'skipped'].includes(batch.state)) return false;
    if (isUnrevealedChunk(batch)) return true;
    if (batch.state === 'confirmed' || (batch.state === 'broadcast' && !batch.absentTxid)) return false;
    return !['paid', 'mined', 'sending'].includes(proofOf(paymentTxid(batch)));
}

// Whether a batch of another job paid after this job started, or null when no
// stored time settles it. A batch its running job has yet to send pays from now on.
function paidSince(batch, other, startedAt, live) {
    if (startedAt === null) return true;
    if (!Number.isFinite(startedAt)) return null;
    if (Number.isFinite(other.startedAt) && other.startedAt >= startedAt) return true;
    if (Number.isFinite(batch.sentAt)) return batch.sentAt >= startedAt;
    if (Number.isFinite(batch.indexerWaitSince) && batch.indexerWaitSince < startedAt) return false;
    const unsent = batch.state === 'planned' || isUnrevealedChunk(batch);
    return live && unsent ? true : null;
}

// List what one other job paid since this one started, or at any time when
// `startedAt` is null.
function paymentsOf(other, startedAt, live, { proofOf, cache }) {
    const id = other.record.id;
    const unreadable = [{ id, person: UNREADABLE, amount: '', sure: false }];
    if (!Array.isArray(other.job.batches)) return unreadable;
    const readable = hasIntactBatches(other.job);
    const resends = canStillRun(other.job);
    const payments = [];
    for (const batch of other.job.batches) {
        const answer = batch && typeof batch === 'object'
            ? answerOf(batch, { live: live && readable, resends, proofOf }) : 'unclear';
        if (!answer) continue;
        const since = paidSince(batch ?? {}, other, startedAt, live);
        if (since === false) continue;
        const legs = readLegs(batch?.actionString, other.descriptor, cache);
        if (!legs) return unreadable;
        const sure = answer === 'paid' && since === true;
        const coming = isComing(batch ?? {}, { live: live && readable, proofOf });
        const txid = answer === 'unclear' || proofOf(paymentTxid(batch)) === 'sending' ? paymentTxid(batch) : null;
        const reads = txid ? [{ txid, legs: legs.length }] : [];
        for (const { person, tick, amount } of legs) payments.push({ id, person, tick, amount, sure, coming, reads });
    }
    return payments;
}

function paymentKey({ person, amount }) {
    return `${person} ${amount}`;
}

// Leave out the payments an earlier answer already dealt with.
function unsettled(payments, settled) {
    const left = new Map();
    const countsOf = (id) => {
        if (!left.has(id)) left.set(id, new Map(Object.entries(settled?.[id] ?? {})));
        return left.get(id);
    };
    return payments.filter((payment) => {
        const counts = countsOf(payment.id);
        const key = paymentKey(payment);
        const count = Number(counts.get(key)) || 0;
        if (count > 0) counts.set(key, count - 1);
        return count <= 0;
    });
}

// Whether a batch can still make payments its owner may want to hold back: one
// not signed yet, or one whose signed payment is not known to be out. `lost`
// tells which sent batches to read as dropped by the network.
export function isLeftToPay(batch, lost = () => false) {
    if (batch.state === 'planned') return true;
    if (isUnrevealedChunk(batch)) return ['signed', 'broadcast', 'confirmed'].includes(batch.state);
    return batch.state === 'signed' || (batch.state === 'broadcast' && (Boolean(batch.absentTxid) || lost(batch)));
}

// A signed payment that spends a commit already on the network cannot be
// replaced: a new one would not cancel it.
function isFixed(batch) {
    return holdsSignedBytes(batch) && !isUnrevealedChunk(batch)
        && Boolean(batch.commitTxid) && batch.commitTxid !== (batch.txid ?? batch.txids?.at(-1))
        && (batch.commitConfirmed === true || batch.commitHeld === true);
}

function rowsLeft(job, descriptor, { lost, cache }) {
    const rows = [];
    for (const batch of job.batches) {
        if (!isLeftToPay(batch, lost)) continue;
        const legs = readLegs(batch.actionString, descriptor, cache);
        if (!legs) return null;
        legs.forEach(({ leg, address, person, amount }, position) => rows.push({
            index: batch.index,
            position,
            leg,
            address,
            person,
            amount,
            answer: null,
            by: [],
        }));
    }
    return rows;
}

/**
 * List the payments a stored job still has to make, or null when they cannot be read.
 *
 * @param {object} record
 * @returns {object[]|null}
 */
export function paymentsLeft(record, { lost, cache = priorPaymentsCache() } = {}) {
    const self = scopeOf(record);
    return self && hasIntactBatches(self.job) ? rowsLeft(self.job, self.descriptor, { lost, cache }) : null;
}

// A job whose own payments cannot be read is never cut and never goes on.
function undecided(job, payments, lost) {
    const unclear = job.batches.filter((batch) => isLeftToPay(batch, lost))
        .reduce((sum, batch) => sum + (Number.isSafeInteger(batch.rowCount) ? batch.rowCount : 1), 0);
    return { id: `undecided:${unclear}`, paid: 0, unclear, rest: 0, canSplit: false, canPayAgain: false, rows: [], payments };
}

function takeExact(rows, payments, answer) {
    const open = new Map();
    for (const row of rows) {
        if (row.answer) continue;
        if (!open.has(row.amount)) open.set(row.amount, []);
        open.get(row.amount).push(row);
    }
    return payments.filter((payment) => {
        const row = open.get(payment.amount)?.shift();
        if (!row) return true;
        row.answer = answer;
        row.coming = payment.coming === true;
        if (answer === 'paid') row.by = [payment.id];
        return false;
    });
}

// Settle one person's rows of one token against what other jobs paid them.
function settlePerson(rows, made) {
    const before = made.filter((payment) => payment.sameAmountOnly);
    const payments = made.filter((payment) => !payment.sameAmountOnly);
    const isSure = (payment) => payment.sure && rows.some((row) => row.leg.tick === payment.tick);
    // A payment that is out settles a row before one that only waits to be sent.
    const certain = payments.filter(isSure).sort((one, other) => Number(one.coming === true) - Number(other.coming === true));
    const sure = takeExact(rows, certain, 'paid');
    const unsure = takeExact(rows, payments.filter((payment) => !isSure(payment)), 'unclear');
    takeExact(rows, before.filter(isSure), 'paid');
    takeExact(rows, before.filter((payment) => !isSure(payment)), 'unclear');
    const open = rows.filter((row) => !row.answer);
    if (open.length === 0) return;
    if (sure.length > 0) {
        // Amounts merged or split in the other list still add up to the same money.
        const same = amountOf(sure.map((payment) => payment.amount)) === amountOf(open.map((row) => row.amount));
        for (const row of open) {
            row.answer = same ? 'paid' : 'unclear';
            row.coming = sure.some((payment) => payment.coming);
            row.by = [...new Set(sure.map((payment) => payment.id))];
        }
    } else if (unsure.length > 0) {
        for (const row of open) row.answer = 'unclear';
    }
}

function splitsCleanly(rows, job) {
    return job.batches.filter(isFixed).every((batch) => {
        const answers = new Set(rows.filter((row) => row.index === batch.index).map((row) => row.answer));
        return answers.size <= 1;
    });
}

// Whether a job was made by a version that asks about earlier lists as well.
function asksAboutEarlier(job) {
    return job.asksAboutEarlier === true;
}

// When each of these people was first put on another list. An ordinary send made
// after that may be the payment that list was for, so a new list asks about it.
function firstListed(others, wanted, cache) {
    const first = new Map();
    for (const { job, descriptor, startedAt } of others) {
        if (!Number.isFinite(startedAt) || !Array.isArray(job.batches)) continue;
        for (const batch of job.batches) {
            for (const { address } of readLegs(batch?.actionString, descriptor, cache) ?? []) {
                if (wanted.has(address) && !(first.get(address) <= startedAt)) first.set(address, startedAt);
            }
        }
    }
    return first;
}

// List what ordinary sends paid since this job started, or since a person was on
// an earlier list for a job that asks about those. Such a job also asks about an
// ordinary send before any list, but only when it is the very same payment: a
// different amount was for something else.
function paidOneByOne(self, others, sends, cache) {
    if (sends.length === 0) return [];
    const listed = asksAboutEarlier(self.job)
        ? firstListed(others, new Set(sends.map((payment) => payment.address)), cache) : new Map();
    return sends.flatMap(({ at, ...payment }) => {
        const starts = [listed.get(payment.address), self.startedAt].filter(Number.isFinite);
        if (starts.length === 0 || !Number.isFinite(at)) return [{ ...payment, sure: false }];
        if (at >= Math.min(...starts)) return [payment];
        return asksAboutEarlier(self.job) ? [{ ...payment, sameAmountOnly: true }] : [];
    });
}

// Everything an answer depends on, as plain values that compare fast.
function inputsOf(self, others, sends, { isLive, proofOf, lost }) {
    const inputs = [];
    for (const { record, job, chainId, source, startedAt } of [self, ...others]) {
        const own = record === self.record;
        inputs.push(
            record.id, chainId, source, startedAt, job.endedAt, Array.isArray(job.batches), hasIntactBatches(job),
            own ? asksAboutEarlier(job) : isLive(job),
            JSON.stringify(own ? job.settledPayments : job.repeats?.[self.record.id]),
        );
        for (const batch of Array.isArray(job.batches) ? job.batches : []) {
            if (!batch || typeof batch !== 'object') { inputs.push(batch); continue; }
            const txid = paymentTxid(batch);
            inputs.push(
                batch.index, batch.state, batch.actionString, batch.rowCount, batch.encoding, Boolean(batch.revealTxHex),
                holdsSignedBytes(batch), awaitsReplacement(batch), txid, batch.commitTxid, batch.commitConfirmed, batch.commitHeld,
                batch.absentTxid, batch.creditedLegs, batch.indexerCarrierBlock, batch.indexerWaitSince, batch.sentAt,
                own ? lost(batch) : proofOf(txid),
            );
        }
    }
    inputs.push(JSON.stringify(sends));
    return inputs;
}

// Answer from the last results when nothing they were made from has changed.
function remembered({ answers }, inputs, find) {
    const known = answers.find((entry) => entry.inputs.length === inputs.length
        && entry.inputs.every((value, position) => Object.is(value, inputs[position])));
    if (known) return known.found;
    const found = find();
    answers.unshift({ inputs, found });
    answers.length = Math.min(answers.length, RECENT_ANSWERS);
    return found;
}

/**
 * Find the payments left in one stored job that other stored sends already made.
 *
 * @param {object[]} records  every pending record in the vault, of every wallet
 * @param {string} recordId   the record of the job about to go on
 * @param {object} [options]
 * @param {(job: object) => boolean} [options.isLive]  whether a job is running right now
 * @param {(txid: string) => string|null} [options.proofOf]  what the network last said about a transaction
 * @param {(batch: object) => boolean} [options.lost]  sent batches of this job to read as dropped
 * @param {ReturnType<typeof priorPaymentsCache>} [options.cache]  kept between calls to make them cheap
 * @returns {{ id: string, paid: number, unclear: number, rest: number, canSplit: boolean,
 *   canPayAgain: boolean, rows: object[], payments: object[] }|null}  null when nothing left was paid elsewhere
 */
export function findPriorPayments(records, recordId, {
    isLive = () => false, proofOf = () => null, lost = () => false, cache = priorPaymentsCache(),
} = {}) {
    const all = Array.isArray(records) ? records : [];
    const self = scopeOf(all.find((record) => record?.id === recordId));
    if (!self || !canStillRun(self.job)) return null;
    const others = all
        .filter((record) => record?.id !== recordId)
        .map(scopeOf)
        .filter((other) => other && sameScope(self, other) !== false);
    const sends = ordinaryPayments(all, self, {
        proofOf, matchedBy, amountOf, txids: cache.txids,
    });
    if (others.length === 0 && sends.length === 0) return null;
    const options = { isLive, proofOf, lost, cache };
    return remembered(cache, inputsOf(self, others, sends, options), () => compare(self, others, sends, options));
}

function compare(self, others, sends, options) {
    const { isLive, lost, cache } = options;
    const recordId = self.record.id;
    const since = asksAboutEarlier(self.job) ? null : self.startedAt;
    const payments = unsettled([
        ...others.flatMap((other) => {
            // Leave out what that list's owner chose to pay on top of this one.
            const made = unsettled(
                paymentsOf(other, since, isLive(other.job), options).map((payment) => ({ ...payment, id: recordId })),
                other.job.repeats,
            ).map((payment) => ({ ...payment, id: other.record.id }));
            return sameScope(self, other) ? made : made.map((payment) => ({ ...payment, sure: false }));
        }),
        ...paidOneByOne(self, others, sends, cache),
    ], self.job.settledPayments);
    if (payments.length === 0) return null;

    const rows = rowsLeft(self.job, self.descriptor, options);
    if (!rows) return undecided(self.job, payments, lost);
    if (rows.length === 0) return null;
    const byPerson = new Map();
    const byAddress = new Map();
    for (const row of rows) {
        if (!byPerson.has(row.person)) byPerson.set(row.person, { rows: [], payments: [] });
        byPerson.get(row.person).rows.push(row);
        if (!byAddress.has(row.address)) byAddress.set(row.address, []);
        byAddress.get(row.address).push(row);
    }
    const unreadable = payments.some((payment) => payment.person === UNREADABLE);
    const unnamed = [];
    const counted = payments.filter((payment) => {
        if (payment.person === UNREADABLE) return true;
        // An ordinary send that names a person but not what it paid them.
        if (payment.person === null) {
            if (payment.sameAmountOnly) return false;
            unnamed.push(...(byAddress.get(payment.address) ?? []));
            return byAddress.has(payment.address);
        }
        byPerson.get(payment.person)?.payments.push(payment);
        return byPerson.has(payment.person);
    });
    for (const entry of byPerson.values()) settlePerson(entry.rows, entry.payments);
    for (const row of unreadable ? rows : unnamed) row.answer ??= 'unclear';

    const paid = rows.filter((row) => row.answer === 'paid').length;
    const unclear = rows.filter((row) => row.answer === 'unclear').length;
    if (paid + unclear === 0) return null;
    const canSplit = splitsCleanly(rows, self.job);
    const shown = rows.filter((row) => row.answer).map((row) => [row.index, row.position, row.answer]);
    return {
        id: bytesToHex(sha256(new TextEncoder().encode(JSON.stringify([canSplit, rows.length, shown])))),
        paid,
        unclear,
        rest: rows.length - paid - unclear,
        canSplit,
        canPayAgain: canSplit && paid > 0 && asksAboutEarlier(self.job)
            && self.job.batches.every((batch) => batch.state === 'planned' && !holdsSignedBytes(batch)),
        rows,
        payments: counted,
    };
}

// Return a batch to its unsigned state. A coin a commit already spent is given
// up with it, since a commit without its reveal pays nobody. A signed payment may
// still turn up until a new one spends the same coin, so its id is kept.
function unsigned(batch) {
    const {
        txHex, txid, encoding, carrierScripts, commitTxHex, commitTxid, commitConfirmed, commitHeld,
        revealTxHex, revealTxid, absentSince, absentTxid, resends, sentAt, ...kept
    } = batch;
    const next = { ...kept, state: 'planned', signedHex: null, txids: [] };
    if (holdsSignedBytes(batch) && !isUnrevealedChunk(batch)) {
        next.replacedTxids = [...(batch.replacedTxids ?? []), paymentTxid(batch)];
    }
    if (!isUnrevealedChunk(batch) || !holdsSignedBytes(batch)) return next;
    const { fundingTxHex, fundingTxid, fundingState, ...unfunded } = next;
    return { ...unfunded, fundingOutpoint: null };
}

function addTo(counts, id, key) {
    counts[id] ??= {};
    counts[id][key] = (Number(counts[id][key]) || 0) + 1;
}

function copyOf(counts) {
    return Object.fromEntries(Object.entries(counts ?? {}).map(([id, keys]) => [id, { ...keys }]));
}

function settledWith(settled, payments) {
    const next = copyOf(settled);
    for (const payment of payments) addTo(next, payment.id, paymentKey(payment));
    return next;
}

// Note which of these people the owner knows another list pays for certain, so
// that list does not ask about the payments made here on top.
function repeatsWith(repeats, rows) {
    const next = copyOf(repeats);
    for (const row of rows) {
        for (const id of row.by) addTo(next, id, paymentKey(row));
    }
    return next;
}

/**
 * Take the payments other jobs made out of a stored job. A batch is cut only
 * before its payment is signed, or when the new one spends the same coin and so
 * cancels the old one.
 *
 * @param {object} job
 * @param {NonNullable<ReturnType<typeof findPriorPayments>>} found
 * @param {'leaveOut'|'sendUnclear'|'sendAll'} answer  leave out what others paid, make only the
 *   unclear payments again, or make all of them again where the list may
 * @returns {object}
 */
export function withoutPriorPayments(job, found, answer) {
    if (!['leaveOut', 'sendUnclear', 'sendAll'].includes(answer) || (answer === 'sendAll' && !found.canPayAgain)) {
        throw new TypeError('withoutPriorPayments: unknown answer');
    }
    const rowsOf = new Map(job.batches.map((batch) => [batch.index, []]));
    for (const row of found.rows) rowsOf.get(row.index)?.push(row);
    const batches = job.batches.map((batch) => {
        const own = rowsOf.get(batch.index);
        const kept = own.filter((row) => row.answer === null || answer === 'sendAll'
            || (row.answer === 'unclear' && answer === 'sendUnclear'));
        if (kept.length === own.length) return batch;
        if (kept.length === 0) return { ...batch, state: 'skipped' };
        if (isFixed(batch)) throw new Error('withoutPriorPayments: a signed batch cannot be split');
        const legs = kept.map(({ leg }) => ({ to: leg.address, tick: leg.tick, amount: leg.amount }));
        return {
            ...unsigned(batch),
            rowCount: legs.length,
            actionString: variadicActionString('SEND', buildSendParams(legs)),
        };
    });
    return {
        ...job,
        batches,
        settledPayments: settledWith(job.settledPayments, found.payments),
        repeats: repeatsWith(job.repeats, found.rows),
    };
}
