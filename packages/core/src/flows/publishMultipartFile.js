// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { chainTipBlockTime } from './balances.js';
import { legChainStatus } from './deployLegWait.js';
import { assertMultipartActive } from './multipartActivationGate.js';
import {
    FILE_MULTIPART_ACTIVATION_TIME,
} from './fileSizeLimits.js';
import { binaryStringOf, filePieceEncoderOpts } from './filePieceEncoderOpts.js';
import {
    recordPieceBeforeBroadcast,
    recoveryRecordFor,
} from './filePieceRecovery.js';
import { planResend } from './filePieceSequencer.js';
import {
    filePieceMayBeOnChain,
    waitForFilePieceIndexed,
    waitForMultipartComplete,
} from './filePieceWait.js';
import { matchFundingOutputs } from './multipartFundingMatch.js';
import { multipartFundingEncoderOpts } from './multipartFundingOpts.js';
import { notConfirmedError, waitForFundingConfirmed } from './multipartFundingWait.js';
import { piecePayloadBytes, planMultipartFile, quoteMultipartFile } from './multipartFilePlan.js';
import { planMultipartStream, readPlannedParts } from './multipartStreamPlan.js';
import { bytesPartSource } from './filePartSource.js';
import { multipartOutputFloor, multipartQuoteLanes } from './multipartQuoteLanes.js';
import { pairSizesForSource } from './uploadMethod.js';
import { MULTIPART_WAVE_PIECES, multipartWaveCount } from './multipartWaves.js';
import { confirmResumePick } from './multipartResumeMatch.js';
import { advanceUploadStage, withFunding } from './multipartUploadRecord.js';
import { createPendingFileUpload } from '../schemas/pendingFileUpload.js';
import { normalizeSource } from './sendToken.js';
import { utxoListOf } from './txInclusionProbe.js';
import { isAlreadyOnNetworkRejection, isFeeTooLowRejection, isSpendConflictRejection } from './broadcastPermanence.js';
import { gatedManifestActionData } from './gatedMultipartManifest.js';
import { recordGateOf, resumeGateOf } from './gatedUploadGate.js';
import {
    commitAdsStep,
    isAdsCountedSend,
    releaseAdsBookingScopes,
} from './ads.js';
import { assertSignerCanRevealLane } from './signerCapability.js';
import { assertSigningAllowed } from './panicMode.js';
import { assertSelfFundingBuild } from './buildGuards/ownSpend.js';
import { insufficientFundsQuote } from './maxSendable.js';
import {
    coinKey, coinsInUse, floorWithSpare, pickCoins, topUpCosts,
} from './uploadTopUp.js';
import {
    largestFirst, missingForUpload, pickFunding, planId, walkUpload,
} from './uploadPlan.js';
import { unsignedTxHex } from './psbtFeeRate.js';
import { rawTxid } from '../signers/verifySignedTx.js';
import { tickerForDescriptor } from '../registry/coinTicker.js';
import { dustThresholdForCoin, resolveDustThreshold } from '../sdk/nativeFeePreflight.js';
import {
    assertEnvelopeRevealBuild,
    assertPieceCommitBuild,
    assertStandardRevealBuild,
} from './buildGuards/multipartPiece.js';

const TXID = /^[0-9a-f]{64}$/i;
const PROTOCOL_COIN_TICKER = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' };
const FILE_FORMAT_FIELDS = Object.freeze({
    1: Object.freeze([
        'FILE_HASH', 'TOTAL_PARTS', 'TOTAL_BYTES', 'NAME', 'TYPE', 'TITLE', 'MEMO',
        'GATE_TICKER', 'ENCRYPTION_METHOD', 'KEY_HASH', 'GATE_MIN_AMOUNT', 'COMPRESSION',
    ]),
    2: Object.freeze(['FILE_HASH', 'PART_INDEX']),
});
const defaultSleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
// A just-broadcast funding transaction reaches the tracker's UTXO view seconds
// later, and a plain funding transaction never shows in the explorer's mempool
// rows, so a reading in this window that finds it nowhere is not yet evidence
// that the network dropped it.
const FUNDING_DROP_GRACE_MS = 60_000;
// The longest signed pair, in hex digits, an ordinary part keeps in its record while
// it is sent. A full envelope part is far longer and would fill a small store.
const MOST_SAVED_PAIR = 100_000;
// How many hex digits of topped-up pairs one upload keeps before it waits for the
// network to number them. They stay until then: no other bytes can spend their coins.
const MOST_SAVED_TOP_UPS = 2_000_000;
// How often a coin that is missing from the list is looked for again.
const COIN_GONE_READS = 2;
// The saved uploads running in this host: two windows never work on one at once.
const UPLOADS_RUNNING = new Set();

function progress(opts, phase, data = {}) {
    if (typeof opts.onProgress === 'function') opts.onProgress(phase, data);
}

function sourcePath(source) {
    return source.derivationPath
        ? { inputIndex: 0, path: source.derivationPath }
        : { inputIndex: 0, addressId: source.addressId };
}

function signingPaths(sdk, psbtHex, source) {
    const base = sourcePath(source);
    try {
        const count = sdk.wallet.decomposePsbt(psbtHex).inputs.length;
        return Array.from({ length: Math.max(1, count) }, (_unused, inputIndex) => ({
            ...base, inputIndex,
        }));
    } catch {
        return [base];
    }
}

async function signPsbt({ sdk, signer, chainId, source, psbt, reveal = false }) {
    return signer.signPsbt({
        psbtHex: psbt,
        chainId,
        signingPaths: signingPaths(sdk, psbt, source),
        ...(reveal ? { reveal: true } : {}),
    });
}

async function broadcast(encoder, signed) {
    try {
        await encoder.broadcastTx(signed.txHex);
    } catch (error) {
        if (!isAlreadyOnNetworkRejection(error)) throw error;
    }
}

function uploadAdsScope(ctx) {
    const wave = ctx.record.wave?.index ?? 0;
    return `fileUpload:${ctx.record.id}:w${wave}:transactions`;
}

async function bookUploadTx(ctx, txid) {
    if (!ctx.adsCounts || typeof txid !== 'string' || !TXID.test(txid)) return;
    try {
        await commitAdsStep({
            vault: ctx.adsVault,
            mainnet: true,
            bookingScope: uploadAdsScope(ctx),
            bookingKey: txid.toLowerCase(),
        });
    } catch (error) {
        ctx.adsBookingFailed = true;
        progress(ctx.opts, 'ads-commit-failed', {
            chainId: ctx.chainId,
            error: error && error.message ? String(error.message) : String(error),
        });
    }
}

async function bookPieceTxids(ctx, index) {
    const pieces = ctx.record.wave?.pieces ?? ctx.record.pieces;
    const piece = pieces.find((item) => item.index === index);
    for (const txid of piece?.signedTxids ?? []) await bookUploadTx(ctx, txid);
}

function manifestParams(plan) {
    const value = plan.manifestParams;
    return {
        VERSION: '1',
        FILE_HASH: value.fileHash,
        TOTAL_PARTS: String(value.totalParts),
        TOTAL_BYTES: String(value.totalBytes),
        NAME: value.name,
        TYPE: value.type,
        TITLE: value.title,
        MEMO: value.memo,
        GATE_TICKER: value.gateTicker,
        ENCRYPTION_METHOD: String(value.encryptionMethod || ''),
        KEY_HASH: value.keyHash,
        GATE_MIN_AMOUNT: String(value.gateMinAmount || ''),
        COMPRESSION: String(value.compression || ''),
    };
}

function pieceAction(plan, index, opts) {
    if (index === -1 && typeof opts.manifestActionData === 'function') {
        return opts.manifestActionData(plan.manifestParams);
    }
    const params = index === -1 ? manifestParams(plan) : {
        VERSION: '2', FILE_HASH: plan.fileHash, PART_INDEX: String(index),
    };
    return { action: 'FILE', params };
}

function invalidMultipartField(field) {
    const error = new Error(`Invalid multi-part FILE field: ${field}`);
    error.code = 'FILE_MULTIPART_FIELD_INVALID';
    return error;
}

function fileFieldValue(params, field) {
    const value = params[field];
    const text = value === undefined || value === null ? '' : String(value);
    if (text.includes('|')) throw invalidMultipartField(field);
    return text;
}

function fileActionString(actionData) {
    if (actionData?.action !== 'FILE') return null;
    const params = actionData.params || {};
    const version = String(params.VERSION ?? '');
    const fields = FILE_FORMAT_FIELDS[version];
    if (!fields) return null;
    const parts = ['FILE', version, ...fields.map((field) => fileFieldValue(params, field))];
    while (parts.length > 2 && parts[parts.length - 1] === '') parts.pop();
    return parts.join('|');
}

function pieceInput(plan, index, ctx) {
    const actionData = pieceAction(plan, index, ctx.opts);
    const data = fileActionString(actionData)
        ?? ctx.sdk.actions.createAction(actionData).actionString;
    return {
        kind: index === -1 ? 'manifest' : 'part',
        data,
        rawData: index === -1 ? undefined : ctx.part?.rawData,
    };
}

function pieceEncoderArgs(ctx, input, phase, signedCommitHex) {
    return {
        pieceKind: input.kind,
        lane: ctx.lane,
        buildMode: ctx.buildMode,
        phase,
        source: ctx.source,
        fundingOutput: ctx.fundingOutput,
        addedCoins: ctx.addedCoins,
        dust: ctx.dust,
        rate: ctx.rate,
        data: input.data,
        rawData: input.rawData,
        signedCommitHex,
    };
}

// Hand back the coins of a build that will not be used.
async function releaseBuild(ctx, encoded) {
    const id = encoded?.reservation?.id;
    if (!id || typeof ctx.sdk.encoder.releaseInputs !== 'function') return;
    try { await ctx.sdk.encoder.releaseInputs(id); } catch { /* the reservation lapses on its own */ }
}

async function buildCommit(ctx, input) {
    const commitOpts = filePieceEncoderOpts(pieceEncoderArgs(ctx, input, 'commit'));
    const encoded = await ctx.sdk.encoder.createTx(commitOpts);
    assertPieceCommitBuild(ctx, input, encoded);
    return encoded;
}

// A part as long as the real one: the size alone sets what its transactions cost.
function blankPart(ctx, index) {
    if (index === -1) return null;
    const part = ctx.plan.parts[index];
    return { rawData: new Uint8Array(part.byteLength ?? part.rawData.length) };
}

// What a part funded too low misses when it spends its own coin alone, else 0.
// The encoder's refusal names the sum; a build it does make is handed back.
async function lackOf(ctx, index) {
    const fundingOutput = outputFor(ctx.record, index);
    const probe = { ...ctx, fundingOutput, addedCoins: [], part: blankPart(ctx, index) };
    try {
        await releaseBuild(ctx, await buildCommit(probe, pieceInput(ctx.plan, index, probe)));
        return 0;
    } catch (error) {
        const quote = insufficientFundsQuote(error);
        return quote ? Math.max(0, Number(quote.outputs + quote.fee) - Number(fundingOutput.value)) : 0;
    }
}

// Which coins may not be added now, with `except` naming the parts built again.
async function usedCoins(ctx, except, sentBy) {
    const [held, uploads] = await Promise.all([
        ctx.opts.heldCoins(),
        ctx.opts.vault.pendingFileUploads.findBy('chainId', ctx.chainId),
    ]);
    return coinsInUse({ held, uploads, record: ctx.record, except, sentBy });
}

// The coins at the address that nothing else in this wallet holds or set aside.
async function freeCoins(ctx, except) {
    const [listed, taken] = await Promise.all([
        ctx.sdk.encoder.getUTXOs(ctx.source.address),
        usedCoins(ctx, except),
    ]);
    return (utxoListOf(listed) ?? [])
        .filter((coin) => !taken.has(coinKey(coin)) && !ctx.refused.has(coinKey(coin)));
}

function topUpNeeded(topUp) {
    return Object.assign(new Error('The upload needs more coins than were approved.'), { topUp });
}

const totalOf = (coins) => coins.reduce((total, coin) => total + Number(coin.value), 0);

const ownOutputs = (ctx, psbt) => ctx.sdk.wallet.decomposePsbt(psbt).outputs
    .filter((output) => output.address === ctx.source.address);
const backToAddress = (ctx, psbt) => totalOf(ownOutputs(ctx, psbt));

// What a commit takes from the address beside the part's own coin.
const takenByCommit = (ctx, encoded) => totalOf(ctx.addedCoins) - backToAddress(ctx, encoded.psbt);

// What a part costs for good: its own coin and the added ones, less all that either
// of its two transactions pays back.
const pairCost = (ctx, commitPsbt, revealPsbt) => Number(ctx.fundingOutput.value)
    + totalOf(ctx.addedCoins) - backToAddress(ctx, commitPsbt) - backToAddress(ctx, revealPsbt);

// Price all that is left of a saved upload and stop with it until it is approved:
// nothing is signed before. An upload that sets aside enough goes on as it is.
async function topUpFor(ctx, indexes, wave) {
    if (ctx.approval) {
        // The plan goes on, but nothing of the wave before does.
        ctx.topUp = {
            ...ctx.topUp, lacks: new Map(), picks: new Map(), changes: new Map(), indexes, wave,
        };
        return;
    }
    if (!ctx.opts.resumeId || typeof ctx.opts.heldCoins !== 'function') return;
    const lacks = new Map();
    const known = new Map();
    for (const index of indexes) {
        const kind = pieceKind(ctx, index);
        if (Number(outputFor(ctx.record, index).value) >= ctx.quote.outputs[index + 1]) continue;
        if (!known.has(kind)) known.set(kind, await lackOf(ctx, index));
        if (known.get(kind) > 0) lacks.set(index, known.get(kind));
    }
    if (lacks.size > 0 || (ctx.record.priced && wave < ctx.totalWaves - 1)) {
        await settlePrice(ctx, { lacks, indexes, wave });
    }
}

// Go on only with a price that stays inside what was approved for this very plan.
async function settlePrice(ctx, { lacks = new Map(), indexes, wave }) {
    const descriptor = ctx.opts.chainRegistry?.get?.(ctx.chainId);
    ctx.topUp = {
        lacks,
        indexes,
        wave,
        picks: new Map(),
        changes: new Map(),
        ticker: tickerForDescriptor(descriptor),
        costs: topUpCosts({
            descriptor, source: ctx.source, rate: ctx.rate,
            outputFloor: multipartOutputFloor({ descriptor, outputFloor: ctx.opts.outputFloor }),
            lane: ctx.lane,
            feeFloor: resolveDustThreshold(ctx.sdk) ?? dustThresholdForCoin(descriptor?.coin) ?? 0,
        }),
    };
    const price = await restPrice(ctx);
    ctx.approval ??= approvalOf(ctx, indexes, wave);
    if (price.missing !== undefined || !ctx.approval
        || Number(price.cost) > ctx.approval.cost || Number(price.more) > ctx.approval.more) {
        throw topUpNeeded(price);
    }
    ctx.record = { ...ctx.record, priced: true };
}

// Price what is left once more before a later wave of a priced upload is paid for.
async function priceNextWave(ctx, wave) {
    const pricedBefore = ctx.opts.resumeId && ctx.record.priced && typeof ctx.opts.heldCoins === 'function';
    if (!ctx.approval && !pricedBefore) return;
    if (ctx.approval) {
        ctx.approval.more += ctx.approval.back;
        ctx.approval.back = 0;
    }
    await settlePrice(ctx, { indexes: [], wave: wave - 1 });
}

function planIdOf(ctx, indexes, wave, { more, cost }) {
    return planId({
        record: ctx.record,
        address: ctx.source.address,
        rate: ctx.rate,
        wave,
        pieces: indexes.map((index) => ({ index, coin: outputFor(ctx.record, index) })),
        more,
        cost,
    });
}

// What was approved, when it names this upload, its coins, its rate and these sums.
function approvalOf(ctx, indexes, wave) {
    const { approvedPlan, approvedTopUp: more, approvedCost: cost } = ctx.opts;
    if (!approvedPlan || approvedPlan !== planIdOf(ctx, indexes, wave, { more, cost })) return null;
    return { more: Number(more), cost: Number(cost), back: 0 };
}

function payloadOf(ctx, index) {
    ctx.payloads ??= piecePayloadBytes(ctx.plan);
    return ctx.payloads[index + 1];
}

// Parts of one kind carry as many bytes on a coin of the same value.
const pieceKind = (ctx, index) => `${outputFor(ctx.record, index).value}:${payloadOf(ctx, index)}`;

// What one pair of this size costs, read from a pair the encoder builds over coins of
// this address and gets back unsigned. Null when they do not reach for one.
async function profileOf(ctx, index, pool) {
    const size = payloadOf(ctx, index);
    const known = ctx.profiles.get(size) ?? await tryPair(ctx, index, pool);
    if (known) ctx.profiles.set(size, known);
    return known;
}

async function tryPair(ctx, index, pool) {
    const { floor, input: inputCost } = ctx.topUp.costs;
    const enough = ctx.quote.outputs[index + 1] + 2 * floor;
    const worth = largestFirst(pool).filter((coin) => Number(coin.value) > inputCost);
    for (;;) {
        const coins = [];
        for (const coin of worth) {
            if (totalOf(coins) >= enough) break;
            if (!ctx.refused.has(coinKey(coin))) coins.push(coin);
        }
        if (coins.length === 0) return null;
        const [fundingOutput, ...addedCoins] = coins;
        const trial = { ...ctx, fundingOutput, addedCoins, dust: undefined, part: blankPart(ctx, index) };
        const input = pieceInput(ctx.plan, index, trial);
        let encoded;
        try {
            encoded = await buildCommit(trial, input);
        } catch (error) {
            if (insufficientFundsQuote(error)) return null;
            const held = refusedCoins(coins, error);
            if (held.length === 0) throw error;
            held.forEach((coin) => ctx.refused.set(coinKey(coin), error));
            continue;
        }
        try {
            const outputs = ctx.sdk.wallet.decomposePsbt(encoded.psbt).outputs
                .filter((output) => output.address !== ctx.source.address);
            const legs = totalOf(outputs);
            const backs = ownOutputs(ctx, await revealBefore(trial, input, encoded));
            const change = backToAddress(ctx, encoded.psbt);
            return {
                inputs: coins.length,
                fee: totalOf(coins) - legs - change,
                exact: change > 0,
                legs,
                legCount: outputs.length,
                reveal: legs - totalOf(backs),
                backs: backs.map(({ value }) => Number(value)),
            };
        } finally {
            await releaseBuild(trial, encoded);
        }
    }
}

// The second transaction of a commit that is not signed yet, handed back at once.
async function revealBefore(ctx, input, encoded) {
    const reveal = await buildReveal(ctx, input, encoded, () => {
        const txHex = unsignedTxHex(encoded.psbt, { filled: ctx.buildMode === 'two_step' });
        return { txHex, txid: rawTxid(txHex) };
    });
    await releaseBuild(ctx, reveal);
    return reveal.psbt;
}

// Price the parts of this wave still to send and every later wave, as one sum.
async function restPrice(ctx) {
    const { lacks, costs, ticker, indexes, wave } = ctx.topUp;
    const free = await freeCoins(ctx, indexes);
    const pool = [...indexes.map((index) => outputFor(ctx.record, index)), ...free];
    const pieceOf = async (index, own) => ({
        index,
        own: Number(own),
        lack: lacks.get(index) ?? 0,
        profile: await profileOf(ctx, index, pool),
    });
    const pieces = [];
    for (const index of indexes) pieces.push(await pieceOf(index, outputFor(ctx.record, index).value));
    const later = [];
    for (let next = wave + 1; next < ctx.totalWaves; next += 1) {
        const ahead = [];
        for (const { index } of waveFor(ctx.plan, ctx.quote, next).pieces) {
            ahead.push(await pieceOf(index, ctx.quote.outputs[index + 1]));
        }
        later.push(ahead);
    }
    const coins = free.filter((coin) => !ctx.refused.has(coinKey(coin)));
    const rest = { pieces, later, costs };
    const walked = walkUpload(coins, rest);
    if (!walked) {
        // Coins that another build holds for a moment are not missing.
        const [held] = ctx.refused.values();
        if (held) throw held;
        return { ticker, missing: String(missingForUpload(coins, rest)) };
    }
    ctx.topUp = { ...ctx.topUp, ...walked, rest: walked.cost };
    return shownPrice(ctx);
}

// The price of the plan as the screen shows it. `over` is what a real transaction
// takes above its place in the plan.
function shownPrice(ctx, over = 0) {
    const { ticker, indexes, wave, ...walked } = ctx.topUp;
    const more = Math.max(0, walked.more) + over;
    const cost = walked.cost + over;
    return {
        ticker,
        more: String(more),
        setAside: String(walked.setAside),
        back: String(walked.setAside + more - cost),
        cost: String(cost),
        plan: planIdOf(ctx, indexes, wave, { more, cost }),
    };
}

const refusedCoins = (coins, error) => (/reserved/i.test(String(error?.message))
    ? coins.filter((coin) => String(error.message).includes(coinKey(coin))) : []);

// The coins the plan names for a part, once they are all at the address. Null when
// one of them is gone, so the part has to take others.
async function plannedCoins(ctx, index) {
    const pick = ctx.topUp.picks.get(index);
    if (!pick) return null;
    const keys = pick.coins.map((coin) => (
        coin.from === undefined ? coinKey(coin) : ctx.topUp.changes.get(coin.from)
    ));
    if (keys.some((key) => !key)) return null;
    const sleep = ctx.opts.sleep ?? defaultSleep;
    const pollMs = Number(ctx.opts.fundingPollMs) > 0 ? Number(ctx.opts.fundingPollMs) : 2000;
    for (let patience = FUNDING_DROP_GRACE_MS; ; patience -= pollMs) {
        const listed = new Map((await freeCoins(ctx, ctx.except)).map((coin) => [coinKey(coin), coin]));
        const coins = keys.map((key) => listed.get(key));
        if (!coins.includes(undefined)) return { coins, taken: pick.taken };
        // Only change of a part just sent can still be on its way.
        const gone = pick.coins.some((coin, at) => !coins[at] && coin.from === undefined);
        if (gone || patience <= 0) return null;
        await sleep(pollMs);
    }
}

// Build the commit of a part funded too low with its own coin and the coins it
// misses. Its own coin is always spent, so the chain can carry it only once.
async function toppedUpCommit(ctx, input, index) {
    const { lacks, costs } = ctx.topUp;
    const sleep = ctx.opts.sleep ?? defaultSleep;
    const pollMs = Number(ctx.opts.fundingPollMs) > 0 ? Number(ctx.opts.fundingPollMs) : 2000;
    let patience = FUNDING_DROP_GRACE_MS;
    let planned = await plannedCoins(ctx, index);
    for (;;) {
        const pick = planned ?? pickCoins(await freeCoins(ctx, ctx.except), lacks.get(index), costs);
        planned = null;
        if (!pick) {
            // The change of the part before reaches the coin list a moment later.
            if (patience <= 0) {
                throw [...ctx.refused.values()][0]
                    ?? new Error('The coins for a file part are not at the address');
            }
            patience -= pollMs;
            await sleep(pollMs);
            continue;
        }
        ctx.addedCoins = pick.coins;
        try {
            return await withSpareReturned(ctx, input, await buildCommit(ctx, input), lacks.get(index));
        } catch (error) {
            const quote = insufficientFundsQuote(error);
            const lack = quote ? Number(quote.outputs + quote.fee) - Number(ctx.fundingOutput.value)
                - pick.coins.length * costs.input : 0;
            if (lack > lacks.get(index)) {
                lacks.set(index, lack);
                continue;
            }
            const held = refusedCoins(pick.coins, error);
            if (held.length === 0) throw error;
            held.forEach((coin) => ctx.refused.set(coinKey(coin), error));
        }
    }
}

// A remainder too small for a change output would go to the fee. Put it on the data
// outputs instead: the reveal pays back all they hold above its own fee.
async function withSpareReturned(ctx, input, encoded, lack) {
    const { costs } = ctx.topUp;
    // A first try that asks for too much is refused with the exact sum.
    let spare = totalOf(ctx.addedCoins) - lack;
    if (spare <= 0 || backToAddress(ctx, encoded.psbt) > 0) return encoded;
    const outputs = ctx.sdk.wallet.decomposePsbt(encoded.psbt).outputs;
    const legs = outputs.map(({ value }) => Number(value));
    // The first data output of the standard lane already carries one floor for the change.
    const bases = ctx.lane === 'envelope' ? [costs.floor] : [Math.max(0, legs[0] - costs.floor), ...legs.slice(1)];
    await releaseBuild(ctx, encoded);
    for (let attempt = 0; attempt < 3 && spare > 0; attempt += 1) {
        ctx.dust = floorWithSpare(bases, spare);
        try {
            return await buildCommit(ctx, input);
        } catch (error) {
            const quote = insufficientFundsQuote(error);
            if (!quote) break;
            // What is there above the fee and the least the outputs hold, to the unit.
            spare = totalOf([ctx.fundingOutput, ...ctx.addedCoins]) - Number(quote.fee) - totalOf(outputs);
        }
    }
    ctx.dust = undefined;
    return buildCommit(ctx, input);
}

// Hand every build back and stop with the price of the rest, this part as dear as it is.
async function askAgain(ctx, index, { cost, taken, builds }) {
    for (const built of builds) await releaseBuild(ctx, built);
    ctx.topUp.indexes = partsFrom(ctx, index);
    const price = await restPrice(ctx);
    if (price.missing !== undefined) throw topUpNeeded(price);
    const over = Math.max(0, cost - ctx.topUp.planned.get(index), taken - Number(price.more));
    throw topUpNeeded(shownPrice(ctx, over));
}

const partsFrom = (ctx, index) => ctx.topUp.indexes.slice(ctx.topUp.indexes.indexOf(index));

// Build the commit of a part. In a priced upload both its transactions are built and
// held to the plan before the first one is signed.
async function pieceCommit(ctx, input, index) {
    ctx.addedCoins = [];
    ctx.dust = undefined;
    if (!ctx.topUp) return buildCommit(ctx, input);
    ctx.except = partsFrom(ctx, index);
    const encoded = ctx.topUp.lacks.has(index)
        ? await toppedUpCommit(ctx, input, index) : await buildCommit(ctx, input);
    const cost = pairCost(ctx, encoded.psbt, await revealBefore(ctx, input, encoded));
    await holdToPlan(ctx, index, { cost, taken: takenByCommit(ctx, encoded), builds: [encoded] });
    return encoded;
}

// Stop when this transaction would leave too little of what was approved for the rest.
async function holdToPlan(ctx, index, { cost, taken, builds }) {
    const after = ctx.topUp.rest - ctx.topUp.planned.get(index);
    if (cost + after > ctx.approval.cost || taken > ctx.approval.more) {
        await askAgain(ctx, index, { cost, taken, builds });
    }
}

// Take a signed part off what was approved, once its real pair is known.
async function countPair(ctx, index, { encoded, commit, reveal }) {
    if (!ctx.topUp) return;
    const cost = pairCost(ctx, encoded.psbt, reveal.psbt);
    const taken = takenByCommit(ctx, encoded);
    await holdToPlan(ctx, index, { cost, taken, builds: [encoded, reveal] });
    const { topUp, approval } = ctx;
    topUp.rest -= topUp.planned.get(index);
    approval.cost -= cost;
    approval.more -= taken;
    // What the second transaction pays back is free again for the next wave.
    approval.back += backToAddress(ctx, reveal.psbt);
    const change = ctx.sdk.wallet.decomposePsbt(encoded.psbt).outputs
        .findIndex((output) => output.address === ctx.source.address);
    if (change >= 0) topUp.changes.set(index, coinKey({ txid: commit.txid, vout: change }));
}

// The unsigned second transaction of a part. `commitOf` gives the first one's bytes.
async function buildReveal(ctx, input, encoded, commitOf) {
    if (ctx.lane === 'envelope') {
        if (ctx.buildMode !== 'two_step') return { psbt: encoded.revealPsbt };
        const opts = filePieceEncoderOpts(pieceEncoderArgs(ctx, input, 'reveal', commitOf().txHex));
        return ctx.sdk.encoder.createTx(opts);
    }
    const commit = commitOf();
    return ctx.sdk.encoder.spendP2sh({
        pubkey: ctx.source.address,
        p2shHash: commit.txid,
        p2shHex: commit.txHex,
        data: input.data,
        encoding: 'P2SH',
        ...(input.rawData === undefined ? {} : { rawData: binaryStringOf(input.rawData) }),
        change: ctx.source.address,
        feePerKb: Math.round(ctx.rate * 1000),
    });
}

async function envelopeSignedPair(ctx, input, index) {
    const encoded = await pieceCommit(ctx, input, index);
    const commit = await signPsbt({ ...ctx, psbt: encoded.psbt });
    const builtReveal = await buildReveal(ctx, input, encoded, () => commit);
    const { psbt: revealPsbt } = builtReveal;
    assertEnvelopeRevealBuild(ctx, encoded.psbt, commit, revealPsbt);
    await countPair(ctx, index, { encoded, commit, reveal: builtReveal });
    const reveal = await ctx.signer.signPsbt({
        psbtHex: revealPsbt,
        chainId: ctx.chainId,
        signingPaths: signingPaths(ctx.sdk, revealPsbt, ctx.source),
        envelopeReveal: true,
    });
    return { commit, reveal };
}

async function standardSignedPair(ctx, input, index) {
    const encoded = await pieceCommit(ctx, input, index);
    const commit = await signPsbt({ ...ctx, psbt: encoded.psbt });
    const builtReveal = await buildReveal(ctx, input, encoded, () => commit);
    const { psbt: revealPsbt } = builtReveal;
    assertStandardRevealBuild(ctx, encoded.psbt, commit, revealPsbt);
    await countPair(ctx, index, { encoded, commit, reveal: builtReveal });
    const reveal = await signPsbt({ ...ctx, psbt: revealPsbt, reveal: true });
    return { commit, reveal };
}

function replacePiece(record, index, fields) {
    const wave = record.wave;
    if (wave) {
        return {
            ...record,
            wave: {
                ...wave,
                pieces: wave.pieces.map((piece) => (
                    piece.index === index ? { ...piece, ...fields } : piece
                )),
            },
        };
    }
    return {
        ...record,
        pieces: record.pieces.map((piece) => (
            piece.index === index ? { ...piece, ...fields } : piece
        )),
    };
}

async function signAndBroadcastPiece(ctx, index) {
    assertSigningAllowed();
    // A pair saved earlier for this part is void from here.
    ctx.record = replacePiece(ctx.record, index, {
        resend: undefined, added: undefined, sending: undefined, txid: null,
    });
    const before = replacePiece(ctx.record, index, { signedTxids: [], txid: null });
    const input = pieceInput(ctx.plan, index, ctx);
    const pair = ctx.lane === 'envelope'
        ? await envelopeSignedPair(ctx, input, index)
        : await standardSignedPair(ctx, input, index);
    const signedTxids = recoveryRecordFor({
        lane: ctx.lane,
        signedCommitHex: pair.commit.txHex,
        commitTxid: pair.commit.txid,
        revealPlan: pair.reveal,
    });
    const bytes = [pair.commit.txHex, pair.reveal.txHex];
    const cleared = replacePiece(ctx.record, index, {
        signedTxids: [],
        ...(ctx.addedCoins.length > 0 ? {
            resend: bytes,
            added: ctx.addedCoins.map(({ txid, vout }) => ({ txid, vout })),
        } : {}),
        // Kept until both halves are out: the second one alone cannot be built again.
        ...(ctx.addedCoins.length === 0 && bytes.join('').length <= MOST_SAVED_PAIR ? { sending: bytes } : {}),
    });
    ctx.record = await recordPieceBeforeBroadcast({
        record: cleared, index, lane: ctx.lane, signedTxids, save: ctx.save,
    });
    ctx.record = replacePiece(ctx.record, index, { txid: pair.reveal.txid });
    await ctx.save(ctx.record);
    try {
        assertSigningAllowed();
    } catch (error) {
        ctx.record = before;
        await ctx.save(before);
        throw error;
    }
    // Send both halves once the pair starts so a committed funding output is never stranded.
    await broadcast(ctx.sdk.encoder, pair.commit);
    await bookUploadTx(ctx, pair.commit.txid);
    await broadcast(ctx.sdk.encoder, pair.reveal);
    await bookUploadTx(ctx, pair.reveal.txid);
    ctx.record = replacePiece(ctx.record, index, { sending: undefined });
    progress(ctx.opts, 'piece-broadcast', { index, txid: pair.reveal.txid });
}

function indexedActionIndex(indexed) {
    const value = indexed?.indexed ?? indexed;
    const direct = value?.action_index ?? value?.actionIndex;
    if (direct !== undefined && direct !== null) return String(direct);
    const actions = Array.isArray(value?.actions) ? value.actions : [];
    const file = actions.find((item) => String(item?.action).toUpperCase() === 'FILE')
        || (actions.length === 1 ? actions[0] : null);
    const result = file?.action_index ?? file?.actionIndex;
    return result === undefined || result === null ? null : String(result);
}

// The explorer can know a piece transaction before the indexer numbers its FILE
// action (the SDK then reports status=valid as an assumption), so a piece read
// without an action index is read again until it has one or patience runs out.
const PIECE_INDEX_POLL_MS = 2000;
const PIECE_INDEX_PATIENCE_MS = 300_000;

async function waitForPiece(ctx, index) {
    const pieces = ctx.record.wave?.pieces ?? ctx.record.pieces;
    const piece = pieces.find((item) => item.index === index);
    const sleep = ctx.opts.sleep ?? defaultSleep;
    const pollMs = Number(ctx.opts.multipartPollMs) > 0 ? Number(ctx.opts.multipartPollMs) : PIECE_INDEX_POLL_MS;
    const patienceMs = Number(ctx.opts.indexPatienceMs) > 0 ? Number(ctx.opts.indexPatienceMs) : PIECE_INDEX_PATIENCE_MS;
    const reads = Math.max(1, Math.ceil(patienceMs / pollMs));
    for (let read = 1; ; read += 1) {
        const indexed = await waitForFilePieceIndexed({
            waitForTxid: ctx.waitForTxid,
            sdk: ctx.sdk,
            txid: piece.txid,
            address: ctx.source.address,
            pieceLabel: index === -1 ? 'File manifest' : `File part ${index + 1} of ${ctx.plan.totalParts}`,
            patienceMs: ctx.opts.indexPatienceMs,
            onChainWait: (state) => progress(ctx.opts, 'piece-wait', { index, ...state }),
        });
        const actionIndex = indexedActionIndex(indexed);
        if (actionIndex) return { index, actionIndex };
        if (read >= reads) throw new Error(`File piece ${index} indexed without an action index`);
        await sleep(pollMs);
    }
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

async function feeRate(opts, sdk) {
    if (Number.isFinite(opts.rate) && opts.rate > 0) return Number(opts.rate);
    // The encoder's `estimateFee` builds a transaction; the fee tiers are read
    // through `getFeeTiers` (the JSON-RPC `estimate_fee` call underneath).
    const owner = typeof sdk.getFeeTiers === 'function' ? sdk : sdk.encoder;
    const estimate = owner?.getFeeTiers ?? owner?.estimate_fee;
    if (typeof estimate !== 'function') throw new Error('publishMultipartFile: fee rate is required');
    const result = await estimate.call(owner);
    const high = result?.high?.rate ?? result?.high;
    if (!Number.isFinite(high) || high <= 0) throw new Error('publishMultipartFile: invalid high fee rate');
    return Number(high);
}

function quoteFor(opts, plan, rate, lane, source) {
    const descriptor = opts.chainRegistry?.get?.(opts.chainId);
    const lanes = multipartQuoteLanes({ descriptor, outputFloor: opts.outputFloor });
    return quoteMultipartFile(plan, rate, lanes[lane], pairSizesForSource(opts.sizes, source, descriptor));
}

async function waitForFunding(ctx, txid) {
    if (typeof ctx.opts.waitForFunding === 'function') {
        return ctx.opts.waitForFunding({ sdk: ctx.sdk, txid, address: ctx.source.address });
    }
    const sleep = ctx.opts.sleep ?? defaultSleep;
    const pollMs = Number(ctx.opts.fundingPollMs) > 0 ? Number(ctx.opts.fundingPollMs) : 2000;
    const timeout = Number(ctx.opts.fundingTimeoutMs) > 0 ? Number(ctx.opts.fundingTimeoutMs) : 900000;
    const grace = Number(ctx.opts.fundingDropGraceMs) >= 0
        ? Number(ctx.opts.fundingDropGraceMs) : FUNDING_DROP_GRACE_MS;
    return waitForFundingConfirmed({
        sdk: ctx.sdk,
        txid,
        address: ctx.source.address,
        timeoutMs: timeout,
        pollMs,
        sleep,
        now: Date.now,
        dropGraceMs: grace,
    });
}

// Hold the funding of a later wave to its place in the plan before it is signed.
async function countFunding(ctx, encoded, setAside) {
    const { topUp, approval } = ctx;
    const { inputs, outputs } = ctx.sdk.wallet.decomposePsbt(encoded.psbt);
    const cost = totalOf(inputs) - totalOf(outputs);
    const [planned] = topUp.fundings;
    if (cost + topUp.rest - planned > approval.cost) {
        await releaseBuild(ctx, encoded);
        throw topUpNeeded(shownPrice(ctx, cost - planned));
    }
    topUp.rest -= planned;
    approval.cost -= cost;
    approval.more -= cost + setAside;
}

async function fundUpload(ctx, pieceValues) {
    const opts = multipartFundingEncoderOpts({
        source: ctx.source,
        pieceValues,
        rate: ctx.rate,
        ...(ctx.approval ? { coins: pickFunding(await freeCoins(ctx, []), pieceValues, ctx.topUp.costs)?.coins } : {}),
    });
    const encoded = await ctx.sdk.encoder.createTx(opts);
    if (ctx.approval) await countFunding(ctx, encoded, pieceValues.reduce((total, value) => total + value, 0));
    assertSigningAllowed();
    assertSelfFundingBuild({
        decomposePsbt: (hex) => ctx.sdk.wallet.decomposePsbt(hex),
        psbtHex: encoded.psbt,
        expectedOutputs: opts.customOutputs,
        ownAddress: ctx.source.address,
        label: 'file upload funding',
        feeRate: ctx.rate,
        dustAllowanceSats: resolveDustThreshold(ctx.sdk) ?? 0,
    });
    const signed = await signPsbt({ ...ctx, psbt: encoded.psbt });
    const expected = opts.customOutputs;
    const outputs = matchFundingOutputs(expected, fundingOutputs(ctx.sdk, encoded, signed), signed.txid);
    const before = ctx.record;
    ctx.record = withFunding(ctx.record, { fundingTxid: signed.txid, fundingOutputs: outputs });
    // With its bytes a funding that never reached the node can be sent later.
    ctx.record = { ...ctx.record, wave: { ...ctx.record.wave, fundingHex: signed.txHex } };
    await ctx.save(ctx.record);
    try {
        assertSigningAllowed();
    } catch (error) {
        ctx.record = before;
        await ctx.save(before);
        throw error;
    }
    await broadcast(ctx.sdk.encoder, signed);
    await bookUploadTx(ctx, signed.txid);
    progress(ctx.opts, 'funding-broadcast', {
        wave: ctx.record.wave?.index ?? 0, txid: signed.txid,
    });
    await waitForFunding(ctx, signed.txid);
    await bookUploadTx(ctx, signed.txid);
    if (ctx.record.stage === 'funding') {
        ctx.record = advanceUploadStage(ctx.record, 'sending');
        await ctx.save(ctx.record);
    }
}

async function chainStatesFor(ctx) {
    // A list that cannot be read says nothing about a coin, so the read has to work.
    const utxos = utxoListOf(await ctx.sdk.encoder.getUTXOs(ctx.source.address));
    const live = new Set((utxos || []).map((item) => `${String(item.txid).toLowerCase()}:${item.vout}`));
    const wave = ctx.record.wave ?? ctx.record;
    const fundingOutputs = wave.fundingOutputs.map((output) => ({
            ...output,
            unspent: live.has(`${String(output.txid).toLowerCase()}:${output.vout}`),
        }));
    ctx.record = ctx.record.wave
        ? { ...ctx.record, wave: { ...ctx.record.wave, fundingOutputs } }
        : { ...ctx.record, fundingOutputs };
    const txids = new Set([
        wave.fundingTxid,
        ...wave.pieces.flatMap((piece) => [...piece.signedTxids, piece.txid]),
    ]);
    const entries = await Promise.all([...txids].filter(Boolean).map(async (txid) => {
        if (!TXID.test(txid)) return [txid, 'dropped'];
        return [txid, await legChainStatus({ sdk: ctx.sdk, txid, address: ctx.source.address })];
    }));
    return Object.fromEntries(entries);
}

// Whether these coins are all still at the address.
async function coinThere(ctx, ...coins) {
    const listed = utxoListOf(await ctx.sdk.encoder.getUTXOs(ctx.source.address)) ?? [];
    const live = new Set(listed.map(coinKey));
    return coins.every((coin) => live.has(coinKey(coin)));
}

// Send the saved bytes of a part again when the chain lacks its reveal. True once the
// node has both halves. A new pair is built only once the node says these bytes lost
// their coins, or when something else holds an added coin by now and the first half is
// not out. An ordinary part whose own coin is still there is simply built again.
async function resendPair(ctx, piece) {
    // The Standard lane names its first transaction by its bytes as well.
    const commitHex = ctx.lane === 'standard' && piece.signedTxids.length === 3 ? [piece.signedTxids[0]] : null;
    const saved = piece.resend ?? piece.sending ?? commitHex;
    if (!saved || !piece.txid || piece.actionIndex) return false;
    const status = (txid) => legChainStatus({ sdk: ctx.sdk, txid, address: ctx.source.address });
    if (await status(piece.txid) !== 'dropped') return false;
    const commitTxid = piece.signedTxids.at(-2);
    if (!['confirmed', 'mempool'].includes(await status(commitTxid))) {
        if (!piece.resend && await coinThere(ctx, outputFor(ctx.record, piece.index))) return false;
        const used = piece.resend ? await usedCoins(ctx, [piece.index], commitTxid) : new Set();
        if ((piece.added ?? []).some((coin) => used.has(coinKey(coin)))) {
            ctx.record = replacePiece(ctx.record, piece.index, { resend: undefined, added: undefined });
            await ctx.save(ctx.record);
            return false;
        }
    }
    let out = true;
    for (const txHex of saved) {
        try {
            await broadcast(ctx.sdk.encoder, { txHex });
        } catch (error) {
            if (!isSpendConflictRejection(error)) throw error;
            out = false;
        }
    }
    return out;
}

async function resumePlan(ctx) {
    const resent = new Set();
    for (const piece of (ctx.record.wave ?? ctx.record).pieces) {
        if (await resendPair(ctx, piece)) resent.add(piece.index);
    }
    let chainStates;
    let resend;
    const readChain = async () => {
        chainStates = await chainStatesFor(ctx);
        // What the node just took is on its way, whether the lists show it yet or not.
        for (const piece of (ctx.record.wave ?? ctx.record).pieces) {
            if (resent.has(piece.index) && chainStates[piece.txid] === 'dropped') chainStates[piece.txid] = 'mempool';
        }
        resend = planResend({ record: ctx.record, chainStates });
    };
    await readChain();
    const wave = ctx.record.wave ?? ctx.record;
    if (['confirmed', 'mempool'].includes(chainStates[wave.fundingTxid])) {
        await bookUploadTx(ctx, wave.fundingTxid);
    }
    for (const piece of wave.pieces) {
        for (const txid of piece.signedTxids) {
            if (['confirmed', 'mempool'].includes(chainStates[txid])) await bookUploadTx(ctx, txid);
        }
    }
    if (resend.funding === 'send' && wave.fundingHex) {
        await broadcast(ctx.sdk.encoder, { txHex: wave.fundingHex }).catch((error) => {
            if (!isSpendConflictRejection(error)) throw error;
        });
    }
    if (resend.funding !== 'done') {
        await waitForFunding(ctx, ctx.record.wave?.fundingTxid ?? ctx.record.fundingTxid);
        await readChain();
    }
    // A part whose own coin is gone can never be sent, signed here before or not.
    const coinGone = () => resend.blocked
        || resend.send.some((index) => outputFor(ctx.record, index).unspent === false);
    // The coin list can run a moment behind a funding that just confirmed.
    for (let again = 0; coinGone() && again < COIN_GONE_READS; again += 1) {
        await (ctx.opts.sleep ?? defaultSleep)(2000);
        await readChain();
    }
    if (coinGone()) {
        const finished = await finishedOnChain(ctx);
        if (finished) return { finished };
        // A coin the chain never held is not a spent one.
        if (resend.funding !== 'done') {
            throw notConfirmedError({ chainState: chainStates[wave.fundingTxid] ?? 'unknown', txid: wave.fundingTxid });
        }
        const error = new Error('A missing file piece no longer has an unspent funding output.');
        error.code = 'FUNDING_OUTPUT_SPENT';
        throw error;
    }
    const wait = new Set(resend.wait);
    for (const index of resend.skip) {
        const pieces = ctx.record.wave?.pieces ?? ctx.record.pieces;
        const piece = pieces.find((item) => item.index === index);
        if (!piece?.actionIndex) wait.add(index);
    }
    return { send: resend.send, wait: [...wait] };
}

// The manifest of this very file from this address, once the chain holds all its
// parts: another device may have finished the upload.
async function finishedOnChain(ctx) {
    if (typeof ctx.sdk.getFiles !== 'function' || !ctx.record.meta?.name) return null;
    const listed = await ctx.sdk.getFiles(ctx.record.meta.name, 'name');
    const rows = Array.isArray(listed) ? listed : (listed?.data ?? []);
    for (const row of rows.filter(({ source }) => source === ctx.source.address)) {
        const multipart = multipartFrom(await ctx.sdk.getAction(row.action_index));
        if (multipart?.status === 'complete' && multipart.file_hash === ctx.record.fileHash) {
            return { manifestActionIndex: String(row.action_index), manifestTxid: row.tx_hash ?? null };
        }
    }
    return null;
}

function outputFor(record, index) {
    const wave = record.wave ?? record;
    const position = wave.pieces.findIndex((piece) => piece.index === index);
    return wave.fundingOutputs[position];
}

async function streamingParts(ctx, indexes) {
    if (!ctx.partSource || indexes.length === 0) return null;
    const wanted = [...indexes].filter((index) => index >= 0).sort((a, b) => a - b);
    if (wanted.length === 0) return null;
    if (ctx.streamingPartReader) return ctx.streamingPartReader;
    const reader = ctx.opts.readPlannedParts || readPlannedParts;
    let readPlan = ctx.plan;
    let readSource = ctx.partSource;
    let fromPart = wanted[0];
    if (reader === readPlannedParts && !ctx.plan.compressed && fromPart > 0) {
        const start = ctx.plan.parts.slice(0, fromPart)
            .reduce((total, part) => total + part.byteLength, 0);
        const source = ctx.partSource;
        readSource = {
            size: source.size - start,
            name: source.name,
            type: source.type,
            readSlice: (from, to) => source.readSlice(start + from, start + to),
        };
        readPlan = {
            ...ctx.plan,
            parts: ctx.plan.parts.slice(fromPart),
            originalBytes: readSource.size,
        };
        fromPart = 0;
    }
    const iterable = await reader(readPlan, readSource, fromPart);
    const iterator = iterable[Symbol.asyncIterator]();
    ctx.streamingPartReader = {
        async get(index) {
            for (;;) {
                const next = await iterator.next();
                if (next.done) throw new Error(`Planned part ${index} was not regenerated`);
                if (next.value.partIndex === index) return next.value;
                if (next.value.partIndex > index) {
                    throw new Error(`Planned part ${index} was skipped while regenerating`);
                }
            }
        },
    };
    return ctx.streamingPartReader;
}

// Wait until these parts are numbered. Their signed pairs are not needed any more.
async function numberPieces(ctx, indexes) {
    const results = await Promise.all(indexes.map((index) => waitForPiece(ctx, index)));
    for (const { index, actionIndex } of results) {
        await bookPieceTxids(ctx, index);
        ctx.record = replacePiece(ctx.record, index, { actionIndex, resend: undefined, added: undefined });
        if (index === -1) {
            const manifest = ctx.record.wave.pieces.find((piece) => piece.index === -1);
            ctx.record = { ...ctx.record, manifestActionIndex: actionIndex, manifestTxid: manifest.txid };
        }
    }
    await ctx.save(ctx.record);
}

// Of the parts that went out, those whose topped-up pairs would fill a small store.
function pairsToClear(ctx, out) {
    const kept = (ctx.record.wave ?? ctx.record).pieces.filter((piece) => piece.resend && !piece.actionIndex);
    const size = kept.reduce((total, piece) => total + piece.resend.join('').length, 0);
    return size > MOST_SAVED_TOP_UPS ? kept.map(({ index }) => index).filter((index) => out.has(index)) : [];
}

async function sendAndIndex(ctx, plan) {
    const partReader = await streamingParts(ctx, plan.send);
    const out = new Set(plan.wait);
    for (const index of plan.send) {
        const full = pairsToClear(ctx, out);
        if (full.length > 0) await numberPieces(ctx, full);
        full.forEach((kept) => out.delete(kept));
        ctx.part = index === -1
            ? null
            : (partReader ? await partReader.get(index) : ctx.plan.parts[index]);
        ctx.fundingOutput = outputFor(ctx.record, index);
        await signAndBroadcastPiece(ctx, index);
        out.add(index);
    }
    await numberPieces(ctx, [...out]);
}

function multipartFrom(detail) {
    let value = detail?.data ?? detail;
    if (Array.isArray(value)) value = value[0];
    if (value?.action && typeof value.action === 'object') value = value.action;
    return value?.multipart ?? null;
}

async function finishAssembly(ctx) {
    if (ctx.record.stage === 'sending') {
        ctx.record = advanceUploadStage(ctx.record, 'assembling');
        await ctx.save(ctx.record);
    }
    const manifest = {
        actionIndex: ctx.record.manifestActionIndex,
        txid: ctx.record.manifestTxid,
    };
    if (!manifest.actionIndex) {
        throw new Error('Multipart manifest action index is unavailable');
    }
    try {
        const multipart = await waitForMultipartComplete({
            sdk: ctx.sdk,
            fileId: manifest.actionIndex,
            readMultipart: async (fileId) => multipartFrom(await ctx.sdk.getAction(fileId)),
            pollMs: ctx.opts.multipartPollMs,
            timeoutMs: ctx.opts.multipartTimeoutMs,
            sleep: ctx.opts.sleep,
        });
        ctx.record = advanceUploadStage(ctx.record, 'complete');
        await ctx.save(ctx.record);
        return { multipart, manifest };
    } catch (error) {
        if (error?.code === 'FILE_MULTIPART_MISMATCH') {
            ctx.record = advanceUploadStage(ctx.record, 'mismatch');
            await ctx.save(ctx.record);
        }
        throw error;
    }
}

function laneConfig(opts) {
    const support = opts.support || {};
    const lane = opts.lane || support.lane;
    if (!['envelope', 'standard'].includes(lane)) {
        throw new Error('publishMultipartFile: lane must be envelope or standard');
    }
    const addressType = opts.addressType || opts.from?.type || opts.source?.type;
    const legacyEnvelope = lane === 'envelope'
        && ['p2pkh', 'p2sh-p2wpkh'].includes(String(addressType).toLowerCase());
    const buildMode = opts.buildMode || support.buildMode
        || (legacyEnvelope ? 'two_step' : 'one_call');
    return { lane, buildMode };
}

async function initialRecord(opts, source, plan, quote, rate, originalSha256, config) {
    const record = createPendingFileUpload({
        walletId: opts.walletId,
        chainId: opts.chainId,
        sourceAddress: source.address,
        originalSha256,
        fileHash: plan.fileHash,
        meta: opts.meta || {},
        lane: config.lane,
        buildMode: config.buildMode,
        gate: recordGateOf(opts.gate, plan),
        compression: plan.compression || '',
        totalParts: plan.totalParts,
        totalBytes: plan.totalBytes,
        partCapacity: plan.partCapacity,
        approvedRate: rate,
        fundingOutputs: quote.outputs,
        wave: waveFor(plan, quote, 0),
        linkTarget: opts.linkTarget || null,
    });
    await opts.vault.pendingFileUploads.put(record);
    return record;
}

async function resumeRecord(opts) {
    if (!opts.resumeId) return null;
    const record = await opts.vault.pendingFileUploads.get(opts.resumeId);
    if (!record) throw new Error(`publishMultipartFile: no pending upload "${opts.resumeId}"`);
    return record;
}

function planningGate(opts, record) {
    if (!record) return opts.gate || null;
    if (record.gate === null) return null;
    return resumeGateOf(record.gate, opts.gate?.key);
}

async function recordForRun(opts, record, source, plan, quote, rate, originalSha256, config) {
    if (!opts.resumeId) {
        return initialRecord(opts, source, plan, quote, rate, originalSha256, config);
    }
    if (record.originalSha256 !== originalSha256) {
        const error = new Error('Resume pick does not match the original file.');
        error.code = 'RESUME_ORIGINAL_MISMATCH';
        throw error;
    }
    confirmResumePick(record, {
        fileHash: plan.fileHash,
        totalParts: plan.totalParts,
        partCapacity: plan.partCapacity,
        sourceAddress: source.address,
        chainId: opts.chainId,
    });
    const manifest = record.wave?.pieces.find((piece) => piece.index === -1);
    return {
        ...record,
        manifestActionIndex: record.manifestActionIndex ?? manifest?.actionIndex ?? null,
        manifestTxid: record.manifestTxid ?? manifest?.txid ?? null,
    };
}

function partSourceFor(opts) {
    if (opts.partSource) return opts.partSource;
    if (opts.bytes instanceof Uint8Array) return bytesPartSource(opts.bytes);
    return null;
}

function waveFor(plan, quote, index) {
    const from = index * MULTIPART_WAVE_PIECES;
    const indexes = [
        ...Array.from({ length: plan.totalParts }, (_unused, partIndex) => partIndex),
        -1,
    ].slice(from, from + MULTIPART_WAVE_PIECES);
    if (indexes.length === 0) return null;
    const pieces = indexes.map((pieceIndex) => ({
        index: pieceIndex,
        signedTxids: [],
        txid: null,
        actionIndex: null,
    }));
    return {
        index,
        fundingTxid: null,
        fundingOutputs: indexes.map((pieceIndex) => quote.outputs[pieceIndex + 1]),
        pieces,
    };
}

function runConfig(opts, record) {
    if (record?.lane) {
        return { lane: record.lane, buildMode: record.buildMode, meta: record.meta };
    }
    return { ...laneConfig(opts), meta: opts.meta || {} };
}

async function prepareRun(opts, source, sdk) {
    const savedRecord = await resumeRecord(opts);
    const config = runConfig(opts, savedRecord);
    assertSignerCanRevealLane(opts.signer, config.lane);
    const effectiveOpts = withManifestActionData({ ...opts, ...config }, sdk, source);
    const gate = planningGate(effectiveOpts, savedRecord);
    const partSource = partSourceFor(opts);
    let plan;
    let streamed = false;
    if (gate !== null || opts.planMultipartFile) {
        const planner = opts.planMultipartFile || planMultipartFile;
        plan = await planner(opts.bytes, config.meta, { carrier: config.lane, gate });
    } else {
        const planner = opts.planMultipartStream || planMultipartStream;
        plan = await planner(partSource, config.meta, { carrier: config.lane });
        streamed = true;
    }
    const rate = savedRecord?.approvedRate ?? await feeRate(opts, sdk);
    const quote = quoteFor(opts, plan, rate, config.lane, source);
    const originalSha256 = plan.originalSha256
        ?? bytesToHex(sha256(opts.bytes));
    const record = await recordForRun(
        effectiveOpts, savedRecord, source, plan, quote, rate, originalSha256, config,
    );
    return {
        config,
        effectiveOpts,
        partSource: streamed ? partSource : null,
        plan,
        quote,
        rate,
        record,
    };
}

function assertInputs(opts) {
    if (!opts?.vault?.pendingFileUploads) throw new Error('publishMultipartFile: vault is required');
    if (!opts.sdkRegistry) throw new Error('publishMultipartFile: sdkRegistry is required');
    if (!opts.signer) throw new Error('publishMultipartFile: signer is required');
    const hasBytes = opts.bytes instanceof Uint8Array && opts.bytes.length > 0;
    const hasPartSource = opts.partSource && Number.isSafeInteger(opts.partSource.size)
        && opts.partSource.size > 0 && typeof opts.partSource.readSlice === 'function';
    if (!hasBytes && !hasPartSource) {
        throw new Error('publishMultipartFile: bytes or partSource are required');
    }
    if (opts.gate && !hasBytes) {
        throw new Error('publishMultipartFile: gated uploads require bytes');
    }
}

function withManifestActionData(opts, sdk, source) {
    if (!opts.gate?.key || typeof opts.manifestActionData === 'function') return opts;
    const descriptor = opts.chainRegistry?.get?.(opts.chainId);
    const coin = descriptor ? PROTOCOL_COIN_TICKER[descriptor.coin] : null;
    if (!coin) {
        throw new Error(`publishMultipartFile: cannot resolve protocol coin ticker for ${opts.chainId}`);
    }
    return {
        ...opts,
        manifestActionData: gatedManifestActionData({
            sdk,
            key: opts.gate.key,
            publicKey: source.publicKey,
            coin,
            sourceAddress: source.address,
        }),
    };
}

async function runUpload(opts, claimUpload) {
    assertInputs(opts);
    if (opts.resumeId) claimUpload(opts.resumeId);
    assertSigningAllowed();
    const sourceInput = opts.from || opts.source || {
        address: opts.sourceAddress,
        publicKey: opts.publicKey,
        derivationPath: opts.derivationPath,
        addressId: opts.addressId,
    };
    const source = normalizeSource(sourceInput, 'publishMultipartFile');
    const sdk = opts.sdkRegistry.get(opts.chainId);
    const tip = await chainTipBlockTime({
        sdkRegistry: opts.sdkRegistry, chainId: opts.chainId, withProtocolTime: true,
    });
    assertMultipartActive({
        chainId: opts.chainId,
        tip,
        activationTimes: opts.activationTimes || FILE_MULTIPART_ACTIVATION_TIME,
    });
    const run = await prepareRun(opts, source, sdk);
    const { config, partSource, plan, quote, rate } = run;
    const { record } = run;
    claimUpload(record.id);
    const save = async (next) => opts.vault.pendingFileUploads.put(next);
    const waitForTxid = opts.waitForTxid
        || ((txid, waitOpts) => sdk.waitForAction(txid, waitOpts));
    const adsVault = opts.adsVault ?? opts.vault;
    let adsCounts = false;
    try {
        adsCounts = isAdsCountedSend({
            settings: await adsVault.settings.get(),
            descriptor: opts.chainRegistry?.get?.(opts.chainId),
        });
    } catch { /* ADS cannot block an upload */ }
    const ctx = {
        opts: run.effectiveOpts, sdk, source, lane: config.lane, buildMode: config.buildMode,
        partSource, plan, quote, rate, record, save, waitForTxid,
        signer: opts.signer, chainId: opts.chainId,
        adsVault, adsCounts, adsBookingFailed: false,
        totalWaves: multipartWaveCount(plan.totalParts), profiles: new Map(), refused: new Map(),
    };
    const { totalWaves } = ctx;
    while (ctx.record.wavesDone < totalWaves) {
        const waveIndex = ctx.record.wavesDone;
        if (!ctx.record.wave || ctx.record.wave.index !== waveIndex) {
            ctx.record = { ...ctx.record, wave: waveFor(plan, quote, waveIndex) };
            await ctx.save(ctx.record);
        }
        const fundedBefore = Boolean(ctx.record.wave.fundingTxid);
        if (!fundedBefore) {
            await priceNextWave(ctx, waveIndex);
            const values = ctx.record.wave.pieces
                .map((piece) => quote.outputs[piece.index + 1]);
            await fundUpload(ctx, values);
        }
        const hasProgress = ctx.record.wave.pieces.some((piece) => (
            piece.txid || piece.signedTxids.length > 0 || piece.actionIndex
        ));
        try {
            // Before any price: are the coins set aside earlier all still there?
            const coinsMissing = async () => opts.resumeId && fundedBefore
                && !(await coinThere(ctx, ...ctx.record.wave.fundingOutputs));
            const sendPlan = opts.resumeId && (hasProgress || await coinsMissing())
                ? await resumePlan(ctx)
                : { send: ctx.record.wave.pieces.map((piece) => piece.index), wait: [] };
            // The app can close while the funding confirms, before the stage is saved.
            if (ctx.record.stage === 'funding') ctx.record = advanceUploadStage(ctx.record, 'sending');
            if (sendPlan.finished) {
                ctx.record = {
                    ...ctx.record, ...sendPlan.finished, wavesDone: totalWaves, wave: null, stage: 'assembling',
                };
                break;
            }
            await topUpFor(ctx, sendPlan.send, waveIndex);
            await sendAndIndex(ctx, sendPlan);
        } catch (error) {
            // The saved rate is fixed, so the screen has to name it as the reason.
            if (isFeeTooLowRejection(error)) error.code = 'FILE_FEE_TOO_LOW';
            throw error;
        }
        ctx.record = { ...ctx.record, wavesDone: waveIndex + 1 };
        progress(ctx.opts, 'wave-confirmed', { wave: waveIndex, waves: totalWaves });
        await ctx.save(ctx.record);
        if (!ctx.adsBookingFailed) {
            try {
                await releaseAdsBookingScopes({
                    vault: ctx.adsVault,
                    prefix: `fileUpload:${ctx.record.id}:w${waveIndex}:`,
                });
            } catch { /* stale keys are harmless and keep retries idempotent */ }
        }
        if (ctx.record.wavesDone < totalWaves) {
            ctx.record = {
                ...ctx.record,
                wave: waveFor(plan, quote, ctx.record.wavesDone),
            };
            await ctx.save(ctx.record);
        }
    }
    if (ctx.record.stage === 'sending') {
        ctx.record = advanceUploadStage(ctx.record, 'assembling');
        ctx.record = { ...ctx.record, wave: null };
        await ctx.save(ctx.record);
    }
    const { multipart, manifest } = await finishAssembly(ctx);
    return {
        record: ctx.record,
        pendingFileUploadId: ctx.record.id,
        fileId: manifest.actionIndex,
        txid: manifest.txid,
        multipart,
        quote,
    };
}

/**
 * Publish a file in several parts, or finish a saved upload (`resumeId`). A saved
 * upload with a part funded too low answers `{ topUp }` before anything is signed:
 * `more` is what Continue takes from the address and `cost` what the upload uses up.
 * `plan` names the plan they are for. It goes ahead once the three come back as
 * `approvedTopUp`, `approvedCost` and `approvedPlan`; `missing` is what the address
 * lacks for it.
 */
export async function publishMultipartFile(opts) {
    const claimed = new Set();
    try {
        return await runUpload(opts, (id) => {
            if (claimed.has(id)) return;
            if (UPLOADS_RUNNING.has(id)) throw new Error('publishMultipartFile: this upload is already running');
            UPLOADS_RUNNING.add(id);
            claimed.add(id);
        });
    } catch (error) {
        if (error?.topUp) return { topUp: error.topUp };
        throw error;
    } finally {
        claimed.forEach((id) => UPLOADS_RUNNING.delete(id));
    }
}

export { filePieceMayBeOnChain };
