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
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIgnoreReason } from './ignore-reason.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function sourceFiles(root) {
    const files = [];

    function visit(directory) {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            if (directory === root && entry.isDirectory() && entry.name === 'i18n') continue;
            const path = resolve(directory, entry.name);
            if (entry.isDirectory()) visit(path);
            else if (entry.isFile() && /\.jsx?$/.test(entry.name)) files.push(path);
        }
    }

    visit(root);
    return files;
}

export function listTestPinnedIgnores(options = {}) {
    const root = resolve(repoRoot, options.under ?? 'packages/core/src');
    const entries = [];

    for (const file of sourceFiles(root)) {
        const lines = readFileSync(file, 'utf8').split(/\r?\n/);
        lines.forEach((source, index) => {
            const parsed = parseIgnoreReason(source);
            if (!parsed?.testPinned) return;
            entries.push({
                file: relative(repoRoot, file).replaceAll('\\', '/'),
                line: index + 1,
                reason: parsed.reason,
                testPaths: parsed.testPaths,
            });
        });
    }

    return entries.sort((left, right) => (
        left.file.localeCompare(right.file) || left.line - right.line
    ));
}

function parseArguments(argv) {
    const options = { count: false, under: undefined };
    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];
        if (argument === '--count') {
            options.count = true;
            continue;
        }
        if (argument === '--under' && argv[index + 1] && !argv[index + 1].startsWith('--')) {
            options.under = argv[index + 1];
            index += 1;
            continue;
        }
        if (argument === '--under') throw new Error('--under requires a directory');
        throw new Error(`Unknown argument: ${argument}`);
    }
    return options;
}

function main() {
    const options = parseArguments(process.argv.slice(2));
    const entries = listTestPinnedIgnores({ under: options.under });
    if (options.count) {
        process.stdout.write(`${entries.length}\n`);
        return;
    }
    for (const entry of entries) {
        process.stdout.write(`${entry.file}:${entry.line} ${entry.reason}\n`);
    }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main();
    } catch (error) {
        process.stderr.write(`${error.message}\n`);
        process.exitCode = 2;
    }
}
