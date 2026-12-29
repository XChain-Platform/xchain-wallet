// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
    evaluate,
    macWindowTimeoutMs,
    missingOnCleanDesktop,
    namedLibraries,
    neededLibraries,
    probeArtifact,
    TRANSLATED_MAC_MIN_TIMEOUT_MS,
    watchForWindow,
} from './launch-probe.mjs';

/**
 * A minimal AppImage runtime: ELF header, two segments, a dynamic section
 * naming `libraries`, and `text` as the program's own strings. `packed` is
 * put behind it, where the app's files are.
 */
function runtimeNeeding(libraries, { machine = 0xb7, text = [], packed = '' } = {}) {
    const base = 0x400000;
    const strings = Buffer.from(`\0${libraries.map((name) => `${name}\0`).join('')}`);
    const headers = 64 + 2 * 56;
    const entries = [];
    let at = 1;
    for (const name of libraries) {
        entries.push([1, at]);
        at += name.length + 1;
    }
    const dynamicSize = (entries.length + 3) * 16;
    entries.push([5, base + headers + dynamicSize], [10, strings.length], [0, 0]);

    const program = Buffer.from(`\0${text.map((line) => `${line}\0`).join('')}`);
    const file = Buffer.alloc(headers + dynamicSize + strings.length + program.length);
    file.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, 0x41, 0x49, 2]);
    file.writeUInt16LE(machine, 0x12);
    file.writeBigUInt64LE(64n, 0x20);
    file.writeUInt16LE(56, 0x36);
    file.writeUInt16LE(2, 0x38);
    const segment = (index, type, offset, size) => {
        const p = 64 + index * 56;
        file.writeUInt32LE(type, p);
        file.writeBigUInt64LE(BigInt(offset), p + 8);
        file.writeBigUInt64LE(BigInt(base + offset), p + 16);
        file.writeBigUInt64LE(BigInt(size), p + 32);
    };
    segment(0, 1, 0, file.length);
    segment(1, 2, headers, dynamicSize);
    entries.forEach(([tag, value], i) => {
        file.writeBigUInt64LE(BigInt(tag), headers + i * 16);
        file.writeBigUInt64LE(BigInt(value), headers + i * 16 + 8);
    });
    strings.copy(file, headers + dynamicSize);
    program.copy(file, headers + dynamicSize + strings.length);
    return Buffer.concat([file, Buffer.from(packed)]);
}

test('an AppImage runtime is held to the libraries a clean desktop has', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'launch-probe-runtime-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const put = (name, bytes) => {
        writeFileSync(join(dir, name), bytes);
        return join(dir, name);
    };
    const devOnly = put('dev-arm64.AppImage', runtimeNeeding(['libdl.so.2', 'libz.so', 'libc.so.6']));
    const clean = put('clean-arm64.AppImage', runtimeNeeding(['libdl.so.2', 'libz.so.1', 'libc.so.6']));
    const fixed = put('static-arm64.AppImage', runtimeNeeding([]));

    assert.deepEqual(neededLibraries(devOnly), ['libdl.so.2', 'libz.so', 'libc.so.6']);
    assert.deepEqual(missingOnCleanDesktop(devOnly), ['libz.so']);
    assert.deepEqual(missingOnCleanDesktop(clean), []);
    assert.deepEqual(missingOnCleanDesktop(fixed), []);

    // The hosts that cannot launch it: another CPU, and another OS.
    for (const host of [{ platform: 'linux', arch: 'x64' }, { platform: 'darwin', arch: 'arm64' }]) {
        const options = { ...host, session: { can: true } };
        const refused = await probeArtifact(devOnly, options);
        assert.equal(refused.state, 'failed');
        assert.match(refused.reason, /RUNTIME NEEDS libz\.so,/);

        const skipped = await probeArtifact(clean, options);
        assert.equal(skipped.state, 'recorded', 'a sound runtime is still not a launch');
        assert.match(skipped.reason, /^NOT PROBED/);
    }

    const cut = put('cut-arm64.AppImage', runtimeNeeding(['libc.so.6']).subarray(0, 100));
    const unreadable = await probeArtifact(cut, { platform: 'linux', arch: 'x64', session: { can: true } });
    assert.equal(unreadable.state, 'failed');
    assert.match(unreadable.reason, /RUNTIME UNREADABLE: the file ends inside its program headers/);
});

test('a library the runtime opens itself is held to the same list, on both CPUs', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'launch-probe-opened-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const linked = ['libdl.so.2', 'libpthread.so.0', 'libz.so.1', 'libc.so.6'];
    const older = ['libfuse.so.2', 'dlopen(): error loading libfuse.so.2', 'libnotify.so.4', 'libhandle'];
    const newer = ['fuse: dlopen(%s) failed: %s', 'libfusemod_%s.so', 'fusermount3'];
    for (const [name, arch, machine] of [['x86_64', 'x64', 0x3e], ['arm64', 'arm64', 0xb7]]) {
        const put = (tag, bytes) => {
            const path = join(dir, `${tag}-${name}.AppImage`);
            writeFileSync(path, bytes);
            return path;
        };
        // Everything it is linked against is there, so only the opened library can refuse it.
        const old = put('old', runtimeNeeding(linked, { machine, text: older }));
        const fixed = put('new', runtimeNeeding([], { machine, text: newer, packed: '\0libfuse.so.2\0' }));
        const byPath = put('path', runtimeNeeding([], { machine, text: ['/usr/lib/libfuse.so.2'] }));

        assert.deepEqual(neededLibraries(old), linked);
        assert.deepEqual(namedLibraries(old), [...linked, 'libfuse.so.2', 'libnotify.so.4']);
        assert.deepEqual(missingOnCleanDesktop(old), ['libfuse.so.2']);
        assert.deepEqual(missingOnCleanDesktop(byPath), ['libfuse.so.2']);
        assert.deepEqual(missingOnCleanDesktop(fixed), [], 'text and the packed app do not count');

        // Read on every host, whichever CPU the file is for.
        for (const host of [{ platform: 'linux', arch: arch === 'x64' ? 'arm64' : 'x64' }, { platform: 'darwin', arch: 'arm64' }]) {
            const options = { ...host, session: { can: true } };
            const refused = await probeArtifact(old, options);
            assert.equal(refused.state, 'failed');
            assert.match(refused.reason, /RUNTIME NEEDS libfuse\.so\.2,/);
            assert.equal((await probeArtifact(fixed, options)).state, 'recorded');
        }
    }
});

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
