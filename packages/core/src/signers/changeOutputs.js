// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

/**
 * The account portion of a wallet path. The last two segments are the
 * external/internal branch and address index for both BIP44 paths and the
 * counterwallet legacy path.
 *
 * @param {unknown} path
 * @returns {string | null}
 */
export function accountPrefix(path) {
    if (typeof path !== 'string' || !path.startsWith('m/')) return null;
    const parts = path.split('/');
    if (parts.length < 4) return null;
    return parts.slice(0, -2).join('/');
}

/**
 * Build transaction-scoped output hints for a hardware signer. An address
 * named by an approved recipient slot is excluded completely, even if the
 * wallet owns it, so a payment to self remains visible as a payment.
 *
 * @param {Object} opts
 * @param {string} opts.psbtHex
 * @param {Array<{ address: string, path: string }>} opts.ownOutputPaths
 * @param {Array<{ inputIndex: number, path?: string }>} opts.signingPaths
 * @param {{ addressed: Array<{ address: string }> } | null | undefined} opts.expectedOutputs
 * @param {(psbtHex: string) => { outputs?: Array<{ address?: string | null }> }} opts.decomposePsbt
 * @returns {Array<{ outputIndex: number, address: string, path: string }>}
 */
export function changeOutputsForPsbt({
    psbtHex, ownOutputPaths, signingPaths, expectedOutputs, decomposePsbt,
}) {
    if (!Array.isArray(expectedOutputs?.addressed)) return [];
    if (!Array.isArray(ownOutputPaths) || ownOutputPaths.length === 0) return [];

    const accountPrefixes = new Set((signingPaths || [])
        .map((entry) => accountPrefix(entry?.path))
        .filter(Boolean));
    if (accountPrefixes.size === 0) return [];

    const recipientAddresses = new Set(expectedOutputs.addressed
        .map((entry) => String(entry?.address || ''))
        .filter(Boolean));
    const outputs = decomposePsbt(psbtHex)?.outputs || [];

    return outputs.flatMap((output, outputIndex) => {
        const address = typeof output?.address === 'string' ? output.address : '';
        if (!address || recipientAddresses.has(address)) return [];
        const matches = ownOutputPaths.filter((entry) => (
            entry?.address === address && accountPrefixes.has(accountPrefix(entry.path))
        ));
        if (matches.length !== 1) return [];
        return [{ outputIndex, address, path: matches[0].path }];
    });
}
