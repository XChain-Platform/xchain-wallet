// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// tools/release/rehearse.mjs - the §7.5 staging rehearsal, driven and
// recorded (stage 5).
//
// THE RULE THIS ENFORCES: "No release's yml goes to wallet/desktop/
// before its staging rehearsal passes." A rule with no artifact behind it
// is a rule that gets skipped on the one release that is running late, so
// this writes a RECORD and `publish.sh` refuses a production publish
// without one that matches the release in hand.
//
// WHAT IS ACTUALLY REHEARSED, AND WHAT CANNOT BE. An update has two
// halves and they fail in different places:
//
//   1. Resolve and prove.  Fetch the channel pointer for an OS/arch,
//      pick the artifact the way electron-updater picks it, download it,
//      check the sha512 the pointer claims, then run the REAL S5
//      gate (`updateVerify.js`) over the bytes against the K1-signed
//      manifest on the same feed. Every step is a property of the FEED,
//      so all eight lanes are checked from one machine, no hardware.
//
//   2. Install and swap.  Whether the downloaded artifact actually
//      replaces the running app. That needs the OS and the arch, so it
//      is attested by a human on the lane's named device (`attest`).
//      The two linux-x64 lanes name a CI runner, which does not answer DD4,
//      and mac-x64 is waived until a native Intel device is named. The other
//      lanes owe a witnessed swap; `coverage` is the live list.
//
// Splitting them still puts the risk in the right place: the half
// that historically breaks - a pointer name nothing fetches, an arch
// resolving to the wrong installer, a manifest lookup aimed at the wrong
// feed - is the half that needs no hardware at all.
//
// THE SELECTION CHECK IS NOT DECORATION. Windows puts both arches in one
// `stable.yml` and upstream chooses between them by substring-matching
// `process.arch` against the filename, falling back to whichever file is
// listed FIRST when nothing matches (`findFile`, electron-updater 6.8.9).
// electron-builder omits the arch from x64 names by default, so under
// those defaults every x64 machine matches nothing and takes the first
// entry - correct only for as long as x64 happens to be built first.
// `electron-builder.config.cjs` names every artifact with its arch to
// close that; this re-checks the property on the PUBLISHED feed, which is
// the only place it matters.
//
// THE DIRECT ANDROID LANE IS REHEARSED HERE TOO, by a different probe.
// Its feed is a one-field `latest.json`, nothing is downloaded
// by the app, and the install is performed by the user, so `probeLane`
// above describes none of it. `probeDirectLane` drives the SHIPPED client
// against the feed in both directions and proves the APK the resulting
// notice sends a user to is the one K1 signed. Its third half, whether an
// APK installs OVER its predecessor, is hardware-bound like the desktop
// swap and blocked on the same kind of open question (DD-A).
//
// WHY NOT DRIVE electron-updater ITSELF. It needs a running Electron app
// (it reads `app.getVersion()`, the userData dir, and the packaged
// `app-update.yml`), so a headless harness cannot call it without faking
// exactly the environment the rehearsal exists to distrust. What this
// does instead is re-implement its selection rule from upstream source,
// pinned by a test that reads the installed copy, and run the parts that
// ARE ours (`updateVerify.js`) as the shipped code, not a copy.

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, readdirSync, realpathSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { basename, join, dirname, resolve as resolvePath } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

import { pointerNameFor, readPublishConfig } from './update-info.mjs';
import {
    LANES, DIRECT_LANES, laneById, lanesByOs, ALL_OS_TRIGGER_PACKAGES, isAllOsTriggerPath,
    basenameGlobMatch, directLanesForArtifacts, deviceNamesCiRunner,
} from './rehearsal-matrix.mjs';

// fileURLToPath, not `new URL(...).pathname`: the latter leaves a path
// percent-encoded, so a checkout under a directory with a space in it
// resolves to a file that does not exist.
const HERE = dirname(fileURLToPath(import.meta.url));
const UPDATE_VERIFY = resolvePath(HERE, '../../packages/desktop/main/updateVerify.js');
const WALLET_ROOT = resolvePath(HERE, '../..');

export const RECORD_VERSION = 1;

export function artifactArch(name) {
    const file = basename(String(name));
    if (file.includes('arm64') || file.includes('aarch64')) return 'arm64';
    if (file.includes('armv7l') || file.includes('armhf')) return 'armv7l';
    if (file.includes('universal')) return 'universal';
    if (file.includes('i386') || file.includes('i686') || file.includes('ia32')) return 'ia32';
    if (file.includes('x86_64') || file.includes('amd64')
        || file.includes('-x64') || file.includes('_x64')) return 'x64';
    return null;
}

// ------------------------------------------------- the automated swap check
//
// A SECOND KIND OF EVIDENCE, DELIBERATELY NOT THE FIRST. A hosted
// `windows-latest` runner is a free NATIVE x64 Windows machine, which is
// the silicon the largest desktop audience actually has and the one the
// DD4 device for `win-x64` (a Parallels VM on an M3 Ultra) emulates. It
// is worth running the install/update/swap there. It is NOT an
// attestation, and the distinction is the whole point:
//
//   attestation      a person watched the running app be replaced on a
//                    NAMED DEVICE and put their name to it (`attest`,
//                    which demands `--by`). §7.5 requires this per
//                    release, and nothing here weakens it.
//
//   automated check  a machine performed the same swap and reported what
//                    it observed (`check`, which demands `--runner` and
//                    REFUSES `--by`). It can fail a release. It can never
//                    satisfy the swap requirement by itself, because a job
//                    that signs its own homework is the witness removed
//                    rather than the witness automated. The one exception is
//                    a recorded waiver for a tag in WATCHING_WAIVER_TAGS.
//
// So checks live in their own array, never in `swaps`; they never enter
// the per-OS swap tally; a FAILING check is a release problem; and a
// passing one is reported as a NOTE that names the human half still
// owing. `attest` additionally refuses to run inside CI, because the
// cheapest way to hollow this out is a job calling `attest --by
// "github-actions"`.
export const SWAP_CHECK_VERSION = 1;

/** Result values a check may report. `error` is a check that could not run. */
export const SWAP_CHECK_RESULTS = ['pass', 'fail', 'error'];

/**
 * Validate one automated swap-check result.
 *
 * Written as a shared function rather than as CLI argument parsing
 * because the producer (the drill, on the runner) and the consumer (this
 * tool, on the release machine) are different processes on different
 * operating systems, and the file travels between them as a CI artifact.
 * The refusals below are what stops that file from arriving as, or being
 * edited into, something that reads as a human attestation.
 *
 * @param {any} result
 * @returns {{ok: boolean, reason?: string}}
 */
export function validateSwapCheck(result) {
    if (!result || typeof result !== 'object') return { ok: false, reason: 'not an object' };
    if (result['check-version'] !== SWAP_CHECK_VERSION) {
        return { ok: false, reason: `check-version is not ${SWAP_CHECK_VERSION}` };
    }
    if (result.kind !== 'automated-swap-check') {
        return { ok: false, reason: `kind is "${result.kind}", not "automated-swap-check"` };
    }
    const lane = laneById(result.lane);
    if (!lane) return { ok: false, reason: `unknown lane "${result.lane}"` };
    if (!String(result.runner || '').trim()) {
        return { ok: false, reason: 'no runner named. A machine result that does not say what '
            + 'machine produced it is the same unlocated claim `attest` refuses.' };
    }
    if (!SWAP_CHECK_RESULTS.includes(result.result)) {
        return { ok: false, reason: `result is "${result.result}", not one of ${SWAP_CHECK_RESULTS.join('/')}` };
    }
    // The two fields that would turn a machine's report into a person's.
    // `device` is DD4 vocabulary and `attested-by` is `attest`'s: either
    // one present means somebody is filing CI output as the human half.
    for (const forbidden of ['attested-by', 'device', 'witness']) {
        if (result[forbidden] != null) {
            return { ok: false, reason: `carries "${forbidden}". An automated check names a RUNNER `
                + 'and never a witness or a DD4 device: whether the running app was replaced is an '
                + 'OS-level fact a person attests to, and a record that lets a job claim it has '
                + 'removed the control rather than automated it.' };
        }
    }
    if (!String(result.from || '').trim() || !String(result.to || '').trim()) {
        return { ok: false, reason: 'a swap check must say which version it updated FROM and TO' };
    }
    if (result.from === result.to) {
        return { ok: false, reason: `from and to are both ${result.from}: nothing was swapped` };
    }
    if (result['built-from-tag'] != null) {
        const builtFromTag = String(result['built-from-tag']);
        if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(builtFromTag)) {
            return { ok: false, reason: `built-from-tag is not a release tag: "${builtFromTag}"` };
        }
        if (builtFromTag.replace(/^v/, '') !== result.from) {
            return { ok: false, reason: `built-from-tag ${builtFromTag} does not match FROM ${result.from}` };
        }
    }
    return { ok: true };
}

/**
 * Compose a check result. Used by the drill so the shape is produced in
 * one place and validated in another, rather than hand-built at both ends.
 *
 * @param {Object} params
 * @returns {Object}
 */
export function makeSwapCheck({
    lane, from, to, result, runner, silicon = null, observed = {}, notes = [], at = null,
    builtFromTag = null,
}) {
    const check = {
        'check-version': SWAP_CHECK_VERSION,
        kind: 'automated-swap-check',
        lane,
        from,
        to,
        result,
        runner,
        // Recorded because it is the reason this check exists: the DD4
        // device for win-x64 runs that arch under emulation, and a check
        // whose own silicon is unstated cannot answer that.
        silicon,
        observed,
        notes,
        at: at || new Date().toISOString(),
    };
    if (builtFromTag != null) check['built-from-tag'] = builtFromTag;
    return check;
}

// ------------------------------------------------- the waiver of watching
//
// A decision, not evidence: for a tag named here, the operator ruled that
// automated checks stand in for the updates a person would have watched.
// The entry has its own key in the record, never `swaps`, and `assert`
// says on every use that nobody watched. A new tag needs a source change.
export const WATCHING_WAIVER_TAGS = Object.freeze(['v1.0.3']);

const WAIVER_STATEMENT = 'No person watched the updates this entry stands in for.';

/** Compose the record's `watching-waiver` entry. */
export function makeWatchingWaiver({ tag, ruling, ruledOn, at = null }) {
    return {
        kind: 'watching-waiver',
        tag,
        'watched-by-a-person': false,
        statement: WAIVER_STATEMENT,
        ruling,
        'ruled-on': ruledOn,
        at: at || new Date().toISOString(),
    };
}

/**
 * Validate a `watching-waiver` entry for the tag being published.
 *
 * @param {any} entry
 * @param {string} tag
 * @returns {{ok: boolean, reason?: string}}
 */
export function validateWatchingWaiver(entry, tag) {
    const no = (reason) => ({ ok: false, reason });
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return no('not an object');
    if (entry.kind !== 'watching-waiver') return no(`kind is "${entry.kind}", not "watching-waiver"`);
    if (entry.tag !== tag) return no(`it names ${entry.tag}, not ${tag}`);
    if (!WATCHING_WAIVER_TAGS.includes(tag)) {
        return no(`${tag} is not a tag this can be waived for (only ${WATCHING_WAIVER_TAGS.join(', ')})`);
    }
    if (entry['watched-by-a-person'] !== false || entry.statement !== WAIVER_STATEMENT) {
        return no('it does not say that no person watched');
    }
    // A witness or a device would make the waiver read as a watched update.
    for (const forbidden of ['attested-by', 'device', 'witness']) {
        if (entry[forbidden] != null) return no(`carries "${forbidden}", which belongs to a watched update`);
    }
    if (typeof entry.ruling !== 'string' || !entry.ruling.trim()) return no('it quotes no ruling');
    if (/[\r\n]/.test(entry.ruling)) return no('its ruling is not one line');
    if (!isCalendarDate(entry['ruled-on'])) {
        return no(`ruled-on is "${entry['ruled-on']}", not a date written YYYY-MM-DD`);
    }
    return { ok: true };
}

function isCalendarDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''))) return false;
    const time = Date.parse(`${value}T00:00:00Z`);
    return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

/**
 * What an automated check lacks to stand in for a watched update, or null when it lacks nothing.
 *
 * The production manifest hash is the record's own binding. The checked bytes are the test
 * channel's, which differ from production, so only the check itself can say which release it was for.
 *
 * @param {any} check
 * @param {Object} record
 * @returns {string|null}
 */
export function standInGap(check, record) {
    const valid = validateSwapCheck(check);
    if (!valid.ok) return valid.reason;
    if (!LANES.some((l) => l.id === check.lane)) return `${check.lane} is not a desktop lane`;
    if (check.result !== 'pass') return `its result is ${check.result}`;
    if (check['built-from-tag'] != null) return 'it swapped a throwaway build, not this release';
    const target = String(record.tag).replace(/^v/, '');
    if (check.to !== target) return `it updated to ${check.to}, not ${target}`;
    const previous = String(record['previous-tag'] ?? '').replace(/^v/, '');
    if (!previous) return 'the record names no previous release to update from';
    if (check.from !== previous) return `it updated from ${check.from}, not ${previous}`;
    const manifest = check['prod-manifest-sha256'];
    if (!manifest) return 'it carries no prod-manifest-sha256, so it is not bound to this release';
    if (manifest !== record['prod-manifest-sha256']) {
        return `it was made for the production manifest ${short(manifest)}, not ${short(record['prod-manifest-sha256'])}`;
    }
    return null;
}

// ------------------------------------------------------------ yml parsing

/**
 * Parse an electron-updater update-info file.
 *
 * Hand-rolled rather than pulling in js-yaml, for the same reason the
 * pnpm-parity audit hand-rolls its parser: a check that guards the
 * release path should not need the dependency tree it is guarding to be
 * installed correctly. The shape is fixed and narrow - electron-builder
 * writes it, nobody hand-edits it - so the parser only has to handle
 * that shape and must REFUSE anything else rather than guess.
 *
 * Note `sha512` here is BASE64, not hex: that is what app-builder-lib
 * writes and what electron-updater compares against.
 *
 * @param {string} text
 * @returns {{version: string, files: Array<{url: string, sha512: string, size: number|null}>, path: string|null}}
 */
export function parseUpdateInfo(text) {
    if (typeof text !== 'string' || !text.trim()) {
        throw new Error('update-info is empty');
    }
    const out = { version: '', files: [], path: null };
    let inFiles = false;
    let current = null;

    const push = () => {
        if (current) {
            if (!current.url) throw new Error('update-info file entry has no url');
            if (!current.sha512) throw new Error(`update-info entry ${current.url} has no sha512`);
            out.files.push(current);
        }
        current = null;
    };

    for (const raw of text.split('\n')) {
        const line = raw.replace(/\r$/, '');
        if (!line.trim()) continue;

        // A top-level key ends the files block. Checked before the
        // in-block branches so a malformed file cannot swallow the rest.
        const top = /^([A-Za-z0-9_]+):[ \t]*(.*)$/.exec(line);
        if (top) {
            push();
            inFiles = false;
            const [, key, value] = top;
            if (key === 'files') { inFiles = true; continue; }
            if (key === 'version') out.version = unquote(value);
            if (key === 'path') out.path = unquote(value);
            continue;
        }

        if (!inFiles) continue;

        const item = /^ +- +([A-Za-z0-9_]+):[ \t]*(.*)$/.exec(line);
        if (item) {
            push();
            current = { url: '', sha512: '', size: null };
            assign(current, item[1], unquote(item[2]));
            continue;
        }
        const cont = /^ +([A-Za-z0-9_]+):[ \t]*(.*)$/.exec(line);
        if (cont && current) {
            assign(current, cont[1], unquote(cont[2]));
            continue;
        }
    }
    push();

    if (!out.version) throw new Error('update-info has no version');
    // The `path`/`sha512` top-level pair is electron-builder's legacy
    // single-file form. getFileList() falls back to it when `files` is
    // absent, so a pointer with neither is not merely odd, it is one no
    // client can use.
    if (out.files.length === 0) throw new Error('update-info lists no files');
    return out;
}

function unquote(v) {
    return String(v ?? '').trim().replace(/^['"]|['"]$/g, '');
}

function assign(entry, key, value) {
    if (key === 'url') entry.url = value;
    else if (key === 'sha512') entry.sha512 = value;
    else if (key === 'size') entry.size = Number(value);
}

// --------------------------------------------------------- arch selection

/**
 * Which file an OS/arch resolves out of a pointer.
 *
 * A faithful re-implementation of `findFile` from electron-updater
 * 6.8.9 `out/providers/Provider.js`, including the part that matters:
 *
 *     filtered.find(f => f.url.includes(process.arch)) ?? filtered.shift()
 *
 * The fallback is the dangerous half. When no filename carries the
 * running arch, upstream silently takes the FIRST listed file, so an
 * x64 machine can be handed an arm64 installer with nothing logged
 * anywhere. `selection` reports which of the two branches fired so a
 * rehearsal can refuse the fallback rather than pass on a coin flip.
 *
 * `candidates` is reported because a fallback among several files is
 * order-dependent and is refused immediately. A one-file fallback still
 * needs the caller's independent filename architecture check before it is
 * accepted.
 *
 * macOS is NOT only `findFile`. MacUpdater first runs `filterFilesForArch`
 * over the list, and an Apple-silicon Mac (Rosetta included) keeps only the
 * arm64 files, so an x64 build under Rosetta installs the ARM64 zip. Pass
 * `{ os: 'darwin', isArm64Mac }` to apply that pre-filter first, in
 * upstream's order. `candidates` still counts the files of this extension
 * the feed offered BEFORE the pre-filter: it measures the choice there was
 * to get wrong, not what was left after it.
 *
 * @param {Array<{url: string}>} files
 * @param {string} arch      a process.arch value
 * @param {string} extension the update-capable format for the lane
 * @param {{os?: string, isArm64Mac?: boolean}} [host] the host, for MacUpdater's pre-filter
 * @returns {{file: {url: string}|null, selection: 'by-arch'|'first-listed'|'none', candidates: number}}
 */
export function selectFileForArch(files, arch, extension, { os, isArm64Mac = false } = {}) {
    const ofExtension = (list) => list.filter(
        (f) => f.url.toLowerCase().endsWith(`.${String(extension).toLowerCase()}`),
    );
    const candidates = ofExtension(files).length;
    const filtered = ofExtension(os === 'darwin' ? filterMacFilesForArch(files, isArm64Mac) : files);
    if (filtered.length === 0) return { file: null, selection: 'none', candidates };
    const byArch = filtered.find((f) => f.url.includes(arch));
    if (byArch) return { file: byArch, selection: 'by-arch', candidates };
    return { file: filtered[0], selection: 'first-listed', candidates };
}

/**
 * MacUpdater.filterFilesForArch from electron-updater 6.8.9 `out/MacUpdater.js`,
 * on this file's `{url: string}` shape: an arm64 Mac (Rosetta included) keeps
 * only the arm64 files when any are listed, and every other Mac drops them.
 * test/unit/desktop/updaterArchSelection.test.js pins it against the real one.
 *
 * @param {Array<{url: string}>} files
 * @param {boolean} isArm64Mac
 * @returns {Array<{url: string}>}
 */
export function filterMacFilesForArch(files, isArm64Mac) {
    const isArm64File = (f) => f.url.includes('arm64');
    if (isArm64Mac && files.some(isArm64File)) return files.filter((f) => isArm64File(f));
    return files.filter((f) => !isArm64File(f));
}

// The two mac zips a stable-mac.yml lists, so a device's choice is computed by the same selector.
const MAC_FEED_SHAPE = [{ url: 'app-x64-mac.zip' }, { url: 'app-arm64-mac.zip' }];

/**
 * The arch of the artifact a lane's NAMED device installs from a feed carrying both arches.
 * For a mac lane that is decided by the device's silicon, not the lane: MacUpdater treats
 * any Apple-silicon Mac, Rosetta included, as arm64. Every other lane installs its own arch.
 *
 * @param {import('./rehearsal-matrix.mjs').Lane} lane
 * @returns {string}
 */
export function deviceInstalledArch(lane) {
    if (lane?.os !== 'darwin' || !lane.deviceHost) return lane?.arch;
    // The translated build reports its own process.arch, which is what findFile matches on.
    const processArch = lane.deviceHost.translated ? lane.arch : lane.deviceHost.silicon;
    const { file } = selectFileForArch(MAC_FEED_SHAPE, processArch, lane.format,
        { os: 'darwin', isArm64Mac: lane.deviceHost.silicon === 'arm64' });
    return file && file.url.includes('arm64') ? 'arm64' : 'x64';
}

/**
 * Whether a recorded swap installed its own lane's artifact. A swap that names the arch it
 * exercised is read by that; one that does not (a legacy or hand-written entry) is judged by
 * what the lane's named device installs, since `attest` only ever records that device.
 *
 * @param {{lane: string, device?: string, 'exercised-arch'?: string}} swap
 * @returns {boolean}
 */
export function swapExercisesLane(swap) {
    const lane = laneById(swap?.lane);
    if (!lane) return false;
    if (swap['exercised-arch'] !== undefined) return swap['exercised-arch'] === lane.arch;
    return deviceInstalledArch(lane) === lane.arch;
}

/**
 * Whether a human swap entry updated a version to itself, the case validateSwapCheck refuses
 * for machine results as "nothing was swapped". An entry without `to` claims a swap into the
 * record's own release, so its target is the record tag; one without `from` is not judged here.
 *
 * @param {{from?: string, to?: string}} swap
 * @param {string} recordTag
 * @returns {boolean}
 */
export function swapIsSameVersion(swap, recordTag) {
    const norm = (v) => String(v ?? '').trim().replace(/^v/, '');
    const from = norm(swap?.from);
    if (!from) return false;
    return from === (norm(swap?.to) || norm(recordTag));
}

/** Whether a lane's named device installs another lane's artifact, so `attest` refuses it for this lane. */
export function laneDeviceCannotWitness(lane) {
    return Boolean(lane?.device) && deviceInstalledArch(lane) !== lane.arch;
}

// Say why the human half is still owed elsewhere, in the words `coverage` uses for the same waiver.
function cannotWitnessReason(lane) {
    return `this lane's named device cannot witness it (it installs the ${deviceInstalledArch(lane)} `
        + `artifact); operator hardware decision owed: name a native ${lane.arch} device in `
        + 'tools/release/rehearsal-matrix.mjs';
}

// Say why a runner name is not a place where the human half can be witnessed.
function ciRunnerWitnessReason() {
    return 'this lane\'s named device is a CI runner and cannot witness a swap; '
        + 'operator hardware decision owed: name a desktop or workstation in '
        + 'tools/release/rehearsal-matrix.mjs';
}

/** Whether a release whose OS set is `releaseOses` demands this lane; null means every lane is demanded. */
export function laneShippedIn(releaseOses, lane) {
    return releaseOses === null || releaseOses.has(lane.os);
}

/**
 * Split a run's failed lanes into the ones the release demands and notes for the rest, by `assertRecord`'s rule.
 *
 * @param {{lanes: object[], directLanes: object[], releaseArtifacts: string[]}} args
 * @returns {{demanded: object[], notes: string[]}}
 */
export function splitLaneFailures({ lanes, directLanes, releaseArtifacts }) {
    const releaseOses = osesInRelease(releaseArtifacts);
    const { directLanes: directIds } = lanesInRelease(releaseArtifacts);
    const demanded = [];
    const notes = [];
    for (const entry of lanes.filter((l) => !l.ok)) {
        const declared = laneById(entry.id);
        if (declared && !laneShippedIn(releaseOses, declared)) {
            notes.push(`lane ${entry.id} failed, and is not demanded: this release carries no ${declared.os} artifact`);
        } else {
            demanded.push(entry);
        }
    }
    for (const entry of directLanes.filter((l) => !l.ok)) {
        if (directIds.includes(entry.id)) {
            demanded.push(entry);
        } else {
            notes.push(`lane ${entry.id} failed, and is not demanded: this release carries no `
                + `${laneById(entry.id)?.artifact ?? 'artifact for it'}`);
        }
    }
    return { demanded, notes };
}

// ------------------------------------------------------------- the probe

/**
 * Run the feed-side half of a rehearsal for one lane.
 *
 * @param {Object} params
 * @param {import('./rehearsal-matrix.mjs').Lane} params.lane
 * @param {string} params.feedBase   e.g. https://downloads.xchain.io/wallet-staging/
 * @param {string} params.channel    the channel the rehearsal set was built for
 * @param {string} params.tag        vX.Y.Z
 * @param {typeof fetch} [params.fetch]
 * @param {Object} [params.pinned]   { armoredKey, fingerprint } override
 * @returns {Promise<Object>} the lane's record entry
 */
export async function probeLane({ lane, feedBase, channel, tag, fetch: fetchImpl, pinned }) {
    const doFetch = fetchImpl || globalThis.fetch;
    const base = String(feedBase).replace(/\/*$/, '/');
    const pointer = pointerNameFor({ channel, os: lane.os, arch: lane.arch });
    const entry = {
        id: lane.id,
        os: lane.os,
        arch: lane.arch,
        pointer,
        ok: false,
        checks: {},
    };

    const fail = (step, reason) => {
        entry.ok = false;
        entry.failed = step;
        entry.reason = reason;
        return entry;
    };

    // --- 1. the pointer exists and parses -------------------------------
    //
    // The raw text is kept, not just the parse. The shipped gate anchors
    // the pointer against the signed manifest, and handing it a
    // re-serialisation of our own parse would rehearse this harness
    // instead of the wallet.
    let info;
    let pointerText;
    try {
        const res = await doFetch(`${base}desktop/${encodeURIComponent(pointer)}`);
        if (!res?.ok) return fail('pointer', `HTTP ${res?.status ?? 'no response'} for ${pointer}`);
        pointerText = await res.text();
        info = parseUpdateInfo(pointerText);
    } catch (err) {
        return fail('pointer', String(err?.message || err));
    }
    entry.checks.pointer = 'ok';

    // --- 2. it names the version being rehearsed ------------------------
    const want = tag.replace(/^v/, '');
    if (info.version !== want) {
        return fail('version', `pointer says ${info.version}, rehearsing ${want}`);
    }
    entry.checks.version = info.version;

    // --- 3. selection resolves BY NAME, not by list order ---------------
    // The feed is judged for the lane's NATIVE host (an arm64 Mac for mac-arm64, an Intel Mac
    // for mac-x64); what the lane's named device installs is checked by `attest`.
    const { file, selection, candidates } = selectFileForArch(info.files, lane.arch, lane.format,
        { os: lane.os, isArm64Mac: lane.arch === 'arm64' });
    if (!file) {
        return fail('selection', `pointer lists no .${lane.format} for ${lane.id}`);
    }
    entry.selected = file.url;
    entry.checks.selection = selection;
    entry.checks.candidates = candidates;
    if (selection === 'first-listed' && candidates > 1) {
        // Not "probably fine". With more than one candidate, which
        // installer this lane receives is decided by the order
        // electron-builder happened to write the files in, and nothing
        // anywhere pins that order.
        return fail(
            'selection',
            `${lane.arch} matched no filename and fell back to the first of ${candidates} `
            + `listed .${lane.format} files (${file.url}). electron-updater would hand this `
            + 'machine that artifact whatever arch it is. Artifact names must carry their arch.',
        );
    }
    const selectedArch = artifactArch(file.url);
    entry.checks.selectedArch = selectedArch;
    if (selectedArch !== lane.arch) {
        return fail(
            'selection',
            `${lane.id} requires ${lane.arch}, but selected ${file.url} names `
            + `${selectedArch ?? 'no arch token'}. electron-updater would install that artifact `
            + 'for this lane.',
        );
    }

    // --- 4. the bytes are there and are the bytes the pointer claims ----
    let bytes;
    try {
        const res = await doFetch(`${base}desktop/${encodeURIComponent(file.url)}`);
        if (!res?.ok) return fail('download', `HTTP ${res?.status ?? 'no response'} for ${file.url}`);
        bytes = Buffer.from(await res.arrayBuffer());
    } catch (err) {
        return fail('download', String(err?.message || err));
    }
    const sha512 = createHash('sha512').update(bytes).digest('base64');
    if (sha512 !== file.sha512) {
        return fail('sha512', `${file.url} does not match the sha512 in ${pointer}`);
    }
    if (file.size != null && Number.isFinite(file.size) && file.size !== bytes.length) {
        return fail('size', `${file.url} is ${bytes.length} bytes, pointer says ${file.size}`);
    }
    entry.checks.sha512 = 'ok';
    entry.checks.bytes = bytes.length;

    // --- 5. the SHIPPED S5 gate, over the real bytes --------------------
    //
    // Imported, not reimplemented. This is the code the installed wallet
    // runs between download and install, and the stage-3 seam - a staging
    // build fetching its proof from the production feed - was invisible
    // precisely because nothing ever ran it against a staging feed.
    const { fetchReleaseManifest, platformLaneName, verifyDownloadedUpdate } = await import(
        pathToFileURL(UPDATE_VERIFY).href
    );
    const fetched = await fetchReleaseManifest({ feedBaseUrl: base, tag, fetch: doFetch });
    if (!fetched.ok) return fail('manifest', fetched.reason);

    const verdict = await verifyDownloadedUpdate({
        manifestBytes: fetched.manifestBytes,
        armoredSignature: fetched.armoredSignature,
        expectedTag: tag,
        artifactPath: file.url,
        artifactSha256: createHash('sha256').update(bytes).digest('hex'),
        artifactSha512: createHash('sha512').update(bytes).digest('hex'),
        pointerText,
        // The lane the installed wallet would name for itself, derived
        // from the same platform value rather than from the rehearsal's
        // own vocabulary, so the probe asks the shipped question.
        lane: platformLaneName({ platform: lane.os }),
        ...(pinned === undefined ? {} : { pinned }),
    });
    if (!verdict.ok) return fail('verify', verdict.reason);
    entry.checks.signedManifest = 'ok';

    entry.ok = true;
    return entry;
}

// -------------------------------------------------- the direct-lane probe

/**
 * An in-memory stand-in for the client's `localStorage`.
 *
 * A fresh one per direction, so the prefs one check writes cannot decide
 * the next one's answer. `force` skips the interval but not the opt-out,
 * and sharing a store would make the ORDER of the directions below
 * load-bearing, which is the kind of coupling a rehearsal must not have.
 */
function memoryStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
        clear: () => map.clear(),
    };
}

/**
 * Run the feed-side halves of a rehearsal for one DIRECT lane.
 *
 * The desktop probe re-implements electron-updater's selection rule
 * because upstream cannot be driven headlessly. The direct lane has the
 * opposite property and this takes advantage of it: the client is our
 * own module, it takes its `fetch` and its `storage` as arguments, and
 * it is the same file that ships inside the APK. So nothing here is a
 * re-implementation. The shipped `checkForDirectUpdate` is imported and
 * RUN, against the real published feed, and what is recorded is what a
 * phone would have been told.
 *
 * The client hard-codes its production feed URL, deliberately (a wallet
 * that takes its update endpoint from configuration has a remote
 * kill-switch). That is turned into a check rather than an obstacle: the
 * injected fetch REFUSES any URL but the one the client asks for, and
 * only then maps it onto the feed being rehearsed. A release that
 * publishes `latest.json` somewhere the shipped client does not read
 * fails here, which is the one defect no amount of looking at the feed
 * by hand would catch.
 *
 * @param {Object} params
 * @param {import('./rehearsal-matrix.mjs').DirectLane} params.lane
 * @param {string} params.feedBase          e.g. https://downloads.xchain.io/wallet/
 * @param {string} params.tag               vX.Y.Z
 * @param {string|null} [params.previousVersion]  the version an old install reports
 * @param {typeof fetch} [params.fetch]
 * @param {Object} [params.pinned]          { armoredKey, fingerprint } override
 * @param {boolean} [params.staged]         read the manifest a staging publish wrote for
 *                                          the direct-lane partial (stagedDirectManifestPath)
 * @returns {Promise<Object>} the lane's record entry
 */
export async function probeDirectLane({
    lane, feedBase, tag, previousVersion = null, fetch: fetchImpl, pinned, staged = false,
}) {
    const doFetch = fetchImpl || globalThis.fetch;
    const base = String(feedBase).replace(/\/*$/, '/');
    const entry = {
        id: lane.id,
        os: lane.os,
        arch: lane.arch,
        feed: lane.feed,
        ok: false,
        checks: {},
    };
    const fail = (step, reason) => {
        entry.ok = false;
        entry.failed = step;
        entry.reason = reason;
        return entry;
    };

    const client = await import(
        pathToFileURL(resolvePath(WALLET_ROOT, lane.client)).href
    );

    const feedUrl = String(client.UPDATE_FEED_URL || '');
    let feedPath;
    try {
        feedPath = new URL(feedUrl).pathname.replace(/^\/+/, '');
    } catch {
        return fail('client-feed-url', `${lane.client} exports no usable UPDATE_FEED_URL`);
    }
    if (!feedPath.endsWith(lane.feed)) {
        return fail(
            'client-feed-url',
            `the shipped client reads ${feedUrl}, but this lane publishes ${lane.feed}. `
            + 'One of the two moved and the other did not, and every direct install would '
            + 'read the wrong path (or a 404) forever.',
        );
    }
    entry.checks.clientFeedUrl = feedUrl;

    // The URL the client asks for is checked here, not assumed: this is the
    // only place the shipped constant and the published path are compared
    // against each other rather than against a memory of each other.
    let requested = 0;
    const clientFetch = async (url, init) => {
        requested += 1;
        if (String(url) !== feedUrl) {
            throw new Error(`the client asked for ${String(url)}, not its own feed URL`);
        }
        return doFetch(`${base}${lane.feed}`, init);
    };

    let published;
    try {
        const res = await doFetch(`${base}${lane.feed}`);
        if (!res?.ok) return fail('feed', `HTTP ${res?.status ?? 'no response'} for ${lane.feed}`);
        const text = await res.text();
        // The client refuses a body over its own cap and returns null, which
        // is indistinguishable from being offline. Checked separately so an
        // oversized feed reads as "the feed is wrong", not "no notice today".
        // Counted in UTF-8 bytes: the Android bridge caps bytes, not characters.
        const feedBytes = Buffer.byteLength(text, 'utf8');
        if (feedBytes > client.UPDATE_FEED_MAX_BYTES) {
            return fail('feed', `${lane.feed} is ${feedBytes} bytes; the shipped client `
                + `reads at most ${client.UPDATE_FEED_MAX_BYTES} and would ignore it silently`);
        }
        published = client.parseUpdateFeed(JSON.parse(text));
    } catch (err) {
        return fail('feed', String(err?.message || err));
    }
    entry.checks.feed = 'ok';

    const want = tag.replace(/^v/, '');
    if (published !== want) {
        return fail('version', `${lane.feed} says ${published}, rehearsing ${want}`);
    }
    entry.checks.version = published;

    // Direction 1: an install already on this release must be told NOTHING.
    // A notice here would be a wallet nagging every user on the current
    // version to go and re-download it, which is both useless and exactly
    // the shape a download-something-now phishing prompt takes.
    try {
        const same = await client.checkForDirectUpdate({
            currentVersion: want, fetchImpl: clientFetch, storage: memoryStorage(), force: true,
        });
        if (same !== null) {
            return fail('direction-current', `an install on ${want} was offered `
                + `${JSON.stringify(same)}; a current install must get null`);
        }
    } catch (err) {
        return fail('direction-current', String(err?.message || err));
    }
    entry.checks.currentInstall = 'silent';

    // Direction 2: an install on the previous release must be told about
    // this one, by name, in text this process composed.
    if (previousVersion) {
        try {
            const older = await client.checkForDirectUpdate({
                currentVersion: previousVersion,
                fetchImpl: clientFetch,
                storage: memoryStorage(),
                force: true,
            });
            if (!older) {
                return fail('direction-previous', `an install on ${previousVersion} was `
                    + `offered nothing, with ${want} on the feed`);
            }
            if (older.version !== want) {
                return fail('direction-previous', `the notice names ${older.version}, not ${want}`);
            }
            // Byte-for-byte against the local composer. The feed is untrusted
            // input into a wallet UI, and "no feed bytes are rendered" is the
            // property that keeps an update notice from becoming a phishing
            // surface. It is worth re-checking against the LIVE feed and not
            // only in a unit test with a fixture body.
            if (older.notice !== client.updateNoticeText(want)) {
                return fail('direction-previous', 'the notice text is not the one composed '
                    + 'locally from the version number, so something from the feed reached it');
            }
            entry.checks.previousInstall = older.version;
            entry.checks.notice = older.notice;
        } catch (err) {
            return fail('direction-previous', String(err?.message || err));
        }
    } else {
        entry.checks.previousInstall = 'skipped: no previous release to notify';
    }

    // Direction 3: an install AHEAD of the feed is told nothing either. A
    // wallet that announces an older version as "available" is telling its
    // user to downgrade past a fix, and the comparison that prevents it is
    // numeric per field, which is exactly the comparison a string compare
    // gets wrong at 0.9.0 -> 0.10.0.
    try {
        const ahead = bumpMinor(want);
        const newer = await client.checkForDirectUpdate({
            currentVersion: ahead, fetchImpl: clientFetch, storage: memoryStorage(), force: true,
        });
        if (newer !== null) {
            return fail('direction-newer', `an install on ${ahead} was offered ${want}`);
        }
        entry.checks.aheadInstall = 'silent';
    } catch (err) {
        return fail('direction-newer', String(err?.message || err));
    }

    entry.checks.feedRequests = requested;

    // The notice sends a user to download the APK by hand. If that file is
    // not there, or is not the one K1 signed for this tag, the notice is an
    // instruction to nowhere and the fingerprint step it tells them to do
    // cannot succeed. Same shipped gate the desktop lanes run, over the
    // artifact a person would fetch rather than one an updater would.
    //
    // The ARTIFACT half by name, because this lane has no channel pointer
    // to anchor: the direct APK lane is not electron-updater,
    // nothing emits a `<channel>*.yml` for it, and Android re-checks the
    // package signature at install. Asking for the weaker gate explicitly
    // is the point - the desktop entry point demands a pointer, so no
    // desktop caller can land here by leaving an argument out.
    const { fetchReleaseManifest, parseManifest, verifyDownloadedArtifact } = await import(
        pathToFileURL(UPDATE_VERIFY).href
    );
    // On a staging feed the APK's manifest sits under its own name, beside the
    // desktop rehearsal set's manifest for the same tag, so the shipped reader
    // is pointed at it rather than at the desktop one.
    const manifestPath = staged ? stagedDirectManifestPath(tag) : `RELEASE_HASHES/${tag}.txt`;
    const canonical = `${base}RELEASE_HASHES/${tag}.txt`;
    const manifestFetch = (url, init) => {
        const u = String(url);
        if (u === canonical) return doFetch(`${base}${manifestPath}`, init);
        if (u === `${canonical}.asc`) return doFetch(`${base}${manifestPath}.asc`, init);
        return doFetch(url, init);
    };
    const fetched = await fetchReleaseManifest({ feedBaseUrl: base, tag, fetch: manifestFetch });
    if (!fetched.ok) return fail('manifest', fetched.reason);
    entry.checks.manifestPath = manifestPath;

    const parsed = parseManifest(Buffer.from(fetched.manifestBytes).toString('utf8'));
    if (!parsed.ok) return fail('manifest', parsed.reason);
    // Select by the lane's own glob: the store and full APKs share a manifest.
    const apks = [...parsed.entries.keys()].filter((n) => basenameGlobMatch(lane.artifact, n));
    if (apks.length !== 1) {
        return fail('artifact', `the signed manifest for ${tag} covers ${apks.length} `
            + `file(s) matching ${lane.artifact}; lane ${lane.id} is exactly one universal APK`);
    }
    const apk = apks[0];
    entry.selected = apk;

    let bytes;
    try {
        const res = await doFetch(`${base}android/${encodeURIComponent(apk)}`);
        if (!res?.ok) return fail('download', `HTTP ${res?.status ?? 'no response'} for ${apk}`);
        bytes = Buffer.from(await res.arrayBuffer());
    } catch (err) {
        return fail('download', String(err?.message || err));
    }
    entry.checks.bytes = bytes.length;

    const verdict = await verifyDownloadedArtifact({
        manifestBytes: fetched.manifestBytes,
        armoredSignature: fetched.armoredSignature,
        expectedTag: tag,
        artifactPath: apk,
        artifactSha256: createHash('sha256').update(bytes).digest('hex'),
        // Named, because the gate asks which lane a partial manifest has to cover.
        lane: lane.shippedLane,
        ...(pinned === undefined ? {} : { pinned }),
    });
    if (!verdict.ok) return fail('verify', verdict.reason);
    entry.checks.signedManifest = 'ok';

    entry.ok = true;
    return entry;
}

/**
 * Where `publish.sh --staging` puts a direct-lane partial's signed manifest.
 *
 * The desktop rehearsal set keeps `RELEASE_HASHES/<tag>.txt` on the staging
 * feed, because the installed rehearsal build reads exactly that path during
 * the swap. The APK partial is signed separately for the same tag, so it
 * cannot share the name: the set staged second would replace the other's
 * manifest, and a release carrying an APK could not pass `assert`. The
 * basename stays `<tag>.txt` so verify.sh's
 * filename anchor still reads the tag.
 */
export function stagedDirectManifestPath(tag) {
    return `RELEASE_HASHES/android/${tag}.txt`;
}

/** The next minor of a strict MAJOR.MINOR.PATCH, for the downgrade direction. */
function bumpMinor(version) {
    const [major, minor] = String(version).split('.');
    return `${major}.${Number(minor) + 1}.0`;
}

// ------------------------------------------------- per-release requirement

/**
 * How many OSes must show a real swap for THIS release (§7.5).
 *
 * @param {Object} params
 * @param {string} params.repo
 * @param {string} params.tag
 * @param {string|null} params.previousTag
 * @returns {{requirement: 'one-os'|'all-os'|'bootstrap', reason: string, paths?: string[]}}
 */
export function swapRequirement({ repo, tag, previousTag, run = gitRun }) {
    if (!previousTag) {
        return {
            requirement: 'bootstrap',
            reason: 'no previous release: there is no earlier staging build to update FROM, '
                + 'so no swap can be performed. The feed-side probes still run.',
        };
    }
    let changed = [];
    try {
        changed = run(repo, ['diff', '--name-only', `${previousTag}..${tag}`])
            .split('\n').map((s) => s.trim()).filter(Boolean);
    } catch (err) {
        // Cannot tell => assume the expensive answer. The cheap answer is
        // the one that ships an unrehearsed swap to two thirds of the fleet.
        return {
            requirement: 'all-os',
            reason: `could not diff ${previousTag}..${tag} (${String(err?.message || err)}); `
                + 'defaulting to the strict requirement',
        };
    }
    const hits = changed.filter(isAllOsTriggerPath);
    if (hits.length > 0) {
        return {
            requirement: 'all-os',
            reason: `this release touches updater / vault / release-path code`,
            paths: hits,
        };
    }
    // A lockfile change may be an updater or shell bump with no first-party path touched.
    if (changed.includes('pnpm-lock.yaml')) {
        const bumped = lockedPackageChanges({ repo, tag, previousTag, run });
        if (bumped === null) {
            return {
                requirement: 'all-os',
                reason: `could not compare the resolved updater/shell versions in pnpm-lock.yaml `
                    + `between ${previousTag} and ${tag}; defaulting to the strict requirement`,
                paths: ['pnpm-lock.yaml'],
            };
        }
        if (bumped.length > 0) {
            return {
                requirement: 'all-os',
                reason: `this release changes the updater / shell packages: ${bumped.join('; ')}`,
                paths: ['pnpm-lock.yaml'],
            };
        }
    }
    return { requirement: 'one-os', reason: 'no updater, vault or release-path files changed' };
}

/**
 * The lockfile entries each named package resolves to, or null when the text
 * is not a lockfile this parse understands (which callers treat as changed).
 *
 * Entry keys are compared whole, version plus any parenthesised peer or
 * patch suffix, so a patch or peer change counts as a change.
 *
 * @param {string} lockText
 * @param {string[]} names
 * @returns {Record<string, string[]>|null}
 */
export function resolvedPackageEntries(lockText, names) {
    const text = String(lockText ?? '');
    // Refuse text with no lockfileVersion line: an unknown layout is "could not compare", never "unchanged".
    if (!/^lockfileVersion: /m.test(text)) return null;
    const out = {};
    for (const name of names) {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const entry = new RegExp(`^ {2}'?${escaped}@([^\\s'][^\\n']*)'?:[ \\t]*$`, 'gm');
        out[name] = [...new Set([...text.matchAll(entry)].map((m) => m[1]))].sort();
    }
    // Refuse a parse that found no electron or electron-updater: both ship in every desktop build.
    for (const required of ['electron', 'electron-updater']) {
        if (names.includes(required) && out[required].length === 0) return null;
    }
    return out;
}

/**
 * Which ALL_OS_TRIGGER_PACKAGES resolve differently at the two tags, as
 * "name from -> to" strings, or null when either lockfile cannot be read.
 */
function lockedPackageChanges({ repo, tag, previousTag, run }) {
    let before;
    let after;
    try {
        before = resolvedPackageEntries(run(repo, ['show', `${previousTag}:pnpm-lock.yaml`]), ALL_OS_TRIGGER_PACKAGES);
        after = resolvedPackageEntries(run(repo, ['show', `${tag}:pnpm-lock.yaml`]), ALL_OS_TRIGGER_PACKAGES);
    } catch {
        return null;
    }
    if (!before || !after) return null;
    const shown = (entries) => (entries.length > 0 ? entries.join(', ') : '(absent)');
    return ALL_OS_TRIGGER_PACKAGES
        .filter((name) => before[name].join('\n') !== after[name].join('\n'))
        .map((name) => `${name} ${shown(before[name])} -> ${shown(after[name])}`);
}

/** shipped-lanes.txt lane name -> the LANES `os` its artifacts belong to. */
const LANE_NAME_TO_OS = { mac: 'darwin', linux: 'linux', windows: 'win32' };

/**
 * Which lanes `coverage` demands a swap of: each lane whose row is SHIPPED, plus each lane
 * the release in hand carries, since a first release lands before its row flips.
 *
 * Fails shut: an unreadable list, an unknown status or a lane with no row demands the lane.
 *
 * @param {Object} params
 * @param {string|null} params.lanesText          shipped-lanes.txt, or null if unreadable
 * @param {string[]} [params.releaseArtifacts]    the release in hand, when one is named
 * @returns {{demanded: Set<string>, waived: Map<string, string>, reason: string|null}}
 */
export function coverageDemand({ lanesText, releaseArtifacts }) {
    const all = [...LANES, ...DIRECT_LANES];
    const everything = (reason) => ({ demanded: new Set(all.map((l) => l.id)), waived: new Map(), reason });
    if (typeof lanesText !== 'string') return everything('the lane list could not be read');
    const status = new Map();
    for (const line of lanesText.split('\n')) {
        const [lane, word] = line.trim().split(/\s+/);
        if (!lane || lane.startsWith('#')) continue;
        if (word !== 'SHIPPED' && word !== 'NOT-SHIPPED') {
            return everything(`lane '${lane}' declares status '${word ?? ''}'`);
        }
        status.set(lane, word);
    }
    if (status.size === 0) return everything('the lane list declares no lanes');
    let carried = { oses: new Set(), direct: [] };
    if (releaseArtifacts !== undefined) {
        const oses = osesInRelease(releaseArtifacts);
        if (oses === null) {
            return everything('the release named by --prod-input carries no artifact any lane recognises');
        }
        carried = { oses, direct: lanesInRelease(releaseArtifacts).directLanes };
    }
    const demanded = new Set();
    const waived = new Map();
    for (const lane of all) {
        const direct = DIRECT_LANES.includes(lane);
        const name = direct
            ? lane.shippedLane
            : Object.keys(LANE_NAME_TO_OS).find((n) => LANE_NAME_TO_OS[n] === lane.os);
        const inHand = direct ? carried.direct.includes(lane.id) : carried.oses.has(lane.os);
        if (status.get(name) === 'NOT-SHIPPED' && !inHand) waived.set(lane.id, `${name} is NOT-SHIPPED`);
        else demanded.add(lane.id);
    }
    return { demanded, waived, reason: null };
}

/**
 * The OSes that have no published predecessor at `previousTag`, and whose
 * swap is therefore unrehearsABLE rather than unrehearsed (`dq-12`,
 * operator 2026-08-11).
 *
 * WHY THIS IS PER-LANE AND NOT PER-RELEASE. `swapRequirement` above waives
 * the swap when there is no previous TAG at all, on the correct reasoning
 * that a first release has nothing to update FROM. But a tag is not a
 * publication: v0.336.0 exists and shipped ANDROID ONLY, so at v0.338.0 -
 * the first desktop release - every desktop OS was being asked for a swap
 * from a build that was never published to any feed. The requirement was
 * unsatisfiable by construction, and the waiver written for exactly that
 * situation did not fire because it was reading the wrong fact.
 *
 * WHERE THE FACT COMES FROM, AND WHY IT IS NO LONGER shipped-lanes.txt.
 * This read the previous tag's roster and asked which lanes said SHIPPED,
 * on the reasoning that a lane flips to SHIPPED in the commit recording
 * its first release. That reasoning is sound and the file does not obey
 * it: the flip is a human step, and for v0.338.0 - the release that put
 * mac and Linux on the feed - it landed AFTER the tag was cut. So the
 * frozen v0.338.0 roster says `mac NOT-SHIPPED` and `linux NOT-SHIPPED`
 * about the very release that shipped them, and at v0.339.0 this function
 * waived the swap for BOTH desktop OSes and `assert` exited 0. Measured,
 * not theorised (frontier row 147): the waiver fired on a false
 * premise for the first release that had a real predecessor to swap from,
 * which is the one case the gate exists for.
 *
 * The defect is structural rather than clerical. A roster at tag N is a
 * DECLARATION made before N is published, so it can only describe N's own
 * lanes if somebody remembers; and no gate can check that memory, because
 * the thing it would check against is the publish that has not happened.
 *
 * So the fact is read from the FEED instead: the previous tag's published
 * `RELEASE_HASHES/<tag>.txt` lists exactly the artifacts that reached
 * users, K1-signed, and its absence is exactly "that tag published
 * nothing". That is not a declaration anybody has to maintain - it is the
 * publication itself, and it cannot disagree with what users can install.
 *
 * FAIL-SHUT, like everything else here, and now in the direction that
 * matters: if the manifest cannot be read for any reason OTHER than a
 * clean 404, NOTHING is treated as bootstrap and every OS keeps its swap
 * requirement. A network blip must never be the sentence that waives a
 * gate. A 404 is not a blip: it is the feed saying the tag published no
 * manifest, which is the bootstrap case itself. `run` resolves the previous
 * tag with `previousPublishedTag`, so an unpublished tag reaches this only
 * when an operator names it with --previous-tag.
 *
 * A PUBLICATION IS NOT NECESSARILY A DESKTOP PUBLICATION. An Android-only
 * partial publishes a manifest with no desktop artifact, and desktop users
 * still update from the desktop release before it. So, given `repo`, each OS
 * is resolved to the newest published manifest at or before `previousTag`
 * that carries it, and an OS is waived only when no such manifest exists.
 * Every refusal along that walk (tag listing, non-404 status, network) fails
 * shut exactly like the single read above.
 *
 * @returns {Promise<{oses: string[], reason: string}>}
 */
export async function bootstrapOsesAt({ previousTag, prodFeedBase, fetchImpl = fetch, repo = null, run = gitRun }) {
    const desktopOses = [...new Set(Object.values(LANE_NAME_TO_OS))];
    if (!previousTag) {
        return { oses: desktopOses, reason: 'no previous release: no lane has a published predecessor' };
    }
    if (!prodFeedBase) {
        return {
            oses: [],
            reason: 'no production feed base was resolved, so what '
                + `${previousTag} published is unknown; no lane is treated as bootstrap`,
        };
    }
    // Without a repo there is no history to walk, so only `previousTag` is read.
    let walk = [previousTag];
    if (repo) {
        try {
            walk = [previousTag, ...earlierTagsOf(repo, previousTag, run)];
        } catch (err) {
            return {
                oses: [],
                reason: `could not list the tags before ${previousTag} `
                    + `(${String(err?.message || err)}); no lane is treated as bootstrap`,
            };
        }
    }
    // Newest-first, so the first manifest carrying an OS is that OS's predecessor.
    const predecessor = new Map();
    for (const candidate of walk) {
        let published;
        try {
            published = await publishedOsesAt({ previousTag: candidate, prodFeedBase, fetchImpl });
        } catch (err) {
            return {
                oses: [],
                reason: `could not read the published manifest for ${candidate} `
                    + `(${String(err?.message || err)}); no lane is treated as bootstrap`,
            };
        }
        for (const os of published.oses) {
            if (!predecessor.has(os)) predecessor.set(os, candidate);
        }
        if (desktopOses.every((os) => predecessor.has(os))) break;
    }
    const oses = desktopOses.filter((os) => !predecessor.has(os));
    const from = [...predecessor].map(([os, t]) => `${os} from ${t}`).join(', ');
    const where = `${String(prodFeedBase).replace(/\/+$/, '')}/RELEASE_HASHES/`;
    return {
        oses,
        reason: oses.length
            ? `no manifest published at or before ${previousTag} carries a ${oses.join(', ')} `
              + `artifact (read from ${where}${from ? `; ${from}` : ''}), so those lanes have `
              + 'nothing to update FROM'
            : `every desktop lane has a published predecessor (${from}, read from ${where})`,
    };
}

/**
 * The production feed base, taken from the desktop builder config.
 *
 * Evaluated with XCHAIN_STAGING_FEED_URL cleared, because that variable is
 * what makes the config answer with the STAGING feed (§7.5): a rehearsal
 * run has every reason to have it set in the environment, and reading the
 * staging feed here would ask the staging tree what production published.
 *
 * The config names the DESKTOP directory (`.../wallet/desktop/`) because
 * that is where the channel pointers and installers live, but
 * `RELEASE_HASHES/` sits one level up at the feed ROOT, shared with every
 * other lane - the same root/desktop distinction that makes `run --feed`
 * 404 all eight lanes when it is handed the desktop directory. So the
 * trailing `desktop/` is dropped here, once, rather than by each caller.
 *
 * Returns null rather than throwing, so an unreadable config reaches
 * `bootstrapOsesAt`'s fail-shut branch instead of aborting the run.
 *
 * @returns {string|null}
 */
export function resolveProdFeed(repo) {
    const saved = process.env.XCHAIN_STAGING_FEED_URL;
    try {
        delete process.env.XCHAIN_STAGING_FEED_URL;
        const { url } = readPublishConfig(join(repo, 'packages/desktop/electron-builder.config.cjs'));
        return String(url).replace(/\/+$/, '').replace(/\/desktop$/, '');
    } catch {
        return null;
    } finally {
        if (saved !== undefined) process.env.XCHAIN_STAGING_FEED_URL = saved;
    }
}

/**
 * Which desktop OSes a published tag actually put on the production feed.
 *
 * Reads the tag's own signed release manifest, which is the only record of
 * a publish that nobody has to remember to update. Artifact names are
 * mapped to OSes by `osesInRelease`, the same mapping the release in hand
 * is scoped with, so "what the previous release shipped" and "what this
 * release ships" are answered by one rule rather than two.
 *
 * A 404 means the tag published no manifest at all. Every other non-OK
 * status, or a 200 that is not a complete manifest for this tag, throws so
 * the caller fails shut rather than reading an error page as an empty release.
 *
 * @returns {Promise<{oses: Set<string>, source: string}>}
 */
export async function publishedOsesAt({ previousTag, prodFeedBase, fetchImpl = fetch }) {
    const url = `${String(prodFeedBase).replace(/\/+$/, '')}/RELEASE_HASHES/${previousTag}.txt`;
    const parsed = await readPublishedManifest({ url, tag: previousTag, fetchImpl });
    if (!parsed) return { oses: new Set(), source: `${url} (404, nothing published)` };
    return { oses: osesInRelease([...parsed.entries.keys()]) || new Set(), source: url };
}

async function readPublishedManifest({ url, tag, fetchImpl }) {
    const res = await fetchImpl(url);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const { parseManifest } = await import(pathToFileURL(UPDATE_VERIFY).href);
    const parsed = parseManifest(await res.text());
    if (!parsed.ok) throw new Error(`${url} is not a release manifest (${parsed.reason})`);
    if (parsed.header.tag?.replace(/-resign\d+$/, '') !== tag) {
        throw new Error(`${url} describes ${parsed.header.tag || 'no tag'}, not ${tag}`);
    }
    return parsed;
}

/**
 * Which OSes the release in hand actually carries artifacts for.
 *
 * `lanesInRelease` answers desktop yes/no for the whole release, which was
 * right while a desktop release meant all six lanes. A partial release
 * makes that too coarse: v0.338.0 ships mac and Linux, and the
 * gate demanded passing WINDOWS lanes of it, for a lane whose artifacts it
 * deliberately does not contain and whose signing identity does not exist.
 *
 * Same fail-shut posture: an unusable listing returns null, and callers
 * treat null as "every OS", which is the historical behaviour. A non-empty
 * listing that names no desktop artifact and no direct-lane artifact is
 * unusable too.
 *
 * @returns {Set<string>|null}
 */
export function osesInRelease(releaseArtifacts) {
    if (!Array.isArray(releaseArtifacts) || releaseArtifacts.length === 0) return null;
    const names = releaseArtifacts.map((n) => String(n).split('/').pop().toLowerCase());
    const found = new Set();
    for (const lane of LANES) {
        const ext = `.${lane.format.toLowerCase()}`;
        // `zip` is emitted by both the mac and windows lanes, and only the
        // mac one is update-capable, so the darwin claim needs the token
        // too: a *win*.zip must never read as a macOS artifact.
        const hit = names.some((n) => n.endsWith(ext)
            && (lane.os !== 'darwin' || n.includes('mac')));
        if (hit) found.add(lane.os);
    }
    // Nothing recognised and no direct-lane artifact either: a listing this
    // function could not read, which is not the same as a release with no
    // desktop half. An APK-only or android-plus-extension listing keeps its
    // empty set, since it names a shape the direct lanes already claim.
    if (found.size === 0 && !lanesInRelease(releaseArtifacts).direct) return null;
    return found;
}

function gitRun(repo, args) {
    // Raise the 1 MiB default: `git show <tag>:pnpm-lock.yaml` reads a whole lockfile.
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/**
 * Is this process running inside a CI job?
 *
 * Read from the environment every runner sets, and read at CALL time
 * rather than at import, so a test can drive both answers without
 * reloading the module.
 */
export function inCi(env = process.env) {
    return Boolean(env.GITHUB_ACTIONS || env.CI || env.BUILDKITE || env.GITLAB_CI);
}

// ------------------------------------------------------------- the record

/**
 * Check a record against the release actually in hand.
 *
 * Called by publish.sh before a PRODUCTION publish. Every check here
 * exists to stop one specific way a record can be true of something
 * other than this release.
 *
 * `releaseArtifacts` is the artifact basenames the release actually
 * contains, and it decides WHICH lane sets have to be answered for.
 * Omitting it keeps the historical behaviour: every desktop
 * lane is demanded and the direct lane is not considered. Passing it can
 * only add requirements, with one deliberate exception - a release that
 * positively carries an APK and no electron-updater artifact is not
 * asked for desktop evidence, because there is no desktop lane in it.
 * An empty or unrecognised listing takes the strict branch rather than
 * the permissive one: "I could not tell what this release is" must never
 * be the sentence that waives a gate.
 *
 * @param {Object} params
 * @param {Object} params.record
 * @param {string} params.tag
 * @param {string} params.prodManifestSha256
 * @param {string[]} [params.releaseArtifacts]
 * @returns {{ok: boolean, problems: string[], notes: string[], unwatched?: string[]}}
 *          `unwatched` names the OSes a watching waiver stood in for, and is absent without one
 */
export function assertRecord({ record, tag, prodManifestSha256, releaseArtifacts }) {
    const problems = [];
    const notes = [];

    if (!record || record['record-version'] !== RECORD_VERSION) {
        return { ok: false, problems: [`record-version is not ${RECORD_VERSION}`], notes };
    }
    if (record.tag !== tag) {
        problems.push(`record is for ${record.tag}, publishing ${tag}`);
    }

    // THE BINDING THAT MAKES A RECORD UNREUSABLE. A rehearsal proves
    // something about a specific set of signed bytes. Re-cutting a
    // release under the same tag (a rebuild after a failed lane, say)
    // produces a different manifest, and without this the old record
    // would still read as green for bytes nobody rehearsed.
    if (record['prod-manifest-sha256'] !== prodManifestSha256) {
        problems.push(
            'the record was made against a different production manifest '
            + `(recorded ${short(record['prod-manifest-sha256'])}, in hand ${short(prodManifestSha256)}). `
            + 'Re-rehearse: these are not the bytes that were rehearsed.',
        );
    }

    // A rehearsal run against a key the shipped app does not pin proves
    // the plumbing and nothing about trust.
    if (record['pinned-key-override']) {
        problems.push(
            'the rehearsal used a pinned-key override, so the K1 path it '
            + 'exercised is not the one the shipped app uses',
        );
    }

    const {
        desktop: desktopInRelease, direct: directInRelease, directLanes: directIds,
    } = lanesInRelease(releaseArtifacts);

    // Which OSes this release actually carries. Null means the
    // listing could not be read, and null keeps the historical every-lane
    // behaviour rather than waiving anything.
    const releaseOses = osesInRelease(releaseArtifacts);
    const laneShipsHere = (lane) => laneShippedIn(releaseOses, lane);

    const lanes = Array.isArray(record.lanes) ? record.lanes : [];
    if (desktopInRelease) {
        const missing = LANES.filter((l) => laneShipsHere(l) && !lanes.some((r) => r.id === l.id));
        if (missing.length) {
            problems.push(`no result for lane(s): ${missing.map((l) => l.id).join(', ')}`);
        }
    }
    for (const lane of lanes) {
        const declared = laneById(lane.id);
        // A lane this release does not ship is reported, never demanded: a
        // rehearsal run probes every shipped lane, so a partial release's
        // record legitimately carries failures for lanes it has no
        // artifacts for. Demanding those made a mac+Linux release
        // unpublishable on the absence of a Windows signing identity,
        // which is the exact coupling removed from sign.sh.
        if (declared && !laneShipsHere(declared)) {
            if (!lane.ok) {
                notes.push(`lane ${lane.id} failed, and is not demanded: this release carries no `
                    + `${declared.os} artifact`);
            }
            continue;
        }
        if (!lane.ok) problems.push(`lane ${lane.id} failed at ${lane.failed}: ${lane.reason}`);
    }

    // The swap half.
    const swaps = Array.isArray(record.swaps) ? record.swaps : [];

    // An attestation whose witness is a machine is not an attestation, and
    // the only way one arrives is by hand or by a job that called `attest`
    // (which refuses to run in CI). Refused here too, because this is the
    // gate publish.sh runs and it is the last place the substitution can
    // be caught.
    for (const swap of swaps.filter((s) => deviceNamesCiRunner(s.device))) {
        problems.push(
            `the swap on ${swap.lane} names ${swap.device} as the device it was watched on. A runner has `
            + 'no person at it, so this is not a witnessed swap; attest it on a desktop or workstation.',
        );
    }
    for (const swap of swaps) {
        if (/^\s*(github[ -]?actions?|ci|runner|automation|automated|bot|robot)\b/i
            .test(String(swap['attested-by'] || ''))) {
            problems.push(
                `the swap on ${swap.lane} is attested by "${swap['attested-by']}", which names a `
                + 'CI system rather than a person. Whether the download replaced the running app '
                + 'is an OS-level fact no job in the process can observe; file a machine result '
                + 'with `rehearse.mjs check` instead, which records it as separate evidence.',
            );
        }
    }

    // AUTOMATED CHECKS ARE READ HERE AND ARE DELIBERATELY ABSENT FROM THE
    // TALLY BELOW. They can add a problem (a check that watched the swap
    // NOT happen is the strongest possible reason to stop) and they add a
    // note, but no number of them moves an OS into `swappedOs`.
    const automated = Array.isArray(record['automated-checks']) ? record['automated-checks'] : [];
    for (const auto of automated) {
        const valid = validateSwapCheck(auto);
        // Report, never demand, a check on a desktop lane this release carries no artifact for, as the lanes loop does.
        const scoped = LANES.find((l) => l.id === auto?.lane);
        if (scoped && !laneShipsHere(scoped)) {
            const said = !valid.ok
                ? `an unusable entry (${valid.reason})`
                : `${auto.result}${auto.notes?.length ? `: ${auto.notes.join('; ')}` : ''}`;
            notes.push(`the automated swap check on ${auto.lane} is not demanded: this release carries no `
                + `${scoped.os} artifact. It reported ${said}`);
            continue;
        }
        if (!valid.ok) {
            problems.push(`automated swap check for lane "${auto?.lane}": ${valid.reason}`);
            continue;
        }
        const lane = laneById(auto.lane);
        if (auto.result === 'pass') {
            notes.push(
                `${auto.lane}: an automated swap check PASSED on ${auto.runner}`
                + `${auto.silicon ? ` (${auto.silicon})` : ''}, ${auto.from} -> ${auto.to}. `
                + 'That is a machine result and not an attestation: §7.5 still requires a person '
                + (deviceNamesCiRunner(lane.device)
                    ? `to watch the swap, and ${ciRunnerWitnessReason()}.`
                    : laneDeviceCannotWitness(lane)
                    ? `to watch the swap, and ${cannotWitnessReason(lane)}.`
                    : `to watch the swap on ${lane.device}.`),
            );
        } else {
            problems.push(
                `the automated swap check on ${auto.lane} reported ${auto.result} on `
                + `${auto.runner}: ${auto.notes?.join('; ') || 'no reason recorded'}. A machine `
                + 'cannot attest a swap, but it can witness one failing, and this one did.',
            );
        }
    }

    // A swap that installed ANOTHER lane's artifact is not evidence for its own lane: an x64
    // build under Rosetta swaps to the arm64 zip, so it is reported and never counted.
    for (const swap of swaps.filter((s) => laneById(s.lane) && !swapExercisesLane(s))) {
        notes.push(
            `the swap on ${swap.lane} (${swap.device}) installed the `
            + `${swap['exercised-arch'] ?? deviceInstalledArch(laneById(swap.lane))} artifact, not `
            + `${laneById(swap.lane).arch}, so it is not counted as ${swap.lane} evidence.`,
        );
    }
    // An entry that updated a version to itself watched nothing, so it is reported and never counted.
    const sameVersion = (s) => swapIsSameVersion(s, record.tag);
    for (const swap of swaps.filter(sameVersion)) {
        notes.push(`the swap on ${swap.lane} (${swap.device}) is from ${swap.from} to the same version, `
            + 'so nothing was swapped and it is not counted.');
    }
    // Desktop lanes only: a direct lane's swap says nothing about the desktop OS tally.
    const swappedOs = new Set(
        swaps.filter((s) => swapExercisesLane(s) && !sameVersion(s))
            .map((s) => LANES.find((l) => l.id === s.lane)?.os).filter(Boolean),
    );
    // An entry that does not hold is a problem on every record, needed or not.
    const waiver = record['watching-waiver'];
    const waiverValid = waiver === undefined ? null : validateWatchingWaiver(waiver, tag);
    if (waiverValid && !waiverValid.ok) problems.push(`the watching waiver is not usable: ${waiverValid.reason}`);
    let unwatched = [];
    // True when the waiver covers `missing`. Every demanded OS needs its own check, watched or not.
    const waived = (missing, demanded) => {
        if (!waiverValid?.ok) return false;
        const uncovered = demanded.filter((os) => !automated
            .some((c) => laneById(c?.lane)?.os === os && standInGap(c, record) === null));
        for (const os of uncovered) {
            const gaps = automated.filter((c) => laneById(c?.lane)?.os === os)
                .map((c) => `the check on ${c.lane} does not count: ${standInGap(c, record)}`);
            problems.push(`the watching waiver needs a passing automated check on ${os}, and `
                + `${gaps.length ? gaps.join('; ') : 'none is filed'}`);
        }
        if (uncovered.length) return false;
        unwatched = missing;
        return true;
    };
    const requirement = record['swap-requirement'];
    // Checked whatever the release contains: this is the record's SHAPE,
    // not a claim about a lane, and an unrecognised value must not become
    // readable by being on a release that has no desktop half.
    if (!['all-os', 'one-os', 'bootstrap'].includes(requirement)) {
        problems.push(`unknown swap-requirement "${requirement}"`);
    }
    if (typeof record['previous-tag'] === 'string' && record['previous-tag'].trim().length === 0) {
        problems.push('previous-tag is empty; an empty override must not waive the swap requirement');
    }
    if (requirement === 'bootstrap' && typeof record['previous-tag'] === 'string') {
        problems.push('bootstrap is valid only when no previous release was resolved');
    }
    if (!desktopInRelease) {
        // Nothing in this release resolves out of a channel pointer, so
        // the one-OS / all-OS calculus has no lane to range over. The
        // direct lane below answers for it instead.
    } else if (requirement === 'all-os') {
        // An OS with no published predecessor is waived here rather than
        // demanded, and the waiver is recorded per OS by the run that
        // observed it (`dq-12`). A record written before this field
        // existed carries none, which waives nothing.
        const bootstrapOses = new Set(
            Array.isArray(record['swap-bootstrap-oses']) ? record['swap-bootstrap-oses'] : [],
        );
        const demanded = [];
        for (const os of lanesByOs().keys()) {
            if (releaseOses !== null && !releaseOses.has(os)) continue;
            if (bootstrapOses.has(os)) {
                notes.push(`${os}: swap waived, ${record['swap-bootstrap-reason'] || 'no published predecessor'}`);
                continue;
            }
            demanded.push(os);
        }
        const missing = demanded.filter((os) => !swappedOs.has(os));
        if (missing.length > 0 && !waived(missing, demanded)) {
            for (const os of missing) {
                problems.push(
                    `this release requires an observed swap on every OS (${record['requirement-reason']}), `
                    + `and ${os} has none`,
                );
            }
        }
    } else if (requirement === 'one-os') {
        const bootstrapOses = new Set(
            Array.isArray(record['swap-bootstrap-oses']) ? record['swap-bootstrap-oses'] : [],
        );
        // Every OS this release ships is a first publication => there is no
        // swap to show anywhere, which is the bootstrap case one OS at a
        // time rather than a release that skipped its rehearsal.
        const demandable = [...lanesByOs().keys()]
            .filter((os) => (releaseOses === null || releaseOses.has(os)) && !bootstrapOses.has(os));
        // The swap has to land on a demanded OS, not merely somewhere, as the all-os branch requires.
        if (demandable.length > 0 && !demandable.some((os) => swappedOs.has(os))
            && !waived(demandable, demandable)) {
            problems.push('no observed swap on any OS; §7.5 requires at least one per release');
        }
    }

    // The direct lanes, demanded only of a release that ships
    // the artifact they distribute.
    if (directInRelease) {
        const direct = Array.isArray(record['direct-lanes']) ? record['direct-lanes'] : [];
        // A direct lane whose artifact this release does not carry is reported, never demanded.
        for (const result of direct) {
            if (!directIds.includes(result.id) && !result.ok) {
                notes.push(`lane ${result.id} failed, and is not demanded: this release carries no `
                    + `${laneById(result.id)?.artifact ?? 'artifact for it'}`);
            }
        }
        // One remedy for every missing lane: `run` rewrites the whole record,
        // so a per-lane re-run would drop the lane the previous one wrote.
        const missingDirect = directIds.filter((id) => !direct.some((r) => r.id === id));
        const rerun = desktopInRelease
            ? 'rehearse.mjs run with no --lane, which probes every desktop lane and every direct '
              + `lane this release carries (${missingDirect.join(', ')} included)`
            : `rehearse.mjs run ${missingDirect.map((id) => `--lane ${id}`).join(' ')}`;
        for (const lane of DIRECT_LANES.filter((l) => directIds.includes(l.id))) {
            const result = direct.find((r) => r.id === lane.id);
            if (!result) {
                problems.push(
                    `this release ships ${lane.artifact} and the record has no result for lane `
                    + `${lane.id}. Its feed is not rehearsed by the desktop probe: run ${rerun}.`,
                );
                continue;
            }
            if (!result.ok) {
                problems.push(`lane ${result.id} failed at ${result.failed}: ${result.reason}`);
                continue;
            }
            const claimed = swaps.find((s) => s.lane === lane.id);
            const observed = swaps.find((s) => s.lane === lane.id && !sameVersion(s));
            if (claimed && !lane.device) {
                // `attest` refuses this, so it can only arrive by hand. An
                // install-over that names no device is a claim about
                // nothing, and it would otherwise silence the note below.
                problems.push(
                    `the record claims an install-over on ${lane.id}, which the matrix names `
                    + 'no device for. Name the device before recording what watched it.',
                );
            } else if (lane.device && !observed) {
                problems.push(
                    `${lane.id} names ${lane.device} and has no observed install-over for this `
                    + 'release. An APK signed by a different key cannot install over the one on '
                    + 'the device, and the only way out of that is an uninstall that destroys '
                    + 'the vault; no feed-side check can see it.',
                );
            } else if (!lane.device) {
                // The waiver is keyed to the matrix naming no device, not to
                // a flag, so it disappears the day one is named. It is said
                // out loud on every publish for the same reason publish.sh
                // says it on a partial release: a quiet waiver turns "not
                // built yet" into "rehearsed", which is the substitution
                // §7.5 exists to prevent.
                notes.push(
                    `${lane.id}: the feed and the shipped client are rehearsed, the install-over `
                    + 'is NOT. rehearsal-matrix.mjs names no device for it (DD-A), so no one '
                    + 'watched an APK install over its predecessor. That half is unrehearsed, '
                    + 'not proven.',
                );
            }
        }
    }

    if (waiverValid?.ok && unwatched.length === 0 && problems.length === 0) {
        notes.push('the record holds a watching waiver, which these artifacts did not need');
    }
    return { ok: problems.length === 0, problems, notes, ...(unwatched.length ? { unwatched } : {}) };
}

/**
 * Which lane sets a release contains, from its artifact basenames.
 *
 * Both answers default to the demanding side when the listing is absent
 * or says nothing recognisable, because this function's output waives
 * gates and the failure mode of guessing wrong is a silent one.
 *
 * `directLanes` names each direct lane whose own artifact glob the release
 * carries, so a store-APK release is never asked for the full APK's lane.
 *
 * @param {string[]|undefined} releaseArtifacts
 * @returns {{desktop: boolean, direct: boolean, directLanes: string[]}}
 */
export function lanesInRelease(releaseArtifacts) {
    if (!Array.isArray(releaseArtifacts)) return { desktop: true, direct: false, directLanes: [] };
    const names = releaseArtifacts.map((n) => String(n).split('/').pop().toLowerCase());
    const formats = new Set(LANES.map((l) => l.format.toLowerCase()));
    const desktop = names.some((n) => formats.has(n.slice(n.lastIndexOf('.') + 1)));
    const directLanes = directLanesForArtifacts(names).map((l) => l.id);
    // An APK no direct lane's glob claims is still a direct artifact: demand every lane.
    const strayApk = names.some((n) => DIRECT_LANES.some((l) => n.endsWith(`.${l.format.toLowerCase()}`))
        && !DIRECT_LANES.some((l) => basenameGlobMatch(l.artifact, n)));
    const direct = directLanes.length > 0 || strayApk;
    // A release with an APK and no update-capable desktop artifact is the
    // only shape that gets to skip the desktop half.
    return {
        desktop: desktop || !direct,
        direct,
        directLanes: strayApk ? DIRECT_LANES.map((l) => l.id) : directLanes,
    };
}

function short(v) {
    return String(v ?? '(none)').slice(0, 12);
}

// ------------------------------------------------------------------- CLI

const USAGE = `usage: rehearse.mjs <command> [args]

  run --feed <url> --tag <vX.Y.Z> --channel <name> --prod-input <dir>
      [--repo <dir>] [--previous-tag <vX.Y.Z>] [--prod-feed <url>] [--out <file>]
      [--pinned-key <file> --pinned-fingerprint <hex>] [--lane <id>]...
      Probe every desktop lane against the staging feed and write the
      rehearsal record. Exits 1 if a lane the release ships fails; a failed
      lane it carries no artifact for is reported as not demanded, the same
      way \`assert\` reads the record. Each direct lane
      (android-direct, android-full) is probed when the release contains
      the APK its own glob names, or when named with --lane.

  attest --record <file> --lane <id> --from <version> --by <name>
      Record that a human watched the update install and swap on that
      lane's named device. Refuses a lane DD4 has not named a device for,
      and refuses to run inside CI: a job cannot be the witness.

  check --record <file> --from-result <file>
  check --record <file> --lane <id> --from <version> --runner <what ran it>
        --result pass|fail|error [--silicon native|emulated]
      File an AUTOMATED swap check as evidence, separate from the human
      attestation. A failing check stops a publish; a passing one never
      satisfies §7.5's swap requirement by itself, which stays owed to a
      person on the lane's named device.

  waive-watching --record <file> --tag <vX.Y.Z> --ruling "<text>" --ruled-on <YYYY-MM-DD>
      Record the ruling that no person watches this release's updates.
      Only for a tag listed in this file (${WATCHING_WAIVER_TAGS.join(', ')}). It is not evidence:
      \`assert\` accepts it only with a passing automated check on every OS
      that owes a swap, from the previous release to this one and bound to
      the same production manifest, and says that no person watched.

  assert --record <file> --tag <vX.Y.Z> --prod-input <dir>
      Check a record covers the release in hand. This is the gate
      publish.sh runs; exits 1 with the reasons. Which lane sets it
      demands is read from the release directory, so an APK-only release
      is asked for the direct lane and not for eight desktop ones.

  requirement --repo <dir> --tag <vX.Y.Z> [--previous-tag <vX.Y.Z>] [--prod-feed <url>]
      Print whether this release needs a swap on one OS or on all of
      them, and why. Without --previous-tag, run and requirement diff
      against the newest earlier tag the production feed (--prod-feed, or
      the builder config's) has a manifest for, naming any unpublished
      tag skipped on the way, and refuse when the feed cannot say.

  coverage [--records <dir>] [--prod-input <dir>] [--lanes-file <path>]
      Which lanes have ever had an observed swap. --records defaults to
      release-artifacts under the wallet root, whatever the cwd. Exits 1 if any lane
      whose row is SHIPPED in shipped-lanes.txt, or that the --prod-input
      release carries, has never been swapped - the §7.5 pre-launch
      condition. NOT-SHIPPED lanes are listed and not demanded; an
      unreadable lane list demands every lane.
`;

function fail(msg) {
    process.stderr.write(`rehearse.mjs: ${msg}\n`);
    process.exit(1);
}

function flag(argv, name) {
    const i = argv.indexOf(name);
    return i === -1 ? undefined : argv[i + 1];
}

function flags(argv, name) {
    const out = [];
    argv.forEach((a, i) => { if (a === name) out.push(argv[i + 1]); });
    return out;
}

/** `previousPublishedTag`, naming any unpublished tag it skipped and turning its refusals into a hard stop. */
async function resolvePrevious(repo, tag, prodFeedBase) {
    try {
        const { previousTag, skipped } = await previousPublishedTag({ repo, tag, prodFeedBase });
        if (skipped.length) {
            process.stderr.write(`rehearse.mjs: previous release is ${previousTag}; skipped ${skipped.length} `
                + `unpublished tag(s) with no manifest on the production feed: ${skipped.join(', ')}\n`);
        }
        return previousTag;
    } catch (err) {
        return fail(String(err?.message || err));
    }
}

async function previousTagFrom(argv, repo, tag, prodFeedBase) {
    const index = argv.indexOf('--previous-tag');
    if (index === -1) return resolvePrevious(repo, tag, prodFeedBase);
    const value = argv[index + 1];
    if (typeof value !== 'string' || value.trim().length === 0 || value.trim().startsWith('-')) {
        fail(`--previous-tag got ${JSON.stringify(value)}; pass the last published release tag, or omit the flag `
            + 'to resolve it automatically. Treating this as a first release would waive the swap requirement.');
    }
    return value;
}

function manifestSha(prodInput) {
    const path = join(prodInput, 'RELEASE_HASHES.txt');
    if (!existsSync(path)) {
        fail(`${path} does not exist. Sign the production release first: a rehearsal\n`
            + '  record is bound to the manifest it was made against, so there has to\n'
            + '  be one. Order is sign prod -> sign staging -> rehearse -> publish prod.');
    }
    return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/**
 * The artifact basenames of the release directory in hand.
 *
 * Read from the DIRECTORY rather than from the manifest header, because
 * `manifestSha` has already established that the manifest is the thing
 * being published and this only has to say what shape the release is.
 * The manifest and its signature are not artifacts and would otherwise
 * count as "unrecognised", which is the strict branch either way.
 */
function releaseArtifactsIn(prodInput) {
    if (!existsSync(prodInput)) return [];
    return readdirSync(prodInput).filter((n) => !/^RELEASE_HASHES\.txt(\.asc)?$/.test(n));
}

async function main(argv) {
    const command = argv[0];
    if (!command || command === '--help' || command === '-h') {
        process.stdout.write(USAGE);
        return 0;
    }

    if (command === 'requirement') {
        const repo = flag(argv, '--repo') || process.cwd();
        const tag = flag(argv, '--tag') || fail('requirement needs --tag');
        const previousTag = await previousTagFrom(
            argv,
            repo,
            tag,
            flag(argv, '--prod-feed') || resolveProdFeed(repo),
        );
        const r = swapRequirement({ repo, tag, previousTag });
        process.stdout.write(`${r.requirement}\n${r.reason}\n`);
        if (r.paths) for (const p of r.paths) process.stdout.write(`  ${p}\n`);
        return 0;
    }

    if (command === 'run') {
        const feed = flag(argv, '--feed') || fail('run needs --feed <url>');
        const tag = flag(argv, '--tag') || fail('run needs --tag');
        const channel = flag(argv, '--channel') || 'staging';
        const prodInput = flag(argv, '--prod-input') || fail('run needs --prod-input <dir>');
        const repo = flag(argv, '--repo') || process.cwd();
        const only = flags(argv, '--lane');
        const out = flag(argv, '--out') || join(prodInput, '..', `REHEARSAL-${tag}.json`);

        const keyFile = flag(argv, '--pinned-key');
        let pinned;
        if (keyFile) {
            pinned = {
                armoredKey: readFileSync(keyFile, 'utf8'),
                fingerprint: flag(argv, '--pinned-fingerprint') || '',
            };
            process.stderr.write(
                'rehearse.mjs: WARNING - using a pinned-key override. This exercises the\n'
                + '  plumbing but NOT the key the shipped app trusts, and `assert` will\n'
                + '  refuse the resulting record for a production publish.\n',
            );
        }

        // The PRODUCTION feed, which is where a previous release's manifest
        // lives - deliberately not `--feed`, which is the staging one this
        // rehearsal probes. Read from the builder config rather than kept as
        // a second literal here, because the config is what the shipped app
        // bakes and a copy would be free to drift from it.
        const prodFeedBase = flag(argv, '--prod-feed') || resolveProdFeed(repo);
        const previousTag = await previousTagFrom(argv, repo, tag, prodFeedBase);
        const requirement = swapRequirement({ repo, tag, previousTag });
        const bootstrap = await bootstrapOsesAt({ previousTag, prodFeedBase, repo });

        const lanes = [];
        for (const lane of LANES) {
            if (only.length && !only.includes(lane.id)) continue;
            process.stderr.write(`rehearse.mjs: ${lane.id} ... `);
            const entry = await probeLane({ lane, feedBase: feed, channel, tag, pinned });
            lanes.push(entry);
            process.stderr.write(entry.ok ? 'ok\n' : `FAIL (${entry.failed}: ${entry.reason})\n`);
        }

        // The direct lanes are probed when the release CONTAINS the artifact
        // they distribute, not on request. Making it a flag would mean an
        // Android release is rehearsed only by whoever remembers the flag,
        // which is the same reliance on memory that left the lane
        // unrehearsed for its first release. So `--lane` narrows the desktop
        // lanes and can add a direct lane the release does not carry, but
        // never drops one it does carry.
        const shipping = lanesInRelease(releaseArtifactsIn(prodInput));
        const previousVersion = previousTag ? String(previousTag).replace(/^v/, '') : null;
        const directLanes = [];
        for (const lane of DIRECT_LANES) {
            if (!shipping.directLanes.includes(lane.id) && !only.includes(lane.id)) continue;
            process.stderr.write(`rehearse.mjs: ${lane.id} ... `);
            const entry = await probeDirectLane({
                lane, feedBase: feed, tag, previousVersion, pinned, staged: true,
            });
            directLanes.push(entry);
            process.stderr.write(entry.ok ? 'ok\n' : `FAIL (${entry.failed}: ${entry.reason})\n`);
        }

        const record = {
            'record-version': RECORD_VERSION,
            tag,
            'staging-feed': feed,
            channel,
            'prod-manifest-sha256': manifestSha(prodInput),
            'previous-tag': previousTag,
            'swap-requirement': requirement.requirement,
            'requirement-reason': requirement.reason,
            'requirement-paths': requirement.paths ?? [],
            // Which OSes had no published predecessor when this rehearsal
            // ran (`dq-12`). Recorded by the OBSERVATION rather than
            // recomputed at assert time, for the same reason the swap
            // requirement is: the record must describe what was true when
            // the bytes were rehearsed, not what is true when someone
            // decides to publish them.
            'swap-bootstrap-oses': bootstrap.oses,
            'swap-bootstrap-reason': bootstrap.reason,
            'pinned-key-override': pinned ? { fingerprint: pinned.fingerprint } : null,
            'generated-at': new Date().toISOString(),
            lanes,
            'direct-lanes': directLanes,
            swaps: [],
            // Present and empty from the start, so an older record and a
            // record with no checks are the same shape rather than two
            // cases every reader has to remember.
            'automated-checks': [],
        };
        await writeFile(out, `${JSON.stringify(record, null, 2)}\n`);
        process.stderr.write(`rehearse.mjs: record written to ${out}\n`);

        // Judge failures by the gate's rule: a lane this release does not ship is reported, never demanded.
        const { demanded, notes: undemanded } = splitLaneFailures({
            lanes, directLanes, releaseArtifacts: releaseArtifactsIn(prodInput),
        });
        for (const note of undemanded) process.stderr.write(`rehearse.mjs: ${note}\n`);
        if (demanded.length) {
            process.stderr.write(`rehearse.mjs: ${demanded.length} lane(s) failed; nothing may be published.\n`);
            return 1;
        }
        if (requirement.requirement !== 'bootstrap') {
            process.stderr.write(
                `rehearse.mjs: feed-side checks pass. Still required: an observed swap on `
                + `${requirement.requirement === 'all-os' ? 'EVERY OS' : 'at least one OS'} `
                + `(${requirement.reason}).\n  Record each with: rehearse.mjs attest --record ${out} --lane <id> ...\n`,
            );
        }
        for (const lane of DIRECT_LANES.filter((l) => directLanes.some((r) => r.id === l.id))) {
            process.stderr.write(lane.device
                ? `rehearse.mjs: ${lane.id} still needs an observed install-over on ${lane.device}.\n`
                : `rehearse.mjs: ${lane.id}'s feed and client are rehearsed; its INSTALL-OVER is\n`
                  + '  not, because rehearsal-matrix.mjs names no device for it (DD-A). That\n'
                  + '  half is unrehearsed, not proven.\n');
        }
        return 0;
    }

    if (command === 'attest') {
        const file = flag(argv, '--record') || fail('attest needs --record <file>');
        const laneId = flag(argv, '--lane') || fail('attest needs --lane <id>');
        const from = flag(argv, '--from') || fail('attest needs --from <version installed before the swap>');
        const by = flag(argv, '--by') || fail('attest needs --by <who watched it>');

        // THE CONTROL, NOT A CONVENIENCE CHECK. `--by` exists because
        // whether the downloaded artifact replaced the RUNNING app is an
        // OS-level fact no test in this process can observe. A CI job that
        // calls this command has not automated the witness, it has removed
        // one, and it is the obvious thing to reach for once a runner is
        // performing the swap. The runner files its result with `check`.
        if (inCi()) {
            fail('refusing to attest from CI. `--by` names the person who WATCHED the running\n'
                + '  app be replaced, which is the one half of a rehearsal no process can\n'
                + '  observe about itself. A job attesting its own swap deletes that control\n'
                + '  rather than automating it.\n'
                + '  File the machine result instead: rehearse.mjs check --record <file> --lane '
                + `${laneId} --runner <what ran it> --result pass|fail`);
        }
        if (/^\s*(github[ -]?actions?|ci|runner|automation|automated|bot|robot)\b/i.test(by)) {
            fail(`--by "${by}" names a CI system, not a person. See above: use \`check\`.`);
        }

        const lane = laneById(laneId);
        if (!lane) fail(`unknown lane "${laneId}"`);
        // A direct lane's open device question is DD-A, not DD4 (a
        // different blocker with a different owner), and `run` files its
        // probe result under `direct-lanes`, never under the desktop `lanes`.
        const direct = DIRECT_LANES.includes(lane);
        if (!lane.device) {
            fail(`lane ${laneId} has no named smoke device (${direct ? 'DD-A' : 'DD4'} is unanswered for it).\n`
                + (direct
                    ? '  Recording an install-over without saying which device watched it is\n'
                        + '  the unlocated claim DD-A exists to refuse.'
                    : '  Attesting a swap without saying what it ran on is the thing DD4\n'
                        + '  exists to prevent: "no named device for a lane = that lane does not\n'
                        + '  ship".')
                + ' Name the device in tools/release/rehearsal-matrix.mjs first.');
        }
        // A runner has no person at it, so a swap attested against one would file a witness that
        // cannot exist under a device that cannot show one.
        if (deviceNamesCiRunner(lane.device)) {
            fail(`lane ${laneId}'s named device (${lane.device}) is a CI runner, which cannot be where a\n`
                + '  person watches a swap. Name a desktop or workstation for it in\n'
                + '  tools/release/rehearsal-matrix.mjs, then attest the swap on that device.');
        }
        // Refuse a device that installs another lane's artifact, so the record never files it here.
        const installs = deviceInstalledArch(lane);
        if (installs !== lane.arch) {
            fail(`lane ${laneId}'s named device (${lane.device}) installs the ${installs} artifact, not ${lane.arch}.\n`
                + '  electron-updater\'s MacUpdater treats an Apple-silicon Mac, Rosetta included, as\n'
                + `  arm64 and swaps it to the arm64 zip, so attesting here would certify the ${installs}\n`
                + `  artifact under the ${lane.arch} lane. Name a native ${lane.arch} device in\n`
                + `  tools/release/rehearsal-matrix.mjs, or attest the swap under the ${installs} lane.`);
        }
        const record = JSON.parse(readFileSync(file, 'utf8'));
        const results = direct ? record['direct-lanes'] : record.lanes;
        const laneResult = (Array.isArray(results) ? results : []).find((l) => l.id === laneId);
        if (!laneResult?.ok) {
            fail(`lane ${laneId} did not pass its feed-side probe, so there is nothing\n`
                + '  a swap on it would prove. Fix the probe failure and re-run.');
        }
        if (swapIsSameVersion({ from }, record.tag)) {
            fail(`--from ${from} is the version this record is for (${record.tag}): nothing was swapped.\n`
                + '  --from is the version that was installed BEFORE the update.');
        }
        record.swaps = record.swaps || [];
        record.swaps.push({
            lane: laneId,
            device: lane.device,
            'exercised-arch': installs,
            from,
            to: String(record.tag).replace(/^v/, ''),
            'attested-by': by,
            at: new Date().toISOString(),
        });
        writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
        process.stdout.write(`ok   swap attested on ${laneId} (${lane.device}), ${from} -> ${record.tag}\n`);
        return 0;
    }

    if (command === 'check') {
        const file = flag(argv, '--record') || fail('check needs --record <file>');
        if (flag(argv, '--by') !== undefined) {
            fail('check takes --runner, never --by. `--by` is a person who watched the swap and\n'
                + '  belongs to `attest`; this command records what a MACHINE observed, which is\n'
                + '  separate evidence and not a substitute for the attestation.');
        }
        const resultFile = flag(argv, '--from-result');

        let result;
        if (resultFile) {
            try {
                result = JSON.parse(readFileSync(resultFile, 'utf8'));
            } catch (err) {
                return fail(`${resultFile} is not readable JSON: ${String(err?.message || err)}`);
            }
        } else {
            const laneId = flag(argv, '--lane') || fail('check needs --lane <id> (or --from-result <file>)');
            result = makeSwapCheck({
                lane: laneId,
                from: flag(argv, '--from') || fail('check needs --from <version installed before the swap>'),
                to: flag(argv, '--to') || '',
                result: flag(argv, '--result') || fail(`check needs --result ${SWAP_CHECK_RESULTS.join('|')}`),
                runner: flag(argv, '--runner') || fail('check needs --runner <what machine ran it>'),
                silicon: flag(argv, '--silicon') || null,
                notes: flags(argv, '--note'),
            });
        }

        const record = JSON.parse(readFileSync(file, 'utf8'));
        // Defaulted from the record rather than demanded twice: the drill
        // knows the version it updated to, and a manual invocation should
        // not be able to file a check against a version this record is not
        // about.
        if (!result.to) result.to = String(record.tag).replace(/^v/, '');

        const valid = validateSwapCheck(result);
        if (!valid.ok) fail(`this is not a usable swap check: ${valid.reason}`);
        if (result['built-from-tag'] != null
            && result['built-from-tag'].replace(/^v/, '') !== String(record.tag).replace(/^v/, '')) {
            fail(`the check was built from ${result['built-from-tag']}, and this record is for ${record.tag}.\n`
                + '  Evidence is bound to the release tree that produced its FROM build.');
        }
        if (result['built-from-tag'] == null
            && result.to !== String(record.tag).replace(/^v/, '')) {
            fail(`the check updated to ${result.to}, and this record is for ${record.tag}.\n`
                + '  Evidence is bound to the release it was produced against, the same way the\n'
                + '  record is bound to its manifest.');
        }

        record['automated-checks'] = record['automated-checks'] || [];
        record['automated-checks'].push(result);
        writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);

        const lane = laneById(result.lane);
        process.stdout.write(
            `ok   automated swap check filed for ${result.lane}: ${result.result} on `
            + `${result.runner}${result.silicon ? ` (${result.silicon})` : ''}, `
            + `${result.from} -> ${result.to}\n`,
        );
        // Said on the way out, every time, because the whole risk of having
        // this command at all is that its output starts reading as the
        // rehearsal it stands beside.
        process.stderr.write(deviceNamesCiRunner(lane.device)
            ? `rehearse.mjs: this is NOT an attestation. ${result.lane} still owes a swap watched by a `
              + `person, and ${ciRunnerWitnessReason()}.\n`
            : laneDeviceCannotWitness(lane)
            ? `rehearse.mjs: this is NOT an attestation. ${result.lane} still owes a swap watched by a `
              + `person, and ${cannotWitnessReason(lane)}.\n`
            : `rehearse.mjs: this is NOT an attestation. ${result.lane} still owes an observed swap `
              + `on ${lane.device}, watched by a person (rehearse.mjs attest).\n`);
        return result.result === 'pass' ? 0 : 1;
    }

    if (command === 'waive-watching') {
        const file = flag(argv, '--record') || fail('waive-watching needs --record <file>');
        const tag = flag(argv, '--tag') || fail('waive-watching needs --tag');
        if (flag(argv, '--by') !== undefined) {
            fail('waive-watching takes no --by: nobody watched. A person who did belongs to `attest`.');
        }
        const ruling = flag(argv, '--ruling');
        if (!ruling?.trim() || ruling.startsWith('--')) fail('waive-watching needs --ruling "<the ruling, quoted>"');
        const entry = makeWatchingWaiver({ tag, ruling, ruledOn: flag(argv, '--ruled-on') });
        const valid = validateWatchingWaiver(entry, tag);
        if (!valid.ok) fail(`this waiver is refused: ${valid.reason}`);
        const record = JSON.parse(readFileSync(file, 'utf8'));
        if (record.tag !== tag) fail(`the record is for ${record.tag}, not ${tag}`);
        if (record['watching-waiver'] !== undefined) fail('the record already holds a watching waiver');
        record['watching-waiver'] = entry;
        writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
        process.stdout.write(`ok   watching waived for ${tag} by the ruling of ${entry['ruled-on']}: "${ruling}"\n`);
        process.stderr.write('rehearse.mjs: this is NOT an attestation and NOT a check. `assert` still needs a passing\n'
            + '  automated check on every OS that owes a swap.\n');
        return 0;
    }

    if (command === 'assert') {
        const file = flag(argv, '--record') || fail('assert needs --record <file>');
        const tag = flag(argv, '--tag') || fail('assert needs --tag');
        const prodInput = flag(argv, '--prod-input') || fail('assert needs --prod-input <dir>');
        if (!existsSync(file)) {
            fail(`no rehearsal record at ${file}.\n`
                + '  No release publishes to the live feed before its staging rehearsal\n'
                + '  passes (§7.5). Run: rehearse.mjs run --feed <staging> --tag ' + tag);
        }
        let record;
        try {
            record = JSON.parse(readFileSync(file, 'utf8'));
        } catch (err) {
            fail(`${file} is not readable JSON: ${String(err?.message || err)}`);
        }
        const { ok, problems, notes, unwatched } = assertRecord({
            record,
            tag,
            prodManifestSha256: manifestSha(prodInput),
            releaseArtifacts: releaseArtifactsIn(prodInput),
        });
        if (!ok) {
            process.stderr.write(`rehearse.mjs: the rehearsal record does not cover this release.\n`);
            for (const p of problems) process.stderr.write(`  - ${p}\n`);
            return 1;
        }
        // Printed BEFORE the ok line, and to stderr, so a passing publish
        // cannot be read as a fully proven one just because the last line
        // said ok.
        for (const n of notes) process.stderr.write(`rehearse.mjs: NOT PROVEN - ${n}\n`);
        const swaps = record.swaps.map((s) => `${s.lane} on ${s.device}`).join(', ');
        const direct = Array.isArray(record['direct-lanes']) ? record['direct-lanes'] : [];
        process.stdout.write(
            `ok   rehearsal ${record.tag}: ${record.lanes.length} lane(s) probed`
            + `${direct.length ? ` + ${direct.length} direct` : ''}, `
            + `requirement ${record['swap-requirement']}`
            + `${swaps ? `, swap observed: ${swaps}` : ''}\n`,
        );
        if (unwatched) {
            const { ruling, 'ruled-on': ruledOn } = record['watching-waiver'];
            process.stdout.write(`NO PERSON WATCHED THE UPDATE ON: ${unwatched.join(', ')}. AUTOMATED CHECKS ONLY, `
                + `by the ruling of ${ruledOn}: "${ruling}"\n`);
        }
        return 0;
    }

    if (command === 'coverage') {
        const dir = flag(argv, '--records') || join(WALLET_ROOT, 'release-artifacts');
        const lanesFile = flag(argv, '--lanes-file') || join(HERE, 'shipped-lanes.txt');
        let lanesText = null;
        try { lanesText = readFileSync(lanesFile, 'utf8'); } catch { lanesText = null; }
        const prodInput = flag(argv, '--prod-input');
        const demand = coverageDemand({
            lanesText, releaseArtifacts: prodInput ? releaseArtifactsIn(prodInput) : undefined,
        });
        if (demand.reason) process.stdout.write(`every lane is demanded: ${demand.reason}\n\n`);
        const seen = new Map();
        const checked = new Map();
        if (!existsSync(dir)) {
            process.stderr.write(`rehearse.mjs: no records directory at ${resolvePath(dir)}, so no swap is `
                + 'counted; pass --records <dir> if the REHEARSAL-*.json files live elsewhere.\n');
        } else {
            for (const name of readdirSync(dir)) {
                if (!/^REHEARSAL-.*\.json$/.test(name)) continue;
                let record;
                try { record = JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch { continue; }
                for (const swap of record.swaps || []) {
                    // A swap that installed another lane's artifact covers nothing for its own lane.
                    if (!swapExercisesLane(swap)) continue;
                    // A swap from a version to itself watched nothing.
                    if (swapIsSameVersion(swap, record.tag)) continue;
                    // A swap filed against a runner was not watched by anyone.
                    if (deviceNamesCiRunner(swap.device)) continue;
                    seen.set(swap.lane, { tag: record.tag, device: swap.device, at: swap.at });
                }
                for (const auto of record['automated-checks'] || []) {
                    if (!validateSwapCheck(auto).ok) continue;
                    checked.set(auto.lane, { tag: record.tag, ...auto });
                }
            }
        }
        const blocked = [];
        const waivedIds = [];
        const unwitnessable = [];
        // The direct lane is listed alongside the desktop ones, with its
        // own open question named. Leaving it off this table is how it
        // stayed invisible: a coverage report that ranges over exactly the
        // lanes someone thought of is a report about that person.
        for (const lane of [...LANES, ...DIRECT_LANES]) {
            const hit = seen.get(lane.id);
            const dd = DIRECT_LANES.includes(lane) ? 'DD-A' : 'DD4';
            const verb = DIRECT_LANES.includes(lane) ? 'installed over' : 'swapped';
            // An automated check is reported BESIDE the box, never inside
            // it. It is the one line of this table where a reader could
            // talk themselves into treating a machine's result as the
            // rehearsal, so it says which it is on the same line.
            const auto = checked.get(lane.id);
            const machine = auto
                ? `  [automated swap check: ${auto.result} at ${auto.tag} on ${auto.runner}`
                  + `${auto.silicon ? `, ${auto.silicon}` : ''} - NOT an attestation]`
                : '';
            if (hit) {
                process.stdout.write(`✅ ${lane.id.padEnd(22)} ${verb} at ${hit.tag} on ${hit.device}${machine}\n`);
            } else {
                const installs = deviceInstalledArch(lane);
                // A named device that installs another lane's artifact can never witness this one,
                // so the lane is a named waiver awaiting the operator's hardware decision, not a red.
                const cannot = laneDeviceCannotWitness(lane);
                const why = lane.device ? `device ${lane.device}, never rehearsed` : `NO DEVICE NAMED (${dd})`;
                const onRunner = deviceNamesCiRunner(lane.device);
                const waiver = demand.waived.get(lane.id);
                if (waiver) waivedIds.push(lane.id);
                else if (cannot) unwitnessable.push(lane.id);
                else blocked.push(lane.id);
                const note = waiver
                    ? ` (not demanded: ${waiver}; rehearse before its first release)`
                    : onRunner
                        ? ' (BLOCKED, the named device is a CI runner and cannot witness a swap; '
                          + 'operator hardware decision owed: name a desktop or workstation)'
                    : cannot
                        ? ` (WAIVED, device cannot witness: it installs the ${installs} artifact; `
                          + `operator hardware decision owed: name a native ${lane.arch} device)`
                        : '';
                process.stdout.write(`⬜ ${lane.id.padEnd(22)} ${why}${note}${machine}\n`);
            }
        }
        if (waivedIds.length) {
            process.stdout.write(
                `\n${waivedIds.length} NOT-SHIPPED lane(s) are listed and not demanded: ${waivedIds.join(', ')}.\n`
                + 'Rehearse each before its first release; coverage --prod-input <that release> demands it.\n',
            );
        }
        if (unwitnessable.length) {
            process.stdout.write(
                `\n${unwitnessable.length} shipped lane(s) are WAIVED because the named device cannot `
                + `witness them: ${unwitnessable.join(', ')}.\n`
                + 'Their artifact has NO human-witnessed swap. Operator hardware decision owed: name a\n'
                + 'native device for each in tools/release/rehearsal-matrix.mjs, then attest it.\n',
            );
        }
        if (blocked.length) {
            process.stdout.write(
                `\n${blocked.length} shipped lane(s) have never had an observed swap: ${blocked.join(', ')}.\n`
                + '§7.5 requires every shipped OS/arch to be rehearsed at least once before\n'
                + 'launch, and a lane with no named device does not ship.\n',
            );
            return 1;
        }
        return 0;
    }

    fail(`unknown command "${command}"\n\n${USAGE}`);
    return 1;
}

/**
 * The tags older than this one, newest first, or an empty list if this
 * really is the first release.
 *
 * THROWS rather than returning an empty list when it cannot tell, and that
 * distinction is load-bearing. An empty answer means `bootstrap`, and
 * `bootstrap` WAIVES the swap requirement entirely - correctly, because
 * a first release has no earlier build to update from. But every other
 * reason this function could come back empty (the tag has not been
 * created yet, the rehearsal is being run from a checkout that has no
 * tags fetched, git is not available) would silently claim that same
 * waiver for a release that simply has not been rehearsed. Found by
 * running the CLI against this repo before the first tag existed: the
 * ambiguous case and the legitimate case were indistinguishable in the
 * output, and the ambiguous one is the common one.
 *
 * A caller who genuinely knows better passes `--previous-tag`.
 */
function earlierTagsOf(repo, tag, run = gitRun) {
    let tags;
    try {
        tags = run(repo, ['tag', '--list', 'v*', '--sort=-v:refname'])
            .split('\n').map((s) => s.trim()).filter(Boolean);
    } catch (err) {
        throw new Error(
            `cannot list tags in ${repo} (${String(err?.message || err)}). Pass `
            + '--previous-tag explicitly; guessing here would waive the swap requirement.',
        );
    }
    if (tags.length === 0) return [];
    const i = tags.indexOf(tag);
    if (i === -1) {
        throw new Error(
            `${tag} is not a tag in ${repo}, but ${tags.length} other v* tag(s) are.\n`
            + '  This is not the first release, so treating it as one would waive the\n'
            + '  swap requirement for a release nobody has rehearsed. Tag the commit\n'
            + '  first (§6 step 2), or pass --previous-tag if you know better.',
        );
    }
    return tags.slice(i + 1);
}

/**
 * The previous PUBLISHED release: the newest earlier tag whose manifest the production feed serves.
 *
 * An unpublished tag's 404 must never read as "nothing to update from", so a 404 is skipped and
 * named. Every other answer must be a complete manifest for that tag or this THROWS rather than
 * waive the swap.
 *
 * @returns {Promise<{previousTag: string|null, skipped: string[]}>}
 */
export async function previousPublishedTag({ repo, tag, prodFeedBase, fetchImpl = fetch, run = gitRun }) {
    const earlier = earlierTagsOf(repo, tag, run);
    if (earlier.length === 0) return { previousTag: null, skipped: [] };
    const override = 'Pass --previous-tag <the last published release>; guessing here would waive the swap requirement.';
    if (!prodFeedBase) {
        throw new Error(`no production feed base was resolved, so which of the ${earlier.length} earlier `
            + `tag(s) was published is unknown. Pass --prod-feed <feed root>, or:\n  ${override}`);
    }
    const skipped = [];
    for (const candidate of earlier) {
        const url = `${String(prodFeedBase).replace(/\/+$/, '')}/RELEASE_HASHES/${candidate}.txt`;
        let parsed;
        try {
            parsed = await readPublishedManifest({ url, tag: candidate, fetchImpl });
        } catch (err) {
            throw new Error(`could not read ${url} (${String(err?.message || err)}).\n  ${override}`);
        }
        if (!parsed) {
            skipped.push(candidate);
            continue;
        }
        return { previousTag: candidate, skipped };
    }
    throw new Error(`none of the ${earlier.length} earlier tag(s) has a manifest on ${prodFeedBase}. `
        + 'Check --prod-feed; if no release was ever published, say which tag to diff against.\n'
        + `  ${override}`);
}

const invokedDirectly = (() => {
    if (!process.argv[1]) return false;
    try {
        return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
    } catch {
        return false;
    }
})();

if (invokedDirectly) {
    main(process.argv.slice(2)).then((code) => process.exit(code));
}
