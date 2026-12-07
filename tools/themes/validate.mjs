#!/usr/bin/env node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdir, readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import { validateTheme } from '../../packages/core/src/theme/format/validateTheme.js';

async function themeFiles(input) {
    const path = resolve(input);
    const details = await stat(path);
    if (!details.isDirectory()) return [path];
    return (await readdir(path, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
        .map((entry) => resolve(path, entry.name))
        .sort();
}

async function main(inputs) {
    if (inputs.length === 0) throw new Error('usage: validate.mjs <theme.json|directory> [...]');
    let failed = false;
    for (const input of inputs) {
        let files;
        try {
            files = await themeFiles(input);
        } catch (error) {
            failed = true;
            console.error(`${input}: ${error.message}`);
            continue;
        }
        if (files.length === 0) {
            failed = true;
            console.error(`${input}: directory contains no JSON files`);
            continue;
        }
        for (const file of files) {
            const result = validateTheme(await readFile(file, 'utf8'));
            if (result.ok) {
                console.log(`${file}: ok`);
                continue;
            }
            failed = true;
            for (const error of result.errors) console.error(`${file}:${error.path}: ${error.reason}`);
        }
    }
    if (failed) process.exitCode = 1;
}

main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
