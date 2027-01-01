// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The batched-call gas check for a PSBT this wallet did not compose: one a site
// sent, an imported transaction or bundle, or a multisig session.

import { Psbt, script } from 'bitcoinjs-lib';
import { envelopeLeafFromPsbtInput } from 'xchain-sdk/src/cosigner/envelope.js';
import { isNativeFeeMandatory } from '../registry/nativeFee.js';
import { FEE_DESTINATION_BY_CHAIN } from '../sdk/nativeFeePreflight.js';
import { acceptsXchainFee } from '../shared/utils/feeScheduleCache.js';
import { assertBatchExecuteGasSafe } from './batchExecuteGas.js';

// Read the payload a reveal carries in its inputs: a Taproot leaf, or one chunk per script.
function revealPayload(psbtHex) {
    const { inputs } = Psbt.fromHex(psbtHex).data;
    const leaf = envelopeLeafFromPsbtInput(inputs[0]);
    if (leaf) return leaf.payload;
    return Buffer.concat(inputs
        .map((input) => script.decompile(input.witnessScript ?? input.redeemScript ?? Buffer.alloc(0))?.[0])
        .filter((push) => push instanceof Uint8Array));
}

// Name the sender only for an inline action: a reveal spends a script address, not the caller's.
function carriedAction(sdk, psbtHex, spender) {
    const inline = sdk.decoder.decodeActionStringFromPsbt(psbtHex);
    if (inline?.ok) return { actionString: inline.actionString, source: spender };
    const action = script.decompile(revealPayload(psbtHex))?.[0];
    return action instanceof Uint8Array ? { actionString: new TextDecoder().decode(action) } : null;
}

// Without a coin output the fee comes from an XCHAIN balance, where the chain accepts that.
async function takesFeeInXchain(sdk) {
    try {
        return acceptsXchainFee(await sdk.getFeeSchedule());
    } catch {
        return false;
    }
}

// Read the batch only when the fee is paid natively, the one lane that caps a batched call's gas.
async function nativelyPaidAction(sdk, chainId, psbtHex) {
    try {
        const { inputs, outputs } = sdk.wallet.decomposePsbt(psbtHex);
        const feeDestination = FEE_DESTINATION_BY_CHAIN[chainId];
        const paysNatively = outputs.some(({ address }) => address && address === feeDestination)
            || (isNativeFeeMandatory(chainId) && !await takesFeeInXchain(sdk));
        if (!paysNatively) return null;
        return carriedAction(sdk, psbtHex, inputs[0]?.address);
    } catch {
        return null;
    }
}

/**
 * Refuse a PSBT carrying a natively paid BATCH whose EXECUTE would run out of
 * gas. A PSBT that cannot be read, or carries no action, is left to the
 * caller's own checks.
 *
 * @param {{ sdkRegistry: any, chainId: string, psbtHex: string }} args
 */
export async function assertPsbtBatchExecuteGasSafe({ sdkRegistry, chainId, psbtHex }) {
    const sdk = sdkRegistry?.get?.(chainId);
    const carried = sdk && await nativelyPaidAction(sdk, chainId, psbtHex);
    if (carried) await assertBatchExecuteGasSafe({ sdk, ...carried });
}
