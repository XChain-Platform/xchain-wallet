// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const localesDirectory = join(repoRoot, 'packages/core/src/i18n/locales');

async function javascriptFiles(directory, { excludeIndex = false, optional = false } = {}) {
    let entries;
    try {
        entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
        if (optional && error.code === 'ENOENT') return [];
        throw error;
    }

    return entries
        .filter((entry) => (
            entry.isFile()
            && entry.name.endsWith('.js')
            && (!excludeIndex || entry.name !== 'index.js')
        ))
        .map((entry) => join(directory, entry.name))
        .sort();
}

async function importFiles(files) {
    const modules = [];
    for (const file of files) modules.push(await import(pathToFileURL(file).href));
    return modules;
}

async function loadEnglish() {
    const englishDirectory = join(localesDirectory, 'en');
    const namespaceFiles = await javascriptFiles(englishDirectory, { excludeIndex: true });
    const screenFiles = await javascriptFiles(join(englishDirectory, 'screens'), {
        optional: true,
    });
    await importFiles([...namespaceFiles, ...screenFiles]);

    const store = join(repoRoot, 'packages/core/src/i18n/store.js');
    const { DICTIONARIES } = await import(pathToFileURL(store).href);
    return DICTIONARIES.en;
}

async function loadLocale(locale) {
    const directory = join(localesDirectory, locale);
    let files;
    try {
        files = await javascriptFiles(directory, { excludeIndex: true });
    } catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
        throw error;
    }

    const screenFiles = await javascriptFiles(join(directory, 'screens'), {
        optional: true,
    });
    const modules = await importFiles([...files, ...screenFiles]);
    return Object.assign({}, ...modules.map((module) => module.default));
}

function invalid(reason) {
    process.stderr.write(`${reason}\n`);
    process.exitCode = 2;
}

const [, , locale, ...options] = process.argv;
if (!locale) {
    invalid('Missing locale argument. Usage: node tools/i18n/missing-keys.mjs <locale> [--count]');
} else if (!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(locale)) {
    invalid(`Unknown locale: ${locale}`);
} else if (options.some((option) => option !== '--count') || options.length > 1) {
    invalid(`Unknown option: ${options.find((option) => option !== '--count') ?? '--count'}`);
} else {
    const translated = await loadLocale(locale);
    if (translated === null) {
        invalid(`Unknown locale: ${locale}`);
    } else {
        const english = await loadEnglish();
        const missing = Object.keys(english)
            .filter((key) => !Object.hasOwn(translated, key))
            .sort();
        let output = '';
        if (options.includes('--count')) output = `${missing.length}\n`;
        else if (missing.length) output = `${missing.join('\n')}\n`;
        process.stdout.write(output);
    }
}
