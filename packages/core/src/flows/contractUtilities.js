// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// contractUtilities: pure-function wrappers over the SDK's contract tools for
// the DEPLOY form's validate / estimate-size / suggest-gas buttons.
// These reach through an sdkRegistry-scoped SDK so the contract
// authoring tools (acorn-based syntax check, UTF-8 byte counting,
// heuristic gas estimation) are versioned alongside the decoder.
//
// Only deploySourceRefusal makes a network call. Acorn is bundled with the SDK.
// They're routed through the messaging layer anyway for consistency
// (the UI never imports an SDK directly; it always goes through the
// vault-owning process for discipline even when no secret is in play).

import { indexerWatermark } from './balances.js';
import { readExportedMeta } from './contractMetaPreflight.js';
import {
    CONTRACT_CALL_GAS_LIMIT,
    contractCallGasLimitAtHeight,
} from './protocolActivations.js';

// Blocks past the indexed tip a deployment is judged at, as the deploy form does.
const DEPLOY_HEIGHT_LOOKAHEAD_BLOCKS = 3;

// SDK findings that mean the network refuses the source at the judged height.
const NETWORK_REFUSAL_RULES = new Set(['allocation-syntax', 'metered-size']);

function isKnownHeight(height) {
    return Number.isSafeInteger(height) && height >= 0;
}

/**
 * Validate contract source: size check + acorn parse + float-literal
 * warnings + reserved-identifier check. Prefer the rich validation result and
 * fall back to the legacy string result for older SDKs.
 *
 * Where the network refuses a source at `targetHeight`, the source is not valid.
 * Below the start block, without a height, or with `ownCoinHeight: false` (the height
 * is another coin's), such a finding is at most a warning and refuses nothing.
 *
 * @param {{ sdkRegistry: any, chainId: string, code: string,
 *   targetHeight?: number, ownCoinHeight?: boolean, gasLimit?: string|number }} params
 * @returns {Promise<{ valid: boolean, error?: string, errors?: object[], warnings?: Array<string|object> }>}
 */
export async function contractValidate({ sdkRegistry, chainId, code, targetHeight, ownCoinHeight, gasLimit }) {
    if (!sdkRegistry) throw new Error('contractValidate: sdkRegistry is required');
    if (!chainId) throw new Error('contractValidate: chainId is required');
    if (typeof code !== 'string') throw new Error('contractValidate: code is required');
    const sdk = sdkRegistry.get(chainId);
    if (typeof sdk.validateContract === 'function') {
        const opts = contractMeterOptions(sdk, targetHeight);
        const mayRefuse = ownCoinHeight !== false;
        if (mayRefuse && opts.allocationMeter === true) opts.enforceAllocationSyntax = true;
        if (mayRefuse && isKnownHeight(targetHeight) && typeof sdk.meteredSizeLimitEnforced === 'function'
            && sdk.meteredSizeLimitEnforced(targetHeight) === true) opts.enforceMeteredSize = true;
        if (typeof gasLimit === 'number' || (typeof gasLimit === 'string' && gasLimit.trim() !== '')) {
            opts.gasLimit = gasLimit;
        }
        return Object.keys(opts).length > 0
            ? sdk.validateContract(code, opts)
            : sdk.validateContract(code);
    }
    return sdk.contracts.validate(code);
}

/**
 * The reason the network would refuse one of a DEPLOY's inline sources in the next
 * blocks, or null when it would not, or when the source or this coin's own height is
 * not known.
 *
 * @param {{ sdkRegistry: any, chainId: string, codeEncodings: unknown[] }} req
 * @returns {Promise<{ rule: string, message: string, form?: string } | null>}
 */
export async function deploySourceRefusal({ sdkRegistry, chainId, codeEncodings }) {
    const sdk = sdkRegistry.get(chainId);
    if (typeof sdk?.validateContract !== 'function') return null;
    const sources = codeEncodings.flatMap((value) => {
        if (value === undefined || value === null) return [];
        // The SDK writes the value as text, so a list of one is a source too.
        try { return [sdk.contracts.decode(String(value))]; } catch { return []; }
    });
    if (sources.length === 0) return null;
    const { watermark, ownCoinHeight } = await indexerWatermark({ sdkRegistry, chainId });
    if (ownCoinHeight === false || !isKnownHeight(watermark)) return null;
    for (const code of sources) {
        const result = await contractValidate({
            sdkRegistry, chainId, code, targetHeight: watermark + DEPLOY_HEIGHT_LOOKAHEAD_BLOCKS,
        });
        const refusal = (result?.errors ?? []).find((entry) => NETWORK_REFUSAL_RULES.has(entry?.rule));
        if (refusal) return refusal;
    }
    return null;
}

/**
 * @param {{ sdkRegistry: any, chainId: string, code: string }} params
 * @returns {Promise<{ bytes: number, withinLimit: boolean }>}
 */
export async function contractCheckCodeSize({ sdkRegistry, chainId, code }) {
    if (!sdkRegistry) throw new Error('contractCheckCodeSize: sdkRegistry is required');
    if (!chainId) throw new Error('contractCheckCodeSize: chainId is required');
    if (typeof code !== 'string') throw new Error('contractCheckCodeSize: code is required');
    const sdk = sdkRegistry.get(chainId);
    return sdk.contracts.checkCodeSize(code);
}

/**
 * Heuristic gas suggestion for a DEPLOY. The SDK's implementation
 * estimates based on source length + complexity hints; users can
 * always override.
 *
 * @param {{ sdkRegistry: any, chainId: string, code: string, targetHeight?: number }} params
 * @returns {Promise<number>}
 */
export async function contractSuggestGasLimit({ sdkRegistry, chainId, code, targetHeight }) {
    if (!sdkRegistry) throw new Error('contractSuggestGasLimit: sdkRegistry is required');
    if (!chainId) throw new Error('contractSuggestGasLimit: chainId is required');
    if (typeof code !== 'string') throw new Error('contractSuggestGasLimit: code is required');
    const sdk = sdkRegistry.get(chainId);
    const opts = contractMeterOptions(sdk, targetHeight);
    const result = Object.keys(opts).length > 0
        ? sdk.contracts.suggestGasLimit(code, opts)
        : sdk.contracts.suggestGasLimit(code);
    const resolved = await result;
    const ceiling = contractCallGasLimitAtHeight(chainId, targetHeight);
    if (ceiling !== CONTRACT_CALL_GAS_LIMIT) return resolved;
    if (typeof resolved === 'number') return Math.min(resolved, ceiling);
    if (!resolved || typeof resolved !== 'object' || !Number.isFinite(Number(resolved.suggested))) return resolved;
    const suggested = Math.min(Number(resolved.suggested), ceiling);
    return suggested === Number(resolved.suggested) ? resolved : { ...resolved, suggested };
}

/**
 * Allocation pricing is only meaningful at a known inclusion height. An SDK
 * without the resolver receives no option even when the form knows the height.
 */
function contractMeterOptions(sdk, targetHeight) {
    if (!Number.isSafeInteger(targetHeight) || targetHeight < 0
        || typeof sdk?.allocationSyntaxEnforced !== 'function') return {};
    return { allocationMeter: sdk.allocationSyntaxEnforced(targetHeight) };
}

/**
 * The contract identity (`meta.name` / `meta.description` / `meta.version`)
 * exported by a source, read statically.
 *
 * This is the deploy form's half of CONTRACT_META_REQUIRED: the form shows what
 * the chain will record instead of asking the user for a label. It is a
 * separate seam from the deploy flows' own preflight because the form asks per
 * keystroke, long before any transaction exists.
 *
 * Answers `null` rather than throwing when the installed SDK predates the
 * check, so the form can show nothing instead of a stale or invented label.
 *
 * @param {{ sdkRegistry: any, chainId: string, code: string }} params
 * @returns {Promise<{ status: 'present' | 'absent' | 'undecidable' } | null>}
 */
export async function contractExportedMeta({ sdkRegistry, chainId, code }) {
    if (!sdkRegistry) throw new Error('contractExportedMeta: sdkRegistry is required');
    if (!chainId) throw new Error('contractExportedMeta: chainId is required');
    if (typeof code !== 'string') throw new Error('contractExportedMeta: code is required');
    return readExportedMeta(sdkRegistry.get(chainId), code);
}
