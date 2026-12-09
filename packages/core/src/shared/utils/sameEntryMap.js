// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

export function sameEntryMap(prev, next) {
    if (!(prev instanceof Map) || !(next instanceof Map) || prev.size !== next.size) {
        return next;
    }

    for (const [key, value] of next) {
        if (!prev.has(key) || !Object.is(prev.get(key), value)) {
            return next;
        }
    }

    return prev;
}
