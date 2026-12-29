// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The SDK's and the network's answers for XBRIDGE 0 and 3 once a chain takes no
// new transfers to another chain. The installed SDK may not judge this yet, so
// its finding is written out here word for word.

export const CLOSED = 'invalid: XBRIDGE (new cross-chain transfers closed)';

/** The SDK's own finding. `accepted` is the form it takes after a valid network answer. */
export function sdkFinding({ version, targetHeight, commandIndex, accepted = false }) {
    return {
        code: 'VALIDATOR_SEMANTICS',
        severity: accepted ? 'info' : 'error',
        source: 'client',
        overridable: false,
        message: `XBRIDGE v${version} starts a new cross-chain transfer after this chain closed new cross-chain `
            + 'transfers; the indexer rejects this action as invalid: XBRIDGE (new cross-chain transfers closed).',
        data: {
            version: String(version),
            targetHeight,
            ...(Number.isInteger(commandIndex) ? { commandIndex } : {}),
        },
        ...(accepted ? { _downgradedBy: 'dryrun-valid' } : {}),
    };
}

/** The network's answer for one action. */
export const refusedAlone = { supported: true, valid: false, status: CLOSED, error: CLOSED };

/** The network's answer for a batch whose commands got these statuses. */
export function batchAnswer(...statuses) {
    return {
        supported: true,
        valid: true,
        status: 'valid',
        subCommands: statuses.map((status, position) => ({ position, action: 'XBRIDGE', status })),
    };
}
