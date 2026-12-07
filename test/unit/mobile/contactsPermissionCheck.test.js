// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

const script = resolve('packages/mobile/scripts/contacts-permission-check.sh');
const fixtures = [];

afterEach(() => fixtures.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('contacts-permission-check.sh', () => {
    it('accepts an APK whose permission listing has no contacts access', () => {
        const fixture = makeFixture([
            "uses-permission: name='android.permission.INTERNET'",
            "uses-permission: name='android.permission.POST_NOTIFICATIONS'",
        ].join('\n'));
        const result = run(fixture);

        expect(result.status).toBe(0);
        expect(result.stdout).toContain('contacts permission: ABSENT');
    });

    it('rejects an APK whose permission listing has READ_CONTACTS', () => {
        const fixture = makeFixture(
            "uses-permission: name='android.permission.READ_CONTACTS'",
        );
        const result = run(fixture);

        expect(result.status).toBe(1);
        expect(result.stdout).toContain('contacts permission: PRESENT');
    });

    it('does not mistake a permission suffix for READ_CONTACTS', () => {
        const fixture = makeFixture(
            "uses-permission: name='android.permission.READ_CONTACTS_EXTRA'",
        );
        const result = run(fixture);

        expect(result.status).toBe(0);
        expect(result.stdout).toContain('contacts permission: ABSENT');
    });

    it('rejects a missing explicit APK before running Gradle', () => {
        const fixture = makeFixture('');
        const missingApk = join(fixture.root, 'missing.apk');
        const result = run(fixture, missingApk);

        expect(result.status).toBe(2);
        expect(result.stderr).toContain(`APK not found: ${missingApk}`);
        expect(result.stdout).not.toContain('contacts permission:');
        expect(existsSync(fixture.gradleLog)).toBe(false);
    });
});

function makeFixture(permissionOutput) {
    const root = mkdtempSync(join(tmpdir(), 'xchain-contacts-permission-'));
    fixtures.push(root);
    const apk = join(root, 'app-debug.apk');
    const aapt2 = join(root, 'aapt2');
    const bash = join(root, 'bash');
    const gradleLog = join(root, 'gradle.log');
    writeFileSync(apk, '');
    writeFileSync(aapt2, `#!/bin/bash\nprintf '%s\\n' ${shellQuote(permissionOutput)}\n`);
    chmodSync(aapt2, 0o755);
    writeFileSync(bash, `#!/bin/bash\nprintf '%s\\n' "$*" >> ${shellQuote(gradleLog)}\n`);
    chmodSync(bash, 0o755);
    return { root, apk, aapt2, gradleLog };
}

function run(fixture, apk = fixture.apk) {
    return spawnSync('/bin/bash', [script, '--apk', apk, '--aapt2', fixture.aapt2], {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: {
            ...process.env,
            PATH: `${fixture.root}:${process.env.PATH}`,
        },
    });
}

function shellQuote(value) {
    return `'${value.replaceAll("'", "'\\''")}'`;
}
