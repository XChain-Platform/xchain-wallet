// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The encoder's refusals while its coin list is behind, in the two forms the
// SDK raises them: from the coin read (text only) and from the build (typed).

export const NOT_READY = 'utxo-tracker has not reconverged its mempool yet, so an already-spent '
    + 'confirmed output cannot be filtered; refusing to fetch UTXOs';
export const LAGGING = 'utxo-tracker is lagging by 9 blocks; refusing to fetch UTXOs';

function encoderRpcError(text, rpcError) {
    return Object.assign(new Error(`Encoder RPC error: ${text}`), {
        name: 'SDKEncoderError', code: 'ENCODER_RPC_ERROR', details: { rpcError },
    });
}

export function coinReadRefusal(text = NOT_READY) {
    return encoderRpcError(text, { code: -32603, message: text });
}

export function typedRefusal(text, reason) {
    return encoderRpcError(text, { code: -32010, message: text, data: { reason } });
}
