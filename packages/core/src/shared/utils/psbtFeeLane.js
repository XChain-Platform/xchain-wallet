// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// How a transaction built elsewhere pays its protocol fee, read from its own
// outputs: a coin payment to the fee address, or the signer's XCHAIN balance
// on a chain whose servers accept that.

import { contractActionKind } from '../../flows/feeQuoteRetry.js';
import { normalizeProtocolFee } from '../../flows/protocolFeeRow.js';
import { isNativeFeeMandatory } from '../../registry/nativeFee.js';
import { FEE_DESTINATION_BY_CHAIN } from '../../sdk/nativeFeePreflight.js';
import { acceptsXchainFee } from './feeScheduleCache.js';

function nativeFeeModeFromOutputs(outputs, quote) {
    const destination = quote?.feeDestination;
    if (!destination || !Array.isArray(outputs)) return null;
    return outputs.some((output) => output?.address === destination) ? 'native' : null;
}

/** True when the chain's fee address is known and no output pays it. */
function lacksFeeOutput(chainId, outputs, quote) {
    const destinations = [FEE_DESTINATION_BY_CHAIN[chainId], quote?.feeDestination].filter(Boolean);
    return destinations.length > 0 && Array.isArray(outputs)
        && !outputs.some((output) => destinations.includes(output?.address));
}

/** The contract action an action string carries, also inside a batch, or null. */
export function contractActionOfString(actionString) {
    const [action, , ...command] = String(actionString || '').split('|');
    return contractActionKind({ action, params: { COMMAND: command.join('|') } });
}

// The quote already in hand carries the XCHAIN amount. A contract call is the
// exception where coin is the default: its gas is priced by the lane that pays.
async function quoteInXchain({ chainId, actionString, source, defaultQuote, requoteNativeFee }) {
    if (!(isNativeFeeMandatory(chainId) && contractActionOfString(actionString))) return defaultQuote;
    try {
        return await requoteNativeFee({
            chainId, actionString, feeMode: 'xchain', ...(source ? { source } : {}),
        });
    } catch {
        return null;
    }
}

/**
 * @param {object} args
 * @param {string} args.chainId
 * @param {string} args.actionString
 * @param {Array<{ address?: string|null }>} [args.outputs]  the transaction's outputs
 * @param {string|null} [args.source]  the address that pays
 * @param {(req: object) => Promise<object|null>} args.requoteNativeFee
 * @param {(chainId: string) => Promise<object|null>} args.getFeeSchedule  never rejects
 * @returns {Promise<{ feeMode: 'native'|'xchain'|null, feeDestination: string|null,
 *   xchainFee: { known: boolean, free: boolean, amount: string|null }|null }>}
 *   a null feeMode means the outputs do not say, and the check keeps the chain's default
 */
export async function readPsbtFeeLane({
    chainId, actionString, outputs, source = null, requoteNativeFee, getFeeSchedule,
}) {
    let defaultQuote = null;
    try {
        defaultQuote = await requoteNativeFee({
            chainId, actionString, ...(source ? { source } : {}),
        });
    } catch { /* a fee quote failure leaves the dry run on its default lane */ }
    const feeMode = nativeFeeModeFromOutputs(outputs, defaultQuote);
    const feeDestination = defaultQuote?.feeDestination || null;
    if (feeMode !== null || !lacksFeeOutput(chainId, outputs, defaultQuote)
        || !acceptsXchainFee(await getFeeSchedule(chainId))) {
        return { feeMode, feeDestination, xchainFee: null };
    }
    const quote = await quoteInXchain({
        chainId, actionString, source, defaultQuote, requoteNativeFee,
    });
    return { feeMode: 'xchain', feeDestination, xchainFee: normalizeProtocolFee(quote) };
}
