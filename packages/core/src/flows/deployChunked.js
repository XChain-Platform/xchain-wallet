// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// PC-38: chunked DEPLOY for contracts whose source does not fit one action.
//
// A contract over the compiled-action cap deploys in two phases:
//   phase 1: one DEPLOY v4 carrier per ordered base64 slice
//   phase 2: one assembling DEPLOY v2 (or v3, with staking fields) carrying
//            CODE_HASH = sha256(utf8(source))
// The indexer reassembles the slices, sha256-verifies them, and runs the
// normal deploy.
//
// WHY THIS EXISTS instead of calling sdk.deployContract: that helper takes a
// WIF and drives its own sdk.session, so it can only sign for a caller that
// holds raw key material. The wallet never does - it signs through the vault,
// a hardware device, or a co-signer - so it drives the same plan on its own
// signing path. The plan itself comes from sdk.planDeploy so the chunk math
// stays consensus-exact (see the SDK's chunkHelper).
//
// THREE CONSENSUS RULES SHAPE THIS FLOW (xchain-indexer actions/deploy/index.js):
//   1. The assembler gathers chunks from THIS deployer only, so every leg
//      MUST be signed by the same source address. Resuming from a different
//      address silently orphans every chunk already paid for; the flow pins
//      the address into the record and refuses a mismatch.
//   2. Chunks must sit at a LOWER action_index than the assembling DEPLOY,
//      so each carrier is confirmed + indexed before the next leg is sent
//      (also gives leg N+1 confirmed change to spend).
//   3. Chunks dedup by position, lowest action_index wins. A re-sent chunk
//      therefore wastes a fee but can never corrupt the group, which is what
//      makes resume safe.
//
// Rule 2 is what this flow ENFORCES; it is no longer what the chain requires.
// From the deferred-assembly flag day a group deploys at whichever piece
// completes it, so the contract can sit at a chunk carrier's action_index and
// the assembler's own index is not the contract's. The wallet keeps sending
// sequentially (nothing here needs parallel legs), but it no longer ASSUMES the
// answer: it reads the contract's index off the explorer, and a resume asks
// what an already-broadcast assembler produced before re-sending it.
//
// Every leg is a real transaction with a real fee, so the run is RESUMABLE:
// each confirmed chunk is written to the pendingDeploy record before the next
// leg starts, and a resumed run re-verifies those action_indexes on chain
// before skipping them.

import { submitAction } from './submitAction.js';
import { composeActionForConfirm } from './composeActionForConfirm.js';
import { prebuiltPsbtFromComposed } from './prebuiltPsbtFromComposed.js';
import { TamperDetectedError } from './confirmChecks.js';
import { normalizeSource } from './sendToken.js';
import { createPendingDeploy } from '../schemas/pendingDeploy.js';
import { preflightContractMeta, metaNameOf } from './contractMetaPreflight.js';
import { LEG_NOT_INDEXED, waitForLegIndexed, legChainStatus, legMayBeOnChain } from './deployLegWait.js';
import { DEPLOY_ARGUMENT_WORDS, deployActionFit, variadicSizeMessage } from './variadicActionSize.js';
import { DeployStoppedError, finalPartOutcome, finalPartUsedParts } from './deployOutcome.js';
import { findUsedParts, unwrapActionDetail } from './deployPartsUsed.js';
import { deployRunsStartup } from './contractStartup.js';
import {
    deployLoadLimitIsActive,
    deployRefusalKind,
    readWholeDeployQuote,
    selectDeployConstructorFee,
    settledFeeQuote,
    xchainFeeUnits,
} from './deployFeeQuote.js';
import {
    FEE_QUOTE_DEFAULT_RETRY_MS, feeQuoteIsBusy, feeQuoteIsDefiniteRefusal, feeQuoteIsUnfinished, SDK_QUOTE_CALLS,
} from './feeQuoteRetry.js';
import { NativeFeeForfeitError } from '../sdk/nativeFeePreflight.js';
import { compareNativeFeeQuote, isNativeFeeRefusal } from './nativeFeeRequote.js';
import { explorerFreshScope } from '../sdk/explorerRateLimit.js';

/** The publish as one transaction, from its source and its final part's params. */
export function wholeDeployParams(code, assemble) {
    const { VERSION, CODE_HASH: _hash, ...rest } = assemble;
    return { VERSION: String(VERSION) === '3' ? '1' : '0', ['CODE']: code, ...rest };
}

async function submitComposedLeg(composed, submitOpts) {
    let signingStarted = false;
    const reportProgress = submitOpts.onProgress;
    try {
        // The compose is what tamper-checked these bytes; a result that does not
        // say so is never signed, and the throw below still releases its hold.
        if (composed?.tamperVerified !== true) {
            throw new TamperDetectedError(
                'The action encoded in the transaction does not match what you approved.',
                { reason: 'compose-unverified' });
        }
        return await submitAction({
            ...submitOpts,
            onProgress: (phase, data) => {
                if (phase === 'signing') signingStarted = true;
                reportProgress?.(phase, data);
            },
        });
    } catch (err) {
        // Unlock can fail before submitAction reaches the catch that marks a refusal.
        if (err?.refusedBeforeSigning === true || !signingStarted) {
            try { await composed?.releaseEncoderInputs?.(); } catch { /* the reservation expires */ }
        }
        throw err;
    }
}

/**
 * Plan a deploy: does this source fit one inline DEPLOY, or does it need
 * chunking? Pure passthrough to the SDK's consensus-exact planner.
 *
 * @param {{ sdkRegistry: any, chainId: string, code: string, gasLimit?: string|number, constructorParams?: string|string[], cooldownBlocks?: string|number, slashDestination?: string }} args
 * @returns {{ codeHash: string, single: boolean, parts: string[] | null, totalChunks: number }}
 */
export function planChunkedDeploy({
    sdkRegistry, chainId, code, gasLimit, constructorParams, cooldownBlocks, slashDestination,
}) {
    if (!sdkRegistry) throw new Error('planChunkedDeploy: sdkRegistry is required');
    if (!chainId) throw new Error('planChunkedDeploy: chainId is required');
    if (typeof code !== 'string' || code.length === 0) {
        throw new Error('planChunkedDeploy: code is required');
    }
    const sdk = sdkRegistry.get(chainId);
    if (typeof sdk.planDeploy !== 'function') {
        throw new Error('planChunkedDeploy: this SDK build has no planDeploy (needs the PC-38 SDK leg)');
    }
    const normalizedCooldown = cooldownBlocks === undefined || cooldownBlocks === null
        ? ''
        : String(cooldownBlocks).trim();
    const staking = normalizedCooldown !== '';
    const plan = sdk.planDeploy(code, {
        gasLimit,
        constructorParams,
        ...(staking ? {
            cooldownBlocks: normalizedCooldown,
            slashDestination: String(slashDestination || '').trim() || 'BURN',
        } : {}),
    });
    // The assembling DEPLOY v2 ends in a repeating CONSTRUCTOR_PARAMS field. Over
    // 8192 compiled bytes it rides a Taproot envelope the wallet cannot verify,
    // and every chunk before it would already be paid for. Refuse before any leg.
    if (!plan.single && !staking) {
        const tooLarge = variadicSizeMessage(
            deployActionFit({ code, gasLimit, constructorParams: normalizeConstructorParams(constructorParams) }),
            DEPLOY_ARGUMENT_WORDS,
        );
        if (tooLarge) throw new Error(tooLarge);
    }
    return plan;
}

/** DEPLOY v4 carrier params for one ordered slice. */
export function chunkCarrierParams({ codeHash, index, totalChunks, part }) {
    return {
        VERSION: '4',
        CODE_HASH: String(codeHash),
        CHUNK_INDEX: String(index),
        TOTAL_CHUNKS: String(totalChunks),
        CODE_PART: String(part),
    };
}

/**
 * Assembling DEPLOY params: v2 normally, v3 when the contract opts into
 * staking (the same v0->v1 split the inline lane makes). CODE_HASH replaces
 * inline code; there is no CODE field on this leg.
 */
// NOTE: there is deliberately no NAME field here. DEPLOY carries none in ANY
// version (indexer formats 0-4 are VERSION|CODE_(ENCODING|HASH)|GAS_LIMIT|...),
// so a NAME passed in is silently dropped by the serializer - verified on chain,
// where an assembling leg built with one emitted `DEPLOY|2|<hash>|<gas>`.
export function assembleParams({ codeHash, gasLimit, constructorParams, cooldownBlocks, slashDestination }) {
    const hasStaking = cooldownBlocks !== undefined && cooldownBlocks !== null && String(cooldownBlocks).trim() !== '';
    /** @type {Record<string, string>} */
    const p = {
        VERSION: hasStaking ? '3' : '2',
        CODE_HASH: String(codeHash),
        GAS_LIMIT: String(gasLimit),
    };
    const ctor = normalizeConstructorParams(constructorParams);
    if (ctor.length > 0) {
        if (hasStaking) {
            // v3 carries CONSTRUCTOR_PARAMS as ONE plain wire field, so it
            // accepts at most one entry (the SDK throws on more rather than
            // silently comma-joining them into a single corrupted arg on an
            // immutable deploy). Surface that here instead of at submit time.
            if (ctor.length > 1) {
                throw new Error('assembleParams: a stakeable contract (DEPLOY v3) carries '
                    + `CONSTRUCTOR_PARAMS as a single field and accepts one entry; got ${ctor.length}. `
                    + 'Pack the values into one param your constructor parses, or deploy without staking fields.');
            }
            [p.CONSTRUCTOR_PARAMS] = ctor;
        } else {
            // v2 declares `...CONSTRUCTOR_PARAMS`: a REST field. The serializer
            // emits one pipe-delimited segment per array entry, so it must get
            // the ARRAY. Pre-joining with '|' produces a single value CONTAINING
            // pipes, which the SDK validator rejects outright
            // ("CONSTRUCTOR_PARAMS[0] cannot contain pipe").
            p.CONSTRUCTOR_PARAMS = ctor;
        }
    }
    if (hasStaking) {
        p.COOLDOWN_BLOCKS = String(cooldownBlocks).trim();
        // Mirror the inline lane: blank destination means BURN, and saying so
        // in the params keeps the review screen honest.
        p.SLASH_DESTINATION = (slashDestination && String(slashDestination).trim()) || 'BURN';
    }
    return p;
}

/**
 * Constructor args as the ARRAY the wire wants, from either an array or the
 * pipe-delimited string the form collects. Empty segments are dropped so a
 * trailing separator cannot inject a blank argument.
 *
 * @param {string|string[]|undefined|null} v
 * @returns {string[]}
 */
export function normalizeConstructorParams(v) {
    if (v === undefined || v === null) return [];
    const arr = Array.isArray(v) ? v : String(v).split('|');
    return arr.map((s) => String(s).trim()).filter((s) => s.length > 0);
}

/**
 * The action_index of the leg that was just submitted, from EITHER shape the
 * indexer wait can resolve with.
 *
 * `waitForTxid` can settle with either of two response shapes:
 *
 *   - the WebSocket fast path settles with a NEW_ACTION event, which carries
 *     `action_index` at the top level;
 *   - the polling fallback settles with the explorer's TRANSACTION row,
 *     `{ tx_hash, block_index, actions: [ { action_index, action, status } ] }`,
 *     which carries no top-level index at all.
 *
 * Reading both shapes prevents a successfully indexed chunk from appearing
 * missing and being sent again during resume.
 *
 * One action per leg is not an assumption: each leg is a single `submitAction`
 * call carrying one `{ action: 'DEPLOY' }`, so its transaction holds exactly one
 * XChain action. The DEPLOY filter is belt-and-braces for a future batching
 * change, and falls back to the sole entry rather than refusing.
 */
function indexedActionIndex(res) {
    const indexed = res && res.indexed;
    if (!indexed || typeof indexed !== 'object') return null;
    const direct = indexed.action_index ?? indexed.actionIndex;
    if (direct !== undefined && direct !== null) return String(direct);
    const actions = Array.isArray(indexed.actions) ? indexed.actions : [];
    const leg = actions.find((a) => String((a && a.action) || '').toUpperCase() === 'DEPLOY')
        || (actions.length === 1 ? actions[0] : null);
    const idx = leg && (leg.action_index ?? leg.actionIndex);
    return idx === undefined || idx === null ? null : String(idx);
}

/**
 * Confirm ONE recorded chunk against the chain by its action_index.
 *
 * A recorded action_index only counts as done when the chain still reports it
 * VALID and still attributes it to this group and position - a reorg can drop
 * it, and a stale record must never let the assembler run against a chunk that
 * no longer exists (the assembly would index invalid and burn the fee).
 */
async function confirmByActionIndex({ sdk, record, chunk, actionIndex }) {
    let row = null;
    try {
        row = await sdk.getAction(String(actionIndex));
    } catch {
        // Unreadable is NOT confirmed: the caller re-sends. Re-sending costs a
        // fee; skipping a missing chunk costs the whole assembly, so this fails
        // toward spending.
        return false;
    }
    const data = row && row.data && !Array.isArray(row.data) ? row.data : row;
    const status = String((data && (data.status || (data.state && data.state.status))) || '').toLowerCase();
    const hashOnChain = String((data && (data.code_hash || (data.state && data.state.code_hash))) || '');
    const posOnChain = data && (data.chunk_index ?? (data.state && data.state.chunk_index));
    if (status !== 'valid') return false;
    if (hashOnChain && hashOnChain !== record.codeHash) return false;
    if (posOnChain !== undefined && posOnChain !== null && Number(posOnChain) !== Number(chunk.index)) return false;
    return true;
}

/**
 * The action_index a broadcast txid ended up as, or null while it has none.
 *
 * This is the lookup that closes the double-pay window. A chunk's
 * action_index is only knowable once the indexer has read it, but its TXID is
 * known the moment it is broadcast - so a run interrupted DURING the indexer
 * wait leaves a chunk that is on chain, paid for, and invisible to a record
 * that only tracks action_indexes.
 */
async function actionIndexForTxid({ sdk, txid }) {
    if (typeof sdk.getTransaction !== 'function') return null;
    let tx = null;
    try {
        tx = await sdk.getTransaction(String(txid), 'tx_hash');
    } catch {
        return null;
    }
    const data = tx && tx.data && !Array.isArray(tx.data) ? tx.data : tx;
    const actions = Array.isArray(data && data.actions) ? data.actions : [];
    const leg = actions.find((a) => String((a && a.action) || '').toUpperCase() === 'DEPLOY')
        || (actions.length === 1 ? actions[0] : null);
    const idx = leg && (leg.action_index ?? leg.actionIndex);
    return idx === undefined || idx === null ? null : String(idx);
}

// Bounds for the contract-resolution poll below. Same numbers the indexer wait
// and the SDK's own resolver use, so a caller that passes `waitOpts` once gets
// one consistent patience budget for the whole run.
const RESOLVE_TIMEOUT_MS = 120000;
const RESOLVE_INTERVAL_MS = 1500;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Which action_index the contract of an assembling DEPLOY ended up at, asked of
 * the chain rather than assumed.
 *
 * WHY this is not simply the assembler's own index: with deferred assembly the
 * group deploys at whichever piece COMPLETES it, so a group whose pieces
 * confirmed out of order (a reorg can do that to a run that was sequenced
 * correctly) has its contract, its address and its state at a chunk CARRIER's
 * index. Only the explorer knows which, and it says so on the assembler's own
 * action detail:
 *
 *   deployed_contract_index  the contract's action_index, or null
 *   assembly_status          `valid`, `pending: ... (awaiting chunks)`, or a
 *                            terminal `invalid: ...` / failure string
 *
 * The status is what makes the poll terminate: an assembler CONSUMED by a
 * failed completion (a hash mismatch at the completing carrier, a source
 * drained of gas) keeps a null index forever, and without the status a client
 * would poll it until the timeout on every resume.
 *
 * Neither field present means an OLDER explorer, which can only mean today's
 * rule: a `valid` assembler IS the contract, an `invalid` one is not.
 *
 * @param {{ sdk: any, actionIndex: string|number, timeoutMs?: number, intervalMs?: number }} args
 * @returns {Promise<{ contractActionIndex: string|null, status: string|null,
 *   terminal: boolean, blockIndex?: number|string|null }>}
 */
async function resolveDeployedContractIndex({ sdk, actionIndex, timeoutMs, intervalMs }) {
    const budget = Number(timeoutMs) > 0 ? Number(timeoutMs) : RESOLVE_TIMEOUT_MS;
    const wait = Number(intervalMs) > 0 ? Number(intervalMs) : RESOLVE_INTERVAL_MS;
    const deadline = Date.now() + budget;
    // What we answer if the poll runs out: unresolved, and NOT terminal, so the
    // caller keeps the run resumable instead of recording a contract that may
    // yet appear at another index.
    let unresolved = { contractActionIndex: null, status: null, terminal: false };
    for (;;) {
        let detail = null;
        try {
            detail = unwrapActionDetail(await sdk.getAction(String(actionIndex)));
        } catch {
            // An unreadable explorer is not a verdict; keep polling.
            detail = null;
        }
        if (detail) {
            const blockIndex = detail.block_index ?? detail.blockIndex ?? null;
            const idx = detail.deployed_contract_index;
            const assembly = detail.assembly_status;
            if (idx !== undefined || assembly !== undefined) {
                const status = assembly === undefined || assembly === null ? null : String(assembly);
                if (idx !== undefined && idx !== null && String(idx) !== '') {
                    return { contractActionIndex: String(idx), status, terminal: true, blockIndex };
                }
                // No index and no status says nothing yet, so it is asked again.
                if (status && !/^pending/i.test(status)) {
                    return { contractActionIndex: null, status, terminal: true, blockIndex };
                }
                unresolved = { contractActionIndex: null, status, terminal: false };
            } else {
                const own = String((detail.status || (detail.state && detail.state.status)) || '');
                if (/^valid/i.test(own)) {
                    return { contractActionIndex: String(actionIndex), status: own, terminal: true, blockIndex };
                }
                if (/^(?:invalid|failed|reverted|out_of_resource)/i.test(own)) {
                    return { contractActionIndex: null, status: own, terminal: true, blockIndex };
                }
                unresolved = { contractActionIndex: null, status: own || null, terminal: false };
            }
        }
        if (Date.now() + wait > deadline) return unresolved;
        await sleep(wait);
    }
}

/** What a saved publish's final part came to, asked once; null while it has no result. */
export async function savedFinalPart({ sdk, record }) {
    const actionIndex = await actionIndexForTxid({ sdk, txid: record.deployTxid });
    if (!actionIndex) return null;
    const resolved = await resolveDeployedContractIndex({ sdk, actionIndex, timeoutMs: 1, intervalMs: 2 });
    return resolved.terminal ? resolved : null;
}

/**
 * Has a saved publish already created its contract? Its final part is asked
 * once; anything but a contract is no.
 */
export async function savedPublishIsDone({ sdkRegistry, chainId, record }) {
    if (record.stage === 'done') return true;
    if (record.stage !== 'assembling' || !record.deployTxid) return false;
    const result = await savedFinalPart({ sdk: sdkRegistry.get(chainId), record });
    return Boolean(result?.contractActionIndex);
}

/** The resumable stop when the group has not finished assembling yet. */
function stillAssemblingError(status) {
    return new Error('deployChunkedRun: the assembling DEPLOY has not deployed its contract yet '
        + `(${status || 'no answer from the explorer'}); the run is saved and can be resumed `
        + 'once the chain catches up');
}

/**
 * Re-verify a resumed record's chunks against the chain.
 *
 * TWO WAYS IN, and the second one is a separate case. A chunk recorded with an
 * `actionIndex` is checked directly. A chunk recorded with only a `txid` -
 * broadcast, but interrupted before the indexer answered - is resolved through
 * that txid first. Without the second path a resume re-sends and re-pays for a
 * chunk the chain already holds, which is exactly what the resume banner
 * promises will not happen ("Finishing costs only the remaining ones").
 *
 * MEASURED, on Bitcoin regtest: interrupting a two-chunk run during leg 2's
 * indexer wait produced THREE carriers - 2223 (chunk 0), 2224 (chunk 1, from
 * the interrupted run) and 2225 (chunk 1 again, from the resume). Consensus
 * rule 3 dedups by position, lowest action_index wins, so 2224 stood and 2225
 * was a fee paid for nothing. The window is the width of the indexer wait, up
 * to 120s per leg, on a flow whose own copy tells the user it takes a few
 * minutes and to leave the wallet open.
 *
 * @returns {Promise<{confirmed: Set<number>, backfilled: Array<{index: number, actionIndex: string}>}>}
 */
export async function verifyRecordedChunks({ sdkRegistry, chainId, record }) {
    const sdk = sdkRegistry.get(chainId);
    /** @type {Set<number>} */
    const confirmed = new Set();
    /** @type {Array<{index: number, actionIndex: string}>} */
    const backfilled = [];
    for (const c of record.chunks || []) {
        if (c.actionIndex) {
            if (await confirmByActionIndex({ sdk, record, chunk: c, actionIndex: c.actionIndex })) {
                confirmed.add(Number(c.index));
            }
            continue;
        }
        if (!c.txid) continue;
        const resolved = await actionIndexForTxid({ sdk, txid: c.txid });
        if (!resolved) continue;
        // Held to the SAME standard as a recorded index: valid, this group, this
        // position. A txid that indexed invalid is not a chunk the assembler can
        // use, and skipping it would buy an assembly that cannot succeed.
        if (await confirmByActionIndex({ sdk, record, chunk: c, actionIndex: resolved })) {
            confirmed.add(Number(c.index));
            backfilled.push({ index: Number(c.index), actionIndex: resolved });
        }
    }
    return { confirmed, backfilled };
}

/**
 * The parts a resumed run will not send again: the ones it confirms on chain,
 * and the ones still on their way to being indexed, which it waits for.
 *
 * @returns {Promise<Set<number>>}
 */
export async function chunksNotSentAgain({ sdkRegistry, chainId, record }) {
    const sdk = sdkRegistry.get(chainId);
    const { confirmed } = await verifyRecordedChunks({ sdkRegistry, chainId, record });
    for (const chunk of record.chunks || []) {
        if (!chunk.txid || chunk.actionIndex || confirmed.has(Number(chunk.index))) continue;
        if (await actionIndexForTxid({ sdk, txid: chunk.txid })) continue;
        const status = await legChainStatus({ sdk, txid: chunk.txid, address: record.sourceAddress });
        if (status === 'confirmed' || status === 'mempool') confirmed.add(Number(chunk.index));
    }
    return confirmed;
}

/** Publishes running now, for callers that keep no set of their own. */
const PUBLISHES_RUNNING = new Set();

/** One address publishes one source once at a time; this names that publish in the `running` set. */
export function publishRunKey(chainId, address, codeHash) {
    return JSON.stringify([chainId, address, codeHash]);
}

/**
 * Run (or resume) a chunked deploy end to end.
 *
 * Legs are sequential by consensus requirement, and each is a separate signed
 * transaction: a hardware signer confirms N+1 times. Watcher mode is refused
 * (an encode-only wallet cannot complete a run whose later legs depend on
 * earlier ones being signed and confirmed first).
 *
 * @param {object} opts
 * @param {any} opts.vault
 * @param {string} opts.walletId
 * @param {string} [opts.password]
 * @param {any} [opts.signer]
 * @param {any} opts.chainRegistry
 * @param {any} opts.sdkRegistry
 * @param {string} opts.chainId
 * @param {any} opts.from
 * @param {string} opts.code
 * @param {string} opts.gasLimit
 * @param {string} [opts.name]   legacy label; the contract's own `meta.name` is used when absent
 * @param {string|string[]} [opts.constructorParams]
 * @param {string} [opts.cooldownBlocks]
 * @param {string} [opts.slashDestination]
 * @param {number} [opts.feePerKb]
 * @param {boolean} [opts.payFeeInNativeCoin]: pay each leg's protocol fee in the native
 *   coin. Every leg is its own priced DEPLOY (the carriers per CODE_PART byte, the assembler at
 *   VM_DEPLOY_BASE), so the flag belongs on all of them or the run stalls partway through.
 * @param {string} [opts.approvedNativeFeeSats] most this run may pay in the native coin, as reviewed
 * @param {string} [opts.approvedXchainFee] most this run may pay in XCHAIN, as reviewed
 * @param {number} [opts.feeRetryMs] pause before a busy or failed fee read is asked again
 * @param {string} [opts.resumeId]   existing pendingDeploy id to continue
 * @param {string} [opts.publishId]  id for this publish's own record; asking again with the
 *   same id continues the record it created, if it created one
 * @param {Set<string>} [opts.running]   the publishes running in this host; one address
 *   publishes one source once at a time
 * @param {(phase: string, data: object) => void} [opts.onProgress]
 * @param {(txid: string, opts?: object) => Promise<unknown>} [opts.waitForTxid]
 * @param {object} [opts.waitOpts]   options for ONE indexer-wait round
 * @param {number} [opts.indexPatienceMs]   total indexer patience per leg, across rounds
 *   (default 15 minutes); see deployLegWait.js
 */
export async function deployChunkedRun(opts) {
    if (!opts) throw new Error('deployChunkedRun: opts is required');
    if (!opts.vault) throw new Error('deployChunkedRun: vault is required');
    if (typeof opts.code !== 'string' || !opts.code.trim()) {
        throw new Error('deployChunkedRun: code is required');
    }
    if (!opts.gasLimit) throw new Error('deployChunkedRun: gasLimit is required');
    // CONTRACT_META_REQUIRED, before any leg is planned or composed. A chunked
    // group is judged once, at completion, on the ASSEMBLED source - so a
    // source with no `meta` buys N paid carriers and an assembler that indexes
    // `invalid`. A resume is refused on the same read: its chunks are already
    // sunk, and the assembler it is about to pay for cannot succeed.
    const meta = preflightContractMeta({
        sdkRegistry: opts.sdkRegistry,
        chainId: opts.chainId,
        code: opts.code,
    });
    // The contract's own name for the record and the assembling leg's pending
    // line. `opts.name` stays ahead of it only so an older caller that still
    // passes one is not silently overridden.
    const contractName = opts.name || metaNameOf(meta) || undefined;
    // Each leg must be INDEXED before the next is built (consensus rule 2), so
    // the indexer wait is mandatory here, unlike every single-leg flow where it
    // is an optional hook. Default it from the SDK rather than making every
    // caller (software route, HW wrapper, tests) remember to pass one.
    const sdkForWait = opts.sdkRegistry && opts.sdkRegistry.get(opts.chainId);
    const waitForTxid = typeof opts.waitForTxid === 'function'
        ? opts.waitForTxid
        : (sdkForWait && typeof sdkForWait.waitForAction === 'function'
            ? (txid, o) => sdkForWait.waitForAction(txid, o)
            : null);
    if (!waitForTxid) {
        throw new Error('deployChunkedRun: no indexer wait available (each chunk must index before the next leg)');
    }
    const source = normalizeSource(opts.from, 'deployChunkedRun');
    const progress = typeof opts.onProgress === 'function' ? opts.onProgress : () => {};

    const plan = planChunkedDeploy({
        sdkRegistry: opts.sdkRegistry,
        chainId: opts.chainId,
        code: opts.code,
        gasLimit: opts.gasLimit,
        constructorParams: opts.constructorParams,
        cooldownBlocks: opts.cooldownBlocks,
        slashDestination: opts.slashDestination,
    });
    if (plan.single) {
        throw new Error('deployChunkedRun: this source fits a single DEPLOY; use deployAction instead');
    }

    const assembleFromOpts = assembleParams({
        codeHash: plan.codeHash,
        gasLimit: opts.gasLimit,
        constructorParams: opts.constructorParams,
        cooldownBlocks: opts.cooldownBlocks,
        slashDestination: opts.slashDestination,
    });

    // Taken before anything is awaited and held in memory only, so every end of
    // the run and every restart of the wallet gives it back.
    const running = opts.running || PUBLISHES_RUNNING;
    const publishKey = publishRunKey(opts.chainId, source.address, plan.codeHash);
    if (running.has(publishKey)) throw new DeployStoppedError('already-running');
    running.add(publishKey);
    try {
        return await publishParts({
            opts, plan, source, progress, waitForTxid, sdkForWait, contractName, assembleFromOpts,
        });
    } finally {
        running.delete(publishKey);
    }
}

/** The run itself, once it is planned and no other run of the same publish is active. */
async function publishParts({
    opts, plan, source, progress, waitForTxid, sdkForWait, contractName, assembleFromOpts,
}) {
    // Resume or start. A resumed record is only usable for the SAME group and
    // the SAME deployer (consensus rule 1).
    const savedId = opts.resumeId || opts.publishId;
    let record = (savedId && await opts.vault.pendingDeploys.get(savedId)) || null;
    if (opts.resumeId && !record) throw new Error(`deployChunkedRun: no pending deploy "${opts.resumeId}"`);
    if (record) {
        if (record.codeHash !== plan.codeHash) {
            throw new Error('deployChunkedRun: the source has changed since this deploy started '
                + '(CODE_HASH mismatch); its chunks cannot be reused, start a new deploy');
        }
        if (record.sourceAddress !== source.address) {
            throw new Error('deployChunkedRun: this deploy was started from '
                + record.sourceAddress + '; chunks are gathered per-deployer, so it must be '
                + 'finished from that same address');
        }
        if (record.stage === 'failed') {
            throw new DeployStoppedError(record.failureCode || 'final-part-refused', record.failureReason);
        }
        if (record.stage === 'done') {
            return {
                txid: record.deployTxid,
                contractActionIndex: record.contractActionIndex,
                pendingDeployId: record.id,
                codeHash: plan.codeHash,
                totalChunks: plan.totalChunks,
                nothingSent: true,
            };
        }
    }

    // On a RESUME the assembling leg comes from the record, not from the
    // caller's current arguments. The record stores `assembleParams` for exactly
    // this - "the DEPLOY v2/v3 params for phase 2", per its schema - and nothing
    // read it back, so a resumed run rebuilt phase 2 from whatever the form
    // happened to hold. The form's resume button restores the CODE and the NAME
    // and nothing else, so a resumed deploy silently lost:
    //   - the GAS_LIMIT (measured empty after a real resume, so it fell back to
    //     the auto-suggested value: a different limit than the one planned),
    //   - CONSTRUCTOR_PARAMS entirely, and
    //   - COOLDOWN_BLOCKS / SLASH_DESTINATION, which drops a stakeable v3 deploy
    //     to a NON-stakeable v2 - silently, and a deploy is immutable.
    // The chunks are unaffected either way (CODE_HASH is a function of the source
    // alone, and the record's is checked above), so this is purely about phase 2
    // being the deploy that was planned.
    const assemble = (record && record.assembleParams
        && String(record.assembleParams.CODE_HASH || '') === String(plan.codeHash))
        ? record.assembleParams
        : assembleFromOpts;

    // The same patience budget the indexer wait gets, under the waiter's own
    // option names.
    const resolveBounds = {
        timeoutMs: opts.waitOpts && opts.waitOpts.timeout,
        intervalMs: opts.waitOpts && opts.waitOpts.pollInterval,
    };

    // Note on the record which leg is waiting on the indexer and what the
    // chain says about it. The run executes in the host with no progress
    // channel to the screen, so the deploy form reads this note off the same
    // pendingDeploy listing its resume banner uses. Best-effort: a failed
    // write must not end a wait over a leg that is already on chain.
    const noteIndexerWait = async (wait) => {
        record = { ...record, indexerWait: wait };
        try {
            await opts.vault.pendingDeploys.put(record);
        } catch { /* the next persist carries it */ }
    };

    /**
     * The indexer wait for one leg (a chunk index, or null for the assembler).
     * A round that times out is checked against the chain and waited on again
     * while the leg is confirmed or in the mempool, so an indexer holding tip
     * blocks for several minutes no longer stops the run between chunks.
     */
    const legWait = (legIndex) => async (txid, o) => {
        const isChunk = legIndex !== null;
        try {
            return await waitForLegIndexed({
                waitForTxid,
                sdk: opts.sdkRegistry.get(opts.chainId),
                txid,
                waitOpts: o,
                address: source.address,
                patienceMs: opts.indexPatienceMs,
                legLabel: isChunk ? `Chunk ${legIndex + 1} of ${plan.totalChunks}` : 'The assembling transaction',
                isChunk,
                onChainWait: ({ chainState, waitedMs, startedAt }) => {
                    progress(isChunk ? 'chunk-indexer-wait' : 'assemble-indexer-wait', {
                        index: legIndex, total: plan.totalChunks, txid, chainState, waitedMs,
                    });
                    noteIndexerWait({
                        leg: legIndex,
                        total: plan.totalChunks,
                        txid: String(txid),
                        chainState,
                        since: new Date(startedAt).toISOString(),
                    });
                },
            });
        } finally {
            if (record.indexerWait) await noteIndexerWait(null);
        }
    };

    /** Save why the final part created no contract, then stop with that reason. */
    const stopAfterFinalPart = async (outcome, resolved) => {
        const { status } = resolved;
        record = {
            ...record,
            contractActionIndex: null,
            stage: outcome.final ? 'failed' : 'assembling',
            failureCode: outcome.code,
            failureReason: status,
            partsUsed: finalPartUsedParts({ ...resolved, chainId: opts.chainId }),
        };
        await opts.vault.pendingDeploys.put(record);
        throw new DeployStoppedError(outcome.code, status);
    };

    // A resume that already broadcast the assembling leg must ASK the chain what
    // that leg produced before it sends anything at all.
    //
    // Under deferred assembly the group deploys at whichever piece completes it,
    // so a resume that blindly re-sent the assembler would land it against a
    // COMPLETE group: the indexer deploys it inline, at the new assembler's
    // index, and the deployer has paid twice for two contracts, the second one
    // at an address nothing points at. The txid stamped at broadcast (below) is
    // the only handle a run interrupted during the indexer wait keeps.
    if (record && record.stage === 'assembling' && record.deployTxid) {
        const sdk = opts.sdkRegistry.get(opts.chainId);
        let assemblerIndex = await actionIndexForTxid({ sdk, txid: record.deployTxid });
        let dropped = false;
        if (!assemblerIndex) {
            // Broadcast but not indexed YET: wait on it exactly as the
            // interrupted run would have, rather than paying for a second one.
            try {
                const waited = await legWait(null)(record.deployTxid, opts.waitOpts);
                assemblerIndex = indexedActionIndex({ indexed: waited });
            } catch (err) {
                // Still on chain or in the mempool, or unreadable: stop
                // resumably, since a second assembler against a group that
                // completes can buy a second contract.
                if (legMayBeOnChain(err)) throw err;
                assemblerIndex = await actionIndexForTxid({ sdk, txid: record.deployTxid });
                // Only a transaction the network says it does not hold is sent again.
                dropped = err?.code === LEG_NOT_INDEXED;
            }
        }
        if (!assemblerIndex && !dropped) throw stillAssemblingError(null);
        if (assemblerIndex) {
            const resolved = await resolveDeployedContractIndex({
                sdk, actionIndex: assemblerIndex, ...resolveBounds,
            });
            if (resolved.contractActionIndex) {
                record = {
                    ...record, contractActionIndex: resolved.contractActionIndex, stage: 'done',
                    failureCode: null, failureReason: null,
                    partsUsed: finalPartUsedParts({ ...resolved, chainId: opts.chainId }),
                };
                await opts.vault.pendingDeploys.put(record);
                progress('assemble-done', { actionIndex: record.contractActionIndex, resumed: true });
                return {
                    txid: record.deployTxid,
                    contractActionIndex: record.contractActionIndex,
                    pendingDeployId: record.id,
                    codeHash: plan.codeHash,
                    totalChunks: plan.totalChunks,
                    nothingSent: true,
                };
            }
            if (!resolved.terminal) throw stillAssemblingError(resolved.status);
            const outcome = finalPartOutcome({ ...resolved, chainId: opts.chainId });
            // Start-up code that failed can fail the same way again, so it is
            // shown once before Resume pays for another final part.
            const unseen = outcome.code === 'start-up-failed' && record.failureCode !== outcome.code;
            if (outcome.final || unseen) await stopAfterFinalPart(outcome, resolved);
        }
    }

    const verified = record
        ? await verifyRecordedChunks({ sdkRegistry: opts.sdkRegistry, chainId: opts.chainId, record })
        : { confirmed: new Set(), backfilled: [] };
    const alreadyConfirmed = verified.confirmed;
    // Persist anything the txid lookup recovered, so a second interruption does
    // not have to re-derive it (and so the resume banner's "N of M" is honest).
    if (verified.backfilled.length > 0) {
        const byIndex = new Map(verified.backfilled.map((b) => [b.index, b.actionIndex]));
        record = {
            ...record,
            chunks: record.chunks.map((c) => (byIndex.has(Number(c.index))
                ? { ...c, actionIndex: byIndex.get(Number(c.index)) }
                : c)),
        };
        await opts.vault.pendingDeploys.put(record);
    }

    const fundsStartup = deployRunsStartup({
        sdk: sdkForWait,
        params: { CONSTRUCTOR_PARAMS: assemble.CONSTRUCTOR_PARAMS },
        sourceCode: opts.code,
    });
    const canQuote = typeof sdkForWait?.quoteNativeFee === 'function';
    const paysInCoin = Boolean(opts.payFeeInNativeCoin);
    const approvedText = String((paysInCoin ? opts.approvedNativeFeeSats : opts.approvedXchainFee) ?? '').trim();
    const approved = paysInCoin
        ? (/^\d+$/.test(approvedText) ? BigInt(approvedText) : null)
        : xchainFeeUnits(approvedText);
    let committed = 0n;

    /**
     * Stop over a refusal of the source or of its parts. The network's quotes apply the
     * load limit some blocks early, so it ends the publish only once in force.
     */
    const stopOverRefusal = async (kind, quote) => {
        const lasting = kind !== 'contract-refused' || await deployLoadLimitIsActive(sdkForWait, {
            gasLimit: assemble.GAS_LIMIT, source: source.address, retryMs: opts.feeRetryMs, payFeeInNativeCoin: paysInCoin,
        });
        const code = lasting ? kind : 'contract-refused-soon';
        const reason = String(quote.error || quote.status || '');
        if (record && lasting) {
            record = { ...record, stage: 'failed', failureCode: code, failureReason: reason };
            await opts.vault.pendingDeploys.put(record);
        }
        throw new DeployStoppedError(code, reason);
    };

    /** A fee answer with an amount in it, or a stop: no amount, no signature. */
    const knownFee = async (quote) => {
        const kind = deployRefusalKind(quote);
        if (kind) await stopOverRefusal(kind, quote);
        if (feeQuoteIsDefiniteRefusal(quote, { payFeeInNativeCoin: paysInCoin })) {
            throw new NativeFeeForfeitError({ reason: quote.supported === false ? 'unsupported' : 'invalid', quote });
        }
        if (!quote || quote.supported === false || quote.valid === false
            || xchainFeeUnits(quote.xchainFee) === null) {
            throw new DeployStoppedError('fee-not-checked', quote?.error);
        }
        return quote;
    };

    /** What the complete source costs an XCHAIN payer in one transaction. */
    const wholeSourceXchain = async () => {
        const whole = await knownFee(await settledFeeQuote(
            () => explorerFreshScope(sdkForWait, () => readWholeDeployQuote(
                sdkForWait, wholeDeployParams(opts.code, assemble), source.address,
            )),
            { retryMs: opts.feeRetryMs, payFeeInNativeCoin: paysInCoin },
        ));
        return xchainFeeUnits(selectDeployConstructorFee(whole, { fundConstructor: fundsStartup }).xchainFee) ?? 0n;
    };

    // Parts an earlier publish used up can never make another contract. The
    // chain is asked only for a new publish: a saved one's own parts are there.
    const used = await findUsedParts({
        vault: opts.vault, sdk: sdkForWait, walletId: opts.walletId, chainId: opts.chainId,
        source: source.address, codeHash: plan.codeHash, totalChunks: plan.totalChunks, savedId: record?.id,
    });
    // Nothing is wrong with this publish: it waits for the other one's result.
    if (used.code === 'final-part-open') throw new DeployStoppedError(used.code);
    if (used.code) await stopOverRefusal(used.code, {});

    // Price the complete source before any part is signed: the parts' own
    // quotes cannot tell that the assembled contract is one the network refuses.
    if (canQuote) {
        if (approved === null) throw new DeployStoppedError('fee-not-checked');
        await wholeSourceXchain();
    }

    if (!record) {
        record = createPendingDeploy({
            walletId: opts.walletId,
            chainId: opts.chainId,
            sourceAddress: source.address,
            codeHash: plan.codeHash,
            code: opts.code,
            totalChunks: plan.totalChunks,
            assembleParams: assembleFromOpts,
            name: contractName,
            id: opts.publishId,
        });
        await opts.vault.pendingDeploys.put(record);
    }

    /**
     * Write a leg's txid into the record the moment it is broadcast.
     *
     * The chunk row used to be written only AFTER the indexer wait
     * returned, so a run interrupted during that wait - up to 120s per leg, on a
     * flow that tells the user it takes a few minutes - left a chunk on chain,
     * paid for, and invisible to the resumed run, which re-sent and re-paid for
     * it. `submitWithSigner` emits 'waiting' with the final txid immediately
     * after broadcast, which is the earliest moment the txid is knowable, so
     * that is where the record is stamped. `verifyRecordedChunks` resolves a
     * txid-only chunk through the chain on resume.
     */
    const stampChunkTxid = async (index, txid) => {
        if (index === null || !txid) return;
        record = {
            ...record,
            chunks: record.chunks.map((c) => (Number(c.index) === Number(index)
                ? { ...c, txid: String(txid) }
                : c)),
        };
        await opts.vault.pendingDeploys.put(record);
    };

    /** A part that has to be sent again no longer counts as sent. */
    const clearChunkTxid = async (index) => {
        record = {
            ...record,
            chunks: record.chunks.map((c) => (Number(c.index) === Number(index) ? { ...c, txid: null } : c)),
        };
        await opts.vault.pendingDeploys.put(record);
    };

    /**
     * The same stamp for the ASSEMBLING leg, which carries no chunk index and
     * so is invisible to `stampChunkTxid`. Without it a run interrupted during
     * the assembler's indexer wait resumes with stage `assembling` and no txid,
     * so the resume cannot ask what that leg produced and re-sends; against a
     * group that meanwhile completed, that buys a SECOND contract.
     */
    const stampDeployTxid = async (txid) => {
        if (!txid || record.stage !== 'assembling') return;
        record = { ...record, deployTxid: String(txid), failureCode: null, failureReason: null, partsUsed: null };
        await opts.vault.pendingDeploys.put(record);
    };

    const legFee = async (actionData, fundConstructor) => {
        if (!canQuote) return null;
        const quote = await settledFeeQuote(() => explorerFreshScope(
            sdkForWait,
            () => sdkForWait.quoteNativeFee(actionData, { source: source.address }),
        ), { retryMs: opts.feeRetryMs, maxAttempts: SDK_QUOTE_CALLS, payFeeInNativeCoin: paysInCoin });
        return selectDeployConstructorFee(await knownFee(quote), { fundConstructor });
    };

    /** What this part pays, or undefined when it has to be built again at a new price. */
    const legAmount = async (composed, fresh, chunkIndex, attempt) => {
        if (!fresh) return 0n;
        let amount;
        if (paysInCoin) {
            const comparison = compareNativeFeeQuote({ composed: composed.quote, fresh });
            const paid = String(composed.quote?.requiredFeeSatsExact ?? composed.quote?.requiredFeeSats ?? '').trim();
            if (!/^\d+$/.test(paid) || comparison.verdict === 'unavailable' || comparison.verdict === 'invalid') {
                throw new DeployStoppedError('fee-not-checked', comparison.reason);
            }
            if (isNativeFeeRefusal(comparison)) {
                if (attempt < 3) return undefined;
                throw new DeployStoppedError('fee-not-checked', comparison.verdict);
            }
            amount = BigInt(paid);
        } else {
            amount = xchainFeeUnits(fresh.xchainFee);
            // The final part owes the whole source's price at the height it is
            // sent, which its own quote does not say.
            if (chunkIndex === null) {
                const whole = await wholeSourceXchain();
                if (whole > amount) amount = whole;
            }
        }
        if (committed + amount > approved) throw new DeployStoppedError('fee-over-limit');
        return amount;
    };

    const submitLeg = async (params, label, chunkIndex = null) => {
        const actionData = { action: 'DEPLOY', params };
        const fundConstructor = chunkIndex === null && fundsStartup;
        const encoderOpts = {
            pubkey: source.publicKey,
            // Fund by address and return change to the spender: every leg
            // spends the previous leg's confirmed change from this same
            // address, and the tracker cannot resolve a raw pubkey to a script.
            sourceAddress: source.address,
            change: source.address,
            ...(opts.fee !== undefined && { fee: opts.fee }),
            ...(opts.feePerKb !== undefined && { feePerKb: opts.feePerKb }),
            ...(opts.rbf !== undefined && { rbf: opts.rbf }),
            // Per leg, not once for the run: each carrier and the assembler is a
            // separate DEPLOY the chain prices and checks on its own, so a flag
            // applied to only some of them buys N paid chunks and no contract.
            ...(opts.payFeeInNativeCoin !== undefined && { payFeeInNativeCoin: opts.payFeeInNativeCoin }),
            fundDeployConstructor: fundConstructor,
        };
        const build = () => composeActionForConfirm({
            vault: opts.vault,
            chainRegistry: opts.chainRegistry,
            sdkRegistry: opts.sdkRegistry,
            chainId: opts.chainId,
            actionData,
            encoderOpts,
            source: source.address,
            ownAddresses: [source.address],
            signer: opts.from,
        });
        const compose = async (lastTry = false) => {
            try {
                return await build();
            } catch (err) {
                const kind = deployRefusalKind(err?.quote);
                if (kind) await stopOverRefusal(kind, err.quote);
                const unread = err?.code !== 'ACTION_TOO_LARGE'
                    && (err?.duringFeeQuote === true || feeQuoteIsUnfinished(err));
                if (!unread) throw err;
                // The build has already waited for a busy service; any other unread price is asked for once more.
                if (lastTry || feeQuoteIsBusy(err)) {
                    throw new DeployStoppedError('fee-not-checked', err.quote?.error || err.message);
                }
                await sleep(opts.feeRetryMs ?? FEE_QUOTE_DEFAULT_RETRY_MS);
                return compose(true);
            }
        };
        let composed;
        let amount;
        // A price that moved while this part was built is answered by building it again.
        for (let attempt = 1; amount === undefined; attempt += 1) {
            composed = await compose();
            try {
                amount = await legAmount(composed, await legFee(actionData, fundConstructor), chunkIndex, attempt);
            } catch (err) {
                try { await composed?.releaseEncoderInputs?.(); } catch { /* the reservation expires */ }
                throw err;
            }
            if (amount === undefined) {
                try { await composed?.releaseEncoderInputs?.(); } catch { /* the reservation expires */ }
            }
        }
        const result = await submitComposedLeg(composed, {
            vault: opts.vault,
            walletId: opts.walletId,
            password: opts.password,
            signer: opts.signer,
            bip39Passphrase: opts.bip39Passphrase,
            chainRegistry: opts.chainRegistry,
            sdkRegistry: opts.sdkRegistry,
            chainId: opts.chainId,
            actionData,
            encoderOpts,
            prebuiltPsbt: prebuiltPsbtFromComposed(composed),
            signingPaths: [source.derivationPath
                ? { inputIndex: 0, path: source.derivationPath }
                : { inputIndex: 0, addressId: source.addressId }],
            pendingTxMeta: {
                fromAddress: source.address,
                toAddress: null,
                actionSummary: label,
            },
            // Patient across rounds; the record's txid stamp below lands first.
            waitForTxid: legWait(chunkIndex),
            waitOpts: opts.waitOpts,
            onProgress: (phase, data) => {
                // 'waiting' is fired with the final txid right after broadcast and
                // before the indexer wait, which is exactly the window this closes.
                // Fire-and-forget: a failed vault write must not abort a leg that is
                // already on the wire, and the next persist covers it.
                if ((phase === 'waiting' || phase === 'broadcasting') && data && data.txid) {
                    const stamp = chunkIndex === null
                        ? stampDeployTxid(data.txid)
                        : stampChunkTxid(chunkIndex, data.txid);
                    stamp.catch(() => {});
                }
            },
            onBroadcastFailure: opts.onBroadcastFailure,
            // Read only when no prebuilt PSBT rides along (the atomic build path);
            // with one, the compose above and its tamperVerified gate are the check.
            verifyBuiltTx: true,
        });
        committed += amount;
        return result;
    };

    // Phase 1: carriers, in order, each indexed before the next.
    for (let i = 0; i < plan.totalChunks; i++) {
        if (alreadyConfirmed.has(i)) {
            progress('chunk-skipped', { index: i, total: plan.totalChunks });
            continue;
        }
        // Second window: a chunk whose txid we hold but which the chain
        // does not YET carry an action for. `verifyRecordedChunks` could not
        // confirm it because the transaction is still unmined - measured live,
        // where a resume re-sent a chunk that was sitting in the mempool and
        // confirmed a moment later, producing two carriers for one position.
        //
        // Re-sending is not the honest move when the txid is known: WAIT on it,
        // exactly as the interrupted run would have. The wait is the same
        // `waitForTxid` every leg already uses, so a transaction that confirms
        // costs nothing extra, and one that is genuinely gone falls through to a
        // re-send after its own timeout - which is the right trade, since the
        // alternative pays a second fee every time.
        const pending = (record.chunks || []).find(
            (c) => Number(c.index) === i && c.txid && !c.actionIndex,
        );
        if (pending) {
            progress('chunk-waiting', { index: i, total: plan.totalChunks, txid: pending.txid });
            let recovered = null;
            try {
                const waited = await legWait(i)(pending.txid, opts.waitOpts);
                const idx = indexedActionIndex({ indexed: waited });
                if (idx && await confirmByActionIndex({
                    sdk: opts.sdkRegistry.get(opts.chainId), record, chunk: pending, actionIndex: idx,
                })) {
                    recovered = idx;
                }
            } catch (err) {
                // A chunk the chain holds, or may hold, is never sent twice:
                // stop resumably and let the next resume wait on it again.
                if (legMayBeOnChain(err)) throw err;
                // Dropped, rejected, or no chain read to go on: re-send below.
            }
            if (recovered) {
                record = {
                    ...record,
                    chunks: record.chunks.map((c) => (Number(c.index) === i
                        ? { ...c, actionIndex: recovered }
                        : c)),
                };
                await opts.vault.pendingDeploys.put(record);
                progress('chunk-done', { index: i, total: plan.totalChunks, actionIndex: recovered });
                continue;
            }
            await clearChunkTxid(i);
        }
        progress('chunk-start', { index: i, total: plan.totalChunks });
        const res = await submitLeg(
            chunkCarrierParams({
                codeHash: plan.codeHash,
                index: i,
                totalChunks: plan.totalChunks,
                part: plan.parts[i],
            }),
            `Publish chunk ${i + 1} of ${plan.totalChunks}`,
            i,
        );
        const actionIndex = indexedActionIndex(res);
        if (!actionIndex) {
            throw new Error(`deployChunkedRun: chunk ${i + 1} of ${plan.totalChunks} did not index; `
                + 'the run is saved and can be resumed once the chain catches up');
        }
        // Persist BEFORE the next leg: a crash here must not lose a paid-for chunk.
        record = {
            ...record,
            chunks: record.chunks.map((c) => (c.index === i
                ? { ...c, txid: res.txid || (res.broadcast && res.broadcast.txid) || null, actionIndex }
                : c)),
        };
        await opts.vault.pendingDeploys.put(record);
        progress('chunk-done', { index: i, total: plan.totalChunks, actionIndex });
    }

    record = { ...record, stage: 'assembling' };
    await opts.vault.pendingDeploys.put(record);

    // Phase 2: assemble. Every carrier now sits at a lower action_index.
    progress('assemble-start', { totalChunks: plan.totalChunks });
    const sentBefore = record.deployTxid || null;
    let deployRes;
    let assemblerIndex = null;
    try {
        deployRes = await submitLeg(assemble, `Publish contract "${contractName || '(unnamed)'}" (assembling ${plan.totalChunks} chunks)`);
        assemblerIndex = indexedActionIndex(deployRes);
    } catch (err) {
        // The indexer wait reports a refused action as an error. The action is
        // on chain, so its own record says why.
        if (err?.code !== 'ACTION_REJECTED' || !record.deployTxid || record.deployTxid === sentBefore) throw err;
        assemblerIndex = await actionIndexForTxid({ sdk: sdkForWait, txid: record.deployTxid });
        if (!assemblerIndex) throw err;
        deployRes = { txid: record.deployTxid };
    }
    record = {
        ...record,
        deployTxid: deployRes.txid || (deployRes.broadcast && deployRes.broadcast.txid) || record.deployTxid || null,
    };
    await opts.vault.pendingDeploys.put(record);
    // The contract is not necessarily at the assembler's own index - see
    // `resolveDeployedContractIndex`. Recording the leg's index without asking
    // would name the wrong action as the contract for every group whose pieces
    // confirmed out of order, and every deposit, execution and state read the
    // wallet made afterwards would address a contract that is not there.
    const resolved = assemblerIndex
        ? await resolveDeployedContractIndex({
            sdk: opts.sdkRegistry.get(opts.chainId), actionIndex: assemblerIndex, ...resolveBounds,
        })
        : null;
    // Awaiting chunks, or a result that cannot be read: the leg is on chain and
    // its txid is saved, so a later resume reads it again.
    if (!resolved?.terminal) throw stillAssemblingError(resolved?.status);
    if (!resolved.contractActionIndex) {
        await stopAfterFinalPart(finalPartOutcome({ ...resolved, chainId: opts.chainId }), resolved);
    }
    record = {
        ...record,
        contractActionIndex: resolved.contractActionIndex,
        stage: 'done',
        failureCode: null,
        failureReason: null,
        partsUsed: finalPartUsedParts({ ...resolved, chainId: opts.chainId }),
    };
    await opts.vault.pendingDeploys.put(record);
    progress('assemble-done', { actionIndex: record.contractActionIndex });

    return {
        ...deployRes,
        // The RESOLVED contract index, which `deployRes.indexed` does not carry:
        // that one is the assembling leg's own action, and the two differ
        // whenever another piece completed the group.
        contractActionIndex: record.contractActionIndex,
        pendingDeployId: record.id,
        codeHash: plan.codeHash,
        totalChunks: plan.totalChunks,
    };
}

/**
 * In-flight (not yet finished) chunked deploys for a wallet, newest first.
 * The form surfaces these as a resume banner: each one represents chunks
 * already paid for on chain.
 */
export async function listPendingDeploysForWallet({ vault, walletId }) {
    if (!vault) throw new Error('listPendingDeploysForWallet: vault is required');
    if (!walletId) throw new Error('listPendingDeploysForWallet: walletId is required');
    const rows = await vault.pendingDeploys.findBy('walletId', walletId);
    return rows
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** Drop a record (finished, or abandoned by the user). */
export async function clearPendingDeploy({ vault, id }) {
    if (!vault) throw new Error('clearPendingDeploy: vault is required');
    if (!id) throw new Error('clearPendingDeploy: id is required');
    await vault.pendingDeploys.delete(id);
    return { id };
}
