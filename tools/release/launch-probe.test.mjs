// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
    appOutputTail,
    evaluate,
    launchAndWatch,
    macLaunchPlan,
    macWindowTimeoutMs,
    missingOnCleanDesktop,
    namedLibraries,
    neededLibraries,
    probeArtifact,
    run,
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

test('the verdict says when the window came, and how far a start without one got', () => {
    const alive = { exited: false, exitCode: null, signal: null, output: '', waitedMs: 12200 };
    assert.equal(evaluate({ ...alive, windowLoaded: true, windowMs: 7200 }).reason,
        'window loaded after 7.2s and still running after 12.2s');
    assert.match(evaluate({ ...alive, windowLoaded: false, startup: ['debugging port open at 1.2s'] }).reason,
        /^NO WINDOW: .* \(debugging port open at 1\.2s\)$/);
    assert.match(evaluate({ ...alive, windowLoaded: false, startup: [] }).reason, /\(its debugging port never opened\)$/);
});

test('an x64 app is translated only where nothing asked for a native launch', () => {
    const plan = (built, hostArch, rest) => macLaunchPlan({ built, hostArch, rosetta: () => true, ...rest });
    assert.deepEqual(plan('x64', 'arm64'), { launch: true, translated: true });
    assert.deepEqual(plan('x64', 'x64', { nativeOnly: true }), { launch: true, translated: false, nativeArch: 'x64' });
    assert.deepEqual(plan('arm64', 'arm64', { nativeOnly: true }), { launch: true, translated: false, nativeArch: 'arm64' });
    assert.equal(plan('universal', 'x64').nativeArch, 'x64');
    assert.equal(plan(null, 'x64').nativeArch, undefined, 'a file that names no CPU proves none');

    const left = plan('x64', 'arm64', { nativeOnly: true });
    assert.equal(left.launch, false);
    assert.equal(left.blocked, false);
    assert.match(left.reason, /^NOT PROBED: built for x64 .* Intel Mac/);

    assert.equal(plan('x64', 'arm64', { rosetta: () => false }).blocked, true, 'a missing Rosetta 2 still refuses');
    assert.equal(plan('arm64', 'x64').blocked, false);
});

test('--require-native passes only on an untranslated launch of that CPU\'s app', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'launch-probe-native-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'app-x64-mac.zip'), '');
    const ok = { file: 'app-x64-mac.zip', class: 'mac-app-zip', state: 'ok', reason: 'window loaded' };
    const status = (result, rest) => run(dir, {
        requireNative: 'x64', translatedHost: () => false, probe: async () => ({ ...ok, ...result }), ...rest,
    });

    assert.equal(await status({ nativeArch: 'x64' }), 0);
    assert.equal(await status({ nativeArch: 'arm64' }), 1, 'the other CPU was launched');
    assert.equal(await status({}), 1, 'a translated launch names no native CPU');
    assert.equal(await status({ state: 'recorded' }), 1, 'nothing was launched');
    assert.equal(await status({ state: 'failed', nativeArch: 'x64' }), 1);
    assert.equal(await status({ nativeArch: 'x64' }, { translatedHost: () => true }), 1, 'the probe itself is translated');
    assert.equal(await status({}, { requireNative: undefined }), 0, 'nothing changes for a caller that does not ask');

    const asked = [];
    await status({ nativeArch: 'x64' }, { probe: async (path, options) => { asked.push(options.nativeOnly); return { ...ok, nativeArch: 'x64' }; } });
    await status({}, { requireNative: undefined, probe: async (path, options) => { asked.push(options.nativeOnly); return ok; } });
    assert.deepEqual(asked, [true, false]);
});

test('the echoed app output is short, marked, and free of the environment', () => {
    const env = { SIGNING_PASSWORD: 'hunter2-hunter2', KEY_PEM: 'first-key-line\nsecond-key-line', SHORT: 'a' };
    const lines = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`);
    const tail = appOutputTail([...lines, '::error::x', 'pw=hunter2-hunter2', 'k second-key-line', '\u001b[31mred\u001b[0m', ''].join('\n'), { env });

    assert.doesNotMatch(tail, /hunter2|second-key-line|\u001b/);
    assert.match(tail, /pw=\[SIGNING_PASSWORD\]/);
    assert.match(tail, /k \[KEY_PEM\]/);
    assert.match(tail, /app\| red\n/);
    assert.match(tail, /line 60\n/);
    assert.doesNotMatch(tail, /line 1\n/);
    assert.ok(tail.trimEnd().split('\n').every((line) => line.startsWith('  app| ')),
        'an unmarked line could be read as a command of the CI runner or as a verdict of this tool');
    assert.match(appOutputTail('', { env }), /printed nothing/);
});

test('a value is masked although a colour code or a line break splits it', () => {
    const env = { SIGNING_PASSWORD: 'hunter2-hunter2', KEY_PEM: 'first-key-line\nsecond-key-line', PASSPHRASE: 'plum tree river' };
    for (const split of [
        'hunter2\u001b[31m-hunter2', 'hunter2\u001b[38:2::9:9:9m-hunter2', 'hunter2\u009b1m-hunter2',
        'hunter2\u001b]0;title\u0007-hunter2', 'hunter2\u001b(B-hunter2', 'hunter2\u0000-hunter2', 'hunter2\u200b-hunter2',
        'hunter2\n-hunter2', 'hunter2-hun\r\n    ter2',
    ]) {
        assert.equal(appOutputTail(`pw=${split} end\n`, { env }), '  app| pw=[SIGNING_PASSWORD] end\n', JSON.stringify(split));
    }
    assert.equal(appOutputTail('k first-key-\nline', { env }), '  app| k [KEY_PEM]\n');
    assert.equal(appOutputTail('plum tree\nriver', { env }), '  app| [PASSPHRASE]\n');
    assert.equal(appOutputTail('a abcdefghi z', { env: { ONE: 'abcdef', TWO: 'defghi' } }), '  app| a [ONE] z\n',
        'values that overlap are hidden together');

    // The line limit falls inside the value.
    const across = appOutputTail(['hunter2-', 'hunter2', ...Array.from({ length: 39 }, (_, i) => `line ${i + 1}`)].join('\n'), { env });
    assert.doesNotMatch(across, /hunter2/);

    const named = { FIRST_TOKEN: 'abcdef', SECOND_TOKEN: 'FIRST_TOKEN' };
    assert.equal(appOutputTail('x=abcdef', { env: named }), '  app| x=[[SECOND_TOKEN]]\n', 'a name that is a value is hidden too');
    assert.equal(appOutputTail('x=abcdef', { env: { ...named, OTHER: 'SECOND_TOKEN' } }), '  app| (a line was left out here)\n',
        'the masked text is checked once more');
});

test('an unfinished escape code in front of a value does not leave its rest visible', () => {
    const env = { SIGNING_PASSWORD: 'hunter2-hunter2', CODE: '12;5 kPq-zRt8vN' };
    for (const start of ['\u001b', '\u001b[', '\u001b(', '\u009b', '\u001b[3', '\u001b[31;']) {
        for (const inside of ['', '\u0000', '\u200b', '\u001b[0m', '\u001b(B', '\n']) {
            const tail = appOutputTail(`a ${start}hun${inside}ter2-hunter2 b\nc ${start}12;5 kPq${inside}-zRt8vN d\n`, { env });
            assert.doesNotMatch(tail, /ter2|kPq|zRt8vN/, JSON.stringify([start, inside, tail]));
        }
    }
    assert.equal(appOutputTail('see unter2-hunter2 here', { env }), '  app| see unter2-hunter2 here\n',
        'text without an escape code is compared with whole values only');
});

test('a value that starts with another value is hidden whole although an escape code splits it', () => {
    const env = { ACCOUNT: 'builder', LOGIN: 'builder:hunter2-hunter2', KEY_PEM: 'first-key-line\nsecond-key-line\nabc=' };
    assert.equal(appOutputTail('as builder:hunter2\u001b[31m-hunter2 now', { env }), '  app| as [LOGIN] now\n');
    assert.equal(appOutputTail('first-key-line\nsecond-key-line\n\u001b[0mabc= end', { env }), '  app| [KEY_PEM] end\n');
});

test('a value counts from six characters without its spaces', () => {
    const env = { SPACED: 'a          b', LONGER: 'ab cd ef' };
    assert.equal(appOutputTail('a cab at abcdef', { env }), '  app| a cab at [LONGER]\n');
});

test('the mark of a cut works although a value repeats a word of it', () => {
    const output = 'first\npart-of-a-\n(the middle of the output was dropped here)\n-value\nlast\n';
    const tail = appOutputTail(output, { env: { KIND: 'output', TOKEN: 'part-of-a-long-value' } });
    assert.doesNotMatch(tail, /part-of-a|-value/);
    assert.match(tail, /app\| first\n[^]*app\| last\n$/);
});

test('the last line of a long output is found at once', () => {
    const started = performance.now();
    const { reason } = evaluate({ exited: true, exitCode: 1, signal: null, output: `${'var a=1;'.repeat(16000)}\nError: boom\n\n`, waitedMs: 100 });
    assert.match(reason, /last output: Error: boom$/);
    assert.ok(performance.now() - started < 2000);
});

test('the reason of a failed launch is masked like the output below it', (t) => {
    process.env.LAUNCH_PROBE_TEST_VALUE = 'hunter2-hunter2';
    t.after(() => { delete process.env.LAUNCH_PROBE_TEST_VALUE; });
    const reason = (output) => evaluate({ exited: true, exitCode: 1, signal: null, output, waitedMs: 100 }).reason;
    assert.match(reason('pw=hunter2\u001b[31m-hunter2\n'), /last output: pw=\[LAUNCH_PROBE_TEST_VALUE\]$/);
    assert.match(reason('Cannot find module hunter2\n-hunter2\nbye\n'), /: Cannot find module \[LAUNCH_PROBE_TEST_VALUE\]$/);
    assert.match(reason('see ##[error]x\n'), /last output: see ## \[error\]x$/);
});

test('no output of the app is a command of the CI runner', () => {
    // The two forms the runner accepts: :: at the start of a line, ##[ anywhere in it.
    const isCommand = (line) => line.trimStart().startsWith('::') || line.includes('##[');
    const printed = ['::error::x', '  ::add-mask::x', '##[error]x', 'text ##[group]x', '###[error]x',
        '#\u001b[1m#[error]x', '##\u200b[error]x', '##abcdef]x', 'a\r::error::x'];
    const lines = appOutputTail(printed.join('\n'), { env: { error: 'abcdef' } }).trimEnd().split('\n');
    assert.equal(lines.length, printed.length + 1);
    assert.deepEqual(lines.filter(isCommand), []);
    assert.equal(lines[3], '  app| text ## [group]x', 'the text stays readable');
});

test('the lines next to a cut in a very long output are left out', { skip: process.platform === 'win32' }, async () => {
    // The cut falls inside the long run of one character on both sides.
    const seen = await launchAndWatch('/bin/sh', ['-c', "echo first; head -c 140000 /dev/zero | tr '\\0' x; echo; echo last"], { timeoutMs: 20000 });
    assert.ok(seen.output.length < 140000);
    assert.equal(appOutputTail(seen.output, { env: {} }), '  app| first\n  app| (the middle of the output was dropped here)\n  app| last\n');
});

test('a failed launch reports its own output and a passed one does not', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'launch-probe-output-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, 'app-arm64-mac.zip'), '');
    const written = [];
    const write = t.mock.method(process.stdout, 'write', (text) => { written.push(String(text)); return true; });
    const shown = async (state) => {
        written.length = 0;
        await run(dir, { probe: async () => ({ file: 'app', class: 'mac-app-zip', state, reason: 'r', output: 'cannot reach the display\n' }) });
        return written.join('');
    };
    t.mock.method(process.stderr, 'write', () => true);
    const failed = await shown('failed');
    const passed = await shown('ok');
    write.mock.restore();
    assert.match(failed, /^ {2}app\| cannot reach the display$/m);
    assert.doesNotMatch(passed, /app\|/);
});

test('a start that never shows a window says so and keeps what the app printed', { skip: process.platform === 'win32' }, async () => {
    const seen = await launchAndWatch('/bin/sh', ['-c', 'echo starting; sleep 30'], { timeoutMs: 1500, requireWindow: true });
    assert.equal(seen.windowLoaded, false);
    assert.equal(seen.windowMs, undefined);
    assert.deepEqual(seen.startup, []);
    assert.match(seen.output, /starting/);
});

test('a page that draws late is timed from the launch to its first text', { skip: process.platform === 'win32' }, async (t) => {
    // Stands in for the app's debugging port: one page, which has text after a second.
    const opened = Date.now();
    const server = createServer((req, res) => res.end(JSON.stringify([
        { type: 'page', url: 'app://-/index.html', webSocketDebuggerUrl: `ws://127.0.0.1:${server.address().port}/page` },
    ])));
    server.on('upgrade', (req, socket) => {
        const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
        socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
        socket.on('error', () => {});
        socket.once('data', () => {
            const answer = JSON.stringify({ id: 1, result: { result: { value: Date.now() - opened > 1000 } } });
            socket.write(Buffer.concat([Buffer.from([0x81, answer.length]), Buffer.from(answer)]));
            socket.once('data', () => socket.end());
        });
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    t.after(() => { server.closeAllConnections(); server.close(); });

    const seen = await launchAndWatch('/bin/sh', ['-c', `echo "DevTools listening on ws://127.0.0.1:${server.address().port}/x"; sleep 60`],
        { timeoutMs: 30000, requireWindow: true });
    assert.equal(seen.windowLoaded, true);
    assert.ok(seen.windowMs >= 900 && seen.windowMs <= seen.waitedMs - 4900, `${seen.windowMs} of ${seen.waitedMs}ms`);
    assert.deepEqual(seen.startup.map((step) => step.replace(/ at [\d.]+s$/, '')), ['debugging port open', 'page open', 'page drawn']);
});
