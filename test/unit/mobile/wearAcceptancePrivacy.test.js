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

describe('wear-acceptance.sh privacy flow', () => {
    it('restarts the watch app after switching from hidden to disabled', () => {
        const fixture = makeFixture();
        const result = spawnSync('/bin/bash', ['packages/mobile/scripts/wear-acceptance.sh', 'privacy'], {
            cwd: fixture.root,
            encoding: 'utf8',
            env: {
                ...process.env,
                FAKE_COMMAND_LOG: fixture.log,
                PATH: `${fixture.bin}:${process.env.PATH}`,
                WEAR_PHONE_SERIAL: 'PHONE',
                WEAR_WATCH_SERIAL: 'WATCH',
            },
        });
        const commands = readFileSync(fixture.log, 'utf8');
        const privacy = commands.indexOf('WatchAcceptanceDriverTest#privacy');
        const firstStart = commands.indexOf('shell am start -W -n', privacy);
        const hiddenDump = commands.indexOf('hidden-dots dump', firstStart);
        const privacyDisabled = commands.indexOf('WatchAcceptanceDriverTest#privacyDisabled', hiddenDump);
        const secondStart = commands.indexOf('shell am start -W -n', privacyDisabled);

        expect(result.status, result.stderr).toBe(0);
        expect(privacy).toBeGreaterThanOrEqual(0);
        expect(firstStart).toBeGreaterThan(privacy);
        expect(hiddenDump).toBeGreaterThan(firstStart);
        expect(privacyDisabled).toBeGreaterThan(hiddenDump);
        expect(secondStart).toBeGreaterThan(privacyDisabled);
        expect(commands).not.toContain('input tap');
    });
});

function makeFixture() {
    mkdirSync(fixtureRoot, { recursive: true });
    const root = mkdtempSync(join(fixtureRoot, 'wear-acceptance-privacy-'));
    fixtures.push(root);
    const bin = join(root, 'bin');
    const log = join(root, 'commands.log');
    put(join(root, 'packages/mobile/scripts/wear-acceptance.sh'), readFileSync(SOURCE), 0o755);
    put(
        join(root, 'packages/mobile/scripts/watch-test.sh'),
        '#!/usr/bin/env bash\nprintf "watch-test.sh %s\\n" "$*" >> "$FAKE_COMMAND_LOG"\n',
        0o755,
    );
    put(join(bin, 'adb'), fakeAdb, 0o755);
    put(log, '');
    return { root, bin, log };
}

function put(path, contents, mode) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
    if (mode) chmodSync(path, mode);
}

const fakeAdb = `#!/usr/bin/env bash
printf 'adb %s\\n' "$*" >> "$FAKE_COMMAND_LOG"
if [ "$3 $4" = 'shell cat' ]; then
    cat_count="$(grep -c 'shell cat /sdcard/xchain-wear.xml' "$FAKE_COMMAND_LOG" || true)"
    if [ "$cat_count" = 1 ]; then
        printf 'hidden-dots dump\\n' >> "$FAKE_COMMAND_LOG"
        printf '<hierarchy><node text="••••"/></hierarchy>\\n'
    else
        printf 'disabled dump\\n' >> "$FAKE_COMMAND_LOG"
        printf '<hierarchy><node text="Show wallet on watch is off on your phone"/></hierarchy>\\n'
    fi
fi
`;
