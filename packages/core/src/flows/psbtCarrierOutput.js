// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readSignedActions } from '../site_request/signedActionFields.js';

const BARE_ONE_OF_THREE = /^51(?:21(?:02|03)[0-9a-f]{64}){3}53ae$/;

/**
 * Recognize the exact bare 1-of-3 script shape used by XChain MULTISIGN data.
 * The decoded carrier still gates whether the UI may call it XChain data.
 *
 * @param {{ address?: string|null, scriptPubKeyHex?: string|null }} output
 * @returns {boolean}
 */
export function isBareOneOfThreeMultisigOutput(output) {
    if (output?.address) return false;
    const script = typeof output?.scriptPubKeyHex === 'string'
        ? output.scriptPubKeyHex.toLowerCase()
        : '';
    return BARE_ONE_OF_THREE.test(script);
}

// One data output holds 60 bytes of the action beside its marker
// (xchain-encoder payload_encodings.js).
const DATA_OUTPUT_BYTES = 60;

// The size of one value as a script writes it, its length bytes included.
function pushedSize(length) {
    if (length <= 75) return length + 1;
    return length + (length <= 255 ? 2 : 3);
}

/**
 * How many 1-of-3 data outputs an action takes: its text, and for a FILE the
 * content that follows it.
 *
 * @param {{ actionString?: string, pushes?: Uint8Array[] }} decoded  the action as the SDK decodes it from the transaction
 * @returns {number|null}  null when the text cannot be read
 */
export function dataOutputsNeeded({ actionString, pushes } = {}) {
    if (typeof actionString !== 'string' || actionString === '') return null;
    const text = new TextEncoder().encode(actionString).length;
    const hasContent = readSignedActions(actionString).actions.some(({ action }) => action === 'FILE');
    const content = hasContent && Array.isArray(pushes) ? pushes[1]?.length || 0 : 0;
    return Math.ceil((pushedSize(text) + (content > 0 ? pushedSize(content) : 0)) / DATA_OUTPUT_BYTES);
}

/**
 * Label only a decoder-confirmed MULTISIGN carrier as XChain data.
 *
 * @param {object} output
 * @param {{ carrier?: string|null }|null} decodedAction
 * @returns {boolean}
 */
export function isXChainDataOutput(output, decodedAction) {
    return decodedAction?.carrier === 'MULTISIGN'
        && isBareOneOfThreeMultisigOutput(output);
}
