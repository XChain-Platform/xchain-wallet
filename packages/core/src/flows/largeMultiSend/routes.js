// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addressBelongsToWallet, importedAddressIdsFor } from '../_importedAddressIds.js';
import { sendBatchCapacity } from '../sendBatchCapacity.js';
import { signerSupportsEnvelopeReveal } from '../signerCapability.js';
import { assertSignerCanRunJob } from './signerLane.js';
import {
    canStillRun,
    createJobStore,
    endedJob,
    hasFeeRate,
    hasIndexerVerdict,
    hasIntactBatches,
    isUnrevealedChunk,
    LARGE_MULTI_SEND_JOB_KIND,
} from './jobStore.js';
import {
    estimateJobFee,
    largeMultiSendComparisonIds,
    largeMultiSendPeopleCount,
    planBatches,
} from './planBatches.js';
import { assertNotAborted, createEncoderPacer } from './encoderPacing.js';
import {
    isOver, leftOutCount, peopleLeft, peopleLeftOut, recordsBeforeItsEnd, unsettledPayments,
} from './peopleLeft.js';
import { findPriorPayments, priorPaymentsCache, withoutPriorPayments } from './priorPayments.js';
import { reconcileJob } from './reconcileJob.js';
import { runJob } from './runJob.js';
import { setAsideCoinState } from './setAsideCoin.js';
import { indexedActionsOf, sendLegVerdictOf, utxoListOf } from '../txInclusionProbe.js';
import { isAdsCountedSend } from '../ads.js';

function requireText(value, field, caller) {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`${caller}: ${field} is required`);
    }
    return value.trim();
}

function requestIdentity(req, caller) {
    return {
        walletId: requireText(req?.walletId, 'walletId', caller),
        jobId: requireText(req?.jobId, 'jobId', caller),
    };
}

function storeFor(vault, walletId) {
    return createJobStore({ vault, walletId });
}

function planForRequest(req, deps, caller) {
    const walletId = requireText(req?.walletId, 'walletId', caller);
    const chainId = requireText(req?.chainId, 'chainId', caller);
    const from = requireText(req?.from, 'from', caller);
    if (!Array.isArray(req?.rows) || req.rows.length === 0) {
        throw new TypeError(`${caller}: rows must be a non-empty array`);
    }
    const feeRate = Number(req?.feeRate);
    if (!Number.isFinite(feeRate) || feeRate <= 0) {
        throw new TypeError(`${caller}: feeRate must be positive`);
    }
    const chain = deps?.chainRegistry?.get?.(chainId);
    if (!chain) throw new Error(`${caller}: no chain "${chainId}"`);
    const plan = planBatches({
        rows: req.rows,
        chain,
        from,
        capacity: sendBatchCapacity({
            chain,
            signerSupportsEnvelope: signerSupportsEnvelopeReveal(deps?.signer),
        }),
    });
    return { walletId, from, feeRate, plan };
}

async function storedJob(req, vault, caller) {
    const { walletId, jobId } = requestIdentity(req, caller);
    const job = await storeFor(vault, walletId).get(jobId);
    if (!job) throw new Error(`${caller}: no job "${jobId}"`);
    return job;
}

// Never run a job whose stored batches are not the ones its owner approved.
function assertIntact(job, caller) {
    if (!hasIntactBatches(job)) throw new Error(`${caller}: the stored job is damaged`);
}

function runnableJob(job) {
    if (!job) return null;
    const runnable = {
        ...job.approvedPlan,
        ...job,
        batches: job.batches,
    };
    if (runnable.executionSource) runnable.from = runnable.executionSource;
    return runnable;
}

// Check that a stored address is this wallet's own: linked to one of its
// accounts, or a private key imported into it, which has no account.
async function walletOwns(vault, walletId, address) {
    if (address.accountId == null) {
        return addressBelongsToWallet(address, new Set(), await importedAddressIdsFor(vault, walletId));
    }
    const account = await vault.accounts?.get?.(address.accountId);
    return account?.walletId === walletId;
}

// Write a public key in the 33-byte form the encoder takes. An older private
// key is stored with its 65-byte form, and signing still uses the key itself.
function compressedPublicKey(publicKey) {
    const parts = /^04([0-9a-f]{64})[0-9a-f]{63}([0-9a-f])$/i.exec(publicKey ?? '');
    if (!parts) return publicKey;
    return `${parseInt(parts[2], 16) % 2 === 0 ? '02' : '03'}${parts[1]}`;
}

const UNCOMPRESSED_PUBLIC_KEY = /^04[0-9a-f]{128}$/i;

// Refuse a Taproot envelope job from a key stored in its 65-byte form: the
// indexer credits an envelope only to a funder whose address hashes a 33-byte key.
function assertCarrierCredits(carrier, address, caller) {
    if (carrier !== 'envelope' || !UNCOMPRESSED_PUBLIC_KEY.test(address.publicKey ?? '')) return;
    throw new Error(`${caller}: an uncompressed public key cannot fund a Taproot envelope job`);
}

async function executionSource({ vault }, walletId, from, { carrier, caller = 'largeMultiSend.start' } = {}) {
    const candidates = await vault?.addresses?.findBy?.('address', from) ?? [];
    for (const address of candidates) {
        if (!await walletOwns(vault, walletId, address)) continue;
        assertCarrierCredits(carrier, address, caller);
        return {
            address: from,
            publicKey: compressedPublicKey(address.publicKey),
            addressId: address.id,
            derivationPath: address.derivationPath,
            addressType: address.addressType,
        };
    }
    throw new Error('largeMultiSend.start: source address record is required');
}

export async function largeMultiSendSigningSource(type, req, { vault }) {
    if (type === 'start') {
        const walletId = requireText(req?.walletId, 'walletId', 'largeMultiSend.start');
        const from = requireText(req?.from, 'from', 'largeMultiSend.start');
        return executionSource({ vault }, walletId, from);
    }
    if (type !== 'resume') throw new TypeError('largeMultiSend signing source: unknown route');
    const { walletId, jobId } = requestIdentity(req, 'largeMultiSend.resume');
    const job = await storeFor(vault, walletId).get(jobId);
    if (!job) throw new Error(`largeMultiSend.resume: no job "${jobId}"`);
    return executionSource({ vault }, walletId, storedSourceAddress(job));
}

function storedSourceAddress(job) {
    const storedFrom = job.executionSource?.address ?? job.from ?? job.approvedPlan?.from;
    return typeof storedFrom === 'string' ? storedFrom : storedFrom?.address;
}

// Look up a source that signs by address id again before a resume: removing a
// key and importing it again gives the same address a new id.
async function resumeSource(job, deps, walletId) {
    if (job.executionSource?.derivationPath) return null;
    return executionSource(deps, walletId, storedSourceAddress(job), {
        carrier: runnableJob(job).carrier,
        caller: 'largeMultiSend.resume',
    });
}

async function pendingRecordFor(store, jobId) {
    const records = await store.collection.list();
    return records.find((record) => (
        record?.params?.[LARGE_MULTI_SEND_JOB_KIND]?.jobId === jobId
        && record.params[LARGE_MULTI_SEND_JOB_KIND].walletId === store.walletId
    )) ?? null;
}

async function runnerStore(store, jobId, signal, source) {
    const record = await pendingRecordFor(store, jobId);
    if (!record) throw new Error(`largeMultiSend routes: no job "${jobId}"`);
    return {
        get: async () => {
            const job = await store.get(jobId);
            return runnableJob(job && source ? { ...job, executionSource: source } : job);
        },
        put: async (job) => {
            const current = await store.collection.get(record.id);
            if (!current) throw new Error(`largeMultiSend routes: no job "${jobId}"`);
            // Refuse a late write from a run that a newer one replaced.
            assertNotAborted(signal);
            await store.collection.put({
                ...current,
                params: {
                    ...current.params,
                    [LARGE_MULTI_SEND_JOB_KIND]: JSON.parse(JSON.stringify(job)),
                },
            });
        },
    };
}

function sdkFor(sdkRegistry, chainId) {
    const sdk = sdkRegistry?.get?.(chainId);
    if (!sdk) throw new Error(`largeMultiSend routes: no SDK for "${chainId}"`);
    return sdk;
}

function sdkAtFeeRate(sdk, feeRate) {
    const encoder = Object.create(sdk.encoder);
    encoder.getFeeTiers = async () => ({ high: { rate: feeRate } });
    const routed = Object.create(sdk);
    Object.defineProperty(routed, 'encoder', { value: encoder });
    return routed;
}

const runningJobs = new Map();

// Jobs that share an SDK talk to one encoder client, so they share one request
// budget.
const encoderPacers = new WeakMap();

function encoderPacerFor(sdk) {
    if (!encoderPacers.has(sdk)) encoderPacers.set(sdk, createEncoderPacer());
    return encoderPacers.get(sdk);
}

// Report whether a lock ended the session a run belongs to: each unlock opens a
// new vault handle and pools a new software signer.
function sessionEnded(run, { vault, signer }) {
    return run.vault !== vault || (run.signer?.kind === 'software' && run.signer !== signer);
}

// Find the run this session already has going for a job.
function liveRun(jobId, deps) {
    const running = runningJobs.get(jobId);
    return running && !sessionEnded(running, deps) ? running : null;
}

// Status reads have no signer, but a run belongs to the vault handle that
// started it. Another unlocked vault must not inherit its live state.
function hasLiveRun(jobId, vault) {
    return runningJobs.get(jobId)?.vault === vault;
}

function execute(job, store, deps, { feeRate, source } = {}) {
    const jobId = job?.jobId;
    const live = liveRun(jobId, deps);
    if (live) return live.promise;
    runningJobs.get(jobId)?.controller.abort();
    const controller = new AbortController();
    const run = { vault: deps.vault, signer: deps.signer, controller };
    run.promise = executeOnce(job, store, { ...deps, signal: controller.signal, source }, feeRate)
        .finally(() => { if (runningJobs.get(jobId) === run) runningJobs.delete(jobId); });
    runningJobs.set(jobId, run);
    return run.promise;
}

// Checking what other jobs paid and starting a run happen one after the other, so
// two jobs that pay the same person never both miss each other.
let lastStart = Promise.resolve();

function inOrder(task) {
    const next = lastStart.then(task);
    lastStart = next.catch(() => {});
    return next;
}

// What was read about other sends' payments, for as long as a vault is open. The
// network can change its mind, so none of it is stored.
const readings = new WeakMap();

function readingsOf(vault) {
    if (!readings.has(vault)) {
        readings.set(vault, { proofs: new Map(), checkedAt: new Map(), cache: priorPaymentsCache() });
    }
    return readings.get(vault);
}

// How sends of this vault are compared with what was read about them.
function comparison(vault) {
    const { proofs, cache } = readingsOf(vault);
    return {
        isLive: (job) => hasLiveRun(job.jobId, vault),
        proofOf: (txid) => (txid ? proofs.get(String(txid).toLowerCase())?.proof ?? null : null),
        cache,
    };
}

function priorPayments(records, recordId, vault, lost) {
    return findPriorPayments(records, recordId, { ...comparison(vault), lost });
}

async function saveJob(store, recordId, job) {
    const current = await store.collection.get(recordId);
    if (!current) throw new Error(`largeMultiSend routes: no job "${job.jobId}"`);
    await store.collection.put({
        ...current,
        params: { ...current.params, [LARGE_MULTI_SEND_JOB_KIND]: JSON.parse(JSON.stringify(job)) },
    });
}

// 'mempool', 'chain', 'absent', or null when the node's answer proves nothing.
async function presenceOf(sdk, txid) {
    let status = '';
    try {
        const encoder = sdk?.encoder;
        const value = typeof encoder?.getTxStatus === 'function'
            ? await encoder.getTxStatus(txid)
            : await encoder?.rpc?.('get_tx_status', { txid });
        status = String(value?.status ?? '').toLowerCase();
    } catch { return null; }
    if (status === 'mempool' || status === 'chain') return status;
    return status === 'unknown' ? 'absent' : null;
}

const READ_LIMIT_MS = 10_000;
// How many payments one check reads. The rest stay unclear until a later one.
const READS_PER_CHECK = 60;
const READS_AT_ONCE = 4;

function withinLimit(read) {
    let timer;
    const limit = new Promise((resolve) => { timer = setTimeout(() => resolve(null), READ_LIMIT_MS); });
    return Promise.race([read, limit]).finally(() => clearTimeout(timer));
}

// Read what the network says about one payment: 'paid' or 'refused' from the
// indexer, else 'sending' in the mempool, 'mined' in a block without a verdict,
// 'absent', or null when nothing answers.
async function readProof(sdk, { txid, legs }) {
    let verdict = null;
    try {
        const actions = indexedActionsOf(await sdk.getTransaction(txid, 'tx_hash'));
        const records = [];
        for (const action of actions ?? []) records.push(await sdk.getAction(action));
        verdict = sendLegVerdictOf(records, legs);
    } catch { /* the node is asked instead */ }
    if (verdict?.valid) return 'paid';
    if (verdict?.credited === 0) return 'refused';
    const presence = await presenceOf(sdk, txid);
    return { mempool: 'sending', chain: 'mined' }[presence] ?? presence;
}

// Read the payments of other sends that touch this job and are not settled yet,
// the ones read longest ago first. A job that is over has its own read as well.
async function readElsewhere(store, jobId, { vault, sdkRegistry }) {
    const record = await pendingRecordFor(store, jobId);
    if (!record) return;
    const records = recordsBeforeItsEnd(await store.collection.list(), record.id);
    const found = priorPayments(records, record.id, vault, () => true);
    const { proofs } = readingsOf(vault);
    const wanted = new Map();
    const reads = found?.payments.flatMap((payment) => payment.reads ?? []) ?? [];
    for (const read of [...reads, ...unsettledPayments(record.params[LARGE_MULTI_SEND_JOB_KIND])]) {
        const key = String(read.txid).toLowerCase();
        const known = proofs.get(key);
        if (known?.proof !== 'paid' && known?.proof !== 'refused') wanted.set(key, { ...read, at: known?.at ?? 0 });
    }
    if (wanted.size === 0) return;
    const sdk = sdkFor(sdkRegistry, storedChain(record.params[LARGE_MULTI_SEND_JOB_KIND]).chainId);
    const queue = [...wanted].sort(([, one], [, other]) => one.at - other.at).slice(0, READS_PER_CHECK);
    const work = async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
            const [key, read] = next;
            proofs.set(key, { proof: await withinLimit(readProof(sdk, read)), at: Date.now() });
        }
    };
    await Promise.all(Array.from({ length: READS_AT_ONCE }, work));
}

// Find the sent payments of this job the network dropped while other sends paid
// the same people, so its owner is asked before they are sent again.
async function markDroppedPayments(store, jobId, { vault, sdkRegistry }) {
    const record = await pendingRecordFor(store, jobId);
    const found = record && priorPayments(await store.collection.list(), record.id, vault, () => true);
    if (!found) return;
    const job = record.params[LARGE_MULTI_SEND_JOB_KIND];
    const touched = new Set(found.rows.filter((row) => row.answer).map((row) => row.index));
    const isOut = (batch) => batch.state === 'broadcast' && !batch.absentTxid && !isUnrevealedChunk(batch);
    const dropped = new Map();
    for (const batch of job.batches.filter((entry) => touched.has(entry.index) && isOut(entry))) {
        const txid = batch.txid ?? batch.txids?.at(-1);
        const presence = await presenceOf(sdkFor(sdkRegistry, storedChain(job).chainId), txid);
        if (presence === 'absent') dropped.set(batch.index, txid);
    }
    if (dropped.size === 0) return;
    await inOrder(async () => {
        const current = await store.get(jobId);
        if (!current || hasLiveRun(jobId, vault) || !canStillRun(current)) return;
        await saveJob(store, record.id, {
            ...current,
            batches: current.batches.map((batch) => (
                isOut(batch) && dropped.get(batch.index) === (batch.txid ?? batch.txids?.at(-1))
                    ? { ...batch, absentSince: Date.now(), absentTxid: dropped.get(batch.index) } : batch
            )),
        });
    });
}

// Read everything a job must know about other sends before it pays anyone. What
// cannot be read stays unclear, so a failure here never hides a payment.
async function checkElsewhere(store, jobId, deps) {
    try { await readElsewhere(store, jobId, deps); } catch { /* stays unclear */ }
    try { await markDroppedPayments(store, jobId, deps); } catch { /* the run asks before it sends again */ }
}

// Whether another send paid, or may have paid, someone in a batch a running job
// is about to sign or send again.
async function paidElsewhere(store, jobId, batchIndex, deps) {
    const isPaid = async () => {
        const record = await pendingRecordFor(store, jobId);
        const found = record && priorPayments(
            await store.collection.list(), record.id, deps.vault, (batch) => batch.index === batchIndex,
        );
        return Boolean(found) && (found.rows.length === 0
            || found.rows.some((row) => row.index === batchIndex && row.answer));
    };
    if (!await isPaid()) return false;
    try { await readElsewhere(store, jobId, deps); } catch { /* stays unclear */ }
    return isPaid();
}

// Read where the signed payments stand that an answer would take out of a job.
// One that is already out must be counted, not replaced. With `all`, the signed
// payments no answer touches are read as well, and left as they are when unreadable.
async function readSignedPayments(job, found, sdk, { all = false } = {}) {
    const touched = new Set(found.rows.filter((row) => row.answer).map((row) => row.index));
    const reads = new Map();
    for (const batch of job.batches) {
        const txid = batch.txid ?? batch.txids?.at(-1);
        const asked = touched.has(batch.index);
        if ((!asked && !(all && batch.state === 'signed')) || !txid || isUnrevealedChunk(batch)) continue;
        const payment = await presenceOf(sdk, txid);
        const commit = batch.commitTxid && batch.commitTxid !== txid && batch.commitConfirmed !== true
            ? await presenceOf(sdk, batch.commitTxid)
            : 'absent';
        if (payment === null || commit === null) {
            if (!asked) continue;
            throw new Error('largeMultiSend.resume: a signed payment could not be checked');
        }
        reads.set(batch.index, { txid, sent: payment !== 'absent', commitHeld: commit !== 'absent' });
    }
    return reads;
}

function withSignedPayments(job, reads) {
    return {
        ...job,
        batches: job.batches.map((batch) => {
            const read = reads.get(batch.index);
            if (!read || read.txid !== (batch.txid ?? batch.txids?.at(-1))) return batch;
            if (read.sent) {
                return {
                    ...batch, state: 'broadcast', sentAt: batch.sentAt ?? Date.now(), absentSince: null, absentTxid: null,
                };
            }
            return read.commitHeld ? { ...batch, commitHeld: true } : batch;
        }),
    };
}

// Take what other jobs already paid out of a stored job, as its owner answered.
// Returns the job to run, or null while the owner has yet to answer.
async function settlePriorPayments(store, jobId, vault, { answer, reads } = {}) {
    const record = await pendingRecordFor(store, jobId);
    const job = record.params[LARGE_MULTI_SEND_JOB_KIND];
    const found = priorPayments(await store.collection.list(), record.id, vault);
    if (!found) return job;
    if (!answer || answer.id !== found.id || !found.canSplit || !reads) return null;
    const checked = withSignedPayments(job, reads);
    const records = (await store.collection.list()).map((entry) => (entry.id === record.id
        ? { ...entry, params: { ...entry.params, [LARGE_MULTI_SEND_JOB_KIND]: checked } }
        : entry));
    const again = priorPayments(records, record.id, vault);
    // The reads changed the question, so it is asked again with the new numbers.
    if (again && (again.id !== found.id || !again.canSplit)) {
        await saveJob(store, record.id, checked);
        return null;
    }
    const settled = again ? withoutPriorPayments(checked, again, answer.choice) : checked;
    await saveJob(store, record.id, settled);
    return settled;
}

// Read what an answer needs before the job is locked: node reads can be slow.
async function readsForAnswer(store, jobId, { vault, sdkRegistry }, options) {
    const record = await pendingRecordFor(store, jobId);
    const found = record && priorPayments(await store.collection.list(), record.id, vault);
    if (!found) return null;
    const job = record.params[LARGE_MULTI_SEND_JOB_KIND];
    return readSignedPayments(job, found, sdkFor(sdkRegistry, storedChain(job).chainId), options);
}

// Store the signed payments of a paused job that did go out, so nobody is asked
// about them, or told to pay those people from a new list.
async function countSentPayments(jobId, walletId, { vault, sdkRegistry }) {
    const store = storeFor(vault, walletId);
    const reads = await readsForAnswer(store, jobId, { vault, sdkRegistry }, { all: true });
    if (![...(reads?.values() ?? [])].some((read) => read.sent)) return;
    await inOrder(async () => {
        const record = await pendingRecordFor(store, jobId);
        const job = record?.params[LARGE_MULTI_SEND_JOB_KIND];
        if (job && !hasLiveRun(jobId, vault) && canStillRun(job)) {
            await saveJob(store, record.id, withSignedPayments(job, reads));
        }
    });
}

async function executeOnce(job, store, {
    sdkRegistry, signer, onProgress, vault, chainRegistry, signal, source, coins,
}, requestedFeeRate) {
    const runnable = runnableJob(job);
    const feeRate = Number(requestedFeeRate ?? runnable.feeRate);
    if (!Number.isFinite(feeRate) || feeRate <= 0) {
        throw new TypeError('largeMultiSend routes: stored feeRate must be positive');
    }
    const chainSdk = sdkFor(sdkRegistry, runnable.chain);
    const sdk = sdkAtFeeRate(chainSdk, feeRate);
    let adsCounts = false;
    try {
        adsCounts = isAdsCountedSend({
            settings: await vault?.settings?.get?.(),
            descriptor: chainRegistry?.get?.(runnable.chain),
        });
    } catch { /* ADS cannot block a send */ }
    return runJob({
        job: runnable,
        store: await runnerStore(store, runnable.jobId, signal, source),
        reconcile: reconcileJob,
        estimateFee: (plan) => estimateJobFee(plan, feeRate),
        signer,
        sdk,
        onProgress,
        signal,
        encoderPacer: encoderPacerFor(chainSdk),
        ads: { vault, counts: adsCounts },
        paidElsewhere: (batchIndex) => paidElsewhere(store, runnable.jobId, batchIndex, { vault, sdkRegistry }),
        coins: coins?.(runnable.chain),
    });
}

// A P2SH or P2WSH batch carries its action in the reveal, so a commit out with
// no reveal behind it has paid for a carrier and delivered nothing yet.
function awaitsChunkReveal(batch) {
    return isUnrevealedChunk(batch) && (batch.state === 'broadcast' || batch.state === 'confirmed');
}

function sent(batch) {
    return (batch.state === 'broadcast' || batch.state === 'confirmed') && !awaitsChunkReveal(batch);
}

// Only a carrier in a block delivers its slice: a relayed carrier can still
// drop out of the mempool, so a job with one stays listed while its wait
// resends the stored bytes or stops the batch for the operator.
function mined(batch) {
    return batch.state === 'skipped' || (batch.state === 'confirmed' && !awaitsChunkReveal(batch))
        || (Number.isSafeInteger(batch.indexerCarrierBlock) && batch.indexerCarrierBlock >= 0);
}

// A batch left out has nothing to land: other jobs made its payments.
function landed(batch) {
    return batch.state === 'skipped' || (hasIndexerVerdict(batch) && !awaitsChunkReveal(batch));
}

// The page names people only for a job of one batch.
function peopleCount(job, batch) {
    return job.batches.length === 1
        ? largeMultiSendPeopleCount(batch.actionString, storedChain(job).chainId)
        : null;
}

function publicBatches(job) {
    if (!Array.isArray(job.batches)) return [];
    return job.batches.filter((batch) => batch && typeof batch === 'object').map((batch) => ({
        index: batch.index,
        state: awaitsChunkReveal(batch) ? 'awaiting-reveal' : batch.state,
        fundingTxid: typeof batch.fundingTxid === 'string' && batch.fundingTxid
            ? batch.fundingTxid
            : null,
        fundingState: batch.fundingState === 'signed' || batch.fundingState === 'broadcast'
            ? batch.fundingState
            : null,
        commitConfirmed: batch.commitConfirmed === true,
        rowCount: Number.isSafeInteger(batch.rowCount) && batch.rowCount > 0
            ? batch.rowCount
            : null,
        peopleCount: peopleCount(job, batch),
        mined: mined(batch),
        ...(batch.state === 'broadcast' && batch.absentTxid ? { missing: true } : {}),
        txids: Array.isArray(batch.txids) ? [...batch.txids] : [],
    }));
}

// A damaged job is held as it is: it never reads complete and is never run.
function damagedStatus(job) {
    return {
        state: 'needs-attention',
        running: false,
        batchIndex: 0,
        batchCount: 0,
        batches: publicBatches(job),
        stoppedReason: null,
        failedReason: null,
        attentionReason: null,
    };
}

function publicStatus(job, vault) {
    if (!hasIntactBatches(job)) return damagedStatus(job);
    const batches = publicBatches(job);
    const stopped = job.batches.find((batch) => batch.state === 'stopped');
    const failed = job.batches.find((batch) => batch.state === 'failed');
    const attention = job.batches.find((batch) => batch.state === 'needs-attention');
    const firstPending = job.batches.find((batch) => !mined(batch));
    // Complete means the indexer accepted every SEND, not that every carrier was mined.
    const complete = job.batches.every(landed);
    let state = complete ? 'complete' : 'running';
    if (attention) state = 'needs-attention';
    if (stopped) state = 'stopped';
    if (failed) state = 'failed';
    const leftOut = leftOutCount(job);
    return {
        state,
        running: hasLiveRun(job.jobId, vault),
        batchIndex: (firstPending ?? job.batches.at(-1))?.index ?? 0,
        batchCount: job.batches.length,
        batches,
        stoppedReason: stopped?.stopReason ?? stopped?.stoppedReason ?? null,
        failedReason: failed?.failedReason ?? null,
        attentionReason: attention?.attentionReason ?? null,
        ...(leftOut > 0 ? { leftOut } : {}),
        ...(state === 'running' && !hasFeeRate(job) ? { needsFeeRate: true } : {}),
    };
}

// Estimate a stored job at the rate its owner is choosing for it.
async function estimateStoredJob(req, vault) {
    const caller = 'largeMultiSend.estimate';
    const job = await storedJob(req, vault, caller);
    assertIntact(job, caller);
    if (!hasFeeRate(req)) throw new TypeError(`${caller}: feeRate must be positive`);
    return { ...estimateJobFee(job.approvedPlan, Number(req.feeRate)), jobId: job.jobId };
}

export function handleLargeMultiSendEstimate(req, deps) {
    if (req?.jobId != null) return estimateStoredJob(req, deps?.vault);
    const { feeRate, plan } = planForRequest(req, deps, 'largeMultiSend.estimate');
    return {
        ...estimateJobFee(plan, feeRate),
        jobId: plan.jobId,
        listComparisonIds: largeMultiSendComparisonIds(plan),
    };
}

// Read whether a job its owner ended was ended before it signed anything.
function endedUnused(job) {
    return Boolean(job?.endedAt) && Array.isArray(job.batches)
        && job.batches.every((batch) => !batch.signedHex && !(batch.txids?.length > 0)
            && !(batch.replacedTxids?.length > 0));
}

// Read whether a list was sent to its end, or ended, stopped or refused before it.
function isFinished(job) {
    return hasIntactBatches(job) && (!canStillRun(job) || job.batches.every(landed));
}

/**
 * Name the job a list starts. The same list gives the same name, so a list that
 * was sent before, or cannot go on, gets the next free one and can be paid again.
 *
 * @param {object} vault
 * @param {string} walletId
 * @param {string} jobId  the name its plan gives it
 * @returns {Promise<string>}
 */
export async function largeMultiSendStartId(vault, walletId, jobId) {
    const store = storeFor(vault, walletId);
    for (let round = 1; ; round += 1) {
        const id = round === 1 ? jobId : `${jobId}-${round}`;
        const stored = await store.get(id);
        if (!stored || endedUnused(stored) || !isFinished(stored)) return id;
    }
}

export async function handleLargeMultiSendStart(req, deps) {
    const { walletId, from, feeRate, plan: listPlan } = planForRequest(req, deps, 'largeMultiSend.start');
    assertSignerCanRunJob(deps?.signer, listPlan);
    const source = await executionSource(deps, walletId, from, { carrier: listPlan.carrier });
    const store = storeFor(deps?.vault, walletId);
    const { run, jobId } = await inOrder(async () => {
        const plan = { ...listPlan, jobId: await largeMultiSendStartId(deps.vault, walletId, listPlan.jobId) };
        const stored = await store.get(plan.jobId);
        // A list its owner ended before anything was signed starts over.
        if (endedUnused(stored)) await store.remove(plan.jobId);
        let job = await store.create(plan, { feeRate, executionSource: source, asksAboutEarlier: true });
        assertIntact(job, 'largeMultiSend.start');
        const live = liveRun(plan.jobId, deps);
        const chosen = job.feeRate === feeRate
            && JSON.stringify(job.executionSource) === JSON.stringify(source);
        // Leave the stored record to a run already going, which saves its own progress.
        if (!chosen && !live) {
            job = { ...runnableJob(job), feeRate, executionSource: source };
            await (await runnerStore(store, plan.jobId)).put(job);
        }
        // Another send may have paid someone on it, which has to be read first.
        if (!live && !await settlePriorPayments(store, plan.jobId, deps.vault)) return { jobId: plan.jobId };
        return { jobId: plan.jobId, run: execute(job, store, deps, { feeRate }) };
    });
    if (run) {
        await run;
        return { jobId };
    }
    await checkElsewhere(store, jobId, deps);
    const checked = await inOrder(async () => {
        const job = liveRun(jobId, deps)
            ? await store.get(jobId) : await settlePriorPayments(store, jobId, deps.vault);
        return { run: job && execute(job, store, deps, { feeRate }) };
    });
    await checked.run;
    return { jobId };
}

// Jobs whose set-aside coin was last read as spent by another transaction. It is
// a reading, not a fact about the job, so it is read again and never stored.
const coinTakenJobs = new WeakMap();

function coinTakenIn(vault) {
    if (!coinTakenJobs.has(vault)) coinTakenJobs.set(vault, new Set());
    return coinTakenJobs.get(vault);
}

async function readCoinTaken(job, sdk) {
    const batch = job.batches.find((entry) => !mined(entry));
    if (batch?.state !== 'planned' && batch?.state !== 'signed') return false;
    for (let read = 0; read < 2; read += 1) {
        const state = await setAsideCoinState({
            batch,
            address: storedSourceAddress(job),
            utxos: async (address) => {
                try { return utxoListOf(await sdk.encoder.getUTXOs(address)); } catch { return null; }
            },
            presence: (txid) => presenceOf(sdk, txid),
        });
        if (state !== 'taken') return false;
    }
    return true;
}

// Add what the owner has to know before a job that is not running can go on, and
// who is not paid yet when it cannot. The people themselves come only on request:
// a page that follows a job reads its status every few seconds.
async function withResumeChecks(status, job, vault, { people = false } = {}) {
    const paused = status.state === 'running' && !status.running && canStillRun(job);
    if (!hasIntactBatches(job)) return status;
    const over = isOver(job);
    if (!paused && !over) return people ? { ...status, people: { leftOut: peopleLeftOut(job) } } : status;
    const coinTaken = paused && coinTakenIn(vault).has(job.jobId);
    const store = storeFor(vault, job.walletId);
    const record = await pendingRecordFor(store, job.jobId);
    const { found, groups } = peopleLeft(await store.collection.list(), record?.id, {
        ...comparison(vault),
        goesOn: paused && !coinTaken,
    });
    const next = { ...status };
    if (coinTaken || job.coinTakenAtEnd) next.coinTaken = true;
    else if (paused && found) {
        const { id, paid, unclear, rest, canSplit, canPayAgain } = found;
        const coming = found.rows.filter((row) => row.answer === 'paid' && row.coming).length;
        next.paidElsewhere = {
            id, paid: paid - coming, coming, unclear, rest, canSplit, ...(canPayAgain ? { canPayAgain } : {}),
        };
    }
    if (groups && (over || next.coinTaken || next.paidElsewhere)) {
        next.left = Object.fromEntries(Object.entries(groups).map(([group, legs]) => [group, legs.length]));
    }
    if (people) next.people = { ...groups, leftOut: peopleLeftOut(job) };
    return next;
}

// How long a paused job shows what was last read before it is read again.
const READ_AGAIN_MS = 20_000;

// Read what a job that is not running needs from the network: whether a paused one
// can go on, and who was paid.
async function checkIdleJob(job, deps) {
    const { jobId, walletId } = job;
    const { vault, sdkRegistry } = deps;
    readingsOf(vault).checkedAt.set(jobId, Date.now());
    if (!canStillRun(job)) {
        await checkElsewhere(storeFor(vault, walletId), jobId, deps);
        return;
    }
    const taken = await readCoinTaken(job, sdkFor(sdkRegistry, storedChain(job).chainId));
    coinTakenIn(vault)[taken && !hasLiveRun(jobId, vault) ? 'add' : 'delete'](jobId);
    // A payment that cannot be read now is read again before an answer is used.
    try { await countSentPayments(jobId, walletId, deps); } catch { /* asked as stored */ }
    await checkElsewhere(storeFor(vault, walletId), jobId, deps);
}

// One wrong answer must not decide for good, so a job that is held back by what
// was read is read again while its page is open. The page does not wait for it.
function checkAgainLater(job, status, deps) {
    if (!hasIntactBatches(job) || hasLiveRun(job.jobId, deps.vault)) return;
    if (isOver(job) ? !(status.left?.unclear > 0) : !status.coinTaken && !status.paidElsewhere) return;
    if (Date.now() - (readingsOf(deps.vault).checkedAt.get(job.jobId) ?? 0) < READ_AGAIN_MS) return;
    checkIdleJob(job, deps).catch(() => { /* the last answer stands until the next read */ });
}

export async function handleLargeMultiSendStatus(req, { vault, sdkRegistry }) {
    let job = await storedJob(req, vault, 'largeMultiSend.status');
    let status = publicStatus(job, vault);
    const paused = status.state === 'running' && !status.running && canStillRun(job);
    if (req.check === true && (paused || (hasIntactBatches(job) && isOver(job)))) {
        await checkIdleJob(job, { vault, sdkRegistry });
        job = await storedJob(req, vault, 'largeMultiSend.status');
        status = publicStatus(job, vault);
    }
    status = await withResumeChecks(status, job, vault, { people: req.people === true });
    checkAgainLater(job, status, { vault, sdkRegistry });
    return status;
}

export async function handleLargeMultiSendResume(req, deps) {
    const { walletId, jobId } = requestIdentity(req, 'largeMultiSend.resume');
    const store = storeFor(deps?.vault, walletId);
    if (!liveRun(jobId, deps)) await checkElsewhere(store, jobId, deps);
    const reads = req.answer && !liveRun(jobId, deps) ? await readsForAnswer(store, jobId, deps) : null;
    const { run, held } = await inOrder(async () => {
        let job = await storedJob(req, deps?.vault, 'largeMultiSend.resume');
        assertIntact(job, 'largeMultiSend.resume');
        // A job its owner ended sends nothing more, also not what the network dropped.
        if (job.endedAt) return { held: 'ended' };
        const source = await resumeSource(job, deps, walletId);
        if (!liveRun(jobId, deps)) {
            job = await settlePriorPayments(store, jobId, deps.vault, { answer: req.answer, reads });
            if (!job) return {};
            coinTakenIn(deps.vault).delete(jobId);
        }
        if (!hasFeeRate(job)) job = await store.setFeeRate(jobId, req.feeRate);
        return { run: execute(job, store, deps, { source }) };
    });
    const done = await run;
    // Tell the page why a job stays where it was.
    const why = held ?? (done?.setupLost ? 'setupLost' : null);
    return { jobId, ...(why ? { held: why } : {}) };
}

/** End a job that is not running: it sends nothing more and frees its coins. */
export async function handleLargeMultiSendEnd(req, { vault }) {
    const caller = 'largeMultiSend.end';
    const { walletId, jobId } = requestIdentity(req, caller);
    return inOrder(async () => {
        const job = await storedJob(req, vault, caller);
        assertIntact(job, caller);
        if (hasLiveRun(jobId, vault)) throw new Error(`${caller}: the job is still running`);
        if (!job.endedAt) {
            const store = storeFor(vault, walletId);
            const record = await pendingRecordFor(store, jobId);
            await saveJob(store, record.id, {
                ...endedJob(job, new Date().toISOString()),
                ...(coinTakenIn(vault).has(jobId) ? { coinTakenAtEnd: true } : {}),
            });
        }
        return { jobId };
    });
}

// Name the stored chain, or nothing for an old job that has none.
function storedChain(job) {
    const chainId = job.chain ?? job.approvedPlan?.chain;
    return typeof chainId === 'string' && chainId ? { chainId } : {};
}

export async function handleLargeMultiSendList(req, { vault }) {
    const walletId = requireText(req?.walletId, 'walletId', 'largeMultiSend.list');
    // A job its owner ended has nothing left to offer.
    const jobs = (await storeFor(vault, walletId).list()).filter((job) => !job.endedAt);
    // List stopped jobs after the ones that can go on, and damaged ones last, so the
    // page offers the ones that can go on first.
    const rank = (job) => (canStillRun(job) ? 0 : hasIntactBatches(job) ? 1 : 2);
    const ordered = [...jobs].sort((one, other) => rank(one) - rank(other));
    return {
        jobs: ordered
            .map((job) => ({
                jobId: job.jobId,
                ...storedChain(job),
                listComparisonIds: largeMultiSendComparisonIds(job.approvedPlan ?? job),
                ...publicStatus(job, vault),
            }))
            .filter((job) => job.state !== 'complete'),
    };
}
