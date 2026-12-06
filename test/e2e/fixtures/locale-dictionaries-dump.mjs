// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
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

async function dumpEnglish() {
    const englishDirectory = join(localesDirectory, 'en');
    const namespaceFiles = await javascriptFiles(englishDirectory, { excludeIndex: true });
    const screenFiles = await javascriptFiles(join(englishDirectory, 'screens'), {
        optional: true,
    });
    await importFiles([...namespaceFiles, ...screenFiles]);

    const store = join(repoRoot, 'packages/core/src/i18n/store.js');
    const { DICTIONARIES } = await import(pathToFileURL(store).href);
    return { ...DICTIONARIES.en };
}

async function dumpLocale(code) {
    const directory = join(localesDirectory, code);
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

const code = process.argv[2];
const dictionary = code === 'en' ? await dumpEnglish() : await dumpLocale(code);
process.stdout.write(JSON.stringify(dictionary));
