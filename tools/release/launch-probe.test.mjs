// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import test from 'node:test';

import {
    evaluate,
    macWindowTimeoutMs,
    TRANSLATED_MAC_MIN_TIMEOUT_MS,
    watchForWindow,
} from './launch-probe.mjs';

test('the window verdict accepts a loaded page and refuses a running app with no page', () => {
    const loaded = evaluate({
        exited: false,
        exitCode: null,
        signal: null,
        output: 'booting\n',
        waitedMs: 84000,
        windowLoaded: true,
    });
    assert.equal(loaded.state, 'ok');
    assert.match(loaded.reason, /window loaded/);

    const missing = evaluate({
        exited: false,
        exitCode: null,
        signal: null,
        output: 'booting\n',
        waitedMs: 45000,
        windowLoaded: false,
    });
    assert.equal(missing.state, 'failed');
    assert.match(missing.reason, /NO WINDOW/);
});

test('the injected window watcher requires the page to remain loaded', async () => {
    const waits = [];
    let pageChecks = 0;
    const loaded = await watchForWindow(() => 'booting\n', () => false, {
        hasText: async () => { pageChecks += 1; return true; },
        wait: async (ms) => { waits.push(ms); },
    });

    assert.equal(loaded, true);
    assert.equal(pageChecks, 2, 'a loaded window must still be present on the stability recheck');
    assert.deepEqual(waits, [5000]);
});

test('an exit or crash stops the injected window watcher before it waits', async () => {
    let pageChecks = 0;
    let waits = 0;
    const fake = {
        hasText: async () => { pageChecks += 1; return true; },
        wait: async () => { waits += 1; },
    };

    assert.equal(await watchForWindow(() => '', () => true, fake), false);
    assert.equal(await watchForWindow(
        () => 'Fatal process out of memory: Failed to reserve virtual memory for CodeRange',
        () => false,
        fake,
    ), false);
    assert.equal(pageChecks, 0);
    assert.equal(waits, 0);
});

test('only x64 on arm64 receives the translated Mac window minimum', () => {
    assert.equal(macWindowTimeoutMs({ built: 'x64', hostArch: 'arm64', requestedMs: 45000 }),
        TRANSLATED_MAC_MIN_TIMEOUT_MS);
    assert.equal(macWindowTimeoutMs({ built: 'arm64', hostArch: 'arm64', requestedMs: 45000 }), 45000);
    assert.equal(macWindowTimeoutMs({ built: 'x64', hostArch: 'x64', requestedMs: 45000 }), 45000);
    assert.equal(macWindowTimeoutMs({ built: 'universal', hostArch: 'arm64', requestedMs: 45000 }), 45000);
    assert.equal(macWindowTimeoutMs({ built: 'x64', hostArch: 'arm64', requestedMs: 150000 }), 150000);
});
