#!/usr/bin/env node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// tools/release/launch-probe.mjs - does the packaged app actually START?
// (row 144.) Every other release gate READS an artifact. This one
// RUNS it.
//
// WHY THIS EXISTS, AND IT IS NOT HYPOTHETICAL. v0.338.0 was built, signed
// with the Developer ID cert, notarized by Apple, stapled, reproduced,
// hash-manifested under K1 and rehearsed through the §7.5 staging feed.
// Every gate was green. The app died about three seconds after launch on
// every Mac, every time:
//
//     Fatal process out of memory: Failed to reserve virtual memory for
//     CodeRange
//     Trace/BPT trap: 5
//
// The cause was one entitlement: `com.apple.security.cs.allow-jit` was
// false under the hardened runtime, so V8 could not map its code range.
// A signature gate reads the signature and finds it perfect. An arch gate
// reads the Mach-O header and finds it perfect. The reproducibility check
// compares bytes with a container and finds them identical. Notarization
// asks Apple whether the binary is malware, not whether it works. The
// rehearsal downloads the artifact and verifies its hash. NOT ONE OF THEM
// EXECUTES IT, so a release that cannot start passed the entire pipeline
// and reached the feed.
//
// WHAT THIS CHECKS, AND WHAT IT DELIBERATELY DOES NOT. It launches the
// packaged app and requires its own page to load and draw text, the
// process to stay up after that, and no crash-shaped output. Staying alive
// is not enough: an app that throws at start sits behind an error dialog
// with no window. It is not a functional test and it does not click.
//
// WHERE IT RUNS. From `sign.sh`, immediately after verify-signatures.mjs
// and BEFORE `xr_write_manifest`, for the same reason the signature gate
// sits there: once K1 has signed the manifest, every downstream check
// agrees with it forever. A release that cannot start must be refused
// before it can be attested, not after.
//
// HOST HONESTY IS THE HARD REQUIREMENT HERE. A probe can only run what
// the host can execute: a mac lane cannot be launched on Linux, an
// AppImage cannot be launched on a Mac, and neither can be launched by a
// shell with no display session. Every one of those cases prints a
// NOT PROBED line naming the artifact and the reason, is counted
// separately from the passes, and can never be read as a pass - the same
// discipline verify-signatures.mjs applies to `codesign-dmg` off macOS,
// and a step louder than lib.sh's PAYLOAD-ARCH-UNCHECKED, because this
// gate also prints a standing banner when it probed NOTHING AT ALL.
//
// ISOLATION IS MANDATORY, NOT HYGIENE. The release machine holds a real
// wallet. The app is launched with `--user-data-dir` pointed at a fresh
// temp directory that is deleted afterwards, so the probe cannot read,
// write, migrate or lock the operator's profile. Electron resolves
// `app.getPath('userData')` from that flag, and the single-instance lock
// lives inside it, so a probe can run with the operator's own wallet
// open. Driven on the real v0.339.0 build: the probed app reported
// `getSettings: vault is required` and minted a new updater id, which is
// what a genuinely empty profile looks like.

import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { isInvokedDirectly } from './is-invoked-directly.mjs';

/**
 * How an artifact can be launched, and by which host.
 *
 * `host` is the process.platform that can run it. A class with `host: null`
 * is not something this gate launches at all, and its `what` must say why
 * in terms a reader can check, because "not probed" is the state this file
 * exists to stop anyone from mistaking for "probed and fine".
 */
export const LAUNCH_CLASSES = {
    'mac-app-zip': {
        host: 'darwin',
        what: 'a zipped .app bundle; expanded and its Contents/MacOS binary is executed directly',
    },
    'linux-appimage': {
        host: 'linux',
        what: 'a self-executing AppImage; run in place with the runtime extracted rather than FUSE-mounted',
    },
    // The dmg carries the SAME app bundle as the mac zip built beside it in
    // the same electron-builder run, so the launch question is answered for
    // both by probing the zip. Mounting a disk image to launch its copy
    // would re-ask a question already answered and add a mount/eject failure
    // mode to a release gate. What the dmg does NOT share with the zip is
    // its container signature, and that is verify-signatures.mjs's
    // `codesign-dmg` row, not this one.
    'mac-dmg': {
        host: null,
        what: 'the disk image wraps the same .app the mac zip does; the zip row probes that app',
    },
    'mac-store-pkg': {
        host: null,
        what: 'NOT LAUNCHED: a Mac App Store package carries separate entitlements, so the mac zip does not cover it',
    },
    'mobile-package': {
        host: null,
        what: 'NOT LAUNCHED: no desktop host runs Android or iOS packages; their signing and store lanes own these checks',
    },
    // Same argument, one lane over: the deb and the snap package the same
    // packaged output as the AppImage from the same build. Probing them
    // would mean installing them as root on the release machine.
    'linux-package': {
        host: null,
        what: 'packages the same app the AppImage does; the AppImage row probes that app',
    },
    // NOT IMPLEMENTED, AND SAID SO. The portable win zip is directly
    // runnable and the nsis installer is not, so a Windows probe is a real
    // possibility and a real piece of work. Nothing runs it today: sign.sh
    // runs on the release Mac (§8 keeps K1 off every runner), and the
    // Windows lane of release.yml is not wired to this gate. Declaring the
    // class with an honest reason is the difference between a known gap and
    // an invisible one.
    'windows-app': {
        host: null,
        what: 'NOT IMPLEMENTED: no Windows launch probe exists yet, and no Windows host runs this gate',
    },
    'not-an-app': {
        host: null,
        what: 'not an executable application artifact',
    },
};

/**
 * Which launch class an artifact belongs to, by filename.
 *
 * Filename-shaped, like every other gate in this directory, because that
 * is what the artifact declaration is keyed on. Order matters: the mac and
 * windows zips are distinguished from the browser-extension zip by an
 * infix, so the specific patterns are tested before the generic one.
 */
export function classifyArtifact(name) {
    const n = name.toLowerCase();
    if (n.endsWith('.dmg')) return 'mac-dmg';
    if (n.endsWith('.appimage')) return 'linux-appimage';
    if (n.endsWith('.deb') || n.endsWith('.snap') || n.endsWith('.rpm')) return 'linux-package';
    if (n.endsWith('.exe') || n.endsWith('.msi') || n.endsWith('.appx') || n.endsWith('.msix')) return 'windows-app';
    if (n.endsWith('.pkg')) return 'mac-store-pkg';
    if (n.endsWith('.apk') || n.endsWith('.aab') || n.endsWith('.ipa')) return 'mobile-package';
    if (n.endsWith('.zip')) {
        if (n.includes('mac')) return 'mac-app-zip';
        if (n.includes('win')) return 'windows-app';
        return 'not-an-app';
    }
    return 'not-an-app';
}

/**
 * Output that means the process crashed.
 *
 * KEPT TIGHT ON PURPOSE. A false positive here refuses a good release, so
 * every pattern is a crash banner rather than the word "error": a shipped
 * wallet logs plenty of caught, recoverable errors at boot and none of
 * them are this. The first entry is the verbatim v0.338.0 failure.
 */
export const FATAL_PATTERNS = [
    { rx: /Fatal process out of memory/i, what: 'V8 could not reserve memory (the v0.338.0 allow-jit defect)' },
    { rx: /----- Native stack trace -----/, what: 'V8 printed a native crash dump' },
    { rx: /FATAL ERROR:/, what: 'a V8 or Node fatal error' },
    { rx: /Cannot find (module|package) [^\n]*/, what: 'the package lacks a module the app needs' },
    { rx: /A JavaScript error occurred in the main process/, what: 'the Electron main process threw before it could run' },
    { rx: /(Trace\/BPT trap|Abort trap|Segmentation fault|Bus error)/, what: 'the process trapped' },
    { rx: /EXC_(BAD_ACCESS|CRASH|GUARD|BAD_INSTRUCTION)/, what: 'a Mach exception' },
    { rx: /dyld\b[^\n]*(Library not loaded|Symbol not found|image not found)/, what: 'a dynamic link failure' },
    { rx: /code signature[^\n]*(invalid|not valid|blocked)/i, what: 'the OS rejected the code signature at load' },
];

/**
 * Output that means the HOST could not run it, as distinct from the app
 * being broken. This distinction is the most dangerous thing in the file,
 * because it is the one that turns a red into a skip, so:
 *
 *   - it is consulted ONLY after FATAL_PATTERNS, so an app crash can never
 *     be excused by a host string appearing alongside it;
 *   - it is consulted ONLY when the process died, because a running app is
 *     proof the host could run it whatever it printed;
 *   - every pattern names a HOST FACILITY that is absent (a FUSE mount, an
 *     X display), never a fault in our own code. An app that fails to find
 *     its own asset is not a host limitation and must stay red.
 */
export const HOST_LIMITATION_PATTERNS = [
    {
        rx: /(libfuse|fusermount|dlopen\(\)[^\n]*libfuse|Cannot mount AppImage)/i,
        what: 'this host has no FUSE, so the AppImage runtime could not mount itself',
    },
    {
        rx: /(cannot open display|Missing X server or \$DISPLAY|Unable to open X display|Gtk[^\n]*cannot open display)/i,
        what: 'this host has no X display for a GUI process to attach to',
    },
];

/** Longest crash-shaped excerpt worth putting in a one-line report. */
const EXCERPT = 200;

/** Stands where launchAndWatch dropped the middle of a very long output. */
const OUTPUT_CUT = '(the middle of the output was dropped here)';

/** Colour codes, window titles, links and the other terminal escape sequences. */
const ESCAPE_SEQUENCE = /\x1b[\]PX^_][^\x07\x1b\r\n]*(?:\x07|\x1b\\)?|(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|\x1b[ -/]*[0-~]/g;

/** All that may stand between two characters of a value: escape sequences, whitespace, invisible characters. */
const VALUE_BREAK = new RegExp(`${ESCAPE_SEQUENCE.source}|[\\s\\p{Cc}\\p{Cf}]`, 'gu');

/** Text without escape sequences, control characters and invisible characters. Line breaks stay. */
function plainText(text) {
    return text.replace(ESCAPE_SEQUENCE, '').replace(/\t/g, ' ').replace(/(?![\r\n])[\p{Cc}\p{Cf}]/gu, '');
}

/** The environment values to hide as [name, value]: each one whole and by line, without its whitespace. */
function environmentValues(env) {
    return Object.entries(env).flatMap(([name, value]) => {
        const whole = plainText(String(value));
        return [...new Set([whole, ...whole.split(/[\r\n]+/)].map((part) => part.replace(/\s+/g, '')))]
            .filter((part) => part.length >= 6)
            .map((part) => [name, part]);
    });
}

/** What is left of the values when an unfinished escape sequence in front of them takes their first characters. */
function valuesWithoutStart(values) {
    return values.flatMap(([name, value]) => [/^[ -/]*[0-~]/, /^[0-?]*[ -/]*[@-~]/]
        .map((start) => [name, value.replace(start, '')])
        .filter(([, rest]) => rest.length >= 6 && rest !== value));
}

/** Where the text repeats one of the values, whatever `breaks` matches inside it: [from, to, name]. */
function findValues(text, values, breaks = /\s+/g) {
    const at = [];
    let next = 0;
    for (const { 0: skipped, index } of [...text.matchAll(breaks), { 0: '', index: text.length }]) {
        while (next < index) at.push(next++);
        next += skipped.length;
    }
    const flat = text.replace(breaks, '');
    const spans = [];
    for (const [name, value] of values) {
        for (let i = flat.indexOf(value); i !== -1; i = flat.indexOf(value, i + 1)) {
            spans.push([at[i], at[i + value.length - 1] + 1, name]);
        }
    }
    return spans;
}

/**
 * Put `[NAME]` where the text repeats a value, as printed or without its escape
 * sequences. Values that overlap are hidden together.
 */
function maskValues(text, values) {
    let masked = '';
    let end = 0;
    const spans = [...findValues(text, values), ...findValues(text, values, VALUE_BREAK)];
    for (const [from, to, name] of spans.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
        if (from >= end) masked += `${text.slice(end, from)}[${name}]`;
        end = Math.max(end, to);
    }
    return masked + text.slice(end);
}

/**
 * What an app printed, as text that is safe to put in a log.
 *
 * The values are masked before the escape sequences go, since an unfinished one
 * in front of a value takes its first characters along, and once more after.
 * The masked lines are then checked again. The lines on both sides of a cut may
 * hold a part of a value and are left out. `##[` is broken up because the CI
 * runner reads it as a command anywhere in a line; its other form, `::`, counts
 * only at the start of a line, where callers put their own text.
 */
function safeAppText(text, env = process.env) {
    const values = environmentValues(env);
    if (/[\x1b\x9b]/.test(text)) values.push(...valuesWithoutStart(values));
    // Piece by piece, so that a value like "output" leaves the mark of the cut as it is.
    const raw = text.split(OUTPUT_CUT).map((piece) => maskValues(piece, values)).join(OUTPUT_CUT);
    const lines = plainText(raw).split(/[\r\n]+/).map((line) => line.trimEnd()).filter(Boolean);
    const whole = lines.filter((_, i) => lines[i - 1] !== OUTPUT_CUT && lines[i + 1] !== OUTPUT_CUT).join('\n');
    return maskValues(whole, values).split('\n')
        .map((line) => (findValues(line, values).length ? '(a line was left out here)' : line.replaceAll('##[', '## [')))
        .join('\n');
}

/** Collapse captured output to a single readable line: what `rx` finds, or else the last line. */
function excerpt(text, rx) {
    const safe = safeAppText(text);
    const line = (rx && safe.match(rx)?.[0]) || safe.split('\n').pop();
    return line.replace(/\s+/g, ' ').trim().slice(0, EXCERPT);
}

/** How much of a failed app's own output the log shows. */
const OUTPUT_TAIL_LINES = 40;

/**
 * The last lines an app printed, for the log of a failed launch.
 *
 * Every line carries a mark, so nothing the app prints can be read as this
 * tool's verdict or, with safeAppText, as a command of the CI runner. The
 * values of environment variables are masked.
 */
export function appOutputTail(output, { env = process.env } = {}) {
    const lines = safeAppText(output, env).split('\n').filter(Boolean).map((line) => line.slice(0, EXCERPT * 2));
    const shown = lines.length ? lines.slice(-OUTPUT_TAIL_LINES) : ['(the app printed nothing)'];
    return shown.map((line) => `  app| ${line}\n`).join('');
}

/** First FATAL_PATTERNS entry present in the captured output, or null. */
export function findFatal(output) {
    for (const p of FATAL_PATTERNS) {
        if (p.rx.test(output)) return { what: p.what, line: excerpt(output, p.rx) };
    }
    return null;
}

/** First HOST_LIMITATION_PATTERNS entry present in the output, or null. */
export function findHostLimitation(output) {
    for (const p of HOST_LIMITATION_PATTERNS) {
        if (p.rx.test(output)) return { what: p.what, line: excerpt(output, p.rx) };
    }
    return null;
}

/**
 * THE CHECK ITSELF. Given what was observed of a launched process, is this
 * artifact a pass, a failure, or something the host could not judge?
 *
 * Pure, and separated from the spawning for exactly that reason: the
 * decision this whole row is about is one comparison - `observation.exited`
 * - and it must be drivable in both directions without a 130MB artifact.
 *
 * @param {{exited: boolean, exitCode: number|null, signal: string|null,
 *          output: string, waitedMs: number, windowLoaded?: boolean,
 *          windowMs?: number, startup?: string[]}} observation
 * @param {{expect?: RegExp[]}} options
 * @returns {{state: 'ok'|'failed'|'recorded', reason: string}}
 */
export function evaluate(observation, { expect = [] } = {}) {
    const { exited, exitCode, signal, output = '', waitedMs = 0, windowLoaded, windowMs, startup } = observation;
    const secs = (waitedMs / 1000).toFixed(1);

    // Crash output first, before anything can excuse it, and before the
    // aliveness answer: a process that printed a V8 crash dump and has not
    // finished dying yet is not a pass, and the crash line is the more
    // useful thing to put in the log than the exit status.
    const fatal = findFatal(output);
    if (fatal) {
        return { state: 'failed', reason: `CRASHED (${fatal.what}): ${fatal.line}` };
    }

    if (exited) {
        // Only now may a host limitation speak, and only to say the host
        // never gave the app a chance. Still counted as NOT PROBED, never
        // as a pass.
        const host = findHostLimitation(output);
        if (host) {
            return { state: 'recorded', blocked: true, reason: `NOT PROBED: ${host.what} (${host.line})` };
        }
        // The aliveness comparison. A packaged desktop wallet that is gone
        // seconds after launch has failed to launch, and the exit STATUS is
        // not the question: v0.338.0's successor defect could just as easily
        // exit 0. Presence is the property, the same way presence is the
        // property in verify-signatures.mjs.
        const how = signal ? `killed by ${signal}` : `exited with code ${exitCode}`;
        const tail = output.trim() ? ` last output: ${excerpt(output)}` : ' it printed nothing.';
        return {
            state: 'failed',
            reason: `DIED: the app ${how} after ${secs}s instead of staying up.${tail}`,
        };
    }

    // Alive with no window is the error-dialog case, so it is never a pass.
    if (windowLoaded === false) {
        const reached = startup ? ` (${startup.join(', ') || 'its debugging port never opened'})` : '';
        return { state: 'failed', reason: `NO WINDOW: still running after ${secs}s but no app window loaded${reached}` };
    }

    // Alive. An expected pattern is the caller's extra requirement on top
    // of that, never a substitute for it.
    const missing = expect.filter((rx) => !rx.test(output));
    if (missing.length) {
        return {
            state: 'failed',
            reason: `NO EXPECTED OUTPUT: ran for ${secs}s without printing ${missing.map(String).join(', ')}`,
        };
    }
    const also = expect.length ? `, printed ${expect.length} expected pattern(s)` : '';
    const after = windowMs === undefined ? '' : ` after ${(windowMs / 1000).toFixed(1)}s`;
    const how = windowLoaded ? `window loaded${after}` : 'launched';
    return { state: 'ok', reason: `${how} and still running after ${secs}s${also}` };
}

/** Sleep that can be cancelled by clearing the returned timer. */
function delay(ms) {
    let t;
    const p = new Promise((resolve) => { t = setTimeout(resolve, ms); });
    p.cancel = () => clearTimeout(t);
    return p;
}

/**
 * Ask the app's debugging port whether its own page has loaded and drawn text.
 * `reached` is told each step of the start-up that was seen.
 */
async function pageHasText(output, reached) {
    const port = output.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1];
    if (!port) return false;
    reached('debugging port open');
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) }).then((r) => r.json());
    const page = targets.find((t) => t.type === 'page' && /^(file|app):.*\/index\.html([?#]|$)/.test(t.url));
    if (!page) return false;
    reached('page open');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    try {
        return await new Promise((resolve, reject) => {
            setTimeout(() => reject(new Error('the page did not answer')), 3000).unref();
            ws.onerror = () => reject(new Error('the debugging socket failed'));
            ws.onmessage = (m) => resolve(JSON.parse(m.data).result?.result?.value === true);
            ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: {
                expression: 'document.readyState === "complete" && document.body.innerText.trim().length > 0', returnByValue: true,
            } }));
        });
    } finally {
        ws.close();
    }
}

/**
 * Resolve true once the page has loaded and is still there 5s later.
 *
 * The checks and waits are injectable so the window decision can be driven
 * without launching an application. Production callers use the debugging
 * port reader and real timers.
 */
export async function watchForWindow(readOutput, stopped, {
    hasText = pageHasText,
    wait = delay,
    settleMs = 5000,
    pollMs = 500,
} = {}) {
    const check = () => Promise.resolve().then(() => hasText(readOutput())).catch(() => false);
    while (!stopped() && !findFatal(readOutput())) {
        if (await check()) {
            await wait(settleMs);
            if (await check()) return true;
        }
        await wait(pollMs);
    }
    return false;
}

async function stopProcessGroup(child, closed, streamsClosed) {
    if (!Number.isInteger(child.pid) || child.pid <= 0) return;
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
    await Promise.race([closed, delay(3000)]);
    if (!streamsClosed()) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
        await Promise.race([closed, delay(1000)]);
    }
}

/**
 * Launch a command, watch it for `timeoutMs`, then stop it.
 *
 * Detached so the child leads its own process group: Electron forks GPU,
 * network and renderer helpers, and killing only the browser process can
 * leave those parented to init on a release machine. The group is signalled
 * instead, TERM then KILL, in a finally.
 *
 * Parent termination is tracked through `exit`, so a helper holding the
 * output pipes cannot make a dead app look alive. `close` is still awaited,
 * with a bound, so crash output is collected and pipe-holding helpers are
 * stopped with the rest of the process group.
 *
 * With `requireWindow`, `windowMs` is when the page first had text, before the
 * wait that proves it stays, and `startup` names the steps seen on the way.
 *
 * @returns {Promise<{exited: boolean, exitCode: number|null, signal: string|null,
 *                    output: string, waitedMs: number, spawnError: string|null,
 *                    windowLoaded?: boolean, windowMs?: number, startup?: string[]}>}
 */
export async function launchAndWatch(cmd, args, { timeoutMs = 8000, env = process.env, cwd, requireWindow = false } = {}) {
    const started = Date.now();
    let output = '';
    let exited = false;
    let exitCode = null;
    let signal = null;
    let spawnError = null;
    let streamsClosed = false;

    const child = spawn(cmd, args, {
        detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, ELECTRON_ENABLE_LOGGING: '1' }, cwd,
    });
    const capture = (chunk) => {
        output += chunk.toString('utf8');
        // A crashing Electron can emit a long native stack; keep the tail,
        // which is where the trace is, and the head, which is where the
        // banner is. 64KB of each is far more than any report needs.
        if (output.length > 131072) output = `${output.slice(0, 65536)}\n${OUTPUT_CUT}\n${output.slice(-65536)}`;
    };
    child.stdout?.on('data', capture);
    child.stderr?.on('data', capture);

    let resolveGone;
    const gone = new Promise((resolve) => { resolveGone = resolve; });
    const closed = new Promise((resolve) => {
        child.on('error', (err) => {
            spawnError = String(err?.message || err); exited = true; resolveGone();
        });
        child.on('exit', (code, sig) => {
            exited = true; exitCode = code; signal = sig; resolveGone();
        });
        child.on('close', () => { streamsClosed = true; resolve(); });
    });

    // THE OBSERVATION IS SNAPSHOT BEFORE THE PROBE INTERVENES, and this is
    // not a nicety. Killing the app at the end of the window sets `exited`
    // too, so reading that flag after the teardown reports every healthy
    // app as one that died. Measured against the real v0.339.0 build, which
    // this file's first draft failed with "exited with code 0 after 8.7s":
    // the code was the probe's own SIGTERM being reported as the app's
    // verdict. What is answered here is the question at the deadline.
    const window = delay(timeoutMs);
    let observed;
    let windowLoaded = requireWindow ? false : undefined;
    let windowMs;
    const startup = new Map();
    const reached = (step) => {
        if (!startup.has(step)) startup.set(step, `${step} at ${((Date.now() - started) / 1000).toFixed(1)}s`);
    };
    const hasText = async (text) => {
        const shown = await pageHasText(text, reached).catch(() => false);
        if (shown) reached('page drawn');
        windowMs = shown ? windowMs ?? Date.now() - started : undefined;
        return shown;
    };
    const ready = requireWindow
        ? watchForWindow(() => output, () => exited || observed, { hasText }).then((loaded) => { windowLoaded = loaded; })
        : gone;
    try {
        await Promise.race([gone, window, ready]);
        observed = { exited, exitCode, signal, waitedMs: Date.now() - started, windowLoaded };
        if (requireWindow) Object.assign(observed, { windowMs, startup: [...startup.values()] });
    } finally {
        window.cancel();
        if (!exited || !streamsClosed) {
            await stopProcessGroup(child, closed, () => streamsClosed);
        }
    }
    // `output` is read after teardown on purpose, unlike the exit state: a
    // crash dump written as the process dies is evidence about the app, and
    // dropping it would report a failure with no reason attached.
    return { ...observed, output, spawnError };
}

/**
 * The CPU architecture a Mach-O file is built for, read from its header.
 *
 * Read from the FILE rather than inferred from the artifact's name, because
 * the decision it feeds - whether this host needs Rosetta to run it - must
 * not be answered by a filename that could be wrong. lib.sh's arch gate
 * already documents that a name is not evidence.
 *
 * Returns 'arm64' | 'x64' | 'universal' | null (not a Mach-O).
 */
export function machoArch(path) {
    let fd;
    try {
        fd = openSync(path, 'r');
        const buf = Buffer.alloc(8);
        readSync(fd, buf, 0, 8, 0);
        const magic = buf.readUInt32BE(0);
        // FAT_MAGIC / FAT_CIGAM: a universal binary, which by construction
        // runs natively whatever this host is.
        if (magic === 0xcafebabe || magic === 0xbebafeca) return 'universal';
        // MH_MAGIC_64 is little-endian on both arches we ship.
        if (buf.readUInt32LE(0) !== 0xfeedfacf) return null;
        const cpu = buf.readUInt32LE(4);
        if (cpu === 0x0100000c) return 'arm64';
        if (cpu === 0x01000007) return 'x64';
        return null;
    } catch {
        return null;
    } finally {
        if (fd !== undefined) closeSync(fd);
    }
}

/**
 * The CPU architecture an ELF file is built for, read from e_machine.
 *
 * The AppImage's runtime IS an ELF, so its own header answers this with no
 * extractor, exactly as lib.sh's `xr_elf_machine` does for the arch gate.
 * Needed here for a different reason than there: an aarch64 AppImage on an
 * x86-64 runner does not fail to LAUNCH, it fails to EXEC, and reporting
 * "Exec format error" as a broken release would be this gate inventing a
 * defect out of a host limit.
 *
 * Returns 'x64' | 'arm64' | 'armv7l' | 'ia32' | null.
 */
export function elfArch(path) {
    let fd;
    try {
        fd = openSync(path, 'r');
        const buf = Buffer.alloc(20);
        readSync(fd, buf, 0, 20, 0);
        if (buf.readUInt32BE(0) !== 0x7f454c46) return null;   // \x7fELF
        // e_machine is at 0x12, and little-endian on every target we ship.
        const machine = buf.readUInt16LE(0x12);
        return { 0x3e: 'x64', 0xb7: 'arm64', 0x28: 'armv7l', 0x03: 'ia32' }[machine] || null;
    } catch {
        return null;
    } finally {
        if (fd !== undefined) closeSync(fd);
    }
}

/**
 * What shape is this supposed-AppImage, by its own first bytes?
 *
 * The type-2 runtime stamps 'AI' + 0x02 into the ELF header's e_ident
 * padding at offset 8, and that is what makes the file self-executing
 * rather than merely an ELF.
 *
 * Three answers rather than a boolean, because the two negative cases are
 * owned by different files. An ELF WITHOUT the magic is a plausible object
 * that lib.sh's payload gate accepts (it reads e_machine, not this magic),
 * so this gate must say out loud that it did not launch it. A file that is
 * not an ELF at all has ALREADY been refused by that same payload gate -
 * "does not start with an ELF magic, so it is not the self-executing image
 * an AppImage must be" - so it cannot reach a real release, and running it
 * here risks nothing that gate has not already caught.
 *
 * @returns {'appimage'|'elf-not-appimage'|'not-elf'}
 */
export function appImageShape(path) {
    let fd;
    try {
        fd = openSync(path, 'r');
        const buf = Buffer.alloc(11);
        if (readSync(fd, buf, 0, 11, 0) < 11) return 'not-elf';
        if (buf.readUInt32BE(0) !== 0x7f454c46) return 'not-elf';
        return (buf[8] === 0x41 && buf[9] === 0x49 && buf[10] === 0x02) ? 'appimage' : 'elf-not-appimage';
    } catch {
        return 'not-elf';
    } finally {
        if (fd !== undefined) closeSync(fd);
    }
}

// --- what an AppImage needs before it can start -------------------------
//
// The front of an AppImage is an ELF executable, the runtime, that mounts or
// extracts the app behind it. The system loader resolves that executable's
// libraries first, so one missing library stops the AppImage before any of
// our code runs. The list is in the file's dynamic section and can be read on
// any host, including one that cannot run the file.
//
// A runtime can also open a library itself once it runs, and stop when that
// fails: the older ones do it with libfuse.so.2. The loader's list does not
// show those, but the name has to be in the program for it to ask for it, so
// the program's own strings are read too. A name put together at run time
// would still be missed.

/**
 * Libraries on every glibc desktop: glibc's own, its loader, and zlib under
 * its runtime name. The unversioned `libz.so` is absent on purpose, since only
 * the zlib development package installs it.
 */
export const CLEAN_DESKTOP_LIBRARIES = new Set([
    'libc.so.6', 'libdl.so.2', 'libm.so.6', 'libpthread.so.0', 'librt.so.1',
    'ld-linux-aarch64.so.1', 'ld-linux-x86-64.so.2', 'libz.so.1',
]);

/** The older runtimes try these only to show an error message, and go on without them. */
const OPTIONAL_LIBRARY = /^libnotify\.so\./;
const LIBRARY_NAME = /^(?:\/(?:[^/]+\/)*)?(lib[\w.+-]*\.so(?:\.\d+)*)$/;

const PT_LOAD = 1;
const PT_DYNAMIC = 2;
const DT_NULL = 0;
const DT_NEEDED = 1;
const DT_STRTAB = 5;
const DT_STRSZ = 10;

function readExactly(fd, position, length, what) {
    const buf = Buffer.alloc(length);
    if (readSync(fd, buf, 0, length, position) !== length) {
        throw new Error(`the file ends inside its ${what}`);
    }
    return buf;
}

/** The program headers of a 64-bit little-endian ELF file. Throws when it is not one. */
function readSegments(fd) {
    const header = readExactly(fd, 0, 64, 'ELF header');
    if (header.readUInt32BE(0) !== 0x7f454c46) throw new Error('not an ELF file');
    if (header[4] !== 2 || header[5] !== 1) throw new Error('not a 64-bit little-endian ELF file');

    const entrySize = header.readUInt16LE(0x36);
    const count = header.readUInt16LE(0x38);
    if (count > 0 && entrySize < 56) throw new Error('malformed program header table');
    const table = readExactly(fd, Number(header.readBigUInt64LE(0x20)), entrySize * count, 'program headers');
    return Array.from({ length: count }, (_, i) => {
        const at = i * entrySize;
        return {
            type: table.readUInt32LE(at),
            offset: Number(table.readBigUInt64LE(at + 8)),
            address: Number(table.readBigUInt64LE(at + 16)),
            size: Number(table.readBigUInt64LE(at + 32)),
        };
    });
}

/**
 * The sonames in a 64-bit little-endian ELF file's DT_NEEDED entries, in file
 * order. Empty for a statically linked file. Throws when it cannot be read.
 *
 * @param {string} path
 * @returns {string[]}
 */
export function neededLibraries(path) {
    const fd = openSync(path, 'r');
    try {
        const segments = readSegments(fd);
        const dynamic = segments.find((s) => s.type === PT_DYNAMIC);
        if (!dynamic) return [];
        const entries = readExactly(fd, dynamic.offset, dynamic.size, 'dynamic section');
        const names = [];
        let stringsAddress = null;
        let stringsSize = 0;
        for (let at = 0; at + 16 <= entries.length; at += 16) {
            const tag = Number(entries.readBigUInt64LE(at));
            const value = Number(entries.readBigUInt64LE(at + 8));
            if (tag === DT_NULL) break;
            if (tag === DT_NEEDED) names.push(value);
            if (tag === DT_STRTAB) stringsAddress = value;
            if (tag === DT_STRSZ) stringsSize = value;
        }
        if (names.length === 0) return [];

        const home = segments.find((s) => s.type === PT_LOAD
            && stringsAddress >= s.address && stringsAddress < s.address + s.size);
        if (stringsAddress === null || !home) throw new Error('its library names are not in any loaded segment');
        const strings = readExactly(fd, home.offset + stringsAddress - home.address, stringsSize, 'string table');
        return names.map((start) => {
            const end = strings.indexOf(0, start);
            if (end === -1) throw new Error('a library name runs past the string table');
            return strings.toString('utf8', start, end);
        });
    } finally {
        closeSync(fd);
    }
}

/**
 * The library names an ELF file holds as whole strings, which is how a program
 * names one it opens itself. Only the loaded segments are read, so the app
 * packed behind an AppImage's runtime is not searched.
 *
 * @param {string} path
 * @returns {string[]} without repeats, in file order
 */
export function namedLibraries(path) {
    const fd = openSync(path, 'r');
    try {
        const names = readSegments(fd).filter((s) => s.type === PT_LOAD)
            .flatMap((s) => readExactly(fd, s.offset, s.size, 'loaded segments').toString('latin1').split('\0'))
            .map((text) => text.match(LIBRARY_NAME)?.[1])
            .filter(Boolean);
        return [...new Set(names)];
    } finally {
        closeSync(fd);
    }
}

/**
 * The libraries an AppImage's runtime needs that a clean desktop lacks, both
 * those the loader resolves and those the runtime opens itself.
 *
 * @param {string} path
 * @returns {string[]} empty when the runtime can start
 */
export function missingOnCleanDesktop(path) {
    return [...new Set([...neededLibraries(path), ...namedLibraries(path)])]
        .filter((name) => !CLEAN_DESKTOP_LIBRARIES.has(name) && !OPTIONAL_LIBRARY.test(name));
}

/** Is a command on PATH? */
function haveCommand(cmd) {
    return spawnSync('command', ['-v', cmd], { shell: true, encoding: 'utf8' }).status === 0;
}

/**
 * Can this shell start a GUI application at all?
 *
 * On macOS a process in a Background launchd session (which is what an SSH
 * shell gets) cannot connect to the window server, so a perfectly good app
 * fails to come up and would read as a broken release. `launchctl
 * managername` answers 'Aqua' in a desktop session and 'Background'
 * otherwise, so the difference is checkable rather than guessed at.
 *
 * On Linux the equivalent is a display: DISPLAY or WAYLAND_DISPLAY, or
 * xvfb-run to manufacture one, which is how a headless CI runner gets to
 * probe at all.
 *
 * @returns {{can: true, note?: string} | {can: false, reason: string}}
 */
export function hostSessionCapability({ platform = process.platform, env = process.env, has = haveCommand } = {}) {
    if (platform === 'darwin') {
        const res = spawnSync('launchctl', ['managername'], { encoding: 'utf8' });
        const name = (res.stdout || '').trim();
        if (name === 'Aqua') return { can: true };
        return {
            can: false,
            reason: `this shell has no macOS GUI session (launchctl managername = ${name || 'unknown'});`
                + ' run the signing ceremony from a Terminal on the release Mac\'s own desktop'
                + ' so the packaged app can actually come up',
        };
    }
    if (platform === 'linux') {
        if (env.DISPLAY || env.WAYLAND_DISPLAY) return { can: true };
        if (has('xvfb-run')) return { can: true, note: 'no display, using xvfb-run' };
        return {
            can: false,
            reason: 'this host has no DISPLAY or WAYLAND_DISPLAY and xvfb-run is not installed'
                + ' (apt install xvfb), so a GUI process has nothing to attach to',
        };
    }
    return { can: false, reason: `no launch probe implementation for platform '${platform}'` };
}

/** The x64-on-arm64 case: is Rosetta 2 installed to translate it? */
function haveRosetta() {
    return spawnSync('arch', ['-x86_64', '/usr/bin/true'], { encoding: 'utf8' }).status === 0;
}

/** Is this process itself an x64 one that Rosetta 2 translates? */
function isTranslated() {
    const res = spawnSync('sysctl', ['-n', 'sysctl.proc_translated'], { encoding: 'utf8' });
    return (res.stdout || '').trim() === '1';
}

/**
 * Whether and how this Mac launches an app built for `built`.
 *
 * An x64 bundle on Apple silicon runs only under Rosetta 2, which is not
 * installed by default. Without it the artifact is not marked failed, but the
 * result is BLOCKED and the run refuses: the host is missing a facility, it
 * is not the wrong platform. With `nativeOnly` the caller has said that a Mac
 * of the other kind launches that app, so it is left to it, by name.
 *
 * `nativeArch` is the CPU an untranslated launch proves, taken from the
 * file's own header. A translated launch, or a file that names no CPU, has none.
 */
export function macLaunchPlan({ built, hostArch, nativeOnly = false, rosetta = haveRosetta }) {
    if (!built) return { launch: true, translated: false };
    if (built === 'universal' || built === hostArch) return { launch: true, translated: false, nativeArch: hostArch };
    const translatable = built === 'x64' && hostArch === 'arm64';
    if (translatable && nativeOnly) {
        return {
            launch: false,
            blocked: false,
            reason: 'NOT PROBED: built for x64 and this run launches only native apps;'
                + ' an Intel Mac has to launch this one with --require-native x64',
        };
    }
    if (translatable && rosetta()) return { launch: true, translated: true };
    return {
        launch: false,
        blocked: translatable,
        reason: `NOT PROBED: built for ${built} and this host is ${hostArch}`
            + (built === 'x64' ? ' with no Rosetta 2 installed (softwareupdate --install-rosetta)' : ''),
    };
}

/**
 * Minimum observation window for an x64 app translated on an arm64 Mac.
 *
 * Three healthy translated launches missed the native 45s deadline, while a
 * 110s observation saw the loaded window at 83.8s. Native launches keep the
 * caller's requested deadline; a larger caller deadline is never shortened.
 */
export const TRANSLATED_MAC_MIN_TIMEOUT_MS = 120000;

export function macWindowTimeoutMs({ built, hostArch, requestedMs }) {
    return built === 'x64' && hostArch === 'arm64'
        ? Math.max(requestedMs, TRANSLATED_MAC_MIN_TIMEOUT_MS)
        : requestedMs;
}

/**
 * The executable inside a .app bundle.
 *
 * Contents/MacOS usually holds exactly one file, and when it does that is
 * the answer without parsing anything. When it does not, Info.plist's
 * CFBundleExecutable is the definitive one and PlistBuddy reads it whether
 * the plist is XML or binary.
 */
export function macBundleExecutable(appDir) {
    const macOsDir = join(appDir, 'Contents', 'MacOS');
    let entries = [];
    try {
        entries = readdirSync(macOsDir, { withFileTypes: true }).filter((d) => d.isFile());
    } catch (err) {
        return { path: null, reason: `no Contents/MacOS in the bundle: ${String(err?.message || err)}` };
    }
    if (entries.length === 1) return { path: join(macOsDir, entries[0].name) };
    const res = spawnSync('/usr/libexec/PlistBuddy',
        ['-c', 'Print :CFBundleExecutable', join(appDir, 'Contents', 'Info.plist')], { encoding: 'utf8' });
    const name = (res.stdout || '').trim();
    if (res.status === 0 && name) return { path: join(macOsDir, name) };
    return { path: null, reason: `cannot tell which of ${entries.length} files in Contents/MacOS is the app` };
}

/**
 * Probe one macOS app zip.
 *
 * `ditto -x -k` rather than `unzip`, because it is the extractor Apple's
 * own tooling uses and it preserves the symlinks inside a framework bundle
 * and the extended attributes the signature seals. An `unzip` round-trip
 * can produce a bundle that fails to load for reasons that are the
 * extractor's fault, which would be a probe reporting its own bug as a
 * broken release.
 */
async function probeMacZip(path, ctx) {
    const appRoot = join(ctx.work, 'app');
    const ex = spawnSync('ditto', ['-x', '-k', path, appRoot], { encoding: 'utf8' });
    if (ex.status !== 0) {
        return { state: 'failed', reason: `could not expand the archive: ${(ex.stderr || '').trim().slice(0, EXCERPT)}` };
    }
    // A ZIP THAT IS NOT AN APP BUNDLE IS A FORMAT QUESTION, NOT A LAUNCH
    // ONE, and this gate answers only the second. There is nothing here to
    // start, so there is nothing to say about whether it starts, and the
    // honest report is a named skip. The shape is not covered anywhere: a
    // mac zip with no bundle inside cannot contain the sealed
    // `_CodeSignature/CodeResources` path that verify-signatures.mjs
    // requires, so it is refused a row earlier; and on the CI lane that
    // builds it, `--require-probed` turns "nothing launched" red. Failing
    // here instead would mean a synthetic fixture could never exercise
    // sign.sh at all, which buys nothing and costs the pipeline's own test.
    const app = readdirSync(appRoot).find((n) => n.endsWith('.app'));
    if (!app) return { state: 'recorded', reason: 'NOT PROBED: the archive contains no .app bundle to launch' };
    const { path: exe, reason } = macBundleExecutable(join(appRoot, app));
    if (!exe) return { state: 'recorded', reason: `NOT PROBED: ${reason}` };
    try {
        statSync(exe);
    } catch {
        return { state: 'recorded', reason: `NOT PROBED: the bundle names an executable that is not there (${basename(exe)})` };
    }

    const built = machoArch(exe);
    const hostArch = ctx.arch === 'arm64' ? 'arm64' : 'x64';
    const { launch, translated, nativeArch, blocked, reason: skipped } = macLaunchPlan({ built, hostArch, nativeOnly: ctx.nativeOnly });
    if (!launch) return { state: 'recorded', blocked, reason: skipped };
    const cmd = translated ? 'arch' : exe;
    const args = translated ? ['-x86_64', exe] : [];
    const timeoutMs = macWindowTimeoutMs({ built, hostArch, requestedMs: ctx.timeoutMs });
    const obs = await launchAndWatch(cmd, [...args, ...ctx.appArgs], { timeoutMs, requireWindow: ctx.requireWindow });
    if (obs.spawnError) return { state: 'failed', reason: `could not execute the bundle: ${obs.spawnError}` };
    const res = { ...evaluate(obs, { expect: ctx.expect }), output: obs.output, nativeArch };
    // A TRANSLATED PASS IS WEAKER EVIDENCE THAN A NATIVE ONE, and this is
    // measured, not cautious: the v0.338.0 x64 bundle - the same build,
    // from the same allow-jit defect - starts perfectly well under Rosetta
    // 2 on Apple silicon and stays up, while its arm64 twin dies in three
    // seconds. Hardened-runtime JIT restrictions bite differently per
    // architecture, so a green line from a translated run must say what it
    // was, or the arch it did not cover reads as covered.
    if (res.state === 'ok' && translated) {
        return { ...res, reason: `${res.reason} (under Rosetta 2, translated: weaker evidence than a native run)` };
    }
    return res;
}

/**
 * Probe one Linux AppImage.
 *
 * APPIMAGE_EXTRACT_AND_RUN=1 rather than a FUSE mount, because the runner
 * images and containers this is likely to run in have no /dev/fuse and the
 * probe should be measuring the app, not the kernel module list. The
 * AppImage is copied out of the staging directory before its executable bit
 * is set, so the gate never mutates an artifact it is about to hash.
 *
 * --no-sandbox because Chromium's SUID sandbox needs unprivileged user
 * namespaces, which Ubuntu 24.04 restricts by AppArmor profile and most
 * containers deny outright. The sandbox is a runtime security boundary for
 * a real user; whether it can be entered on a build runner says nothing
 * about whether this release starts.
 */
async function probeAppImage(path, ctx) {
    // Cross-architecture on Linux has no Rosetta to fall back on: an
    // aarch64 image on an x86-64 runner cannot be executed at all, so the
    // honest answer is a named skip rather than the exec failure the
    // launcher would otherwise report as a broken app.
    const built = elfArch(path);
    const hostArch = ctx.arch === 'arm64' ? 'arm64' : ctx.arch === 'x64' ? 'x64' : ctx.arch;
    if (built && built !== hostArch) {
        return {
            state: 'recorded',
            reason: `NOT PROBED: built for ${built} and this host is ${hostArch};`
                + ' Linux has no user-mode translator for it here',
        };
    }
    // IS IT ACTUALLY AN APPIMAGE? Type 2 stamps 'AI' followed by 0x02 into
    // the ELF header's padding at offset 8, which is what makes the file
    // self-executing rather than merely an ELF. Checked BEFORE anything is
    // chmod +x'd and run, for two reasons: this gate must not execute
    // arbitrary bytes out of a staging directory, and an exec that fails
    // with "Exec format error" would otherwise be reported as an app that
    // cannot start when the truth is that the file is not that format. Same
    // reasoning as the no-bundle case on the mac lane: the format question
    // belongs to the payload gates in lib.sh, which read this same header.
    if (appImageShape(path) === 'elf-not-appimage') {
        return {
            state: 'recorded',
            reason: 'NOT PROBED: an ELF without the type-2 AppImage magic (AI\\x02 at offset 8),'
                + ' so there is no self-executing image here to launch',
        };
    }
    const copy = join(ctx.work, basename(path));
    const cp = spawnSync('cp', ['-p', path, copy], { encoding: 'utf8' });
    if (cp.status !== 0) return { state: 'failed', reason: `could not stage a copy: ${(cp.stderr || '').trim()}` };
    chmodSync(copy, 0o755);

    const env = { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1' };
    const appArgs = ['--no-sandbox', ...ctx.appArgs];
    let cmd = copy;
    let args = appArgs;
    if (ctx.needsXvfb) {
        cmd = 'xvfb-run';
        args = ['-a', copy, ...appArgs];
    }
    const obs = await launchAndWatch(cmd, args, { timeoutMs: ctx.timeoutMs, env, requireWindow: ctx.requireWindow });
    if (obs.spawnError) return { state: 'failed', reason: `could not execute the AppImage: ${obs.spawnError}` };
    return { ...evaluate(obs, { expect: ctx.expect }), output: obs.output };
}

/**
 * Probe one artifact end to end: classify it, decide whether this host can
 * launch it, launch it in a throwaway profile, and clean up.
 *
 * Returns { file, class, state, reason } with the same three states
 * verify-signatures.mjs uses, so the two gates' output reads the same way. A
 * launched app adds its `output`, and a mac app launched without translation
 * the `nativeArch` it ran as.
 */
export async function probeArtifact(path, {
    platform = process.platform,
    arch = process.arch,
    timeoutMs = 8000,
    expect = [],
    session,
    requireWindow = false,
    nativeOnly = false,
} = {}) {
    const file = basename(path);
    const cls = classifyArtifact(file);
    const spec = LAUNCH_CLASSES[cls];
    if (!spec.host) return { file, class: cls, state: 'recorded', reason: `NOT PROBED: ${spec.what}` };
    // Read, not run, so it covers the AppImage this host cannot launch: a
    // wrong OS or CPU below is a skip, and a runtime that cannot start on a
    // clean desktop must not hide behind one.
    if (cls === 'linux-appimage' && appImageShape(path) === 'appimage') {
        let missing;
        try {
            missing = missingOnCleanDesktop(path);
        } catch (err) {
            return { file, class: cls, state: 'failed', reason: `RUNTIME UNREADABLE: ${String(err?.message || err)}` };
        }
        if (missing.length) {
            return {
                file,
                class: cls,
                state: 'failed',
                reason: `RUNTIME NEEDS ${missing.join(', ')}, which a clean Linux desktop does not have,`
                    + ' so the AppImage cannot start there',
            };
        }
    }
    if (spec.host !== platform) {
        return {
            file,
            class: cls,
            state: 'recorded',
            reason: `NOT PROBED: ${cls} runs on ${spec.host} and this host is ${platform}`,
        };
    }
    const sess = session ?? hostSessionCapability({ platform });
    if (!sess.can) {
        // BLOCKING IS SCOPED TO macOS ON PURPOSE, and the two lanes differ in
        // what stands behind them. The release Mac signs by hand, sign.sh
        // passes no --require-probed there (the set holds Linux artifacts no
        // Mac can execute), so a ceremony run over SSH - no Aqua session -
        // would otherwise probe nothing and sign a macOS release with zero
        // launch evidence. Nothing else would catch it. The Linux lane has a
        // backstop already: it launches under CI with --require-probed 1, so
        // "launched nothing" is red there by that flag. Blocking headless
        // Linux as well would only make the suite unrunnable on every venue
        // in the pool that has no xvfb, buying no honesty the flag does not
        // already buy.
        const blocked = platform === 'darwin';
        return { file, class: cls, state: 'recorded', blocked, reason: `NOT PROBED: ${sess.reason}` };
    }

    const work = mkdtempSync(join(tmpdir(), 'xchain-launch-probe-'));
    const userData = join(work, 'user-data');
    const ctx = {
        work,
        arch,
        timeoutMs,
        expect,
        requireWindow,
        nativeOnly,
        needsXvfb: Boolean(sess.note),
        // THE ISOLATION. Electron reads this before the app's own code runs,
        // so the wallet's vault, settings and single-instance lock all land
        // in a directory that is deleted below and never in the operator's.
        appArgs: [`--user-data-dir=${userData}`, ...(requireWindow ? ['--remote-debugging-port=0'] : [])],
    };
    try {
        const res = cls === 'mac-app-zip' ? await probeMacZip(path, ctx) : await probeAppImage(path, ctx);
        return { file, class: cls, ...res };
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

/**
 * Summarise for the release log, counting probed and not-probed apart.
 * Same shape and same reason as verify-signatures.mjs's summarise: a run
 * that launched nothing must not read like a run that launched everything.
 */
export function summarise(results) {
    const ok = results.filter((r) => r.state === 'ok');
    const failed = results.filter((r) => r.state === 'failed');
    // A channel pointer or a web tarball is not an app that failed to be
    // probed, it is a file with nothing to probe, and counting the two
    // together would pad the not-probed number with files whose absence
    // from the launch report is correct. That padding is the direction
    // that makes a thin run look thorough.
    const notApp = results.filter((r) => r.class === 'not-an-app');
    const recorded = results.filter((r) => r.state === 'recorded' && r.class !== 'not-an-app');
    // NOT EVERY "not probed" IS THE SAME KIND OF SILENCE. A macOS artifact on
    // a Linux host, or a .deb that packages the app its AppImage sibling
    // already launched, is a skip nothing can fix and nothing should fail
    // for. A missing Aqua session, a missing display, a missing Rosetta 2 is
    // a check this host WAS supposed to run and could not - and that must
    // never read as a check that was not needed. Same fail-shut rule row 147
    // put on the swap waiver.
    const blocked = recorded.filter((r) => r.blocked);
    return {
        ok: ok.length,
        failed: failed.length,
        recorded: recorded.length,
        notApp: notApp.length,
        failures: failed,
        blocked,
    };
}

/**
 * Probe every artifact in `dir`. Returns an exit code and prints a report
 * shaped like the other release gates.
 *
 * `requireProbed` is a MINIMUM NUMBER OF LAUNCHES, for a venue where the
 * host and the lane match by construction: release.yml's mac job on a mac
 * runner, its linux job on a linux runner. There, probing nothing is a
 * broken venue rather than an honest host limit, and this turns it red.
 *
 * A count rather than "no skips allowed", because a wrong-architecture
 * build cannot run on some matching-platform hosts. An arm64 AppImage cannot
 * execute on an x86-64 Linux runner, for example. A missing host facility is
 * different: an x64 mac zip on Apple silicon without Rosetta 2 is blocked,
 * and the refusal returns 1 before requireProbed is checked.
 *
 * It is deliberately unset for sign.sh, which runs on the release Mac
 * against a set containing Linux artifacts no Mac can launch; there, the
 * banner covers wrong-platform skips, and the blocked-facility refusal
 * covers a host that could not run what it should have (no Aqua session).
 *
 * `requireNative` is for the CI jobs that share the mac zips between an
 * Apple-chip and an Intel runner. It launches nothing under Rosetta 2 and
 * passes only when an app built for that CPU was launched without it, so each
 * job answers for its own zip. sign.sh does not set it: the release Mac still
 * has to launch both.
 */
export async function run(dir, {
    releaseSet = 'release',
    timeoutMs = 45000,
    expect = [],
    requireProbed = 0,
    requireNative,
    probe = probeArtifact,
    translatedHost = isTranslated,
} = {}) {
    if (requireNative && translatedHost()) {
        process.stderr.write(`launch-probe: --require-native ${requireNative}, and this process itself runs under Rosetta 2.\n`);
        return 1;
    }
    let names;
    try {
        names = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => d.name);
    } catch (err) {
        process.stderr.write(`launch-probe: cannot list ${dir}: ${String(err?.message || err)}\n`);
        return 1;
    }
    process.stdout.write(`launch probe: ${names.length} file(s) in the ${releaseSet} set,`
        + ` host ${process.platform}/${process.arch}, ${timeoutMs / 1000}s native window`
        + ` (${TRANSLATED_MAC_MIN_TIMEOUT_MS / 1000}s minimum for x64 on arm64)\n`);

    const results = [];
    for (const name of names.sort()) {
        results.push(await probe(join(dir, name), {
            timeoutMs, expect, requireWindow: true, nativeOnly: Boolean(requireNative),
        }));
    }

    // Everything that is not a plain pass is printed, failures and skips
    // alike, with the skips reading unmistakably as skips.
    for (const r of results.filter((x) => x.state !== 'ok' && x.class !== 'not-an-app')) {
        process.stdout.write(`${r.state === 'failed' ? '✗' : '·'} ${r.file}: ${r.reason}\n`);
        if (r.output !== undefined) process.stdout.write(appOutputTail(r.output));
    }
    for (const r of results.filter((x) => x.state === 'ok')) {
        process.stdout.write(`✓ ${r.file}: ${r.reason}\n`);
    }

    const sum = summarise(results);
    if (sum.failed) {
        process.stderr.write(`\nlaunch-probe: ${sum.failed} artifact(s) failed the launch probe.\n`
            + '  The release must not be manifest-signed in this state. Every other\n'
            + '  gate reads these artifacts and all of them pass on a build that dies\n'
            + '  at launch: v0.338.0 was signed, notarized, stapled, reproduced and\n'
            + '  rehearsed, and died three seconds in on every Mac.\n'
            + '  Usual causes: a hardened-runtime entitlement (allow-jit, allow-unsigned-\n'
            + '  executable-memory) turned off, a native module missing from the asar\n'
            + '  unpack list, or a main-process throw before the first window.\n');
        return 1;
    }

    // Fail shut BEFORE --require-probed, and independently of it: sign.sh
    // deliberately passes no minimum (the release Mac holds Linux artifacts
    // it cannot execute), so without this a signing ceremony run over SSH
    // would probe nothing, print the banner into a long log, and sign a
    // macOS release with zero launch evidence. That is the exact ceremony
    // row 143's build went through.
    if (sum.blocked.length) {
        process.stderr.write(`\nlaunch-probe: ${sum.blocked.length} artifact(s) could NOT be probed because this host `
            + 'is missing a facility, not because the artifact belongs to another platform.\n'
            + sum.blocked.map((r) => `  ${r.file}: ${r.reason}\n`).join('')
            + '  "I could not check" is not "no check was needed". Fix the host and run\n'
            + '  again: a macOS launch needs a logged-in Aqua session (an SSH shell has\n'
            + '  none), a Linux launch needs a display or xvfb, and an x64 mac artifact\n'
            + '  on Apple silicon needs Rosetta 2.\n');
        return 1;
    }

    if (requireProbed && sum.ok < requireProbed) {
        const skipped = results.filter((r) => r.state === 'recorded' && LAUNCH_CLASSES[r.class].host);
        process.stderr.write(`\nlaunch-probe: --require-probed ${requireProbed}, and only ${sum.ok} artifact(s) were launched.\n`
            + `  launchable class but skipped: ${skipped.length}\n`
            + '  This flag is set where the host and the lane match by construction, so\n'
            + '  too few launches here is a broken venue, not an honest host limit:\n'
            + '  the lane built these artifacts on this very platform.\n');
        return 1;
    }
    if (requireNative && !results.some((r) => r.state === 'ok' && r.nativeArch === requireNative)) {
        process.stderr.write(`\nlaunch-probe: --require-native ${requireNative}, and no mac app built for ${requireNative} was launched natively.\n`);
        return 1;
    }
    if (sum.ok === 0) {
        // The banner. A gate whose green line is indistinguishable from a
        // gate that did nothing is the defect this row exists to remove, so
        // the zero case says so at the top of its voice rather than in a
        // parenthesis.
        process.stdout.write('\n  ****  LAUNCH PROBE RAN NOTHING  ****\n');
        if (sum.recorded === 0) {
            process.stdout.write(`  No application artifact was recorded; ${sum.notApp} non-app file(s) were ignored.\n`
                + '  This gate therefore says NOTHING about whether this release starts.\n');
        } else {
            process.stdout.write(`  ${sum.recorded} artifact(s) were recorded, ZERO were launched, and this gate\n`
                + '  therefore says NOTHING about whether this release starts. The reasons\n'
                + '  are listed above, one per artifact. If any of them is a missing host\n'
                + '  facility rather than a wrong-platform artifact, fix the host and run\n'
                + '  again before signing.\n');
        }
        return 0;
    }
    process.stdout.write(`launch probe ok (${sum.ok} launched and still alive, `
        + `${sum.recorded} not probed on this host, ${sum.notApp} non-app file(s) ignored)\n`);
    return 0;
}

const invokedDirectly = isInvokedDirectly(import.meta.url);

const USAGE = `launch-probe.mjs - does the packaged app actually START? (row 144.)

Every other release gate reads an artifact. This one runs it: it launches the
packaged app for the CURRENT HOST platform in a throwaway profile and requires
its window to load and stay up with no crash output.

Usage:
  node tools/release/launch-probe.mjs <artifact-dir> [release-set] [options]

Arguments:
  <artifact-dir>        the staged release directory to probe
  [release-set]         release (default) or staging; reported, not gated on

Options:
  --timeout <seconds>   how long to wait for a loaded window (default 45).
                        An x64 app on an arm64 Mac gets at least 120 seconds.
  --expect-log <regex>  require this pattern in the app's combined output.
                        REPEATABLE, and NOT comma-split: a regex may contain
                        a comma. Nothing is required by default.
  --require-probed [n]  fail unless at least n artifacts were LAUNCHED
                        (default 1). For venues where the host and the lane
                        match by construction (CI), not for the release
                        machine, which holds artifacts for platforms it
                        cannot execute.
  --require-native <arm64|x64>
                        launch nothing under Rosetta 2, and fail unless a mac
                        app built for this CPU was launched. For the CI jobs
                        that split the mac zips between an Apple-chip and an
                        Intel runner, not for the release machine.
  -h, --help            print this and exit 0

A host missing a facility the probe needed refuses with exit 1: a macOS
launch with no logged-in Aqua session (an SSH shell has none), an x64 mac
artifact on Apple silicon with no Rosetta 2, or an app that dies for lack of
FUSE or an X display. A wrong-platform or wrong-architecture artifact, or a
headless Linux host with no display and no xvfb-run, reports NOT PROBED, is
counted apart from the passes, and a run that launched nothing prints a
standing banner saying so. "We did not look" must never read as "we looked
and it was fine".

Exit codes:
  0  every artifact this host could launch loaded its window
  1  an artifact died, crashed, or lacked a required pattern; this host is
     missing a facility it needed; or --require-probed or --require-native
     was not met
  2  the arguments are unusable
`;

if (invokedDirectly && process.argv.slice(2).some((a) => a === '--help' || a === '-h')) {
    process.stdout.write(USAGE);
    process.exit(0);
}

if (invokedDirectly) {
    const argv = process.argv.slice(2);
    const positional = [];
    const expect = [];
    let timeoutMs = 45000;
    let requireProbed = 0;
    let requireNative;
    for (let i = 0; i < argv.length; i += 1) {
        const a = argv[i];
        if (a === '--timeout') {
            const secs = Number(argv[i += 1]);
            if (!Number.isFinite(secs) || secs <= 0) {
                process.stderr.write(`launch-probe: --timeout wants a positive number of seconds, got '${argv[i]}'\n`);
                process.exit(2);
            }
            timeoutMs = Math.round(secs * 1000);
        } else if (a === '--expect-log') {
            const pattern = argv[i += 1];
            if (pattern === undefined) {
                process.stderr.write('launch-probe: --expect-log wants a regex\n');
                process.exit(2);
            }
            try {
                // js/regex-injection: deliberate no-op here. `--expect-log`
                // is a grep-style CLI flag whose whole job is letting the
                // operator pass a real regex to match against launch logs
                // (this is local release tooling, not a network-facing
                // input path); escaping it would defeat the flag's purpose.
                expect.push(new RegExp(pattern));
            } catch (err) {
                process.stderr.write(`launch-probe: --expect-log '${pattern}' is not a regex: ${String(err?.message || err)}\n`);
                process.exit(2);
            }
        } else if (a === '--require-probed') {
            // Optional count: `--require-probed` alone means one.
            const next = argv[i + 1];
            if (next !== undefined && /^\d+$/.test(next)) { requireProbed = Number(next); i += 1; } else { requireProbed = 1; }
        } else if (a === '--require-native') {
            requireNative = argv[i += 1];
            if (!['arm64', 'x64'].includes(requireNative)) {
                process.stderr.write(`launch-probe: --require-native wants arm64 or x64, got '${requireNative}'\n`);
                process.exit(2);
            }
        } else if (a.startsWith('-')) {
            process.stderr.write(`launch-probe: unknown option '${a}'\n`);
            process.exit(2);
        } else {
            positional.push(a);
        }
    }
    const [dir, releaseSet = 'release'] = positional;
    if (!dir) {
        process.stderr.write('usage: launch-probe.mjs <artifact-dir> [release-set] [--timeout s] [--expect-log rx] [--require-probed] [--require-native arch]\n');
        process.exit(2);
    }
    if (!['release', 'staging'].includes(releaseSet)) {
        process.stderr.write(`launch-probe: unknown release set '${releaseSet}'\n`);
        process.exit(2);
    }
    process.exit(await run(dir, { releaseSet, timeoutMs, expect, requireProbed, requireNative }));
}
