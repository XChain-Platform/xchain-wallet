// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import { parseIgnoreReason } from './ignore-reason.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreSourceRoot = resolve(repoRoot, 'packages/core/src');
const sharedRoot = resolve(repoRoot, 'packages/core/src/shared');
const visibleKeys = new Set([
    'label',
    'title',
    'placeholder',
    'aria-label',
    'alt',
    'description',
    'message',
]);

function parseArguments(argv) {
    const options = {
        count: false,
        files: null,
        strictTestPins: false,
        under: [],
    };
    for (let index = 0; index < argv.length;) {
        const argument = argv[index];
        if (argument === '--count') {
            options.count = true;
            index += 1;
            continue;
        }
        if (argument === '--strict-test-pins') {
            options.strictTestPins = true;
            index += 1;
            continue;
        }
        if (argument !== '--files' && argument !== '--under') {
            throw new Error(`Unknown argument: ${argument}`);
        }
        const values = [];
        index += 1;
        while (index < argv.length && !argv[index].startsWith('--')) {
            values.push(argv[index]);
            index += 1;
        }
        if (argument === '--files') options.files = values;
        else options.under.push(...values);
    }
    if (options.under.length === 0 && argv.includes('--under')) {
        throw new Error('--under requires at least one directory');
    }
    return options;
}

function javascriptFiles(path) {
    let stats;
    try {
        stats = statSync(path);
    } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
    }
    if (stats.isFile()) return /\.jsx?$/.test(path) ? [path] : [];
    if (!stats.isDirectory()) return [];
    const files = [];
    for (const entry of readdirSync(path, { withFileTypes: true })) {
        const child = resolve(path, entry.name);
        if (entry.isDirectory()) files.push(...javascriptFiles(child));
        else if (entry.isFile() && /\.jsx?$/.test(entry.name)) files.push(child);
    }
    return files;
}

function sourceFiles(options) {
    const roots = options.files?.length
        ? options.files.map((path) => resolve(repoRoot, path))
        : options.under.length
            ? options.under.map((path) => resolve(repoRoot, path))
            : [sharedRoot];
    const limits = options.under.map((path) => resolve(repoRoot, path));
    return [...new Set(roots.flatMap(javascriptFiles))]
        .filter((file) => limits.length === 0 || limits.some((dir) => (
            file === dir || file.startsWith(`${dir}/`)
        )))
        .sort();
}

function staticText(node) {
    if (!node) return null;
    if (node.type === 'StringLiteral') return node.value;
    if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
        return node.quasis[0]?.value.cooked ?? node.quasis[0]?.value.raw ?? '';
    }
    if (node.type === 'JSXExpressionContainer') return staticText(node.expression);
    return null;
}

function jsxName(node) {
    if (node?.type === 'JSXIdentifier') return node.name;
    if (node?.type === 'JSXNamespacedName') {
        return `${node.namespace.name}:${node.name.name}`;
    }
    return null;
}

function propertyName(node) {
    if (!node) return null;
    if (node.computed && node.key.type !== 'StringLiteral') return null;
    if (node.key.type === 'Identifier' || node.key.type === 'StringLiteral') {
        return node.key.name ?? node.key.value;
    }
    return null;
}

function isConsoleCall(node) {
    return node?.type === 'CallExpression'
        && node.callee?.type === 'MemberExpression'
        && !node.callee.computed
        && node.callee.object?.type === 'Identifier'
        && node.callee.object.name === 'console';
}

function normalizeText(text) {
    return text.replace(/\s+/g, ' ').trim();
}

function scanSource(file, source, options) {
    const ast = parse(source, {
        sourceType: 'unambiguous',
        plugins: ['jsx', 'importAttributes'],
    });
    const lines = source.split(/\r?\n/);
    const setters = new Set();
    const findings = [];
    const productSource = file === options.productRoot
        || file.startsWith(`${options.productRoot}/`);

    function ignored(node, ancestors) {
        if (ancestors.some(isConsoleCall)) return true;
        const markerIgnores = (line) => line.includes('i18n-ignore')
            && (!parseIgnoreReason(line)?.testPinned
                || (!productSource && !options.strictTestPins));
        const start = node.loc?.start.line ?? 1;
        const end = node.loc?.end.line ?? start;
        const previousLine = lines[start - 2]?.trim() ?? '';
        const commentPrefixes = ['//', '/*', '*', '{/*'];
        if (markerIgnores(previousLine)
            && commentPrefixes.some((prefix) => previousLine.startsWith(prefix))) {
            return true;
        }
        for (let line = start; line <= end; line += 1) {
            if (markerIgnores(lines[line - 1] ?? '')) return true;
        }
        return false;
    }

    function add(node, text, ancestors) {
        const normalized = normalizeText(text ?? '');
        if (!/[A-Za-z]/.test(normalized)) return;
        if (normalized === 'Developer Mode') return;
        if (ignored(node, ancestors)) return;
        findings.push({
            file: relative(repoRoot, file).replaceAll('\\', '/'),
            line: node.loc?.start.line ?? 1,
            text: normalized,
        });
    }

    function visit(node, ancestors = []) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'VariableDeclarator'
            && node.id?.type === 'ArrayPattern'
            && node.id.elements[1]?.type === 'Identifier'
            && node.init?.type === 'CallExpression'
            && ((node.init.callee.type === 'Identifier' && node.init.callee.name === 'useState')
                || (node.init.callee.type === 'MemberExpression'
                    && !node.init.callee.computed
                    && node.init.callee.property?.name === 'useState'))) {
            setters.add(node.id.elements[1].name);
        }
        const nextAncestors = [...ancestors, node];
        for (const key of Object.keys(node)) {
            if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra') continue;
            const child = node[key];
            if (Array.isArray(child)) child.forEach((item) => visit(item, nextAncestors));
            else if (child && typeof child === 'object') visit(child, nextAncestors);
        }
    }
    visit(ast);

    function collect(node, ancestors = []) {
        if (!node || typeof node !== 'object') return;
        if (node.type === 'JSXText') add(node, node.value, ancestors);
        if (node.type === 'JSXAttribute' && visibleKeys.has(jsxName(node.name))) {
            add(node.value ?? node, staticText(node.value), ancestors);
        }
        if ((node.type === 'ObjectProperty' || node.type === 'ObjectMethod')
            && visibleKeys.has(propertyName(node))) {
            add(node.value ?? node, staticText(node.value), ancestors);
        }
        if (node.type === 'CallExpression'
            && node.callee?.type === 'Identifier'
            && setters.has(node.callee.name)) {
            for (const argument of node.arguments) {
                const text = staticText(argument);
                if (text !== null
                    && /^[a-z][a-zA-Z0-9]*(?:[-_][a-zA-Z0-9]+)*$/.test(text)) continue;
                add(argument, text, ancestors);
            }
        }
        if (node.type === 'NewExpression'
            && node.callee?.type === 'Identifier'
            && node.callee.name === 'Error') {
            for (const argument of node.arguments) add(argument, staticText(argument), ancestors);
        }
        const nextAncestors = [...ancestors, node];
        for (const key of Object.keys(node)) {
            if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra') continue;
            const child = node[key];
            if (Array.isArray(child)) child.forEach((item) => collect(item, nextAncestors));
            else if (child && typeof child === 'object') collect(child, nextAncestors);
        }
    }
    collect(ast);
    return findings.sort((left, right) => left.line - right.line || left.text.localeCompare(right.text));
}

export function findInlineStrings(paths, {
    productRoot = coreSourceRoot,
    strictTestPins = false,
} = {}) {
    return paths.flatMap((file) => scanSource(
        file,
        readFileSync(file, 'utf8'),
        { productRoot, strictTestPins },
    ));
}

function main() {
    const options = parseArguments(process.argv.slice(2));
    const files = sourceFiles(options);
    const findings = findInlineStrings(files, {
        strictTestPins: options.strictTestPins,
    });
    if (options.count) {
        process.stdout.write(`${findings.length}\n`);
        return;
    }
    if (options.files !== null) {
        const counts = new Map(files.map((file) => [file, 0]));
        for (const finding of findings) {
            const file = resolve(repoRoot, finding.file);
            counts.set(file, (counts.get(file) ?? 0) + 1);
        }
        for (const [file, count] of counts) {
            process.stdout.write(`${relative(repoRoot, file).replaceAll('\\', '/')} ${count}\n`);
        }
        return;
    }
    for (const finding of findings) {
        process.stdout.write(`${finding.file}:${finding.line} ${finding.text}\n`);
    }
    process.stdout.write(`Total: ${findings.length}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main();
    } catch (error) {
        process.stderr.write(`${error.message}\n`);
        process.exitCode = 2;
    }
}
