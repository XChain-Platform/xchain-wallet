// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The scanner behind `pnpm test:apple-store` (apple-store-betting.mjs). The
// builds themselves run there; this pins what the scan counts as betting,
// what it lets through, and that it fails shut on what it cannot trace.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
    BETTING_WORDS,
    FIRST_PARTY_ALLOWED,
    LIBRARY_SOURCES,
    bettingTokens,
    classifySource,
    scanBuild,
} from './apple-store-betting.mjs';

test('splits identifiers and matches whole words only', () => {
    const raw = (text) => bettingTokens(text).map((h) => h.raw);
    assert.deepEqual(raw('placeBetAction bet_feeds bet-markets BETTING Wagered PARIMUTUEL'), [
        'placeBetAction', 'bet_feeds', 'bet-markets', 'BETTING', 'Wagered', 'PARIMUTUEL',
    ]);
    assert.deepEqual(raw('Prediction markets'), ['Prediction']);
    // Words that only contain the letters are not hits.
    assert.deepEqual(raw('Alphabet between better betaRelease predictable BETA_BACKUP'), []);
});

test('the vocabulary covers betting, wagering and prediction wording', () => {
    for (const w of ['bet', 'betting', 'wager', 'parimutuel', 'prediction']) {
        assert.ok(BETTING_WORDS.includes(w), w);
    }
});

test('only the listed libraries and the one refusal list are allowed', () => {
    assert.equal(LIBRARY_SOURCES.length, 2);
    assert.deepEqual(FIRST_PARTY_ALLOWED.map((a) => [a.source, a.token]), [
        ['packages/core/src/shared/bettingProtocol.hidden.js', 'BET'],
    ]);
    assert.equal(classifySource('/x/node_modules/.pnpm/@dankest-llc+xchain-sdk@1.0.0/node_modules/@dankest-llc/xchain-sdk/src/a.js').kind, 'library');
    assert.equal(classifySource('/x/node_modules/@scure/bip39/wordlists/english.js').kind, 'library');
    // Any other dependency is not trusted to carry betting words.
    assert.equal(classifySource('/x/node_modules/some-chart-lib/index.js').kind, 'unknown');
    assert.equal(classifySource('').kind, 'unknown');
});

test('a hit with no source map, or in a file name, fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'apple-store-betting-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'index.js'), 'const label="Prediction markets";');
    writeFileSync(join(dir, 'assets', 'BetFeedsList-abc.js'), 'export{};');
    writeFileSync(join(dir, 'assets', 'clean.js'), 'const a="Send";');
    writeFileSync(join(dir, 'README'), 'Place a bet here.');
    const scan = await scanBuild(dir);
    const where = scan.failing.map((f) => `${f.file}:${f.token}`).sort();
    assert.deepEqual(where, [
        'README:bet',
        'assets/BetFeedsList-abc.js:BetFeedsList-abc',
        'assets/index.js:Prediction',
    ]);
});
