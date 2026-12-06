// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Create one module worker for a single Argon2id request. */
export function createKdfWorker() {
    return new Worker(new URL('./kdf.worker.js', import.meta.url), {
        type: 'module',
        name: 'xchain-kdf',
    });
}
