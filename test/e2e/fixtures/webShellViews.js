// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

export function webShellViews(sources) {
    const views = new Set();

    for (const source of sources) {
        for (const match of source.matchAll(/unlockedView\s*===\s*(['"])([^'"]+)\1/g)) {
            views.add(match[2]);
        }
        if (/unlockedView\s*!==\s*(['"])home\1/.test(source)) views.add('home');
    }

    return [...views].sort();
}
