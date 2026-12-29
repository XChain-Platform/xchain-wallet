// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// tools/release/rehearsal-matrix.mjs - the shipped update lanes, and what
// each one is smoked on (§2, §7.5, DD4).
//
// WHAT A "LANE" IS HERE. Not an artifact and not a build lane: an
// OS/arch pair that receives updates, plus one artifact format
// electron-updater can actually swap in place on it. The dmg and the
// Windows zip are shipped install formats with NO auto-update path, so
// they are not lanes - a rehearsal of them would exercise nothing (§7.5).
//
// THE .deb IS A LANE, AND THIS FILE SAID IT WAS NOT (corrected 2026-08-02,
// §5). The claim here, on the download page and in the spec was that
// "electron-updater's deb path needs privilege escalation at install time",
// so deb users get a notification and a manual link and nothing swaps. That
// is not what the pinned electron-updater does. Measured against the
// installed 6.8.9 and a real two-arch packaged build:
//
//   - `DebUpdater` exists and is a complete updater: it selects the `.deb`
//     out of the pointer, downloads it, and on install runs `dpkg -i`
//     through `pkexec` (or gksudo/kdesudo/sudo). The escalation is not a
//     missing feature, it is the install step, and it prompts the user.
//   - Which Linux updater a build gets is decided by `resources/package-type`,
//     a file the deb target writes into the packaged app. Our `.deb` ships
//     it, containing the literal string `deb` (verified with `dpkg-deb -c`
//     on the built artifact), so every deb install instantiates `DebUpdater`
//     rather than the AppImage one.
//   - Both `stable-linux.yml` and `stable-linux-arm64.yml` already list the
//     `.deb` next to the AppImage, so the feed has been serving the deb
//     update path all along.
//
// The consequence of believing otherwise was not a missing feature: it was
// that the ONE update path that ends in a root-privileged package install
// was the one path excluded from the staging rehearsal, from the staging
// build's target set, and from what we told users about being patched.
//
// THE TWO HALVES OF A LANE'S PROOF, and only one of them needs hardware:
//
//   selection + download + proof   Which artifact does an OS/arch pair
//                                  resolve out of the pointer, does it
//                                  download, does its hash match, and
//                                  does the K1-signed manifest cover it?
//                                  All of that is a property of the FEED
//                                  and is checked from anywhere. No
//                                  device needed - `rehearse.mjs run`
//                                  does every lane on one machine.
//
//   install + launch + swap        Whether the downloaded artifact
//                                  actually replaces the running app on
//                                  that OS/arch. This is the half that
//                                  needs the hardware in `device`.
//
// That split is worth stating because it moves DD4. DD4 asks what we
// smoke win-arm64 and linux-arm64 on, and specifically demands the
// UPDATE SELECTION check for win-arm64 (both Windows arches share one
// `stable.yml`, and upstream picks between them by substring-matching
// `process.arch` against the filename). Selection is the half that does
// not need an arm64 machine, so it is covered today, for every lane, by
// the probe. The swap is the half that needs the lane's named device; see
// below for what blocks it now.
//
// `device: null` means DD4 has not been answered for that lane. Per the
// spec's own rule - "No named device for a lane = that lane does not
// ship" - `rehearse.mjs coverage` refuses to call such a lane launch-
// ready, and says so rather than passing quietly.
//
// Every lane has carried a non-null device since the operator decision of
// 2026-08-03, and `rehearsal.smoke.js` refuses a new null. A name answers
// DD4 only when that device can witness the lane's own swap. The
// linux-x64-appimage and linux-x64-deb names are CI runners, so an x64
// desktop or workstation is still owed. mac-x64 is waived until a native
// Intel Mac is named.
//
// NAMING A DEVICE IS NOT A CLAIM THAT THE LANE HAS BEEN REHEARSED. It says
// where a swap is intended to be watched. For the other five lanes the open
// item is the swap itself, watched on that device and recorded with
// `rehearse.mjs attest --by <who>`. `coverage` reports the two runner lanes
// as BLOCKED, mac-x64 as WAIVED, and remains the live list of swaps owed.
// A device name is therefore inventory, while witness capability is evidence.
//
// WHY A HOSTED RUNNER DOES NOT TAKE THE WINDOWS LANES, since it is the
// obvious idea and it was measured rather than dismissed. A
// `windows-latest` runner IS a free native x64 Windows machine, and the
// nsis lane has no elevation prompt to answer (`perMachine: false`, so no
// UAC, unlike the deb lane's pkexec). It still cannot do this job:
// `rehearse.mjs attest` requires `--by <who watched it>`, because whether
// the download replaced the running app is an OS-level fact no test in the
// process can observe. A CI job cannot be the witness without removing the
// witness. A runner could add an automated swap CHECK as separate evidence;
// it cannot produce an attestation.
//
// THAT CHECK NOW EXISTS, beside the attestation rather than in place of it:
// `drills/win-update-swap.mjs`, run by
// `.github/workflows/windows-swap-check.yml` on a native-x64
// `windows-latest` runner. Its result is filed with `rehearse.mjs check`,
// lands in the record's `automated-checks` and never in `swaps`, and cannot
// satisfy §7.5's per-release swap requirement - while a check reporting
// `fail` does stop a publish. `attest` refuses to run in CI at all, which is
// the fence around the one substitution that would make all of this
// pointless.

import { readFileSync } from 'node:fs';
import { isInvokedDirectly } from './is-invoked-directly.mjs';

/**
 * @typedef {Object} Lane
 * @property {string} id        stable identifier, used in records
 * @property {string} os        node platform: win32 | darwin | linux
 * @property {string} arch      process.arch value: x64 | arm64
 * @property {string} format    the update-capable artifact extension
 * @property {string|null} device  named smoke hardware (DD4), or null
 * @property {{silicon: string, translated: boolean}} [deviceHost]  the named device's CPU, and
 *           whether the lane's build runs translated there; set on the mac lanes, where it decides
 *           which zip electron-updater installs on that device
 * @property {string} [note]
 */

/** @type {Lane[]} */
export const LANES = [
    {
        id: 'win-x64',
        os: 'win32',
        arch: 'x64',
        format: 'exe',
        device: 'Windows 11 in Parallels on the Mac Studio (x64 under Windows-on-ARM emulation)',
        note: 'nsis. Shares stable.yml with win-arm64, so selection is load-bearing. '
            + 'EMULATED SILICON, accepted by the operator 2026-08-03: the '
            + 'installer, the launch and the update swap are all genuinely exercised, '
            + 'and only the CPU is not native. Said here because this string is what '
            + 'attest copies into the rehearsal record. A NATIVE-x64 automated swap check '
            + 'runs beside this lane (.github/workflows/windows-swap-check.yml); it is '
            + 'separate evidence filed with `rehearse.mjs check`, never this lane\'s attestation.',
    },
    {
        id: 'win-arm64',
        os: 'win32',
        arch: 'arm64',
        format: 'exe',
        device: 'Windows 11 ARM in Parallels on the Mac Studio (M3 Ultra, native arm64)',
        note: 'nsis. NATIVE, and the inversion is the point: this is the lane no cloud '
            + 'runner covers well, and the same VM that emulates x64 runs arm64 on real '
            + 'silicon. Selection out of the shared stable.yml is probed regardless.',
    },
    {
        id: 'mac-x64',
        os: 'darwin',
        arch: 'x64',
        format: 'zip',
        device: 'Mac Studio M3 Ultra, x64 build under Rosetta (not native silicon)',
        deviceHost: { silicon: 'arm64', translated: true },
        note: 'zip, never dmg: the dmg has no auto-update path. Shares stable-mac.yml. '
            + 'ON THIS DEVICE THE SWAP INSTALLS THE ARM64 ZIP: electron-updater\'s MacUpdater '
            + 'treats Rosetta as an arm64 Mac and keeps only the arm64 files, so an x64 install '
            + 'here migrates to arm64 and the x64 zip is never installed. `attest` refuses this '
            + 'lane on a translated device and `coverage` waives it by name; witnessing the x64 zip '
            + 'needs a native Intel Mac. A native-Intel build, pointer and launch CI gate runs beside this lane '
            + '(.github/workflows/mac-x64-swap-check.yml); it writes no rehearsal evidence.',
    },
    {
        id: 'mac-arm64',
        os: 'darwin',
        arch: 'arm64',
        format: 'zip',
        device: 'MacBook Pro M3 Max (clean user profile, not the release machine)',
        deviceHost: { silicon: 'arm64', translated: false },
        note: 'Watched on a second Mac with no wallet profile: the release machine fails Gatekeeper with a Code Signing subsystem error, so it cannot stand in for a clean install.',
    },
    {
        id: 'linux-x64-appimage',
        os: 'linux',
        arch: 'x64',
        format: 'AppImage',
        device: 'linux-x86_64 CI runner (Ubuntu 24.04)',
        note: 'Shares stable-linux.yml with the x64 deb, so format selection is load-bearing. '
            + 'The named device is a runner, which cannot witness a swap: `coverage` reports this lane '
            + 'blocked and `attest` refuses it until an x64 desktop is named here.',
    },
    {
        id: 'linux-arm64-appimage',
        os: 'linux',
        arch: 'arm64',
        format: 'AppImage',
        device: 'Ubuntu 24.04 arm64 Parallels VM on the Mac Studio (GNOME desktop, clean profile)',
        note: 'Own pointer (stable-linux-arm64.yml); shares it with the arm64 deb. The update is watched on a desktop VM because a CI runner has no screen to watch it on.',
    },
    {
        id: 'linux-x64-deb',
        os: 'linux',
        arch: 'x64',
        format: 'deb',
        device: 'linux-x86_64 CI runner (Ubuntu 24.04)',
        note: 'DebUpdater. The only shipped update path that ends in a root install '
            + '(pkexec dpkg -i), and therefore the one that least deserved to be unrehearsed. '
            + 'The named device is a runner, which cannot answer the pkexec prompt or witness a swap: '
            + '`coverage` reports this lane blocked and `attest` refuses it until an x64 desktop is named here.',
    },
    {
        id: 'linux-arm64-deb',
        os: 'linux',
        arch: 'arm64',
        format: 'deb',
        device: 'Ubuntu 24.04 arm64 Parallels VM on the Mac Studio (GNOME desktop, clean profile)',
        note: 'DebUpdater on arm64. Same pointer as the arm64 AppImage, and the same desktop VM: '
            + 'the pkexec prompt of the root install needs a desktop session to be answered in. '
            + 'The swap itself has been observed once, in a container, by drills/deb-update-swap.mjs.',
    },
];

/**
 * Whether a device string names a CI or hosted runner. A runner has no person at it, so it can
 * never be where a swap is watched; `attest` and `coverage` refuse such a device rather than let a
 * record say a person watched a swap on one.
 *
 * @param {string|null|undefined} device
 * @returns {boolean}
 */
export function deviceNamesCiRunner(device) {
    return /\b(?:ci|hosted|github[- ]hosted|github[- ]actions?)\s+runner\b|\bgithub[- ]actions?\b/i
        .test(String(device ?? ''));
}

/**
 * @typedef {Object} DirectLane
 * @property {string} id        stable identifier, used in records
 * @property {string} os        'android' (the only such lane today)
 * @property {string} arch      'universal': one APK serves every ABI
 * @property {string} format    the artifact a user installs by hand
 * @property {string} feed      the feed path, relative to the feed base
 * @property {string} client    the shipped module that reads that feed
 * @property {string|null} device  named smoke hardware (DD-A), or null
 * @property {string} shippedLane  its lane name in shipped-lanes.txt and a manifest's `# lanes:`
 * @property {string} artifact  its APK glob, spelled as shipped-lanes.txt and expected-artifacts.txt spell it
 * @property {string} [note]
 */

/**
 * The DIRECT lanes: install channels that receive update INFORMATION and
 * no installer.
 *
 * WHY THESE ARE NOT IN `LANES`. Everything above is an electron-updater
 * lane, and `probeLane` is written to that shape: a yml pointer, a
 * filename-matching selection rule, a download the app performs, a swap
 * the app performs. The direct APK has none of those. Its feed is a
 * one-field JSON document, it names no artifact, and nothing is ever
 * downloaded by the app. Folding it into `LANES` would either make every
 * desktop consumer special-case it or make `assertRecord` demand an
 * Android result of every desktop release, so it is a separate set with
 * its own probe (`probeDirectLane`) and its own gate.
 *
 * THAT SEPARATION IS EXACTLY HOW IT WENT UNREHEARSED. §7.5 was written
 * around electron-updater, so "the update lanes" meant `LANES`, and the
 * one shipped channel with a hand-rolled feed was not in the list that
 * the word "every" ranged over. `publish.sh` demanded a rehearsal record
 * of every production publish, which read as coverage; it was a desktop
 * gate standing in front of an Android feed it could not have probed.
 *
 * WHAT A DIRECT-LANE REHEARSAL IS, and it has three halves rather than
 * the desktop two:
 *
 *   feed + client      Does the published `latest.json` parse under the
 *                      SHIPPED parser, name this release, and drive the
 *                      SHIPPED client to the right answer in both
 *                      directions - silence for an install already on
 *                      this version, a notice naming it for an install
 *                      on the previous one? A property of the feed plus
 *                      the client bytes, so no device is needed.
 *
 *   destination        The notice tells a user to go and download the
 *                      APK. That APK has to exist beside the feed and be
 *                      covered by the K1-signed manifest for this tag,
 *                      or the notice is an instruction to nowhere. Also
 *                      feed-side.
 *
 *   install over       Whether the downloaded APK installs OVER the one
 *                      already on the device. This is the half that
 *                      needs hardware, and it is not the desktop swap
 *                      wearing a different hat: Android refuses an
 *                      update signed by a different key
 *                      (INSTALL_FAILED_UPDATE_INCOMPATIBLE), and the
 *                      only way out is an uninstall, which destroys the
 *                      vault. A key discontinuity is invisible to every
 *                      feed-side check here and is unrecoverable for the
 *                      user, which is why the hardware half is not
 *                      optional once a device exists to run it on.
 *
 * `device: null` means DD-A - which machine watches the install-over -
 * is unanswered, the Android analogue of DD4. `attest` refuses the lane
 * while it is null rather than accepting an unlocated claim, and
 * `assertRecord` says the swap half is unrehearsed IN THOSE WORDS rather
 * than passing quietly. Naming a device here is what arms the
 * requirement; nothing else has to change.
 */
/** @type {DirectLane[]} */
export const DIRECT_LANES = [
    {
        id: 'android-direct',
        os: 'android',
        arch: 'universal',
        format: 'apk',
        feed: 'android/latest.json',
        client: 'packages/web/src/update/directUpdateCheck.js',
        device: null,
        shippedLane: 'android',
        artifact: 'xchain-wallet-v*[0-9].apk',
        note: 'The sideloaded APK from downloads.xchain.io. A Play install of the same '
            + 'bytes updates itself and is deliberately NOT a lane: it is told nothing, '
            + 'which is what test/unit/mobile/directUpdateLane.test.js holds in place.',
    },
    {
        id: 'android-full',
        os: 'android',
        arch: 'universal',
        format: 'apk',
        feed: 'android/latest.json',
        client: 'packages/web/src/update/directUpdateCheck.js',
        device: null,
        shippedLane: 'android-full',
        artifact: 'xchain-wallet-v*-full.apk',
        note: 'The same tag built at the default profile and signed by K10, so it and the '
            + 'store APK install over each other in either direction; it reads the same feed.',
    },
];

/**
 * Match an artifact basename against a lane glob, case-insensitively.
 *
 * Supports `*`, `?` and `[...]` classes, since the store APK glob is anchored by `[0-9]`.
 */
export function basenameGlobMatch(glob, name) {
    let re = '';
    for (let i = 0; i < glob.length; i += 1) {
        const c = glob[i];
        const close = c === '[' ? glob.indexOf(']', i + 1) : -1;
        if (c === '*') re += '.*';
        else if (c === '?') re += '.';
        else if (close > i + 1) {
            re += `[${glob.slice(i + 1, close).replace(/\\/g, '\\\\').replace(/^!/, '^')}]`;
            i = close;
        } else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`^${re}$`, 'i').test(String(name).split('/').pop());
}

/** The direct lanes whose own glob names one of these artifact basenames. */
export function directLanesForArtifacts(names) {
    const list = Array.isArray(names) ? names : [];
    return DIRECT_LANES.filter((l) => list.some((n) => basenameGlobMatch(l.artifact, n)));
}

/** Every lane that receives updates, in either shape. */
export const ALL_LANES = [...LANES, ...DIRECT_LANES];

/**
 * The Linux artifact formats we ship, mapped to whether electron-updater
 * has an updater for them.
 *
 * WHY THIS IS DATA. The question "does this format auto-update?" was
 * answered once, from memory, in a comment, and stayed wrong through six
 * build stages and onto a public download page. It is answerable from the
 * installed package - `test/smoke/audits/linux-update-lanes.smoke.js`
 * checks this table against the classes electron-updater actually exports
 * and against LANES above, so a format that gains (or loses) an updater in
 * an upstream bump fails a test instead of quietly changing what users get.
 *
 * `rpm` and `pacman` are listed because upstream ships updaters for them:
 * they are not shipped formats today (§5 lists them as post-launch), and
 * the day one is added it must arrive as a lane, not as an extra row in
 * expected-artifacts.txt.
 */
export const LINUX_FORMAT_UPDATE_SUPPORT = {
    AppImage: { updater: 'AppImageUpdater', shipped: true, installStep: 'in-place swap of the running .AppImage' },
    deb: { updater: 'DebUpdater', shipped: true, installStep: 'pkexec/sudo dpkg -i, prompts for admin rights' },
    rpm: { updater: 'RpmUpdater', shipped: false, installStep: 'pkexec/sudo dnf/zypper/rpm install' },
    pacman: { updater: 'PacmanUpdater', shipped: false, installStep: 'pkexec/sudo pacman -U' },
};

/**
 * Source paths whose change raises the per-release rehearsal requirement
 * from "one OS" to "every OS" (§7.5: "on ALL OSes when the release
 * touches updater or vault/storage code").
 *
 * WHY THIS IS A LIST AND NOT A JUDGEMENT CALL. As written, the rule asks
 * the person cutting the release to decide whether their own change
 * counts as touching the updater - at the end of a release, under time
 * pressure, about their own work. Every incentive points at "no". A path
 * list is answerable by `git diff --name-only` and gets the same answer
 * from anyone.
 *
 * Deliberately broad: a false "all OSes" costs a rehearsal, a false "one
 * OS" ships an untested swap to two thirds of the fleet. Vault dependencies
 * outside storage stay covered here; a smoke test follows that import graph.
 */
export const ALL_OS_TRIGGER_PATHS = [
    'packages/desktop/main/updater.js',
    'packages/desktop/main/updateVerify.js',
    'packages/desktop/main/storage.js',
    'packages/desktop/main/keychain.js',
    'packages/desktop/electron-builder.config.cjs',
    'packages/core/src/storage/',
    'packages/core/src/crypto/',
    'packages/core/src/schemas/',
    // The stored settings record validates imported themes through this format.
    'packages/core/src/theme/format/',
    // The stored upload record validates its size against this ceiling.
    'packages/core/src/flows/fileSizeLimits.js',
    'packages/core/src/registry/coinTicker.js',
    'packages/core/src/shared/nativeShell.js',
    'packages/core/src/shared/utils/textHardening.js',
    'packages/core/src/util/display_name.js',
    'packages/core/src/util/uuid.js',
    'tools/release/',
];

/** Whether a repository-relative source path raises the requirement to every OS. */
export function isAllOsTriggerPath(file) {
    return ALL_OS_TRIGGER_PATHS.some(
        (path) => (path.endsWith('/') ? file.startsWith(path) : file === path),
    );
}

/**
 * Third-party packages whose resolved version in pnpm-lock.yaml raises the
 * requirement to "every OS" when it changes between the two tags.
 *
 * Most of the download-and-swap code is not ours: electron-updater and its
 * runtime (the per-OS updaters), the Electron shell, and the builders that
 * write each OS's installer, plus the library that verifies update signatures.
 * A bump of any of them changes the swap on every OS while touching no path
 * above. Keyed on the lockfile's resolution, not on
 * packages/desktop/package.json, whose `version` moves on every release.
 */
export const ALL_OS_TRIGGER_PACKAGES = [
    'electron',
    'electron-updater',
    'builder-util-runtime',
    'electron-builder',
    'app-builder-lib',
    'dmg-builder',
    'openpgp',
];

/** @param {string} id */
export function laneById(id) {
    return ALL_LANES.find((l) => l.id === id) ?? null;
}

/** Is this lane one of the hand-rolled-feed lanes rather than an electron-updater one? */
export function isDirectLane(id) {
    return DIRECT_LANES.some((l) => l.id === id);
}

/** Lanes grouped by OS, for the "at least one OS" requirement. */
export function lanesByOs() {
    const out = new Map();
    for (const lane of LANES) {
        if (!out.has(lane.os)) out.set(lane.os, []);
        out.get(lane.os).push(lane);
    }
    return out;
}

/**
 * The direct lanes a set of shipped-lanes.txt lanes distributes artifacts for.
 *
 * Matched by each direct lane's own artifact glob, the rule `rehearse.mjs
 * assert` applies to a release directory, so publish.sh and the gate it
 * runs answer "does this release ship a direct lane" alike. Throws on an
 * unknown lane name, a named row with no valid feed column, or an empty
 * set, so a caller cannot read "could not tell" as "none".
 *
 * @param {string} lanesText   the contents of shipped-lanes.txt
 * @param {string[]} names     lane names, as a manifest's `# lanes:` header lists them
 * @returns {DirectLane[]}
 */
export function directLanesForShipped(lanesText, names) {
    if (!Array.isArray(names) || names.length === 0) throw new Error('no lane names given');
    const rows = new Map();
    for (const line of String(lanesText).split('\n')) {
        const [lane, , feed, ...rest] = line.trim().split(/\s+/);
        if (!lane || lane.startsWith('#')) continue;
        rows.set(lane, { feed, globs: rest.map((g) => g.toLowerCase()) });
    }
    const wanted = [];
    for (const name of names) {
        const row = rows.get(name);
        if (!row) throw new Error(`'${name}' is not a lane declared in shipped-lanes.txt`);
        if (!LANE_FEEDS.includes(row.feed)) {
            throw new Error(`lane '${name}' declares feed '${row.feed ?? ''}', not one of ${LANE_FEEDS.join(', ')}`);
        }
        wanted.push(...row.globs);
    }
    // A direct-format glob no direct lane declares is "cannot tell", never "none".
    const stray = wanted.find((g) => DIRECT_LANES.some((l) => g.endsWith(`.${l.format.toLowerCase()}`))
        && !DIRECT_LANES.some((l) => l.artifact.toLowerCase() === g));
    if (stray) throw new Error(`glob '${stray}' ships a direct-lane format and no direct lane declares it`);
    return DIRECT_LANES.filter((l) => wanted.includes(l.artifact.toLowerCase()));
}

/** The feed words a shipped-lanes.txt row may declare, as lib.sh's XR_LANE_FEEDS lists them. */
const LANE_FEEDS = ['store-only', 'updater'];

// Answer `--direct-lanes-for` for publish.sh: exit 0 some, 1 none, 2 cannot tell.
function printDirectLanesFor(argv) {
    const [file, ...names] = argv.slice(argv.indexOf('--direct-lanes-for') + 1);
    let found;
    try {
        found = directLanesForShipped(readFileSync(file, 'utf8'), names);
    } catch (err) {
        process.stderr.write(`rehearsal-matrix.mjs: ${String(err?.message || err)}\n`);
        return 2;
    }
    for (const lane of found) process.stdout.write(`${lane.id} ${lane.feed}\n`);
    return found.length ? 0 : 1;
}

// A DATA MODULE IS STILL A FILE AN OPERATOR CAN RUN. This one sits
// among ten executable tools in tools/release/, and `node rehearsal-matrix.mjs
// --help` printed NOTHING and exited 0 - indistinguishable, to a person and to
// a gate, from a help screen having been shown. The §13 check that covers this
// directory now demands real usage on stdout precisely because silence with a
// zero exit is the cheapest way to fake compliance.
//
// So direct invocation says what the module is and prints the matrix, which is
// the useful thing to see when you are deciding which lanes a release has to
// rehearse. It is read-only: no argument makes this file do work.
const USAGE = `rehearsal-matrix.mjs - the shipped update lanes, and what each one is
smoked on (§2, §7.5, DD4).

Usage:
  node tools/release/rehearsal-matrix.mjs           # print the lane table
  node tools/release/rehearsal-matrix.mjs --json    # the same as JSON
  node tools/release/rehearsal-matrix.mjs --direct-lanes-for <shipped-lanes.txt> <lane>...
      # the direct lanes those lanes ship artifacts for, one "<id> <feed>"
      # per line; exits 0 if any, 1 if none, 2 if it cannot tell
  node tools/release/rehearsal-matrix.mjs --help

A DATA MODULE, not a command. It runs nothing and changes nothing; it is
imported by rehearse.mjs and by the smokes that hold the table to what
electron-updater actually exports, and publish.sh runs it with
--direct-lanes-for. Printing is the only thing it does when run.

Two kinds of lane, and they are rehearsed by different probes:

  LANES         an OS/arch pair that receives updates, plus one artifact
                format electron-updater can swap in place. The dmg and the
                Windows zip are shipped install formats with no auto-update
                path, so they are not lanes.

  DIRECT_LANES  an install channel that receives update INFORMATION and no
                installer: the sideloaded Android APKs (the store build and
                the full build, one lane each, selected by their own globs),
                whose latest.json feed the shipped client reads and whose
                install-over the user performs by hand.

Exports: LANES, DIRECT_LANES, ALL_LANES, LINUX_FORMAT_UPDATE_SUPPORT,
ALL_OS_TRIGGER_PATHS, ALL_OS_TRIGGER_PACKAGES, isAllOsTriggerPath(file), laneById(id), isDirectLane(id), lanesByOs(),
basenameGlobMatch(glob, name), directLanesForArtifacts(names),
directLanesForShipped(lanesText, names).
`;

if (isInvokedDirectly(import.meta.url)) {
    const argv = process.argv.slice(2);
    if (argv.some((a) => a === '--help' || a === '-h')) {
        process.stdout.write(USAGE);
    } else if (argv.includes('--direct-lanes-for')) {
        process.exitCode = printDirectLanesFor(argv);
    } else if (argv.includes('--json')) {
        process.stdout.write(`${JSON.stringify(
            {
                lanes: LANES,
                directLanes: DIRECT_LANES,
                linuxFormats: LINUX_FORMAT_UPDATE_SUPPORT,
                allOsTriggerPaths: ALL_OS_TRIGGER_PATHS,
                allOsTriggerPackages: ALL_OS_TRIGGER_PACKAGES,
            },
            null,
            2,
        )}\n`);
    } else {
        const w = Math.max(...ALL_LANES.map((l) => l.id.length));
        const row = (lane) => process.stdout.write(
            `  ${lane.id.padEnd(w)}  ${lane.os}/${lane.arch} `
            + `${lane.format}  device: ${lane.device ?? 'none'}\n`,
        );
        process.stdout.write(`${LANES.length} electron-updater lanes (§2)\n\n`);
        for (const lane of LANES) row(lane);
        process.stdout.write(`\n${DIRECT_LANES.length} direct lane(s), `
            + 'notice-only feed, install by hand\n\n');
        for (const lane of DIRECT_LANES) row(lane);
        process.stdout.write('\nRun with --help for what a lane is and what imports this.\n');
    }
}
