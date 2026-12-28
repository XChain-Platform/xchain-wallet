// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The protocol fee of a multipart publish before its first signature: every
// part the run will send, each at the price that part pays.

import {
    assembleParams, chunkCarrierParams, chunksNotSentAgain, planChunkedDeploy, savedPublishIsDone, wholeDeployParams,
} from './deployChunked.js';
import { deployRunsStartup } from './contractStartup.js';
import { compiledPayloadByteLen } from './envelopeSelection.js';
import {
    applyNativeDustFloor, deployLastPartQuote, deployLoadLimitIsActive, deployRefusalKind,
    readWholeDeployQuote, settledFeeQuote, sumDeployFeeQuotes,
} from './deployFeeQuote.js';
import { SDK_QUOTE_CALLS } from './feeQuoteRetry.js';
import { resolveDustThreshold } from '../sdk/nativeFeePreflight.js';

const QUOTES_AT_ONCE = 4;

/** Run the reads a few at a time, starting no more once the signal aborts. */
async function readTogether(reads, signal) {
    const results = new Array(reads.length);
    let next = 0;
    const worker = async () => {
        while (next < reads.length && !signal?.aborted) {
            const index = next;
            next += 1;
            results[index] = await reads[index]();
        }
    };
    await Promise.all(Array.from({ length: Math.min(QUOTES_AT_ONCE, reads.length) }, worker));
    return results;
}

/** The bytes each part puts on chain, or undefined when one can't be built here. */
function partPayloadBytes(sdk, legs) {
    try {
        return legs.map((params) => compiledPayloadByteLen(
            sdk.actions.createAction({ action: 'DEPLOY', params }).actionString, null,
        ));
    } catch {
        return undefined;
    }
}

/** The total of a saved publish whose contract exists: nothing is left to send. */
const NOTHING_LEFT = Object.freeze({
    supported: true,
    valid: true,
    xchainFee: '0',
    expectedNative: '0.00000000',
    minAcceptable: '0.00000000',
    maxAcceptable: '0.00000000',
    requiredFeeNative: '0.00000000',
    requiredFeeSatsExact: '0',
    requiredFeeSats: 0,
    limitFeeSatsExact: '0',
    limitXchainFee: '0',
    multipartFee: true,
    transactionCount: 0,
});

/**
 * Total what a multipart publish will pay, or what is left of a saved one.
 *
 * @param {object} args
 * @param {any} args.vault
 * @param {any} args.sdkRegistry
 * @param {string} args.chainId
 * @param {string} args.source
 * @param {Record<string, any>} args.params   the publish as one inline DEPLOY
 * @param {string} [args.resumeId]            the saved run to finish
 * @param {boolean} [args.payFeeInNativeCoin] false when the fee is paid in XCHAIN,
 *   which needs no coin price
 * @param {AbortSignal} [args.signal]
 * @param {number} [args.retryMs]
 * @returns {Promise<object|null|undefined>} the summed quote; a refusal of the
 *   source; null while any part has no price; undefined when the source fits
 *   one transaction
 */
export async function quoteDeployPublish({
    vault, sdkRegistry, chainId, source, params, resumeId, payFeeInNativeCoin = true, signal, retryMs,
}) {
    const sdk = sdkRegistry.get(chainId);
    if (typeof sdk?.planDeploy !== 'function') return undefined;
    const fields = {
        gasLimit: params.GAS_LIMIT,
        constructorParams: params.CONSTRUCTOR_PARAMS,
        cooldownBlocks: params.COOLDOWN_BLOCKS,
        slashDestination: params.SLASH_DESTINATION,
    };
    const plan = planChunkedDeploy({ sdkRegistry, chainId, code: params.CODE, ...fields });
    if (plan.single) return undefined;

    const saved = resumeId ? await vault.pendingDeploys.get(resumeId) : null;
    // The run refuses to finish a saved publish with another source.
    const record = saved?.codeHash === plan.codeHash ? saved : null;
    if (record && await savedPublishIsDone({ sdkRegistry, chainId, record })) return { ...NOTHING_LEFT };
    const assemble = record?.assembleParams || assembleParams({ codeHash: plan.codeHash, ...fields });
    const sent = record ? await chunksNotSentAgain({ sdkRegistry, chainId, record }) : new Set();

    const settled = (read, maxAttempts) => () => settledFeeQuote(read, {
        signal, retryMs, maxAttempts, payFeeInNativeCoin,
    });
    const price = (actionParams) => settled(() => sdk.quoteNativeFee(
        { action: 'DEPLOY', params: actionParams }, { source, signal },
    ), SDK_QUOTE_CALLS);
    const carrierParams = plan.parts.flatMap((part, index) => (sent.has(index) ? [] : [chunkCarrierParams({
        codeHash: plan.codeHash, index, totalChunks: plan.totalChunks, part,
    })]));
    const [whole, final, ...carriers] = await readTogether([
        settled(() => readWholeDeployQuote(sdk, wholeDeployParams(params.CODE, assemble), source)),
        price(assemble),
        ...carrierParams.map((legParams) => price(legParams)),
    ], signal);
    if (signal?.aborted) return null;

    const fundConstructor = deployRunsStartup({
        sdk, params: { CONSTRUCTOR_PARAMS: assemble.CONSTRUCTOR_PARAMS }, sourceCode: params.CODE,
    });
    const dust = resolveDustThreshold(sdk);
    const sum = sumDeployFeeQuotes(
        [deployLastPartQuote({ whole, final, fundConstructor }), ...carriers]
            .map((quote) => applyNativeDustFloor(quote, dust)),
    );
    const total = sum?.multipartFee
        ? { ...sum, payloadBytes: partPayloadBytes(sdk, [...carrierParams, assemble]) } : sum;
    if (deployRefusalKind(total) === 'contract-refused'
        && !await deployLoadLimitIsActive(sdk, {
            gasLimit: assemble.GAS_LIMIT, source, signal, retryMs, payFeeInNativeCoin,
        })) {
        return { ...total, loadLimitSoon: true };
    }
    // Without a start-up price in the answer, an XCHAIN payer is charged the gas
    // that code uses on top of every quoted price.
    return total?.multipartFee && fundConstructor && !whole.constructorFees
        ? { ...total, startupGasExtra: true } : total;
}
