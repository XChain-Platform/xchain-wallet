// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { multipartFundingEncoderOpts } from '../multipartFundingOpts.js';
import {
    assertCarrierBinding,
    assertPhaseFundingBound,
} from 'xchain-sdk/src/carrier/bind_action_carrier.js';
import { assertRevealInputsBound } from 'xchain-sdk/src/carrier/bind_reveal_inputs.js';
import { hexToBytes } from '@noble/hashes/utils';
import { matchFundingOutputs } from '../multipartFundingMatch.js';
import { isAlreadyOnNetworkRejection, isSpendConflictRejection } from '../broadcastPermanence.js';
import { checkEnvelopeReveal } from '../envelopeRevealCheck.js';
import { checkInputLiveness } from '../inputLiveness.js';
import {
    inclusionOf, indexedActionsOf, sendLegVerdictOf, utxoListOf,
} from '../txInclusionProbe.js';
import { sendBatchEncoderOptions } from '../sendBatchCapacity.js';
import { assertSelfFundingBuild, assertSpendBound } from '../buildGuards/ownSpend.js';
import { resolveDustThreshold } from '../../sdk/nativeFeePreflight.js';
import { assertSignerCanRunJob, assertSignerCanSignCommit } from './signerLane.js';
import { parseRawTx } from '../../signers/verifySignedTx.js';
import { hasIndexerVerdict, isUnrevealedChunk } from './jobStore.js';
import { setAsideCoinState } from './setAsideCoin.js';
import { commitAdsStep, releaseAdsBookingScopes } from '../ads.js';
import { MAX_FUNDING_OUTPUTS } from './jobCost.js';
import {
    abortError,
    assertNotAborted,
    createEncoderPacer,
    RATE_LIMIT_MAX_ATTEMPTS,
    rateLimitWaitSeconds,
    wait,
    withPacedEncoder,
} from './encoderPacing.js';
import { isTrackerNotReadyError } from '../waitForTrackerReady.js';

const TXID = /^[0-9a-f]{64}$/i;
const CONFIRMATION_POLL_MS = 15_000;
// Allow one 8,000-leg block four times the measured 45-minute 2,000-leg bound,
// plus an hour for load, before a motionless processed tip needs attention.
export const INDEXER_STALL_WINDOW_MS = 4 * 60 * 60_000;
export const INDEXER_CAUGHT_UP_REASON = 'LARGE_MULTI_SEND_INDEXER_CAUGHT_UP_NO_VERDICT';
export const INDEXER_STALLED_REASON = 'LARGE_MULTI_SEND_INDEXER_STALLED';
// The encoder allows 60 requests a minute per client across every method, so a
// once-a-second poll alone would spend the whole budget and refuse the next build.
const FUNDING_CHANGE_POLL_MS = 5_000;
const FUNDING_CHANGE_TIMEOUT_MS = 120_000;
// Long enough for a reconcile read to sit out one Retry-After in the pacer.
const RECONCILE_READ_TIMEOUT_MS = 130_000;
const FUNDING_UTXO_READ_TIMEOUT = Symbol('funding-utxo-read-timeout');
const INDEXER_VERDICT_READ_ERROR = Symbol('indexer-verdict-read-error');
// The encoder holds a build's inputs for five minutes, and the id that frees
// them early travels only in the build reply. When that reply is lost a rebuild
// is refused until the hold lapses, so a build sits the refusal out for one
// hold plus a margin, at a widening interval, instead of failing the run.
export const INPUTS_RESERVED_WAIT_MS = 6 * 60_000;
const INPUTS_RESERVED_POLL_MS = Object.freeze([15_000, 30_000, 60_000]);
const INPUTS_RESERVED_REFUSAL = /reserved by a transaction built in the last \d+ minutes|refusing to rebuild a transaction identical to one built in the last \d+ minutes/i;
// A tracker refresh can briefly hide a transaction it already accepted. Seven
// spaced retries over 60 seconds wait through that bounded handoff without
// turning a terminal refusal into an unbounded job.
export const MEMPOOL_RECONVERGENCE_WAIT_MS = 60_000;
const MEMPOOL_RECONVERGENCE_POLL_MS = Object.freeze([5_000, 5_000, 10_000, 10_000]);

// A relayed carrier the node later drops from its mempool never reaches a block,
// so the wait for it resends its stored bytes. The encoder answers "unknown" only
// once its tracker has committed the node's tip and the node's mempool misses the
// transaction; a carrier waiting on a slow block reads "mempool", so block times
// alone never start a resend, however long a BTC block takes. The bound covers a
// node reloading its mempool after a restart, a reorg briefly returning
// transactions, and a second node behind the encoder that has not seen the
// carrier yet. Ten minutes (one BTC target interval, ten DOGE ones) outlasts all
// three, and four reads (one per poll) keep one odd read from starting it. A read
// that finds the carrier again restarts the count.
export const EVICTED_ABSENT_READS = 4;
export const EVICTED_ABSENT_MS = 10 * 60_000;
// Resends of one transaction before its batch stops for the operator: a carrier
// the node keeps dropping, or keeps refusing (a fee below the mempool minimum),
// needs a decision the job cannot make, such as a fee bump.
export const EVICTED_RESEND_LIMIT = 3;
// Stop reasons for a batch whose evicted carrier the job will not resend.
export const STOP_EVICTED_INPUT_SPENT = 'evicted-input-spent';
export const STOP_EVICTED_FUNDING_MISSING = 'evicted-funding-missing';
export const STOP_EVICTED_RESEND_LIMIT = 'evicted-resend-limit';
// The reads that clear a resend (the funding outpoint, the commit) stayed
// unanswered for another full bound, so the job cannot tell a resend is safe.
export const STOP_EVICTED_INPUT_UNCHECKED = 'evicted-input-unchecked';
// Another transaction spent the coin set aside for a batch that never went out.
export const STOP_SET_ASIDE_COIN_TAKEN = 'set-aside-coin-taken';
// A tracker can hide a coin for up to a minute after its transaction goes out, so
// a coin whose funding is not in a block must stay unlisted for longer than that.
const COIN_TAKEN_READS = 2;

const DEFAULT_CONFIRMATION_POLICY = Object.freeze({
    pollMs: CONFIRMATION_POLL_MS,
    absentReads: EVICTED_ABSENT_READS,
    absentMs: EVICTED_ABSENT_MS,
    resendLimit: EVICTED_RESEND_LIMIT,
});

function confirmationReader(sdk) {
    const encoderGetTxBlock = sdk?.encoder?.getTxBlock;
    if (typeof encoderGetTxBlock === 'function') {
        return (txid) => encoderGetTxBlock.call(sdk.encoder, txid);
    }
    const sdkGetTxBlock = sdk?.getTxBlock;
    if (typeof sdkGetTxBlock === 'function') {
        return (txid) => sdkGetTxBlock.call(sdk, txid);
    }
    const getTransaction = sdk?.getTransaction;
    if (typeof getTransaction === 'function') {
        return (txid) => getTransaction.call(sdk, txid, 'tx_hash');
    }
    return null;
}

// The explorer transaction record, which lists the actions the indexer
// recorded for the transaction.
function indexerReader(sdk) {
    const getTransaction = sdk?.getTransaction;
    if (typeof getTransaction !== 'function') return null;
    return (txid) => getTransaction.call(sdk, txid, 'tx_hash');
}

// The explorer action record, which lists every SEND leg with its own status.
function actionReader(sdk) {
    const getAction = sdk?.getAction;
    if (typeof getAction !== 'function') return null;
    return (actionIndex) => getAction.call(sdk, actionIndex);
}

// Read the explorer's highest fully processed block from /{coin}/api/status.
function indexerTipReader(sdk) {
    if (typeof sdk?.getStatus !== 'function') return null;
    const coin = typeof sdk?.explorer?.coin === 'string' ? sdk.explorer.coin : null;
    return async () => {
        const reply = await sdk.getStatus();
        const status = reply?.data && typeof reply.data === 'object' ? reply.data : reply;
        const tips = status?.last_block;
        if (!tips || typeof tips !== 'object' || Array.isArray(tips)) return null;
        if (coin) {
            if (tips[coin] == null) return null;
            const own = Number(tips[coin]);
            return Number.isSafeInteger(own) && own >= 0 ? own : null;
        }
        const values = Object.values(tips)
            .filter((value) => value != null)
            .map(Number)
            .filter((value) => Number.isSafeInteger(value) && value >= 0);
        return values.length === 1 ? values[0] : null;
    };
}

// The encoder's get_tx_status, which the SDK reaches only through its generic call.
function txStatusReader(sdk) {
    const encoder = sdk?.encoder;
    if (typeof encoder?.getTxStatus === 'function') return (txid) => encoder.getTxStatus(txid);
    if (typeof encoder?.rpc === 'function') return (txid) => encoder.rpc('get_tx_status', { txid });
    return null;
}

function confirmationPolicy(overrides) {
    const policy = { ...DEFAULT_CONFIRMATION_POLICY };
    for (const name of Object.keys(policy)) {
        const value = overrides?.[name];
        if (Number.isFinite(value) && value >= 0) policy[name] = value;
    }
    return policy;
}

async function abortable(read, signal) {
    assertNotAborted(signal);
    if (!signal) return read;
    return new Promise((resolve, reject) => {
        function cancelled() {
            signal.removeEventListener('abort', cancelled);
            reject(abortError(signal));
        }
        signal.addEventListener('abort', cancelled, { once: true });
        Promise.resolve(read).then(
            (value) => {
                signal.removeEventListener('abort', cancelled);
                resolve(value);
            },
            (error) => {
                signal.removeEventListener('abort', cancelled);
                reject(error);
            },
        );
    });
}

async function report(onProgress, phase, data = {}) {
    if (typeof onProgress === 'function') await onProgress(phase, data);
}

function adsScope(ctx) {
    return `largeMultiSend:${ctx.job.jobId}:transactions`;
}

async function bookTx(ctx, txid) {
    if (!ctx.ads?.counts || typeof txid !== 'string' || !TXID.test(txid)) return;
    try {
        await commitAdsStep({
            vault: ctx.ads.vault,
            mainnet: true,
            bookingScope: adsScope(ctx),
            bookingKey: txid.toLowerCase(),
        });
    } catch (error) {
        ctx.adsBookingFailed = true;
        await report(ctx.onProgress, 'ads-commit-failed', {
            jobId: ctx.job.jobId,
            txid,
            error: error && error.message ? String(error.message) : String(error),
        });
    }
}

function isInputsReservedRefusal(error) {
    const code = String(error?.code ?? error?.details?.code ?? '');
    if (code === 'INPUT_RESERVED' || code === 'DUPLICATE_TRANSACTION') return true;
    return INPUTS_RESERVED_REFUSAL.test(String(error?.message ?? ''));
}

export function isMempoolReconvergenceRefusal(error) {
    return isTrackerNotReadyError(error);
}

// Runs an encoder build, waiting out transient tracker refreshes and a refusal
// that names inputs an earlier build still holds. Each retry remains inside the
// build call, before its answer can be checked, signed, journaled, or relayed.
async function buildPastHeldInputs(ctx, method, build) {
    let heldDeadline = null;
    let reconvergenceDeadline = null;
    let reconvergenceAttempt = 0;
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await build();
        } catch (error) {
            if (ctx.signal?.aborted) throw abortError(ctx.signal);
            const now = Date.now();
            if (isMempoolReconvergenceRefusal(error)) {
                reconvergenceDeadline ??= now + MEMPOOL_RECONVERGENCE_WAIT_MS;
                const remaining = reconvergenceDeadline - now;
                if (remaining <= 0) throw error;
                reconvergenceAttempt += 1;
                const step = MEMPOOL_RECONVERGENCE_POLL_MS[
                    Math.min(reconvergenceAttempt, MEMPOOL_RECONVERGENCE_POLL_MS.length) - 1
                ];
                const pause = Math.min(step, remaining);
                await report(ctx.onProgress, 'mempool-reconverging', {
                    method, attempt: reconvergenceAttempt, retryInSeconds: Math.ceil(pause / 1000),
                });
                await wait(pause, ctx.signal);
                continue;
            }
            reconvergenceDeadline = null;
            reconvergenceAttempt = 0;
            if (!isInputsReservedRefusal(error)) throw error;
            heldDeadline ??= now + INPUTS_RESERVED_WAIT_MS;
            const remaining = heldDeadline - now;
            if (remaining <= 0) throw error;
            const step = INPUTS_RESERVED_POLL_MS[Math.min(attempt, INPUTS_RESERVED_POLL_MS.length) - 1];
            const pause = Math.min(step, remaining);
            await report(ctx.onProgress, 'inputs-reserved', {
                method, attempt, retryInSeconds: Math.ceil(pause / 1000),
            });
            await wait(pause, ctx.signal);
        }
    }
}

async function minedTx(ctx, txid) {
    if (typeof txid !== 'string' || txid.length === 0 || !ctx.readConfirmation) return false;
    try {
        return Boolean(inclusionOf(await abortable(ctx.readConfirmation(txid), ctx.signal)));
    } catch {
        if (ctx.signal?.aborted) throw abortError(ctx.signal);
        return false;
    }
}

// A node refuses a resent transaction it already mined once every output is
// spent ("missing or spent"), so on a re-send a refusal for a txid a block
// already carries is delivery, not failure. Any other refusal surfaces with the
// bytes kept, and a first send never takes this path.
async function relay(ctx, txHex, txid, { resend = false, reveal = false } = {}) {
    try {
        if (reveal) await sendReveal(ctx, txHex, txid);
        else await ctx.sdk.encoder.broadcastTx(txHex);
    } catch (error) {
        if (!isAlreadyOnNetworkRejection(error)) {
            if (ctx.signal?.aborted) throw abortError(ctx.signal);
            if (!(resend && await minedTx(ctx, txid))) throw error;
        }
    }
    await bookTx(ctx, txid);
}

// Read where the node holds a reveal, asking again while the answer is unreadable.
async function revealPresence(ctx, txid) {
    const read = txStatusReader({ encoder: ctx.pollEncoder });
    for (let attempt = 1; read && attempt <= RATE_LIMIT_MAX_ATTEMPTS; attempt += 1) {
        const presence = await txPresence(ctx, txid, read);
        if (presence !== null) return presence;
        if (attempt < RATE_LIMIT_MAX_ATTEMPTS) await wait(ctx.policy.pollMs, ctx.signal);
    }
    return await minedTx(ctx, txid) ? 'chain' : null;
}

// Check every 429 against the node, which may have taken the reveal before it: held
// means sent, absent sends the same bytes again, and unreadable throws.
async function sendReveal(ctx, txHex, txid) {
    for (let attempt = 1; ; attempt += 1) {
        try {
            await ctx.pollEncoder.broadcastTx(txHex);
            return;
        } catch (error) {
            const seconds = rateLimitWaitSeconds(error);
            if (seconds === null) throw error;
            const last = attempt >= RATE_LIMIT_MAX_ATTEMPTS;
            if (!last) {
                await report(ctx.onProgress, 'rate-limited', {
                    method: 'broadcast_tx', retryAfterSeconds: seconds, attempt,
                });
            }
            const presence = await revealPresence(ctx, txid);
            if (presence === 'mempool' || presence === 'chain') return;
            if (presence !== 'absent' || last) throw error;
        }
    }
}

function cloneJob(job) {
    return {
        ...job,
        batches: job.batches.map((batch) => ({ state: 'planned', ...batch })),
    };
}

async function readJob(store, supplied) {
    const read = store?.getJob ?? store?.get;
    if (typeof read !== 'function') return cloneJob(supplied);
    const stored = await read.call(store, supplied.jobId);
    return cloneJob(stored ?? supplied);
}

async function writeJob(store, job) {
    const write = store?.putJob ?? store?.put ?? store?.saveJob ?? store?.save;
    if (typeof write !== 'function') {
        throw new TypeError('runJob: store must provide putJob, put, saveJob or save');
    }
    await write.call(store, job);
    return job;
}

async function patchBatch(ctx, index, patch) {
    const batches = ctx.job.batches.map((batch) => (
        batch.index === index ? { ...batch, ...patch } : batch
    ));
    ctx.job = await writeJob(ctx.store, { ...ctx.job, batches });
    return ctx.job.batches.find((batch) => batch.index === index);
}

async function patchBatches(ctx, patches) {
    const batches = ctx.job.batches.map((batch) => (
        patches.has(batch.index) ? { ...batch, ...patches.get(batch.index) } : batch
    ));
    ctx.job = await writeJob(ctx.store, { ...ctx.job, batches });
}

function sourceOf(job) {
    if (typeof job.from === 'string') {
        return { address: job.from, publicKey: job.publicKey };
    }
    return job.from;
}

function sourceAddressType(ctx) {
    const declared = ctx.source.addressType ?? ctx.source.type;
    if (typeof declared === 'string' && declared.length > 0) return declared.toLowerCase();
    const owner = typeof ctx.sdk?.wallet?.validateAddress === 'function' ? ctx.sdk.wallet : ctx.sdk;
    const validate = owner?.validateAddress;
    if (typeof validate !== 'function') {
        const address = String(ctx.source.address || '').toLowerCase();
        if (/^(bc|tb|bcrt|ltc|tltc|rltc)1q/.test(address)) return 'p2wpkh';
        if (/^(bc|tb|bcrt|ltc|tltc|rltc)1p/.test(address)) return 'p2tr';
        return 'unknown';
    }
    try {
        const checked = validate.call(owner, ctx.source.address);
        return checked?.valid === true && typeof checked.type === 'string' && checked.type.length > 0
            ? checked.type.toLowerCase()
            : 'unknown';
    } catch {
        return 'unknown';
    }
}

function carrierNetwork(ctx) {
    const resolveNet = ctx.sdk?.wallet?.resolveNet;
    if (typeof resolveNet === 'function') {
        try { return resolveNet.call(ctx.sdk.wallet); } catch {}
    }
    return ctx.sdk.config?.network ?? ctx.job.chain;
}

async function highFeeRate(sdk) {
    const owner = typeof sdk?.getFeeTiers === 'function' ? sdk : sdk?.encoder;
    const read = owner?.getFeeTiers ?? owner?.estimate_fee;
    if (typeof read !== 'function') throw new Error('runJob: SDK fee rate is required');
    const tiers = await read.call(owner);
    const high = tiers?.high?.rate ?? tiers?.high;
    if (!Number.isFinite(high) || high <= 0) throw new Error('runJob: invalid high fee rate');
    return Number(high);
}

function exactPositive(value, label) {
    const number = typeof value === 'object' && value !== null
        ? (value.fundingValue ?? value.outputValue ?? value.required ?? value.value
            ?? value.total ?? value.fee)
        : value;
    if (!Number.isSafeInteger(number) || number <= 0) {
        throw new TypeError(`runJob: invalid funding value for batch ${label}`);
    }
    return number;
}

function quoteValues(quote, batches) {
    const values = Array.isArray(quote)
        ? quote
        : (quote?.batchValues ?? quote?.outputs ?? quote?.batches ?? quote?.batchFees);
    if (!Array.isArray(values) || values.length !== batches.length) {
        throw new TypeError('runJob: fee estimate must contain one funding value per batch');
    }
    return batches.map((batch, position) => {
        if (quote?.batches && values.every((value) => value && typeof value === 'object')) {
            const matched = values.find((value) => value.index === batch.index) ?? values[position];
            return exactPositive(matched, batch.index);
        }
        return exactPositive(values[position], batch.index);
    });
}

function normalizeOutput(output, index) {
    return {
        vout: Number(output.vout ?? output.index ?? output.n ?? index),
        address: output.address ?? output.scriptPubKey?.address,
        value: output.value,
        scriptPubKey: typeof output.scriptPubKey === 'string'
            ? output.scriptPubKey
            : (output.scriptPubKey?.hex ?? output.scriptPubKeyHex ?? output.script),
    };
}

function fundingOutputs(sdk, encoded, signed) {
    const direct = signed.outputs ?? encoded.outputs;
    if (Array.isArray(direct)) return direct.map(normalizeOutput);
    const decomposed = sdk.wallet.decomposePsbt(encoded.psbt);
    return (decomposed.outputs || []).map(normalizeOutput);
}

function signingPaths(sdk, psbtHex, source) {
    const key = source.derivationPath
        ? { path: source.derivationPath }
        : { addressId: source.addressId };
    let count = 1;
    try { count = Math.max(1, sdk.wallet.decomposePsbt(psbtHex).inputs.length); } catch {}
    return Array.from({ length: count }, (_unused, inputIndex) => ({ ...key, inputIndex }));
}

async function sign(ctx, psbtHex, extra = {}) {
    return ctx.signer.signPsbt({
        psbtHex,
        chainId: ctx.job.chain,
        signingPaths: signingPaths(ctx.sdk, psbtHex, ctx.source),
        ...extra,
    });
}

async function persistFundingWave(ctx, batches, outputs, signed) {
    const patches = new Map(batches.map((batch, position) => [batch.index, {
        fundingOutpoint: outputs[position],
        fundingState: 'signed',
        fundingTxHex: signed.txHex,
        fundingTxid: signed.txid,
    }]));
    await patchBatches(ctx, patches);
    await report(ctx.onProgress, 'funding-signed', {
        batchIndexes: batches.map((batch) => batch.index), txid: signed.txid,
    });
    assertNotAborted(ctx.signal);
    await relay(ctx, signed.txHex, signed.txid);
    const broadcast = new Map(batches.map((batch) => [batch.index, { fundingState: 'broadcast' }]));
    await patchBatches(ctx, broadcast);
    await report(ctx.onProgress, 'funding-broadcast', {
        batchIndexes: batches.map((batch) => batch.index), txid: signed.txid,
    });
    assertNotAborted(ctx.signal);
}

// Whether a block already holds something that spends a batch's funding.
function fundingIsUsed(batch) {
    return batch.state === 'confirmed' || batch.commitConfirmed === true
        || Number.isSafeInteger(batch.indexerCarrierBlock);
}

// Look once for a stored funding transaction and send its stored bytes again
// when the node has lost it and every input is still unspent. Returns 'held',
// 'sent', 'spent' when another transaction took an input, 'unread' when an
// input could not be proven either way, or 'unknown' without a status answer.
async function restoreFunding(ctx, fundingTxid) {
    const batch = ctx.job.batches.find((entry) => (
        entry.fundingTxHex && entry.fundingTxid === fundingTxid
    ));
    if (!batch) return 'unread';
    const presence = await txPresence(ctx, fundingTxid);
    if (presence === null) return 'unknown';
    if (presence !== 'absent') return 'held';
    const { address } = ctx.source;
    const listed = await readUtxos(ctx, address);
    if (!listed) return 'unread';
    let checked;
    try {
        checked = checkInputLiveness({
            inputs: parseRawTx(batch.fundingTxHex).inputs.map((input) => ({ ...input, address })),
            utxosByAddress: { [address]: listed },
        });
    } catch {
        return 'unread';
    }
    if (checked.verdict === 'live') {
        try {
            await relay(ctx, batch.fundingTxHex, fundingTxid, { resend: true });
        } catch (error) {
            if (isSpendConflictRejection(error)) return 'spent';
            throw error;
        }
        return 'sent';
    }
    if (checked.verdict !== 'spent') return 'unread';
    for (const { txid } of checked.spent) {
        const parent = await txPresence(ctx, txid);
        if (parent === 'absent') await restoreFunding(ctx, txid);
        if (parent === null || parent === 'absent') return 'unread';
    }
    // The transaction may have reached the node since the first read, and its
    // own spend hides an input just as another one would.
    return await txPresence(ctx, fundingTxid) === 'absent' ? 'spent' : 'unread';
}

// Keep looking until the funding is out, or the same bad answer has held for
// as long as an absent carrier must stay absent.
async function settleFunding(ctx, { fundingTxid, fundingTxHex, fundingState }) {
    let last = null;
    let since = 0;
    let reads = 0;
    while (true) {
        assertNotAborted(ctx.signal);
        const found = await restoreFunding(ctx, fundingTxid);
        if (found === 'unknown' && fundingState === 'signed') {
            await relay(ctx, fundingTxHex, fundingTxid, { resend: true });
            return 'sent';
        }
        if (found === 'held' && fundingState === 'signed') await bookTx(ctx, fundingTxid);
        if (found !== 'spent' && found !== 'unread') return found;
        if (found !== last) {
            last = found;
            since = Date.now();
            reads = 0;
        }
        reads += 1;
        if (reads >= ctx.policy.absentReads && Date.now() - since >= ctx.policy.absentMs) return found;
        await wait(ctx.policy.pollMs, ctx.signal);
    }
}

// Returns the status that ends the run when a stored funding transaction
// cannot be brought back, or null.
async function resumeFunding(ctx) {
    const pending = new Map();
    const used = new Set(ctx.job.batches.filter(fundingIsUsed).map((batch) => batch.fundingTxid));
    for (const batch of ctx.job.batches) {
        if (!batch.fundingTxHex || batch.state === 'skipped') continue;
        if (batch.fundingState !== 'signed'
            && (batch.fundingState !== 'broadcast' || used.has(batch.fundingTxid))) continue;
        const key = batch.fundingTxid ?? batch.fundingTxHex;
        if (!pending.has(key)) pending.set(key, []);
        pending.get(key).push(batch);
    }
    for (const batches of pending.values()) {
        const found = await settleFunding(ctx, batches[0]);
        if (found === 'spent') {
            await stopEvicted(ctx, batches[0], STOP_EVICTED_INPUT_SPENT);
            return 'stopped';
        }
        if (found === 'unread') {
            await report(ctx.onProgress, 'waiting', {
                batchIndex: batches[0].index, reason: 'funding-unread',
            });
            return 'waiting';
        }
        if (batches[0].fundingState === 'broadcast' && found !== 'sent') continue;
        const patches = new Map(batches.map((batch) => [batch.index, { fundingState: 'broadcast' }]));
        await patchBatches(ctx, patches);
        await report(ctx.onProgress, 'funding-rebroadcast', {
            batchIndexes: batches.map((batch) => batch.index), txid: batches[0].fundingTxid,
        });
    }
    return null;
}

function previousFundingWave(job) {
    const latest = [...job.batches].reverse().find((batch) => (
        batch.fundingOutpoint && typeof batch.fundingTxid === 'string'
    ));
    if (!latest) return null;
    return {
        txid: latest.fundingTxid,
        outputs: job.batches
            .filter((batch) => batch.fundingTxid === latest.fundingTxid)
            .map((batch) => batch.fundingOutpoint),
    };
}

function hasFundingChange(value, wave) {
    const utxos = utxoListOf(value);
    if (!utxos) return false;
    const txid = wave.txid.toLowerCase();
    const fundingVouts = new Set(wave.outputs.map((output) => Number(output.vout)));
    return utxos.some((utxo) => (
        String(utxo?.txid || '').toLowerCase() === txid
        && Number.isInteger(Number(utxo.vout))
        && !fundingVouts.has(Number(utxo.vout))
    ));
}

async function readFundingUtxos(ctx, getUTXOs, timeoutMs) {
    const controller = new AbortController();
    const cancelled = () => controller.abort(ctx.signal?.reason);
    ctx.signal?.addEventListener('abort', cancelled, { once: true });
    try {
        return await Promise.race([
            abortable(
                Promise.resolve().then(() => getUTXOs.call(
                    ctx.pollEncoder,
                    ctx.source.address,
                )),
                controller.signal,
            ),
            wait(timeoutMs, controller.signal).then(() => FUNDING_UTXO_READ_TIMEOUT),
        ]);
    } finally {
        ctx.signal?.removeEventListener('abort', cancelled);
        if (!controller.signal.aborted) controller.abort();
    }
}

// Polls once per FUNDING_CHANGE_POLL_MS. A 429 is not retried inside the read:
// the poll sits out its Retry-After and that wait does not count against the
// timeout, up to RATE_LIMIT_MAX_ATTEMPTS refusals.
async function waitForFundingChange(ctx, wave) {
    const getUTXOs = ctx.pollEncoder?.getUTXOs;
    if (typeof getUTXOs !== 'function') {
        throw new Error('runJob: sdk.encoder.getUTXOs is required between funding waves');
    }
    let deadline = Date.now() + FUNDING_CHANGE_TIMEOUT_MS;
    let refusals = 0;
    while (true) {
        assertNotAborted(ctx.signal);
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        let pause = FUNDING_CHANGE_POLL_MS;
        try {
            const value = await readFundingUtxos(ctx, getUTXOs, remaining);
            if (value === FUNDING_UTXO_READ_TIMEOUT) break;
            if (hasFundingChange(value, wave)) return;
        } catch (error) {
            if (ctx.signal?.aborted) throw abortError(ctx.signal);
            const seconds = rateLimitWaitSeconds(error);
            if (seconds !== null && refusals < RATE_LIMIT_MAX_ATTEMPTS) {
                refusals += 1;
                pause = seconds * 1000;
                deadline += pause;
                await report(ctx.onProgress, 'rate-limited', {
                    method: 'get_utxos', retryAfterSeconds: seconds, attempt: refusals,
                });
            }
        }
        const delay = deadline - Date.now();
        if (delay > 0) await wait(Math.min(pause, delay), ctx.signal);
    }
    throw new Error(
        `runJob: funding transaction ${wave.txid} change output did not appear in source UTXOs within ${FUNDING_CHANGE_TIMEOUT_MS}ms`,
    );
}

async function ensureFunding(ctx) {
    const halted = await resumeFunding(ctx);
    if (halted) return halted;
    const unfunded = ctx.job.batches.filter((batch) => !batch.fundingOutpoint && batch.state !== 'skipped');
    if (unfunded.length === 0) {
        if (ctx.job.batches.some((batch) => (
            batch.state === 'planned' || (batch.state !== 'skipped' && needsChunkReveal(batch))
        ))) {
            ctx.rate = await highFeeRate(ctx.sdk);
        }
        return null;
    }
    const rate = await highFeeRate(ctx.sdk);
    ctx.rate = rate;
    const quote = await ctx.estimateFee(ctx.job, rate);
    const allValues = quoteValues(quote, ctx.job.batches);
    const valueByIndex = new Map(ctx.job.batches.map((batch, index) => [batch.index, allValues[index]]));
    let priorWave = previousFundingWave(ctx.job);
    // Another send may have spent the change of a funding transaction that is in a
    // block, and one the network lost has none, so a resumed job does not wait for it.
    if (priorWave && ['chain', 'absent'].includes(await txPresence(ctx, priorWave.txid))) priorWave = null;

    for (let start = 0; start < unfunded.length; start += MAX_FUNDING_OUTPUTS) {
        assertNotAborted(ctx.signal);
        if (priorWave) await waitForFundingChange(ctx, priorWave);
        const wave = unfunded.slice(start, start + MAX_FUNDING_OUTPUTS);
        const values = wave.map((batch) => valueByIndex.get(batch.index));
        const request = multipartFundingEncoderOpts({ source: ctx.source, pieceValues: values, rate });
        // Take only coins no other send of this wallet, this job included, holds.
        const encoded = await buildPastHeldInputs(ctx, 'create_tx', async () => {
            const utxos = await ctx.coins?.free?.(ctx.source.address) ?? null;
            return ctx.sdk.encoder.createTx(utxos ? { ...request, utxos } : request);
        });
        assertSelfFundingBuild({
            decomposePsbt: (hex) => ctx.sdk.wallet.decomposePsbt(hex),
            psbtHex: encoded.psbt,
            expectedOutputs: request.customOutputs,
            ownAddress: ctx.source.address,
            label: 'large multi-send funding',
            feeRate: rate,
            dustAllowanceSats: resolveDustThreshold(ctx.sdk) ?? 0,
        });
        // Hold the coins until the stored job holds them itself.
        const release = await ctx.coins?.claim?.(encoded.psbt);
        try {
            const signed = await sign(ctx, encoded.psbt);
            const outputs = matchFundingOutputs(
                request.customOutputs,
                fundingOutputs(ctx.sdk, encoded, signed),
                signed.txid,
            );
            await persistFundingWave(ctx, wave, outputs, signed);
            priorWave = { txid: signed.txid, outputs };
        } finally {
            await release?.();
        }
    }
    return null;
}

function verdictMap(result, batches) {
    const source = Array.isArray(result) ? result : (result?.batches ?? result?.verdicts ?? result);
    const map = new Map();
    if (Array.isArray(source)) {
        source.forEach((entry, position) => {
            const index = entry && typeof entry === 'object'
                ? (entry.index ?? entry.batchIndex ?? batches[position]?.index)
                : batches[position]?.index;
            const verdict = entry && typeof entry === 'object'
                ? (entry.verdict ?? entry.result ?? entry.status)
                : entry;
            if (index !== undefined && verdict) map.set(index, verdict);
        });
        return map;
    }
    if (source && typeof source === 'object') {
        for (const batch of batches) {
            const entry = source[batch.index] ?? source[String(batch.index)];
            const verdict = entry && typeof entry === 'object'
                ? (entry.verdict ?? entry.result ?? entry.status)
                : entry;
            if (verdict) map.set(batch.index, verdict);
        }
    }
    return map;
}

function storedHex(batch) {
    return batch.txHex ?? batch.signedHex;
}

// When a batch first paid its people. A commit without its reveal pays nobody.
function paymentTime(batch) {
    return isUnrevealedChunk(batch) ? {} : { sentAt: batch.sentAt ?? Date.now() };
}

async function broadcastStored(ctx, batch, phase = 'rebroadcast') {
    const resend = phase === 'rebroadcast';
    if (batch.commitTxHex && !batch.commitConfirmed) {
        // Skip a commit the node still holds when resending its reveal.
        const held = resend ? await txPresence(ctx, batch.commitTxid) : null;
        if (held === 'mempool' || held === 'chain') await bookTx(ctx, batch.commitTxid);
        else await relay(ctx, batch.commitTxHex, batch.commitTxid, { resend });
    }
    const txHex = storedHex(batch);
    if (typeof txHex !== 'string' || txHex.length === 0) {
        throw new Error(`runJob: batch ${batch.index} has no stored signed transaction`);
    }
    const txid = batch.txid ?? batch.txids?.at(-1);
    await relay(ctx, txHex, txid, { resend, reveal: spendsCommit(batch, txid) });
    const updated = await patchBatch(ctx, batch.index, { state: 'broadcast', txid, ...paymentTime(batch) });
    await report(ctx.onProgress, phase, { batchIndex: batch.index, txid });
    assertNotAborted(ctx.signal);
    return updated;
}

function holdsSignedBytes(batch) {
    const txHex = storedHex(batch);
    return (batch.state === 'signed' || batch.state === 'broadcast')
        && typeof txHex === 'string' && txHex.length > 0;
}

// A single-transaction batch whose signed bytes are stored is re-sent from
// those bytes whenever the reconciler cannot show its carrier landed, and is
// never stopped on a reading. The chain reads see no mempool and the UTXO
// tracker hides an output spent in the mempool, so a carrier waiting for its
// block reads "absent, funding spent" exactly like a slice whose funding went
// elsewhere, and stopping on that would strand a slice whose carrier may still
// land. The bytes are fixed and spend only this batch's funding, so a re-send
// cannot pay twice: the node answers already-known, or refuses a conflict, and
// that refusal surfaces. A broadcast batch the reconciler cannot read simply
// waits for its block.
function resendVerdict(batch, verdict) {
    if (!holdsSignedBytes(batch)) return verdict;
    // Resend a stored reveal only on the reconciler's node proof, and leave one
    // already relayed to the eviction wait.
    if (spendsCommit(batch, batch.txid ?? batch.txids?.at(-1))) {
        const proven = verdict === 'rebroadcast' && batch.state === 'signed';
        return verdict === 'done' || proven ? verdict : 'unknown';
    }
    if (batch.state === 'signed') return verdict === 'done' ? verdict : 'rebroadcast';
    return verdict === 'stop' ? 'rebroadcast' : verdict;
}

async function markMinedCommits(ctx, verdicts) {
    for (const batch of ctx.job.batches) {
        if (verdicts.get(batch.index) !== 'rebroadcast' || batch.commitConfirmed
            || typeof batch.commitTxHex !== 'string' || typeof batch.commitTxid !== 'string') continue;
        if (await minedTx(ctx, batch.commitTxid)) {
            await patchBatch(ctx, batch.index, { commitConfirmed: true });
        }
    }
}

async function applyReconciliation(ctx) {
    const result = await ctx.reconcile(ctx.job, ctx.chainRead);
    const verdicts = verdictMap(result, ctx.job.batches);
    for (const batch of ctx.job.batches) {
        const verdict = verdicts.get(batch.index);
        const resolved = resendVerdict(batch, verdict);
        if (resolved !== verdict) verdicts.set(batch.index, resolved);
    }
    await markMinedCommits(ctx, verdicts);
    const unresolved = ctx.job.batches.some((batch) => {
        const verdict = verdicts.get(batch.index);
        return (batch.state === 'signed' && (verdict ?? 'unknown') === 'unknown')
            || (batch.state !== 'broadcast' && verdict === 'unknown');
    });
    if (unresolved) {
        await report(ctx.onProgress, 'waiting', { reason: 'reconcile-unknown' });
        return 'waiting';
    }

    for (const batch of ctx.job.batches) {
        const verdict = verdicts.get(batch.index);
        if (verdict === 'done' && batch.state === 'signed') {
            // On chain is not landed: the run loop still waits for the
            // indexer verdict before the batch may read confirmed.
            await bookTx(ctx, batch.commitTxid);
            await bookTx(ctx, batch.txid ?? batch.txids?.at(-1));
            await patchBatch(ctx, batch.index, { state: 'broadcast', ...paymentTime(batch) });
            assertNotAborted(ctx.signal);
        } else if (verdict === 'stop') {
            await patchBatch(ctx, batch.index, { state: 'stopped', stopReason: 'reconcile-stop' });
            await report(ctx.onProgress, 'stopped', { batchIndex: batch.index, reason: 'reconcile-stop' });
            return 'stopped';
        }
    }
    ctx.verdicts = verdicts;
    return null;
}

function mismatch(batch) {
    const error = new Error(`runJob: batch ${batch.index} action does not match its approved plan`);
    error.code = 'LARGE_MULTI_SEND_ACTION_MISMATCH';
    return error;
}

function isChunkEncoding(encoding) {
    const normalized = String(encoding || '').toUpperCase();
    return normalized === 'P2SH' || normalized === 'P2WSH';
}

function needsChunkReveal(batch) {
    return isChunkEncoding(batch.encoding) && !batch.revealTxHex;
}

function assertEnvelopeAction(ctx, batch, encoded) {
    if (!encoded?.revealPsbt || !encoded?.envelope) throw mismatch(batch);
    const decodeRevealAction = ctx.sdk?.decoder?.decodeActionFromPsbt;
    const assertEnvelopeCarrierBinding = ctx.sdk?.decoder?.assertEnvelopeCarrierBinding;
    if (typeof decodeRevealAction !== 'function'
        || typeof assertEnvelopeCarrierBinding !== 'function') throw mismatch(batch);
    let commit;
    let reveal;
    try {
        commit = ctx.sdk.wallet.decomposePsbt(encoded.psbt);
        reveal = ctx.sdk.wallet.decomposePsbt(encoded.revealPsbt);
    } catch {
        throw mismatch(batch);
    }
    const verdict = checkEnvelopeReveal({
        commit,
        reveal,
        envelope: encoded.envelope,
        ownAddresses: [ctx.source.address],
        actionString: batch.actionString,
        approvedActionString: batch.actionString,
        rawData: null,
        decodeRevealAction: () => decodeRevealAction.call(ctx.sdk.decoder, encoded.revealPsbt),
        revealPsbt: encoded.revealPsbt,
        network: ctx.sdk.config?.network ?? ctx.job.chain,
        assertEnvelopeCarrierBinding,
    });
    if (!verdict.ok) throw mismatch(batch);
}

function assertDataAction(ctx, batch, encoded, { reveal = false } = {}) {
    if (typeof encoded?.psbt !== 'string') {
        throw mismatch(batch);
    }
    try {
        assertCarrierBinding({
            psbt: encoded.psbt,
            actionString: batch.actionString,
            encoding: encoded.encoding,
            carrierScripts: encoded.carrierScripts,
            rawData: null,
            network: carrierNetwork(ctx),
            callerIdentities: [ctx.source.address, ctx.source.publicKey],
            label: `large multi-send batch ${batch.index}`,
            ...(reveal ? { allowRevealTag: true } : {}),
        });
        const encoding = String(encoded.encoding || '').toUpperCase();
        const carrierType = encoding === 'P2SH' ? 'p2sh' : 'p2wsh';
        const phaseFunding = ['P2SH', 'P2WSH'].includes(encoding)
            ? (ctx.sdk.wallet.decomposePsbt(encoded.psbt)?.outputs || [])
                .filter((output) => output?.scriptType === carrierType
                    && output?.address !== ctx.source.address)
                .map((output) => ({
                    script: hexToBytes(String(output.scriptPubKeyHex || '')),
                    value: output.value,
                }))
            : [];
        assertPhaseFundingBound({
            phaseFunding,
            carrierScripts: encoded.carrierScripts,
            encoding,
            network: carrierNetwork(ctx),
            label: `large multi-send batch ${batch.index}`,
        });
    } catch {
        throw mismatch(batch);
    }
}

// Bind the batch's inputs to its funding output (a reveal's inputs are bound
// by assertRevealInputsBound) and refuse any output that is not change, a
// zero-value data output, or this lane's carrier.
function assertBatchSpend(ctx, batch, encoded, { reveal = false, twoStepCommit = false } = {}) {
    const encoding = String(encoded?.encoding || '').toUpperCase();
    const carrierType = encoding === 'P2SH' ? 'p2sh' : 'p2wsh';
    const bound = (out, index) => {
        if (reveal) return false;
        if (isChunkEncoding(encoding)) return out?.scriptType === carrierType;
        if (twoStepCommit) return out?.scriptType === 'p2tr';
        return ctx.job.carrier === 'envelope' && index === encoded?.envelope?.commitVout;
    };
    try {
        assertSpendBound({
            decomposePsbt: (hex) => ctx.sdk.wallet.decomposePsbt(hex),
            psbtHex: encoded?.psbt,
            outpoint: reveal ? null : batch.fundingOutpoint,
            ownAddresses: [ctx.source.address],
            label: `large multi-send batch ${batch.index}`,
            bound,
            ...(twoStepCommit ? { boundCount: 1 } : {}),
        });
    } catch {
        throw mismatch(batch);
    }
}

async function stopUnless(ctx, batch, check) {
    try {
        check();
        return true;
    } catch (error) {
        await patchBatch(ctx, batch.index, { state: 'stopped', stopReason: error.code });
        await report(ctx.onProgress, 'stopped', { batchIndex: batch.index, reason: error.code });
        return false;
    }
}

function assertPlannedAction(ctx, batch, encoded) {
    if (ctx.job.carrier === 'envelope') assertEnvelopeAction(ctx, batch, encoded);
    else assertDataAction(ctx, batch, encoded);
    assertBatchSpend(ctx, batch, encoded);
}

function batchEncoderOpts(ctx, batch, envelopeCommitHex) {
    let options = sendBatchEncoderOptions({
        carrier: ctx.job.carrier,
        addressType: ctx.job.carrier === 'envelope' ? sourceAddressType(ctx) : undefined,
    });
    if (envelopeCommitHex) {
        options = { envelopeCommitHex, signerSupportsTapscript: true };
    }
    return {
        data: batch.actionString,
        pubkey: ctx.source.address,
        compressedPubKey: ctx.source.publicKey,
        sourceAddress: ctx.source.address,
        change: ctx.source.address,
        utxos: [batch.fundingOutpoint],
        compress: false,
        feePerKb: ctx.rate * 1000,
        ...(ctx.job.carrier === 'envelope' ? {
            encoding: 'TAPROOT',
            options,
        } : { options }),
    };
}

async function composeAndSign(ctx, batch) {
    const request = batchEncoderOpts(ctx, batch);
    let encoded = await buildPastHeldInputs(ctx, 'create_tx', () => ctx.sdk.encoder.createTx(request));
    let commit = null;
    if (request.options.twoStepEnvelope === true) {
        const twoStepCommit = encoded;
        if (!await stopUnless(ctx, batch, () => assertBatchSpend(ctx, batch, twoStepCommit, {
            twoStepCommit: true,
        }))) return null;
        commit = await sign(ctx, encoded.psbt);
        const reveal = await buildPastHeldInputs(ctx, 'create_tx', () => ctx.sdk.encoder.createTx(
            batchEncoderOpts(ctx, batch, commit.txHex),
        ));
        encoded = {
            ...encoded,
            envelope: reveal.envelope ?? encoded.envelope,
            revealPsbt: reveal.psbt,
        };
    }
    const planned = encoded;
    if (!await stopUnless(ctx, batch, () => assertPlannedAction(ctx, batch, planned))) return null;

    if (ctx.job.carrier !== 'envelope') assertSignerCanSignCommit(ctx.signer, encoded.encoding);
    commit ??= await sign(ctx, encoded.psbt);
    let carrier = commit;
    if (encoded.revealPsbt) {
        carrier = await sign(ctx, encoded.revealPsbt, { envelopeReveal: true });
    }
    const chunked = isChunkEncoding(encoded.encoding);
    const patch = {
        state: 'signed',
        signedHex: carrier.txHex,
        txHex: carrier.txHex,
        txid: carrier.txid,
        txids: carrier === commit ? [commit.txid] : [commit.txid, carrier.txid],
        ...(chunked ? {
            encoding: encoded.encoding,
            carrierScripts: encoded.carrierScripts,
        } : {}),
        ...(carrier === commit ? {} : { commitTxHex: commit.txHex, commitTxid: commit.txid }),
    };
    const signed = await patchBatch(ctx, batch.index, patch);
    await report(ctx.onProgress, 'signed', { batchIndex: batch.index, txid: carrier.txid });
    assertNotAborted(ctx.signal);
    return signed;
}

// 'mempool', 'chain', 'absent' (the encoder proved the node holds it in
// neither), or null when the read tells nothing: an error, a 429, an encoder
// without the method, or a view it could not prove.
async function txPresence(ctx, txid, read = ctx.readTxStatus) {
    if (!read || typeof txid !== 'string' || txid.length === 0) return null;
    assertNotAborted(ctx.signal);
    let value;
    try {
        value = await abortable(read(txid), ctx.signal);
    } catch {
        if (ctx.signal?.aborted) throw abortError(ctx.signal);
        return null;
    }
    const status = String(value?.status ?? '').toLowerCase();
    if (status === 'mempool' || status === 'chain') return status;
    return status === 'unknown' ? 'absent' : null;
}

function storedBytesFor(batch, txid) {
    if (txid === batch.commitTxid && typeof batch.commitTxHex === 'string') return batch.commitTxHex;
    if (txid === batch.revealTxid && typeof batch.revealTxHex === 'string') return batch.revealTxHex;
    if (txid === (batch.txid ?? batch.txids?.at(-1))) return storedHex(batch);
    return null;
}

// A reveal spends its commit's outputs; every other stored transaction of a
// batch spends the batch's funding outpoint.
function spendsCommit(batch, txid) {
    return typeof batch.commitTxHex === 'string' && typeof batch.commitTxid === 'string'
        && batch.commitTxid !== txid;
}

// The unspent outputs of an address, or null when they cannot be read.
async function readUtxos(ctx, address) {
    const encoder = ctx.pollEncoder;
    if (typeof encoder?.getUTXOs !== 'function') return null;
    assertNotAborted(ctx.signal);
    try {
        return utxoListOf(await abortable(encoder.getUTXOs(address), ctx.signal));
    } catch {
        if (ctx.signal?.aborted) throw abortError(ctx.signal);
        return null;
    }
}

// Whether the funding outpoint a stored transaction spends is free: 'live',
// 'spent' by another transaction, 'missing' with its funding transaction gone
// too, or null while the reads cannot tell. The UTXO tracker lists an outpoint
// only while nothing spends it, in the mempool or in a block, so a listed
// outpoint means a resend can replace nothing.
async function fundingInputState(ctx, batch, txid) {
    const point = batch.fundingOutpoint;
    if (!point || typeof point.txid !== 'string' || !Number.isInteger(point.vout)) return 'missing';
    const address = point.address ?? ctx.source.address;
    const listed = await readUtxos(ctx, address);
    if (!listed) return null;
    const { verdict } = checkInputLiveness({
        inputs: [{ prevTxHash: point.txid, prevTxIndex: point.vout, address }],
        utxosByAddress: { [address]: listed },
    });
    if (verdict === 'live') return 'live';
    if (verdict !== 'spent') return null;
    const funding = await txPresence(ctx, point.txid);
    if (funding === 'absent') return 'missing';
    if (funding === null) return null;
    // The job's own transaction may have reached the node since the absent
    // reads, and its spend hides the outpoint just as a conflict would.
    return await txPresence(ctx, txid) === 'absent' ? 'spent' : null;
}

// Whether another transaction spent the coin set aside for a batch that is not
// out. Only the wallet's own reads settle it, and only when they repeat.
async function setAsideCoinTaken(ctx, batch) {
    if (batch.state !== 'planned' && batch.state !== 'signed') return false;
    let since = null;
    for (let reads = 1; ; reads += 1) {
        const found = await setAsideCoinState({
            batch,
            address: ctx.source.address,
            utxos: (address) => readUtxos(ctx, address),
            presence: async (txid) => await txPresence(ctx, txid)
                ?? (await minedTx(ctx, txid) ? 'chain' : null),
        });
        if (found !== 'taken' && found !== 'unlisted') return false;
        since ??= Date.now();
        const settled = found === 'taken' || Date.now() - since >= MEMPOOL_RECONVERGENCE_WAIT_MS;
        if (settled && reads >= COIN_TAKEN_READS) return true;
        await wait(ctx.policy.pollMs, ctx.signal);
    }
}

async function stopEvicted(ctx, batch, reason) {
    await patchBatch(ctx, batch.index, {
        state: 'stopped', stopReason: reason, absentSince: null, absentTxid: null,
    });
    await report(ctx.onProgress, 'stopped', { batchIndex: batch.index, reason });
    return { stopped: true };
}

// Sends a batch's lost funding transaction again from its stored bytes, up to
// the same limit as its carrier, which follows once its input is back.
async function resendFunding(ctx, batch, resends) {
    const { fundingTxid } = batch;
    if (!batch.fundingTxHex || fundingTxid !== batch.fundingOutpoint?.txid) {
        return stopEvicted(ctx, batch, STOP_EVICTED_FUNDING_MISSING);
    }
    const count = resends[fundingTxid] ?? 0;
    if (count >= ctx.policy.resendLimit) return stopEvicted(ctx, batch, STOP_EVICTED_RESEND_LIMIT);
    const found = await restoreFunding(ctx, fundingTxid);
    if (found === 'spent') return stopEvicted(ctx, batch, STOP_EVICTED_INPUT_SPENT);
    if (found !== 'sent') return { batch, sent: found === 'held' };
    const current = await patchBatch(ctx, batch.index, {
        resends: { ...resends, [fundingTxid]: count + 1 },
    });
    await report(ctx.onProgress, 'evicted-resend', {
        batchIndex: batch.index, txid: fundingTxid, attempt: count + 1,
    });
    return { batch: current, sent: true };
}

// Relays the stored bytes of an evicted transaction, and of its commit first
// when that is gone too. Nothing is signed or rebuilt: the bytes are the ones
// journaled before the first relay. Returns `sent: false` when a read could not
// decide, so the next poll asks again.
async function resendEvicted(ctx, batch, txid) {
    let sends = [txid];
    if (spendsCommit(batch, txid)) {
        const commit = await txPresence(ctx, batch.commitTxid);
        if (commit === null) return { batch, sent: false };
        if (commit === 'absent') sends = [batch.commitTxid, txid];
    }
    const resends = { ...(batch.resends ?? {}) };
    if (sends.some((id) => (resends[id] ?? 0) >= ctx.policy.resendLimit)) {
        return stopEvicted(ctx, batch, STOP_EVICTED_RESEND_LIMIT);
    }
    if (!spendsCommit(batch, sends[0])) {
        const input = await fundingInputState(ctx, batch, sends[0]);
        if (input === null) return { batch, sent: false };
        if (input === 'spent') return stopEvicted(ctx, batch, STOP_EVICTED_INPUT_SPENT);
        if (input === 'missing') return resendFunding(ctx, batch, resends);
    }
    let current = batch;
    for (const id of sends) {
        const txHex = storedBytesFor(current, id);
        if (typeof txHex !== 'string' || txHex.length === 0) {
            throw new Error(`runJob: batch ${batch.index} has no stored bytes for ${id}`);
        }
        resends[id] = (resends[id] ?? 0) + 1;
        // The count is journaled before the relay, so a stop in between cannot reset it.
        current = await patchBatch(ctx, batch.index, {
            resends: { ...resends }, absentSince: null, absentTxid: null,
        });
        try {
            await relay(ctx, txHex, id, { resend: true, reveal: spendsCommit(batch, id) });
        } catch (error) {
            if (ctx.signal?.aborted) throw abortError(ctx.signal);
            if (isSpendConflictRejection(error)) return stopEvicted(ctx, current, STOP_EVICTED_INPUT_SPENT);
            await report(ctx.onProgress, 'resend-refused', {
                batchIndex: batch.index, txid: id, reason: String(error?.message ?? error),
            });
            return { batch: current, sent: true };
        }
        await report(ctx.onProgress, 'evicted-resend', {
            batchIndex: batch.index, txid: id, attempt: resends[id],
        });
        assertNotAborted(ctx.signal);
    }
    return { batch: current, sent: true };
}

// Whether a batch may be signed or sent again. False once another send paid, or may
// have paid, someone in it: the run ends there so the owner is asked.
async function mayPay(ctx, batch) {
    if (!ctx.paidElsewhere || !await ctx.paidElsewhere(batch.index)) return true;
    assertNotAborted(ctx.signal);
    if (batch.state === 'broadcast' && !batch.absentTxid && !isUnrevealedChunk(batch)) {
        await patchBatch(ctx, batch.index, {
            absentSince: Date.now(), absentTxid: batch.txid ?? batch.txids?.at(-1),
        });
    }
    ctx.asks = true;
    await report(ctx.onProgress, 'waiting', { batchIndex: batch.index, reason: 'paid-elsewhere' });
    return false;
}

// One status read per poll. The first absent read is journaled with its time,
// so a stop and a Resume keep the clock; the read count starts over per run.
// `watch` holds the run's absent reads and when the resend first went undecided.
async function watchEviction(ctx, batch, txid, watch) {
    const presence = await txPresence(ctx, txid);
    if (presence === 'mempool' || presence === 'chain') {
        watch.reads = 0;
        watch.undecidedSince = null;
        if (batch.absentSince == null && batch.absentTxid == null) return { batch };
        return { batch: await patchBatch(ctx, batch.index, { absentSince: null, absentTxid: null }) };
    }
    if (presence !== 'absent') return { batch };
    let current = batch;
    if (current.absentTxid !== txid || !Number.isFinite(current.absentSince)) {
        current = await patchBatch(ctx, batch.index, { absentSince: Date.now(), absentTxid: txid });
    }
    watch.reads += 1;
    if (watch.reads < ctx.policy.absentReads || Date.now() - current.absentSince < ctx.policy.absentMs) {
        return { batch: current };
    }
    // Sending it again could pay people another send has paid in the meantime.
    if (!await mayPay(ctx, current)) return { batch: current, stopped: true };
    const resent = await resendEvicted(ctx, current, txid);
    if (resent.stopped) return resent;
    if (resent.sent) {
        watch.reads = 0;
        watch.undecidedSince = null;
        return { batch: resent.batch };
    }
    if (watch.undecidedSince === null) {
        watch.undecidedSince = Date.now();
        await report(ctx.onProgress, 'resend-undecided', { batchIndex: current.index, txid });
    } else if (Date.now() - watch.undecidedSince >= ctx.policy.absentMs) {
        return stopEvicted(ctx, current, STOP_EVICTED_INPUT_UNCHECKED);
    }
    return { batch: resent.batch };
}

// Resolves with the batch once its transaction is in a block, or null when the
// batch stopped for the operator because an evicted carrier cannot be resent.
async function waitForConfirmation(ctx, batch, { commit = false } = {}) {
    const txid = batch.txid ?? batch.txids?.at(-1);
    if (typeof txid !== 'string' || txid.length === 0) {
        throw new Error(`runJob: batch ${batch.index} has no carrier transaction id`);
    }
    if (!ctx.readConfirmation) {
        throw new Error('runJob: SDK confirmation reader is required between batches');
    }
    await report(ctx.onProgress, 'waiting-confirmation', { batchIndex: batch.index, txid });
    let current = batch;
    const watch = { reads: 0, undecidedSince: null };
    while (true) {
        assertNotAborted(ctx.signal);
        let confirmation = null;
        try {
            confirmation = await abortable(ctx.readConfirmation(txid), ctx.signal);
        } catch (error) {
            if (ctx.signal?.aborted) throw abortError(ctx.signal);
        }
        const inclusion = inclusionOf(confirmation);
        if (inclusion) {
            const clearAbsence = current.absentSince != null || current.absentTxid != null;
            if (!commit) {
                const mined = clearAbsence
                    ? await patchBatch(ctx, current.index, { absentSince: null, absentTxid: null })
                    : current;
                return waitForIndexerVerdict(ctx, mined, txid, inclusion.blockIndex);
            }
            const patch = {
                state: 'broadcast',
                commitConfirmed: true,
                commitTxHex: current.commitTxHex ?? current.txHex,
                commitTxid: current.commitTxid ?? txid,
            };
            if (clearAbsence) Object.assign(patch, { absentSince: null, absentTxid: null });
            const confirmed = await patchBatch(ctx, current.index, patch);
            await report(ctx.onProgress, 'commit-confirmed', { batchIndex: current.index, txid });
            assertNotAborted(ctx.signal);
            return confirmed;
        }
        const watched = await watchEviction(ctx, current, txid, watch);
        if (watched.stopped) return null;
        current = watched.batch;
        await wait(ctx.policy.pollMs, ctx.signal);
    }
}

// Return a distinct read error so a caught-up tip cannot turn an outage into a verdict.
async function readIndexerVerdict(ctx, batch, txid) {
    try {
        const actionIndexes = indexedActionsOf(await abortable(ctx.readIndexer(txid), ctx.signal));
        if (!actionIndexes) return null;
        const records = [];
        for (const actionIndex of actionIndexes) {
            records.push(await abortable(ctx.readAction(actionIndex), ctx.signal));
        }
        return sendLegVerdictOf(records, batch.rowCount);
    } catch {
        if (ctx.signal?.aborted) throw abortError(ctx.signal);
        return INDEXER_VERDICT_READ_ERROR;
    }
}

function refusalReason(verdict) {
    if (verdict.credited === 0) return verdict.status;
    return `${verdict.refusedLegs.length} of ${verdict.legs} legs refused (${verdict.status}); `
        + `${verdict.credited} credited`;
}

// Every leg valid confirms the batch. One refused leg fails it, recording
// which legs were refused and how many were credited, so nothing reads it as
// landed and nothing sends its credited legs again.
async function settleIndexerVerdict(ctx, batch, txid, verdict, carrierBlock) {
    if (verdict.valid) {
        const confirmed = await patchBatch(ctx, batch.index, {
            state: 'confirmed', indexerCarrierBlock: carrierBlock,
        });
        await report(ctx.onProgress, 'confirmed', { batchIndex: batch.index, txid });
        assertNotAborted(ctx.signal);
        return confirmed;
    }
    const reason = refusalReason(verdict);
    const failed = await patchBatch(ctx, batch.index, {
        state: 'failed',
        indexerCarrierBlock: carrierBlock,
        failedReason: reason,
        refusedLegs: verdict.refusedLegs,
        creditedLegs: verdict.credited,
    });
    await report(ctx.onProgress, 'failed', { batchIndex: batch.index, txid, reason });
    return failed;
}

async function readIndexerTip(ctx) {
    if (!ctx.readIndexerTip) return null;
    try {
        return await abortable(ctx.readIndexerTip(), ctx.signal);
    } catch {
        if (ctx.signal?.aborted) throw abortError(ctx.signal);
        return null;
    }
}

async function holdMinedBatch(ctx, batch, txid, reason, carrierBlock) {
    const held = await patchBatch(ctx, batch.index, {
        state: 'needs-attention', indexerCarrierBlock: carrierBlock, attentionReason: reason,
    });
    await report(ctx.onProgress, 'needs-attention', { batchIndex: batch.index, txid, reason });
    return held;
}

// Keep a mined carrier broadcast while the processed tip is behind and moving.
// A batch already stored as confirmed gets its carrier block only together with
// the answer, because that block marks it as answered.
async function waitForIndexerVerdict(ctx, batch, txid, carrierBlock) {
    let current = batch;
    const startedAt = Number.isFinite(current.indexerWaitSince)
        ? current.indexerWaitSince
        : Date.now();
    const patch = {};
    if (!Number.isFinite(current.indexerWaitSince)) patch.indexerWaitSince = startedAt;
    if (current.state !== 'confirmed' && current.indexerCarrierBlock !== carrierBlock) {
        patch.indexerCarrierBlock = carrierBlock;
    }
    if (!Number.isFinite(current.indexerTipAdvancedAt)) patch.indexerTipAdvancedAt = startedAt;
    if (Object.keys(patch).length > 0) {
        current = await patchBatch(ctx, batch.index, patch);
    }
    await report(ctx.onProgress, 'waiting-indexer', { batchIndex: batch.index, txid });
    while (true) {
        assertNotAborted(ctx.signal);
        const verdict = await readIndexerVerdict(ctx, current, txid);
        if (verdict && verdict !== INDEXER_VERDICT_READ_ERROR) {
            return settleIndexerVerdict(ctx, current, txid, verdict, carrierBlock);
        }

        const tip = await readIndexerTip(ctx);
        if (Number.isSafeInteger(tip) && tip >= 0) {
            const advanced = !Number.isSafeInteger(current.indexerProcessedTip)
                || tip > current.indexerProcessedTip;
            if (advanced) {
                current = await patchBatch(ctx, batch.index, {
                    indexerProcessedTip: tip,
                    indexerTipAdvancedAt: Date.now(),
                });
            }
            if (tip >= carrierBlock && verdict !== INDEXER_VERDICT_READ_ERROR) {
                const reason = `${INDEXER_CAUGHT_UP_REASON}: processed tip ${tip} reached `
                    + `carrier block ${carrierBlock} without a verdict`;
                return holdMinedBatch(ctx, current, txid, reason, carrierBlock);
            }
        }

        const remaining = current.indexerTipAdvancedAt + INDEXER_STALL_WINDOW_MS - Date.now();
        if (remaining <= 0) {
            const lastTip = Number.isSafeInteger(current.indexerProcessedTip)
                ? `processed tip ${current.indexerProcessedTip}`
                : 'processed tip';
            const reason = `${INDEXER_STALLED_REASON}: ${lastTip} did not advance for four hours `
                + `while carrier block ${carrierBlock} waited`;
            return holdMinedBatch(ctx, current, txid, reason, carrierBlock);
        }
        await wait(Math.min(CONFIRMATION_POLL_MS, remaining), ctx.signal);
    }
}

function chunkRevealRequest(ctx, batch) {
    return {
        pubkey: ctx.source.address,
        compressedPubKey: ctx.source.publicKey,
        p2shHash: batch.commitTxid ?? batch.txid,
        p2shHex: batch.commitTxHex ?? batch.txHex,
        data: batch.actionString,
        encoding: batch.encoding,
        rawData: null,
        compress: false,
        change: ctx.source.address,
        feePerKb: ctx.rate * 1000,
    };
}

async function composeAndSignChunkReveal(ctx, batch) {
    let current = batch;
    if (!current.commitConfirmed) {
        current = await waitForConfirmation(ctx, current, { commit: true });
        if (!current) return null;
    }
    assertNotAborted(ctx.signal);
    if (!await mayPay(ctx, current)) return null;
    const encoded = await buildPastHeldInputs(
        ctx, 'spend_p2sh', () => ctx.sdk.encoder.spendP2sh(chunkRevealRequest(ctx, current)),
    );
    try {
        assertDataAction(ctx, current, {
            ...encoded,
            encoding: current.encoding,
        }, { reveal: true });
        assertBatchSpend(ctx, current, encoded, { reveal: true });
        assertRevealInputsBound({
            psbt: encoded.psbt,
            commitTxHex: current.commitTxHex ?? current.txHex,
            carrierScripts: current.carrierScripts,
            encoding: current.encoding,
            network: carrierNetwork(ctx),
            label: `large multi-send batch ${current.index} reveal`,
        });
    } catch (error) {
        await patchBatch(ctx, current.index, { state: 'stopped', stopReason: error.code });
        await report(ctx.onProgress, 'stopped', { batchIndex: current.index, reason: error.code });
        return null;
    }
    const reveal = await sign(ctx, encoded.psbt, { reveal: true });
    const commitTxid = current.commitTxid ?? current.txid;
    const signed = await patchBatch(ctx, current.index, {
        state: 'signed',
        signedHex: reveal.txHex,
        txHex: reveal.txHex,
        txid: reveal.txid,
        txids: [commitTxid, reveal.txid],
        commitTxHex: current.commitTxHex ?? current.txHex,
        commitTxid,
        commitConfirmed: true,
        revealTxHex: reveal.txHex,
        revealTxid: reveal.txid,
    });
    await report(ctx.onProgress, 'signed', { batchIndex: current.index, txid: reveal.txid });
    assertNotAborted(ctx.signal);
    return signed;
}

/**
 * Run or resume an approved large multi-send job.
 *
 * @param {object} options
 * @param {{ pollMs?: number, absentReads?: number, absentMs?: number, resendLimit?: number }} [options.confirmationPolicy]
 *        a shorter poll or eviction bound for drills; the routes pass none
 * @param {{ free?: (address: string) => Promise<object[]|null>, claim?: (psbtHex: string) => Promise<() => Promise<void>> }} [options.coins]
 *        the coins funding may spend, null for no limit, and the hold on the ones it picked
 * @param {(batchIndex: number) => Promise<boolean>} [options.paidElsewhere]
 *        whether another send paid, or may have paid, someone in this batch
 * @returns {Promise<{status: 'complete'|'waiting'|'stopped'|'failed'|'needs-attention', job: object}>}
 */
export async function runJob({
    job, store, reconcile, estimateFee, signer, sdk, onProgress, signal, encoderPacer,
    confirmationPolicy: policyOverrides, ads, coins, paidElsewhere,
}) {
    if (!job || !Array.isArray(job.batches)) throw new TypeError('runJob: invalid job');
    if (typeof reconcile !== 'function') throw new TypeError('runJob: reconcile is required');
    if (typeof estimateFee !== 'function') throw new TypeError('runJob: estimateFee is required');
    if (!signer?.signPsbt || !sdk?.encoder) throw new TypeError('runJob: signer and SDK are required');
    const readIndexer = indexerReader(sdk);
    const readAction = actionReader(sdk);
    if (!readIndexer || !readAction) {
        throw new TypeError('runJob: SDK getTransaction and getAction are required to read the indexer verdict');
    }

    const current = await readJob(store, job);
    assertSignerCanRunJob(signer, current);
    // Every encoder request the job makes, reconcile reads included, draws on one
    // budget. Reads that have their own retry or timeout (reconcile, the funding
    // poll) get one attempt each and leave the wait to their caller.
    const pacer = encoderPacer ?? createEncoderPacer();
    const pacedSdk = withPacedEncoder(sdk, pacer, { signal, onProgress });
    const chainRead = withPacedEncoder(sdk, pacer, { signal, attempts: 1 });
    Object.defineProperty(chainRead, 'timeoutMs', { value: RECONCILE_READ_TIMEOUT_MS });
    const ctx = {
        job: current, store, reconcile, estimateFee, signer, sdk: pacedSdk, chainRead,
        pollEncoder: chainRead.encoder,
        onProgress, signal, source: sourceOf(current), verdicts: new Map(), rate: null,
        readConfirmation: confirmationReader(pacedSdk), readIndexer, readAction,
        readIndexerTip: indexerTipReader(pacedSdk),
        readTxStatus: txStatusReader(pacedSdk),
        policy: confirmationPolicy(policyOverrides),
        ads, adsBookingFailed: false, coins, paidElsewhere, asks: false,
    };
    assertNotAborted(signal);
    const reconciled = await applyReconciliation(ctx);
    if (reconciled) return { status: reconciled, job: ctx.job };

    // A halted job funds and sends nothing more.
    for (const halt of ['stopped', 'failed', 'needs-attention']) {
        if (ctx.job.batches.some((batch) => batch.state === halt)) return { status: halt, job: ctx.job };
    }
    const halted = await ensureFunding(ctx);
    if (halted) return { status: halted, job: ctx.job, setupLost: halted === 'waiting' };
    for (const candidate of ctx.job.batches) {
        let batch = ctx.job.batches.find((item) => item.index === candidate.index);
        // A confirmed batch without a stored answer is only read again: it keeps
        // its state and never reaches the send or build below.
        const readOnly = batch.state === 'confirmed' && !needsChunkReveal(batch);
        if (batch.state === 'skipped' || (readOnly && hasIndexerVerdict(batch))) continue;
        assertNotAborted(signal);

        try {
            if (!readOnly && ctx.verdicts.get(batch.index) === 'rebroadcast') {
                if (!await mayPay(ctx, batch)) return { status: 'waiting', job: ctx.job };
                batch = await broadcastStored(ctx, batch);
            } else if (batch.state === 'signed') {
                await report(onProgress, 'waiting', { batchIndex: batch.index, reason: 'reconcile-required' });
                return { status: 'waiting', job: ctx.job };
            } else if (!readOnly && batch.state !== 'broadcast') {
                if (!await mayPay(ctx, batch)) return { status: 'waiting', job: ctx.job };
                batch = await composeAndSign(ctx, batch);
                if (!batch) return { status: 'stopped', job: ctx.job };
                batch = await broadcastStored(ctx, batch, 'broadcast');
            }
        } catch (error) {
            if (signal?.aborted) throw error;
            const refused = ctx.job.batches.find((item) => item.index === candidate.index);
            if (!await setAsideCoinTaken(ctx, refused)) throw error;
            await stopEvicted(ctx, refused, STOP_SET_ASIDE_COIN_TAKEN);
            return { status: 'stopped', job: ctx.job };
        }
        if (needsChunkReveal(batch)) {
            batch = await composeAndSignChunkReveal(ctx, batch);
            if (!batch) return { status: ctx.asks ? 'waiting' : 'stopped', job: ctx.job };
            batch = await broadcastStored(ctx, batch, 'broadcast');
        }
        const settled = await waitForConfirmation(ctx, batch);
        if (!settled) return { status: ctx.asks ? 'waiting' : 'stopped', job: ctx.job };
        if (settled.state === 'failed' || settled.state === 'needs-attention') {
            return { status: settled.state, job: ctx.job };
        }
    }
    if (!ctx.adsBookingFailed && ctx.ads?.counts) {
        try {
            await releaseAdsBookingScopes({
                vault: ctx.ads.vault,
                prefix: `largeMultiSend:${ctx.job.jobId}:`,
            });
        } catch { /* stale keys preserve retry idempotence */ }
    }
    await report(onProgress, 'complete', { jobId: ctx.job.jobId });
    return { status: 'complete', job: ctx.job };
}
