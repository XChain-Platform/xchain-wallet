// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §7.5, stage 5: the staging rehearsal, RUN.
//
// It stands up a real staging feed - real artifacts, real pointers, a real
// GPG-signed manifest - and drives `rehearse.mjs` over it exactly as a
// release would, then drives every way the rehearsal is supposed to
// REFUSE. A rehearsal harness that only passes is worth nothing: the
// whole point of the stage is to fail a release, so each refusal is
// tested by breaking the feed in one specific way and checking the
// failure names that way and not something adjacent.
//
// TWO HONEST DEVIATIONS FROM A LIVE REHEARSAL, both stated rather than
// papered over:
//
//   TLS. `updateVerify.js` requires an https feed base, correctly. The
//   fixture serves plain HTTP on localhost and injects a fetch that maps
//   the https base onto it, so every layer above the socket is the real
//   one. The https REQUIREMENT itself is tested separately below, against
//   the unmapped function, because that requirement is load-bearing:
//   the production staging feed is currently served on :80 only.
//
//   The swap. Whether the downloaded artifact replaces the running app is
//   an OS-level fact that no test in this process can observe. That half
//   is the human attestation, and what is tested here is that the record
//   cannot claim it without one.

import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

import {
    artifactArch,
    parseUpdateInfo,
    selectFileForArch,
    probeLane,
    assertRecord,
    swapRequirement,
    resolvedPackageEntries,
    bootstrapOsesAt,
    previousPublishedTag,
    resolveProdFeed,
    RECORD_VERSION,
    deviceInstalledArch,
    laneDeviceCannotWitness,
    swapExercisesLane,
    swapIsSameVersion,
    makeSwapCheck,
    makeWatchingWaiver,
    WATCHING_WAIVER_TAGS,
} from '../../../tools/release/rehearse.mjs';
import { LANES, ALL_OS_TRIGGER_PACKAGES, deviceNamesCiRunner } from '../../../tools/release/rehearsal-matrix.mjs';
import { pointerNameFor } from '../../../tools/release/update-info.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');

if (spawnSync('gpg', ['--version'], { encoding: 'utf8' }).status !== 0) {
    process.stderr.write('rehearsal.smoke.js: SKIPPED - gpg is not installed\n');
    process.exit(0);
}

const TAG = 'v0.333.1';
const VERSION = '0.333.1';
const CHANNEL = 'staging';

const work = mkdtempSync(join(tmpdir(), 'xchain-rehearse-'));
const gnupg = join(work, 'gnupg');
mkdirSync(gnupg, { recursive: true, mode: 0o700 });
const gpgEnv = { ...process.env, GNUPGHOME: gnupg };

execFileSync('gpg', ['--batch', '--quiet', '--passphrase', '', '--quick-generate-key',
    'XChain Rehearsal Smoke <smoke@example.invalid>', 'ed25519', 'sign', '0'], { env: gpgEnv });
const armoredKey = execFileSync('gpg', ['--armor', '--export'], { env: gpgEnv, encoding: 'utf8' });
const fingerprint = execFileSync('gpg', ['--list-keys', '--with-colons'],
    { env: gpgEnv, encoding: 'utf8' })
    .split('\n').find((l) => l.startsWith('fpr:')).split(':')[9];
const pinned = { armoredKey, fingerprint };

// The artifact names electron-builder produces under the arch-carrying
// patterns in electron-builder.config.cjs. They are spelled out rather
// than generated so that a change to those patterns shows up HERE, in a
// test about update selection, which is what they exist for.
const ARTIFACTS = {
    [`xchain-wallet-setup-${VERSION}-x64.exe`]: 'win-x64-bytes',
    [`xchain-wallet-setup-${VERSION}-arm64.exe`]: 'win-arm64-bytes',
    [`xchain-wallet-${VERSION}-x64-mac.zip`]: 'mac-x64-bytes',
    [`xchain-wallet-${VERSION}-arm64-mac.zip`]: 'mac-arm64-bytes',
    // The forced AppImage artifactName gives the x64 build its `x86_64`
    // token; an un-suffixed AppImage is one the signing gate refuses.
    [`xchain-wallet-${VERSION}-x86_64.AppImage`]: 'linux-x64-bytes',
    [`xchain-wallet-${VERSION}-arm64.AppImage`]: 'linux-arm64-bytes',
    // The debs are lanes too (§5, corrected 2026-08-02): DebUpdater
    // selects them out of these same two pointers and installs them with
    // `dpkg -i` under pkexec. The arch tokens are Debian's, not
    // electron-builder's - `amd64`, not `x64` - which is its own reason to
    // spell these names out here.
    [`xchain-wallet_${VERSION}_amd64.deb`]: 'linux-x64-deb-bytes',
    [`xchain-wallet_${VERSION}_arm64.deb`]: 'linux-arm64-deb-bytes',
};

// Spelled out by hand, but read through the signing gate's own arch rule, so
// a fixture name the gate would refuse to attribute fails here, not later.
for (const [name, label] of Object.entries(ARTIFACTS)) {
    const arch = execFileSync('bash', ['-c', 'lib="$1"; shift; . "$lib" && xr_artifact_arch "$1"',
        'arch-check', join(root, 'tools/release/lib.sh'), name], { encoding: 'utf8' }).trim();
    assert.equal(arch, label.split('-')[1],
        `fixture ${name} must carry the arch token lib.sh xr_artifact_arch reads (got '${arch}')`);
    assert.equal(artifactArch(name), arch, `${name} must have the same architecture in both gates`);
}
for (const [name, want] of [
    ['wallet-aarch64.AppImage', 'arm64'], ['wallet_armhf.deb', 'armv7l'],
    ['wallet-universal.zip', 'universal'], ['wallet-ia32.exe', 'ia32'],
    ['wallet.AppImage', null], ['wallet-other.exe', null],
]) assert.equal(artifactArch(name), want, `architecture of ${name}`);

function sha512b64(text) { return createHash('sha512').update(text).digest('base64'); }

// `lookup` is passed explicitly by cases that add files, so a mutation
// stays inside the feed it was made for. Sharing one mutable map across
// fixtures makes a later case pass or fail because of an earlier one.
function pointerBody(names, lookup = ARTIFACTS) {
    return [
        `version: ${VERSION}`,
        'files:',
        ...names.flatMap((n) => [
            `  - url: ${n}`,
            `    sha512: ${sha512b64(lookup[n])}`,
            `    size: ${Buffer.byteLength(lookup[n])}`,
        ]),
        `path: ${names[0]}`,
        `sha512: ${sha512b64(lookup[names[0]])}`,
        "releaseDate: '2026-07-31T00:00:00.000Z'",
        '',
    ].join('\n');
}

/**
 * Build a feed tree that mirrors the published layout.
 *
 * TWO HOOKS, AND THE DIFFERENCE BETWEEN THEM IS THE WHOLE TRUST MODEL:
 *
 *   mutate   runs BEFORE the manifest is written and signed. This is a
 *            different BUILD - whatever it does is covered by K1's
 *            signature, because the maintainer really did produce it.
 *            Used for the cases that are our own mistakes.
 *
 *   tamper   runs AFTER signing, so it changes only what the feed SERVES.
 *            This is an attacker who owns the feed host or the CDN and
 *            cannot forge K1. Used for the cases where the pointer and
 *            the payload agree with each other and with nothing else.
 *
 * A fixture that ran both before signing would have the maintainer
 * signing the attacker's file, which is not a threat model, it is a
 * test that always passes.
 */
function makeFeed(name, { mutate = () => {}, tamper = () => {} } = {}) {
    const dir = join(work, name);
    const desktop = join(dir, 'desktop');
    const hashes = join(dir, 'RELEASE_HASHES');
    mkdirSync(desktop, { recursive: true });
    mkdirSync(hashes, { recursive: true });

    const files = { ...ARTIFACTS };
    const pointers = {
        [`${CHANNEL}.yml`]: pointerBody([
            `xchain-wallet-setup-${VERSION}-x64.exe`,
            `xchain-wallet-setup-${VERSION}-arm64.exe`,
        ]),
        [`${CHANNEL}-mac.yml`]: pointerBody([
            `xchain-wallet-${VERSION}-x64-mac.zip`,
            `xchain-wallet-${VERSION}-arm64-mac.zip`,
        ]),
        // Each Linux pointer carries BOTH formats, which is what a real
        // build emits (verified against a two-arch packaged build,
        // 2026-08-02): one pointer serves the AppImage lane and the deb
        // lane, and the two are told apart by extension, not by arch.
        [`${CHANNEL}-linux.yml`]: pointerBody([
            `xchain-wallet-${VERSION}-x86_64.AppImage`,
            `xchain-wallet_${VERSION}_amd64.deb`,
        ]),
        [`${CHANNEL}-linux-arm64.yml`]: pointerBody([
            `xchain-wallet-${VERSION}-arm64.AppImage`,
            `xchain-wallet_${VERSION}_arm64.deb`,
        ]),
    };

    mutate({ files, pointers });

    // The manifest is written by lib.sh and signed by gpg, the same two
    // steps sign.sh runs. Hand-rolling it here would test this file's idea
    // of a manifest rather than the one the release path produces.
    const staged = join(work, `${name}-staged`);
    mkdirSync(staged, { recursive: true });
    for (const [n, body] of Object.entries(files)) writeFileSync(join(staged, n), body);
    execFileSync('bash', ['-c',
        `. "${join(root, 'tools/release/lib.sh')}" && `
        + `xr_write_manifest "${staged}" "${TAG}" "${'0'.repeat(40)}" `
        + '"2026-07-31T00:00:00Z" "enforced"'], { env: process.env });
    execFileSync('gpg', ['--batch', '--yes', '--armor', '--detach-sign',
        join(staged, 'RELEASE_HASHES.txt')], { env: gpgEnv });

    writeFileSync(join(hashes, `${TAG}.txt`), readFileSync(join(staged, 'RELEASE_HASHES.txt')));
    writeFileSync(join(hashes, `${TAG}.txt.asc`), readFileSync(join(staged, 'RELEASE_HASHES.txt.asc')));

    // Post-signature. Whatever this changes, K1 never saw.
    tamper({ files, pointers });

    for (const [n, body] of Object.entries(files)) writeFileSync(join(desktop, n), body);
    for (const [n, body] of Object.entries(pointers)) writeFileSync(join(desktop, n), body);
    return { dir, staged };
}

// A single origin serving whichever feed a case points it at.
let serving = null;
const server = createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
    // Read BEFORE writing the head. `writeHead(200).end(readFileSync(...))`
    // evaluates the argument after the header is already on the wire, so a
    // missing file becomes ERR_HTTP_HEADERS_SENT instead of a 404 - and the
    // 404 path is one of the things under test.
    let body;
    try {
        body = readFileSync(join(serving, rel));
    } catch {
        res.writeHead(404).end('nope');
        return;
    }
    res.writeHead(200).end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

// https on the outside, http on the wire. Everything the rehearsal
// actually checks lives above this line.
const FEED = 'https://feed.invalid/wallet/';
const mappedFetch = (url, init) => fetch(
    String(url).replace(FEED, `http://127.0.0.1:${port}/`), init,
);

const probeAll = (feedDir, opts = {}) => {
    serving = feedDir;
    return Promise.all(LANES.map((lane) => probeLane({
        lane, feedBase: FEED, channel: CHANNEL, tag: TAG, fetch: mappedFetch, pinned, ...opts,
    })));
};

// ------------------------------------------------------- the happy path

const good = makeFeed('feed-good');
{
    const results = await probeAll(good.dir);
    assert.equal(results.length, 8, 'every shipped lane is probed (four OS/arch pairs, '
        + 'plus the two Linux deb lanes that share the AppImage pointers)');
    for (const r of results) {
        assert.ok(r.ok, `lane ${r.id} passes: ${r.failed} ${r.reason}`);
        assert.equal(r.checks.signedManifest, 'ok', `${r.id} checked the signed manifest`);
        assert.equal(r.checks.selectedArch, r.arch, `${r.id} selected its own architecture`);
    }

    // Every lane resolved a DIFFERENT artifact, and each one carries its
    // own arch. This is the property that stops an x64 machine installing
    // an arm64 build; asserting only "it passed" would not notice two
    // lanes resolving to the same file.
    const selected = results.map((r) => r.selected);
    assert.equal(new Set(selected).size, 8, 'no two lanes resolve to the same artifact');
    // Linux x64 spells its arch per format: `x86_64` on the AppImage, Debian's
    // `amd64` on the deb, and neither contains the string `x64`.
    const LINUX_X64_TOKEN = { 'linux-x64-appimage': 'x86_64', 'linux-x64-deb': 'amd64' };
    for (const r of results) {
        const expected = LINUX_X64_TOKEN[r.id] ?? r.arch;
        assert.ok(r.selected.includes(expected),
            `${r.id} resolved ${r.selected}, which does not carry ${expected}`);
    }

    // The two multi-arch pointers must have resolved BY NAME. If either
    // fell back to list order it would still "work" today and break on
    // the first build that reordered its lanes.
    for (const id of ['win-x64', 'win-arm64', 'mac-x64', 'mac-arm64']) {
        const r = results.find((x) => x.id === id);
        assert.equal(r.checks.selection, 'by-arch', `${id} must resolve by name, not by order`);
        assert.equal(r.checks.candidates, 2, `${id} really did have a choice to get wrong`);
    }
    // The Linux lanes have one candidate each, with acceptance decided by
    // the independent architecture check. The two candidates in
    // `stable-linux.yml` are told apart by EXTENSION before arch is ever
    // considered, so an AppImage install can never fall back onto the deb
    // (which would be a root-privileged install of the wrong artifact).
    for (const id of ['linux-x64-appimage', 'linux-arm64-appimage',
        'linux-x64-deb', 'linux-arm64-deb']) {
        assert.equal(results.find((x) => x.id === id).checks.candidates, 1,
            `${id} sees exactly the one artifact of its own format`);
    }
    for (const [id, ext] of [['linux-x64-appimage', '.AppImage'], ['linux-x64-deb', '.deb'],
        ['linux-arm64-appimage', '.AppImage'], ['linux-arm64-deb', '.deb']]) {
        assert.ok(results.find((x) => x.id === id).selected.endsWith(ext),
            `${id} resolved its own format`);
    }
}

// ------------------------------------------------ each refusal, one by one

{
    // The stage-1 class: a pointer nothing fetches. Renaming the arm64
    // Linux pointer strands exactly one lane and no other.
    const feed = makeFeed('feed-missing-pointer', { mutate: ({ pointers }) => {
        delete pointers[`${CHANNEL}-linux-arm64.yml`];
    } });
    const results = await probeAll(feed.dir);
    const bad = results.filter((r) => !r.ok);
    // Two lanes, not one: `stable-linux-arm64.yml` is the only pointer the
    // arm64 AppImage AND the arm64 deb have. Losing it strands both, and
    // nothing else.
    assert.deepEqual(bad.map((r) => r.id).sort(),
        ['linux-arm64-appimage', 'linux-arm64-deb'],
        'exactly the lanes that read the deleted pointer fail');
    assert.ok(bad.every((r) => r.failed === 'pointer'));
}

{
    // The DD4 class, and the one that motivates the arch-carrying names:
    // strip the arch from the Windows filenames and both Windows lanes
    // collapse onto whichever file is listed first.
    const feed = makeFeed('feed-unarched', {
        // A BUILD change, not an attack: this is what electron-builder
        // emits under its own defaults, which is exactly how the bug
        // would arrive.
        mutate: ({ files, pointers }) => {
            const plain = `xchain-wallet-setup-${VERSION}.exe`;
            const other = `xchain-wallet-setup-${VERSION}-other.exe`;
            files[plain] = files[`xchain-wallet-setup-${VERSION}-x64.exe`];
            files[other] = files[`xchain-wallet-setup-${VERSION}-arm64.exe`];
            pointers[`${CHANNEL}.yml`] = pointerBody([plain, other], files);
        },
    });
    const results = await probeAll(feed.dir);
    for (const id of ['win-x64', 'win-arm64']) {
        const r = results.find((x) => x.id === id);
        assert.ok(!r.ok, `${id} must refuse a name-blind selection`);
        assert.equal(r.failed, 'selection');
        assert.match(r.reason, /fell back to the first of 2/);
    }
    assert.ok(results.filter((r) => r.os !== 'win32').every((r) => r.ok),
        'and no other lane is affected');
}

{
    const feed = makeFeed('feed-selection-architecture-mismatches', { mutate: ({ pointers }) => {
        pointers[`${CHANNEL}.yml`] = pointerBody([
            `xchain-wallet-setup-${VERSION}-arm64.exe`,
        ]);
        pointers[`${CHANNEL}-mac.yml`] = pointerBody([
            `xchain-wallet-${VERSION}-x64-mac.zip`,
        ]);
        pointers[`${CHANNEL}-linux.yml`] = pointerBody([
            `xchain-wallet-${VERSION}-arm64.AppImage`,
            `xchain-wallet_${VERSION}_arm64.deb`,
        ]);
        pointers[`${CHANNEL}-linux-arm64.yml`] = pointerBody([
            `xchain-wallet-${VERSION}-x86_64.AppImage`,
            `xchain-wallet_${VERSION}_amd64.deb`,
        ]);
    } });
    const results = await probeAll(feed.dir);
    const failed = results.filter((r) => !r.ok);
    assert.deepEqual(failed.map((r) => r.id).sort(), [
        'linux-arm64-appimage', 'linux-arm64-deb', 'linux-x64-appimage',
        'linux-x64-deb', 'mac-arm64', 'win-x64',
    ]);
    assert.ok(failed.every((r) => r.failed === 'selection'),
        `architecture mismatches must fail selection: ${JSON.stringify(failed, null, 2)}`);
}

{
    // A STRAY COMBINED INSTALLER ON THE FEED.
    //
    // The operator decided on 2026-08-01 to ship only the two per-arch
    // installers, and `nsis.buildUniversalInstaller: false` stops the
    // un-suffixed both-arch file being produced at all. The signing gate
    // refuses it if it ever returns.
    //
    // This case covers the window between those two: a feed that somehow
    // carries it anyway must not misroute anybody. It would be easy to
    // assume it does, because the generated yml's `path:` field names the
    // combined file - which reads, at a glance, as "every client gets the
    // 193M one". It does not: `getFileList` prefers `updateInfo.files` and
    // only falls back to `path` when `files` is absent, and `findFile`
    // then picks the first entry whose URL contains `process.arch`.
    //
    // Listed FIRST here on purpose: that is the position from which a
    // name-blind selection would hand it to everybody, so if selection
    // ever regresses to `first-listed`, this case fails.
    const feed = makeFeed('feed-stray-combined-installer', {
        mutate: ({ files, pointers }) => {
            const combined = `xchain-wallet-setup-${VERSION}.exe`;
            files[combined] = 'win-combined-both-arches-bytes';
            pointers[`${CHANNEL}.yml`] = pointerBody([
                combined,
                `xchain-wallet-setup-${VERSION}-x64.exe`,
                `xchain-wallet-setup-${VERSION}-arm64.exe`,
            ], files);
        },
    });
    const results = await probeAll(feed.dir);
    assert.ok(results.every((r) => r.ok),
        `every lane must still resolve with a stray combined installer present:\n${
            JSON.stringify(results.filter((r) => !r.ok), null, 2)}`);
    for (const [id, want] of [['win-x64', '-x64.exe'], ['win-arm64', '-arm64.exe']]) {
        const r = results.find((x) => x.id === id);
        assert.equal(r.checks.selection, 'by-arch',
            `${id} must select by arch, not fall back to the combined installer`);
        assert.ok(r.selected.endsWith(want),
            `${id} resolved to ${r.selected}, not its own installer`);
    }
}

{
    // The feed serves different bytes than the pointer claims.
    const feed = makeFeed('feed-swapped-bytes', {
        tamper: ({ files }) => {
            files[`xchain-wallet-${VERSION}-arm64-mac.zip`] = 'tampered';
        },
    });
    const results = await probeAll(feed.dir);
    const r = results.find((x) => x.id === 'mac-arm64');
    assert.equal(r.failed, 'sha512', `expected a hash failure, got ${r.failed}: ${r.reason}`);
}

{
    // A self-consistent lie: the pointer and the artifact agree, so the
    // sha512 check passes. Only the SIGNED manifest catches this, which
    // is the entire reason the S5 gate is in the loop.
    const feed = makeFeed('feed-consistent-lie', {
        tamper: ({ files, pointers }) => {
            const name = `xchain-wallet-${VERSION}-x86_64.AppImage`;
            files[name] = 'attacker-payload';
            // Rewritten to match, so the feed is internally consistent.
            // The deb entry is left honest, so this case also shows the
            // refusal is per-ARTIFACT: swapping one format's bytes must
            // not fail, or pass, the other format sharing the pointer.
            pointers[`${CHANNEL}-linux.yml`] = pointerBody(
                [name, `xchain-wallet_${VERSION}_amd64.deb`], files,
            );
        },
    });
    const results = await probeAll(feed.dir);
    const r = results.find((x) => x.id === 'linux-x64-appimage');
    assert.ok(!r.ok, 'a payload the pointer vouches for must still be refused');
    assert.equal(r.failed, 'verify');
    assert.match(r.reason, /does not match the signed hash/);
    assert.ok(results.find((x) => x.id === 'linux-x64-deb').ok,
        'the untouched deb sharing that pointer still passes');
}

{
    // The manifest is signed, but by the wrong key.
    const results = await probeAll(good.dir, { pinned: { armoredKey, fingerprint: 'A'.repeat(40) } });
    assert.ok(results.every((r) => r.failed === 'verify'), 'a wrong pinned fingerprint fails every lane');
}

{
    // The rehearsal is for a different version than the feed carries.
    serving = good.dir;
    const r = await probeLane({
        lane: LANES[0], feedBase: FEED, channel: CHANNEL, tag: 'v9.9.9', fetch: mappedFetch, pinned,
    });
    assert.equal(r.failed, 'version');
}

{
    // The https requirement, against the UNMAPPED function. Worth its own
    // case: the staging feed on the release host is served on :80 today, so this
    // is the error a first live rehearsal will actually hit.
    serving = good.dir;
    const r = await probeLane({
        lane: LANES[0],
        feedBase: `http://127.0.0.1:${port}/`,
        channel: CHANNEL,
        tag: TAG,
        pinned,
    });
    assert.equal(r.failed, 'manifest');
    assert.match(r.reason, /must be https/);
}

// --------------------------------------------------------- the yml parser

{
    assert.throws(() => parseUpdateInfo(''), /empty/);
    assert.throws(() => parseUpdateInfo('version: 1.0.0\n'), /lists no files/);
    assert.throws(
        () => parseUpdateInfo('version: 1.0.0\nfiles:\n  - url: a.exe\n    size: 1\n'),
        /no sha512/,
        'a file entry with no hash is refused rather than treated as unchecked',
    );

    const parsed = parseUpdateInfo(pointerBody([
        `xchain-wallet-setup-${VERSION}-x64.exe`,
        `xchain-wallet-setup-${VERSION}-arm64.exe`,
    ]));
    assert.equal(parsed.version, VERSION);
    assert.equal(parsed.files.length, 2, 'both arches parsed out of one pointer');
    assert.equal(parsed.files[1].size, Buffer.byteLength('win-arm64-bytes'));
}

{
    // Pinned against upstream's rule, not ours: `x64` is not a substring
    // of `arm64`, which is the only reason substring matching works at all
    // here. If that ever stopped holding, selection would silently invert.
    assert.ok(!'arm64'.includes('x64'));
    const files = [{ url: 'app-arm64.exe' }, { url: 'app-x64.exe' }];
    assert.equal(selectFileForArch(files, 'x64', 'exe').file.url, 'app-x64.exe');
    assert.equal(selectFileForArch(files, 'arm64', 'exe').file.url, 'app-arm64.exe');
    assert.equal(selectFileForArch(files, 'ia32', 'exe').selection, 'first-listed');
    assert.equal(selectFileForArch(files, 'x64', 'dmg').selection, 'none');
}

// -------------------------------------------------------- pointer naming

{
    assert.equal(pointerNameFor({ channel: 'stable', os: 'win32' }), 'stable.yml');
    assert.equal(pointerNameFor({ channel: 'stable', os: 'darwin' }), 'stable-mac.yml');
    assert.equal(pointerNameFor({ channel: 'stable', os: 'linux', arch: 'x64' }), 'stable-linux.yml');
    assert.equal(pointerNameFor({ channel: 'stable', os: 'linux', arch: 'arm64' }),
        'stable-linux-arm64.yml');
    // Upstream special-cases armv7l to `-arm`. If the DD1 lane is ever
    // taken up, getting this wrong strands it silently.
    assert.equal(pointerNameFor({ channel: 'stable', os: 'linux', arch: 'armv7l' }),
        'stable-linux-arm.yml');
    assert.equal(pointerNameFor({ channel: 'staging', os: 'darwin' }), 'staging-mac.yml');
}

// ----------------------------------------------------------- the record

const MANIFEST_SHA = 'a'.repeat(64);
const baseRecord = {
    'record-version': RECORD_VERSION,
    tag: TAG,
    'prod-manifest-sha256': MANIFEST_SHA,
    'swap-requirement': 'one-os',
    'requirement-reason': 'test',
    'pinned-key-override': null,
    lanes: LANES.map((l) => ({ id: l.id, ok: true })),
    swaps: [{ lane: 'mac-arm64', device: 'Mac Studio', from: '0.333.0' }],
};
const check = (over) => assertRecord({
    record: { ...baseRecord, ...over }, tag: TAG, prodManifestSha256: MANIFEST_SHA,
});

{
    assert.ok(check({}).ok, 'a complete record passes');

    assert.match(check({ tag: 'v0.1.0' }).problems.join(' '), /record is for v0\.1\.0/);

    // The binding that makes a record unreusable across a re-cut.
    const recut = assertRecord({ record: baseRecord, tag: TAG, prodManifestSha256: 'b'.repeat(64) });
    assert.ok(!recut.ok);
    assert.match(recut.problems.join(' '), /different production manifest/);

    assert.match(check({ swaps: [] }).problems.join(' '), /no observed swap on any OS/,
        'feed-side probes alone are not a rehearsal');

    // One OS is not enough when the release touches the updater.
    const strict = check({ 'swap-requirement': 'all-os' });
    assert.ok(!strict.ok);
    assert.match(strict.problems.join(' '), /win32 has none/);
    assert.match(strict.problems.join(' '), /linux has none/);
    assert.ok(!strict.problems.join(' ').includes('darwin has none'),
        'and the OS that WAS swapped is not complained about');

    assert.match(check({ lanes: baseRecord.lanes.slice(1) }).problems.join(' '), /no result for lane/);
    assert.match(
        check({ lanes: [{ id: 'win-x64', ok: false, failed: 'pointer', reason: '404' }] })
            .problems.join(' '),
        /lane win-x64 failed at pointer/,
    );
    assert.match(check({ 'pinned-key-override': { fingerprint: 'x' } }).problems.join(' '),
        /pinned-key override/,
        'a rehearsal against a key the app does not ship proves nothing about trust');

    // Bootstrap: the first release has nothing to update FROM, so it
    // needs no swap - but it has to say so in the record.
    assert.ok(check({ 'swap-requirement': 'bootstrap', swaps: [] }).ok);
    assert.match(
        check({ 'swap-requirement': 'bootstrap', 'previous-tag': '', swaps: [] }).problems.join(' '),
        /previous-tag is empty/,
    );
    assert.match(
        check({ 'swap-requirement': 'bootstrap', 'previous-tag': 'v0.0.9', swaps: [] }).problems.join(' '),
        /bootstrap is valid only when no previous release was resolved/,
    );
    assert.ok(!check({ 'swap-requirement': 'whatever', swaps: [] }).ok);
}

// --- one-os counts only a desktop swap on an OS the release demands -----
{
    const macLinux = ['XChain-Wallet-0.1.0-mac-arm64.zip', 'XChain-Wallet-0.1.0-x86_64.AppImage'];
    const scoped = (over, releaseArtifacts) => assertRecord({
        record: { ...baseRecord, ...over }, tag: TAG, prodManifestSha256: MANIFEST_SHA, releaseArtifacts,
    });
    const winOnly = scoped({ swaps: [{ lane: 'win-x64', device: 'bench', from: '0.333.0' }] }, macLinux);
    assert.ok(!winOnly.ok, 'a mac+Linux release must not pass on a swap recorded only for a Windows lane');
    assert.match(winOnly.problems.join(' '), /no observed swap on any OS/);
    assert.ok(scoped({}, macLinux).ok, 'control: the same mac+Linux release passes on its mac-arm64 swap');

    const androidOnly = check({ swaps: [{ lane: 'android-direct', device: 'x', from: '0.333.0' }] });
    assert.ok(!androidOnly.ok, 'an android-direct entry must not satisfy the desktop one-os requirement');
    assert.match(androidOnly.problems.join(' '), /no observed swap on any OS/);

    const waivedOnly = check({
        'swap-bootstrap-oses': ['win32'], swaps: [{ lane: 'win-x64', device: 'bench', from: '0.333.0' }],
    });
    assert.ok(!waivedOnly.ok, 'a swap on the one bootstrap-waived OS must not stand in for the demanded ones');
    assert.match(waivedOnly.problems.join(' '), /no observed swap on any OS/);
    assert.ok(check({ 'swap-bootstrap-oses': ['win32'] }).ok,
        'control: the same waiver passes with a swap on a demanded OS');
}

// --- a swap must install its OWN lane's artifact -------------------------
//
// electron-updater's MacUpdater treats an Apple-silicon Mac, Rosetta included,
// as arm64 and swaps it to the arm64 zip. So the mac-x64 lane's named device
// (an x64 build under Rosetta) never installs the x64 zip, and a swap watched
// there is arm64 evidence that must not be filed or counted under mac-x64.
{
    const macX64 = LANES.find((l) => l.id === 'mac-x64');
    const macArm64 = LANES.find((l) => l.id === 'mac-arm64');
    assert.equal(deviceInstalledArch(macX64), 'arm64', 'the Rosetta Mac Studio installs the arm64 zip');
    assert.equal(deviceInstalledArch(macArm64), 'arm64');
    assert.equal(deviceInstalledArch(LANES.find((l) => l.id === 'win-x64')), 'x64',
        'an emulated x64 Windows install still swaps its own x64 installer');
    // A native Intel Mac, were one named, would witness the x64 zip.
    assert.equal(deviceInstalledArch({ ...macX64, deviceHost: { silicon: 'x64', translated: false } }), 'x64');

    const rosettaSwap = { lane: 'mac-x64', device: macX64.device, from: '0.333.0' };
    assert.ok(!swapExercisesLane(rosettaSwap), 'a legacy Rosetta swap is not mac-x64 evidence');
    assert.ok(!swapExercisesLane({ ...rosettaSwap, device: 'Mac Studio under Rosetta' }),
        'a hand-written entry paraphrasing the device is not mac-x64 evidence either');
    assert.ok(swapExercisesLane({ ...rosettaSwap, 'exercised-arch': 'x64' }));
    assert.ok(!swapExercisesLane({ ...rosettaSwap, 'exercised-arch': 'arm64' }));

    const onlyRosetta = check({ swaps: [rosettaSwap] });
    assert.ok(!onlyRosetta.ok, 'a Rosetta swap alone must not satisfy the darwin swap');
    assert.match(onlyRosetta.problems.join(' '), /no observed swap on any OS/);
    assert.match(onlyRosetta.notes.join(' '), /installed the arm64 artifact, not x64/);
    assert.ok(check({ swaps: [rosettaSwap, ...baseRecord.swaps] }).ok,
        'the mac-arm64 swap on the same machine still satisfies darwin');

    const work = mkdtempSync(join(tmpdir(), 'rehearsal-attest-'));
    try {
        const recordFile = join(work, 'REHEARSAL-test.json');
        writeFileSync(recordFile, JSON.stringify({ ...baseRecord, swaps: [] }));
        // Clear the CI markers, because attest refuses to run in CI before it reaches the device check.
        const env = { ...process.env, GITHUB_ACTIONS: '', CI: '', BUILDKITE: '', GITLAB_CI: '' };
        const attest = (lane) => spawnSync(process.execPath, [join(root, 'tools/release/rehearse.mjs'),
            'attest', '--record', recordFile, '--lane', lane, '--from', '0.333.0', '--by', 'Test Person'],
        { encoding: 'utf8', env });

        const refused = attest('mac-x64');
        assert.notEqual(refused.status, 0, 'attest must refuse mac-x64 on a translated device');
        assert.match(refused.stderr, /installs the arm64 artifact, not x64/);
        assert.equal(JSON.parse(readFileSync(recordFile, 'utf8')).swaps.length, 0, 'a refused attest writes nothing');

        const accepted = attest('mac-arm64');
        assert.equal(accepted.status, 0, `mac-arm64 attest succeeds: ${accepted.stderr}`);
        const written = JSON.parse(readFileSync(recordFile, 'utf8')).swaps;
        assert.equal(written.length, 1);
        assert.equal(written[0]['exercised-arch'], 'arm64', 'attest records the arch the swap exercised');
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

// --- a swap from a version to itself watched nothing ---------------------
{
    const same = { lane: 'mac-arm64', device: 'Mac Studio', from: '0.333.1', to: '0.333.1' };
    assert.equal(swapIsSameVersion(same, TAG), true);
    assert.equal(swapIsSameVersion({ from: 'v0.333.1' }, TAG), true, 'a missing to falls back to the record tag');
    assert.equal(swapIsSameVersion({ from: '0.333.0' }, TAG), false);
    assert.equal(swapIsSameVersion({ to: '0.333.1' }, TAG), false, 'an entry without from is not judged');
    for (const swap of [same, { ...same, to: undefined }, { ...same, from: 'v0.333.1' }]) {
        const r = check({ swaps: [swap] });
        assert.ok(!r.ok, `a same-version swap must not satisfy one-os: ${JSON.stringify(swap)}`);
        assert.match(r.problems.join(' '), /no observed swap on any OS/);
    }
    assert.match(check({ 'swap-requirement': 'all-os', swaps: [same] }).problems.join(' '), /darwin has none/,
        'a same-version swap does not satisfy darwin under all-os');
    const alongside = check({ swaps: [same, ...baseRecord.swaps] });
    assert.ok(alongside.ok, 'a genuine swap beside a same-version entry still passes');
    assert.match(alongside.notes.join(' '), /same version, so nothing was swapped/);

    const work = mkdtempSync(join(tmpdir(), 'rehearsal-same-version-'));
    try {
        const recordFile = join(work, 'REHEARSAL-test.json');
        writeFileSync(recordFile, JSON.stringify({ ...baseRecord, swaps: [] }));
        const env = { ...process.env, GITHUB_ACTIONS: '', CI: '', BUILDKITE: '', GITLAB_CI: '' };
        const rehearse = (args) => spawnSync(process.execPath,
            [join(root, 'tools/release/rehearse.mjs'), ...args], { encoding: 'utf8', env });
        for (const from of ['0.333.1', 'v0.333.1']) {
            const refused = rehearse(['attest', '--record', recordFile, '--lane', 'mac-arm64',
                '--from', from, '--by', 'Test Person']);
            assert.notEqual(refused.status, 0, `attest must refuse --from ${from} on ${TAG}`);
            assert.match(refused.stderr, /nothing was swapped/);
        }
        assert.equal(JSON.parse(readFileSync(recordFile, 'utf8')).swaps.length, 0, 'a refused attest writes nothing');

        const recs = join(work, 'recs');
        mkdirSync(recs);
        writeFileSync(join(recs, 'REHEARSAL-v1.json'), JSON.stringify({ ...baseRecord, swaps: [same] }));
        assert.doesNotMatch(rehearse(['coverage', '--records', recs]).stdout, /✅ mac-arm64\b/,
            'coverage does not count a same-version swap');
        writeFileSync(join(recs, 'REHEARSAL-v1.json'), JSON.stringify({ ...baseRecord }));
        assert.match(rehearse(['coverage', '--records', recs]).stdout, /✅ mac-arm64\b/,
            'control: coverage counts the genuine swap');
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

// ------------------------------------- a runner is never where a swap is watched

{
    assert.equal(deviceNamesCiRunner('linux-x86_64 CI runner (Ubuntu 24.04)'), true);
    assert.equal(deviceNamesCiRunner('a GitHub-hosted runner'), true);
    assert.equal(deviceNamesCiRunner('Ubuntu 24.04 arm64 Parallels VM on the Mac Studio (GNOME desktop)'), false);
    assert.equal(deviceNamesCiRunner('MacBook Pro M3 Max (clean user profile, not the release machine)'), false);
    assert.equal(deviceNamesCiRunner(null), false);
    for (const lane of LANES.filter((l) => l.os === 'linux' && l.arch === 'arm64')) {
        assert.equal(deviceNamesCiRunner(lane.device), false,
            `${lane.id} must name a desktop a person can watch the swap on`);
    }

    // A record that says a person watched a swap on a runner contradicts itself, and the gate refuses it.
    const onRunner = check({ swaps: [...baseRecord.swaps,
        { lane: 'linux-x64-deb', device: 'linux-x86_64 CI runner (Ubuntu 24.04)', from: '0.333.0' }] });
    assert.ok(!onRunner.ok, 'a swap recorded on a CI runner must not pass assert');
    assert.match(onRunner.problems.join(' '), /linux-x64-deb names linux-x86_64 CI runner.*not a witnessed swap/);
    assert.ok(check({ swaps: [...baseRecord.swaps,
        { lane: 'linux-arm64-deb', device: 'Ubuntu 24.04 arm64 Parallels VM', from: '0.333.0' }] }).ok,
    'the same lane on a desktop device passes');

    const work = mkdtempSync(join(tmpdir(), 'rehearsal-runner-'));
    try {
        const recordFile = join(work, 'REHEARSAL-test.json');
        writeFileSync(recordFile, JSON.stringify({ ...baseRecord, swaps: [] }));
        const env = { ...process.env, GITHUB_ACTIONS: '', CI: '', BUILDKITE: '', GITLAB_CI: '' };
        const rehearse = (args, opts = {}) => spawnSync(process.execPath,
            [join(root, 'tools/release/rehearse.mjs'), ...args], { encoding: 'utf8', env, ...opts });

        // Every lane whose named device is a runner is refused by attest and reported blocked by coverage.
        for (const lane of LANES.filter((l) => deviceNamesCiRunner(l.device))) {
            const refused = rehearse(['attest', '--record', recordFile, '--lane', lane.id,
                '--from', '0.333.0', '--by', 'Test Person']);
            assert.notEqual(refused.status, 0, `attest must refuse ${lane.id}: its device is a runner`);
            assert.match(refused.stderr, /is a CI runner, which cannot be where a\s+person watches a swap/);
            const cover = rehearse(['coverage', '--records', join(work, 'none')]);
            assert.match(cover.stdout, new RegExp(`${lane.id}\\s+device .*BLOCKED, the named device is a CI runner`));
            assert.match(cover.stdout, new RegExp(`never had an observed swap: .*${lane.id}`));
        }
        assert.equal(JSON.parse(readFileSync(recordFile, 'utf8')).swaps.length, 0, 'a refused attest writes nothing');

        // A swap filed against a runner is not counted by coverage, so it cannot turn the lane green.
        const lanes = LANES.filter((l) => deviceNamesCiRunner(l.device));
        const recs = join(work, 'recs');
        mkdirSync(recs);
        writeFileSync(join(recs, 'REHEARSAL-v1.json'), JSON.stringify({ ...baseRecord, swaps: lanes
            .map((l) => ({ lane: l.id, device: l.device, at: '2026-10-01T00:00:00Z' })) }));
        const filed = rehearse(['coverage', '--records', recs]);
        for (const lane of lanes) {
            assert.doesNotMatch(filed.stdout, new RegExp(`✅ ${lane.id}\\b`),
                `${lane.id} swap on a runner must not count as covered`);
        }
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

// ------------------------------------------- one release that nobody watched
//
// The waiver replaces the watched updates of one listed tag, and only beside a complete set of
// automated checks. Each case below breaks one part of a record that passes.
{
    const tag = 'v1.0.3';
    assert.deepEqual(WATCHING_WAIVER_TAGS, [tag], 'the list holds one tag; a new one is a reviewed decision');
    assert.ok(Object.isFrozen(WATCHING_WAIVER_TAGS));

    const ruling = 'publish with automated checks instead';
    const waiver = makeWatchingWaiver({ tag, ruling, ruledOn: '2026-12-30' });
    const auto = (lane, over = {}) => ({
        ...makeSwapCheck({ lane, from: '1.0.1', to: '1.0.3', result: 'pass', runner: 'test script' }),
        'prod-manifest-sha256': MANIFEST_SHA, ...over,
    });
    const [win, mac, linux] = ['win-arm64', 'mac-arm64', 'linux-arm64-appimage'];
    const passing = {
        ...baseRecord, tag, 'previous-tag': 'v1.0.1', 'swap-requirement': 'all-os', swaps: [],
        'automated-checks': [auto(win), auto(mac), auto(linux)], 'watching-waiver': waiver,
    };
    const judge = (over = {}, args = {}) => assertRecord({
        record: { ...passing, ...over }, tag, prodManifestSha256: MANIFEST_SHA, ...args,
    });

    const accepted = judge();
    assert.ok(accepted.ok, `complete: ${accepted.problems.join(' ')}`);
    assert.deepEqual(accepted.unwatched, ['win32', 'darwin', 'linux']);
    assert.ok(judge({ 'swap-requirement': 'one-os' }).ok, 'one-os passes with a check on every OS');

    // Without the entry the same checks count for nothing, as before.
    const without = judge({ 'watching-waiver': undefined });
    assert.ok(!without.ok);
    assert.equal(without.problems.length, 3);
    for (const os of ['win32', 'darwin', 'linux']) assert.match(without.problems.join(' '), new RegExp(`${os} has none`));
    assert.ok(!('unwatched' in without) && !('unwatched' in check({})));

    const withMac = (over) => ({ 'automated-checks': [auto(win), auto(mac, over), auto(linux)] });
    const withWaiver = (over) => ({ 'watching-waiver': { ...waiver, ...over } });
    for (const [label, over, reason] of [
        ['no checks', { 'automated-checks': [] }, /automated check on win32, and none is filed/],
        ['one OS without a check', { 'automated-checks': [auto(win), auto(linux)] }, /check on darwin, and none is filed/],
        ['one-os with one OS unchecked', { 'swap-requirement': 'one-os', 'automated-checks': [auto(win), auto(linux)] },
            /check on darwin, and none is filed/],
        ['a check without the manifest hash', withMac({ 'prod-manifest-sha256': undefined }), /carries no prod-manifest-sha256/],
        ['a check of another manifest', withMac({ 'prod-manifest-sha256': 'b'.repeat(64) }), /made for the production manifest bbbb/],
        ['a check to another version', withMac({ to: '1.0.2' }), /updated to 1\.0\.2, not 1\.0\.3/],
        ['a check from another version', withMac({ from: '1.0.2' }), /updated from 1\.0\.2, not 1\.0\.1/],
        ['a throwaway build', withMac({ 'built-from-tag': 'v1.0.1' }), /throwaway build/],
        ['no previous release', { 'previous-tag': null }, /names no previous release/],
        ['a failed check', withMac({ result: 'fail' }), /mac-arm64 reported fail/],
        ['a check that could not run', withMac({ result: 'error' }), /mac-arm64 reported error/],
        ['a failed check after the passes', { 'automated-checks': [...passing['automated-checks'], auto(mac, { result: 'fail' })] },
            /mac-arm64 reported fail/],
        ['a check that names a person', withMac({ 'attested-by': 'someone' }), /carries "attested-by"/],
        ['an entry for another tag', withWaiver({ tag: 'v1.0.2' }), /names v1\.0\.2, not v1\.0\.3/],
        ['an entry without a ruling', withWaiver({ ruling: ' ' }), /quotes no ruling/],
        ['an entry without a date', withWaiver({ 'ruled-on': undefined }), /ruled-on is/],
        ['an entry with an impossible date', withWaiver({ 'ruled-on': '2026-02-30' }), /ruled-on is/],
        ['an entry that claims a watcher', withWaiver({ 'watched-by-a-person': true }), /does not say that no person watched/],
        ['an entry that names a witness', withWaiver({ 'attested-by': 'someone' }), /belongs to a watched update/],
        ['an entry of another kind', withWaiver({ kind: 'automated-swap-check' }), /not "watching-waiver"/],
        ['a failed lane', { lanes: [{ ...passing.lanes[0], ok: false, failed: 'pointer', reason: '404' },
            ...passing.lanes.slice(1)] }, /failed at pointer/],
        ['a pinned-key override', { 'pinned-key-override': { fingerprint: 'x' } }, /pinned-key override/],
    ]) {
        const refused = judge(over);
        assert.ok(!refused.ok, `${label} must be refused`);
        assert.match(refused.problems.join(' '), reason, label);
    }
    assert.match(judge({ 'automated-checks': [auto(win), auto(linux)] }).problems.join(' '), /darwin has none/,
        'an incomplete set also says what is owed without the waiver');
    assert.ok(!judge({}, { prodManifestSha256: 'b'.repeat(64) }).ok, 'a re-cut release needs a new record');

    // Another tag is refused with everything else in place, by the list and not by a mismatch.
    const next = 'v1.0.4';
    const other = assertRecord({
        record: {
            ...passing, tag: next, 'watching-waiver': { ...waiver, tag: next },
            'automated-checks': [win, mac, linux].map((l) => auto(l, { to: '1.0.4' })),
        },
        tag: next, prodManifestSha256: MANIFEST_SHA,
    });
    assert.ok(!other.ok);
    assert.match(other.problems.join(' '), /v1\.0\.4 is not a tag this can be waived for/);
    assert.match(other.problems.join(' '), /win32 has none/);

    // A hosted check of throwaway builds neither counts nor blocks.
    assert.ok(judge({ 'automated-checks': [...passing['automated-checks'],
        auto('win-x64', { from: '1.0.3', to: '1.0.4', 'built-from-tag': tag })] }).ok);
    // A watched OS is not called unwatched, and a fully watched release does not use the entry.
    const macSwap = { lane: mac, device: 'bench', from: '1.0.1' };
    assert.deepEqual(judge({ swaps: [macSwap] }).unwatched, ['win32', 'linux']);
    const watched = judge({ swaps: [macSwap, { ...macSwap, lane: win }, { ...macSwap, lane: linux }] });
    assert.ok(watched.ok && !('unwatched' in watched));
    assert.match(watched.notes.join(' '), /these artifacts did not need/);
    // The Android step asserts the same record over the APKs alone.
    const apkOnly = judge({ 'direct-lanes': [{ id: 'android-direct', ok: true }] },
        { releaseArtifacts: ['xchain-wallet-v1.0.3.apk'] });
    assert.ok(apkOnly.ok && !('unwatched' in apkOnly), apkOnly.problems.join(' '));

    const dir = mkdtempSync(join(tmpdir(), 'rehearsal-waiver-'));
    try {
        const input = join(dir, 'release');
        mkdirSync(input);
        writeFileSync(join(input, 'RELEASE_HASHES.txt'), 'signed list\n');
        for (const n of ['xchain-wallet-setup-1.0.3-arm64.exe', 'xchain-wallet-1.0.3-arm64-mac.zip',
            'xchain-wallet-1.0.3-arm64.AppImage']) writeFileSync(join(input, n), '');
        const sha = createHash('sha256').update('signed list\n').digest('hex');
        const recordFile = join(dir, 'REHEARSAL-test.json');
        const read = () => JSON.parse(readFileSync(recordFile, 'utf8'));
        const rehearse = (...args) => spawnSync(process.execPath,
            [join(root, 'tools/release/rehearse.mjs'), ...args], { encoding: 'utf8' });
        const start = { ...passing, 'prod-manifest-sha256': sha, 'automated-checks': [] };
        delete start['watching-waiver'];
        writeFileSync(recordFile, JSON.stringify(start));

        const waive = (over = {}) => rehearse('waive-watching', ...Object.entries({
            '--record': recordFile, '--tag': tag, '--ruling': ruling, '--ruled-on': '2026-12-30', ...over,
        }).filter(([, v]) => v !== null).flat());
        for (const [over, reason] of [
            [{ '--tag': 'v1.0.4' }, /not a tag this can be waived for/], [{ '--tag': null }, /needs --tag/],
            [{ '--ruling': null }, /needs --ruling/], [{ '--ruling': '' }, /needs --ruling/],
            [{ '--ruling': 'one\ntwo' }, /not one line/], [{ '--ruled-on': null }, /ruled-on is/],
            [{ '--by': 'someone' }, /nobody watched/],
        ]) {
            const refused = waive(over);
            assert.equal(refused.status, 1, JSON.stringify(over));
            assert.match(refused.stderr, reason);
        }
        assert.ok(!('watching-waiver' in read()), 'a refused waiver writes nothing');

        const gate = () => rehearse('assert', '--record', recordFile, '--tag', tag, '--prod-input', input);
        assert.equal(waive().status, 0);
        assert.deepEqual(read().swaps, []);
        assert.equal(read()['watching-waiver'].ruling, ruling);
        assert.match(waive().stderr, /already holds a watching waiver/);
        assert.equal(gate().status, 1, 'the entry alone does not pass');
        for (const lane of [win, mac, linux]) {
            assert.equal(gate().status, 1, `refused before the check on ${lane} is filed`);
            const result = join(dir, `${lane}.json`);
            writeFileSync(result, JSON.stringify(auto(lane, { 'prod-manifest-sha256': sha })));
            assert.equal(rehearse('check', '--record', recordFile, '--from-result', result).status, 0);
        }
        const passed = gate();
        assert.equal(passed.status, 0, passed.stderr);
        assert.match(passed.stdout, /^NO PERSON WATCHED THE UPDATE ON: win32, darwin, linux\. AUTOMATED CHECKS ONLY/m);
        assert.ok(passed.stdout.includes(`ruling of 2026-12-30: "${ruling}"`));
        assert.doesNotMatch(passed.stdout, /swap observed/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

// The default records directory is anchored at the wallet root like the lane list, never at the cwd, and
// a missing records directory is said out loud instead of reading as every lane never rehearsed.
{
    const work = mkdtempSync(join(tmpdir(), 'rehearsal-cwd-'));
    try {
        const stray = join(work, 'release-artifacts');
        mkdirSync(stray);
        writeFileSync(join(stray, 'REHEARSAL-v1.json'), JSON.stringify({
            ...baseRecord, swaps: [{ lane: 'mac-arm64', device: 'bench', at: '2026-10-01T00:00:00Z' }],
        }));
        const env = { ...process.env, GITHUB_ACTIONS: '', CI: '' };
        const fromElsewhere = spawnSync(process.execPath, [join(root, 'tools/release/rehearse.mjs'), 'coverage'],
            { encoding: 'utf8', env, cwd: work });
        const fromRoot = spawnSync(process.execPath, [join(root, 'tools/release/rehearse.mjs'), 'coverage'],
            { encoding: 'utf8', env, cwd: root });
        assert.equal(fromElsewhere.stdout, fromRoot.stdout,
            'coverage must answer the same from any cwd, the way --lanes-file already does');
        assert.doesNotMatch(fromElsewhere.stdout, /✅ mac-arm64/,
            'a release-artifacts directory under the cwd must not be read by default');
        if (!existsSync(join(root, 'release-artifacts'))) {
            assert.ok(fromElsewhere.stderr.includes(join(root, 'release-artifacts')),
                `a missing records directory must be named by absolute path: ${fromElsewhere.stderr}`);
        }
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}

// ------------------------------------------------------ the requirement

{
    const fakeRun = (files) => () => files.join('\n');

    assert.equal(swapRequirement({ repo: '.', tag: TAG, previousTag: null }).requirement,
        'bootstrap');
    assert.equal(
        swapRequirement({
            repo: '.', tag: TAG, previousTag: 'v0.333.0',
            run: fakeRun(['packages/web/src/App.jsx', 'CONTRIBUTING.md']),
        }).requirement,
        'one-os',
    );
    assert.equal(
        swapRequirement({
            repo: '.', tag: TAG, previousTag: 'v0.333.0',
            run: fakeRun(['packages/desktop/main/updater.js']),
        }).requirement,
        'all-os',
        'an updater change must be rehearsed on every OS',
    );
    assert.equal(
        swapRequirement({
            repo: '.', tag: TAG, previousTag: 'v0.333.0',
            run: fakeRun(['packages/core/src/storage/backend.js']),
        }).requirement,
        'all-os',
        'a storage change too: a bad swap there loses vaults, not pixels',
    );
    // Cannot tell must mean the strict answer, never the cheap one.
    assert.equal(
        swapRequirement({
            repo: '.',
            tag: TAG,
            previousTag: 'v0.333.0',
            run: () => { throw new Error('not a git repo'); },
        }).requirement,
        'all-os',
    );

    // A dependency-only release: the lockfile moved and no first-party path did.
    // The updater and shell are third-party, so their bump is judged on the
    // resolved versions at both tags, never on the file list alone.
    const realLock = readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8');
    const livePins = resolvedPackageEntries(realLock, ALL_OS_TRIGGER_PACKAGES);
    assert.ok(livePins, 'the live pnpm-lock.yaml parses: electron and electron-updater both resolve');
    for (const name of ALL_OS_TRIGGER_PACKAGES) {
        assert.ok(livePins[name].length > 0,
            `${name} is watched for an all-OS bump but does not resolve in pnpm-lock.yaml; a stale `
            + 'name watches nothing');
    }
    const updaterVersion = livePins['electron-updater'][0];
    const bumpedLock = realLock.split(`electron-updater@${updaterVersion}:`).join('electron-updater@0.0.1-bumped:');
    assert.notEqual(bumpedLock, realLock, 'the fixture bump found the electron-updater entry to rewrite');
    const lockRun = (files, locks) => (_repo, args) => (args[0] === 'show'
        ? locks[args[1].split(':')[0]]
        : files.join('\n'));
    const depOnly = ['pnpm-lock.yaml', 'packages/desktop/package.json'];
    const bump = swapRequirement({
        repo: '.', tag: TAG, previousTag: 'v0.333.0',
        run: lockRun(depOnly, { 'v0.333.0': realLock, [TAG]: bumpedLock }),
    });
    assert.equal(bump.requirement, 'all-os', 'an electron-updater bump must be rehearsed on every OS');
    assert.match(bump.reason, /electron-updater .* -> .*0\.0\.1-bumped/, 'and the reason names the bump');
    const viteBumped = realLock.replace(/^( {2}vite@)[^:\n]*:/m, (_m, key) => `${key}999.0.0:`);
    assert.notEqual(viteBumped, realLock, 'the fixture bump found a vite entry to rewrite');
    assert.equal(
        swapRequirement({
            repo: '.', tag: TAG, previousTag: 'v0.333.0',
            run: lockRun(depOnly, { 'v0.333.0': realLock, [TAG]: viteBumped }),
        }).requirement,
        'one-os',
        'a lockfile change that leaves every updater and shell package alone stays one-OS',
    );
    assert.equal(
        swapRequirement({
            repo: '.', tag: TAG, previousTag: 'v0.333.0',
            run: lockRun(depOnly, { 'v0.333.0': realLock, [TAG]: 'not: a lockfile\n' }),
        }).requirement,
        'all-os',
        'a lockfile that cannot be read is the strict answer, never the cheap one',
    );
    assert.equal(
        swapRequirement({
            repo: '.', tag: TAG, previousTag: 'v0.333.0',
            run: lockRun(['packages/desktop/package.json'], {}),
        }).requirement,
        'one-os',
        'the desktop manifest alone is a release version bump, not an updater change',
    );
}

// ------------------------------------------- the CLI, against a real repo

{
    // This section exists because the bug it pins was found by RUNNING the
    // command, not by reading it. `bootstrap` waives the swap requirement
    // outright, and the tag resolver returned it for every reason it could
    // not find a predecessor - including "the tag has not been created
    // yet", which is the state a release is in right up until §6 step 2.
    // Waiving a safety requirement because a lookup came back empty is the
    // failure mode the whole file is about, and the unit-level exports
    // could not have caught it: it lives in the CLI's own wiring.
    const repo = join(work, 'repo');
    mkdirSync(repo, { recursive: true });
    const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    git('init', '-q');
    git('config', 'user.email', 'smoke@example.invalid');
    git('config', 'user.name', 'smoke');
    writeFileSync(join(repo, 'a'), 'x');
    git('add', 'a');
    git('commit', '-qm', 'one');
    // `-c tag.gpgsign=false` explicitly: with the global setting on (see
    // ) a bare `git tag NAME` needs a message, fails, and creates
    // NOTHING - which would leave this repo tagless and every case below
    // reading as `bootstrap`, i.e. green for the wrong reason. A test must
    // not inherit ambient git config.
    git('-c', 'tag.gpgsign=false', 'tag', 'v0.1.0');
    git('-c', 'tag.gpgsign=false', 'tag', 'v0.2.0');

    const cli = (...args) => spawnSync(
        process.execPath, [join(root, 'tools/release/rehearse.mjs'), ...args],
        { encoding: 'utf8' },
    );

    const oldest = cli('requirement', '--repo', repo, '--tag', 'v0.1.0');
    assert.equal(oldest.status, 0);
    assert.match(oldest.stdout, /^bootstrap/, 'the genuinely-first release is bootstrap');

    // A production feed in this process, so the CLI runs async: it answers which tags were published.
    const publishedTags = new Map([['v0.1.0', 200], ['v0.2.0', 200]]);
    const feed = createServer((req, res) => {
        const t = /^\/RELEASE_HASHES\/(v[^/]+)\.txt$/.exec(req.url)?.[1];
        const status = publishedTags.get(t) ?? 404;
        res.writeHead(status);
        res.end(status === 200 ? `# manifest-version: 2\n# tag: ${t}\n# artifacts: 1\n`
            + `${'0'.repeat(64)}  ./xchain-wallet-${t}-mac-arm64.zip\n` : '');
    });
    await new Promise((ok) => feed.listen(0, '127.0.0.1', ok));
    const feedBase = `http://127.0.0.1:${feed.address().port}`;
    const cliAsync = (...args) => new Promise((ok) => {
        const child = spawn(process.execPath, [join(root, 'tools/release/rehearse.mjs'), ...args]);
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (d) => { stdout += d; });
        child.stderr.on('data', (d) => { stderr += d; });
        child.on('close', (status) => ok({ status, stdout, stderr }));
    });

    const normal = await cliAsync('requirement', '--repo', repo, '--tag', 'v0.2.0', '--prod-feed', feedBase);
    assert.equal(normal.status, 0, normal.stderr);
    assert.match(normal.stdout, /^one-os/, 'a release with a predecessor needs a real swap');

    const noFeed = cli('requirement', '--repo', repo, '--tag', 'v0.2.0');
    assert.equal(noFeed.status, 1, 'with earlier tags and no feed, which one was published is unknown');
    assert.match(noFeed.stderr, /--prod-feed/);

    // An unpublished tag between this one and the last publish must not become the diff base or waive the swap.
    mkdirSync(join(repo, 'packages/desktop/main'), { recursive: true });
    writeFileSync(join(repo, 'packages/desktop/main/updater.js'), 'updater\n');
    git('add', '.');
    git('commit', '-qm', 'updater change');
    git('-c', 'tag.gpgsign=false', 'tag', 'v0.2.1');
    writeFileSync(join(repo, 'b'), 'y');
    git('add', 'b');
    git('commit', '-qm', 'unrelated change');
    git('-c', 'tag.gpgsign=false', 'tag', 'v0.3.0');
    const skipping = await cliAsync('requirement', '--repo', repo, '--tag', 'v0.3.0', '--prod-feed', feedBase);
    assert.equal(skipping.status, 0, skipping.stderr);
    assert.match(skipping.stdout, /^all-os/,
        'the updater change since the last PUBLISHED tag demands every OS; a git-order base would read one-os');
    assert.match(skipping.stderr, /previous release is v0\.2\.0; skipped 1 unpublished tag\(s\)[^\n]*v0\.2\.1/,
        'the skipped unpublished tag is named');
    const explicit = cli('requirement', '--repo', repo, '--tag', 'v0.3.0', '--previous-tag', 'v0.2.1');
    assert.match(explicit.stdout, /^one-os/, 'control: an explicit --previous-tag is still the operator\'s override');
    for (const badArgs of [
        ['--previous-tag', ''],
        ['--previous-tag', '--prod-feed', feedBase],
        ['--previous-tag'],
    ]) {
        const bad = cli('requirement', '--repo', repo, '--tag', 'v0.3.0', ...badArgs);
        assert.equal(bad.status, 1, `bad override ${JSON.stringify(badArgs)} must fail`);
        assert.match(bad.stderr, /--previous-tag/);
        assert.match(bad.stderr, /waive the\s+swap requirement/);
        assert.doesNotMatch(bad.stdout, /^bootstrap/);
    }
    feed.close();

    const unknown = cli('requirement', '--repo', repo, '--tag', 'v9.9.9');
    assert.equal(unknown.status, 1, 'an untagged release must not resolve to bootstrap');
    assert.match(unknown.stderr, /is not a tag in/);
    // `\s+` because the message wraps: the reason spans a line break.
    assert.match(unknown.stderr, /waive the\s+swap requirement/);

    // And `assert` refuses a missing record with a non-zero status, which
    // is the only reason publish.sh stops.
    const missing = cli('assert', '--record', join(work, 'nope.json'),
        '--tag', TAG, '--prod-input', repo);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /no rehearsal record/);

    const coverage = cli('coverage', '--records', join(work, 'no-records'));
    assert.equal(coverage.status, 1, 'no lane has been swapped, so coverage fails');
    assert.match(coverage.stdout, /mac-arm64\s+device MacBook Pro M3 Max/,
        'a lane with hardware is reported as hardware-ready but unrehearsed');
    // mac-x64's Rosetta device can never witness the x64 zip, so it is a named waiver, never a red.
    assert.match(coverage.stdout, /mac-x64\s+device .*WAIVED, device cannot witness.*operator hardware decision owed/);
    assert.doesNotMatch(coverage.stdout, /never had an observed swap: .*mac-x64/);
    {
        // Every shipped lane swapped but mac-x64 passes; dropping mac-arm64 too must fail again.
        const shipped = [...LANES.filter((l) => l.id !== 'mac-x64').map((l) => l.id),
            'android-direct', 'android-full'];
        const coverWith = (lanes) => {
            const records = mkdtempSync(join(work, 'cover-'));
            writeFileSync(join(records, 'REHEARSAL-v0.337.2.json'), JSON.stringify({
                ...baseRecord, swaps: lanes.map((lane) => ({ lane, device: 'bench', at: '2026-10-01T00:00:00Z' })),
            }));
            return cli('coverage', '--records', records);
        };
        const waived = coverWith(shipped);
        assert.equal(waived.status, 0, `only the unwitnessable mac-x64 is unswapped:\n${waived.stdout}`);
        assert.match(waived.stdout, /WAIVED because the named device cannot witness them: mac-x64/);
        const short = coverWith(shipped.filter((id) => id !== 'mac-arm64'));
        assert.equal(short.status, 1, 'the waiver covers mac-x64 alone, never the rest of darwin');
        assert.match(short.stdout, /never had an observed swap: mac-arm64\./);
    }

    // This assertion rejects "NO DEVICE NAMED (DD4)" because encoding an open
    // decision as an invariant makes the correct answer fail when it arrives.
    // The durable contract is that every lane has an explicit witness target,
    // while capability checks decide whether that target can observe its swap.
    // This keeps the smoke tied to the matrix contract instead of a calendar
    // state and makes a newly added unnamed lane fail immediately.
    //
    // Every lane received a non-null device on 2026-08-03, so no lane may be
    // unnamed. A runner or a device that installs another lane's artifact is
    // named but cannot witness this lane, and is checked separately below.
    // The distinction prevents a placeholder name from satisfying the gate.
    // It also keeps hardware waivers visible in each coverage report.
    assert.doesNotMatch(coverage.stdout, /NO DEVICE NAMED \(DD4\)/,
        'every lane must name a smoke device; an unnamed lane is a new gap rather than a leftover');
    for (const lane of LANES) {
        assert.ok(lane.device, `lane ${lane.id} names no DD4 device`);
        assert.match(coverage.stdout, new RegExp(`${lane.id}\\s+device `),
            `${lane.id} must report as named-but-unrehearsed, not as unnamed`);
    }

    // Hold the release README's status list to the same answer.
    if (LANES.every((lane) => lane.device)) {
        const readme = readFileSync(join(root, 'tools/release/README.md'), 'utf8');
        for (const stale of [/blocked on DD4 for [a-z]+ of/i, /only lane with hardware/i]) {
            assert.doesNotMatch(readme, stale,
                'tools/release/README.md uses obsolete blanket DD4 wording. Re-state the status from the '
                + 'matrix rather than editing this assertion.');
        }
        // Hold the two tool sources' prose to the same answer; a pattern spans wrapped `//` lines.
        for (const file of ['tools/release/rehearse.mjs', 'tools/release/rehearsal-matrix.mjs']) {
            const src = readFileSync(join(root, file), 'utf8');
            for (const stale of [/DD4[\s/*]+is[\s/*]+the[\s/*]+open[\s/*]+question/i,
                /before[\s/*]+DD4[\s/*]+lands/i, /still[\s/*]+blocked[\s/*]+on[\s/*]+DD4/i]) {
                assert.doesNotMatch(src, stale,
                    `${file} uses obsolete blanket DD4 wording. Re-state the prose from the LANES data `
                    + 'and each device\'s witness capability rather than editing this assertion.');
            }
        }
    }

    const unwitnessable = LANES.filter((lane) => deviceNamesCiRunner(lane.device)
        || laneDeviceCannotWitness(lane));
    if (unwitnessable.length) {
        const prose = new Map([
            ['tools/release/rehearsal-matrix.mjs', readFileSync(join(root, 'tools/release/rehearsal-matrix.mjs'), 'utf8')],
            ['tools/release/rehearse.mjs', readFileSync(join(root, 'tools/release/rehearse.mjs'), 'utf8')],
            ['tools/release/README.md', readFileSync(join(root, 'tools/release/README.md'), 'utf8')],
        ]);
        for (const [file, src] of prose) {
            for (const stale of [/answered[\s/*]+for[\s/*]+all[\s/*]+eight/i,
                /named[\s/*]+a[\s/*]+device[\s/*]+for[\s/*]+every[\s/*]+desktop[\s/*]+lane/i]) {
                assert.doesNotMatch(src, stale,
                    `${file} claims every device can witness while the matrix has unwitnessable lanes. `
                    + 'Re-state the prose from the LANES data rather than editing this assertion.');
            }
        }
        for (const lane of unwitnessable) {
            for (const file of ['tools/release/rehearsal-matrix.mjs', 'tools/release/README.md']) {
                assert.ok(prose.get(file).includes(lane.id), `${file} must name unwitnessable lane ${lane.id}`);
            }
        }
    }

    // Keep the release key out of the blocker prose: K1 exists, so it blocks no lane.
    const matrixSrc = readFileSync(join(root, 'tools/release/rehearsal-matrix.mjs'), 'utf8');
    const readmeSrc = readFileSync(join(root, 'tools/release/README.md'), 'utf8');
    for (const [file, text] of [['rehearsal-matrix.mjs', matrixSrc], ['README.md', readmeSrc]]) {
        assert.doesNotMatch(text, /blocks a rehearsal now is K1|names K1 as what blocks/i,
            `tools/release/${file} names K1 as the rehearsal blocker, but K1 exists; the open `
            + 'blocker is the observed swap. Re-state the prose rather than editing this assertion.');
    }

    // And naming must NOT read as rehearsing. Every lane is named, none has an
    // observed swap, so coverage still fails and still says why: the two are
    // different blockers with different owners (a device is DD4's; an observed
    // swap is its witness's) and the output must not let one stand in for the other.
    assert.match(coverage.stdout, /never rehearsed/);
    assert.doesNotMatch(coverage.stdout, /✅/,
        'no swap has been attested, so no lane may report as covered');
}

// --- the bootstrap waiver reads the FEED, not a declaration -------------
//
// WHY THIS EXISTS. `bootstrapOsesAt` used to answer "did the previous tag
// publish this OS?" from `shipped-lanes.txt` AT that tag, and that file is a
// declaration made before the tag is published: the flip to SHIPPED is a
// human step in the release commit. For v0.338.0 - the release that put mac
// and Linux on the feed - the flip landed after the tag was cut, so the
// frozen roster said NOT-SHIPPED about the very release that shipped them,
// and at v0.339.0 the swap was waived for BOTH desktop OSes while `assert`
// exited 0. The waiver fired on a false premise for the first release that
// had a real predecessor to swap from (row 147).
//
// The published manifest cannot be wrong in that direction, because it IS
// the publish. These cases pin the whole decision surface, including the one
// that matters most: what happens when the feed cannot be read.
{
    const manifest = (tag, names) => [
        '# XChain Wallet release manifest',
        '# manifest-version: 2',
        `# tag: ${tag}`,
        `# artifacts: ${names.length}`,
        ...names.map((n) => `${'0'.repeat(64)}  ./${n}`),
    ].join('\n');

    const stub = (status, body) => async () => ({
        ok: status >= 200 && status < 300,
        status,
        text: async () => body,
    });

    const desktop = ['darwin', 'linux', 'win32'];
    const base = 'https://downloads.example.invalid/wallet';

    // A previous tag that published mac + Linux waives ONLY windows. This is
    // the case the old implementation got backwards.
    const shipped = await bootstrapOsesAt({
        previousTag: 'v0.338.0',
        prodFeedBase: base,
        fetchImpl: stub(200, manifest('v0.338.0', [
            'xchain-wallet-0.338.0-x64-mac.zip',
            'xchain-wallet-0.338.0-x64.dmg',
            'xchain-wallet-0.338.0-x86_64.AppImage',
            'xchain-wallet_0.338.0_amd64.deb',
        ])),
    });
    assert.deepEqual(shipped.oses, ['win32'],
        'a previous tag that published mac and Linux artifacts must leave darwin and '
        + 'linux DEMANDED, and waive only the OS it did not publish');

    // A tag that published no manifest at all is the real bootstrap case,
    // and a 404 is the feed stating that rather than failing to answer.
    const absent = await bootstrapOsesAt({
        previousTag: 'v0.337.0',
        prodFeedBase: base,
        fetchImpl: stub(404, ''),
    });
    assert.deepEqual(absent.oses, desktop,
        'a previous tag with no published manifest has nothing to update FROM on any '
        + 'OS, which is exactly what the bootstrap waiver is for');

    // FAIL SHUT, and this is the leg with teeth: an unreadable feed must
    // waive NOTHING. A gate that treats "I could not check" as "no check was
    // needed" is worse than no gate, because it reports green.
    for (const [label, impl] of [
        ['a network failure', async () => { throw new Error('fetch failed'); }],
        ['a 500 from the edge', stub(500, 'upstream error')],
    ]) {
        const shut = await bootstrapOsesAt({
            previousTag: 'v0.338.0', prodFeedBase: base, fetchImpl: impl,
        });
        assert.deepEqual(shut.oses, [],
            `${label} must waive no OS: an unreadable feed is not permission to skip `
            + 'the swap requirement');
    }

    const oneArtifact = `${'0'.repeat(64)}  ./xchain-wallet-0.338.0-x64-mac.zip`;
    for (const [label, body] of [
        ['an HTML success body', '<html>Temporarily unavailable</html>'],
        ['a manifest with no tag', `# XChain Wallet release manifest\n${oneArtifact}`],
        ['a manifest for another tag', `# XChain Wallet release manifest\n# tag: v0.337.0\n${oneArtifact}`],
        ['a malformed hash row', '# XChain Wallet release manifest\n# tag: v0.338.0\nnot-a-hash  ./wallet.dmg'],
        ['a truncated artifact roster', `# XChain Wallet release manifest\n# tag: v0.338.0\n# artifacts: 2\n${oneArtifact}`],
        ['a manifest with no artifacts', '# XChain Wallet release manifest\n# tag: v0.338.0\n# artifacts: 0'],
    ]) {
        const shut = await bootstrapOsesAt({
            previousTag: 'v0.338.0', prodFeedBase: base, fetchImpl: stub(200, body),
        });
        assert.deepEqual(shut.oses, [],
            `${label} must waive no OS: HTTP 200 is not evidence of a complete release manifest`);
    }

    // No feed base resolved at all is the same posture reached by a different
    // road (an unreadable builder config).
    const noBase = await bootstrapOsesAt({ previousTag: 'v0.338.0', prodFeedBase: null });
    assert.deepEqual(noBase.oses, [], 'an unresolved production feed must waive no OS');

    // And the feed base must be the ROOT rather than the desktop directory:
    // RELEASE_HASHES/ is shared with every other lane and sits one level up,
    // so a resolver that kept `desktop/` would 404 every previous release and
    // silently bootstrap the world.
    assert.equal(resolveProdFeed(root), 'https://downloads.xchain.io/wallet',
        'resolveProdFeed must return the feed root, with the desktop directory dropped');

    // The previous release is the newest earlier tag the feed PUBLISHED, so an unpublished tag between is skipped.
    const tagsRun = (list) => (repo, args) => {
        assert.deepEqual(args.slice(0, 2), ['tag', '--list'], 'only the tag listing is read');
        return `${list.join('\n')}\n`;
    };
    const byTag = (answers) => async (url) => {
        const t = /RELEASE_HASHES\/(v[^/]+)\.txt$/.exec(url)?.[1];
        const a = answers[t];
        if (a instanceof Error) throw a;
        if (!a) throw new Error(`unexpected fetch for ${url}`);
        return stub(a[0], a[1] ?? '')();
    };
    const macLinuxNames = ['xchain-wallet-0.2.0-x64-mac.zip', 'xchain-wallet-0.2.0-x86_64.AppImage'];
    const threeTags = tagsRun(['v0.3.0', 'v0.2.1', 'v0.2.0']);

    const walked = await previousPublishedTag({
        repo: '.', tag: 'v0.3.0', prodFeedBase: base, run: threeTags,
        fetchImpl: byTag({ 'v0.2.1': [404], 'v0.2.0': [200, manifest('v0.2.0', macLinuxNames)] }),
    });
    assert.equal(walked.previousTag, 'v0.2.0', 'a 404 tag is skipped, never read as the previous release');
    assert.deepEqual(walked.skipped, ['v0.2.1'], 'and the skipped tag is named');

    const direct = await previousPublishedTag({
        repo: '.', tag: 'v0.3.0', prodFeedBase: base, run: threeTags,
        fetchImpl: byTag({ 'v0.2.1': [200, manifest('v0.2.1', macLinuxNames)] }),
    });
    assert.equal(direct.previousTag, 'v0.2.1', 'a published previous tag is used as it is');
    assert.deepEqual(direct.skipped, []);

    const first = await previousPublishedTag({
        repo: '.', tag: 'v0.2.0', prodFeedBase: null, run: threeTags,
        fetchImpl: async () => { throw new Error('the oldest tag reads no feed'); },
    });
    assert.equal(first.previousTag, null, 'the genuinely-first tag is bootstrap, with no feed read');

    for (const [label, args] of [
        ['a 500 on a walked tag', { fetchImpl: byTag({ 'v0.2.1': [404], 'v0.2.0': [500, 'upstream'] }) }],
        ['a network failure on a walked tag', { fetchImpl: byTag({ 'v0.2.1': new Error('fetch failed') }) }],
        ['an HTML body on a walked tag', { fetchImpl: byTag({ 'v0.2.1': [200, '<html>unavailable</html>'] }) }],
        ['a wrong-tag manifest', { fetchImpl: byTag({
            'v0.2.1': [200, manifest('v0.2.0', macLinuxNames)],
        }) }],
        ['no production feed base', { prodFeedBase: null, fetchImpl: byTag({}) }],
        ['every earlier tag unpublished', { fetchImpl: byTag({ 'v0.2.1': [404], 'v0.2.0': [404] }) }],
    ]) {
        await assert.rejects(previousPublishedTag({
            repo: '.', tag: 'v0.3.0', prodFeedBase: base, run: threeTags, ...args,
        }), /--previous-tag/, `${label} must stop the run and name the override, never guess a predecessor`);
    }

    // The seam: the git-order base waived every OS and passed an empty one-os record; the published base demands a swap.
    const oneOs = (bootstrap) => assertRecord({
        record: {
            'record-version': RECORD_VERSION, tag: 'v0.3.0', 'prod-manifest-sha256': 'm',
            'swap-requirement': 'one-os', 'requirement-reason': 'test', 'pinned-key-override': null,
            lanes: LANES.map((l) => ({ id: l.id, ok: true })), swaps: [], 'automated-checks': [],
            'swap-bootstrap-oses': bootstrap.oses, 'swap-bootstrap-reason': bootstrap.reason,
        },
        tag: 'v0.3.0', prodManifestSha256: 'm',
    });
    const gitOrder = await bootstrapOsesAt({ previousTag: 'v0.2.1', prodFeedBase: base, fetchImpl: stub(404, '') });
    assert.ok(oneOs(gitOrder).ok, 'control: the unpublished git-order base waives every swap');
    const published = await bootstrapOsesAt({
        previousTag: walked.previousTag, prodFeedBase: base,
        fetchImpl: stub(200, manifest('v0.2.0', macLinuxNames)),
    });
    assert.match(oneOs(published).problems.join(' '), /no observed swap on any OS/,
        'with the published predecessor the release still owes an observed swap');

    // A publication is not necessarily a DESKTOP publication. An Android-only
    // partial is a published predecessor whose manifest carries no desktop
    // artifact, while desktop users still update from the release before it.
    const androidNames = ['xchain-wallet-v0.3.0.apk', 'xchain-wallet-v0.3.0-full.apk'];
    const walkTags = tagsRun(['v0.4.0', 'v0.3.0', 'v0.2.0']);
    const afterAndroid = { previousTag: 'v0.3.0', prodFeedBase: base, repo: '.', run: walkTags };

    // Control: read as a single tag, the Android-only manifest waives every desktop OS.
    const singleTag = await bootstrapOsesAt({
        ...afterAndroid, repo: null, fetchImpl: byTag({
            'v0.3.0': [200, manifest('v0.3.0', androidNames)],
        }),
    });
    assert.deepEqual(singleTag.oses, desktop, 'control: one Android-only manifest reads as no desktop predecessor');
    assert.ok(oneOs(singleTag).ok, 'control: and that waiver passes a one-os record with no swap at all');

    const perOs = await bootstrapOsesAt({
        ...afterAndroid, fetchImpl: byTag({
            'v0.3.0': [200, manifest('v0.3.0', androidNames)],
            'v0.2.0': [200, manifest('v0.2.0', macLinuxNames)],
        }),
    });
    assert.deepEqual(perOs.oses, ['win32'],
        'darwin and linux resolve to the mac+Linux release behind the Android-only one and stay DEMANDED');
    assert.match(perOs.reason, /darwin from v0\.2\.0/, 'the reason names the per-OS predecessor');
    assert.match(oneOs(perOs).problems.join(' '), /no observed swap on any OS/,
        'a desktop release after an Android-only partial still owes an observed swap');

    // Every earlier manifest is Android-only: the real first-desktop-release case, still waived.
    const neverDesktop = await bootstrapOsesAt({
        ...afterAndroid, fetchImpl: byTag({
            'v0.3.0': [200, manifest('v0.3.0', androidNames)],
            'v0.2.0': [200, manifest('v0.2.0', androidNames)],
        }),
    });
    assert.deepEqual(neverDesktop.oses, desktop, 'no desktop manifest anywhere behind it waives every desktop OS');

    // FAIL SHUT along the walk: any refusal behind the Android-only tag waives NOTHING.
    for (const [label, args] of [
        ['a 500 on a walked tag', { fetchImpl: byTag({
            'v0.3.0': [200, manifest('v0.3.0', androidNames)], 'v0.2.0': [500, 'upstream'],
        }) }],
        ['a network failure on a walked tag', {
            fetchImpl: byTag({
                'v0.3.0': [200, manifest('v0.3.0', androidNames)],
                'v0.2.0': new Error('fetch failed'),
            }),
        }],
        ['a tag listing that fails', {
            fetchImpl: byTag({ 'v0.3.0': [200, manifest('v0.3.0', androidNames)] }),
            run: () => { throw new Error('git exploded'); },
        }],
    ]) {
        const shut = await bootstrapOsesAt({ ...afterAndroid, ...args });
        assert.deepEqual(shut.oses, [], `${label} must waive no OS`);
    }
}

server.close();
// Stop the gpg-agent the throwaway GNUPGHOME spawned before removing it.
spawnSync('gpgconf', ['--kill', 'gpg-agent'], { env: gpgEnv });
rmSync(work, { recursive: true, force: true });
process.stdout.write('rehearsal.smoke.js: ok\n');
