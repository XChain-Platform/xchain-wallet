// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// tools/release/verify-appstore-version.mjs - the pre-submission gate for the
// half of the App Store submission that lives on Apple's servers rather than on ours.
//
// WHY THIS EXISTS. Every other pre-submission condition in this spec became a
// command, because a condition that is only written down keeps being READ
// instead of RUN: §2.1 became verify-demo-endpoints.mjs after every host in
// the zone answered 403 to a plain client, and §2.6 became
// verify-privacy-url.mjs after the deployed policy drifted from the canonical
// one. The App Store Connect version record - the single thing that decides
// whether pressing submit does anything at all - had no such check.
//
// On 2026-08-06 that cost exactly what it was always going to cost. Five runs
// described the console half as complete, two of them said the only remaining
// step was for a human to press submit, and nobody had asked Apple. The
// uploaded build was NOT attached to the version:
//
//     /v1/appStoreVersions/{id}/relationships/build  ->  data: null
//
// The build was real, VALID, unexpired and IN_BETA_TESTING on TestFlight, and
// that is precisely the trap - TestFlight's relationship to a build is not the
// App Store version's, so every place anyone had looked showed a healthy
// build. "Add for Review" was enabled too, because that button reflects the
// METADATA form. A submit would have failed at the one moment failure is
// expensive.
//
// WHAT IT ASKS, and why each is more than a field being non-empty:
//
//   - the version has a build, that build is VALID and unexpired, and its
//     store integer is the one this repo's own formula derives from the
//     version string. A build from a different version attached to this one is
//     the same defect wearing a number that looks right.
//   - the release control is MANUAL. §5 forbids automatic release outright: an
//     approval lands at Apple's whim and must not ship a wallet ahead of its
//     encoder. It was found pre-selected to AUTOMATIC once already.
//   - all four App Review contact fields are present. They are not a checklist
//     item; they are a WRITE LOCK on the entire version page, so an empty one
//     silently blocks every other correction anyone tries to save.
//   - the review notes carry the network-switch step and NOT the claim it
//     replaced. This is §17's guard pointed at Apple's copy rather than at our
//     document, because the defect it exists for was a document being fixed
//     while the console kept quoting the old text.
//   - the per-submission demo seed is filled. See SEED_PLACEHOLDER below: this
//     is the one check expected to be red until the moment of submission, and
//     it is fatal rather than advisory on purpose.
//   - both required screenshot sets are present and COMPLETE. Apple leads its
//     install sheet with the first images, and an upload that half-succeeded
//     reports success.
//   - the privacy policy URL is the canonical one, byte for byte. The App
//     Privacy form is PUBLISHED against that URL, so a drift means the store's
//     own record and the page it cites disagree.
//   - the age rating accounts for what the binary SHIPS. Same relationship
//     §16 asserts against the runbook, keyed on the same HIDDEN_SURFACES, and
//     derived here rather than restated so the two cannot drift.
//
// THE GAMBLING ANSWER IS DELIBERATELY LOUD AND NOT FATAL. The operator decided
// on 2026-08-06 to ship the betting surface and leave Gambling declared NO.
// That is a decision, not an oversight, and a gate that fails on
// a standing decision is a gate an operator learns to route around on
// submission day - which is the lesson row 49 paid for. So it reports, in
// full, every run, and never blocks. A decision to leave a known mismatch in
// place still needs a tripwire; it does not need a veto.
//
// READ-ONLY. This gate creates, updates and deletes nothing. Attaching the
// build that was missing was a one-off repair, not something a check should
// ever do on its own: a gate that fixes what it finds stops being evidence.
//
// Usage:
//   node tools/release/verify-appstore-version.mjs
//   node tools/release/verify-appstore-version.mjs --json
//     (App Review's detail is printed as presence and length, never its values)
//
// Credentials, the same four the archive and export lanes take:
//   APPLE_API_KEY      the .p8 file CONTENTS (or APPLE_API_KEY_PATH, a path)
//   APPLE_API_KEY_ID   the key's id
//   APPLE_API_ISSUER   the issuer id

import { createSign, createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isInvokedDirectly } from './is-invoked-directly.mjs';

import {
    storeVersionFromTag, marketingVersionFromTag, MAX_LANE_N,
} from '../../packages/mobile/scripts/version.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const WS_ROOT = join(HERE, '..', '..');

export const EXIT = { READY: 0, FAILURE: 1, CONFIG: 2, INCONCLUSIVE: 3 };

/**
 * The privacy policy URL the App Privacy form is published against.
 *
 * Stated rather than derived, for the same reason DEMO_COIN is in the §2.1
 * gate: which URL a store record cites is a listing decision, not a fact any
 * descriptor carries. verify-privacy-url.mjs owns whether the page at this
 * address is correct; this gate owns only whether Apple points at it.
 */
export const CANONICAL_PRIVACY_URL = 'https://xchain.io/wallet/privacy/';

/**
 * The seed block the runbook leaves in the review notes between submissions.
 *
 * The demo phrase is regenerated and re-funded per submission, so it is
 * deliberately NOT stored in the collateral; the runbook plants a loud
 * placeholder and Phase 7 replaces it. Submitting with the placeholder intact
 * hands App Review a literal instruction instead of a wallet, and the reviewer
 * cannot perform a single step of the scripted demo. That is a guaranteed
 * rejection, so it is fatal here rather than advisory - and it means this gate
 * is EXPECTED to be red, on this check alone, right up until submission.
 */
export const SEED_PLACEHOLDER = 'FILL AT SUBMISSION';

/** Apple's display types for the two idioms D6 makes this a universal app for. */
export const REQUIRED_SCREENSHOT_TYPES = Object.freeze([
    'APP_IPHONE_67',
    'APP_IPAD_PRO_3GEN_129',
]);

/**
 * Which capture directory feeds each of Apple's display types.
 *
 * packages/mobile/scripts/screenshots.sh shoots the two idioms into their own
 * directories and an operator uploads each into Apple's matching set. Until
 * 2026-08-09 nothing connected the two halves, which is the defect the block
 * below exists for.
 */
export const SCREENSHOT_DIR_BY_TYPE = Object.freeze({
    APP_IPHONE_67: 'iphone-17-pro-max',
    APP_IPAD_PRO_3GEN_129: 'ipad-pro-13-inch-m5',
});

/**
 * The capture pin, plus an MD5 per pinned image, keyed by Apple's display type.
 *
 * WHY THIS EXISTS. verify-listing-assets.mjs answers "do the images ON DISK
 * depict the build being submitted", and this gate answered "does Apple hold
 * four COMPLETE images per idiom". Neither asks the question a reviewer's
 * experience actually turns on: are the images APPLE HOLDS the ones we pinned?
 * Measured 2026-08-09, both were green while App Store Connect held a set shot
 * from a build 18 shared-UI commits old, labelling every coin with a
 * developer-only network - a listing nobody could see was wrong from a
 * terminal. That is the same shape as the build that was uploaded, VALID, and
 * never attached to the version: an instrument pointed at Apple, green, and
 * measuring the wrong relationship.
 *
 * WHY MD5 AND NOT THE PIN'S OWN SHA-256: the pin records sha256 because that
 * is what the local tooling compares; App Store Connect reports
 * `sourceFileChecksum`, which is an MD5 of the bytes it received. Asking Apple
 * the question means speaking Apple's digest.
 *
 * Returns null when there is no pin or an image it names is missing. A pin
 * that covers only some display types returns a byType without the others,
 * and the caller reports each uncovered type the same way. Both are
 * inconclusive to the caller, never a pass: an
 * unanswered question and a good answer are different things, which is the
 * lesson this whole file is built out of.
 */
export function pinnedListingDigests(wsRoot = WS_ROOT) {
    const dir = join(wsRoot, 'packages', 'mobile', 'screenshots');
    const pinPath = join(dir, 'capture-pin.json');
    if (!existsSync(pinPath)) return null;
    let pin;
    try {
        pin = JSON.parse(readFileSync(pinPath, 'utf8'));
    } catch {
        return null;
    }
    const byType = {};
    for (const [type, sub] of Object.entries(SCREENSHOT_DIR_BY_TYPE)) {
        const entries = [];
        for (const rel of Object.keys(pin.assets ?? {})) {
            if (!rel.startsWith(`${sub}/`)) continue;
            const file = join(dir, rel);
            if (!existsSync(file)) return null;
            entries.push({
                name: basename(rel),
                md5: createHash('md5').update(readFileSync(file)).digest('hex'),
            });
        }
        if (entries.length) byType[type] = entries;
    }
    if (!Object.keys(byType).length) return null;
    return {
        commit: pin.capturedFrom?.commit ?? null,
        version: pin.capturedFrom?.version ?? null,
        byType,
    };
}

/**
 * The bundle id, read from the Xcode project rather than restated.
 *
 * The project declares it TWICE beside the uitests and AppTests bundle ids,
 * and the uitests target comes FIRST, so a first-match read picks `io.xchain.wallet.ios.uitests` and this gate would
 * query an app that does not exist - reporting a missing app record for a
 * listing that is fine.
 *
 * @param {string} [wsRoot]
 * @returns {string}
 */
export function bundleIdFromProject(wsRoot = WS_ROOT) {
    const pbx = join(wsRoot, 'packages', 'mobile', 'ios', 'App', 'App.xcodeproj', 'project.pbxproj');
    const text = readFileSync(pbx, 'utf8');
    const ids = [...text.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)]
        .map((m) => m[1].trim().replace(/^"|"$/g, ''))
        .filter((id) => !id.endsWith('.uitests') && !id.endsWith('.tests')
            && id !== 'io.xchain.wallet.ios.watch'
            && id !== 'io.xchain.wallet.ios.watch.widgets');
    const unique = [...new Set(ids)];
    if (unique.length !== 1) {
        throw new Error(
            `verify-appstore-version: expected exactly one shipping bundle id in project.pbxproj,`
            + ` found ${JSON.stringify(unique)}`,
        );
    }
    return unique[0];
}

/**
 * Which rated capabilities the APP STORE build actually ships.
 *
 * Derived from the same two inputs §16 uses - HIDDEN_SURFACES for the
 * `apple-store` profile, and the route module that proves the capability exists - so the
 * runbook guard and this gate cannot disagree about what is in the binary. A
 * capability is exempt from its declaration only if there is a mechanism that
 * removes it AND that mechanism is on for the store profile; checking the
 * second without the first is how `bet-markets` was treated as hideable while
 * no `betting` twin pair existed.
 *
 * @param {string} [wsRoot]
 * @returns {Promise<{messaging: boolean, betting: boolean}>}
 */
export async function shippedCapabilities(wsRoot = WS_ROOT) {
    const registry = await import(
        pathToFileURL(join(wsRoot, 'packages', 'web', 'src', 'surfaces', 'registry.js')).href
    );
    // The App Store binary is built at the `apple-store` profile (the iPhone
    // and iPad app and the Mac App Store app), not the `store` profile Google
    // Play shares; betting is compiled out of it (ruling 2026-12-09).
    const hidden = registry.HIDDEN_SURFACES['apple-store'] ?? [];
    const all = registry.SURFACES;
    const ships = (surface, evidenceRel) => {
        const compiledOut = all.includes(surface) && hidden.includes(surface);
        if (compiledOut) return false;
        const evidence = join(wsRoot, ...evidenceRel);
        if (!existsSync(evidence)) {
            throw new Error(
                `verify-appstore-version: ${evidence} is gone, so the ${surface} capability check is`
                + ' asserting against something that no longer exists - re-derive it rather than deleting it',
            );
        }
        return true;
    };
    return {
        messaging: ships('messaging', ['packages', 'core', 'src', 'shared', 'routes', 'ComposeMessage.jsx']),
        betting: ships('betting', ['packages', 'core', 'src', 'shared', 'routes', 'BetFeedsList.jsx']),
    };
}

/**
 * The two Apple fields a release tag derives, or null when no tag was given.
 *
 * Imported from the one version oracle rather than reimplemented, for the
 * reason verify-ios-artifact.mjs states at the same seam: three copies of this
 * arithmetic used to disagree.
 *
 * @param {string|null|undefined} tag
 * @returns {{tag: string, marketing: string, build: string}|{error: string}|null}
 */
export function tagDerivations(tag) {
    if (typeof tag !== 'string' || tag.trim().length === 0) return null;
    try {
        return {
            tag: tag.trim(),
            marketing: marketingVersionFromTag(tag.trim()),
            build: String(storeVersionFromTag(tag.trim())),
        };
    } catch (err) {
        return { error: err.message };
    }
}

const ok = (id, detail) => ({ id, state: 'ok', detail });
const bad = (id, detail) => ({ id, state: 'failure', detail });
const loud = (id, detail) => ({ id, state: 'deferred', detail });
const dunno = (id, detail) => ({ id, state: 'inconclusive', detail });

/**
 * Turn one App Store Connect version record into a verdict, purely.
 *
 * Kept free of I/O so every branch can be pinned offline. The branches that
 * matter most are exercised exactly when Apple's record is wrong, which is
 * when nobody wants to be finding out that a condition was written backwards.
 *
 * @param {object} record             as assembled by fetchVersionRecord
 * @param {{messaging: boolean, betting: boolean}} ships
 * @param {object|null} pinned        pinnedListingDigests(), or null
 * @param {string|null} tag           the intended release tag, if the caller knows it
 * @returns {{exit: number, checks: Array<{id: string, state: string, detail: string}>}}
 */
export function classifyVersionRecord(record, ships, pinned = null, tag = null) {
    const checks = [];
    const v = record.version ?? {};
    const build = record.build ?? null;

    // --- the build, which is the whole reason this file exists ------------
    if (!build) {
        checks.push(bad(
            'build-attached',
            'the version has NO build attached. Uploading a build and attaching it to the version are'
            + ' different acts, and TestFlight showing the build proves only the first. Submit would fail.',
        ));
    } else {
        checks.push(ok('build-attached', `build ${build.version} attached`));

        if (build.processingState !== 'VALID') {
            checks.push(bad('build-valid', `attached build is ${build.processingState}, not VALID`));
        } else if (build.expired) {
            checks.push(bad('build-valid', `attached build ${build.version} has EXPIRED (${build.expirationDate})`));
        } else {
            checks.push(ok('build-valid', `VALID, unexpired${build.expirationDate ? `, expires ${build.expirationDate}` : ''}`));
        }

        // The store integer is derived from a tag by this repo's own formula,
        // so an attached build from a different release is caught even though
        // its number looks entirely plausible.
        //
        // WHICH tag, though. Apple's CFBundleShortVersionString cannot carry a
        // lane (marketingVersionFromTag drops it deliberately), so rebuilding
        // `v${versionString}` only ever names the STABLE tag, and a respin -
        // whose build is STABLE_BUILD + N for the same marketing version - was
        // failed here as "a build from a different release". That is the one
        // moment a respin exists for. So: given the intended release tag, both
        // Apple fields are checked against that one tag and the answer is
        // exact; without it, the build is accepted anywhere in that release's
        // respin band, which is the most the marketing string can support.
        const asked = tagDerivations(tag);
        if (asked?.error) {
            checks.push(bad('build-number', `release tag ${JSON.stringify(tag)} is not one this repo can parse: ${asked.error}`));
        } else if (asked) {
            if (String(build.version) !== asked.build) {
                checks.push(bad(
                    'build-number',
                    `attached build is ${build.version}, but release ${asked.tag} derives ${asked.build}`
                    + ' - this is a build from a different release',
                ));
            } else {
                checks.push(ok('build-number', `${build.version} is what ${asked.tag} derives`));
            }
        } else {
            let stable = null;
            try {
                stable = storeVersionFromTag(`v${v.versionString}`);
            } catch {
                stable = null;
            }
            const attached = Number(build.version);
            if (stable === null) {
                checks.push(dunno('build-number', `cannot derive a store integer from version string ${JSON.stringify(v.versionString)}`));
            } else if (!Number.isInteger(attached)) {
                checks.push(dunno('build-number', `attached build ${JSON.stringify(build.version)} is not an integer`));
            } else if (attached < stable || attached > stable + MAX_LANE_N) {
                checks.push(bad(
                    'build-number',
                    `attached build is ${build.version}, but version ${v.versionString} derives ${stable}`
                    + ` (respins up to ${stable + MAX_LANE_N}) - this is a build from a different release`,
                ));
            } else if (attached === stable) {
                checks.push(ok('build-number', `${build.version} is what ${v.versionString} derives`));
            } else {
                checks.push(ok(
                    'build-number',
                    `${build.version} is respin ${attached - stable} of ${v.versionString}. Apple's version string`
                    + ' cannot carry a lane, so this is the lane-tolerant answer; pass --tag to check it exactly',
                ));
            }
        }
    }

    // The marketing version Apple holds, checkable only against a tag: with no
    // tag there is nothing to compare it to but itself.
    const wanted = tagDerivations(tag);
    if (wanted && !wanted.error) {
        if (v.versionString !== wanted.marketing) {
            checks.push(bad(
                'marketing-version',
                `Apple holds version ${JSON.stringify(v.versionString)}, but release ${wanted.tag}`
                + ` is version ${wanted.marketing}. Submitting would ship the wrong version string`,
            ));
        } else {
            checks.push(ok('marketing-version', `${v.versionString} is what ${wanted.tag} derives`));
        }
    }

    // --- release control (§5) --------------------------------------------
    if (v.releaseType === 'MANUAL') {
        checks.push(ok('release-type', 'MANUAL'));
    } else {
        checks.push(bad(
            'release-type',
            `releaseType is ${v.releaseType}, and §5 requires MANUAL: an approval lands at Apple's whim`
            + ' and must not ship a wallet ahead of its encoder',
        ));
    }

    // --- App Review contact: a write lock, not a field --------------------
    const rd = record.reviewDetail ?? {};
    const contactFields = ['contactFirstName', 'contactLastName', 'contactPhone', 'contactEmail'];
    const missing = contactFields.filter((f) => !String(rd[f] ?? '').trim());
    if (missing.length) {
        checks.push(bad(
            'review-contact',
            `${missing.join(', ')} empty. These four are a WRITE LOCK on the whole version page:`
            + ' until they are filled, no other correction on it can be saved by anyone.',
        ));
    } else {
        checks.push(ok('review-contact', 'all four present'));
    }

    // --- the notes Apple holds, not the notes we wrote --------------------
    const notes = String(rd.notes ?? '');
    if (!notes.trim()) {
        checks.push(bad('review-notes', 'review notes are empty'));
    } else {
        const hasSwitch = /set Network to/i.test(notes);
        const hasFalseClaim = /already set to a public test network/i.test(notes);
        if (hasSwitch && !hasFalseClaim) {
            checks.push(ok('review-notes-network', `${notes.length} chars, carries the network-switch step`));
        } else if (!hasSwitch) {
            checks.push(bad(
                'review-notes-network',
                'the walkthrough never switches the network. Both onboarding paths open on MAINNET, so the'
                + ' funded demo phrase shows a zero balance and the airplane-mode signing step - the primary'
                + ' guideline 4.2 defense - has nothing to sign, in front of the reviewer.',
            ));
        } else {
            checks.push(bad(
                'review-notes-network',
                'the walkthrough still claims the wallet is "already set to a public test network". It is not.',
            ));
        }

        if (notes.includes(SEED_PLACEHOLDER)) {
            checks.push(bad(
                'review-notes-seed',
                `the notes still carry the ${JSON.stringify(SEED_PLACEHOLDER)} placeholder instead of the demo`
                + ' seed. THIS IS THE EXPECTED RED until runbook Phase 7: the phrase is generated and funded'
                + ' per submission, and submitting with the placeholder hands App Review an instruction'
                + ' instead of a wallet.',
            ));
        } else {
            checks.push(ok('review-notes-seed', 'per-submission demo seed filled'));
        }
    }

    // --- screenshots ------------------------------------------------------
    const sets = record.screenshotSets ?? [];
    for (const want of REQUIRED_SCREENSHOT_TYPES) {
        const set = sets.find((s) => s.displayType === want);
        if (!set || !set.count) {
            checks.push(bad('screenshots', `no screenshots for ${want}`));
        } else if (set.states.some((s) => s !== 'COMPLETE')) {
            checks.push(bad(
                'screenshots',
                `${want}: ${set.count} uploaded but delivery states are ${JSON.stringify([...new Set(set.states)])}`
                + ' - a half-finished upload reports success',
            ));
        } else {
            checks.push(ok('screenshots', `${want}: ${set.count}, all COMPLETE`));
        }
    }

    // --- and whether Apple holds the images we PINNED ----------------------
    //
    // Present and COMPLETE says an upload finished, not that it uploaded the
    // right pictures. See pinnedListingDigests() for what this cost.
    if (!pinned) {
        checks.push(dunno(
            'screenshots-pinned',
            'no capture pin (or an image it names is missing), so what Apple holds cannot be compared to'
            + ' anything. Re-run packages/mobile/scripts/screenshots.sh, which writes the pin as it captures.',
        ));
    } else {
        for (const want of REQUIRED_SCREENSHOT_TYPES) {
            const set = sets.find((s) => s.displayType === want);
            const expect = pinned.byType[want];
            if (!set || !set.count) continue; // the screenshots check above already failed this type
            if (!expect) {
                checks.push(dunno(
                    'screenshots-pinned',
                    `${want}: the capture pin names no images for this display type, so what Apple holds cannot`
                    + ' be compared to anything. Re-run packages/mobile/scripts/screenshots.sh, which writes the'
                    + ' pin for every idiom.',
                ));
                continue;
            }
            const theirs = set.checksums ?? [];
            if (theirs.some((c) => !c)) {
                checks.push(dunno(
                    'screenshots-pinned',
                    `${want}: App Store Connect reports no checksum for at least one image, so this set cannot be`
                    + ' compared to the pin. Treat it as unverified, not as matching.',
                ));
                continue;
            }
            const have = new Set(theirs);
            const missing = expect.filter((e) => !have.has(e.md5));
            if (missing.length) {
                checks.push(bad(
                    'screenshots-pinned',
                    `${want}: App Store Connect holds ${set.count} image(s), and ${missing.length} of the`
                    + ` ${expect.length} pinned to ${pinned.commit?.slice(0, 8) ?? 'the capture'}`
                    + ` (${pinned.version ?? '?'}) are not among them: ${missing.map((m) => m.name).join(', ')}.`
                    + ' The listing shows a build other than the one on disk, which is the accurate-metadata'
                    + ' rejection this pin exists to prevent. Upload the pinned set.',
                ));
            } else if (theirs.length !== expect.length) {
                checks.push(bad(
                    'screenshots-pinned',
                    `${want}: every pinned image is present, but Apple holds ${theirs.length} where the pin`
                    + ` names ${expect.length}, so the set carries an image nothing recorded.`,
                ));
            } else {
                checks.push(ok(
                    'screenshots-pinned',
                    `${want}: the ${expect.length} images Apple holds are the set pinned to`
                    + ` ${pinned.commit?.slice(0, 8) ?? '?'} (${pinned.version ?? '?'})`,
                ));
            }
        }
    }

    // --- privacy policy URL ----------------------------------------------
    const privacy = record.appInfo?.privacyPolicyUrl ?? null;
    if (privacy === CANONICAL_PRIVACY_URL) {
        checks.push(ok('privacy-url', privacy));
    } else {
        checks.push(bad(
            'privacy-url',
            `Apple cites ${JSON.stringify(privacy)}, canonical is ${JSON.stringify(CANONICAL_PRIVACY_URL)}.`
            + ' The App Privacy form is PUBLISHED against this URL.',
        ));
    }

    // --- the age rating against what the binary ships ---------------------
    const rating = record.ageRating ?? {};
    if (ships.messaging) {
        if (rating.messagingAndChat === true) {
            checks.push(ok('age-messaging', 'messaging ships and is declared'));
        } else {
            checks.push(bad(
                'age-messaging',
                'the store build ships address-to-address encrypted messaging and Apple\'s declaration says'
                + ` messagingAndChat=${JSON.stringify(rating.messagingAndChat)}. A rating that understates a`
                + ' shipped capability is a rejection class before approval and a removal class after it.',
            ));
        }
    } else {
        checks.push(ok('age-messaging', 'messaging is compiled out of the store profile'));
    }

    if (ships.betting) {
        const declared = rating.gambling === true;
        if (declared) {
            checks.push(ok('age-gambling', 'betting ships and gambling is declared'));
        } else {
            checks.push(loud(
                'age-gambling',
                'DEFERRED OPERATOR DECISION (age-gambling declaration), re-read it before pressing submit: the store build'
                + ' ships the parimutuel betting lane and Apple\'s declaration says gambling=false'
                + ` (simulated=${JSON.stringify(rating.gamblingSimulated)}). Nothing is misrepresented while`
                + ' this version is a draft; the form and the binary are asserted TOGETHER at the moment'
                + ' submit is pressed. Guideline 5.3 governs real-money wagering and generally wants'
                + ' per-storefront licensing, which is why "declare it honestly" is not the cheap option here.',
            ));
        }
    } else {
        checks.push(ok('age-gambling', 'the betting lane is compiled out of the apple-store profile'));
    }

    // --- where the version stands ----------------------------------------
    if (v.state === 'PREPARE_FOR_SUBMISSION') {
        checks.push(ok('version-state', 'PREPARE_FOR_SUBMISSION (nothing asserted to Apple yet)'));
    } else {
        checks.push(loud('version-state', `version state is ${v.state}, not PREPARE_FOR_SUBMISSION`));
    }

    const failed = checks.some((c) => c.state === 'failure');
    const unknown = checks.some((c) => c.state === 'inconclusive');
    // Failure outranks inconclusive, same rule as the other two gates: a run
    // that found something real does not get softened by a run that also could
    // not read something.
    const exit = failed ? EXIT.FAILURE : unknown ? EXIT.INCONCLUSIVE : EXIT.READY;
    return { exit, checks };
}

// --- App Store Connect access ----------------------------------------------

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

/**
 * An ES256 App Store Connect JWT, signed locally.
 *
 * The DER signature Node produces is re-encoded to the fixed-width r||s form
 * JOSE requires; a DER signature is accepted by nothing and fails as a 401,
 * which reads exactly like a bad key.
 *
 * js/insufficient-password-hash no-change: this is ECDSA-SHA256 (ES256)
 * JWT SIGNING against Apple's private API key, not password hashing.
 * SHA-256 is what ES256 requires; swapping it for a slow KDF would produce
 * a signature App Store Connect rejects, not a more secure one.
 */
export function ascToken({ keyPem, keyId, issuer, nowSec = Math.floor(Date.now() / 1000) }) {
    const header = b64u(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
    const payload = b64u(JSON.stringify({
        iss: issuer, iat: nowSec, exp: nowSec + 600, aud: 'appstoreconnect-v1',
    }));
    const signer = createSign('SHA256');
    signer.update(`${header}.${payload}`);
    const der = signer.sign(keyPem);
    let off = 2;
    if (der[1] & 0x80) off += der[1] & 0x7f;
    const rLen = der[off + 1];
    const r = der.subarray(off + 2, off + 2 + rLen);
    const sOff = off + 2 + rLen;
    const sLen = der[sOff + 1];
    const s = der.subarray(sOff + 2, sOff + 2 + sLen);
    const pad = (b) => Buffer.concat([
        Buffer.alloc(Math.max(0, 32 - b.length)),
        b.subarray(Math.max(0, b.length - 32)),
    ]);
    return `${header}.${payload}.${b64u(Buffer.concat([pad(r), pad(s)]))}`;
}

/** Credentials, or a CONFIG outcome naming what is missing. */
export function credentialsFromEnv(env = process.env) {
    const keyId = env.APPLE_API_KEY_ID;
    const issuer = env.APPLE_API_ISSUER;
    let keyPem = env.APPLE_API_KEY;
    if (!keyPem && env.APPLE_API_KEY_PATH) {
        if (!existsSync(env.APPLE_API_KEY_PATH)) {
            return { error: `APPLE_API_KEY_PATH does not exist: ${env.APPLE_API_KEY_PATH}` };
        }
        keyPem = readFileSync(env.APPLE_API_KEY_PATH, 'utf8');
    }
    const missing = [
        !keyPem && 'APPLE_API_KEY (the .p8 contents) or APPLE_API_KEY_PATH',
        !keyId && 'APPLE_API_KEY_ID',
        !issuer && 'APPLE_API_ISSUER',
    ].filter(Boolean);
    if (missing.length) return { error: `missing ${missing.join(', ')}` };
    return { keyPem, keyId, issuer };
}

// The states in which Apple still takes edits and a submission for a version.
export const EDITABLE_VERSION_STATES = Object.freeze([
    'PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY',
]);

const versionStateOf = (v) => v?.attributes?.appStoreState ?? v?.attributes?.appVersionState;

/**
 * Pick the App Store version record to judge, purely and never by list order.
 *
 * Apple does not promise an order for appStoreVersions, so once one version is
 * live and the next is being prepared either can come back first. With a
 * marketing version this takes the iOS record carrying it, whatever its state,
 * and a missing one is a failure. Without one it takes the single iOS record
 * still open for submission; none or several is inconclusive, never a guess.
 *
 * @param {object[]} list                    the `data` of an appStoreVersions response
 * @param {{marketing?: string|null}} [opts] the release's marketing version, if known
 * @returns {{version: object}|{error: string, verdict: 'failure'|'inconclusive'}}
 */
export function selectVersionRecord(list, { marketing = null } = {}) {
    const ios = (Array.isArray(list) ? list : []).filter((v) => v?.attributes?.platform === 'IOS');
    const held = (vs) => vs.map((v) => `${v.attributes.versionString} (${versionStateOf(v)})`).join(', ') || 'none';
    if (marketing) {
        const hits = ios.filter((v) => v.attributes.versionString === marketing);
        if (hits.length === 1) return { version: hits[0] };
        if (hits.length === 0) {
            return {
                verdict: 'failure',
                error: `Apple has no iOS App Store version ${JSON.stringify(marketing)} (it holds ${held(ios)});`
                    + ' create that version before submitting',
            };
        }
        return { verdict: 'inconclusive', error: `Apple lists ${hits.length} iOS records for version ${JSON.stringify(marketing)}` };
    }
    const open = ios.filter((v) => EDITABLE_VERSION_STATES.includes(versionStateOf(v)));
    if (open.length === 1) return { version: open[0] };
    if (open.length === 0) {
        return { verdict: 'inconclusive', error: `no iOS App Store version is open for submission (Apple holds ${held(ios)})` };
    }
    return {
        verdict: 'inconclusive',
        error: `${open.length} iOS versions are open for submission (${held(open)}); pass --tag to name the one being submitted`,
    };
}

/**
 * Assemble the version record from App Store Connect. GET only.
 *
 * @param {{token: string, bundleId: string, marketing?: string|null, fetchImpl?: typeof fetch}} opts
 */
export async function fetchVersionRecord({ token, bundleId, marketing = null, fetchImpl = fetch }) {
    const get = async (path) => {
        const res = await fetchImpl(`https://api.appstoreconnect.apple.com${path}`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        let parsed = true;
        const body = await res.json().catch(() => { parsed = false; return {}; });
        return { status: res.status, body, parsed };
    };

    // Read one follow-up resource; anything but a parsed 200 is a read that
    // failed, never an empty answer (an empty answer would be judged as a fault)
    const read = async (path, what) => {
        const res = await get(path);
        if (res.status === 200 && res.parsed) return res.body;
        const how = res.parsed ? `HTTP ${res.status}` : `HTTP ${res.status} with an unreadable body`;
        throw new UnreadableRecord(`${how} reading ${what} (${path}), so the record cannot be judged`);
    };

    const apps = await get(`/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}`);
    if (apps.status === 401) return { error: 'HTTP 401 from App Store Connect: the key is not authorized (revoked, or the wrong issuer)' };
    if (apps.status !== 200) return { error: `HTTP ${apps.status} listing apps` };
    const app = apps.body.data?.[0];
    if (!app) return { error: `no app record for bundle id ${bundleId}` };

    // Filter server-side only to narrow the list; selectVersionRecord re-checks
    // platform, version string and state itself, so a filter Apple ignores
    // cannot turn into judging the wrong record.
    const versionFilter = marketing ? `&filter[versionString]=${encodeURIComponent(marketing)}` : '';
    const versions = await get(`/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS${versionFilter}&limit=200`);
    if (versions.status !== 200) return { error: `HTTP ${versions.status} listing App Store versions` };
    // A partial list could hide the record that decides the selection.
    if (versions.body.links?.next) {
        return { error: 'App Store Connect paged the version list, so it cannot be judged whole', verdict: 'inconclusive' };
    }
    const picked = selectVersionRecord(versions.body.data, { marketing });
    if (picked.error) return { error: picked.error, verdict: picked.verdict };
    const version = picked.version;

    const record = {
        app: { id: app.id, name: app.attributes.name, bundleId: app.attributes.bundleId },
        version: {
            id: version.id,
            versionString: version.attributes.versionString,
            state: version.attributes.appStoreState ?? version.attributes.appVersionState,
            releaseType: version.attributes.releaseType,
        },
        build: null,
        reviewDetail: {},
        screenshotSets: [],
        appInfo: {},
        ageRating: {},
    };

    try {
        await readFollowUps(read, record, app, version);
    } catch (err) {
        // Report a failed read as inconclusive explicitly; the caller's 401 pattern would match a version id
        if (err instanceof UnreadableRecord) return { error: err.message, verdict: 'inconclusive' };
        throw err;
    }
    return { record };
}

/** A follow-up App Store Connect read that did not answer, so nothing it holds can be judged. */
class UnreadableRecord extends Error {}

/**
 * Fill the record from the reads after version selection. A `200` carrying
 * `data: null` is Apple's own "not there" and is judged as such.
 */
async function readFollowUps(read, record, app, version) {
    const buildRel = await read(`/v1/appStoreVersions/${version.id}/build`, 'the attached build');
    if (buildRel.data) {
        const b = await read(`/v1/builds/${buildRel.data.id}`, 'the build');
        const at = b.data?.attributes ?? {};
        record.build = {
            version: at.version,
            processingState: at.processingState,
            expired: at.expired,
            expirationDate: at.expirationDate,
        };
    }

    const rd = await read(`/v1/appStoreVersions/${version.id}/appStoreReviewDetail`, 'the App Review detail');
    record.reviewDetail = rd.data?.attributes ?? {};

    const locs = await read(`/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`, 'the version localizations');
    for (const loc of locs.data ?? []) {
        const sets = await read(`/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets`, 'the screenshot sets');
        for (const set of sets.data ?? []) {
            const shots = await read(`/v1/appScreenshotSets/${set.id}/appScreenshots`, 'the screenshots');
            record.screenshotSets.push({
                displayType: set.attributes.screenshotDisplayType,
                count: (shots.data ?? []).length,
                states: (shots.data ?? []).map((s) => s.attributes.assetDeliveryState?.state),
                // Apple's MD5 of the bytes it received, which is the only
                // handle there is on WHICH images the console actually holds.
                checksums: (shots.data ?? []).map((s) => s.attributes.sourceFileChecksum ?? null),
            });
        }
    }

    const infos = await read(`/v1/apps/${app.id}/appInfos`, 'the app infos');
    const info = infos.data?.[0];
    if (info) {
        record.appInfo.ageRating = info.attributes.appStoreAgeRating;
        const rating = await read(`/v1/appInfos/${info.id}/ageRatingDeclaration`, 'the age rating declaration');
        record.ageRating = rating.data?.attributes ?? {};
        const il = await read(`/v1/appInfos/${info.id}/appInfoLocalizations`, 'the app info localizations');
        const enUS = (il.data ?? []).find((l) => l.attributes.locale === 'en-US') ?? il.data?.[0];
        record.appInfo.privacyPolicyUrl = enUS?.attributes?.privacyPolicyUrl ?? null;
        record.appInfo.name = enUS?.attributes?.name;
        record.appInfo.subtitle = enUS?.attributes?.subtitle;
    }
}

/**
 * Reduce App Review's detail to what is safe to print: presence and length per
 * string, booleans as they are, and whether the demo seed is filled. Shaped as
 * an allowlist so a field Apple adds later is reduced too, never echoed.
 *
 * @param {object} rd  record.reviewDetail as fetched
 * @returns {object}
 */
export function redactReviewDetail(rd) {
    const out = {};
    for (const [key, value] of Object.entries(rd ?? {})) {
        if (typeof value === 'boolean') out[key] = value;
        else if (typeof value === 'string') out[key] = { present: value.trim() !== '', length: value.length };
        else if (value === null || value === undefined) out[key] = { present: false, length: 0 };
        else out[key] = { present: true };
    }
    const notes = typeof rd?.notes === 'string' ? rd.notes : '';
    out.seedFilled = notes.trim() !== '' && !notes.includes(SEED_PLACEHOLDER);
    return out;
}

const USAGE = `verify-appstore-version.mjs - would App Store Connect actually accept a
submission of the current version? (App Store Connect pre-submission gate.)

Usage:
  node tools/release/verify-appstore-version.mjs [--tag vX.Y.Z[-respin.N]] [--json]

Options:
  --tag <tag>       the release tag being submitted. Apple's version string
                    cannot carry a lane, so without this the build number is
                    only checked against that release's respin band; with it,
                    both Apple fields are checked exactly. Falls back to
                    XCHAIN_RELEASE_TAG, the same input sign.sh takes.
                    It also picks the record judged: with a tag, the iOS
                    version carrying that release's marketing version (none
                    is a failure); without one, the single iOS version still
                    open for submission (none or several is inconclusive).
  --json            machine-readable outcome. App Review's detail (contact,
                    demo login, notes holding the demo seed) is reported as
                    presence and length only, never its values.
  -h, --help        print this and exit 0

READS LIVE APP STORE CONNECT STATE, and writes nothing. --help is answered
before any network call.

Credentials: APPLE_API_KEY (or APPLE_API_KEY_PATH), APPLE_API_KEY_ID,
APPLE_API_ISSUER - the same three the archive and export lanes take.

Exit codes:
  0  ready         Apple's record would accept a submission
  1  failure       DO NOT SUBMIT
  2  config        a credential problem, not a record problem
  3  inconclusive  something could not be read. NOT a pass.
`;

export async function checkAppStoreVersion({
    env = process.env, fetchImpl = fetch, wsRoot = WS_ROOT, tag = null,
} = {}) {
    // A tag the oracle refuses to parse is a typo on submission day, not a
    // record problem, so it is answered as a config error before a token is
    // signed or a byte is fetched.
    const releaseTag = tag ?? env.XCHAIN_RELEASE_TAG ?? null;
    const derived = tagDerivations(releaseTag);
    if (derived?.error) {
        return {
            exit: EXIT.CONFIG,
            reason: `release tag ${JSON.stringify(releaseTag)} is not one this repo can parse: ${derived.error}`,
            checks: [],
        };
    }

    const creds = credentialsFromEnv(env);
    if (creds.error) return { exit: EXIT.CONFIG, reason: creds.error, checks: [] };

    let bundleId;
    let ships;
    try {
        bundleId = bundleIdFromProject(wsRoot);
        ships = await shippedCapabilities(wsRoot);
    } catch (err) {
        return { exit: EXIT.CONFIG, reason: err.message, checks: [] };
    }

    let token;
    try {
        token = ascToken({ keyPem: creds.keyPem, keyId: creds.keyId, issuer: creds.issuer });
    } catch (err) {
        return { exit: EXIT.CONFIG, reason: `could not sign a token: ${err.message}`, checks: [] };
    }

    let fetched;
    try {
        fetched = await fetchVersionRecord({ token, bundleId, marketing: derived?.marketing ?? null, fetchImpl });
    } catch (err) {
        return { exit: EXIT.INCONCLUSIVE, reason: `App Store Connect unreachable: ${err.message}`, checks: [] };
    }
    // A selection verdict is read before the credential test below, whose
    // pattern would also match a version string such as 0.401.0.
    if (fetched.verdict === 'failure') {
        return { exit: EXIT.FAILURE, reason: fetched.error, checks: [bad('version-record', fetched.error)] };
    }
    if (fetched.verdict === 'inconclusive') {
        return { exit: EXIT.INCONCLUSIVE, reason: fetched.error, checks: [] };
    }
    if (fetched.error) {
        const config = /401|not authorized/i.test(fetched.error);
        return { exit: config ? EXIT.CONFIG : EXIT.INCONCLUSIVE, reason: fetched.error, checks: [] };
    }

    const outcome = classifyVersionRecord(fetched.record, ships, pinnedListingDigests(wsRoot), releaseTag);
    // Judge the raw review detail but return it redacted: after Phase 7 its notes hold a funded demo seed
    const record = { ...fetched.record, reviewDetail: redactReviewDetail(fetched.record.reviewDetail) };
    return { ...outcome, record, ships, bundleId, tag: releaseTag };
}

async function main() {
    const argv = process.argv.slice(2);
    if (argv.includes('--help') || argv.includes('-h')) {
        process.stdout.write(USAGE);
        return EXIT.READY;
    }
    // `--tag` with nothing after it is a typo, not a request for the tagless
    // form: falling back silently would answer the weaker question under the
    // name of the stronger one.
    const tagAt = argv.indexOf('--tag');
    if (tagAt !== -1 && !argv[tagAt + 1]) {
        process.stderr.write('verify-appstore-version: --tag needs a release tag after it (e.g. --tag v0.336.0-respin.1)\n');
        return EXIT.CONFIG;
    }
    const outcome = await checkAppStoreVersion({ tag: tagAt === -1 ? null : argv[tagAt + 1] });

    if (argv.includes('--json')) {
        console.log(JSON.stringify(outcome, null, 2));
        return outcome.exit;
    }

    console.log('App Store Connect version record (pre-submission gate)\n');
    if (outcome.record) {
        const { app, version } = outcome.record;
        console.log(`  ${app.name} (${app.bundleId})  version ${version.versionString}  ${version.state}\n`);
    }
    for (const c of outcome.checks) {
        const mark = c.state === 'ok' ? 'OK  ' : c.state === 'failure' ? 'FAIL' : c.state === 'deferred' ? 'NOTE' : '??  ';
        console.log(`${mark} ${c.id}`);
        console.log(`       ${c.detail}`);
    }
    console.log();
    if (outcome.exit === EXIT.READY) {
        console.log('Apple\'s record would accept a submission. Re-read every NOTE above before pressing submit.');
    } else if (outcome.exit === EXIT.FAILURE) {
        const fails = outcome.checks.filter((c) => c.state === 'failure');
        if (fails.length === 1 && fails[0].id === 'review-notes-seed') {
            // Distinguished on purpose. This is the one red the gate is DESIGNED
            // to show right up until submission, and an operator who reads a
            // blanket "DO NOT SUBMIT" at Phase 7 - when filling the seed is the
            // very next thing they were going to do - learns to ignore the gate.
            console.log('Apple\'s record is otherwise submittable: the only failure is the per-submission demo'
                + ' seed, which runbook Phase 7 fills. Fill it, re-run this, then submit.'
                + ' Re-read every NOTE above first.');
        } else {
            console.log('DO NOT SUBMIT. Every FAIL above is something Apple\'s own record says is wrong or missing.');
        }
    } else if (outcome.exit === EXIT.CONFIG) {
        console.log(`Configuration problem: ${outcome.reason}`);
    } else {
        console.log(`INCONCLUSIVE: ${outcome.reason ?? 'something could not be read'}. This is not a pass.`);
    }
    return outcome.exit;
}

if (isInvokedDirectly(import.meta.url)) {
    process.exitCode = await main();
}
