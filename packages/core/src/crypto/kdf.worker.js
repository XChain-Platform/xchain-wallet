// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { argon2id } from '@noble/hashes/argon2';

export function deriveArgon2idRequest(request) {
    const passwordBytes = new TextEncoder().encode(request.password);
    try {
        return argon2id(passwordBytes, new Uint8Array(request.salt), {
            t: request.iterations,
            m: request.memory,
            p: request.parallelism,
            dkLen: request.length,
        });
    } finally {
        passwordBytes.fill(0);
    }
}

const isWorkerScope = typeof globalThis.WorkerGlobalScope === 'function'
    && globalThis instanceof globalThis.WorkerGlobalScope;

if (isWorkerScope) {
    globalThis.addEventListener('message', (event) => {
        try {
            globalThis.postMessage({ type: 'started' });
            const key = deriveArgon2idRequest(event.data);
            const keyBuffer = key.buffer.slice(key.byteOffset, key.byteOffset + key.byteLength);
            key.fill(0);
            globalThis.postMessage({ ok: true, key: keyBuffer }, [keyBuffer]);
        } catch {
            globalThis.postMessage({ ok: false });
        } finally {
            globalThis.close();
        }
    });
}
