// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// deployOutcome: why a multipart publish stopped, and whether sending its final
// part again could still create the contract.

import { DEPLOY_CHUNK_GROUP_ACTIVATION_HEIGHTS, walletSignedPolicyScheduledHeight } from './protocolActivations.js';

/** Reasons that end a saved publish: no resend can create the contract. */
export const FINAL_DEPLOY_STOPS = Object.freeze([
    'contract-refused', 'contract-too-large', 'constructor-failed', 'final-part-refused', 'parts-used',
]);

/** Reasons that leave a saved publish open to Resume. */
export const PAUSED_DEPLOY_STOPS = Object.freeze([
    'contract-refused-soon', 'fee-not-checked', 'fee-over-limit',
    'xchain-short', 'coin-fee-refused', 'source-asleep', 'start-up-failed', 'final-part-retry', 'already-running',
    'final-part-open',
]);

/** A publish that stopped for a reason the screens have words for, named by `code`. */
export class DeployStoppedError extends Error {
    constructor(code, detail) {
        super(`The publish stopped: ${code}.`);
        this.name = 'DeployStoppedError';
        this.code = code;
        this.detail = detail ? String(detail) : null;
    }
}

const FEE_NOT_PAID = /\binsufficient fee\b|\bnative coin fee\b|\bfee output\b|\boracle price\b/i;
// Its own words can follow, and they can name any other refusal.
const STARTUP_FAILED = /^(?:failed|reverted|out_of_resource)$|^(?:invalid:\s*)?constructor (?:failed|state write failed)\b/i;
// The parts themselves are wrong, or an earlier final part already used them.
const PARTS_UNUSABLE = /\bCODE_HASH \((?:chunk group consumed|assembly mismatch|base64 decode failed|chunk count out of range|format)\)/i;
// Judged on the source and the saved fields alone, so a resend is refused every time.
const SOURCE_REFUSED = /\bCODE_ENCODING \(|\bCONTRACT_MANIFEST \((?!manifest read failed)|\b(?:VERSION|GAS_LIMIT|COOLDOWN_BLOCKS) \(|\bSLASH_DESTINATION \((?!unresolvable)/i;
// Judged before the network marks the parts as used.
const KEEPS_PARTS = /\b(?:VERSION|GAS_LIMIT|COOLDOWN_BLOCKS|SLASH_DESTINATION|CODE_HASH|CODE_PART) \(|\bCODE_ENCODING \(exceeds max size\)|\binsufficient funds\b/i;
const USES_PARTS = /\bSOURCE \(sleeping\)|\bBLOCK_LIMIT\b|\bCONTRACT_MANIFEST \(manifest read failed\)/i;

/** Whether a block is at or past the chunk-group height, or null when either is unknown. */
export function groupRuleApplies({ blockIndex, chainId }) {
    const start = walletSignedPolicyScheduledHeight(chainId, DEPLOY_CHUNK_GROUP_ACTIVATION_HEIGHTS);
    if (!Number.isFinite(start) || blockIndex === null || blockIndex === undefined || blockIndex === '') return null;
    return Number.isFinite(Number(blockIndex)) ? Number(blockIndex) >= Number(start) : null;
}

/**
 * Did this final part use up its parts, so that no later final part from the
 * same address and code can create a contract? Null when that is not known.
 *
 * @param {{ status: string|null, contractActionIndex?: string|null, blockIndex?: number|string|null, chainId: string }} args
 * @returns {boolean|null}
 */
export function finalPartUsedParts({ status, contractActionIndex, blockIndex, chainId }) {
    const text = String(status || '').trim();
    const created = contractActionIndex !== null && contractActionIndex !== undefined;
    if (!created && !STARTUP_FAILED.test(text)) {
        if (PARTS_UNUSABLE.test(text)) return true;
        if (KEEPS_PARTS.test(text) || FEE_NOT_PAID.test(text)) return false;
        if (!SOURCE_REFUSED.test(text) && !USES_PARTS.test(text)) return null;
    }
    return groupRuleApplies({ blockIndex, chainId });
}

/**
 * Judge a final part that created no contract.
 *
 * A final part whose fee was accepted uses up its parts from the chunk-group
 * height on, whatever its result, and a second final part is then refused. A
 * part refused over its fee never does, and nothing did before that height. A
 * block that cannot be read keeps the publish open.
 *
 * @param {{ status: string|null, blockIndex?: number|string|null, chainId: string }} args
 * @returns {{ code: string, final: boolean }}
 */
export function finalPartOutcome({ status, blockIndex, chainId }) {
    const text = String(status || '').trim();
    const partsUsed = groupRuleApplies({ blockIndex, chainId }) === true;
    if (STARTUP_FAILED.test(text)) {
        return partsUsed ? { code: 'constructor-failed', final: true } : { code: 'start-up-failed', final: false };
    }
    if (/contract needs more than \d+ gas to load/i.test(text)) return { code: 'contract-refused', final: true };
    if (/\bCODE_(?:ENCODING|PART) \(exceeds max size\)/i.test(text)) return { code: 'contract-too-large', final: true };
    if (PARTS_UNUSABLE.test(text) || SOURCE_REFUSED.test(text)) return { code: 'final-part-refused', final: true };
    if (/\binsufficient funds\b/i.test(text)) return { code: 'xchain-short', final: false };
    if (FEE_NOT_PAID.test(text)) return { code: 'coin-fee-refused', final: false };
    if (USES_PARTS.test(text) && partsUsed) return { code: 'final-part-refused', final: true };
    if (/\bSOURCE \(sleeping\)/i.test(text)) return { code: 'source-asleep', final: false };
    return { code: 'final-part-retry', final: false };
}
