#!/usr/bin/env node
// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Proves the Apple App Store builds carry no betting, and that the other
// builds still do (operator ruling 2026-12-09, App Review 2.5.19).
//
//   node tools/build-reproduce/apple-store-betting.mjs
//       Builds the web shell at `apple-store` (the iPhone and iPad app) and at
//       `store` (Google Play), and the desktop renderer in Mac App Store mode
//       (XCHAIN_BUILD_MAS=1) and in direct-download mode, each into
//       tmp/apple-store-check/<name>, then scans every built file.
//   node tools/build-reproduce/apple-store-betting.mjs --scan <dir>
//       Scans one built directory and prints what it found.
//
// The scan splits every identifier and word (camelCase, snake_case,
// kebab-case) and looks for the betting vocabulary below, case-insensitively,
// in file contents and file names alike. Each hit is traced through the
// build's own source map (built `hidden`, so the shipped code is unchanged)
// to the module it came from:
//
//   - a hit from a listed third-party library is allowed and counted; these
//     are the library's own protocol identifiers and messages, which no build
//     profile can edit (LIBRARY_SOURCES says which and why);
//   - a hit from first-party code fails, with one listed exception: the
//     hidden twin's refusal list names the protocol action it refuses
//     (FIRST_PARTY_ALLOWED);
//   - a hit in a file with no source map, or a position the map cannot
//     trace, or in a file name, fails.
//
// An Apple build passes with zero failing hits and no betting module among
// its sources. A `store` or direct-download build must still carry betting,
// so a swap that leaked into every profile is caught too.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..');

/** The vocabulary. Whole words after identifier splitting, case-insensitive. */
export const BETTING_WORDS = Object.freeze([
    'bet', 'bets', 'betting', 'bettor', 'bettors',
    'wager', 'wagers', 'wagered', 'wagering',
    'parimutuel', 'sportsbook', 'sportsbooks',
    'predict', 'prediction', 'predictions',
]);
const WORD_SET = new Set(BETTING_WORDS);

/**
 * Third-party sources whose hits are allowed, by package path inside
 * node_modules. Each is a library the wallet depends on as published.
 */
export const LIBRARY_SOURCES = Object.freeze([
    Object.freeze({
        match: /\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?@dankest-llc\/xchain-sdk\//,
        why: 'xchain-sdk: the protocol library. Its BET schema tables, limits, '
            + 'fee constants, validators, indexer client paths (/bet_feeds) and '
            + 'decoder ship with every action it supports.',
    }),
    Object.freeze({
        match: /\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(?:@scure\/bip39|bip39)\//,
        why: 'BIP39 English wordlist: "predict" is word 1361 of the standard list.',
    }),
]);

/** First-party hits that are allowed, by source module and exact token. */
export const FIRST_PARTY_ALLOWED = Object.freeze([
    Object.freeze({
        source: 'packages/core/src/shared/bettingProtocol.hidden.js',
        token: 'BET',
        why: 'the refusal list: a build without the surface must name the '
            + 'protocol action it refuses to sign, alone or as a BATCH leg.',
    }),
]);

/** Binary files the scan skips (by extension and a NUL byte). Everything else is read as text. */
const BINARY_EXT = /\.(?:png|jpg|jpeg|gif|webp|ico|icns|woff2?|ttf|otf|mp3|wav|ogg|m4a|wasm|br|gz)$/i;

/**
 * Every betting word in `text`, with its offset.
 * @param {string} text
 * @returns {{ raw: string, index: number }[]}
 */
export function bettingTokens(text) {
    const out = [];
    const re = /[A-Za-z0-9_$-]+/g;
    let m;
    while ((m = re.exec(text))) {
        const raw = m[0];
        const words = raw
            .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
            .split(/[\s_$-]+/)
            .map((w) => w.toLowerCase())
            .filter(Boolean);
        if (words.some((w) => WORD_SET.has(w))) out.push({ raw, index: m.index });
    }
    return out;
}

function listFiles(dir) {
    const out = [];
    (function walk(d) {
        for (const name of readdirSync(d)) {
            const p = join(d, name);
            if (statSync(p).isDirectory()) walk(p);
            else out.push(p);
        }
    })(dir);
    return out.sort();
}

function lineColumnOf(text, index) {
    let line = 1;
    let last = -1;
    for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) {
        line += 1;
        last = i;
    }
    return { line, column: index - last - 1 };
}

async function loadTraceMapping() {
    return import('@jridgewell/trace-mapping');
}

/**
 * Classify one source path (as a source map names it, made absolute).
 * @returns {{ kind: 'library' | 'first-party' | 'unknown', label: string }}
 */
export function classifySource(absSource) {
    const p = String(absSource || '').replace(/\\/g, '/');
    if (!p) return { kind: 'unknown', label: '(unmapped)' };
    for (const lib of LIBRARY_SOURCES) {
        if (lib.match.test(p)) return { kind: 'library', label: lib.why.split(':')[0] };
    }
    if (p.includes('/node_modules/')) return { kind: 'unknown', label: p.slice(p.lastIndexOf('/node_modules/') + 14) };
    return { kind: 'first-party', label: relative(REPO, p).replace(/\\/g, '/') };
}

/**
 * Scan one built directory.
 *
 * @param {string} dir
 * @returns {Promise<{ failing: object[], library: Record<string, number>, allowed: Record<string, number>, minified: Record<string, number>, sources: string[], unscanned: string[] }>}
 */
export async function scanBuild(dir) {
    const { TraceMap, originalPositionFor } = await loadTraceMapping();
    const failing = [];
    const library = {};
    const allowed = {};
    const minified = {};
    const sources = new Set();
    const unscanned = [];
    for (const file of listFiles(dir)) {
        const rel = relative(dir, file).replace(/\\/g, '/');
        for (const hit of bettingTokens(rel)) failing.push({ file: rel, token: hit.raw, where: 'file name' });
        if (file.endsWith('.map')) {
            const map = JSON.parse(readFileSync(file, 'utf8'));
            for (const s of map.sources || []) sources.add(classifySource(resolve(dirname(file), map.sourceRoot || '', s)).label);
            continue;
        }
        const bytes = readFileSync(file);
        if (BINARY_EXT.test(file)) {
            // A binary type must look binary; a text file renamed past the
            // scan is reported rather than skipped.
            if (!bytes.includes(0) && bettingTokens(bytes.toString('latin1')).length > 0) unscanned.push(rel);
            continue;
        }
        const text = bytes.toString('utf8');
        const hits = bettingTokens(text);
        if (hits.length === 0) continue;
        const mapPath = `${file}.map`;
        const traced = existsSync(mapPath) ? new TraceMap(readFileSync(mapPath, 'utf8'), mapPath) : null;
        for (const hit of hits) {
            let source = null;
            if (traced) {
                const pos = originalPositionFor(traced, lineColumnOf(text, hit.index));
                if (pos.source) source = resolve(dirname(mapPath), pos.source.replace(/^file:\/\//, ''));
                // A minifier-generated name that happens to spell a word
                // (`function bet(e)` for tokenInfo's parseMedia): the map
                // names the original identifier, which carries no betting word.
                if (pos.name && pos.name !== hit.raw && bettingTokens(pos.name).length === 0) {
                    minified[hit.raw] = (minified[hit.raw] || 0) + 1;
                    continue;
                }
            }
            const cls = classifySource(source);
            if (cls.kind === 'library') {
                library[cls.label] = (library[cls.label] || 0) + 1;
                continue;
            }
            const exempt = cls.kind === 'first-party'
                && FIRST_PARTY_ALLOWED.find((a) => a.source === cls.label && a.token === hit.raw);
            if (exempt) {
                const key = `${exempt.source} ${exempt.token}`;
                allowed[key] = (allowed[key] || 0) + 1;
                continue;
            }
            failing.push({
                file: rel,
                token: hit.raw,
                where: cls.label,
                context: text.slice(Math.max(0, hit.index - 40), hit.index + 40).replace(/\s+/g, ' '),
            });
        }
    }
    return { failing, library, allowed, minified, sources: [...sources].sort(), unscanned };
}

function sum(record) {
    return Object.values(record).reduce((a, b) => a + b, 0);
}

// One build, run in a child so each profile reads its environment fresh. The
// source maps are `hidden` (no sourceMappingURL comment, so the shipped code
// is byte-for-byte what a release build emits) and carry no source text, so
// the profile's own bundle guards, which read every emitted file, see only
// paths and mappings.
async function buildInChild(cwd, outDir) {
    const { createRequire } = await import('node:module');
    const { pathToFileURL } = await import('node:url');
    const vitePath = createRequire(join(cwd, 'package.json')).resolve('vite');
    const { build } = await import(pathToFileURL(vitePath).href);
    await build({
        configFile: join(cwd, 'vite.config.js'),
        logLevel: 'warn',
        build: {
            outDir,
            emptyOutDir: true,
            sourcemap: 'hidden',
            rollupOptions: { output: { sourcemapExcludeSources: true } },
        },
    });
}

function buildOne({ name, cwd, env }) {
    const outDir = join(REPO, 'tmp', 'apple-store-check', name);
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--build-one', cwd, outDir], {
        cwd,
        env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=6144', ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
    });
    if (result.status !== 0) {
        process.stderr.write(result.stdout.slice(-4000));
        process.stderr.write(result.stderr.slice(-4000));
        throw new Error(`${name}: vite build exited ${result.status}`);
    }
    return outDir;
}

const BUILDS = Object.freeze([
    { name: 'web-apple-store', cwd: join(REPO, 'packages', 'web'), env: { XCHAIN_BUILD_PROFILE: 'apple-store' }, apple: true },
    { name: 'web-store', cwd: join(REPO, 'packages', 'web'), env: { XCHAIN_BUILD_PROFILE: 'store' }, apple: false },
    { name: 'desktop-mas', cwd: join(REPO, 'packages', 'desktop'), env: { XCHAIN_BUILD_MAS: '1' }, apple: true },
    { name: 'desktop-direct', cwd: join(REPO, 'packages', 'desktop'), env: { XCHAIN_BUILD_MAS: '' }, apple: false },
]);

/** A betting route module a source map lists, by file name. */
const BETTING_ROUTE_SOURCE = /\/(?:BetFeedsList|BetFeedDetail|CreateBetFeedForm|OracleConsole|BetMyBetsPanel)\.jsx$/;

function report(name, scan) {
    const routeSources = scan.sources.filter((s) => BETTING_ROUTE_SOURCE.test(`/${s}`));
    console.log(`${name}: failing ${scan.failing.length}, library ${sum(scan.library)}, allowed first-party ${sum(scan.allowed)}, betting route modules ${routeSources.length}, unscanned ${scan.unscanned.length}`);
    for (const [k, v] of Object.entries(scan.library)) console.log(`    library ${v}  ${k}`);
    for (const [k, v] of Object.entries(scan.allowed)) console.log(`    allowed ${v}  ${k}`);
    for (const [k, v] of Object.entries(scan.minified)) console.log(`    minifier name ${v}  ${k}`);
    for (const f of scan.failing.slice(0, 40)) console.log(`    FAIL ${f.file} [${f.token}] from ${f.where}${f.context ? `  :: ${f.context}` : ''}`);
    for (const u of scan.unscanned) console.log(`    UNSCANNED ${u}`);
    return routeSources;
}

async function main(argv) {
    if (argv[0] === '--build-one') {
        await buildInChild(argv[1], argv[2]);
        return 0;
    }
    if (argv[0] === '--scan') {
        const scan = await scanBuild(resolve(argv[1]));
        report(basename(argv[1]), scan);
        return scan.failing.length === 0 ? 0 : 1;
    }
    let ok = true;
    for (const b of BUILDS) {
        const dir = buildOne(b);
        const scan = await scanBuild(dir);
        const routeSources = report(b.name, scan);
        if (b.apple) {
            if (scan.failing.length > 0 || scan.unscanned.length > 0 || routeSources.length > 0) {
                console.log(`${b.name}: FAIL, an Apple build must carry no betting`);
                ok = false;
            }
        } else if (scan.failing.length === 0 || routeSources.length === 0) {
            console.log(`${b.name}: FAIL, this build must still carry betting`);
            ok = false;
        }
    }
    console.log(ok ? 'apple-store betting check: PASS' : 'apple-store betting check: FAIL');
    return ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => {
        console.error(err?.stack || err);
        process.exitCode = 1;
    });
}
