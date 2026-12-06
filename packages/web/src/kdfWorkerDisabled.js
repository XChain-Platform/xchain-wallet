// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Worker requests cannot carry an SRI pin. The web Vite config aliases the
// core worker factory here so the public bundle never emits or starts it.
export function createKdfWorker() {
    return null;
}
