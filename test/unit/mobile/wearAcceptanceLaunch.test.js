// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
    chmodSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT_SOURCE = resolve('packages/mobile/scripts/wear-acceptance.sh');
const UI_DUMP_SOURCE = resolve('packages/mobile/scripts/ui-dump.js');
const fixtureRoot = resolve('tmp');
const fixtures = [];

afterEach(() => fixtures.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })));

describe('wear-acceptance.sh watch launch', () => {
    it.each(['balances', 'privacy'])(
        'launches the watch after driving %s and before reading its UI',
        (caseName) => {
            const fixture = makeFixture();
            run(fixture, caseName);
            const commands = readFileSync(fixture.log, 'utf8').trim().split('\n');
            const driver = commands.findIndex((line) => line.includes(`WatchAcceptanceDriverTest#${caseName}`));
            const forceStop = commands.indexOf(
                'adb -s WATCH shell am force-stop io.xchain.wallet.android.debug',
            );
            const start = commands.indexOf(
                'adb -s WATCH shell am start -W -n io.xchain.wallet.android.debug/io.xchain.wallet.android.wear.MainActivity',
            );
            const firstDump = commands.indexOf(
                'adb -s WATCH shell uiautomator dump /sdcard/xchain-wear.xml',
            );

            expect(driver).toBeGreaterThanOrEqual(0);
            expect(forceStop).toBeGreaterThan(driver);
            expect(start).toBeGreaterThan(forceStop);
            expect(firstDump).toBeGreaterThan(start);
        },
    );

    it('launches the watch after reading bridged alerts and before reading W3', () => {
        const fixture = makeFixture();
        const result = run(fixture, 'alerts');
        const commands = readFileSync(fixture.log, 'utf8').trim().split('\n');
        const paymentTap = commands.indexOf('adb -s WATCH shell input tap 225 230');
        const forceStop = commands.indexOf(
            'adb -s WATCH shell am force-stop io.xchain.wallet.android.debug',
        );
        const start = commands.indexOf(
            'adb -s WATCH shell am start -W -n io.xchain.wallet.android.debug/io.xchain.wallet.android.wear.MainActivity',
        );
        const dumps = commands.reduce((indexes, line, index) => (
            line === 'adb -s WATCH shell uiautomator dump /sdcard/xchain-wear.xml'
                ? [...indexes, index]
                : indexes
        ), []);

        expect(result.status, result.stderr).toBe(0);
        expect(paymentTap).toBeGreaterThanOrEqual(0);
        expect(forceStop).toBeGreaterThan(paymentTap);
        expect(start).toBeGreaterThan(forceStop);
        expect(dumps.some((index) => index < paymentTap)).toBe(true);
        expect(dumps.some((index) => index > start)).toBe(true);
    });
});

function makeFixture() {
    mkdirSync(fixtureRoot, { recursive: true });
    const root = mkdtempSync(join(fixtureRoot, 'wear-acceptance-launch-'));
    fixtures.push(root);
    const bin = join(root, 'bin');
    const log = join(root, 'commands.log');
    put(join(root, 'packages/mobile/scripts/wear-acceptance.sh'), readFileSync(SCRIPT_SOURCE), 0o755);
    put(join(root, 'packages/mobile/scripts/ui-dump.js'), readFileSync(UI_DUMP_SOURCE));
    put(join(root, 'package.json'), '{"type":"module"}\n');
    put(join(root, 'test/fixtures/watch/expected/balances.json'), JSON.stringify({
        'snapshot-rows50': {
            fiat: {
                header: { text: 'Balances' },
                lines: [],
            },
        },
    }));
    put(log, '');
    put(
        join(root, 'packages/mobile/scripts/watch-test.sh'),
        '#!/usr/bin/env bash\nprintf "watch-test.sh %s\\n" "$*" >> "$FAKE_COMMAND_LOG"\n',
        0o755,
    );
    put(join(bin, 'adb'), fakeAdb, 0o755);
    return { root, bin, log };
}

function run(fixture, caseName) {
    return spawnSync('/bin/bash', ['packages/mobile/scripts/wear-acceptance.sh', caseName], {
        cwd: fixture.root,
        encoding: 'utf8',
        env: {
            ...process.env,
            FAKE_COMMAND_LOG: fixture.log,
            PATH: `${fixture.bin}:${process.env.PATH}`,
            WEAR_ACCEPTANCE_TIMEOUT_SECONDS: caseName === 'alerts' ? '5' : '0',
            WEAR_PHONE_SERIAL: 'PHONE',
            WEAR_WATCH_SERIAL: 'WATCH',
        },
    });
}

function put(path, contents, mode) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
    if (mode) chmodSync(path, mode);
}

const fakeAdb = `#!/usr/bin/env bash
printf 'adb %s\\n' "$*" >> "$FAKE_COMMAND_LOG"
if [ "$3 $4 $5" = 'shell wm size' ]; then
    printf 'Physical size: 450x450\\n'
elif [ "$3 $4" = 'shell cat' ]; then
    launched="$(grep -c 'shell am start -W' "$FAKE_COMMAND_LOG" || true)"
    swiped="$(grep -c 'shell input swipe 225 449 225 45 1000' "$FAKE_COMMAND_LOG" || true)"
    opened="$(grep -c 'shell input tap 225 230' "$FAKE_COMMAND_LOG" || true)"
    if [ "$launched" -gt 0 ]; then
        printf '<hierarchy><node text="Alerts" bounds="[150,40][300,90]"/><node text="Watch acceptance alert complication text 1 alert Tile text 1 alert •••• Show wallet on watch is off on your phone" bounds="[0,100][400,300]"/></hierarchy>\\n'
    elif [ "$opened" -gt 0 ]; then
        printf '<hierarchy><node content-desc="Payment due" bounds="[0,0][450,450]"><node text="Open on phone" bounds="[100,300][350,360]"/></node></hierarchy>\\n'
    elif [ "$swiped" -gt 0 ]; then
        printf '<hierarchy><node content-desc="Notifications" bounds="[0,0][450,450]"><node text="Watch acceptance alert" bounds="[100,100][350,160]"/><node text="Payment due" bounds="[100,200][350,260]"/></node></hierarchy>\\n'
    else
        printf '<hierarchy><node content-desc="Watch face XChain" bounds="[0,0][450,450]"/></hierarchy>\\n'
    fi
fi
`;
