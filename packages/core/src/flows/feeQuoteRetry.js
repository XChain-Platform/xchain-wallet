// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { batchLegActionNames } from '../registry/actions.js';

export const FEE_QUOTE_MAX_ATTEMPTS = 4;
export const FEE_QUOTE_DEFAULT_RETRY_MS = 2_000;
const FEE_QUOTE_MAX_RETRY_MS = 10_000;

// The SDK repeats a busy quote once itself, so two of its calls are four requests.
export const SDK_QUOTE_CALLS = 2;

/**
 * 'DEPLOY' for a publish, 'EXECUTE' for a contract call or a batch holding one,
 * and '' for every other action.
 */
export function contractActionKind(actionData) {
    const action = String(actionData?.action || '').trim().toUpperCase();
    if (action === 'DEPLOY' || action === 'EXECUTE') return action;
    return action === 'BATCH' && batchLegActionNames(actionData?.params).includes('EXECUTE') ? 'EXECUTE' : '';
}

/** True when the quote service gave no verdict and asked for another try. Takes a quote or an error. */
export function feeQuoteIsBusy(value) {
    const quote = value?.quote || value;
    if (!quote || quote.valid === true) return false;
    return quote.busy === true || quote.noVerdict === true
        || /fee quote busy|retry shortly/i.test(String(quote.error || value.message || ''));
}

const TEMPORARY_FEE_QUOTE = /no current oracle price|missing or stale|price snapshot[^.]*stale|stale oracle price/i;
// The check did not finish: no usable price, or a dry run that ended without a status.
const UNFINISHED_CHECK = /oracle price|dry-run produced no status/i;
// The contract's publish did not complete, and a recorded publish never changes.
const CONTRACT_NOT_PUBLISHED = 'contract (not active)';

const refusalReason = (quote) => String(quote.error || quote.status || '').trim().replace(/^invalid:\s*/i, '');

const quoteCanBeRepeated = (quote, reason) => feeQuoteIsBusy(quote) || quote.retryable === true
    || quote.guardInert === true || TEMPORARY_FEE_QUOTE.test(reason);

// Verdicts whose cause can clear while the same action remains otherwise valid.
// Keep these tied to the indexer's wire text: nearby format, lock, past-window,
// and after-activation verdicts are permanent for the submitted action.
export function actionRefusalCanChange(detail) {
    const reason = String(detail || '').trim().replace(/^invalid:\s*/i, '');
    return reason === 'MINT_START_BLOCK'
        || /^CALLBACK_BLOCK \(block index\)$/i.test(reason)
        || /^not admitted before mainnet launch\b/i.test(reason)
        || /^ACTION is not yet activated$/i.test(reason)
        || /\binsufficient funds\b/i.test(reason)
        || /\bbefore .*activation$/i.test(reason)
        || /^[A-Z_]+ \(sleeping\)$/i.test(reason)
        || /\b(?:no active|not active)\b/i.test(reason)
        || /^EPOCH_HEIGHT \(in the future\)$/i.test(reason);
}

/**
 * True when the service answered without a verdict on the action: it was busy,
 * or the check did not finish. Takes a quote or an error.
 */
export function feeQuoteIsUnfinished(value) {
    if (feeQuoteIsBusy(value)) return true;
    const quote = value?.quote || value;
    if (!quote || quote.valid !== false) return false;
    const reason = refusalReason(quote);
    return quoteCanBeRepeated(quote, reason) || UNFINISHED_CHECK.test(reason);
}

/**
 * True when the platform priced the action in XCHAIN and could not read the
 * coin price next to it. A payer in XCHAIN needs nothing more from the answer.
 */
export function feeQuoteLacksCoinPrice(quote) {
    return quote?.valid === false && quote.supported !== false && quote.denied !== true
        && !feeQuoteIsBusy(quote) && /^(?:no current|invalid) oracle price for\b/i.test(refusalReason(quote));
}

/**
 * True when the network answered about this action and the reason cannot clear
 * by itself. A fee paid in the network's coin also needs a price, so there an
 * action the network will not price is refused too. A fee paid in XCHAIN needs
 * no price, so there a price fault leaves the action unchecked.
 */
export function feeQuoteIsDefiniteRefusal(quote, { payFeeInNativeCoin = false } = {}) {
    if (!quote) return false;
    if (quote.supported === false || quote.denied === true) return payFeeInNativeCoin;
    if (quote.valid !== false) return false;
    const reason = refusalReason(quote);
    if (payFeeInNativeCoin && /^ORACLE_ADDRESS\b/i.test(reason)) return true;
    if (quoteCanBeRepeated(quote, reason) || (!payFeeInNativeCoin && UNFINISHED_CHECK.test(reason))) return false;
    return payFeeInNativeCoin || reason === CONTRACT_NOT_PUBLISHED
        || (reason !== '' && !actionRefusalCanChange(reason));
}

function retryDelayMs(value) {
    const supplied = Number((value?.quote || value)?.retryAfterMs ?? NaN);
    return supplied >= 0 ? Math.min(supplied, FEE_QUOTE_MAX_RETRY_MS) : FEE_QUOTE_DEFAULT_RETRY_MS;
}

function abortError() {
    return Object.assign(new Error('aborted'), { name: 'AbortError' });
}

function waitForRetry(ms, signal) {
    return new Promise((resolve, reject) => {
        let timer;
        const stop = () => {
            clearTimeout(timer);
            reject(abortError());
        };
        timer = setTimeout(() => {
            signal?.removeEventListener('abort', stop);
            resolve();
        }, ms);
        signal?.addEventListener('abort', stop, { once: true });
    });
}

/** Repeat one quote request, one at a time, while the service answers that it is busy. */
export async function retryFeeQuoteAfterBusy(request, { signal, maxAttempts = FEE_QUOTE_MAX_ATTEMPTS } = {}) {
    const attempts = Math.min(maxAttempts, FEE_QUOTE_MAX_ATTEMPTS);
    for (let attempt = 1; ; attempt += 1) {
        if (signal?.aborted) throw abortError();
        let quote;
        let failure = null;
        try {
            quote = await request();
        } catch (err) {
            failure = err;
        }
        if (signal?.aborted) throw abortError();
        if (attempt >= attempts || !feeQuoteIsBusy(failure || quote)) {
            if (failure) throw failure;
            return quote;
        }
        await waitForRetry(retryDelayMs(failure || quote), signal);
    }
}

/**
 * Quote an action through the SDK within the four requests one tap may make.
 * `feeMode` is stated only for a lane that is not the chain's default.
 */
export function quoteNativeFeeAfterBusy(sdk, actionData, { source, signal, onCall, feeMode } = {}) {
    return retryFeeQuoteAfterBusy(() => {
        onCall?.();
        return sdk.quoteNativeFee(actionData, {
            source, signal, busyRetryDelayMs: FEE_QUOTE_DEFAULT_RETRY_MS, ...(feeMode ? { feeMode } : {}),
        });
    }, { signal, maxAttempts: SDK_QUOTE_CALLS });
}
