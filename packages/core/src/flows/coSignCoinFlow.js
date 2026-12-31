// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The coin side of a co-sign request: what the agent account puts in, what
// comes back to it, what leaves and what the network keeps.

import { defaultRegistry } from '../registry/index.js';
import { hasUnclearFlag } from '../site_request/yesNoFields.js';
import { conservativeTransactionBytes } from './feeSizeEstimate.js';
import { displayRateToPerByte, estimateNativeSendFeeTiers } from './feeEstimate.js';
import { exactNetworkFeeSats, exactSats, sumExactSats } from './psbtNetworkFee.js';
import { readActionString, shownActionParams } from './readBackAction.js';

export const FEE_EXCEEDS_CAP = 'FEE_EXCEEDS_CAP';
export const CANNOT_CHECK_FEE = 'CANNOT_CHECK_FEE';

/**
 * @typedef {Object} CoSignCoins
 * @property {string|null} accountInSats    coin the agent account's inputs hold
 * @property {string|null} accountBackSats  coin paid back to the agent account
 * @property {Array<{ index: number, address: string|null, sats: string|null }>} leaving  outputs to anyone else
 * @property {string|null} feeSats          the network fee, null when an amount is missing
 * @property {string|null} maxFeeSats       the highest fee the wallet carries for a transaction this size
 */

/**
 * The highest network fee for a transaction of this size, from the highest fee
 * rate the wallet lets its own sends pay.
 *
 * @returns {bigint|null}
 */
function maxNetworkFeeSats({ chainId, chainRegistry, inputCount, outputCount }) {
    const tiers = estimateNativeSendFeeTiers({ chainId, chainRegistry: chainRegistry ?? null })
        ?? estimateNativeSendFeeTiers({ chainId, chainRegistry: defaultRegistry() });
    const bytes = conservativeTransactionBytes(inputCount, outputCount);
    const rate = tiers ? displayRateToPerByte(tiers.unit, tiers.maximumRate) : 0;
    if (bytes === null || !(rate > 0)) return null;
    return BigInt(Math.floor(rate * bytes));
}

const textOf = (value) => (value === null ? null : value.toString());

/**
 * @param {{ sdk: any, psbt: string, account: { chainId: string, aggregateAddress: string }, chainRegistry?: any }} opts
 * @returns {CoSignCoins|null}  null when the transaction cannot be read
 */
export function readCoSignCoins({ sdk, psbt, account, chainRegistry }) {
    if (typeof sdk?.wallet?.decomposePsbt !== 'function') return null;
    let decomposed;
    try {
        decomposed = sdk.wallet.decomposePsbt(psbt);
    } catch {
        return null;
    }
    const inputs = Array.isArray(decomposed?.inputs) ? decomposed.inputs : [];
    const outputs = Array.isArray(decomposed?.outputs) ? decomposed.outputs : [];
    const ofAccount = (entry) => Boolean(entry?.address) && entry.address === account.aggregateAddress;
    const fee = exactSats(exactNetworkFeeSats({ inputs, outputs }));
    return {
        accountInSats: textOf(sumExactSats(inputs.filter(ofAccount).map((input) => input.value))),
        accountBackSats: textOf(sumExactSats(outputs.filter(ofAccount).map((output) => output.value))),
        leaving: outputs
            .map((output, index) => ({ output, index, sats: exactSats(output?.value) }))
            .filter(({ output, sats }) => !ofAccount(output) && sats !== 0n)
            .map(({ output, index, sats }) => ({
                index, address: output?.address || null, sats: textOf(sats),
            })),
        feeSats: textOf(fee),
        maxFeeSats: textOf(maxNetworkFeeSats({
            chainId: account.chainId,
            chainRegistry,
            inputCount: inputs.length,
            outputCount: outputs.length,
        })),
    };
}

/**
 * Why the network fee keeps the wallet from co-signing, or null when it is
 * within the limit.
 *
 * @param {CoSignCoins|null} coins
 * @returns {string|null}
 */
export function coSignFeeRefusal(coins) {
    const fee = exactSats(coins?.feeSats);
    const max = exactSats(coins?.maxFeeSats);
    if (fee === null || max === null) return CANNOT_CHECK_FEE;
    return fee > max ? FEE_EXCEEDS_CAP : null;
}

/**
 * A decoded action the wallet can describe whole: every step of it reads, and
 * its yes/no fields are all 0 or 1. Anything else reads as an action that could
 * not be decoded.
 *
 * @param {any} decoded  the answer of the SDK's decodeActionFromPsbt
 */
export function readableCoSignAction(decoded) {
    if (!decoded?.ok) return decoded;
    if (hasUnclearFlag(decoded)) return { ok: false, reason: 'PARAM_INVALID' };
    try {
        shownCoSignParams(decoded);
        return decoded;
    } catch (err) {
        return { ok: false, reason: err?.code || 'MALFORMED_ACTION_STRING' };
    }
}

/**
 * The fields of a decoded action as the approval screen describes them, read
 * from the action string of the transaction.
 *
 * @param {any} decoded  the answer of the SDK's decodeActionFromPsbt
 * @returns {Record<string, any>}
 */
export function shownCoSignParams(decoded) {
    return typeof decoded.actionString === 'string'
        ? shownActionParams(readActionString(decoded.actionString))
        : decoded.params;
}

/**
 * A decoded preview with the coin it moves, refused when the network fee is
 * over the limit. A reason the policy already gave stays the one shown.
 *
 * @param {any} preview
 * @param {{ sdk: any, psbt: string, account: any, decoded: any }} opts
 */
export function withCoSignCoins(preview, { sdk, psbt, account, decoded }) {
    const coins = readCoSignCoins({ sdk, psbt, account });
    const reason = preview.policyOk ? coSignFeeRefusal(coins) : null;
    return {
        ...preview,
        actionString: decoded?.actionString ?? null,
        coins,
        ...(reason ? { policyOk: false, policyReason: reason } : {}),
    };
}

/**
 * The wallet's own refusals for a co-sign request, on top of the co-signer's
 * policy. Runs before the wallet is unlocked and before a budget is charged.
 *
 * @param {{ sdk: any, psbt: string, account: any, chainRegistry?: any, network?: any }} opts
 * @returns {{ approved: false, reason: string, detail: object }|null}
 */
export function refuseCoSignRequest({ sdk, psbt, account, chainRegistry, network }) {
    let decoded = null;
    try {
        decoded = sdk?.coSigner?.decodeActionFromPsbt?.(psbt, { network: network || undefined }) ?? null;
    } catch { /* the co-signer reads the transaction itself and refuses it */ }
    const readable = readableCoSignAction(decoded);
    if (decoded && readable !== decoded) {
        return { approved: false, reason: 'UNDECODABLE', detail: { decodeReason: readable.reason } };
    }
    const coins = readCoSignCoins({ sdk, psbt, account, chainRegistry });
    const reason = coSignFeeRefusal(coins);
    return reason && {
        approved: false,
        reason,
        detail: { feeSats: coins?.feeSats ?? null, maxFeeSats: coins?.maxFeeSats ?? null },
    };
}
