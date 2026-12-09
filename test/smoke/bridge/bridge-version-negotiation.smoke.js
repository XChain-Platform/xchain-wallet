// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Smoke for §43 / Cluster F FOLLOWUP 3: bridge version negotiation.
//
// Pins:
//   - bridge-spec exports BRIDGE_SUPPORTED_VERSIONS + isBridgeVersion-
//     Supported helper.
//   - isBridgeVersionSupported accepts empty / non-string requests
//     (the connect handler falls through to BRIDGE_SPEC_VERSION for
//     those) and otherwise matches the request as a semver RANGE, which
//     is what ConnectOpts.requiredBridgeVersion is specified to be. The
//     helper used exact-string matching, so it refused every dApp that
// wrote its requirement the documented way. Pinned by
//     behaviour here, not by regex: a range matcher has cases.
//   - The BRIDGE_VERSION_MISMATCH error code is declared in the
//     BridgeErrorCode union.
//   - bridge/handlers.js calls isBridgeVersionSupported in bridge.connect
//     and rejects with BRIDGE_VERSION_MISMATCH on mismatch.
//   - connect's return shape carries `supportedVersions` for bridge-spec
//     negotiation. provider.version is the separate request protocol version.

import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const wsRoot = join(here, '..', '..', '..');

// The RUNTIME values moved to runtime.js: the desktop MAIN process
// loads this package out of app.asar unbundled, and Node refuses to strip
// types from anything under node_modules, so a .ts-only entry point crashed
// the packaged app at startup. index.ts re-exports them and remains the
// public entry point; these assertions follow the definitions, and the
// type annotations they used to pin went with them.
// Both halves, because the package is split across them: runtime.js holds the
// values and index.ts holds the types. Reading the pair keeps every assertion
// below true of "the bridge spec source" without caring which file a given
// declaration ended up in.
const specSrc = [
    readFileSync(join(wsRoot, 'packages', 'connect', 'src', 'runtime.js'), 'utf8'),
    readFileSync(join(wsRoot, 'packages', 'connect', 'src', 'index.ts'), 'utf8'),
].join('\n');
const handlersSrc = readFileSync(
    join(wsRoot, 'packages', 'extension', 'src', 'bridge', 'handlers.js'),
    'utf8',
);

// --- 1. bridge-spec exports -----------------------------------------------

assert.match(
    specSrc,
    /export const BRIDGE_SUPPORTED_VERSIONS = \['0\.1\.0'\]/,
    'BRIDGE_SUPPORTED_VERSIONS exported with current spec version',
);
assert.match(
    specSrc,
    /export function isBridgeVersionSupported\(requested\)/,
    'isBridgeVersionSupported helper exported',
);
assert.match(
    specSrc,
    /\| 'BRIDGE_VERSION_MISMATCH'/,
    'BridgeErrorCode union still includes BRIDGE_VERSION_MISMATCH',
);
assert.doesNotMatch(
    specSrc,
    /[Kk]ept in sync with this package's package\.json/,
    'the bridge protocol version does not track the wallet package version',
);

// --- 2. handlers.js wiring ------------------------------------------------

assert.match(
    handlersSrc,
    /import \{[\s\S]+?BRIDGE_SPEC_VERSION,[\s\S]+?BRIDGE_SUPPORTED_VERSIONS,[\s\S]+?isBridgeVersionSupported,[\s\S]+?\} from '@dankest-llc\/xchain-connect'/,
    'handlers imports the version-negotiation symbols',
);
// The handler must read the option name the spec publishes. Reading
// `req.bridgeVersion` meant a compliant dApp's requiredBridgeVersion arrived as
// undefined and negotiation was skipped for every one of them.
assert.match(
    handlersSrc,
    /const requiredBridgeVersion = req\.requiredBridgeVersion \?\? req\.bridgeVersion;/,
    'connect reads the spec option name, with the legacy name as fallback',
);
assert.match(
    handlersSrc,
    /if \(!isBridgeVersionSupported\(requiredBridgeVersion\)\)[\s\S]+?bridgeError\(\s*'BRIDGE_VERSION_MISMATCH'/,
    'connect rejects with BRIDGE_VERSION_MISMATCH on unsupported version',
);
assert.doesNotMatch(
    handlersSrc,
    /isBridgeVersionSupported\(req\.bridgeVersion\)/,
    'the legacy-only version read is gone',
);
// connect's three return paths (existing grant, a grant a concurrent
// same-origin connect stores while this one waits, fresh grant) build their
// answer through ONE ConnectSuccess builder, so version + supportedVersions
// cannot diverge between them by construction. Both still report
// the WALLET's version: requiredBridgeVersion is a range, so echoing the
// request back would report a range where a version is declared.
// The existing and concurrent paths answer from a stored grant through
// connectSuccessForSite, which itself returns through connectSuccess.
const connectReturns = handlersSrc.match(/return connectSuccess(?:ForSite)?\(/g) || [];
assert.equal(
    connectReturns.length, 4,
    'every connect return path (existing, concurrent, new) builds the ConnectSuccess',
);
assert.match(
    handlersSrc,
    /async function connectSuccessForSite\([\s\S]+?return connectSuccess\(/,
    'the stored-grant answer is built by the one ConnectSuccess builder',
);
assert.match(
    handlersSrc,
    /function connectSuccess\([\s\S]+?version: BRIDGE_SPEC_VERSION,\s*\n\s*supportedVersions: \[\.\.\.BRIDGE_SUPPORTED_VERSIONS\],/,
    'the shared builder carries the wallet version and supportedVersions',
);
// Old hardcoded '0.1.0' literal in version field should be gone.
assert.doesNotMatch(
    handlersSrc,
    /version: req\.bridgeVersion \?\? '0\.1\.0'/,
    'hardcoded "0.1.0" version literal replaced with BRIDGE_SPEC_VERSION constant',
);

// --- 3. isBridgeVersionSupported range behaviour --------------------------

const { BRIDGE_SPEC_VERSION, isBridgeVersionSupported, BRIDGE_SUPPORTED_VERSIONS } =
    await import(join(wsRoot, 'packages', 'connect', 'src', 'runtime.js'));

assert.deepEqual(BRIDGE_SUPPORTED_VERSIONS, ['0.1.0'], 'one supported version today');
assert.ok(
    BRIDGE_SUPPORTED_VERSIONS.includes(BRIDGE_SPEC_VERSION),
    'BRIDGE_SPEC_VERSION is one of the versions the wallet supports',
);
for (const pass of ['0.1.0', '^0.1.0', '~0.1.0', '>=0.1.0', '>0.0.9', '*', '^0.1.0 || ^1.0.0']) {
    assert.equal(isBridgeVersionSupported(pass), true, `${pass} is satisfied by 0.1.0`);
}
for (const fail of ['^1.2.0', '~0.2.0', '0.2.0', '>=0.2.0', '<0.1.0', 'not-a-range']) {
    assert.equal(isBridgeVersionSupported(fail), false, `${fail} is not satisfied by 0.1.0`);
}
// Multi-comparator ranges, spaced and unspaced: an operator separated from its
// version by whitespace is still one comparator, so each spaced form must give
// the same answer as its unspaced twin.
const spacedTwins = [
    ['>=0.1.0 <0.2.0', '>= 0.1.0 < 0.2.0', true],
    ['>=0.1.0,<0.2.0', '>= 0.1.0, < 0.2.0', true],
    ['^0.1.0', '^ 0.1.0', true],
    ['~0.1.0', '~ 0.1.0', true],
    ['=0.1.0', '= 0.1.0', true],
    ['>=v0.1.0', '>= v0.1.0', true],
    ['>=0.0.1 <=0.1.0', '>= 0.0.1 <= 0.1.0', true],
    ['>=0.2.0 || >=0.1.0 <0.2.0', '>= 0.2.0 || >= 0.1.0 < 0.2.0', true],
    ['>=0.2.0', '>= 0.2.0', false],
    ['>0.1.0', '> 0.1.0', false],
    ['<0.1.0', '< 0.1.0', false],
    ['>=0.1.0 <0.1.0', '>= 0.1.0 < 0.1.0', false],
    ['>=0.0.1 <0.1.0', '>= 0.0.1 < 0.1.0', false],
    ['^1.0.0', '^ 1.0.0', false],
    ['~0.2.0', '~ 0.2.0', false],
];
for (const [unspaced, spaced, expected] of spacedTwins) {
    assert.equal(isBridgeVersionSupported(unspaced), expected, `${unspaced} gives ${expected}`);
    assert.equal(isBridgeVersionSupported(spaced), expected, `${spaced} matches its unspaced twin`);
}
// Malformed ranges still fail closed: a dangling or doubled operator is never
// skipped as noise, and hyphen ranges stay outside the grammar.
for (const fail of ['>= 0.1.0 <', '>=', '>= ', '> = 0.1.0', '>= <= 0.1.0', '0.1.0 - 0.2.0', '0.1.0>= 9.9.9', '0.1.0< 0.0.1']) {
    assert.equal(isBridgeVersionSupported(fail), false, `${fail} fails closed`);
}
// Unchanged pass-through: no requirement means no negotiation to fail.
for (const skip of ['', undefined, null, 42]) {
    assert.equal(isBridgeVersionSupported(skip), true, 'absent requirement passes through');
}

console.log('bridge-version-negotiation smoke OK');
