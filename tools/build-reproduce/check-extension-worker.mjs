// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// check-extension-worker.mjs - the BUILT extension's service worker starts.
//
// A module worker that cannot link (for example a bare specifier the bundler
// left external) never runs a line, and the popup waits on "Reconnecting to
// wallet" forever. The build still exits 0, chrome://extensions lists no
// error, and a console capture sees nothing, because a link failure is not a
// console call. It shows only as a CDP `Runtime.exceptionThrown` on a session
// attached before the worker's first statement.
//
// So this probe starts Playwright's pinned Chromium with no extension loaded,
// turns on auto-attach with waitForDebuggerOnStart, and only then loads the
// unpacked build over CDP (Extensions.loadUnpacked). The worker is therefore
// paused before it evaluates anything, whatever the timing. It fails on:
//   - any exception the worker throws (link-time or later);
//   - chrome.runtime.onMessage, chrome.runtime.onConnect or
//     chrome.alarms.onAlarm without a listener;
//   - a popup that never leaves the background-connection screen.
//
// The input is copied into a work directory before Chromium sees it, so the
// directory a release step zips next is never touched. Every host but
// loopback fails to resolve (HOST_BLOCK_ARG), so the probe reads no live host.
//
// Usage:
//   node tools/build-reproduce/check-extension-worker.mjs <dist-dir | extension.zip>
//        [--work-dir <dir>] [--json <file>]
//   node tools/build-reproduce/check-extension-worker.mjs --self-test [--work-dir <dir>]
//
// --self-test runs the probe on three small planted extensions (a worker that
// fails to link, a worker missing two listeners, a healthy one) and exits 1
// unless the first two go red and the third goes green.
//
// Exit 0 green, 1 red, 2 usage or environment error.

import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOST_BLOCK_ARG } from '../../test/e2e/host-block.js';

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** The listeners a worker must have registered by the time it settles. */
export const REQUIRED_LISTENERS = Object.freeze({
    onMessage: 'chrome.runtime.onMessage',
    onConnect: 'chrome.runtime.onConnect',
    onAlarm: 'chrome.alarms.onAlarm',
});

/** The line the wallet's worker logs once its listeners are on (background.js). */
export const READY_LINE = /background service worker ready/;

/** The popup's "background not answering" screen (popup/backgroundConnection.jsx). */
export const CONNECTION_STATE_SELECTOR = '.popup-background-connection';

const LISTENER_EXPRESSION = `({
    onMessage: chrome.runtime.onMessage.hasListeners(),
    onConnect: chrome.runtime.onConnect.hasListeners(),
    onAlarm: !!(chrome.alarms && chrome.alarms.onAlarm && chrome.alarms.onAlarm.hasListeners()),
})`;

const POPUP_EXPRESSION = `({
    connectionState: !!document.querySelector(${JSON.stringify(CONNECTION_STATE_SELECTOR)}),
    text: (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ').trim(),
})`;

/**
 * Chromium switches for one probe run. No --load-extension: the build is
 * loaded over CDP after auto-attach is on, which is what makes the attach
 * happen before the worker's first statement.
 */
export function chromiumArgs({ profileDir }) {
    return [
        '--headless',
        '--use-mock-keychain',
        '--password-store=basic',
        '--no-sandbox',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-gpu',
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-sync',
        `--user-data-dir=${profileDir}`,
        '--remote-debugging-pipe',
        '--enable-unsafe-extension-debugging',
        HOST_BLOCK_ARG,
        'about:blank',
    ];
}

/**
 * Turn one observation into a verdict.
 *
 * @param {object} obs
 * @param {string|null} obs.workerUrl            the worker target, if one appeared
 * @param {boolean} obs.attachedBeforeStart      the session caught it paused before its first statement
 * @param {string[]} obs.exceptions              Runtime.exceptionThrown texts from the worker
 * @param {object|null} obs.listeners            { onMessage, onConnect, onAlarm } booleans
 * @param {string|null} obs.listenerError        why the listeners could not be read
 * @param {object|null} obs.popup                { connectionState, text } at the end of the wait
 * @param {string|null} obs.popupError           why the popup could not be read
 * @returns {{ ok: boolean, failures: string[] }}
 */
export function judgeWorkerStart(obs) {
    const failures = [];
    if (!obs.workerUrl) {
        failures.push('no service worker target appeared for the extension');
    } else if (!obs.attachedBeforeStart) {
        failures.push('the probe attached after the worker had started, so a link-time exception could be missed');
    }
    for (const text of obs.exceptions ?? []) {
        failures.push(`the service worker threw: ${text}`);
    }
    if (!obs.listeners) {
        failures.push(`the service worker's listeners could not be read: ${obs.listenerError ?? 'worker gone'}`);
    } else {
        for (const [key, name] of Object.entries(REQUIRED_LISTENERS)) {
            if (obs.listeners[key] !== true) failures.push(`${name} has no listener`);
        }
    }
    if (!obs.popup) {
        failures.push(`the popup could not be read: ${obs.popupError ?? 'no popup'}`);
    } else if (obs.popup.connectionState) {
        failures.push(`the popup is stuck on the background-connection screen: "${obs.popup.text.slice(0, 160)}"`);
    } else if (!obs.popup.text) {
        failures.push('the popup rendered no text');
    }
    return { ok: failures.length === 0, failures };
}

/** Resolve the pinned Playwright's Chromium, or explain how to get it. */
export function chromiumExecutable({ root = repoRoot } = {}) {
    const requireFromRoot = createRequire(join(root, 'package.json'));
    const { chromium } = requireFromRoot('playwright-core');
    const exe = chromium.executablePath();
    if (!existsSync(exe)) {
        throw new Error(`Playwright's Chromium is not installed at ${exe}; run \`pnpm exec playwright install chromium\``);
    }
    return exe;
}

const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** A minimal CDP client over --remote-debugging-pipe (fd 3 in, fd 4 out). */
function pipeClient(child) {
    const toBrowser = child.stdio[3];
    const fromBrowser = child.stdio[4];
    const pending = new Map();
    const listeners = [];
    let nextId = 1;
    let buffer = '';
    fromBrowser.setEncoding('utf8');
    fromBrowser.on('data', (chunk) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf('\0')) !== -1) {
            const msg = JSON.parse(buffer.slice(0, end));
            buffer = buffer.slice(end + 1);
            if (msg.id && pending.has(msg.id)) {
                const { done, fail, method } = pending.get(msg.id);
                pending.delete(msg.id);
                if (msg.error) fail(new Error(`${method}: ${msg.error.message}`));
                else done(msg.result);
            } else {
                for (const fn of listeners) fn(msg);
            }
        }
    });
    return {
        send(method, params = {}, sessionId) {
            return new Promise((done, fail) => {
                const id = nextId++;
                pending.set(id, { done, fail, method });
                toBrowser.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
            });
        },
        on(fn) { listeners.push(fn); },
    };
}

async function withTimeout(promise, ms, what) {
    let timer;
    const timeout = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(`${what} timed out after ${ms} ms`)), ms); });
    try {
        return await Promise.race([promise, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

/** Copy a dist directory, or unzip a packaged extension, into `dest`. */
function stageExtension(input, dest) {
    // A reused directory would mix an earlier build's files into this one.
    if (existsSync(dest)) throw new Error(`${dest} already exists; give a fresh --work-dir`);
    if (statSync(input).isDirectory()) {
        cpSync(input, dest, { recursive: true });
    } else if (input.endsWith('.zip')) {
        mkdirSync(dest, { recursive: true });
        execFileSync('unzip', ['-q', input, '-d', dest], { stdio: ['ignore', 'inherit', 'inherit'] });
    } else {
        throw new Error(`${input} is neither a directory nor a .zip`);
    }
    const manifestPath = join(dest, 'manifest.json');
    if (!existsSync(manifestPath)) throw new Error(`${input} holds no manifest.json`);
    return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

/**
 * Load one unpacked extension and observe its worker and popup.
 * Returns { obs, events, extensionId } without judging.
 */
export async function observeExtension(extDir, manifest, {
    workDir,
    exe = chromiumExecutable(),
    settleMs = 30000,
    popupTimeoutMs = 20000,
} = {}) {
    const workerFile = manifest.background?.service_worker;
    const popupFile = manifest.action?.default_popup;
    const profileDir = join(workDir, 'profile');
    mkdirSync(profileDir, { recursive: true });

    const child = spawn(exe, chromiumArgs({ profileDir }), { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    const exited = new Promise((done) => { child.once('exit', done); });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });

    const t0 = Date.now();
    const events = [];
    const note = (tag, text) => events.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${tag}: ${String(text).slice(0, 400)}`);
    const obs = {
        workerUrl: null,
        attachedBeforeStart: false,
        exceptions: [],
        listeners: null,
        listenerError: null,
        popup: null,
        popupError: null,
        readyLine: false,
    };
    let extensionId = null;
    // Every extension worker that attaches is tracked by session, because
    // the attach can arrive before Extensions.loadUnpacked replies with the
    // id. The loaded extension's worker is picked out once the id is known.
    const workers = new Map();
    let workerSession = null;
    // Shutting the browser down makes in-flight chrome.* calls fail; that is
    // the probe's doing, not the build's, so nothing after it is recorded.
    let closing = false;
    const cdp = pipeClient(child);

    cdp.on(async (msg) => {
        if (closing) return;
        if (msg.method === 'Target.attachedToTarget') {
            const { sessionId, targetInfo, waitingForDebugger } = msg.params;
            const isWorker = targetInfo.type === 'service_worker'
                && workerFile
                && targetInfo.url.startsWith('chrome-extension://')
                && targetInfo.url.endsWith(`/${workerFile}`);
            if (isWorker && !workers.has(sessionId)) {
                workers.set(sessionId, {
                    url: targetInfo.url,
                    attachedBeforeStart: waitingForDebugger === true,
                    exceptions: [],
                    readyLine: false,
                });
                note('attach', `${targetInfo.url} waitingForDebugger=${waitingForDebugger}`);
                await cdp.send('Runtime.enable', {}, sessionId).catch(() => {});
                await cdp.send('Log.enable', {}, sessionId).catch(() => {});
            }
            await cdp.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {});
        } else if (msg.sessionId && workers.has(msg.sessionId)) {
            const w = workers.get(msg.sessionId);
            if (msg.method === 'Runtime.exceptionThrown') {
                const d = msg.params.exceptionDetails;
                const text = `${d.exception?.description ?? d.text} @${d.url ?? ''}:${d.lineNumber}`;
                w.exceptions.push(text);
                note('worker EXCEPTION', text);
            } else if (msg.method === 'Runtime.consoleAPICalled') {
                const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
                if (READY_LINE.test(text)) w.readyLine = true;
                note(`worker console.${msg.params.type}`, text);
            } else if (msg.method === 'Log.entryAdded') {
                note(`worker log.${msg.params.entry.level}`, msg.params.entry.text);
            }
        } else if (msg.method === 'Target.detachedFromTarget' && workers.has(msg.params.sessionId)) {
            note('detach', workers.get(msg.params.sessionId).url);
        }
    });

    const ours = () => {
        for (const [sessionId, w] of workers) {
            if (extensionId && w.url === `chrome-extension://${extensionId}/${workerFile}`) return [sessionId, w];
        }
        return [null, null];
    };

    try {
        await withTimeout(cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }), 15000, 'CDP connect');
        await cdp.send('Target.setDiscoverTargets', { discover: true });
        const loaded = await withTimeout(cdp.send('Extensions.loadUnpacked', { path: extDir }), 15000, 'Extensions.loadUnpacked');
        extensionId = loaded.id;
        note('loaded', extensionId);

        // Wait for the worker to attach, then for it to either log that it is
        // ready or throw, with a deadline wide enough for a slow runner. A
        // worker that does neither is read at the deadline anyway.
        const deadline = Date.now() + settleMs;
        while (Date.now() < deadline) {
            const [, w] = ours();
            if (w && (w.readyLine || w.exceptions.length)) break;
            await sleep(100);
        }
        await sleep(1000);
        const [sessionId, w] = ours();
        workerSession = sessionId;
        if (w) {
            obs.workerUrl = w.url;
            obs.attachedBeforeStart = w.attachedBeforeStart;
            obs.exceptions = w.exceptions;
            obs.readyLine = w.readyLine;
        }

        if (workerSession) {
            try {
                const r = await withTimeout(cdp.send('Runtime.evaluate', { expression: LISTENER_EXPRESSION, returnByValue: true }, workerSession), 5000, 'listener read');
                if (r.exceptionDetails) obs.listenerError = r.exceptionDetails.exception?.description ?? r.exceptionDetails.text;
                else obs.listeners = r.result.value;
            } catch (err) {
                obs.listenerError = err.message;
            }
        } else {
            obs.listenerError = 'no worker session';
        }

        if (!popupFile) {
            obs.popupError = 'the manifest names no action.default_popup';
        } else {
            const { targetId } = await cdp.send('Target.createTarget', { url: `chrome-extension://${extensionId}/${popupFile}` });
            const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
            await cdp.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {});
            // Ready means the popup left the connection screen and showed
            // something, and stayed there for three reads in a row.
            let steady = 0;
            const deadline = Date.now() + popupTimeoutMs;
            while (Date.now() < deadline && steady < 3) {
                await sleep(500);
                try {
                    const r = await cdp.send('Runtime.evaluate', { expression: POPUP_EXPRESSION, returnByValue: true }, sessionId);
                    obs.popup = r.result.value;
                    steady = obs.popup.text && !obs.popup.connectionState ? steady + 1 : 0;
                } catch (err) {
                    obs.popupError = err.message;
                }
            }
            note('popup', `${obs.popup?.connectionState ? 'CONNECTION SCREEN ' : ''}${obs.popup?.text?.slice(0, 160) ?? ''}`);
        }
    } catch (err) {
        obs.popupError ??= err.message;
        obs.listenerError ??= err.message;
        note('probe error', `${err.message}${stderr ? ` | chromium stderr: ${stderr.slice(-600)}` : ''}`);
    } finally {
        closing = true;
        cdp.send('Browser.close').catch(() => {});
        const closed = await Promise.race([exited.then(() => true), sleep(5000).then(() => false)]);
        if (!closed) child.kill('SIGKILL');
    }
    return { obs, events, extensionId };
}

/** Stage, observe and judge one build. */
export async function probeExtension(input, { workDir, exe } = {}) {
    const extDir = join(workDir, 'extension');
    const manifest = stageExtension(resolve(input), extDir);
    const { obs, events, extensionId } = await observeExtension(extDir, manifest, { workDir, exe });
    return { input: resolve(input), version: manifest.version, extensionId, ...judgeWorkerStart(obs), obs, events };
}

// --- self-test fixtures ------------------------------------------------

const FIXTURE_POPUP_HTML = '<!doctype html><meta charset="utf-8"><body><script type="module" src="popup.js"></script></body>';
const FIXTURE_POPUP_JS = `
chrome.runtime.sendMessage({ type: 'ping' }).then(
    () => { document.body.innerHTML = '<main>ready</main>'; },
    () => { document.body.innerHTML = '<section class="popup-background-connection"><h1>Reconnecting to wallet</h1></section>'; },
);
`;
const FIXTURE_LISTENERS = {
    onMessage: 'chrome.runtime.onMessage.addListener((m, s, reply) => { reply({ ok: true }); });',
    onConnect: 'chrome.runtime.onConnect.addListener(() => {});',
    onAlarm: 'chrome.alarms.onAlarm.addListener(() => {});',
};

export const SELF_TEST_CASES = Object.freeze([
    {
        name: 'dead-link',
        expect: 'red',
        mustName: 'bitcoinjs-lib/src/cjs/bufferutils.cjs',
        worker: `import 'bitcoinjs-lib/src/cjs/bufferutils.cjs';\n${Object.values(FIXTURE_LISTENERS).join('\n')}\n`,
    },
    {
        name: 'missing-listeners',
        expect: 'red',
        mustName: 'chrome.runtime.onConnect has no listener',
        // Logs the ready line anyway: the line alone must not pass a worker.
        worker: `${FIXTURE_LISTENERS.onMessage}\nconsole.log('[xchain] background service worker ready');\n`,
    },
    {
        name: 'healthy',
        expect: 'green',
        worker: `${Object.values(FIXTURE_LISTENERS).join('\n')}\nconsole.log('[xchain] background service worker ready');\n`,
    },
]);

function writeFixture(dir, worker) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
        manifest_version: 3,
        name: 'worker probe fixture',
        version: '0.0.1',
        permissions: ['alarms'],
        background: { service_worker: 'background.js', type: 'module' },
        action: { default_popup: 'popup.html' },
    }));
    writeFileSync(join(dir, 'background.js'), worker);
    writeFileSync(join(dir, 'popup.html'), FIXTURE_POPUP_HTML);
    writeFileSync(join(dir, 'popup.js'), FIXTURE_POPUP_JS);
}

export async function selfTest({ workDir, exe }) {
    const problems = [];
    for (const c of SELF_TEST_CASES) {
        const src = join(workDir, `fixture-${c.name}`);
        writeFixture(src, c.worker);
        const result = await probeExtension(src, { workDir: join(workDir, `run-${c.name}`), exe });
        const got = result.ok ? 'green' : 'red';
        console.log(`self-test ${c.name}: ${got.toUpperCase()}${result.ok ? '' : ` (${result.failures.join('; ')})`}`);
        if (got !== c.expect) problems.push(`${c.name} went ${got}, expected ${c.expect}`);
        if (c.mustName && !result.failures.some((f) => f.includes(c.mustName))) {
            problems.push(`${c.name} did not name "${c.mustName}"`);
        }
    }
    return problems;
}

// --- CLI ---------------------------------------------------------------

function parseArgs(argv) {
    const opts = { input: null, workDir: null, json: null, selfTest: false };
    for (let i = 0; i < argv.length; i += 1) {
        const a = argv[i];
        if (a === '--work-dir') opts.workDir = argv[++i];
        else if (a === '--json') opts.json = argv[++i];
        else if (a === '--self-test') opts.selfTest = true;
        else if (!a.startsWith('--') && !opts.input) opts.input = a;
        else throw new Error(`unknown argument: ${a}`);
    }
    if (!opts.selfTest && !opts.input) throw new Error('missing <dist-dir | extension.zip>');
    return opts;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
    let opts;
    let exe;
    try {
        opts = parseArgs(process.argv.slice(2));
        exe = chromiumExecutable();
    } catch (err) {
        console.error(`check-extension-worker: ${err.message}`);
        console.error('usage: check-extension-worker.mjs <dist-dir | extension.zip> [--work-dir <dir>] [--json <file>]');
        console.error('       check-extension-worker.mjs --self-test [--work-dir <dir>]');
        process.exit(2);
    }
    const workDir = resolve(opts.workDir ?? mkdtempSync(join(tmpdir(), 'xchain-worker-probe-')));
    mkdirSync(workDir, { recursive: true });
    // A run copies the whole build plus a browser profile (tens of MB) and the
    // local gate runs this on every push, so a temporary directory this run
    // created is removed once it is green. A red run keeps it for its report;
    // a --work-dir the caller named is never removed.
    const cleanUpIfGreen = () => {
        if (!opts.workDir) rmSync(workDir, { recursive: true, force: true });
    };

    if (opts.selfTest) {
        let problems;
        try {
            problems = await selfTest({ workDir, exe });
        } catch (err) {
            console.error(`check-extension-worker: ${err.message}`);
            process.exit(2);
        }
        if (problems.length) {
            for (const p of problems) console.error(`FAIL self-test: ${p}`);
            process.exit(1);
        }
        console.log('OK - the worker probe goes red on a dead worker and on missing listeners, and green on a healthy one');
        cleanUpIfGreen();
        process.exit(0);
    }

    let result;
    try {
        result = await probeExtension(opts.input, { workDir, exe });
    } catch (err) {
        console.error(`check-extension-worker: ${err.message}`);
        process.exit(2);
    }
    const report = JSON.stringify(result, null, 2);
    writeFileSync(join(workDir, 'report.json'), report);
    if (opts.json) writeFileSync(opts.json, report);
    for (const line of result.events) console.log(`  ${line}`);
    if (!result.ok) {
        for (const f of result.failures) console.error(`FAIL ${f}`);
        console.error(`FAIL - the extension service worker in ${result.input} does not start cleanly (report: ${join(workDir, 'report.json')})`);
        process.exit(1);
    }
    console.log(`OK - extension ${result.version} service worker started with no exception, listeners registered, popup ready`);
    cleanUpIfGreen();
}
