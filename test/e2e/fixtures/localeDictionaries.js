// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFile } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const helper = join(dirname(fileURLToPath(import.meta.url)), 'locale-dictionaries-dump.mjs');
const cache = new Map();

function dump(code) {
    if (!cache.has(code)) {
        cache.set(code, run(process.execPath, [helper, code], {
            maxBuffer: 256 * 1024 * 1024,
        }).then((result) => JSON.parse(typeof result === 'string' ? result : result.stdout)));
    }
    return cache.get(code);
}

export async function loadEnglishDictionary() {
    return { ...(await dump('en')) };
}

export async function loadLocaleDictionary(code) {
    const dictionary = await dump(code);
    return dictionary === null ? null : { ...dictionary };
}
