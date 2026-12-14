// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Browser-free half of the worker-start probe: the verdict, the Chromium
// switches, the CLI's usage path, and where the workflows run it. The
// browser half runs after a build, where `--self-test` proves it goes red.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { HOST_BLOCK_ARG } from '../../test/e2e/host-block.js';
import {
    REQUIRED_LISTENERS,
    SELF_TEST_CASES,
    chromiumArgs,
    judgeWorkerStart,
} from './check-extension-worker.mjs';

const CHECKER = fileURLToPath(new URL('./check-extension-worker.mjs', import.meta.url));
const repoFile = (path) => readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8');

const healthy = () => ({
    workerUrl: 'chrome-extension://abc/background.js',
    attachedBeforeStart: true,
    exceptions: [],
    listeners: { onMessage: true, onConnect: true, onAlarm: true },
    listenerError: null,
    popup: { connectionState: false, text: 'License Agreement' },
    popupError: null,
});

test('a worker that started cleanly with every listener and a ready popup passes', () => {
    assert.deepEqual(judgeWorkerStart(healthy()), { ok: true, failures: [] });
});

test('a link-time exception fails and is named verbatim', () => {
    const text = 'TypeError: Failed to resolve module specifier "bitcoinjs-lib/src/cjs/bufferutils.cjs". @chrome-extension://abc/background.js:0';
    const verdict = judgeWorkerStart({ ...healthy(), exceptions: [text] });
    assert.equal(verdict.ok, false);
    assert.ok(verdict.failures.some((f) => f.includes('bitcoinjs-lib/src/cjs/bufferutils.cjs')));
});

test('each missing listener fails by its chrome.* name', () => {
    for (const [key, name] of Object.entries(REQUIRED_LISTENERS)) {
        const verdict = judgeWorkerStart({ ...healthy(), listeners: { ...healthy().listeners, [key]: false } });
        assert.deepEqual(verdict.failures, [`${name} has no listener`]);
    }
});

test('unreadable listeners fail rather than pass', () => {
    const verdict = judgeWorkerStart({ ...healthy(), listeners: null, listenerError: 'worker gone' });
    assert.equal(verdict.ok, false);
    assert.match(verdict.failures[0], /listeners could not be read: worker gone/);
});

test('no worker target, or one attached after it started, fails', () => {
    assert.equal(judgeWorkerStart({ ...healthy(), workerUrl: null }).ok, false);
    const late = judgeWorkerStart({ ...healthy(), attachedBeforeStart: false });
    assert.match(late.failures[0], /attached after the worker had started/);
});

test('a popup on the background-connection screen, blank or unreadable fails', () => {
    const stuck = judgeWorkerStart({ ...healthy(), popup: { connectionState: true, text: 'Reconnecting to wallet' } });
    assert.match(stuck.failures[0], /stuck on the background-connection screen: "Reconnecting to wallet"/);
    assert.deepEqual(judgeWorkerStart({ ...healthy(), popup: { connectionState: false, text: '' } }).failures, ['the popup rendered no text']);
    assert.match(judgeWorkerStart({ ...healthy(), popup: null, popupError: 'timed out' }).failures[0], /popup could not be read: timed out/);
});

test('Chromium runs headless, loads over the CDP pipe and resolves no host', () => {
    const args = chromiumArgs({ profileDir: '/tmp/p' });
    assert.ok(args.includes(HOST_BLOCK_ARG), 'every host but loopback fails to resolve');
    assert.ok(args.includes('--headless'));
    assert.ok(args.includes('--use-mock-keychain'), 'no macOS keychain prompt on a headless host');
    assert.ok(args.includes('--password-store=basic'), 'no desktop keyring lookup on a headless host');
    assert.ok(args.includes('--remote-debugging-pipe'));
    assert.ok(args.includes('--enable-unsafe-extension-debugging'), 'Extensions.loadUnpacked needs it');
    assert.ok(args.includes('--user-data-dir=/tmp/p'));
    assert.ok(!args.some((a) => a.startsWith('--load-extension')),
        'loading at launch would start the worker before auto-attach is on');
    assert.ok(!args.some((a) => a.startsWith('--remote-debugging-port')));
});

test('the self-test plants a dead worker and a listener gap that must go red', () => {
    const red = SELF_TEST_CASES.filter((c) => c.expect === 'red').map((c) => c.name);
    assert.deepEqual(red, ['dead-link', 'missing-listeners']);
    assert.ok(SELF_TEST_CASES.some((c) => c.expect === 'green'));
});

test('the CLI refuses to run without an input', () => {
    const result = spawnSync(process.execPath, [CHECKER], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /usage: check-extension-worker\.mjs/);
});

/** Index of `needle` in `text`, asserted present. */
function at(text, needle, where) {
    const i = text.indexOf(needle);
    assert.notEqual(i, -1, `${where} runs ${needle}`);
    return i;
}

test('release.yml probes the built extension after the build and before the zip', () => {
    const yml = repoFile('.github/workflows/release.yml');
    const build = at(yml, 'pnpm -C packages/extension build', 'release.yml');
    const smoke = at(yml, 'node --import ./test/smoke/_english-source.mjs test/smoke/audits/sdk-wiring.smoke.js', 'release.yml');
    const self = at(yml, 'node tools/build-reproduce/check-extension-worker.mjs --self-test', 'release.yml');
    const probe = at(yml, 'node tools/build-reproduce/check-extension-worker.mjs packages/extension/dist', 'release.yml');
    const zip = at(yml, 'xchain-wallet-extension-${V}.zip', 'release.yml');
    assert.ok(build < smoke && smoke < self && self < probe && probe < zip,
        'build, then the sdk-wiring artifact half, then the probe, then the zip');
    assert.ok(yml.slice(build, probe).includes('XCHAIN_REQUIRE_EXTENSION_DIST: "1"'));
});

test('ci.yml and its local twin probe the extension after building it', () => {
    const ci = repoFile('.github/workflows/ci.yml');
    const build = at(ci, 'run: pnpm -r --if-present build', 'ci.yml');
    assert.ok(at(ci, 'node tools/build-reproduce/check-extension-worker.mjs packages/extension/dist', 'ci.yml') > build);
    const twin = repoFile('tools/ci-full.sh');
    const twinBuild = at(twin, 'pnpm -r --if-present build', 'tools/ci-full.sh');
    assert.ok(at(twin, 'node tools/build-reproduce/check-extension-worker.mjs packages/extension/dist', 'tools/ci-full.sh') > twinBuild);
    assert.ok(at(twin, 'node tools/build-reproduce/check-extension-worker.mjs --self-test', 'tools/ci-full.sh') > twinBuild);
});
