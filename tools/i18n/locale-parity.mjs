// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { parse, TYPE } from '@formatjs/icu-messageformat-parser';

const ARGUMENT_TYPES = new Set([
    TYPE.argument,
    TYPE.number,
    TYPE.date,
    TYPE.time,
    TYPE.select,
    TYPE.plural,
]);

function collectPlaceholderNames(nodes, names) {
    for (const node of nodes) {
        if (ARGUMENT_TYPES.has(node.type)) names.add(node.value);
        if (node.type === TYPE.tag) collectPlaceholderNames(node.children, names);
        if (node.type === TYPE.select || node.type === TYPE.plural) {
            for (const option of Object.values(node.options)) {
                collectPlaceholderNames(option.value, names);
            }
        }
    }
}

export function placeholderNames(message) {
    const names = new Set();
    collectPlaceholderNames(parse(message), names);
    return [...names].sort();
}

export function compareLocale({ english, translated }) {
    const englishKeys = Object.keys(english);
    const translatedKeys = Object.keys(translated);
    const missing = englishKeys.filter((key) => !Object.hasOwn(translated, key)).sort();
    const extra = translatedKeys.filter((key) => !Object.hasOwn(english, key)).sort();
    const placeholderGaps = [];
    const unparsable = [];

    for (const key of [...new Set([...englishKeys, ...translatedKeys])].sort()) {
        let englishNames;
        let translatedNames;
        let parseFailed = false;

        if (Object.hasOwn(english, key)) {
            try {
                englishNames = placeholderNames(english[key]);
            } catch {
                parseFailed = true;
            }
        }
        if (Object.hasOwn(translated, key)) {
            try {
                translatedNames = placeholderNames(translated[key]);
            } catch {
                parseFailed = true;
            }
        }

        if (parseFailed) {
            unparsable.push(key);
            continue;
        }
        if (englishNames && translatedNames) {
            const translatedNameSet = new Set(translatedNames);
            const names = englishNames.filter((name) => !translatedNameSet.has(name));
            if (names.length > 0) placeholderGaps.push({ key, names });
        }
    }

    return { missing, extra, placeholderGaps, unparsable };
}
