// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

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
