// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Has this address already used up the parts of this source? From the
// chunk-group height on the network makes one contract at most from them, so a
// further publish is stopped before its first part.

import { savedFinalPart } from './deployChunked.js';
import { finalPartOutcome, finalPartUsedParts } from './deployOutcome.js';
import {
    DEPLOY_CHUNK_GROUP_ACTIVATION_HEIGHTS, walletPolicyBlockHeight, walletSignedPolicyScheduledHeight,
} from './protocolActivations.js';
import { explorerFreshScope } from '../sdk/explorerRateLimit.js';

/**
 * The action-detail object out of whichever envelope the explorer route wrapped
 * it in: `{ data: {...} }`, `{ data: [ {...} ] }`, `{ data: { action: {...} } }`
 * or the bare row.
 */
export function unwrapActionDetail(row) {
    let d = row && row.data !== undefined && row.data !== null ? row.data : row;
    if (Array.isArray(d)) d = d[0];
    if (d && typeof d === 'object' && d.action && typeof d.action === 'object'
        && (d.action.action_index !== undefined || d.action.actionIndex !== undefined)) {
        d = d.action;
    }
    return d && typeof d === 'object' ? d : null;
}

/** Whether a saved publish itself says its parts are used up. Start-up code ends a publish only by using them up. */
export function savedPartsAreUsed(row) {
    return row.partsUsed === true || row.failureCode === 'parts-used' || row.failureCode === 'constructor-failed';
}

/** What one saved publish says about its parts: a stop reason, false, or null when it cannot tell. */
async function savedVerdict(row, sdk) {
    if (row.partsUsed === true || row.failureCode === 'parts-used') {
        return row.stage === 'failed' ? row.failureCode : 'parts-used';
    }
    if (row.partsUsed === false) return false;
    if (row.stage === 'failed') {
        // That start-up failure is final only because it used up the parts.
        if (row.failureCode === 'constructor-failed') return row.failureCode;
        return row.failureCode === 'final-part-refused' ? null : false;
    }
    if (row.stage !== 'done') {
        if (!row.deployTxid) return false;
        // A saved reason belongs to a final part that already has its result.
        if (row.failureCode) return null;
        const result = await savedFinalPart({ sdk, record: row });
        if (!result) return 'final-part-open';
        const used = finalPartUsedParts({ ...result, chainId: row.chainId });
        if (used !== true) return used;
        return result.contractActionIndex ? 'parts-used' : finalPartOutcome({ ...result, chainId: row.chainId }).code;
    }
    // Saved without a verdict: the block its contract was made in decides.
    let detail = null;
    try { detail = unwrapActionDetail(await sdk.getAction(String(row.contractActionIndex))); } catch { /* not known */ }
    const used = finalPartUsedParts({
        status: 'valid', contractActionIndex: row.contractActionIndex,
        blockIndex: detail?.block_index ?? detail?.blockIndex, chainId: row.chainId,
    });
    return used === true ? 'parts-used' : used;
}

/**
 * Will the network refuse a second final part when this publish sends its own?
 * Each part takes a later block than the one before. Yes when the height is not known.
 */
async function ruleHoldsForPublish({ sdk, chainId, totalChunks }) {
    const start = walletSignedPolicyScheduledHeight(chainId, DEPLOY_CHUNK_GROUP_ACTIVATION_HEIGHTS);
    if (!(start > 0)) return true;
    const height = await walletPolicyBlockHeight(sdk);
    return height === null || height + (Number(totalChunks) || 0) + 1 >= start;
}

/** The explorer's verdict: true, false, or null when it gives no clear answer. */
async function explorerVerdict({ sdk, chainId, source, codeHash, totalChunks }) {
    try {
        const body = await explorerFreshScope(sdk, () => sdk.getDeployChunkGroup(source, codeHash, { noRetry: true }));
        const reply = [body?.data !== undefined ? body.data : body].flat()[0];
        if (reply?.consumed === true) {
            return typeof reply.rule_active === 'boolean' ? reply.rule_active : ruleHoldsForPublish({ sdk, chainId, totalChunks });
        }
        return reply?.consumed === false ? false : null;
    } catch {
        return null;
    }
}

/**
 * Look for an earlier publish of the same source from the same address that
 * used up the parts, or whose final part has no result yet: in this wallet's
 * saved publishes, then, for a new publish only, on the explorer.
 *
 * @param {{ vault: any, sdk: any, walletId: string, chainId: string, source: string,
 *   codeHash: string, totalChunks?: number, savedId?: string }} args   savedId: the saved publish being finished
 * @returns {Promise<{ code: string|null, unchecked: boolean }>} the stop reason, and
 *   whether nobody could give a clear answer
 */
export async function findUsedParts({ vault, sdk, walletId, chainId, source, codeHash, totalChunks, savedId }) {
    let rows = null;
    try { rows = await vault.pendingDeploys.findBy('walletId', walletId); } catch { /* not known */ }
    const same = (rows || []).filter((row) => row.chainId === chainId
        && row.sourceAddress === source && row.codeHash === codeHash);
    let known = rows !== null;
    for (const row of same) {
        if (row.id === savedId) {
            // The run never goes on with a saved publish that has ended.
            if (row.stage === 'failed') return { code: row.failureCode || 'final-part-refused', unchecked: false };
            continue;
        }
        const verdict = await savedVerdict(row, sdk);
        if (verdict) return { code: verdict, unchecked: false };
        if (verdict === null) known = false;
    }
    if (savedId && (rows === null || same.some((row) => row.id === savedId))) return { code: null, unchecked: !known };
    if (typeof sdk?.getDeployChunkGroup !== 'function') return { code: null, unchecked: true };
    const verdict = await explorerVerdict({ sdk, chainId, source, codeHash, totalChunks });
    return { code: verdict ? 'parts-used' : null, unchecked: verdict === null };
}
