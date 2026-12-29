// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addressBelongsToWallet, importedAddressIdsFor } from '../_importedAddressIds.js';
import { sendBatchCapacity } from '../sendBatchCapacity.js';
import { signerSupportsEnvelopeReveal } from '../signerCapability.js';
import { assertSignerCanRunJob } from './signerLane.js';
import {
    createJobStore,
    hasFeeRate,
    hasIndexerVerdict,
    hasIntactBatches,
    LARGE_MULTI_SEND_JOB_KIND,
} from './jobStore.js';
import {
    estimateJobFee,
    largeMultiSendComparisonIds,
    largeMultiSendPeopleCount,
    planBatches,
} from './planBatches.js';
import { assertNotAborted, createEncoderPacer } from './encoderPacing.js';
import { reconcileJob } from './reconcileJob.js';
import { runJob } from './runJob.js';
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

async function executeOnce(job, store, {
    sdkRegistry, signer, onProgress, vault, chainRegistry, signal, source,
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
    });
}

// A P2SH or P2WSH batch carries its action in the reveal, so a commit out with
// no reveal behind it has paid for a carrier and delivered nothing yet.
function awaitsChunkReveal(batch) {
    const encoding = String(batch?.encoding || '').toUpperCase();
    return (encoding === 'P2SH' || encoding === 'P2WSH') && !batch.revealTxHex
        && (batch.state === 'broadcast' || batch.state === 'confirmed');
}

function sent(batch) {
    return (batch.state === 'broadcast' || batch.state === 'confirmed') && !awaitsChunkReveal(batch);
}

// Only a carrier in a block delivers its slice: a relayed carrier can still
// drop out of the mempool, so a job with one stays listed while its wait
// resends the stored bytes or stops the batch for the operator.
function mined(batch) {
    return (batch.state === 'confirmed' && !awaitsChunkReveal(batch))
        || (Number.isSafeInteger(batch.indexerCarrierBlock) && batch.indexerCarrierBlock >= 0);
}

function landed(batch) {
    return hasIndexerVerdict(batch) && !awaitsChunkReveal(batch);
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
    return {
        state,
        running: hasLiveRun(job.jobId, vault),
        batchIndex: (firstPending ?? job.batches.at(-1))?.index ?? 0,
        batchCount: job.batches.length,
        batches,
        stoppedReason: stopped?.stopReason ?? stopped?.stoppedReason ?? null,
        failedReason: failed?.failedReason ?? null,
        attentionReason: attention?.attentionReason ?? null,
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

export async function handleLargeMultiSendStart(req, deps) {
    const { walletId, from, feeRate, plan } = planForRequest(req, deps, 'largeMultiSend.start');
    assertSignerCanRunJob(deps?.signer, plan);
    const source = await executionSource(deps, walletId, from, { carrier: plan.carrier });
    const store = storeFor(deps?.vault, walletId);
    let job = await store.create(plan, { feeRate, executionSource: source });
    assertIntact(job, 'largeMultiSend.start');
    const chosen = job.feeRate === feeRate
        && JSON.stringify(job.executionSource) === JSON.stringify(source);
    // Leave the stored record to a run already going, which saves its own progress.
    if (!chosen && !liveRun(plan.jobId, deps)) {
        job = { ...runnableJob(job), feeRate, executionSource: source };
        await (await runnerStore(store, plan.jobId)).put(job);
    }
    await execute(job, store, deps, { feeRate });
    return { jobId: plan.jobId };
}

export async function handleLargeMultiSendStatus(req, { vault }) {
    return publicStatus(await storedJob(req, vault, 'largeMultiSend.status'), vault);
}

export async function handleLargeMultiSendResume(req, deps) {
    const { walletId, jobId } = requestIdentity(req, 'largeMultiSend.resume');
    const store = storeFor(deps?.vault, walletId);
    let job = await storedJob(req, deps?.vault, 'largeMultiSend.resume');
    assertIntact(job, 'largeMultiSend.resume');
    const source = await resumeSource(job, deps, walletId);
    if (!hasFeeRate(job)) job = await store.setFeeRate(jobId, req.feeRate);
    await execute(job, store, deps, { source });
    return { jobId };
}

// Name the stored chain, or nothing for an old job that has none.
function storedChain(job) {
    const chainId = job.chain ?? job.approvedPlan?.chain;
    return typeof chainId === 'string' && chainId ? { chainId } : {};
}

export async function handleLargeMultiSendList(req, { vault }) {
    const walletId = requireText(req?.walletId, 'walletId', 'largeMultiSend.list');
    const jobs = await storeFor(vault, walletId).list();
    // List damaged jobs last, so the page offers the ones that can go on first.
    const ordered = [...jobs.filter(hasIntactBatches), ...jobs.filter((job) => !hasIntactBatches(job))];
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
