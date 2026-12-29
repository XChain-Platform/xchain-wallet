// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { batchLegActionNames } from '../registry/actions.js';
import { t } from '../i18n/index.js';
import '../i18n/locales/en/preflightCopy.js';

// Cap a natively paid BATCH EXECUTE at the gas its base-fee share buys (1,000 gas / 0.95 tolerance).
// The indexer never lets a larger fee output on the transaction raise it.
export const BATCH_EXECUTE_BASE_FEE_GAS = 1052;

/** Thrown before signing when a batched contract call would run out of gas and lose its fee. */
export class BatchExecuteGasError extends Error {
    constructor(reason = 'unsafe') {
        super(reason === 'unavailable'
            ? t(
                'preflightCopy.nativeFee.batchCallCheckUnavailable',
                {},
                "The protocol fee couldn't be checked. Nothing was signed or sent. Try again.",
            )
            : t('preflightCopy.nativeFee.batchCallGas'));
        this.name = 'BatchExecuteGasError';
        this.code = 'BATCH_EXECUTE_GAS_UNSAFE';
        this.reason = reason;
        this.refusedBeforeSigning = true;
    }
}

const isCall = (leg) => batchLegActionNames({ leg }).includes('EXECUTE');

function measuredGas(quote) {
    if (quote?.supported === false || quote?.valid !== true || quote.validated !== true) return null;
    const gas = String(quote.estimatedGasCost ?? '');
    return /^\d+$/.test(gas) ? Number(gas) : null;
}

function commandName(command) {
    return String(command || '').split('|')[0].trim().toUpperCase();
}

function batchQuoteAllowsCalls(quote, commands) {
    if (quote?.supported !== true || quote.valid !== true || quote.validated !== true) return false;
    if (quote.busy === true || quote.retryable === true) return false;
    if (!Array.isArray(quote.subCommands) || quote.subCommands.length !== commands.length) return false;

    return quote.subCommands.every((entry, position) => {
        if (!entry || typeof entry !== 'object' || entry.position !== position) return false;
        if (String(entry.action || '').trim().toUpperCase() !== commandName(commands[position])) return false;
        if (entry.status !== 'valid' || entry.refused != null) return false;
        if (!isCall(commands[position])) return true;
        if (!Object.hasOwn(entry, 'estimatedGasCost')) return true;
        const gas = String(entry.estimatedGasCost ?? '');
        return /^\d+$/.test(gas) && Number(gas) <= BATCH_EXECUTE_BASE_FEE_GAS;
    });
}

function batchQuoteIsComplete(quote, commands) {
    if (quote?.supported !== true || quote.validated !== true) return false;
    if (!Array.isArray(quote.subCommands) || quote.subCommands.length !== commands.length) return false;
    return quote.subCommands.every((entry, position) => (
        entry && typeof entry === 'object'
        && entry.position === position
        && String(entry.action || '').trim().toUpperCase() === commandName(commands[position])
        && typeof entry.status === 'string'
    ));
}

// The indexer gives its dry run ten seconds. Leave room for the complete reply
// and transport overhead while keeping the check asynchronous and bounded.
export const BATCH_EXECUTE_QUOTE_TIMEOUT_MS = 12_000;

async function quoteWithTimeout(promise, timeoutMs) {
    let timer;
    try {
        return await Promise.race([
            promise,
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('fee quote timed out')), timeoutMs);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Refuse a natively paid BATCH whose EXECUTE needs more gas than its base-fee
 * share buys, or whose need cannot be measured. The caller establishes that the
 * fee is paid natively: a call paid from an XCHAIN balance has no such cap.
 *
 * A caller that already quoted this batch passes the answer as `batchQuote`, and
 * `mayQuoteCall: false` when its share of the requests is used up.
 *
 * @param {{ sdk: any, actionString?: string, source?: string, signal?: AbortSignal,
 *   batchQuote?: any, mayQuoteCall?: boolean }} args
 */
export async function assertBatchExecuteGasSafe({
    sdk, actionString, source, signal, batchQuote = null, mayQuoteCall = true,
}) {
    const fields = String(actionString || '').split('|');
    if (fields[0].trim().toUpperCase() !== 'BATCH') return;
    const commands = fields.slice(2).join('|').split(';');
    const [first] = commands;
    if (!commands.some(isCall)) return;
    const quoteDeadline = Date.now() + BATCH_EXECUTE_QUOTE_TIMEOUT_MS;

    // Refuse without a sender: a dry run for the wrong caller measures the wrong call.
    if (!source) throw new BatchExecuteGasError();

    try {
        batchQuote ??= await quoteWithTimeout(
            sdk.quoteNativeFee(actionString, { source, signal }),
            Math.max(0, quoteDeadline - Date.now()),
        );
        if (batchQuoteAllowsCalls(batchQuote, commands)) return;
    } catch (err) {
        if (signal?.aborted) throw err;
    }

    // A standalone quote can only prove the first call. Any later call needs a
    // complete batch verdict of its own, or it remains unchecked.
    if (commands.slice(1).some(isCall)) {
        throw new BatchExecuteGasError(batchQuoteIsComplete(batchQuote, commands) ? 'unsafe' : 'unavailable');
    }

    // Preserve the standalone estimate for a first-position call when a batch verdict is unavailable.
    if (!isCall(first)) throw new BatchExecuteGasError();

    let gas = null;
    try {
        if (mayQuoteCall) gas = measuredGas(await quoteWithTimeout(
            sdk.quoteNativeFee(first, { source, signal }),
            Math.max(0, quoteDeadline - Date.now()),
        ));
    } catch (err) {
        if (signal?.aborted) throw err;
    }
    if (gas === null) throw new BatchExecuteGasError('unavailable');
    if (gas > BATCH_EXECUTE_BASE_FEE_GAS) throw new BatchExecuteGasError();
}
