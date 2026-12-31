// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Which outputs of a transaction the approval screen can account for, beside
// the outputs its decoded action explains by address.

import { exactSats } from '@xchain-wallet/core/flows/psbtNetworkFee.js';
import {
    isBareOneOfThreeMultisigOutput,
    isXChainDataOutput,
} from '@xchain-wallet/core/flows/psbtCarrierOutput.js';

// The coin the encoder puts on one 1-of-3 data output, the smallest amount a
// node of that chain relays (xchain-encoder build_transaction/data_outputs.js):
// 262 bytes at 3 and at 30 units a byte, and Dogecoin's soft dust limit. An
// OP_RETURN data output carries none.
const DATA_OUTPUT_UNITS = Object.freeze({ bitcoin: 786n, litecoin: 7860n, dogecoin: 1000000n });

function isFundedAsData(output, coin) {
    const units = exactSats(output?.value);
    return Object.hasOwn(DATA_OUTPUT_UNITS, coin) && units !== null && units <= DATA_OUTPUT_UNITS[coin];
}

/**
 * True for the output that pays the address the fee quote named.
 *
 * @param {{ address?: string|null }|null|undefined} output
 * @param {string|null|undefined} feeDestination
 * @returns {boolean}
 */
export function isServiceFeeOutput(output, feeDestination) {
    return typeof feeDestination === 'string' && feeDestination.length > 0
        && output?.address === feeDestination;
}

// Holds the data outputs to the count of the action: the number its text takes,
// or the decoder's own count.
function dataOutputCountDiffers(outputs, action) {
    const count = action?.carrierOutputsNeeded ?? action?.carrierOutputs;
    return action?.carrier === 'MULTISIGN' && Number.isInteger(count)
        && outputs.filter(isBareOneOfThreeMultisigOutput).length > count;
}

/**
 * The first output without a readable address that the action does not account
 * for, or null. The action accounts for its own data outputs, each with the coin
 * the encoder puts on it.
 *
 * @param {object[]|null|undefined} outputs
 * @param {object|null|undefined} action  the action decoded from the same transaction
 * @param {string} [coin]  the chain's coin, as its descriptor names it
 * @returns {object|null}
 */
export function unexplainedScriptOutput(outputs, action, coin = '') {
    const list = Array.isArray(outputs) ? outputs : [];
    const countDiffers = dataOutputCountDiffers(list, action);
    return list.find((output) => !output?.address
        && exactSats(output?.value) !== 0n
        && (countDiffers || !isXChainDataOutput(output, action) || !isFundedAsData(output, coin))) || null;
}
