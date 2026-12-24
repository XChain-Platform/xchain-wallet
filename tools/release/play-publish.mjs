// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { createSign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { isInvokedDirectly } from './is-invoked-directly.mjs';
import { inspectStagedRelease } from './play-upload-check.mjs';

const PACKAGE = 'io.xchain.wallet.android';
const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const UPLOAD_API = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const PHONE_TRACK = 'production';
const WEAR_TRACK = 'wear:production';

const USAGE = `Usage:
  node tools/release/play-publish.mjs status
  node tools/release/play-publish.mjs release --dir <staged dir> --name <x.y.z> --tag <vX.Y.Z> --manifest <path> --fraction <0-1> [--dry-run]
  node tools/release/play-publish.mjs raise --name <x.y.z> --fraction <0-1>
  node tools/release/play-publish.mjs complete --name <x.y.z>
`;
const HELP = `${USAGE}
Publishes the staged Android set to Google Play through the Publisher API for
package ${PACKAGE}. Phone and Wear OS share the package; the phone AAB goes to
track "${PHONE_TRACK}" and the wear AAB to "${WEAR_TRACK}".
release validates the staged dir with play-upload-check first, uploads both
bundles in one edit, sets both tracks to a staged rollout, validates and
commits. --dry-run stops before the commit and deletes the edit.
If Play rejects a staged fraction on the wear track, wear alone falls back to a
full (completed) release and the output says so. If the wear track has never had
a release, its first release is always completed, since Play cannot stage it.
The service-account key is read from PLAY_API_KEY_PATH, default
~/.xchain-release/play-api-key.json. The key and token are never printed.
`;

const named = (r, name) => r.name === name || r.name === `(${name})` || (r.name ?? "").endsWith(` (${name})`);

class UsageError extends Error {}
class PlayError extends Error {}

export function parseArgs(argv) {
    const [command, ...rest] = argv;
    const opts = { command };
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i];
        if (arg === '--dry-run') opts.dryRun = true;
        else if (arg === '--dir' || arg === '--name' || arg === '--tag'
            || arg === '--manifest' || arg === '--fraction') {
            if (i + 1 >= rest.length) throw new UsageError(`${arg} needs a value`);
            opts[arg.slice(2)] = rest[++i];
        } else throw new UsageError(`unknown argument ${arg}`);
    }
    return opts;
}

function parseFraction(value) {
    const fraction = Number(value);
    if (value === undefined || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) {
        throw new UsageError('--fraction must be a number above 0 and below 1');
    }
    return fraction;
}

function requireName(opts) {
    if (!opts.name || !/^\d+\.\d+\.\d+$/.test(opts.name)) throw new UsageError('--name must look like 0.344.0');
    return opts.name;
}

export function signJwt(key, now = Math.floor(Date.now() / 1000)) {
    const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
        iss: key.client_email,
        scope: 'https://www.googleapis.com/auth/androidpublisher',
        aud: TOKEN_URL,
        iat: now,
        exp: now + 600,
    })}`;
    return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')}`;
}

function client({ fetch, key }) {
    let token = null;
    async function auth() {
        if (token) return token;
        const res = await fetch(TOKEN_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signJwt(key) }),
        });
        const json = await res.json();
        if (!json.access_token) throw new PlayError(`token request failed: ${json.error ?? res.status} ${json.error_description ?? ''}`.trim());
        token = json.access_token;
        return token;
    }
    async function call(method, url, { json, raw } = {}) {
        const headers = { authorization: `Bearer ${await auth()}` };
        let body;
        if (json !== undefined) {
            headers['content-type'] = 'application/json';
            body = JSON.stringify(json);
        } else if (raw !== undefined) {
            headers['content-type'] = 'application/octet-stream';
            body = raw;
        }
        const res = await fetch(url, { method, headers, body });
        const text = await res.text();
        let data = {};
        try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 200) }; }
        return { ok: res.ok, status: res.status, data };
    }
    return { call };
}

function fail(what, res) {
    const msg = res.data?.error?.message ?? JSON.stringify(res.data).slice(0, 300);
    return new PlayError(`${what} failed (${res.status}): ${msg}`);
}

async function withEdit(api, fn) {
    const opened = await api.call('POST', `${API}/${PACKAGE}/edits`, { json: {} });
    if (!opened.ok || !opened.data.id) throw fail('edit open', opened);
    const edit = `${API}/${PACKAGE}/edits/${opened.data.id}`;
    let committed = false;
    try {
        return await fn(edit, () => { committed = true; });
    } finally {
        if (!committed) await api.call('DELETE', edit).catch(() => {});
    }
}

async function listTracks(api, edit) {
    const res = await api.call('GET', `${edit}/tracks`);
    if (!res.ok) throw fail('track list', res);
    return res.data.tracks ?? [];
}

function releaseLine(track, r) {
    return `${track} | ${r.name ?? '-'} | ${r.status} | codes ${(r.versionCodes ?? []).join(',')} | frac ${r.userFraction ?? '-'}`;
}

async function status(api, out) {
    await withEdit(api, async (edit) => {
        for (const t of await listTracks(api, edit)) for (const r of t.releases ?? []) out(releaseLine(t.track, r));
    });
    out('edit deleted (not committed)');
}

async function release(api, opts, { check, out }) {
    const name = requireName(opts);
    const fraction = parseFraction(opts.fraction);
    if (!opts.dir) throw new UsageError('--dir is required');
    if (!opts.tag) throw new UsageError('--tag is required');
    if (!opts.manifest) throw new UsageError('--manifest is required');
    if (opts.tag !== `v${name}`) throw new UsageError(`--tag must be v${name}`);
    const dir = resolve(opts.dir);
    const manifestPath = resolve(opts.manifest);

    const checked = await check(dir, { tag: opts.tag, manifestPath });
    if (checked.code !== 0) throw new PlayError(`staged dir failed play-upload-check:\n${checked.lines.join('\n')}`);
    if (checked.tag !== `v${name}`) throw new PlayError(`staged dir tag ${checked.tag || '(missing)'} does not match v${name}`);
    const phoneArtifact = checked.uploads?.find((entry) => entry.name.includes('-android-'));
    const wearArtifact = checked.uploads?.find((entry) => entry.name.includes('-wear-'));
    if (!phoneArtifact?.bytes || !wearArtifact?.bytes) {
        throw new PlayError('staged dir did not return verified phone and wear bundles');
    }

    await withEdit(api, async (edit, markCommitted) => {
        const tracks = await listTracks(api, edit);
        const known = new Set();
        for (const t of tracks) for (const r of t.releases ?? []) {
            for (const c of r.versionCodes ?? []) known.add(String(c));
            if ([PHONE_TRACK, WEAR_TRACK].includes(t.track) && named(r, name)) {
                throw new PlayError(`release ${name} already exists on ${t.track}`);
            }
        }
        const bundles = await api.call('GET', `${edit}/bundles`);
        if (bundles.ok) for (const b of bundles.data.bundles ?? []) known.add(String(b.versionCode));

        const codes = {};
        for (const [label, artifact] of [['phone', phoneArtifact], ['wear', wearArtifact]]) {
            const up = await api.call('POST', `${UPLOAD_API}/${PACKAGE}/edits/${edit.split('/').pop()}/bundles?uploadType=media`, { raw: artifact.bytes });
            if (!up.ok) {
                const dup = /version ?code|already/i.test(JSON.stringify(up.data));
                throw dup ? new PlayError(`${label} bundle ${artifact.name} refused, versionCode already exists on Play: ${up.data?.error?.message ?? ''}`) : fail(`${label} bundle upload`, up);
            }
            const code = String(up.data.versionCode);
            if (known.has(code)) throw new PlayError(`${label} versionCode ${code} already exists on Play`);
            known.add(code);
            codes[label] = code;
            out(`uploaded ${artifact.name} versionCode ${code}`);
        }

        const staged = (code) => [{ name, status: 'inProgress', userFraction: fraction, versionCodes: [code] }];
        const phone = await api.call('PUT', `${edit}/tracks/${PHONE_TRACK}`, { json: { track: PHONE_TRACK, releases: staged(codes.phone) } });
        if (!phone.ok) throw fail(`${PHONE_TRACK} track update`, phone);
        out(`${PHONE_TRACK}: ${name} inProgress fraction ${fraction} code ${codes.phone}`);

        // Play refuses a staged rollout as the first release on a track, but only at
        // edit:validate, so a track with no release yet is set to completed up front.
        const wearHasRelease = tracks.some((t) => t.track === WEAR_TRACK && (t.releases ?? []).some((r) => (r.versionCodes ?? []).length > 0));
        if (!wearHasRelease) {
            const first = await api.call('PUT', `${edit}/tracks/${WEAR_TRACK}`, { json: { track: WEAR_TRACK, releases: [{ name, status: 'completed', versionCodes: [codes.wear] }] } });
            if (!first.ok) throw fail(`${WEAR_TRACK} track update`, first);
            out(`${WEAR_TRACK}: ${name} completed (first release on the track cannot be staged) code ${codes.wear}`);
        } else {
            let wear = await api.call('PUT', `${edit}/tracks/${WEAR_TRACK}`, { json: { track: WEAR_TRACK, releases: staged(codes.wear) } });
            if (wear.ok) {
                out(`${WEAR_TRACK}: ${name} inProgress fraction ${fraction} code ${codes.wear}`);
            } else {
                out(`${WEAR_TRACK}: Play rejected staged fraction (${wear.status}); falling back to completed for wear only`);
                wear = await api.call('PUT', `${edit}/tracks/${WEAR_TRACK}`, { json: { track: WEAR_TRACK, releases: [{ name, status: 'completed', versionCodes: [codes.wear] }] } });
                if (!wear.ok) throw fail(`${WEAR_TRACK} track update`, wear);
                out(`${WEAR_TRACK}: ${name} completed (full release, fallback) code ${codes.wear}`);
            }
        }

        const valid = await api.call('POST', `${edit}:validate`);
        if (!valid.ok) throw fail('edit validate', valid);
        out('edit validated');
        if (opts.dryRun) {
            out('dry run: not committing; edit deleted');
            return;
        }
        const commit = await api.call('POST', `${edit}:commit`);
        if (!commit.ok) throw fail('edit commit', commit);
        markCommitted();
        out(`committed ${name}`);
    });
}

async function change(api, opts, { out }, mutate, label) {
    const name = requireName(opts);
    await withEdit(api, async (edit, markCommitted) => {
        const tracks = await listTracks(api, edit);
        const updates = [];
        for (const trackName of [PHONE_TRACK, WEAR_TRACK]) {
            const found = tracks.find((t) => t.track === trackName)?.releases?.find((r) => named(r, name));
            if (!found) throw new PlayError(`release ${name} is not on ${trackName}`);
            updates.push([trackName, mutate(found, trackName)]);
        }
        for (const [trackName, rel] of updates) {
            const res = await api.call('PUT', `${edit}/tracks/${trackName}`, { json: { track: trackName, releases: [rel] } });
            if (!res.ok) throw fail(`${trackName} track update`, res);
            out(`${trackName}: ${name} ${label(rel)}`);
        }
        const valid = await api.call('POST', `${edit}:validate`);
        if (!valid.ok) throw fail('edit validate', valid);
        const commit = await api.call('POST', `${edit}:commit`);
        if (!commit.ok) throw fail('edit commit', commit);
        markCommitted();
        out('committed');
    });
}

function raise(api, opts, deps) {
    const fraction = parseFraction(opts.fraction);
    return change(api, opts, deps, (r, trackName) => {
        if (r.status !== 'inProgress') {
            if (trackName === WEAR_TRACK && r.status === 'completed') return r;
            throw new PlayError(`release ${opts.name} on ${trackName} is ${r.status}, not inProgress`);
        }
        return { ...r, userFraction: fraction };
    }, (r) => (r.status === 'inProgress' ? `fraction ${r.userFraction}` : r.status));
}

function complete(api, opts, deps) {
    return change(api, opts, deps, (r) => {
        const { userFraction, ...rest } = r;
        return { ...rest, status: 'completed' };
    }, (r) => r.status);
}

async function defaultCheck(dir, { tag, manifestPath }) {
    try {
        const checked = await inspectStagedRelease(dir, { tag, manifestPath });
        const lines = checked.ok ? [] : checked.problems.map((problem) => `problem: ${problem}`);
        return { ...checked, code: checked.ok ? 0 : 1, lines };
    } catch (error) {
        return { code: 1, lines: [`problem: ${error.message}`], uploads: [] };
    }
}

async function defaultKey() {
    const path = process.env.PLAY_API_KEY_PATH || join(homedir(), '.xchain-release', 'play-api-key.json');
    return JSON.parse(await readFile(path, 'utf8'));
}

export async function main(argv, {
    fetch: fetchImpl = globalThis.fetch,
    readKey = defaultKey,
    check = defaultCheck,
    stdout = process.stdout,
    stderr = process.stderr,
} = {}) {
    if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
        (argv.length === 0 ? stderr : stdout).write(argv.length === 0 ? USAGE : HELP);
        return argv.length === 0 ? 2 : 0;
    }
    const out = (line) => stdout.write(`${line}\n`);
    try {
        const opts = parseArgs(argv);
        if (!['status', 'release', 'raise', 'complete'].includes(opts.command)) throw new UsageError(`unknown command ${opts.command}`);
        if (opts.command === 'release') {
            requireName(opts); parseFraction(opts.fraction);
        }
        const api = client({ fetch: fetchImpl, key: await readKey() });
        const deps = { check, out };
        if (opts.command === 'status') await status(api, out);
        else if (opts.command === 'release') await release(api, opts, deps);
        else if (opts.command === 'raise') await raise(api, opts, deps);
        else await complete(api, opts, deps);
        return 0;
    } catch (error) {
        if (error instanceof UsageError) {
            stderr.write(`${error.message}\n${USAGE}`);
            return 2;
        }
        stderr.write(`error: ${error.message}\n`);
        return 1;
    }
}

if (isInvokedDirectly(import.meta.url)) {
    process.exitCode = await main(process.argv.slice(2));
}
