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
const fixtureRoot = resolve('tmp');
const fixtures = [];

afterEach(() => fixtures.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })));

describe('wear-acceptance.sh serial discovery', () => {
    it('finds the watch when adb lists the phone first', () => {
        mkdirSync(fixtureRoot, { recursive: true });
        const root = mkdtempSync(join(fixtureRoot, 'wear-acceptance-serial-'));
        fixtures.push(root);
        const script = readFileSync(SOURCE, 'utf8').replace(
            'bash packages/mobile/scripts/watch-test.sh gradle :app:assembleDebug :app:assembleDebugAndroidTest :wear:assembleDebug',
            'printf \'%s\\n%s\\n\' "$phone" "$watch"\nexit 0',
        );
        const scriptPath = join(root, 'packages/mobile/scripts/wear-acceptance.sh');
        const adbPath = join(root, 'bin/adb');
        put(scriptPath, script, 0o755);
        put(adbPath, fakeAdb, 0o755);

        const result = spawnSync('/bin/bash', ['packages/mobile/scripts/wear-acceptance.sh', 'balances'], {
            cwd: root,
            encoding: 'utf8',
            env: {
                ...process.env,
                PATH: `${dirname(adbPath)}:${process.env.PATH}`,
                WEAR_PHONE_SERIAL: '',
                WEAR_WATCH_SERIAL: '',
            },
        });

        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).toBe('PHONE\nWATCH\n');
    });
});

function put(path, contents, mode) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
    chmodSync(path, mode);
}

const fakeAdb = `#!/usr/bin/env bash
if [ "$1" = devices ]; then
    printf 'List of devices attached\\nPHONE device product:phone\\nWATCH device product:watch\\n'
elif [ "$1" = -s ] && [ "$3 $4 $5" = 'shell getprop ro.build.characteristics' ]; then
    cat >/dev/null
    [ "$2" = WATCH ] && printf 'watch\\n' || printf 'phone\\n'
fi
`;
