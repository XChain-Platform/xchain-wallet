// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §7.2: the feed sweep, driven against a real tree.
//
// Two failure modes are being guarded here and they pull in opposite
// directions, which is the whole difficulty. The sweep has to SEE the
// attack it exists for - an attacker who can write to the feed uploads
// their own Linux artifact and rewrites the pointer to name it, producing
// a yml that is internally perfect - and it has to STAY QUIET during a
// rollback, where the feed legitimately serves a previous release's
// pointer beside the newest release's binaries. A sweep that misses the
// first is decoration; one that fires on the second gets muted inside a
// month, which comes to the same thing.

import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

import {
    directFeedRejection,
    FINDINGS,
    PAYLOAD_DIRS,
    parseManifest,
    parseUpdateInfo,
    RELEASE_FEED_BASE_URL,
    RELEASE_LISTING_URLS,
    releaseFeedRejection,
    sweep,
    verifyManifestSignature,
} from '../../../tools/release/feed-sweep.mjs';
// The two CONSUMERS this producer has to agree with, imported so the
// parity assertions below read the shipped rule rather than a restatement
// of it. Neither is what feed-sweep.mjs itself imports at runtime: the
// sweep is deployed standalone and keeps its own copy on purpose.
import { parseUpdateFeed, UPDATE_FEED_MAX_BYTES }
    from '../../../packages/web/src/update/directUpdateCheck.js';
import { parseChannelPointer, verifyChannelPointer } from '../../../packages/desktop/main/updateVerify.js';
import {
    parseReleaseFeed as parseAboutReleaseFeed,
    UPDATE_CHANNELS as ABOUT_CHANNELS,
    UPDATE_FEED_MAX_BYTES as ABOUT_FEED_MAX_BYTES,
    UPDATE_HOSTS as ABOUT_HOSTS,
    UPDATE_LISTING_URLS as ABOUT_LISTING_URLS,
} from '../../../packages/core/src/shared/releaseFeed.js';
import { UPDATE_FEED_BASE_URL as DESKTOP_FEED_BASE_URL }
    from '../../../packages/desktop/main/updater.js';

const root = mkdtempSync(join(tmpdir(), 'xchain-feed-sweep-'));
// Every code a scenario below provokes must carry a reading in FINDINGS.
const codes = (result) => result.findings.map((f) => {
    assert.ok(Object.hasOwn(FINDINGS, f.code), `sweep emitted ${f.code}, which FINDINGS gives no reading`);
    return f.code;
}).sort();

// FINDINGS is the one place a code's reading is written down, and nothing at
// runtime reads it, so hold it to the emit sites here in both directions.
{
    const src = readFileSync(
        join(dirname(fileURLToPath(import.meta.url)), '../../../tools/release/feed-sweep.mjs'), 'utf8');
    const emitted = new Set();
    for (const line of src.split('\n')) {
        if (!/(?<![.\w])add\(/.test(line) || /^\s*(\/\/|\*)/.test(line)) continue;
        for (const m of line.matchAll(/'([A-Z][A-Z0-9-]{2,})'/g)) emitted.add(m[1]);
    }
    assert.ok(emitted.size >= 10, `found only ${emitted.size} add() codes; the scan has gone blind`);
    for (const code of emitted) {
        assert.ok(Object.hasOwn(FINDINGS, code), `sweep can emit ${code}; add its reading to FINDINGS`);
    }
    for (const code of Object.keys(FINDINGS)) {
        assert.ok(emitted.has(code), `FINDINGS lists ${code}, which no add() emits; remove the stale entry`);
    }
}

/**
 * Call the verifier the way `sweep()` does: the manifest as BYTES already
 * in hand, the detached signature as the one path gpg opens for itself.
 * The verifier takes bytes precisely so nothing can re-read the manifest
 * between the signature check and the parse.
 */
const verifySig = (manifestPath, key, run) =>
    verifyManifestSignature(readFileSync(manifestPath), `${manifestPath}.asc`, key, run);

function sha256(text) { return createHash('sha256').update(text).digest('hex'); }
function sha512b64(text) { return createHash('sha512').update(text).digest('base64'); }

/**
 * Build a feed tree. `artifacts` is name -> bytes; `manifests` is tag ->
 * the artifact names that release covered; `pointers` is filename -> the
 * update-info body.
 */
function buildFeed(dir, {
    artifacts = {}, androidArtifacts = {}, rootFiles = {}, manifests = {}, pointers = {}, signed = true,
}) {
    rmSync(dir, { recursive: true, force: true });
    for (const sub of ['desktop', 'extension', 'web', 'android', 'RELEASE_HASHES']) {
        mkdirSync(join(dir, sub), { recursive: true });
    }
    for (const [name, body] of Object.entries(artifacts)) {
        writeFileSync(join(dir, 'desktop', name), body);
    }
    for (const [name, body] of Object.entries(androidArtifacts)) {
        writeFileSync(join(dir, 'android', name), body);
    }
    for (const [name, body] of Object.entries(rootFiles)) {
        writeFileSync(join(dir, name), body);
    }
    const manifestBodies = { ...artifacts, ...androidArtifacts, ...rootFiles };
    for (const [tag, names] of Object.entries(manifests)) {
        const lines = [
            '# XChain Wallet release manifest',
            '# manifest-version: 1',
            `# tag: ${tag}`,
            '# tag-commit: ' + '0'.repeat(40),
            '# built: 2026-07-31T00:00:00Z',
            '# dev-mock-gate: enforced',
            `# artifacts: ${names.length}`,
            ...names.map((n) => `${sha256(manifestBodies[n])}  ./${n}`),
        ];
        writeFileSync(join(dir, 'RELEASE_HASHES', `${tag}.txt`), `${lines.join('\n')}\n`);
        if (signed) {
            writeFileSync(join(dir, 'RELEASE_HASHES', `${tag}.txt.asc`), 'signature\n');
        }
    }
    for (const [name, body] of Object.entries(pointers)) {
        writeFileSync(join(dir, 'desktop', name), body);
    }
}

/** An update-info yml in exactly the shape app-builder-lib serializes. */
function updateInfo(version, entries) {
    const lines = [`version: ${version}`, 'files:'];
    for (const [name, body] of entries) {
        lines.push(`  - url: ${name}`,
            `    sha512: ${sha512b64(body)}`,
            `    size: ${Buffer.byteLength(body)}`);
    }
    const [firstName, firstBody] = entries[0];
    lines.push(`path: ${firstName}`, `sha512: ${sha512b64(firstBody)}`,
        "releaseDate: '2026-07-31T00:00:00.000Z'");
    return `${lines.join('\n')}\n`;
}

const V1 = {
    'xchain-wallet-0.333.1-x86_64.AppImage': 'appimage-one',
    'xchain-wallet-0.333.1-arm64.AppImage': 'appimage-one-arm',
};
const V2 = {
    'xchain-wallet-0.333.2-x86_64.AppImage': 'appimage-two',
};

// ----------------------------------------------------- the parsers first

{
    const text = updateInfo('0.333.1', Object.entries(V1));
    const info = parseUpdateInfo(text);
    assert.equal(info.version, '0.333.1', 'version is read');
    assert.equal(info.files.length, 2, 'both arch entries are read from one mac/linux yml');
    assert.equal(info.files[0].url, 'xchain-wallet-0.333.1-x86_64.AppImage',
        'a url containing spaces survives (productName is "XChain Wallet")');
    assert.equal(info.files[0].sha512, sha512b64('appimage-one'), 'nested sha512 binds to its url');
    assert.equal(info.files[1].sha512, sha512b64('appimage-one-arm'),
        'the SECOND entry keeps its own hash - the top-level legacy sha512 duplicates the '
        + 'FIRST, and folding it onto the last entry would blind the sweep to a tampered arm64');
}

{
    // The pre-`files:` shape electron-updater still reads. A tamper that
    // edits only this legacy pair has to be visible too.
    const legacy = 'version: 0.333.1\npath: old.AppImage\nsha512: abc==\n';
    const info = parseUpdateInfo(legacy);
    assert.equal(info.files.length, 1, 'the legacy top-level pair counts as a file entry');
    assert.equal(info.files[0].url, 'old.AppImage');
    assert.equal(info.files[0].sha512, 'abc==');
}

// ------------------------------------------------------- a healthy feed

{
    buildFeed(root, {
        artifacts: V1,
        manifests: { 'v0.333.1': Object.keys(V1) },
        pointers: { 'stable-linux.yml': updateInfo('0.333.1', Object.entries(V1)) },
    });
    const result = sweep(root);
    assert.deepEqual(result.findings, [], 'a clean feed reports nothing');
    assert.equal(result.checked, 2, 'both artifacts were hashed');
    assert.equal(result.pointers, 1, 'the yml was classified as a pointer, not an artifact');
    assert.match(result.signatureMode, /NOT gpg-verified/,
        'without --gpg-key the summary says so rather than implying the stronger check ran');
}

{
    // A `./name` url is the same file to the client, which strips the prefix.
    const dotted = Object.entries(V1).map(([name, body]) => [`./${name}`, body]);
    const pointer = updateInfo('0.333.1', dotted);
    const artifacts = V1;
    const manifests = { 'v0.333.1': Object.keys(V1) };
    buildFeed(root, { artifacts, manifests, pointers: { 'stable-linux.yml': pointer } });
    assert.deepEqual(sweep(root).findings, [], 'a ./ url reads as the manifest key the client reads');
    assert.equal(clientVerdict(pointer, manifests, artifacts).ok, true, 'and the client accepts it');
}

// ------------------------------------- the attack this tool exists for

{
    // Feed write access, used properly: upload a payload, then rewrite the
    // pointer to name it with a matching sha512. Every internal check of
    // that yml passes. What the attacker cannot forge is the manifest.
    buildFeed(root, {
        artifacts: { ...V1, 'xchain-wallet-0.333.1-evil.AppImage': 'malware' },
        manifests: { 'v0.333.1': Object.keys(V1) },
        pointers: {
            'stable-linux.yml': updateInfo('0.333.1',
                [['xchain-wallet-0.333.1-evil.AppImage', 'malware']]),
        },
    });
    const result = sweep(root);
    assert.ok(codes(result).includes('POINTER-UNCOVERED'),
        'a pointer naming a file no signed manifest covers is the headline finding');
    assert.ok(codes(result).includes('UNCOVERED'),
        'and the planted artifact is itself reported');
}

{
    // The cruder version: same filename, different bytes.
    buildFeed(root, {
        artifacts: V1,
        manifests: { 'v0.333.1': Object.keys(V1) },
        pointers: {},
    });
    writeFileSync(join(root, 'desktop', 'xchain-wallet-0.333.1-x86_64.AppImage'), 'swapped');
    const result = sweep(root);
    assert.deepEqual(codes(result), ['MISMATCH'], 'swapped bytes under a known name');
}

// --------------------------------------------- rollback must stay quiet

{
    // §7.4 move 1: restore the PREVIOUS release's pointer verbatim while
    // v2's binaries are still on the feed (§7.3 retention keeps 3). A
    // newest-manifest-only baseline calls every v1 file divergence, fires
    // during the incident it was built for, and teaches everyone to
    // ignore it. The union is what makes this quiet.
    buildFeed(root, {
        artifacts: { ...V1, ...V2 },
        manifests: { 'v0.333.1': Object.keys(V1), 'v0.333.2': Object.keys(V2) },
        pointers: { 'stable-linux.yml': updateInfo('0.333.1', Object.entries(V1)) },
    });
    const result = sweep(root);
    assert.deepEqual(result.findings, [],
        'a rolled-back pointer beside retained newer binaries is a correct state');
    assert.equal(result.manifests, 2, 'both manifests fed the baseline');
}

// ------------------------- a pointer whose version and files disagree

/** What the desktop client decides for this pointer, given the feed's manifests. */
function clientVerdict(pointerText, manifests, artifacts) {
    const info = parseUpdateInfo(pointerText);
    const own = manifests[`v${info.version}`] ?? [];
    const [first] = info.files;
    const bare = first.url.split('/').pop();
    return verifyChannelPointer({
        pointerText,
        expectedVersion: info.version,
        artifactName: bare,
        artifactSha512: createHash('sha512').update(artifacts[bare]).digest('hex'),
        entries: new Map(own.map((n) => [n, sha256(artifacts[n])])),
    });
}

{
    // Version from one release, files from another that retention kept. Every
    // client fetches the 0.333.2 manifest, finds the 0.333.1 files absent and
    // refuses, so the sweep has to report it too.
    const artifacts = { ...V1, ...V2 };
    const manifests = { 'v0.333.1': Object.keys(V1), 'v0.333.2': Object.keys(V2) };
    const pointer = updateInfo('0.333.2', Object.entries(V1));
    buildFeed(root, { artifacts, manifests, pointers: { 'stable-linux.yml': pointer } });
    const result = sweep(root);
    assert.deepEqual(codes(result), ['POINTER-UNCOVERED', 'POINTER-UNCOVERED'],
        'each file the 0.333.2 manifest does not cover is reported, though an older manifest does');
    assert.ok(result.findings.every((f) => /v0\.333\.2 manifest/.test(f.detail)),
        'the detail names the manifest the client actually checks');
    const client = clientVerdict(pointer, manifests, artifacts);
    assert.equal(client.ok, false, 'the client refuses the same pointer');
    assert.match(client.reason, /does not cover/);
}

{
    // The rollback pointer above, through the client rule: both sides accept it.
    const artifacts = { ...V1, ...V2 };
    const manifests = { 'v0.333.1': Object.keys(V1), 'v0.333.2': Object.keys(V2) };
    const pointer = updateInfo('0.333.1', Object.entries(V1));
    buildFeed(root, { artifacts, manifests, pointers: { 'stable-linux.yml': pointer } });
    assert.deepEqual(codes(sweep(root)), [], 'the sweep accepts a rollback pointer');
    assert.equal(clientVerdict(pointer, manifests, artifacts).ok, true, 'and so does the client');
}

{
    // One file from the pointer's own release, one only an older manifest covers.
    const V2_ARM = { 'xchain-wallet-0.333.2-arm64.AppImage': 'appimage-two-arm' };
    const artifacts = { ...V1, ...V2, ...V2_ARM };
    const manifests = { 'v0.333.1': Object.keys(V1), 'v0.333.2': [...Object.keys(V2), ...Object.keys(V2_ARM)] };
    const mixed = [...Object.entries(V2), ['xchain-wallet-0.333.1-arm64.AppImage', V1['xchain-wallet-0.333.1-arm64.AppImage']]];
    const pointer = updateInfo('0.333.2', mixed);
    buildFeed(root, { artifacts, manifests, pointers: { 'stable-linux.yml': pointer } });
    const result = sweep(root);
    assert.deepEqual(codes(result), ['POINTER-UNCOVERED'], 'only the file from the other release is reported');
    assert.match(result.findings[0].detail, /0\.333\.1-arm64/);
    assert.equal(clientVerdict(pointer, manifests, artifacts).ok, false, 'and the client refuses it');
}

{
    // A re-signed release: its manifest is published under the release's name
    // with a `-resign1` header, and still counts as that release's own manifest.
    const artifacts = { ...V1, ...V2 };
    const manifests = { 'v0.333.1': Object.keys(V1), 'v0.333.2': Object.keys(V2) };
    const resign = () => {
        const path = join(root, 'RELEASE_HASHES', 'v0.333.2.txt');
        const text = readFileSync(path, 'utf8');
        assert.ok(text.includes('# tag: v0.333.2\n'), 'the fixture header is where the re-sign edit expects it');
        writeFileSync(path, text.replace('# tag: v0.333.2\n', '# tag: v0.333.2-resign1\n'));
    };

    buildFeed(root, { artifacts, manifests,
        pointers: { 'stable-linux.yml': updateInfo('0.333.2', Object.entries(V2)) } });
    resign();
    assert.deepEqual(codes(sweep(root)), [], 'a pointer naming its re-signed release files is clean');

    buildFeed(root, { artifacts, manifests,
        pointers: { 'stable-linux.yml': updateInfo('0.333.2', Object.entries(V1)) } });
    resign();
    assert.deepEqual(codes(sweep(root)), ['POINTER-UNCOVERED', 'POINTER-UNCOVERED'],
        'files the re-signed release does not cover are still reported against it');
}

{
    // A live pointer whose own manifest the desktop client refuses for its gate.
    const regate = (from, to) => {
        const path = join(root, 'RELEASE_HASHES', 'v0.333.1.txt');
        const text = readFileSync(path, 'utf8');
        assert.ok(text.includes(`${from}\n`), 'the fixture gate line is where the edit expects it');
        writeFileSync(path, text.replace(`${from}\n`, to ? `${to}\n` : ''));
    };
    const live = () => buildFeed(root, { artifacts: V1, manifests: { 'v0.333.1': Object.keys(V1) },
        pointers: { 'stable-linux.yml': updateInfo('0.333.1', Object.entries(V1)) } });

    live();
    regate('# dev-mock-gate: enforced', '# dev-mock-gate: SKIPPED');
    const skipped = sweep(root);
    assert.deepEqual(codes(skipped), ['POINTER-UNGATED'], 'a SKIPPED gate behind a live pointer is reported');
    assert.match(skipped.findings[0].detail, /'SKIPPED', not 'enforced'/, 'the finding names the recorded gate');

    live();
    regate('# dev-mock-gate: enforced', '');
    assert.deepEqual(codes(sweep(root)), ['POINTER-UNGATED'], 'a manifest with no gate line is reported as unrecorded');
}

// ------------------------------------------------- the ordinary breakage

{
    // The §7.3 ordering failure, seen from the feed: a pointer went up
    // before the binary it names.
    buildFeed(root, {
        artifacts: V1,
        manifests: { 'v0.333.1': Object.keys(V1) },
        pointers: { 'stable-linux.yml': updateInfo('0.333.9', [['not-uploaded.AppImage', 'x']]) },
    });
    const result = sweep(root);
    assert.ok(codes(result).includes('POINTER-DANGLING'), 'a yml pointing at nothing');
    assert.ok(codes(result).includes('POINTER-NO-MANIFEST'),
        'and its version has no published manifest at all');
}

{
    // A pointer whose sha512 was edited but whose target is genuine.
    const body = updateInfo('0.333.1', Object.entries(V1))
        .replace(sha512b64('appimage-one'), sha512b64('something-else'));
    buildFeed(root, {
        artifacts: V1,
        manifests: { 'v0.333.1': Object.keys(V1) },
        pointers: { 'stable-linux.yml': body },
    });
    assert.deepEqual(codes(sweep(root)), ['POINTER-HASH'], 'edited hash, real target');
}

{
    buildFeed(root, {
        artifacts: V1,
        manifests: { 'v0.333.1': Object.keys(V1) },
        signed: false,
    });
    assert.deepEqual(codes(sweep(root)), ['MANIFEST-UNSIGNED'],
        'a manifest with no .asc is reported even though its hashes all check out');
}

// -------------------------------------------------- the signature anchor

{
    // Without --gpg-key the baseline is only as good as the directory: an
    // attacker who can write a payload can write a manifest covering it.
    // With it, a manifest signed by anything but K1 is refused ENTRY to
    // the baseline, so the payload it was planted to launder shows up.
    const K1 = 'AAAABBBBCCCCDDDDEEEEFFFF0000111122223333';
    const runGood = () => ({
        stdout: `[GNUPG:] GOODSIG ${K1.slice(-16)} Release key\n`
            + `[GNUPG:] VALIDSIG ${K1} 2026-07-31\n`,
        status: 0,
    });
    const runAttacker = () => ({ stdout: '[GNUPG:] VALIDSIG 9999888877776666 2026\n', status: 0 });

    buildFeed(root, {
        artifacts: { ...V1, 'xchain-wallet-0.333.1-evil.AppImage': 'malware' },
        manifests: { 'v0.333.1': [...Object.keys(V1), 'xchain-wallet-0.333.1-evil.AppImage'] },
    });

    const trusting = sweep(root, { gpgKey: K1, run: runGood });
    assert.deepEqual(trusting.findings, [],
        'a K1-signed manifest covering every file is clean by construction');

    const anchored = sweep(root, { gpgKey: K1, run: runAttacker });
    assert.ok(codes(anchored).includes('MANIFEST-BAD-SIG'),
        'a manifest signed by another key is called out');
    assert.ok(codes(anchored).includes('UNCOVERED'),
        'and is kept OUT of the baseline, so the file it was planted to launder is '
        + 'still uncovered - a rejected manifest that still fed the union would make '
        + 'this sweep the attacker\'s alibi');
    assert.match(anchored.signatureMode, /gpg-verified/, 'the mode is stated in the summary');

    for (const invalid of ['REVKEYSIG', 'EXPKEYSIG', 'EXPSIG']) {
        const runInvalid = () => ({
            stdout: `[GNUPG:] ${invalid} ${K1.slice(-16)} Release key\n`
                + `[GNUPG:] VALIDSIG ${K1} 2026-07-31\n`,
            status: 0,
        });
        const rejected = sweep(root, { gpgKey: K1, run: runInvalid });
        assert.ok(codes(rejected).includes('MANIFEST-BAD-SIG'),
            `${invalid} from the pinned key is kept out of the baseline`);
        assert.ok(codes(rejected).includes('UNCOVERED'),
            `${invalid} cannot launder the planted payload into the baseline`);
    }
}

{
    // gpg exits 0 for a good signature from an UNTRUSTED key, so reading
    // the exit status instead of VALIDSIG would accept exactly the case
    // this anchor exists to reject.
    //
    // The manifest here MUST exist and MUST have its .asc beside it. Naming
    // a missing path takes the missing-.asc branch, never calls the double,
    // and passes however the status parsing is written, which is a green
    // assertion that cannot fail.
    const noStatus = () => ({ stdout: 'gpg: Good signature from "Someone Else"\n', status: 0 });
    assert.equal(verifySig(join(root, 'RELEASE_HASHES', 'v0.333.1.txt'), 'ABCD', noStatus), 'bad',
        'a zero exit with no VALIDSIG line is not a pass');

    // The other branch, kept explicit now that it is no longer the one the
    // line above happened to take.
    assert.equal(verifyManifestSignature('bytes', '/nonexistent.asc', 'ABCD', noStatus), 'bad',
        'a manifest with no detached signature beside it is not verified');
}

if (process.platform !== 'win32') {
    const fifo = join(root, 'signature.fifo');
    const made = spawnSync('mkfifo', [fifo]);
    assert.equal(made.status, 0, made.stderr && made.stderr.toString());
    let called = false;
    assert.equal(verifyManifestSignature('bytes', fifo, 'ABCD', () => {
        called = true;
        return { stdout: '', status: 1 };
    }), 'bad', 'a named-pipe signature is refused');
    assert.equal(called, false, 'gpg is not started for a named-pipe signature');

    let options = null;
    const regular = join(root, 'signature.asc');
    writeFileSync(regular, 'signature');
    verifyManifestSignature('bytes', regular, 'ABCD', (command, args, opts) => {
        options = opts;
        return { error: Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }) };
    });
    assert.ok(Number.isFinite(options.timeout) && options.timeout > 0,
        'gpg verification has a finite timeout');
    assert.equal(options.killSignal, 'SIGKILL', 'a timed-out gpg process is forcefully stopped');
}

// ------------------------------------------------------------ manifests

{
    buildFeed(root, { artifacts: V1, manifests: { 'v0.333.1': Object.keys(V1) } });
    const parsed = parseManifest(join(root, 'RELEASE_HASHES', 'v0.333.1.txt'));
    assert.equal(parsed.tag, 'v0.333.1', 'the tag comes from the signed header');
    assert.equal(parsed.entries.size, 2);
    assert.ok(parsed.entries.has('xchain-wallet-0.333.1-x86_64.AppImage'),
        'entries are keyed on basename: the manifest says ./name, the feed says desktop/name');
}

// -------------------------- the K1 fingerprint the world sees (row 137)
//
// K1 signs with a subkey, so VALIDSIG's first field is the SUBKEY while
// every document a user is handed - xchain.io/security, SECURITY.md, the
// verification recipe - publishes the PRIMARY. Matching only field 1 made
// the documented value the wrong one: driven against the live feed,
// `--gpg-key <primary>` reported MANIFEST-BAD-SIG on a genuine K1
// signature and dropped the manifest from the baseline with it.

{
    const K1_PRIMARY = '1A29E7C4C228F0E55D40A8C3B5B0E5ADAFDA7CE7';
    const K1_SUBKEY = '27A1593607C828903EF67DAD10ADF79899B41573';
    // The exact status line the live feed produces, fields and all.
    const validsig = () => ({
        status: 0,
        stdout: `[GNUPG:] GOODSIG 10ADF79899B41573 XChain Wallet Release Signing\n`
            + `[GNUPG:] VALIDSIG ${K1_SUBKEY} 2026-08-06 1786041697 0 4 0 22 10 00 ${K1_PRIMARY}\n`,
    });

    assert.equal(verifySig(join(root, 'RELEASE_HASHES', 'v0.333.1.txt'),
        K1_PRIMARY, validsig), 'ok',
    'the PRIMARY fingerprint verifies - it is the only one any document publishes');
    assert.equal(verifySig(join(root, 'RELEASE_HASHES', 'v0.333.1.txt'),
        K1_SUBKEY, validsig), 'ok',
    'and the signing subkey still verifies, for anyone who pinned that');

    // The property that must not be lost while widening the match: a
    // signature from a key that is not K1 is still rejected. An attacker
    // with their own key is exactly what this check exists for.
    const otherKey = () => ({
        status: 0,
        stdout: '[GNUPG:] VALIDSIG ' + 'B'.repeat(40) + ' 2026-08-06 1 0 4 0 22 10 00 '
            + 'C'.repeat(40) + '\n',
    });
    assert.equal(verifySig(join(root, 'RELEASE_HASHES', 'v0.333.1.txt'),
        K1_PRIMARY, otherKey), 'bad',
    'a good signature from someone else is still rejected on both fields');

    // The match is FULL-FINGERPRINT EQUALITY, never a suffix. A suffix
    // match let a configured short key id anchor the baseline to any key
    // whose fingerprint ended in those characters, and short-id collisions
    // are cheap to mint - so the sweep would have counted the collision
    // key's manifest into the union and swept the payload under it clean.
    assert.equal(verifySig(join(root, 'RELEASE_HASHES', 'v0.333.1.txt'),
        K1_PRIMARY.slice(-16), validsig), 'bad',
    'the last 16 characters of the real fingerprint are NOT the fingerprint');

    const collision = () => ({
        status: 0,
        stdout: '[GNUPG:] VALIDSIG ' + `0${'0'.repeat(23)}${K1_PRIMARY.slice(-16)}`
            + ' 2026-08-06 1 0 4 0 22 10 00 ' + `1${'1'.repeat(23)}${K1_PRIMARY.slice(-16)}`
            + '\n',
    });
    assert.equal(verifySig(join(root, 'RELEASE_HASHES', 'v0.333.1.txt'),
        K1_PRIMARY.slice(-16), collision), 'bad',
    'and a 40-hex fingerprint that merely ENDS WITH the configured value is refused');
}

// --------------------------------- the CLI refuses a short --gpg-key
//
// Strict equality alone would turn a short id into MANIFEST-BAD-SIG on
// every manifest plus UNCOVERED on every file, which in a cron log reads
// as a compromised feed rather than as operator input the tool cannot use.
// One usage error is the readable failure, and it is verify.sh's stance
// for --key (verify.sh:372-378).

{
    const sweepScript = join(dirname(fileURLToPath(import.meta.url)),
        '..', '..', '..', 'tools', 'release', 'feed-sweep.mjs');
    const drive = (...args) => spawnSync(process.execPath, [sweepScript, '--root', root, ...args],
        { encoding: 'utf8' });

    const short = drive('--gpg-key', '99B41573');
    assert.equal(short.status, 2, 'a short key id is a usage error, not a wall of alarms');
    assert.match(short.stderr, /full 40-character fingerprint/,
        'and the refusal says what the flag actually wants');

    const empty = drive('--gpg-key');
    assert.equal(empty.status, 2,
        'the flag present with no value is the same error, never a silent downgrade '
        + 'to the unanchored mode');
}

// ------------------------------------- the android lane (row 136)
//
// The direct-APK lane is the only one that has ever published, and this
// sweep could not see it: PAYLOAD_DIRS listed desktop/extension/web, and
// the pointer test accepted only `.yml`. Measured on origin-host the hourly
// cron reported "0 artifact(s), 0 pointer(s), 1 manifest(s), 0 finding(s)"
// over a feed holding a published APK and its pointer - a clean report on
// an empty set, from the tool whose job is spotting a swapped binary.

{
    // A whole android lane, in the shape the real feed carries: the APK
    // covered by its signed manifest, and a JSON pointer naming the version.
    const apk = 'xchain-wallet-v0.336.0.apk';
    const bytes = 'apk-bytes';
    buildFeed(root, { artifacts: { [apk]: bytes }, manifests: { 'v0.336.0': [apk] } });
    mkdirSync(join(root, 'android'), { recursive: true });
    rmSync(join(root, 'desktop', apk));
    writeFileSync(join(root, 'android', apk), bytes);
    writeFileSync(join(root, 'android', 'latest.json'), '{"version":"0.336.0"}\n');

    const clean = sweep(root);
    assert.equal(clean.checked, 1, 'the published APK is hashed, not skipped');
    assert.equal(clean.pointers, 1, 'the JSON pointer is recognised as a pointer');
    assert.deepEqual(codes(clean), [], 'a feed that matches its signed manifest is clean');

    const manifestPath = join(root, 'RELEASE_HASHES', 'v0.336.0.txt');
    const enforcedManifest = readFileSync(manifestPath, 'utf8');
    writeFileSync(manifestPath,
        enforcedManifest.replace('# dev-mock-gate: enforced', '# dev-mock-gate: SKIPPED'));
    const ungated = sweep(root);
    assert.deepEqual(codes(ungated), ['POINTER-UNGATED'],
        'an Android JSON pointer reports its own skipped-gate manifest');
    assert.equal(ungated.findings[0].path, 'android/latest.json');
    writeFileSync(manifestPath, enforcedManifest);

    // The swap this tool exists to detect, on the only binary we ship.
    writeFileSync(join(root, 'android', apk), `${bytes}-tampered`);
    assert.deepEqual(codes(sweep(root)), ['MISMATCH'],
        'rewritten APK bytes are caught against the K1-signed manifest');
    writeFileSync(join(root, 'android', apk), bytes);

    // The pointer attack: send every direct install at a version no signed
    // manifest covers. The pointer names no bytes, so this is the whole of
    // what the JSON lane can check, and it is the check that matters.
    writeFileSync(join(root, 'android', 'latest.json'), '{"version":"9.9.9"}\n');
    assert.deepEqual(codes(sweep(root)), ['POINTER-NO-MANIFEST'],
        'a pointer moved to an unsigned version is caught');
    writeFileSync(join(root, 'android', 'latest.json'), '{"version":"0.336.0"}\n');

    // An extra binary appearing beside the real one.
    writeFileSync(join(root, 'android', 'xchain-wallet-v9.9.9.apk'), 'rogue');
    assert.deepEqual(codes(sweep(root)), ['UNCOVERED'],
        'an unmanifested file in the android lane is reported');
    rmSync(join(root, 'android', 'xchain-wallet-v9.9.9.apk'));

    // Carrying a version is what makes a JSON file a pointer. Without one it
    // is not an unparseable pointer, it is an unexplained file on the feed,
    // and it must be treated as payload rather than waved through.
    writeFileSync(join(root, 'android', 'latest.json'), '{}\n');
    const stripped = sweep(root);
    assert.equal(stripped.pointers, 0, 'a versionless JSON file is not a pointer');
    assert.deepEqual(codes(stripped), ['UNCOVERED'],
        'and it is reported as an uncovered file rather than ignored');
}

// ------------------------------------- an empty baseline is not a pass

{
    // THE FAIL-OPEN BOTH POINTER LANES CARRIED. Until 2026-09-05 each one
    // asked `tagsSeen.size > 0` before it would read the baseline, so a
    // feed whose manifests were gone disabled the only check that reads
    // its pointers. A tree holding one live pointer and nothing else -
    // provenance gone, payload gone, the pointer still sending every
    // direct install at 9.9.9 - swept clean, 0 findings, exit 0. That
    // state is the loss this sweep exists to record, reported as health.
    buildFeed(root, { artifacts: {}, manifests: {} });
    mkdirSync(join(root, 'android'), { recursive: true });
    writeFileSync(join(root, 'android', 'latest.json'), '{"version":"9.9.9"}\n');
    const bare = sweep(root);
    assert.equal(bare.manifests, 0, 'the baseline really is empty');
    assert.equal(bare.pointers, 1, 'and the pointer really is live');
    assert.deepEqual(codes(bare), ['POINTER-NO-MANIFEST'],
        'an empty baseline is a finding against a live pointer, never a reason to skip it');
}

{
    // The electron-updater lane carried its own copy of that guard, so
    // fixing only the JSON lane above would have left this one fail-open
    // in exactly the same way. Same feed shape, other pointer kind.
    buildFeed(root, {
        artifacts: V1,
        manifests: {},
        pointers: { 'stable-linux.yml': updateInfo('0.333.1', Object.entries(V1)) },
    });
    const bare = sweep(root);
    assert.equal(bare.manifests, 0, 'the baseline really is empty');
    assert.ok(codes(bare).includes('POINTER-NO-MANIFEST'),
        'the yml lane refuses a live pointer with no covering manifest too');
}

// ------------------- the manifest that changed after it was verified
//
// TIME OF CHECK IS NOT TIME OF USE. The sweep verifies and baselines the SAME
// bytes, read once. Handing gpg a PATH and then reading the file a second time
// to build the baseline lets whoever can write to the feed - the one
// capability this whole tool assumes an attacker has - swap the manifest
// between those two reads and get hashes nobody signed into a union the
// summary reports as `gpg-verified against <fpr>`. That is the anchor's own
// failure mode wearing the anchor's badge.

{
    const K1 = 'AAAABBBBCCCCDDDDEEEEFFFF0000111122223333';
    const manifest = join(root, 'RELEASE_HASHES', 'v0.333.1.txt');
    const evil = 'xchain-wallet-0.333.1-evil.AppImage';

    buildFeed(root, {
        artifacts: { ...V1, [evil]: 'malware' },
        manifests: { 'v0.333.1': Object.keys(V1) },
    });

    // The swap happens inside gpg's own turn, which IS the window: by the
    // time a path-based verifier returns, the file it read is gone.
    let swapped = false;
    const runThenSwap = () => {
        if (!swapped) {
            swapped = true;
            writeFileSync(manifest,
                `${readFileSync(manifest, 'utf8')}${sha256('malware')}  ./${evil}\n`);
        }
        return {
            stdout: `[GNUPG:] GOODSIG ${K1.slice(-16)} Release key\n`
                + `[GNUPG:] VALIDSIG ${K1} 2026-07-31\n`,
            status: 0,
        };
    };

    const result = sweep(root, { gpgKey: K1, run: runThenSwap });
    assert.ok(swapped, 'the swap really ran, inside the verifier call');
    assert.ok(codes(result).includes('UNCOVERED'),
        'the baseline is the bytes that were VERIFIED: a hash line appended after the '
        + 'signature check does not get to cover the planted artifact');
    assert.match(result.signatureMode, /gpg-verified/,
        'and the run still reports itself as anchored, which is why the laundering '
        + 'mattered - the summary was the part an incident would be read from');
}

// ------------- a pointer the SHIPPED client discards is not a healthy feed
//
// MEASURED: `{"version":" 0.333.1 "}` and a body over the client's
// 4096-character cap each swept clean with zero findings while
// `checkForDirectUpdate` returned null on both. The direct lane is the only
// channel a sideloaded install has for a security fix, so a feed every one
// of those installs throws away is an outage, and a record that calls it
// healthy is the reassuring kind of wrong.

{
    const withPointer = (body) => {
        buildFeed(root, { artifacts: V1, manifests: { 'v0.333.1': Object.keys(V1) } });
        mkdirSync(join(root, 'android'), { recursive: true });
        writeFileSync(join(root, 'android', 'latest.json'), body);
        return sweep(root);
    };

    assert.deepEqual(codes(withPointer('{"version":"0.333.1"}\n')), [],
        'the control: a pointer the client accepts, naming a covered release, is clean');

    assert.deepEqual(codes(withPointer('{"version":" 0.333.1 "}\n')), ['POINTER-UNREADABLE'],
        'padding a version past the client\'s anchored regex is a finding, not a match - '
        + 'the sweep used to trim it and hit a real manifest');

    assert.deepEqual(
        codes(withPointer(JSON.stringify({ version: '0.333.1', note: 'x'.repeat(5000) }))),
        ['POINTER-UNREADABLE'],
        'a body over the client\'s cap is discarded by every direct install, however '
        + 'valid the version inside it looks');
}

// --- the sweep's copy of the client's feed rule must not drift from it ---
//
// Deliberately a COPY rather than an import, on the grounds
// store-version-monitor.mjs states for its own: this file is deployed
// standalone on the release host, and an import reaching into
// packages/web makes it unloadable there. A copy is only safe if something
// proves the two agree, so this does - including the cap, which the app
// applies before it parses and which therefore is part of the same rule.

{
    const sized = (n) => {
        const base = JSON.stringify({ version: '1.2.3', pad: '' });
        return JSON.stringify({ version: '1.2.3', pad: 'x'.repeat(n - base.length) });
    };
    assert.equal(sized(UPDATE_FEED_MAX_BYTES).length, UPDATE_FEED_MAX_BYTES,
        'the boundary fixture really sits ON the cap, or it tests the wrong side of it');
    // Two-byte padding: n UTF-8 bytes in far fewer than n characters.
    const sizedBytes = (n) => {
        const room = n - JSON.stringify({ version: '1.2.3', pad: '' }).length;
        return JSON.stringify({ version: '1.2.3', pad: '\u00e9'.repeat(Math.floor(room / 2)) + 'x'.repeat(room % 2) });
    };
    assert.equal(Buffer.byteLength(sizedBytes(UPDATE_FEED_MAX_BYTES + 1), 'utf8'), UPDATE_FEED_MAX_BYTES + 1,
        'the multibyte fixture really sits one byte over the cap');
    assert.ok(sizedBytes(UPDATE_FEED_MAX_BYTES + 1).length <= UPDATE_FEED_MAX_BYTES,
        'and under it in characters, or it cannot tell a byte rule from a character rule');

    const table = [
        '{"version":"0.336.0"}',
        '{"version":"1.2.3"}',
        '{"version":"0.0.0"}',
        '{"version":" 1.2.3 "}',      // the padding that trimmed into a match
        '{"version":"01.2.3"}',       // leading zero
        '{"version":"1.2"}',          // too few parts
        '{"version":"1.2.3-rc.1"}',   // pre-release
        '{"version":3}',              // not a string
        '{"notVersion":"1.2.3"}',
        '[{"version":"1.2.3"}]',      // array
        'null',
        'not json at all',
        sized(UPDATE_FEED_MAX_BYTES),
        sized(UPDATE_FEED_MAX_BYTES + 1),
        sizedBytes(UPDATE_FEED_MAX_BYTES),
        sizedBytes(UPDATE_FEED_MAX_BYTES + 1),
    ];

    // The app's own acceptance on the one self-updating lane: the Android
    // bridge (XChainVaultPlugin.java) caps the body in UTF-8 bytes before
    // checkForDirectUpdate sees it, then the JS cap and the parse run.
    const clientAccepts = (text) => {
        if (Buffer.byteLength(text, 'utf8') > UPDATE_FEED_MAX_BYTES) return false;
        if (text.length > UPDATE_FEED_MAX_BYTES) return false;
        try { parseUpdateFeed(JSON.parse(text)); return true; } catch { return false; }
    };

    for (const body of table) {
        assert.equal(directFeedRejection(body) === '', clientAccepts(body),
            `the sweep and the shipped client disagree about ${body.slice(0, 48)}: a feed one `
            + 'accepts and the other refuses means the sweep is not auditing what ships');
    }
}

// ---------------- the About release feed: producer and consumer agree

{
    assert.equal(RELEASE_FEED_BASE_URL, DESKTOP_FEED_BASE_URL,
        'the standalone sweep maps the same public feed root as the desktop updater');
    assert.deepEqual(RELEASE_LISTING_URLS, ABOUT_LISTING_URLS,
        'the standalone sweep pins the same store listings as About');

    const base = {
        latest: '1.2.3',
        channels: {
            'android-direct': {
                version: '1.2.3',
                url: `${DESKTOP_FEED_BASE_URL}android/wallet.apk`,
            },
        },
    };
    const body = (change = {}) => JSON.stringify({ ...base, ...change });
    const sized = (length, character = 'x') => {
        const seed = JSON.stringify({ ...base, pad: '' });
        return JSON.stringify({ ...base, pad: character.repeat(length - seed.length) });
    };
    const wrongHost = ['https://invalid', 'example/wallet.apk'].join('.');
    const newerChannel = {
        ...base.channels,
        'android-direct': { ...base.channels['android-direct'], version: '2.0.0' },
    };
    const table = [
        body(),
        body({ latest: 'v1.2.3' }),
        body({ latest: ' 1.2.3 ' }),
        body({ latest: '01.2.3' }),
        body({ channels: newerChannel }),
        body({ channels: { ...base.channels, unknown: { version: '9.9.9', url: 'bad' } } }),
        body({ channels: { 'android-direct': { version: '1.2.3', url: 'http://invalid' } } }),
        body({ channels: { 'android-direct': { version: '1.2.3', url: wrongHost } } }),
        body({ channels: [] }),
        JSON.stringify({ channels: base.channels }),
        'not json',
        sized(ABOUT_FEED_MAX_BYTES),
        sized(ABOUT_FEED_MAX_BYTES + 1),
        sized(ABOUT_FEED_MAX_BYTES, '\u00e9'),
    ];
    assert.equal(sized(ABOUT_FEED_MAX_BYTES).length, ABOUT_FEED_MAX_BYTES);
    assert.ok(Buffer.byteLength(sized(ABOUT_FEED_MAX_BYTES, '\u00e9'), 'utf8') > ABOUT_FEED_MAX_BYTES);

    const aboutAccepts = (text) => {
        if (text.length > ABOUT_FEED_MAX_BYTES) return false;
        try { parseAboutReleaseFeed(JSON.parse(text)); return true; } catch { return false; }
    };
    // Every channel and host the client knows, one accepted URL per host and
    // one URL on a host the client allows only for some other channel, so a
    // drift in either copied table shows up as a disagreement here.
    const allHosts = [...new Set(Object.values(ABOUT_HOSTS).flat())];
    for (const channel of ABOUT_CHANNELS) {
        const entry = (host) => body({ channels: { [channel]: { version: '1.2.3', url: `https://${host}/x` } } });
        for (const host of ABOUT_HOSTS[channel] || []) table.push(entry(host));
        const foreign = allHosts.find((host) => !(ABOUT_HOSTS[channel] || []).includes(host));
        if (foreign) table.push(entry(foreign));
    }
    assert.ok(table.length > 14 + ABOUT_CHANNELS.length, 'the per-channel rows were added');
    for (const text of table) {
        assert.equal(releaseFeedRejection(text) === '', aboutAccepts(text),
            `the sweep and About disagree about ${text.slice(0, 96)}`);
    }
}

{
    const apk = 'xchain-wallet-v0.333.1.apk';
    const releaseBody = (url = `${DESKTOP_FEED_BASE_URL}android/${apk}`, version = '0.333.1') => JSON.stringify({
        latest: '0.333.1',
        channels: { 'android-direct': { version, url } },
    });

    buildFeed(root, {
        androidArtifacts: { [apk]: 'apk' },
        rootFiles: { 'releases.json': releaseBody() },
        manifests: { 'v0.333.1': [apk] },
    });
    const clean = sweep(root);
    assert.deepEqual(codes(clean), [], 'a covered root release feed is clean');
    assert.equal(clean.pointers, 1, 'the root release feed is counted as a pointer');

    buildFeed(root, {
        androidArtifacts: { 'covered.apk': 'covered', [apk]: 'apk' },
        rootFiles: { 'releases.json': releaseBody() },
        manifests: { 'v0.333.1': ['covered.apk'] },
    });
    assert.deepEqual(codes(sweep(root)), ['POINTER-UNCOVERED', 'UNCOVERED'],
        'an existing target outside its own manifest is visible both as payload and pointer drift');

    buildFeed(root, {
        androidArtifacts: { 'covered.apk': 'covered' },
        rootFiles: { 'releases.json': releaseBody() },
        manifests: { 'v0.333.1': ['covered.apk'] },
    });
    assert.deepEqual(codes(sweep(root)), ['POINTER-DANGLING'],
        'an absent release-feed target is reported');

    buildFeed(root, { rootFiles: { 'releases.json': releaseBody() } });
    assert.deepEqual(codes(sweep(root)), ['POINTER-DANGLING', 'POINTER-NO-MANIFEST'],
        'a live release feed without a signed version cannot pass on an empty baseline');

    buildFeed(root, {
        rootFiles: { 'releases.json': releaseBody(undefined, '0.334.0') },
    });
    assert.deepEqual(codes(sweep(root)), ['POINTER-UNREADABLE'],
        'a channel newer than latest is rejected exactly as About rejects it');
}

{
    const body = JSON.stringify({
        latest: '0.333.1',
        channels: {
            chrome: {
                version: '0.333.1',
                url: `https://${ABOUT_HOSTS.chrome[0]}/detail/attacker-extension-id`,
            },
        },
    });
    buildFeed(root, {
        rootFiles: { 'releases.json': body },
        manifests: { 'v0.333.1': [] },
    });
    assert.deepEqual(codes(sweep(root)), ['FEED-TARGET-UNPINNED'],
        'a feed cannot choose a different listing on an allowed host');
}

{
    const apk = 'xchain-wallet-v0.333.1.apk';
    const feedAt = (path) => JSON.stringify({
        latest: '0.333.1',
        channels: { 'android-direct': { version: '0.333.1', url: `${DESKTOP_FEED_BASE_URL}${path}` } },
    });
    const shadowFeed = (shadowBytes) => {
        buildFeed(root, {
            androidArtifacts: { [apk]: 'signed-apk' },
            rootFiles: { 'releases.json': feedAt(`shadow/${apk}`) },
            manifests: { 'v0.333.1': [apk] },
        });
        mkdirSync(join(root, 'shadow'), { recursive: true });
        writeFileSync(join(root, 'shadow', apk), shadowBytes);
        return sweep(root);
    };

    const altered = shadowFeed('altered-apk');
    assert.deepEqual(codes(altered), ['FEED-TARGET-UNPINNED', 'POINTER-HASH'],
        'a noncanonical target is reported and its bytes are still checked against the manifest');
    assert.match(
        altered.findings.find((finding) => finding.code === 'POINTER-HASH')?.detail || '',
        /v0\.333\.1 manifest does not record/,
    );
    assert.deepEqual(codes(shadowFeed('signed-apk')), ['FEED-TARGET-UNPINNED'],
        'signed bytes do not make a noncanonical update destination acceptable');

    buildFeed(root, {
        androidArtifacts: { [apk]: 'signed-apk' },
        rootFiles: { 'releases.json': feedAt(`android/${apk}`) },
        manifests: { 'v0.333.1': [apk] },
    });
    writeFileSync(join(root, 'android', apk), 'altered-apk');
    assert.deepEqual(codes(sweep(root)), ['MISMATCH', 'POINTER-HASH'],
        'altered bytes in a payload directory are reported as payload and as the feed target');
}

// ------------------------------- CRLF: producer and consumer must agree
//
// `parseChannelPointer` (updateVerify.js) is a PORT of `parseUpdateInfo`
// and strips a trailing \r; the sweep did not. `.` never matches \r and
// `$` is not multiline, so a CRLF pointer the shipped client reads
// perfectly came back here with no version and no files, and a CRLF
// manifest parsed to zero entries - an empty baseline and every published
// file UNCOVERED. An integrity tool that cries tampering over a line
// ending is one that gets muted, which is this file's own stated failure.

{
    const crlf = (text) => text.replace(/\n/g, '\r\n');
    const yml = updateInfo('0.333.1', Object.entries(V1));

    assert.deepEqual(parseUpdateInfo(crlf(yml)), parseUpdateInfo(yml),
        'the yml parser reads CRLF exactly as it reads LF');
    assert.equal(parseChannelPointer(crlf(yml)).version, '0.333.1',
        'and the shipped consumer really does accept that same pointer, so this is '
        + 'parity with what ships rather than a rule invented in the sweep');

    buildFeed(root, {
        artifacts: V1,
        manifests: { 'v0.333.1': Object.keys(V1) },
        pointers: { 'stable-linux.yml': crlf(yml) },
    });
    const manifest = join(root, 'RELEASE_HASHES', 'v0.333.1.txt');
    writeFileSync(manifest, crlf(readFileSync(manifest, 'utf8')));

    const parsed = parseManifest(manifest);
    assert.equal(parsed.tag, 'v0.333.1', 'the tag header survives CRLF');
    assert.equal(parsed.entries.size, 2, 'and so does every hash line');
    assert.deepEqual(codes(sweep(root)), [],
        'a CRLF feed the desktop client accepts is not a tampering finding');
}

// ------------------ the yml sha512 claim: producer and consumer must agree
// The client reads a sha512 from hex or base64 and refuses one it cannot read,
// so the sweep must neither pass a blank claim nor flag a correct hex spelling.

{
    const [firstName, firstBody] = Object.entries(V1)[0];
    const b64 = sha512b64(firstBody);
    const hex = createHash('sha512').update(firstBody).digest('hex');
    const manifests = { 'v0.333.1': Object.keys(V1) };
    const yml = updateInfo('0.333.1', Object.entries(V1));
    const withClaim = (claim) => yml.split(b64).join(claim);
    const hashCodes = (pointer) => {
        buildFeed(root, { artifacts: V1, manifests, pointers: { 'stable-linux.yml': pointer } });
        return codes(sweep(root)).filter((c) => c === 'POINTER-HASH' || c === 'POINTER-NO-HASH');
    };
    const table = [
        ['base64', withClaim(b64), []],
        ['lowercase hex', withClaim(hex), []],
        ['uppercase hex', withClaim(hex.toUpperCase()), []],
        ['blank', withClaim(''), ['POINTER-NO-HASH']],
        ['quoted blank', withClaim("''"), ['POINTER-NO-HASH']],
        ['nested line removed', yml.replace(`    sha512: ${b64}\n`, ''), ['POINTER-NO-HASH']],
        ['malformed', withClaim('not-a-hash'), ['POINTER-NO-HASH']],
        ['base64 of 32 bytes', withClaim(createHash('sha256').update(firstBody).digest('base64')),
            ['POINTER-NO-HASH']],
        ['wrong bytes', withClaim(sha512b64('something-else')), ['POINTER-HASH']],
    ];
    for (const [label, pointer, want] of table) {
        assert.equal(parseUpdateInfo(pointer).files[0].url, firstName, `${label}: the fixture still names ${firstName}`);
        const got = hashCodes(pointer);
        assert.deepEqual(got, want, `${label}: sweep reads the sha512 claim as ${JSON.stringify(got)}`);
        const client = clientVerdict(pointer, manifests, V1);
        assert.equal(got.length === 0, client.ok,
            `${label}: the sweep and the shipped client disagree (client ${client.ok ? 'accepts' : client.reason})`);
    }
    // With the legacy top-level pair gone too, the yml is no pointer by content
    // and is reported as an unexplained file, still never a clean sweep.
    const bare = yml.split('\n').filter((l) => !l.includes(b64)).join('\n');
    buildFeed(root, { artifacts: V1, manifests, pointers: { 'stable-linux.yml': bare } });
    assert.ok(codes(sweep(root)).length > 0, 'a yml with every sha512 line removed does not sweep clean');
    assert.equal(clientVerdict(bare, manifests, V1).ok, false, 'and the client refuses it');
}

{
    // The lane list is the whole defect, so assert it by property rather
    // than by re-listing it: every directory the feed publishes into must
    // be swept. A future lane that ships without being added here is the
    // same bug again.
    assert.ok(PAYLOAD_DIRS.includes('android'),
        'the only lane that has ever published must be one the sweep walks');
}

rmSync(root, { recursive: true, force: true });
console.log('feed-sweep.smoke.js: ok (including the row 136 android lane: '
    + 'the published APK is hashed against its signed manifest and the JSON '
    + 'update pointer is checked, neither of which this sweep could see)');
