// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { deployRunsStartup } from './contractStartup.js';
import {
    FEE_QUOTE_DEFAULT_RETRY_MS, feeQuoteIsBusy, feeQuoteIsUnfinished, feeQuoteLacksCoinPrice, retryFeeQuoteAfterBusy,
} from './feeQuoteRetry.js';

const DECIMAL_PLACES = 8;
const DECIMAL_SCALE = 100000000n;

function decimalUnits(value) {
    const text = String(value ?? '').trim();
    if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    if (/[1-9]/.test(fraction.slice(DECIMAL_PLACES))) return null;
    return BigInt(whole) * DECIMAL_SCALE
        + BigInt((fraction + '0'.repeat(DECIMAL_PLACES)).slice(0, DECIMAL_PLACES));
}

function decimalFromUnits(value) {
    const whole = value / DECIMAL_SCALE;
    const fraction = String(value % DECIMAL_SCALE).padStart(DECIMAL_PLACES, '0').replace(/0+$/, '');
    return fraction ? `${whole}.${fraction}` : String(whole);
}

function fixedDecimalFromUnits(value) {
    return `${value / DECIMAL_SCALE}.${String(value % DECIMAL_SCALE).padStart(DECIMAL_PLACES, '0')}`;
}

function safeNumber(value) {
    return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : undefined;
}

function bandAmount(nativeSats, tolerance, roundUp = false) {
    const factor = decimalUnits(tolerance);
    if (factor === null) return null;
    const product = nativeSats * factor;
    return roundUp
        ? (product + DECIMAL_SCALE - 1n) / DECIMAL_SCALE
        : product / DECIMAL_SCALE;
}

/**
 * The start-up gas limit's price instead of the least one, when the publish
 * runs start-up code. `fundConstructor` is the caller's own answer for a final
 * part, whose action names only a hash.
 */
export function selectDeployConstructorFee(quote, {
    sdk, params, actionString, sourceCode, fundConstructor, action = 'DEPLOY',
} = {}) {
    if (!quote || typeof quote !== 'object' || String(action).toUpperCase() !== 'DEPLOY') return quote;
    const chosen = quote.constructorFees?.chosenLimit;
    if (!chosen || typeof chosen !== 'object') return quote;
    const fundsStartup = typeof fundConstructor === 'boolean'
        ? fundConstructor
        : deployRunsStartup({ sdk, params, actionString, sourceCode });
    if (!fundsStartup) return quote;
    if (quote.coinPriceMissing) {
        return {
            ...quote, gasCost: chosen.gasCost, xchainFee: String(chosen.xchain), constructorFeeSelected: true,
        };
    }

    const satsText = String(chosen.nativeSatsExact ?? '').trim();
    if (!/^\d+$/.test(satsText)) return quote;
    const sats = BigInt(satsText);
    const minimum = bandAmount(sats, quote.toleranceMin ?? '0.95', true);
    const maximum = bandAmount(sats, quote.toleranceMax ?? '1.10');
    const requiredFeeSats = safeNumber(sats);
    return {
        ...quote,
        gasCost: chosen.gasCost ?? quote.gasCost,
        xchainFee: String(chosen.xchain),
        expectedNative: String(chosen.native),
        requiredFeeNative: String(chosen.native),
        requiredFeeSatsExact: satsText,
        ...(requiredFeeSats !== undefined ? { requiredFeeSats } : {}),
        ...(minimum !== null ? { minAcceptable: fixedDecimalFromUnits(minimum) } : {}),
        ...(maximum !== null ? { maxAcceptable: fixedDecimalFromUnits(maximum) } : {}),
        constructorFeeSelected: true,
    };
}

/** Apply the relay floor to one native-coin fee output before totals are added. */
export function applyNativeDustFloor(quote, dustThresholdSats) {
    if (!quote || typeof quote !== 'object') return quote;
    const raw = String(quote.requiredFeeSatsExact ?? quote.requiredFeeSats ?? '').trim();
    const dust = String(dustThresholdSats ?? '').trim();
    if (!/^\d+$/.test(raw) || !/^\d+$/.test(dust)) return quote;
    const quoted = BigInt(raw);
    const floor = BigInt(dust);
    const payable = quoted > 0n && floor > quoted ? floor : quoted;
    if (payable === quoted) return quote;
    const requiredFeeSats = safeNumber(payable);
    return {
        ...quote,
        quotedFeeSats: safeNumber(quoted) ?? raw,
        quotedFeeNative: quote.requiredFeeNative,
        requiredFeeNative: fixedDecimalFromUnits(payable),
        requiredFeeSatsExact: String(payable),
        ...(requiredFeeSats !== undefined ? { requiredFeeSats } : {}),
        dustThresholdSats: safeNumber(floor) ?? dust,
    };
}

function addDecimal(total, value) {
    const units = decimalUnits(value);
    return units === null ? null : total + units;
}

// value / divisor to the nearest whole unit.
function divideNearest(value, divisor) {
    return (value * 2n + divisor) / (divisor * 2n);
}

/** Coin units for an XCHAIN amount, rounded the way the platform's own quote rounds. */
function coinUnits(xchainUnits, quote) {
    const xchainUsd = decimalUnits(quote?.xchainUsdPrice);
    const coinUsd = decimalUnits(quote?.coinUsdPrice);
    if (!xchainUsd || !coinUsd) return null;
    const scale = 10000000000n;
    return divideNearest(divideNearest(xchainUnits * xchainUsd * scale, coinUsd), scale);
}

function feeIsKnown(quote) {
    return Boolean(quote) && typeof quote === 'object' && quote.supported !== false && quote.valid !== false
        && decimalUnits(quote.xchainFee) !== null
        && (quote.coinPriceMissing === true || /^\d+$/.test(String(quote.requiredFeeSatsExact ?? quote.requiredFeeSats ?? '').trim()));
}

/**
 * What the final part of a multipart publish pays, before its parts are sent.
 *
 * An XCHAIN payer owes what the whole source costs in one transaction. A coin
 * payer owes the final part's own price plus the source gas, which the final
 * part's quote leaves out until every part is on chain.
 */
export function deployLastPartQuote({ whole, final, fundConstructor }) {
    if (!feeIsKnown(whole)) return whole ?? null;
    if (!feeIsKnown(final)) return final ?? null;
    const wholeFee = selectDeployConstructorFee(whole, { fundConstructor });
    const finalFee = selectDeployConstructorFee(final, { fundConstructor });
    const xchainFee = String(wholeFee.xchainFee);
    if (whole.coinPriceMissing || final.coinPriceMissing) return { ...finalFee, xchainFee, coinPriceMissing: true };
    const missingGas = Number(final.sourceGas) > 0 ? 0 : Number(whole.sourceGas) || 0;
    if (missingGas === 0) return { ...finalFee, xchainFee };

    const wholeGas = Number(whole.gasCost);
    const wholeUnits = decimalUnits(whole.xchainFee);
    if (!Number.isSafeInteger(missingGas) || !Number.isSafeInteger(wholeGas) || wholeGas <= 0) return null;
    const units = decimalUnits(finalFee.xchainFee)
        + divideNearest(wholeUnits * BigInt(missingGas), BigInt(wholeGas));
    const required = coinUnits(units, final);
    if (required === null) return null;
    const requiredFeeSats = safeNumber(required);
    const minimum = bandAmount(required, final.toleranceMin ?? '0.95', true);
    const maximum = bandAmount(required, final.toleranceMax ?? '1.10');
    return {
        ...finalFee,
        sourceGas: missingGas,
        xchainFee,
        expectedNative: fixedDecimalFromUnits(required),
        requiredFeeNative: fixedDecimalFromUnits(required),
        requiredFeeSatsExact: String(required),
        requiredFeeSats,
        ...(minimum !== null ? { minAcceptable: fixedDecimalFromUnits(minimum) } : {}),
        ...(maximum !== null ? { maxAcceptable: fixedDecimalFromUnits(maximum) } : {}),
    };
}

/** The most a run of several transactions may pay: its total plus 10 percent. */
function approvedLimit(total) {
    return (total * 110n) / 100n;
}

/**
 * Sum the protocol fees of all transactions in one multipart publish. Any
 * transaction without a known price leaves the publish without a total. One
 * without a coin price leaves it with a total and a limit in XCHAIN only.
 */
export function sumDeployFeeQuotes(quotes) {
    const list = Array.isArray(quotes) ? quotes : [];
    if (list.length === 0) return null;
    const refused = list.find((quote) => quote && (quote.supported === false || quote.valid === false));
    if (refused) return refused;

    const xchainOnly = list.some((quote) => quote?.coinPriceMissing === true);
    let xchain = 0n;
    let expected = 0n;
    let minimum = 0n;
    let maximum = 0n;
    let required = 0n;
    for (const quote of list) {
        if (!feeIsKnown(quote)) return null;
        xchain = addDecimal(xchain, quote.xchainFee);
        if (xchainOnly) continue;
        expected = addDecimal(expected, quote.expectedNative ?? quote.requiredFeeNative);
        minimum = addDecimal(minimum, quote.minAcceptable);
        maximum = addDecimal(maximum, quote.maxAcceptable);
        if (expected === null || minimum === null || maximum === null) return null;
        required += BigInt(String(quote.requiredFeeSatsExact ?? quote.requiredFeeSats).trim());
    }
    const inXchain = {
        xchainFee: decimalFromUnits(xchain),
        limitXchainFee: decimalFromUnits(approvedLimit(xchain)),
        multipartFee: true,
        transactionCount: list.length,
        constructorFeeSelected: list.some((quote) => quote.constructorFeeSelected === true),
    };
    if (xchainOnly) {
        return {
            supported: true, valid: null, coinPriceMissing: true, constructorFees: list[0].constructorFees, ...inXchain,
        };
    }
    return {
        ...list[0],
        ...inXchain,
        valid: list.some((quote) => quote.valid === null) ? null : true,
        expectedNative: fixedDecimalFromUnits(expected),
        minAcceptable: fixedDecimalFromUnits(minimum),
        maxAcceptable: fixedDecimalFromUnits(maximum),
        requiredFeeNative: fixedDecimalFromUnits(required),
        requiredFeeSatsExact: String(required),
        requiredFeeSats: safeNumber(required),
        limitFeeSatsExact: String(approvedLimit(required)),
    };
}

/** An XCHAIN amount as whole base units, or null when it is not one. */
export function xchainFeeUnits(value) {
    return decimalUnits(value);
}

/** What the start-up gas limit adds to the least price, in XCHAIN, or null. */
export function startupFeeXchain(quote) {
    const chosen = decimalUnits(quote?.constructorFees?.chosenLimit?.xchain);
    const least = decimalUnits(quote?.constructorFees?.least?.xchain);
    return chosen === null || least === null || chosen < least ? null : decimalFromUnits(chosen - least);
}

/**
 * The refusals no later price can clear: the source needs more gas to load than
 * a call may use, it is over the size limit, the parts on chain do not make it,
 * or they are used up. A load limit marked as not in force yet has its own name.
 * Null for every other answer.
 */
export function deployRefusalKind(quote) {
    if (!quote || typeof quote !== 'object' || quote.valid !== false) return null;
    const reason = String(quote.error || quote.status || '');
    if (/\(contract needs more than \d+ gas to load\)/i.test(reason)) {
        return quote.loadLimitSoon === true ? 'contract-refused-soon' : 'contract-refused';
    }
    if (/\bCODE_HASH \(chunk group consumed\)/i.test(reason)) return 'parts-used';
    if (/\bCODE_HASH \((?:assembly mismatch|base64 decode failed|chunk count out of range|format)\)/i.test(reason)) return 'final-part-refused';
    return /\bCODE_(?:ENCODING|PART) \(exceeds max size\)/i.test(reason) ? 'contract-too-large' : null;
}

/**
 * What an XCHAIN payer needs from an answer that only lacks the coin price, or
 * null when it lacks more. It carries no coin amount, so none can be paid from it.
 */
function feeInXchainOnly(quote) {
    if (!feeQuoteLacksCoinPrice(quote) || decimalUnits(quote.xchainFee) === null) return null;
    return {
        supported: true,
        valid: null,
        coinPriceMissing: true,
        gasCost: quote.gasCost,
        sourceGas: quote.sourceGas,
        xchainFee: quote.xchainFee,
        constructorFees: quote.constructorFees,
        constructorRuleLookahead: quote.constructorRuleLookahead,
    };
}

/**
 * One fee read that waits out an unfinished or failed answer and then gives up. The
 * result is a quote with a price, a quote with a refusal, or null. For a payer in
 * XCHAIN, and only then, a missing coin price leaves the XCHAIN amount standing.
 */
export async function settledFeeQuote(read, { signal, retryMs, maxAttempts, payFeeInNativeCoin = true } = {}) {
    const waiting = { busy: true, valid: false, retryAfterMs: retryMs ?? FEE_QUOTE_DEFAULT_RETRY_MS };
    const quote = await retryFeeQuoteAfterBusy(async () => {
        try {
            const answer = await read();
            if (!answer || typeof answer !== 'object') return waiting;
            const inXchain = payFeeInNativeCoin ? null : feeInXchainOnly(answer);
            if (inXchain) return inXchain;
            return feeQuoteIsUnfinished(answer)
                ? { ...waiting, retryAfterMs: retryMs ?? answer.retryAfterMs ?? waiting.retryAfterMs } : answer;
        } catch {
            return waiting;
        }
    }, { signal, maxAttempts });
    return feeQuoteIsBusy(quote) ? null : quote;
}

function encodeCode(code) {
    let binary = '';
    for (const byte of new TextEncoder().encode(code)) binary += String.fromCharCode(byte);
    return btoa(binary);
}

/**
 * Ask for the price of the whole source in one transaction. The request goes
 * out as wire fields, because a source sent in parts can be over the size one
 * action may have on its chain.
 */
export function readWholeDeployQuote(sdk, params, source) {
    if (typeof sdk?.getFeeQuote !== 'function') {
        return sdk.quoteNativeFee({ action: 'DEPLOY', params }, { source });
    }
    const constructorParams = [params.CONSTRUCTOR_PARAMS ?? []].flat().map(String);
    const staking = String(params.VERSION) === '1';
    return sdk.getFeeQuote({
        action: 'DEPLOY',
        params: [
            staking ? '1' : '0',
            encodeCode(String(params.CODE)),
            String(params.GAS_LIMIT),
            ...(staking
                ? [constructorParams[0] ?? '', String(params.COOLDOWN_BLOCKS), String(params.SLASH_DESTINATION)]
                : constructorParams),
        ],
        source,
    });
}

const SMALLEST_SOURCE = "module.exports={meta:{name:'a',description:'a'}}";

/**
 * Is the network's load limit in force for the next block? Quotes apply it some
 * blocks early and mark those early answers, so a small contract's quote tells
 * the two apart. An answer that cannot be read is not yes.
 */
export async function deployLoadLimitIsActive(sdk, { gasLimit, source, ...retry }) {
    const quote = await settledFeeQuote(() => readWholeDeployQuote(
        sdk, { VERSION: '0', ['CODE']: SMALLEST_SOURCE, GAS_LIMIT: String(gasLimit) }, source,
    ), retry);
    return Boolean(quote?.constructorFees) && quote.constructorRuleLookahead !== true;
}
