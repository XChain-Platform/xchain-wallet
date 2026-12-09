// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

const source = readFileSync(resolve('packages/mobile/scripts/watch-device-test.sh'), 'utf8');
const fixtures = [];
afterEach(() => fixtures.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('watch-device-test.sh', () => {
    it('fails when no connected iPhone is available', () => {
        const fixture = makeFixture([]);
        const result = run(fixture);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('no connected iPhone');
        expect(commands(fixture)).not.toContain('xcodebuild');
    });

    it('lists every candidate when more than one iPhone is connected', () => {
        const fixture = makeFixture([phone('First Phone', 'PHONE-1'), phone('Second Phone', 'PHONE-2')]);
        const result = run(fixture);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('First Phone PHONE-1');
        expect(result.stderr).toContain('Second Phone PHONE-2');
    });

    it('ignores simulated and unavailable iPhones', () => {
        const fixture = makeFixture([
            phone('Simulator', 'SIMULATED', { reality: 'simulated' }),
            phone('Unavailable', 'UNAVAILABLE', {}, { tunnelState: 'unavailable' }),
        ]);
        const result = run(fixture);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('no connected iPhone');
    });

    it('uses an explicit device without listing devices', () => {
        const fixture = makeFixture([]);
        const result = run(fixture, ['--device', 'EXPLICIT-PHONE', 'WatchFixtureSendTests']);
        expect(result.status).toBe(0);
        expect(commands(fixture)).not.toContain('devicectl list devices');
        expect(commands(fixture)).toContain('-destination id=EXPLICIT-PHONE');
    });

    it('rejects a skipped device result and names the counts', () => {
        const fixture = makeFixture([phone('Device', 'PHONE-1')], { passedTests: 0, failedTests: 0, skippedTests: 1 });
        const result = run(fixture);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('passed 0, failed 0, skipped 1');
        expect(result.stdout).toContain('reinstall XChain Wallet from TestFlight');
    });

    it('runs the requested case with signing and accepts a passed result', () => {
        const fixture = makeFixture([phone('Device', 'PHONE-1')]);
        const result = run(fixture);
        const argv = commands(fixture);
        expect(result.status).toBe(0);
        expect(argv).toContain('-destination id=PHONE-1');
        expect(argv).toContain('-only-testing:AppTests/WatchFixtureSendTests');
        expect(argv).toContain('-allowProvisioningUpdates');
        expect(argv).toContain(`-authenticationKeyPath ${fixture.key}`);
        expect(argv).toContain('-authenticationKeyID TESTKEY');
        expect(argv).toContain('-authenticationKeyIssuerID fixture-issuer');
        expect(argv).toContain('DEVELOPMENT_TEAM=TEAM123');
    });

    it.each([0, 2])('fails when the key directory contains %i keys', (count) => {
        const fixture = makeFixture([]);
        rmSync(fixture.key);
        for (const name of ['ONE', 'TWO'].slice(0, count)) put(join(fixture.keyDir, `AuthKey_${name}.p8`), 'secret');
        const result = run(fixture, ['--device', 'PHONE-1', 'WatchFixtureSendTests']);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`expected exactly one AuthKey_*.p8 in ${fixture.keyDir}; found ${count}`);
        expect(commands(fixture)).not.toContain('xcodebuild');
    });
});

function phone(name, udid, hardware = {}, connection = {}) {
    return {
        deviceProperties: { name },
        hardwareProperties: { reality: 'physical', platform: 'iOS', deviceType: 'iPhone', udid, ...hardware },
        connectionProperties: { tunnelState: 'available', ...connection },
    };
}

function makeFixture(devices, summary = { passedTests: 1, failedTests: 0, skippedTests: 0 }) {
    const root = mkdtempSync(join(tmpdir(), 'xchain-watch-device-test-'));
    fixtures.push(root);
    const script = join(root, 'packages/mobile/scripts/watch-device-test.sh');
    const bin = join(root, 'bin');
    const log = join(root, 'commands.log');
    const keyDir = join(root, 'keys');
    const releaseDir = join(root, 'release');
    const key = join(keyDir, 'AuthKey_TESTKEY.p8');
    put(script, source, 0o755);
    put(join(root, 'packages/mobile/ios/App/Version.xcconfig'), 'VERSION=1\n');
    put(join(root, 'packages/mobile/ios/App/App.xcodeproj/project.pbxproj'), 'DEVELOPMENT_TEAM = TEAM123;\n');
    put(key, 'secret');
    put(join(releaseDir, 'asc-issuer.txt'), 'fixture-issuer\n');
    put(log, '');
    put(join(bin, 'xcrun'), `#!/usr/bin/env bash
printf 'xcrun %s\\n' "$*" >> "$FAKE_COMMAND_LOG"
if [ "$1 $2 $3" = 'devicectl list devices' ]; then
  printf '%s\\n' '${JSON.stringify({ result: { devices } })}' > "$5"
elif [ "$1 $2 $3 $4" = 'xcresulttool get test-results summary' ]; then
  printf '%s\\n' '${JSON.stringify(summary)}'
fi
`, 0o755);
    put(join(bin, 'xcodebuild'), `#!/usr/bin/env bash
printf 'xcodebuild %s\\n' "$*" >> "$FAKE_COMMAND_LOG"
`, 0o755);
    return { root, script, bin, log, keyDir, releaseDir, key };
}

function run(fixture, args = ['WatchFixtureSendTests']) {
    return spawnSync('/bin/bash', [fixture.script, ...args], {
        cwd: fixture.root,
        encoding: 'utf8',
        env: {
            ...process.env,
            APPLE_API_KEY_DIR: fixture.keyDir,
            XCHAIN_RELEASE_DIR: fixture.releaseDir,
            FAKE_COMMAND_LOG: fixture.log,
            PATH: `${fixture.bin}:${dirname(process.execPath)}:${process.env.PATH}`,
        },
    });
}

function commands(fixture) {
    return readFileSync(fixture.log, 'utf8');
}

function put(path, contents, mode) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
    if (mode) chmodSync(path, mode);
}
