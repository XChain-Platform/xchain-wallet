// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../../../', import.meta.url);
const swift = readFileSync(new URL(
    'packages/mobile/ios/App/AppUITests/ScreenshotTests.swift',
    root,
), 'utf8');
const script = readFileSync(new URL('packages/mobile/scripts/screenshots.sh', root), 'utf8');

for (const [display, size] of [['Outer', '1398x2034'], ['Inner', '2007x2853']]) {
    assert.match(swift, new RegExp(`testCaptureDuo${display}Screenshots`));
    assert.match(swift, new RegExp(`duo-${display.toLowerCase()}-${size}`));
}
assert.doesNotMatch(swift, /launchArguments|launchEnvironment/);
assert.match(script, /devices=\([^\n]*"XC iPhone Duo"/);

// The watch shots must be of the RUNNING watch app: a bare `simctl io screenshot`
// of a booted watch photographs the clock face.
const watchLoop = script.slice(script.indexOf('if [ "$capture_watches" = 1 ]'), script.indexOf('screenshots: wrote'));
assert.match(watchLoop, /simctl install "\$watch_udid" "\$watch_app"/);
assert.match(watchLoop, /simctl launch --terminate-running-process "\$watch_udid" "\$watch_bundle_id"/);
assert.ok(
    watchLoop.indexOf('simctl launch --terminate-running-process "$watch_udid"')
        < watchLoop.indexOf('simctl io "$watch_udid" screenshot'),
    'the watch app is launched before each watch screenshot',
);

console.log('Duo screenshots smoke OK (outer and inner sets named)');
