// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { UPDATE_HOSTS } from '../../packages/core/src/shared/releaseFeed.js';
import { stagedSha512s } from './pointer-gate.mjs';
import { sweep } from './feed-sweep.mjs';

const SHA512 = 'a'.repeat(128);

function freshFeed() {
    const root = mkdtempSync(join(tmpdir(), 'feed-sweep-security-'));
    for (const dir of ['desktop', 'extension', 'web', 'android', 'RELEASE_HASHES']) {
        mkdirSync(join(root, dir));
    }
    return root;
}

function writeManifest(root, tag = 'v1.2.3') {
    const body = [
        '# XChain Wallet release manifest',
        `# tag: ${tag}`,
        '# dev-mock-gate: enforced',
        '# artifacts: 0',
        '',
    ].join('\n');
    writeFileSync(join(root, 'RELEASE_HASHES', `${tag}.txt`), body);
    writeFileSync(join(root, 'RELEASE_HASHES', `${tag}.txt.asc`), 'signature\n');
}

function pointer(url) {
    return [
        'version: 1.2.3',
        'files:',
        `  - url: ${url}`,
        `    sha512: ${SHA512}`,
        `path: ${url}`,
        `sha512: ${SHA512}`,
        '',
    ].join('\n');
}

test('directory pointer targets become findings instead of exceptions', () => {
    const root = freshFeed();
    writeManifest(root);
    writeFileSync(join(root, 'desktop', 'a-evil.yml'), pointer('.'));

    const result = sweep(root);

    assert.ok(result.findings.some((finding) => finding.code === 'POINTER-DANGLING'));
});

test('pointer targets cannot leave their payload directory', () => {
    const root = freshFeed();
    writeManifest(root);
    writeFileSync(join(root, 'outside.bin'), 'outside bytes');
    writeFileSync(join(root, 'desktop', 'a-evil.yml'), pointer('../outside.bin'));

    const result = sweep(root);
    const finding = result.findings.find((entry) => entry.code === 'POINTER-UNCOVERED'
        && entry.path === 'desktop/a-evil.yml');

    assert.match(finding?.detail || '', /outside desktop\//);
    assert.doesNotMatch(finding?.detail || '', /[0-9a-f]{64}/);
});

test('staged pointer hashing ignores directories', () => {
    const root = mkdtempSync(join(tmpdir(), 'pointer-gate-security-'));
    const hashes = stagedSha512s(root, [{ name: 'stable.yml', text: pointer('.') }]);
    assert.equal(hashes.size, 0);
});

test('release feed reports a listing path outside the compiled pin', () => {
    const root = freshFeed();
    writeManifest(root);
    writeFileSync(join(root, 'releases.json'), JSON.stringify({
        latest: '1.2.3',
        channels: {
            chrome: {
                version: '1.2.3',
                url: `https://${UPDATE_HOSTS.chrome[0]}/detail/attacker-extension-id`,
            },
        },
    }));

    const result = sweep(root);

    assert.ok(result.findings.some((finding) => finding.code === 'FEED-TARGET-UNPINNED'));
});
