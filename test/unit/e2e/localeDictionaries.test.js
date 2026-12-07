// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
    loadEnglishDictionary,
    loadLocaleDictionary,
} from '../../e2e/fixtures/localeDictionaries.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const localesDirectory = join(repoRoot, 'packages/core/src/i18n/locales');
const localeCodes = ['es', 'zh-CN', 'ja', 'ko', 'ru', 'pt-BR', 'ar'];

async function screenModules(code) {
    const directory = join(localesDirectory, code, 'screens');
    let entries;
    try {
        entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
    }

    const files = entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
        .map((entry) => join(directory, entry.name))
        .sort();
    const modules = [];
    for (const file of files) modules.push(await import(pathToFileURL(file).href));
    return modules;
}

describe('locale dictionary fixtures', () => {
    it('loads the English namespaces and screen dictionaries', async () => {
        const english = await loadEnglishDictionary();

        expect(english['common.back']).toBe('Back');
        expect(Object.keys(english).some((key) => key.startsWith('screen.CreateWallet.'))).toBe(true);
    });

    it.each(localeCodes)('loads the complete %s dictionary', async (code) => {
        const dictionary = await loadLocaleDictionary(code);
        const commonFile = join(localesDirectory, code, 'common.js');
        const common = (await import(pathToFileURL(commonFile).href)).default;

        expect(dictionary['common.back']).toBe(common['common.back']);
        for (const module of await screenModules(code)) {
            for (const key of Object.keys(module.default)) {
                expect(Object.hasOwn(dictionary, key)).toBe(true);
            }
        }
    });

    it('returns null for an unknown locale', async () => {
        await expect(loadLocaleDictionary('xx')).resolves.toBeNull();
    });

    it('returns independent locale dictionaries', async () => {
        const first = await loadLocaleDictionary('es');
        const second = await loadLocaleDictionary('es');
        const commonFile = join(localesDirectory, 'es', 'common.js');
        const common = (await import(pathToFileURL(commonFile).href)).default;

        first['common.back'] = 'changed';

        expect(first).not.toBe(second);
        expect(second['common.back']).toBe(common['common.back']);
        expect(common['common.back']).not.toBe('changed');
    });
});
