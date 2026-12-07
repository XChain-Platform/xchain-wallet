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

const SOURCE = resolve('packages/mobile/scripts/wear-acceptance.sh');
const UI_DUMP_SOURCE = resolve('packages/mobile/scripts/ui-dump.js');
const fixtureRoot = resolve('tmp');
const fixtures = [];

afterEach(() => fixtures.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })));

describe('wear-acceptance.sh alerts', () => {
    it('opens bridged alerts from the watch screen before tapping the Alerts node', () => {
        const fixture = makeFixture();
        const result = run(fixture);
        const commands = readFileSync(fixture.log, 'utf8').trim().split('\n');
        const forceStopPhone = commands.indexOf(
            'adb -s PHONE shell am force-stop io.xchain.wallet.android.debug',
        );
        const driver = commands.findIndex((line) => line.includes('WatchAcceptanceDriverTest#alerts'));
        const home = commands.indexOf('adb -s WATCH shell input keyevent KEYCODE_HOME');
        const notificationSwipe = commands.indexOf(
            'adb -s WATCH shell input swipe 225 449 225 45 1000',
        );
        const paymentTap = commands.indexOf('adb -s WATCH shell input tap 225 230');
        const launch = commands.indexOf(
            'adb -s WATCH shell am start -W -n io.xchain.wallet.android.debug/io.xchain.wallet.android.wear.MainActivity',
        );
        const alertsTap = commands.indexOf('adb -s WATCH shell input tap 225 65');

        expect(result.status, result.stderr).toBe(0);
        expect(forceStopPhone).toBeGreaterThanOrEqual(0);
        expect(driver).toBeGreaterThan(forceStopPhone);
        expect(home).toBeGreaterThan(driver);
        expect(notificationSwipe).toBeGreaterThan(home);
        expect(paymentTap).toBeGreaterThan(notificationSwipe);
        expect(launch).toBeGreaterThan(paymentTap);
        expect(alertsTap).toBeGreaterThan(launch);
        expect(commands.some((line) => line.includes('dumpsys notification'))).toBe(false);
    });

    it('exits 1 when the Alerts node is absent', () => {
        const fixture = makeFixture();
        const result = run(fixture, { FAKE_MISSING_ALERTS: '1' });

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('wear-acceptance: missing W3 Alerts button');
    });

    it.each([
        ['Payment due', 'FAKE_MISSING_PAYMENT'],
        ['Open on phone', 'FAKE_MISSING_OPEN'],
    ])('exits 1 when the watch screen omits %s', (label, flag) => {
        const fixture = makeFixture();
        const result = run(fixture, { [flag]: '1' });

        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`wear-acceptance: missing ${label}`);
    });
});

function makeFixture() {
    mkdirSync(fixtureRoot, { recursive: true });
    const root = mkdtempSync(join(fixtureRoot, 'wear-acceptance-alerts-'));
    fixtures.push(root);
    const bin = join(root, 'bin');
    const log = join(root, 'commands.log');
    put(join(root, 'packages/mobile/scripts/wear-acceptance.sh'), readFileSync(SOURCE), 0o755);
    put(join(root, 'packages/mobile/scripts/ui-dump.js'), readFileSync(UI_DUMP_SOURCE));
    put(join(root, 'package.json'), '{"type":"module"}\n');
    put(log, '');
    put(
        join(root, 'packages/mobile/scripts/watch-test.sh'),
        '#!/usr/bin/env bash\nprintf "watch-test.sh %s\\n" "$*" >> "$FAKE_COMMAND_LOG"\n',
        0o755,
    );
    put(join(bin, 'adb'), fakeAdb, 0o755);
    return { root, bin, log };
}

function run(fixture, overrides = {}) {
    return spawnSync('/bin/bash', ['packages/mobile/scripts/wear-acceptance.sh', 'alerts'], {
        cwd: fixture.root,
        encoding: 'utf8',
        env: {
            ...process.env,
            FAKE_COMMAND_LOG: fixture.log,
            FAKE_MISSING_ALERTS: '',
            PATH: `${fixture.bin}:${process.env.PATH}`,
            WEAR_ACCEPTANCE_TIMEOUT_SECONDS: '5',
            WEAR_PHONE_SERIAL: 'PHONE',
            WEAR_WATCH_SERIAL: 'WATCH',
            ...overrides,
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
    alerts=''
    [ -n "$FAKE_MISSING_ALERTS" ] || alerts='<node text="Alerts" bounds="[150,40][300,90]"/>'
    if [ "$launched" -gt 0 ]; then
        printf '<hierarchy>%s<node text="Watch acceptance alert" bounds="[0,100][400,140]"/><node text="complication text 1 alert" bounds="[0,140][400,180]"/><node text="Tile text 1 alert" bounds="[0,180][400,220]"/></hierarchy>\\n' "$alerts"
    elif [ "$opened" -gt 0 ]; then
        open_on_phone='<node text="Open on phone" bounds="[100,300][350,360]"/>'
        [ -n "\${FAKE_MISSING_OPEN:-}" ] && open_on_phone=''
        printf '<hierarchy><node content-desc="Payment due" bounds="[0,0][450,450]">%s</node></hierarchy>\\n' "$open_on_phone"
    elif [ "$swiped" -gt 0 ]; then
        payment='<node text="Payment due" bounds="[100,200][350,260]"/>'
        [ -n "\${FAKE_MISSING_PAYMENT:-}" ] && payment=''
        printf '<hierarchy><node content-desc="Notifications" bounds="[0,0][450,450]"><node text="Watch acceptance alert" bounds="[100,100][350,160]"/>%s</node></hierarchy>\\n' "$payment"
    else
        printf '<hierarchy><node content-desc="Watch face XChain" bounds="[0,0][450,450]"/></hierarchy>\\n'
    fi
fi
`;
