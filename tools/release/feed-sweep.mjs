// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// tools/release/feed-sweep.mjs - does the feed still hold what we signed?
// (§7.2, stage 4.) Runs by cron ON the feed host, over the local
// tree; it never fetches, so a compromised edge cannot answer for it.
//
// WHAT THIS IS, STATED PLAINLY. It is a FORENSIC RECORD, not a detection
// control. §7.2 asks for an alert on any change to feed objects outside a
// release window, and there is no receiving channel for one yet (the
// alert-channel decision and the watchdog gap it left open). Until there
// is, this writes a timestamped log that gets read at releases and at
// incidents. Calling it a control before something reads it would be the
// more comfortable lie.
//
// WHY THE UNION, AND NOT THE NEWEST MANIFEST. Comparing the feed against
// only the latest release's manifest would cry wolf during exactly the
// operations that matter most: a §7.4 rollback restores a PREVIOUS
// release's pointer, and retention (§7.3) deliberately keeps the last 3
// releases' binaries on the feed. Both are correct states that a
// newest-only check calls divergence. Alarms that fire during normal
// operations get muted, and a muted alarm is worse than none, so the
// baseline is the union of every published manifest.
//
// THE CHECK THE LINUX LANE ACTUALLY NEEDS. On Windows and macOS the OS
// re-validates a downloaded update's signature, so a rewritten pointer
// gets the client nowhere. On Linux there is no such backstop: the sha512
// inside the yml is the whole story, and it is fetched from the same feed
// as the bytes it describes (§7.2). So the pointer checks below are the
// point of this tool. An attacker who can write to the feed uploads their
// own AppImage and rewrites the pointer to name it, and every value in
// that yml is internally consistent. What they cannot do is get that file
// into a manifest signed by K1 - which lives on detached media - so
// POINTER-UNCOVERED is the line that catches them.

import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

import { isUpdateInfoContent } from './update-info.mjs';
import { classifyPinnedSignature } from './gpg-signature-status.mjs';

// THE ANDROID LANE IS HERE BECAUSE IT IS THE ONLY ONE THAT HAS PUBLISHED.
// This list read ['desktop', 'extension', 'web'] from the day it was written
// and none of those directories has ever held a file, while the direct-APK
// lane went live on 2026-08-06. Measured on origin-host 2026-08-10, the
// hourly cron was reporting "0 artifact(s), 0 pointer(s), 1 manifest(s),
// 0 finding(s)" against a feed holding a published APK and its update
// pointer: a clean bill of health over an empty set. The one binary this
// project has shipped to the public was the one the swap detector could not
// see. (rows 128 and 130 are the same blindness in the edge-cache
// verifier and the store monitor; three tools, one cause - all written for
// desktop, none extended when Android became the lane that shipped.)
//
/** Feed subdirectories that hold published payload. */
export const PAYLOAD_DIRS = ['desktop', 'extension', 'web', 'android'];

/** Where signed manifests live, one per release, append-only (§7.3). */
export const MANIFEST_DIR = 'RELEASE_HASHES';
export const GPG_VERIFY_TIMEOUT_MS = 30_000;

export const RELEASE_FEED_BASE_URL = ['https://downloads', 'xchain', 'io/wallet/'].join('.');

const RELEASE_CHANNELS = Object.freeze([
    'web', 'chrome', 'firefox', 'edge', 'ios', 'macos-appstore',
    'android-play', 'android-direct', 'windows-store', 'desktop-direct', 'snap',
]);
const releaseHost = (...parts) => parts.join('.');
const RELEASE_HOSTS = Object.freeze({
    web: [releaseHost('wallet', 'xchain', 'io')],
    chrome: [releaseHost('chromewebstore', 'google', 'com')],
    firefox: [releaseHost('addons', 'mozilla', 'org')],
    edge: [releaseHost('microsoftedge', 'microsoft', 'com')],
    ios: [releaseHost('apps', 'apple', 'com')],
    'macos-appstore': [releaseHost('apps', 'apple', 'com')],
    'android-play': [releaseHost('play', 'google', 'com')],
    'android-direct': [new URL(RELEASE_FEED_BASE_URL).hostname],
    'windows-store': [releaseHost('apps', 'microsoft', 'com'), releaseHost('www', 'microsoft', 'com')],
    'desktop-direct': [new URL(RELEASE_FEED_BASE_URL).hostname],
    snap: [releaseHost('snapcraft', 'io')],
});
export const RELEASE_LISTING_URLS = Object.freeze({
    chrome: `https://${RELEASE_HOSTS.chrome[0]}/detail/hpgekccmlajjbeckcjbldjinajmhchfp`,
    'android-play': `https://${RELEASE_HOSTS['android-play'][0]}/store/apps/details?id=io.xchain.wallet.android`,
    'windows-store': `https://${RELEASE_HOSTS['windows-store'][0]}/detail/9nqn9qbq6gg3`,
});
const RELEASE_STORE_CHANNELS = Object.freeze([
    'chrome', 'firefox', 'edge', 'ios', 'macos-appstore',
    'android-play', 'windows-store', 'snap',
]);
const RELEASE_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const RELEASE_FEED_MAX_CHARS = 4096;

/**
 * Every finding this sweep can report, with the reading each one wants.
 * Kept as data so the log, the summary and the tests cannot drift on what
 * a code means.
 */
export const FINDINGS = {
    UNCOVERED: 'a published file no manifest covers by name',
    MISMATCH: 'a published file whose bytes match no manifest hash for its name',
    'POINTER-UNPARSEABLE': 'an update-info yml that does not parse',
    'POINTER-UNREADABLE': 'a JSON pointer the shipped client discards',
    'POINTER-DANGLING': 'a pointer naming a file that is not on the feed',
    'POINTER-HASH': "a pointer's sha512, or its version's signed manifest hash, does not match the bytes it names",
    'POINTER-NO-HASH': "a yml pointer names a file with no sha512 the desktop client can read, which every desktop client refuses",
    'POINTER-UNCOVERED': "a pointer names a file its own version's signed manifest does not cover",
    'POINTER-NO-MANIFEST': "no manifest is published for a live pointer's version",
    'POINTER-UNGATED': "a live pointer's own manifest records a dev-mock gate other than enforced; desktop clients refuse it and direct APK installs have no client-side gate",
    'POINTER-UNCHECKED': 'the sweep could not finish checking a pointer',
    'FEED-TARGET-UNPINNED': 'a release feed target differs from the destination compiled into clients',
    'MANIFEST-UNSIGNED': 'a manifest with no detached signature beside it',
    'MANIFEST-BAD-SIG': 'a manifest whose signature did not verify',
    'MANIFEST-TAG-MISMATCH': 'a manifest file name does not name the release in its signed tag header',
};

/** sha256 of a file, hex, streamed (artifacts run to hundreds of MB). */
export function sha256File(path) {
    return hashFile(path, 'sha256', 'hex');
}

/** sha512 of a file, base64 - the encoding electron-updater writes. */
export function sha512File(path) {
    return hashFile(path, 'sha512', 'base64');
}

/** A pointer sha512 as hex, or '' when absent or malformed (port of updateVerify.js normalizeSha512). */
export function normalizeSha512(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    if (/^[0-9a-f]{128}$/.test(raw.toLowerCase())) return raw.toLowerCase();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return '';
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length !== 64) return '';
    return decoded.toString('hex');
}

/** Return true only for a readable filesystem entry that is a regular file. */
export function isRegularFile(path) {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
}

function hashFile(path, algorithm, encoding) {
    // Synchronous by design: this is a cron job whose whole output is one
    // verdict, and a streaming-async version would buy nothing but the
    // chance to get the ordering of the log wrong.
    const hash = createHash(algorithm);
    hash.update(readFileSync(path));
    return hash.digest(encoding);
}

/**
 * Parse a release manifest into `{tag, entries: Map<basename, sha256>}`.
 *
 * Manifest lines are `<sha256>  ./name` (lib.sh). The names are relative
 * to the flat staging directory the release was signed from, while the
 * feed sorts the same files into `desktop/`, `extension/` and `web/`, so
 * the index is keyed on basename. That is safe because the artifact names
 * carry the version (`...-v0.333.1.tar.gz`) and are therefore unique
 * across releases; two releases sharing a basename would be the same
 * bytes or an immutability breach, and the second case is what MISMATCH
 * reports.
 *
 * @param {string} path
 * @returns {{tag: string, entries: Map<string,string>}}
 */
/**
 * Which RELEASE a manifest tag names, with any re-sign suffix stripped.
 *
 * The bash half of this rule is `xr_release_tag_of` in lib.sh, and
 * `test/smoke/audits/release-resign-tag.smoke.js` drives both spellings
 * over one table so they cannot drift apart.
 *
 * @param {string} tag
 * @returns {string}
 */
export function releaseTagOf(tag) {
    return String(tag).replace(/-resign\d+$/, '');
}

/**
 * Is this the direct-install lane's JSON update pointer?
 *
 * Deliberately structural rather than name-based: `android/latest.json` is
 * the only one today, but a name test would go blind the moment a second
 * lane publishes under a different filename, which is precisely how the
 * desktop-only assumptions in this file survived so long. A pointer is a
 * JSON object carrying a `version` string; anything else in that directory
 * is payload and is hashed as payload.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function isJsonPointerContent(text) {
    return parseJsonPointerVersion(text) !== '';
}

/**
 * The version a JSON pointer names, or '' if it names none.
 *
 * @param {string} text
 * @returns {string}
 */
export function parseJsonPointerVersion(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch { return ''; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '';
    return typeof parsed.version === 'string' ? parsed.version.trim() : '';
}

/**
 * The client's cap on the whole feed body, in UTF-8 bytes: the Android bridge
 * (XChainVaultPlugin.java UPDATE_FEED_MAX_BYTES) drops a longer body before
 * directUpdateCheck.js applies its own MAX_FEED_BYTES to the decoded text.
 */
const DIRECT_FEED_MAX_BYTES = 4096;

/** The client's version rule (directUpdateCheck.js SEMVER_RE), verbatim. */
const DIRECT_SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/**
 * Why the SHIPPED client would discard this pointer body, or '' if it
 * would accept it.
 *
 * Deliberately a COPY of `packages/web/src/update/directUpdateCheck.js`'s
 * rule rather than an import of it, on the same grounds
 * `store-version-monitor.mjs` states for its own copy: this file is
 * deployed standalone as /opt/xchain/feed-sweep.mjs and an import
 * reaching into packages/web makes it unloadable there. The copy is held
 * to the original by an equivalence table in
 * `test/smoke/audits/feed-sweep.smoke.js`, which drives BOTH functions
 * over one set of bodies wherever both files exist.
 *
 * The size is measured in UTF-8 bytes of the body, because the only lane
 * that self-updates is Android, whose native bridge caps the bytes it reads
 * before `checkForDirectUpdate` runs; for any string that count is at least
 * the `text.length` the JS check compares, so the byte rule covers both.
 *
 * @param {string} text
 * @returns {string} the reason, or '' when the client accepts it
 */
export function directFeedRejection(text) {
    if (typeof text !== 'string') return 'not text';
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes > DIRECT_FEED_MAX_BYTES) {
        return `${bytes} bytes, over the client's ${DIRECT_FEED_MAX_BYTES}-byte cap`;
    }
    let parsed;
    try { parsed = JSON.parse(text); } catch { return 'not parseable as JSON'; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return 'body is not a JSON object';
    }
    const version = parsed.version;
    if (typeof version !== 'string') return 'missing a string "version"';
    // The RAW value, never the trimmed one. `parseJsonPointerVersion`
    // trims so classification stays forgiving, and that trim is exactly
    // what hid `{"version":" 1.2.3 "}`: the sweep matched a real manifest
    // while the client's anchored regex rejected the padding.
    if (!DIRECT_SEMVER_RE.test(version)) {
        return `"${version.slice(0, 32)}" is not a plain MAJOR.MINOR.PATCH`;
    }
    return '';
}

function cleanReleaseVersion(version) {
    return String(version ?? '').replace(/^v/, '');
}

function isNewerReleaseVersion(candidate, current) {
    const next = RELEASE_SEMVER.exec(cleanReleaseVersion(candidate));
    const installed = RELEASE_SEMVER.exec(cleanReleaseVersion(current));
    if (!next || !installed) return false;
    for (let index = 1; index <= 3; index += 1) {
        const difference = Number(next[index]) - Number(installed[index]);
        if (difference !== 0) return difference > 0;
    }
    return false;
}

/** Standalone copy of the About parser, held to it by the smoke equivalence table. */
function parseReleaseFeedText(text) {
    if (typeof text !== 'string' || text.length > RELEASE_FEED_MAX_CHARS) {
        throw new Error('body exceeds the client cap');
    }
    let body;
    try { body = JSON.parse(text); } catch { throw new Error('body is not parseable JSON'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('body is not an object');
    const latest = cleanReleaseVersion(body.latest);
    if (!RELEASE_SEMVER.test(latest)
        || !body.channels || typeof body.channels !== 'object' || Array.isArray(body.channels)) {
        throw new Error('invalid latest version or channels');
    }
    const channels = {};
    for (const channel of RELEASE_CHANNELS) {
        if (!Object.hasOwn(body.channels, channel)) continue;
        const entry = body.channels[channel];
        const version = cleanReleaseVersion(entry?.version);
        if (!RELEASE_SEMVER.test(version) || isNewerReleaseVersion(version, latest)) {
            throw new Error('invalid channel version');
        }
        let url;
        try { url = new URL(entry?.url); } catch { throw new Error('invalid channel target'); }
        if (url.protocol !== 'https:' || !RELEASE_HOSTS[channel]?.includes(url.hostname)) {
            throw new Error('invalid channel target');
        }
        channels[channel] = { version, url: url.href };
    }
    return { latest, channels };
}

export function releaseFeedRejection(text) {
    try { parseReleaseFeedText(text); return ''; } catch (err) { return String(err?.message || err); }
}

function isReleaseFeedContent(text) {
    try {
        const body = JSON.parse(text);
        return Boolean(body && typeof body === 'object' && !Array.isArray(body)
            && Object.hasOwn(body, 'latest') && Object.hasOwn(body, 'channels'));
    } catch {
        return false;
    }
}

/**
 * Parse manifest text a caller ALREADY HOLDS.
 *
 * Split out from the path form so the sweep can verify and parse one
 * buffer. Re-reading the file after gpg has verified it makes the bytes
 * that were signed and the bytes that enter the baseline two separate
 * reads of a directory a writer can change in between.
 *
 * @param {string} text
 * @param {string} name  the manifest's file name, for the tag fallback
 * @returns {{tag: string, gate: string, entries: Map<string,string>}}
 *   `gate` is the signed `# dev-mock-gate:` value, '' when the header is absent
 */
export function parseManifestText(text, name) {
    const entries = new Map();
    let tag = '';
    let gate = '';

    for (const rawLine of text.split('\n')) {
        // STRIP THE CARRIAGE RETURN, as every other reader of these files
        // already does (updateVerify.js `parseManifest` at :197 and
        // `parseChannelPointer` at :337, rehearse.mjs at :235). `.` never
        // matches \r and `$` is not multiline here, so a CRLF manifest
        // matched NO line at all: zero entries, an empty baseline, and
        // every published file reported UNCOVERED - while the desktop
        // client read the very same bytes without complaint. A producer
        // and a consumer disagreeing about a line ending aims a tampering
        // alarm at the operator rather than at an attacker, and an alarm
        // that fires on a good feed is one that gets muted.
        const line = rawLine.replace(/\r$/, '');
        const header = /^# tag:\s*(.+)$/.exec(line);
        if (header) { tag = header[1].trim(); continue; }
        // Read the gate key exactly as updateVerify.js parseManifest splits it.
        const split = line.startsWith('#') ? line.indexOf(': ') : -1;
        if (split > 1 && line.slice(2, split).trim() === 'dev-mock-gate') {
            gate = line.slice(split + 2).trim();
            continue;
        }
        if (line.startsWith('#') || line.trim() === '') continue;
        const m = /^([0-9a-fA-F]{64})\s\s(.+)$/.exec(line);
        if (!m) continue;
        entries.set(basename(m[2].trim()), m[1].toLowerCase());
    }
    return { tag: tag || name.replace(/\.txt$/, ''), gate, entries };
}

export function parseManifest(path) {
    return parseManifestText(readFileSync(path, 'utf8'), basename(path));
}

/**
 * Extract what an electron-updater yml claims, without a YAML dependency.
 *
 * The shape is fixed by electron-builder's own writer: a top-level
 * `version`, a `files:` sequence of `- url:` / `sha512:` / `size:`, and a
 * legacy top-level `path` + `sha512` duplicating the first entry. Both
 * halves are returned because electron-updater reads BOTH depending on
 * client version, so a tamper that edits only one of them is still a
 * tamper the sweep has to see.
 *
 * @param {string} text
 * @returns {{version: string, files: Array<{url: string, sha512: string}>}}
 */
export function parseUpdateInfo(text) {
    const out = { version: '', files: [] };
    const lines = text.split('\n');

    let current = null;
    for (const rawLine of lines) {
        // Same carriage-return rule as parseManifestText, and for the same
        // reason: `parseChannelPointer` (updateVerify.js:337) is a port of
        // THIS function that strips \r, so a CRLF pointer the shipped
        // client accepts came back here with no version and no files and
        // was reported POINTER-UNPARSEABLE. The two halves of one contract
        // must read a pointer the same way, or the sweep's findings are
        // about the sweep.
        const line = rawLine.replace(/\r$/, '');
        const version = /^version:\s*(.+)$/.exec(line);
        if (version) { out.version = unquote(version[1]); continue; }

        const url = /^\s+-\s+url:\s*(.+)$/.exec(line);
        if (url) {
            current = { url: unquote(url[1]), sha512: '' };
            out.files.push(current);
            continue;
        }
        const nested = /^\s+sha512:\s*(.+)$/.exec(line);
        if (nested && current) { current.sha512 = unquote(nested[1]); continue; }

        // Top-level `path:`/`sha512:` (column 0). Recorded as another file
        // entry when it names something the `files:` list did not, so an
        // edit to the legacy pair alone cannot slip past.
        const path = /^path:\s*(.+)$/.exec(line);
        if (path) {
            current = null;
            const name = unquote(path[1]);
            if (!out.files.some((f) => f.url === name)) out.files.push({ url: name, sha512: '' });
            continue;
        }
        const top = /^sha512:\s*(.+)$/.exec(line);
        if (top) {
            const last = out.files[out.files.length - 1];
            if (last && !last.sha512) last.sha512 = unquote(top[1]);
        }
    }
    return out;
}

function unquote(value) {
    return value.trim().replace(/^['"]|['"]$/g, '');
}

/**
 * Verify a manifest's detached signature, if the operator asked for it.
 *
 * WITHOUT THIS, THE BASELINE IS ONLY AS GOOD AS THE DIRECTORY. Whoever
 * can write to the feed can also drop a new `RELEASE_HASHES/vX.txt`
 * covering the file they just uploaded, and every check below would go
 * green: the sweep would be checking the attacker's payload against the
 * attacker's manifest. `--gpg-key` closes that by anchoring the baseline
 * to K1. It is optional only because a feed host with no gpg and no
 * keyring is a real deployment, and a sweep that refuses to run there
 * reports nothing at all; the summary says which mode it ran in rather
 * than letting a reader assume the stronger one.
 *
 * VERIFY THE BYTES THE CALLER HOLDS, never a path. Handing gpg a path
 * makes gpg open the file itself, so the run that was signed and the run
 * that is parsed are two reads of a directory whose whole threat model is
 * "someone can write here". A writer who replaces the manifest between
 * them gets hashes nobody signed into a baseline the summary reports as
 * `gpg-verified against <fpr>`, which is the anchor's own failure mode
 * wearing the anchor's badge. gpg takes the signed data on stdin when the
 * data argument is `-`; the detached signature stays a path because it is
 * the one file gpg must read for itself. Non-regular signature paths are
 * refused and the verification subprocess is time-bounded.
 *
 * @param {Buffer|string} manifestBytes  the exact bytes that will be parsed
 * @param {string} signaturePath         the detached `.asc` beside them
 * @returns {'ok'|'bad'|'skipped'}
 */
export function verifyManifestSignature(manifestBytes, signaturePath, keyFingerprint,
    run = spawnSync) {
    if (!keyFingerprint) return 'skipped';
    if (!isRegularFile(signaturePath)) return 'bad';

    const result = run('gpg', ['--status-fd=1', '--verify', signaturePath, '-'], {
        input: manifestBytes,
        encoding: 'utf8',
        timeout: GPG_VERIFY_TIMEOUT_MS,
        killSignal: 'SIGKILL',
    });
    if (result.error || typeof result.stdout !== 'string') return 'bad';

    // Read the machine-readable status, never the human text: gpg exits 0
    // for a good signature from an UNTRUSTED key, which is precisely the
    // case an attacker with their own key produces. VALIDSIG carries the
    // fingerprint that actually signed, but revoked and expired keys still
    // receive VALIDSIG. The shared classifier also requires a matching
    // GOODSIG and refuses the per-signature failure statuses.
    //
    // MATCH THE PRIMARY KEY AS WELL AS THE SIGNING ONE, because they are
    // different fingerprints and the world only ever sees one of them. K1
    // signs with a subkey, so VALIDSIG's FIRST field is that subkey
    // (27A15936…) while `xchain.io/security`, SECURITY.md, the docs recipe
    // and every instruction a user is given publish the PRIMARY
    // (1A29E7C4…). Matching field 1 alone made the documented value wrong:
    // driven against the live feed, `--gpg-key <primary>` reported
    // MANIFEST-BAD-SIG on a perfectly good K1 signature AND dropped the
    // manifest from the baseline, so every published file would have gone
    // UNCOVERED behind it. That is this file's own "alarms that fire during
    // normal operations get muted" failure, aimed at the one operator who
    // followed the instructions. GnuPG's last VALIDSIG field is the primary
    // key fingerprint precisely so a caller can do this.
    return classifyPinnedSignature(result.stdout, keyFingerprint) === 'ok' ? 'ok' : 'bad';
}

function auditReleaseFeedVersions(rel, feed, byManifestFile, gateByFile, add) {
    const versions = new Set([feed.latest]);
    for (const channel of ['android-direct', 'desktop-direct']) {
        if (feed.channels[channel]) versions.add(feed.channels[channel].version);
    }
    for (const version of versions) {
        const manifestName = `v${version}.txt`;
        if (!byManifestFile.has(manifestName)) {
            add('POINTER-NO-MANIFEST', rel,
                `names version ${version}, no RELEASE_HASHES/${manifestName}`);
        }
        const gate = gateByFile.get(manifestName);
        if (gate !== undefined && gate !== 'enforced') {
            add('POINTER-UNGATED', rel,
                `the v${version} manifest records the dev-mock gate as '${gate || 'unrecorded'}', not 'enforced'`);
        }
    }
}

function releaseUrlTarget(root, url) {
    if (url.search || url.hash) return null;
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return null; }
    const basePath = new URL(RELEASE_FEED_BASE_URL).pathname;
    if (!pathname.startsWith(basePath)) return null;
    const rootPath = resolve(root);
    const target = resolve(rootPath, pathname.slice(basePath.length));
    if (target !== rootPath && !target.startsWith(`${rootPath}/`)) return null;
    return { target, pathname };
}

// A covered NAME is not covered BYTES: a feed URL may name a file outside
// the payload directories, which nothing else hashes, under a basename a
// signed manifest lists. So the target itself is hashed here, against the
// hash its own version's manifest records for that name, or the union of
// every manifest when that version has none.
function auditReleaseFeedTarget(rel, channel, entry, target, baseline, add) {
    const { byManifestFile, hashesByManifestFile, union } = baseline;
    const name = basename(target);
    const manifestName = `v${entry.version}.txt`;
    const own = byManifestFile.get(manifestName);
    if (own && !own.has(name)) {
        add('POINTER-UNCOVERED', rel,
            `${channel} names ${name}, which the v${entry.version} manifest does not cover`
            + (union.has(name) ? ' (another release\'s manifest does)' : ''));
        return;
    }
    if (!own && !union.has(name)) {
        add('POINTER-UNCOVERED', rel, `${channel} names ${name}, which no signed manifest covers`);
        return;
    }
    const expected = own ? new Set([hashesByManifestFile.get(manifestName).get(name)]) : union.get(name);
    const actual = sha256File(target);
    if (!expected.has(actual)) {
        const source = own ? `the v${entry.version} manifest does not record` : 'no signed manifest records';
        add('POINTER-HASH', rel, `${channel} names ${name} with sha256 ${actual}, which ${source} for it`);
    }
}

function auditReleaseFeedUrls(rel, root, feed, baseline, add) {
    const localHost = new URL(RELEASE_FEED_BASE_URL).hostname;
    for (const [channel, entry] of Object.entries(feed.channels)) {
        const url = new URL(entry.url);
        if (url.hostname !== localHost) continue;
        const mapped = releaseUrlTarget(root, url);
        if (!mapped) {
            add('POINTER-UNCOVERED', rel, `${channel} names a target outside this feed`);
            continue;
        }
        if (mapped.pathname.endsWith('/')) {
            if (channel !== 'desktop-direct') {
                add('POINTER-DANGLING', rel, `${channel} names no file`);
            }
            continue;
        }
        if (!existsSync(mapped.target) || !statSync(mapped.target).isFile()) {
            add('POINTER-DANGLING', rel, `${channel} names an absent file`);
            continue;
        }
        auditReleaseFeedTarget(rel, channel, entry, mapped.target, baseline, add);
    }
}

function expectedReleaseTarget(channel, version) {
    if (channel === 'android-direct') {
        return `https://${RELEASE_HOSTS[channel][0]}/wallet/android/xchain-wallet-v${version}.apk`;
    }
    return RELEASE_LISTING_URLS[channel] || null;
}

function auditReleaseFeedTargets(rel, feed, add) {
    for (const [channel, entry] of Object.entries(feed.channels)) {
        const expected = expectedReleaseTarget(channel, entry.version);
        if (!expected && RELEASE_STORE_CHANNELS.includes(channel)) {
            add('FEED-TARGET-UNPINNED', rel, `${channel} has no compiled destination`);
            continue;
        }
        if (expected && new URL(entry.url).href !== new URL(expected).href) {
            add('FEED-TARGET-UNPINNED', rel, `${channel} differs from its compiled destination`);
        }
    }
}

/**
 * Sweep a feed root and return every finding.
 *
 * @param {string} root
 * @param {{gpgKey?: string, run?: Function}} [options]
 * @returns {{findings: Array<{code: string, path: string, detail: string}>,
 *            checked: number, manifests: number, pointers: number,
 *            signatureMode: string}}
 */
export function sweep(root, options = {}) {
    const findings = [];
    const add = (code, path, detail) => findings.push({ code, path, detail });

    // ---- baseline: the union of every published manifest ---------------
    const manifestDir = join(root, MANIFEST_DIR);
    const union = new Map();        // basename -> Set<sha256>
    const byManifestFile = new Map(); // manifest file name -> Set<basename>
    const hashesByManifestFile = new Map(); // manifest file name -> Map<basename, sha256>
    const gateByFile = new Map();   // manifest file name -> its dev-mock-gate value
    let manifestCount = 0;
    let signaturesChecked = 0;

    if (existsSync(manifestDir)) {
        for (const name of readdirSync(manifestDir).sort()) {
            if (!name.endsWith('.txt')) continue;
            const full = join(manifestDir, name);
            if (!isRegularFile(full)) continue;

            // ONE READ, used for both decisions. Everything below judges
            // these bytes: the signature check and the baseline entries
            // come from the same buffer, so there is no window in which
            // the file can become something else after it has been
            // verified. Do not reintroduce a second read of `full` in
            // this loop.
            const bytes = readFileSync(full);
            const state = verifyManifestSignature(bytes, `${full}.asc`, options.gpgKey,
                options.run);
            if (state === 'bad') {
                add(existsSync(`${full}.asc`) ? 'MANIFEST-BAD-SIG' : 'MANIFEST-UNSIGNED',
                    `${MANIFEST_DIR}/${name}`,
                    'not counted toward the baseline');
                // Deliberately NOT folded into the union. A manifest whose
                // signature does not check is exactly what an attacker
                // would plant, so trusting it would turn this sweep into
                // the attacker's alibi.
                continue;
            }
            if (state === 'ok') signaturesChecked += 1;
            if (!existsSync(`${full}.asc`)) {
                add('MANIFEST-UNSIGNED', `${MANIFEST_DIR}/${name}`,
                    'counted toward the baseline, but nothing anchors it to K1');
            }

            manifestCount += 1;
            const { tag, gate, entries } = parseManifestText(bytes.toString('utf8'), name);
            // Key the gate by file name: the client fetches v<version>.txt, re-sign included.
            gateByFile.set(name, gate);
            const fileTag = name.replace(/\.txt$/, '');
            if (releaseTagOf(tag) !== fileTag) {
                add('MANIFEST-TAG-MISMATCH', `${MANIFEST_DIR}/${name}`,
                    `file names ${fileTag}, but signed header ${tag} resolves to ${releaseTagOf(tag)}`);
            }
            const covered = new Set();
            const ownHashes = new Map();
            byManifestFile.set(name, covered);
            hashesByManifestFile.set(name, ownHashes);
            for (const [file, hash] of entries) {
                if (!union.has(file)) union.set(file, new Set());
                union.get(file).add(hash);
                covered.add(file);
                ownHashes.set(file, hash);
            }
        }
    }

    // ---- every published file, against that baseline -------------------
    const pointers = [];
    let checked = 0;

    const auditPayload = (file, rel, name) => {
        checked += 1;
        const known = union.get(name);
        if (!known) {
            add('UNCOVERED', rel, 'no signed manifest names this file');
            return;
        }
        const actual = sha256File(file);
        if (!known.has(actual)) {
            add('MISMATCH', rel, `sha256 ${actual} is in no manifest for this name`);
        }
    };

    for (const dir of PAYLOAD_DIRS) {
        const full = join(root, dir);
        if (!existsSync(full)) continue;

        for (const name of readdirSync(full).sort()) {
            const file = join(full, name);
            if (!isRegularFile(file)) continue;
            const rel = `${dir}/${name}`;

            // The text a pointer is CLASSIFIED from is the text it is
            // later judged against, carried on the record rather than
            // re-read below. Two reads of one file is how the manifest
            // lane grew a check/use window, and a pointer is no less
            // writable than a manifest.
            if (name.endsWith('.yml')) {
                const text = readFileSync(file, 'utf8');
                if (isUpdateInfoContent(text)) {
                    pointers.push({ rel, file, dir, kind: 'yml', text });
                    continue;
                }
            }
            // The direct-APK lane's pointer is JSON, not an electron-updater
            // yml, so the test above cannot see it. Classifying it matters
            // twice over: unclassified it would be hashed as payload and
            // reported UNCOVERED forever (no manifest names a pointer, by
            // §7.1 design), and the check it actually needs would never run.
            if (name.endsWith('.json')) {
                const text = readFileSync(file, 'utf8');
                if (isJsonPointerContent(text)) {
                    pointers.push({ rel, file, dir, kind: 'json', text });
                    continue;
                }
            }

            auditPayload(file, rel, name);
        }
    }

    for (const name of readdirSync(root).sort()) {
        const file = join(root, name);
        if (!isRegularFile(file)) continue;
        if (name.endsWith('.json')) {
            const text = readFileSync(file, 'utf8');
            if (isReleaseFeedContent(text)) {
                pointers.push({ rel: name, file, kind: 'release-feed', text });
                continue;
            }
        }
        auditPayload(file, name, name);
    }

    // ---- the pointers, which no manifest covers by design --------------
    //
    // §7.1 excludes them from the manifest because a rollback re-points
    // them, which would make every rollback look like tampering. That
    // exclusion is safe only if something else checks them, and this is
    // that something.
    //
    // AN EMPTY BASELINE IS A FINDING, NOT A PASS. Both lanes below asked
    // `tagsSeen.size > 0 &&` first until 2026-09-05, so a feed whose
    // manifests were gone disabled the one check that reads its pointers:
    // a tree holding only `android/latest.json` at version 9.9.9 swept
    // clean, 0 findings and exit 0, while that pointer was still sending
    // every direct install at a version whose payload and provenance had
    // both vanished. There is no legitimate feed state it protected. A
    // pointer exists only after a release and a release always publishes
    // a manifest beside it (§7.3, append-only), so "live pointer, no
    // manifests" is precisely the loss this sweep is a record of. The
    // guard was also worst where it mattered most: `tagsSeen` is empty
    // when the --gpg-key anchor REFUSES every manifest entry to the
    // baseline, which is the attacker-plants-a-manifest case the anchor
    // exists to catch.
    for (const { rel, dir, kind, text } of pointers) {
        try {
        if (kind === 'release-feed') {
            const rejection = releaseFeedRejection(text);
            if (rejection) {
                add('POINTER-UNREADABLE', rel,
                    `the shipped client discards this feed: ${rejection}`);
                continue;
            }
            const feed = parseReleaseFeedText(text);
            auditReleaseFeedVersions(rel, feed, byManifestFile, gateByFile, add);
            auditReleaseFeedTargets(rel, feed, add);
            auditReleaseFeedUrls(rel, root, feed, { byManifestFile, hashesByManifestFile, union }, add);
            continue;
        }
        // A JSON pointer carries a version and nothing else - no file list,
        // no hashes - so only the version check applies to it. Stated rather
        // than silently skipped: this lane's pointer names no bytes, so
        // DANGLING/HASH/UNCOVERED have nothing to read, and the protection
        // that remains is that the version it sends every direct install to
        // must be one a K1-signed manifest actually covers.
        // There is deliberately no POINTER-UNPARSEABLE case here. Carrying a
        // version is what makes a JSON file a pointer at all, so one that
        // lost its version is not an unparseable pointer, it is an
        // unexplained file on the feed - and payload is exactly what it is
        // then treated as, which UNCOVERED reports. Driven: emptying
        // `latest.json` to `{}` moves it from `pointers=1` to
        // `UNCOVERED:android/latest.json`. POINTER-UNREADABLE below is the
        // other question and not that one: the file IS a pointer, and the
        // shipped client still throws it away.
        if (kind === 'json') {
            // ASK THE QUESTION THE CLIENT ASKS FIRST. Structural
            // classification is deliberately lenient so a second lane's
            // pointer is still seen, but leniency here made the sweep
            // report health on feeds every direct install DISCARDS:
            // `{"version":" 1.2.3 "}` was trimmed into a version that
            // matched a real manifest, and a body over the client's
            // 4096-char cap was read straight through it. Both swept
            // clean with zero findings while checkForDirectUpdate
            // returned null, so the one channel a sideloaded install has
            // for a security fix was dead and the record said fine.
            const rejection = directFeedRejection(text);
            if (rejection) {
                add('POINTER-UNREADABLE', rel,
                    `the shipped client discards this feed: ${rejection}`);
                continue;
            }
            const version = parseJsonPointerVersion(text);
            if (!byManifestFile.has(`v${version}.txt`)) {
                add('POINTER-NO-MANIFEST', rel,
                    `names version ${version}, no RELEASE_HASHES/v${version}.txt`);
            }
            const ownGate = gateByFile.get(`v${version}.txt`);
            if (ownGate !== undefined && ownGate !== 'enforced') {
                add('POINTER-UNGATED', rel,
                    `the v${version} manifest records the dev-mock gate as '${ownGate || 'unrecorded'}', not 'enforced'`);
            }
            continue;
        }

        const info = parseUpdateInfo(text);
        if (!info.version || info.files.length === 0) {
            add('POINTER-UNPARSEABLE', rel, 'no version or no files entry');
            continue;
        }
        if (!byManifestFile.has(`v${info.version}.txt`)) {
            add('POINTER-NO-MANIFEST', rel,
                `names version ${info.version}, no RELEASE_HASHES/v${info.version}.txt`);
        }
        // Flag a pointer whose own manifest the client refuses for its gate
        // (updateVerify.js: anything but `enforced`, an absent header included).
        const ownGate = gateByFile.get(`v${info.version}.txt`);
        if (ownGate !== undefined && ownGate !== 'enforced') {
            add('POINTER-UNGATED', rel,
                `the v${info.version} manifest records the dev-mock gate as '${ownGate || 'unrecorded'}', not 'enforced'`);
        }

        // The payload a yml names sits beside the yml. This was a literal
        // `desktop/` until the lane list grew; deriving it keeps the message
        // honest and cannot change today's readings, since every yml pointer
        // this feed carries lives in desktop/.
        for (const entry of info.files) {
            const dirPath = resolve(root, dir);
            const target = resolve(join(root, dir, entry.url));
            if (target !== dirPath && !target.startsWith(`${dirPath}${sep}`)) {
                add('POINTER-UNCOVERED', rel,
                    `names ${dir}/${entry.url}, which is outside ${dir}/`);
                continue;
            }
            if (!isRegularFile(target)) {
                const state = existsSync(target) ? 'not a regular file' : 'absent';
                add('POINTER-DANGLING', rel,
                    `names ${dir}/${entry.url}, which is ${state}`);
                continue;
            }
            // Read the claim as the client does (verifyChannelPointer): hex or
            // base64 alike, and a missing one refuses the install rather than passing.
            const claimed = normalizeSha512(entry.sha512);
            if (!claimed) {
                add('POINTER-NO-HASH', rel,
                    `names ${dir}/${entry.url} with no sha512 the desktop client can read, so it refuses the install`);
            } else if (Buffer.from(sha512File(target), 'base64').toString('hex') !== claimed) {
                add('POINTER-HASH', rel, `sha512 does not match ${dir}/${entry.url}`);
            }
            // Judged against the pointer's OWN release, as the client does
            // (updateVerify.js verifyChannelPointer): it fetches only that
            // release's manifest. With no such manifest POINTER-NO-MANIFEST has
            // fired, and the union test still reports a planted file.
            const own = byManifestFile.get(`v${info.version}.txt`);
            // The client strips a leading `./` and nothing else, so a url
            // with a path never matches a manifest key.
            const covered = entry.url.replace(/^\.\//, '').trim();
            if (own && !own.has(covered)) {
                add('POINTER-UNCOVERED', rel,
                    `names ${dir}/${entry.url}, which the v${info.version} manifest does not cover`
                    + (union.has(covered) ? ' (another release\'s manifest does)' : ''));
            } else if (!own && !union.has(covered)) {
                add('POINTER-UNCOVERED', rel,
                    `names ${dir}/${entry.url}, which no signed manifest covers`);
            } else if (own) {
                const expected = hashesByManifestFile.get(`v${info.version}.txt`).get(covered);
                const actual = sha256File(target);
                if (actual !== expected) {
                    add('POINTER-HASH', rel,
                        `names ${dir}/${entry.url} with sha256 ${actual}, which the v${info.version} manifest does not record for it`);
                }
            }
        }
        } catch (error) {
            add('POINTER-UNCHECKED', rel,
                `the sweep could not finish checking this pointer: ${error?.code || error?.message || error}`);
        }
    }

    return {
        findings,
        checked,
        manifests: manifestCount,
        pointers: pointers.length,
        signatureMode: options.gpgKey
            ? `gpg-verified against ${options.gpgKey} (${signaturesChecked} manifest(s))`
            : 'NOT gpg-verified (baseline trusts the directory; see --gpg-key)',
    };
}

// ------------------------------------------------------------------ CLI

const USAGE = `usage: feed-sweep.mjs --root <feed root> [--gpg-key <40-hex fingerprint>] [--json]

Validates signed manifests, files in the published payload directories,
and root-level files including the release feed. Other subdirectories are
outside this sweep. Runs on the feed host, over the local tree, by cron:

  30 * * * * /usr/bin/node /opt/xchain/feed-sweep.mjs \\
    --root /srv/downloads/wallet --gpg-key <K1 full 40-hex fingerprint> \\
    >> /var/log/xchain-feed-sweep.log 2>&1

Exit 0 clean, 1 on any finding, 2 on a usage or environment error.
`;

function main(argv) {
    const flag = (name) => {
        const i = argv.indexOf(name);
        return i === -1 ? undefined : argv[i + 1];
    };

    if (argv.includes('--help') || argv.includes('-h')) {
        process.stdout.write(USAGE);
        return 0;
    }
    const root = flag('--root');
    if (!root) { process.stderr.write(`feed-sweep.mjs: --root is required\n\n${USAGE}`); return 2; }
    if (!existsSync(root)) { process.stderr.write(`feed-sweep.mjs: no such root: ${root}\n`); return 2; }

    // --gpg-key is a FULL fingerprint or it is a usage error. The matcher
    // already refuses anything shorter, but refusing here too is what makes
    // the refusal readable: a short id would otherwise turn every manifest
    // into MANIFEST-BAD-SIG and every file into UNCOVERED, which in a cron
    // log is indistinguishable from a compromised feed, and this file's own
    // rule is that alarms firing during normal operation get muted. The
    // flag being present with no value is the same error, not a silent
    // downgrade to the unanchored mode.
    let gpgKey;
    if (argv.includes('--gpg-key')) {
        gpgKey = String(flag('--gpg-key') ?? '').replace(/\s+/g, '').toUpperCase();
        if (!/^[0-9A-F]{40}$/.test(gpgKey)) {
            process.stderr.write(
                'feed-sweep.mjs: --gpg-key must be a full 40-character fingerprint.\n'
                + '  A short id or an email selects a key without identifying it, and short\n'
                + '  ids are cheap to collide, so the baseline this sweep builds could end up\n'
                + '  anchored to a key that is not K1. Run `gpg --fingerprint <key>` and pass\n'
                + '  the 40 hex characters with the spaces removed.\n');
            return 2;
        }
    }

    const stamp = new Date().toISOString();
    const result = sweep(root, { gpgKey });

    if (argv.includes('--json')) {
        process.stdout.write(`${JSON.stringify({ stamp, root, ...result }, null, 2)}\n`);
        return result.findings.length === 0 ? 0 : 1;
    }

    // One timestamp per LINE, not per run. The log is read months later
    // beside other logs, and a run header scrolls out of the grep that
    // finds the finding.
    for (const f of result.findings) {
        process.stdout.write(`${stamp} ${f.code}  ${f.path}: ${f.detail}\n`);
    }
    process.stdout.write(
        `${stamp} swept ${root}: ${result.checked} artifact(s), ${result.pointers} pointer(s), `
        + `${result.manifests} manifest(s), ${result.findings.length} finding(s); `
        + `${result.signatureMode}\n`);

    return result.findings.length === 0 ? 0 : 1;
}

const invokedDirectly = (() => {
    if (!process.argv[1]) return false;
    try {
        return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
    } catch {
        return false;
    }
})();

if (invokedDirectly) process.exit(main(process.argv.slice(2)));
