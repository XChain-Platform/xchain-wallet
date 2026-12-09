// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function sheetLabels(markdown) {
    const confirmed = markdown.split(/^## Not confirmed in code\s*$/m, 1)[0];
    return [...confirmed.matchAll(/\*\*([^*\n]+)\*\*/g)].map((match) => match[1]);
}

export function catalogStrings(texts) {
    const strings = new Set();
    for (const text of texts) {
        const literals = text.match(/(["'])(?:\\.|(?!\1)[^\\\r\n])*\1/g) ?? [];
        for (const literal of literals) {
            strings.add(literal.slice(1, -1).replace(/\\(["'\\])/g, '$1'));
        }
    }
    return strings;
}

export function missingLabels(markdown, texts) {
    const strings = catalogStrings(texts);
    return sheetLabels(markdown).filter((label) => !strings.has(label));
}

function catalogFiles() {
    const localeRoot = 'packages/core/src/i18n/locales/en';
    const localeFiles = readdirSync(localeRoot, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name));
    const contracts = readdirSync('packages/core/src/watch/contract')
        .filter((name) => /^strings-.*\.json$/.test(name))
        .map((name) => join('packages/core/src/watch/contract', name));
    return [...localeFiles, ...contracts];
}

function main(sheetPath) {
    let markdown;
    try {
        if (!sheetPath) throw new Error('missing sheet');
        markdown = readFileSync(sheetPath, 'utf8');
    } catch {
        process.stderr.write('usage: node tools/watch/sheet-labels.mjs <sheet.md>\n');
        process.exitCode = 2;
        return;
    }

    const missing = missingLabels(
        markdown,
        catalogFiles().map((path) => readFileSync(path, 'utf8')),
    );
    if (missing.length > 0) {
        process.stdout.write(`${missing.map((label) => `missing: ${label}`).join('\n')}\n`);
        process.exitCode = 1;
    } else {
        process.stdout.write(`ok: ${sheetLabels(markdown).length} labels\n`);
    }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv[2]);
}
