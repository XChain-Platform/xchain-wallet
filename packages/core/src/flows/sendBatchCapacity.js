// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { envelopeChainFor } from './envelopeSelection.js';
import { ENVELOPE_MAX_PAYLOAD } from './fileSizeLimits.js';
import { buildSendParams } from './sendLegs.js';
import { MAX_VERIFIABLE_ACTION_BYTES, variadicActionBytes } from './variadicActionSize.js';

// The most legs one SEND may carry. The indexer refuses a wider SEND whole
// (MAX_TOUCHED_KEYS_PER_TX in xchain-indexer protocol_changes/gates_7.js), so
// every carrier stops here however many more legs its bytes would hold.
// Kept as a literal because the Send screens import this module and the SDK
// file that mirrors the cap (MAX_TOUCHED_KEYS_PER_TX, from SDK 1.0.2) loads
// Node built-ins; sendBatchCapacity.test.js holds the two equal once the
// pinned SDK carries it.
export const MAX_SEND_LEGS = 1_000;

const ENVELOPE_ONE_CALL_TYPES = new Set(['p2wpkh', 'p2tr']);
const ENVELOPE_TWO_STEP_TYPES = new Set(['p2pkh', 'p2sh-p2wpkh']);

/**
 * @param {{ chain?: object, signerSupportsEnvelope?: boolean }} args
 * @returns {{ carrier: 'envelope'|'data', maxBytes: number }}
 */
export function sendBatchCapacity({ chain, signerSupportsEnvelope } = {}) {
    if (envelopeChainFor(chain) && signerSupportsEnvelope === true) {
        return { carrier: 'envelope', maxBytes: ENVELOPE_MAX_PAYLOAD };
    }
    return { carrier: 'data', maxBytes: MAX_VERIFIABLE_ACTION_BYTES };
}

export function sendBatchEncoderOptions({ carrier, addressType } = {}) {
    const options = { exactInputs: true };
    if (carrier !== 'envelope') return options;

    const type = String(addressType || 'unknown').toLowerCase();
    if (ENVELOPE_ONE_CALL_TYPES.has(type)) {
        return { ...options, signerSupportsTapscript: true };
    }
    if (ENVELOPE_TWO_STEP_TYPES.has(type)) {
        return { ...options, signerSupportsTapscript: true, twoStepEnvelope: true };
    }
    throw new Error(
        `sendBatchEncoderOptions: address type "${type}" cannot carry a TAPROOT batch`,
    );
}

/**
 * How many leading legs one SEND can carry: the longest prefix within the
 * carrier byte budget, never more than MAX_SEND_LEGS.
 *
 * @param {Array<{ to: string, tick: string, amount: string, memo?: string }>} legs
 * @param {{ maxBytes: number }} capacity
 * @returns {number}
 */
export function legsThatFit(legs, capacity) {
    if (!Array.isArray(legs) || legs.length === 0) return 0;
    const maxBytes = Number(capacity?.maxBytes);
    if (!Number.isFinite(maxBytes) || maxBytes < 0) return 0;

    let low = 0;
    let high = Math.min(legs.length, MAX_SEND_LEGS);
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        const params = buildSendParams(legs.slice(0, middle));
        if (variadicActionBytes('SEND', params) <= maxBytes) low = middle;
        else high = middle - 1;
    }
    return low;
}
