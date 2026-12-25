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
    constructor() {
        super(t('preflightCopy.nativeFee.batchCallGas'));
        this.name = 'BatchExecuteGasError';
        this.code = 'BATCH_EXECUTE_GAS_UNSAFE';
        this.refusedBeforeSigning = true;
    }
}

const isCall = (leg) => batchLegActionNames({ leg }).includes('EXECUTE');

function measuredGas(quote) {
    if (quote?.supported === false || quote?.valid !== true || quote.validated !== true) return null;
    const gas = String(quote.estimatedGasCost ?? '');
    return /^\d+$/.test(gas) ? Number(gas) : null;
}

/**
 * Refuse a natively paid BATCH whose EXECUTE needs more gas than its base-fee
 * share buys, or whose need cannot be measured. The caller establishes that the
 * fee is paid natively: a call paid from an XCHAIN balance has no such cap.
 *
 * @param {{ sdk: any, actionString?: string, source?: string, signal?: AbortSignal }} args
 */
export async function assertBatchExecuteGasSafe({ sdk, actionString, source, signal }) {
    const fields = String(actionString || '').split('|');
    if (fields[0].trim().toUpperCase() !== 'BATCH') return;
    const [first, ...later] = fields.slice(2).join('|').split(';');

    // Treat a call behind another step as unmeasurable: a dry run cannot see that step's effect.
    if (later.some(isCall)) throw new BatchExecuteGasError();
    if (!isCall(first)) return;
    // Refuse without a sender: a dry run for the wrong caller measures the wrong call.
    if (!source) throw new BatchExecuteGasError();

    let gas = null;
    try {
        gas = measuredGas(await sdk.quoteNativeFee(first, { source, signal }));
    } catch (err) {
        if (signal?.aborted) throw err;
    }
    if (gas === null || gas > BATCH_EXECUTE_BASE_FEE_GAS) throw new BatchExecuteGasError();
}
