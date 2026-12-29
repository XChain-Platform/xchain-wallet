/**
 * @vitest-environment node
 */

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const desktop = join(here, '..', '..', '..', 'packages', 'desktop');
const requireCjs = createRequire(import.meta.url);
const config = requireCjs(join(desktop, 'electron-builder.config.cjs'));

const builderLib = createRequire(
    createRequire(join(desktop, 'package.json')).resolve('electron-builder/package.json'),
);

function trueEntitlements(name) {
    const xml = readFileSync(join(desktop, 'build', name), 'utf8');
    return [...xml.matchAll(/<key>([^<]+)<\/key>\s*<true\/>/g)].map((match) => match[1]);
}

describe('desktop Electron fuses', () => {
    it('locks down Node entry points and protects packaged browser data', () => {
        expect(config.electronFuses).toEqual({
            runAsNode: false,
            enableNodeOptionsEnvironmentVariable: false,
            enableNodeCliInspectArguments: false,
            enableCookieEncryption: true,
            enableEmbeddedAsarIntegrityValidation: true,
        });
    });
});

describe('desktop runtime resources', () => {
    it('packages the icon used by the Windows and Linux tray', () => {
        expect(config.files).toContain('build/icon.png');
    });
});

describe('desktop package contents', () => {
    const { minimatch } = createRequire(builderLib.resolve('app-builder-lib/package.json'))('minimatch');
    const patterns = config.files.filter((entry) => entry.startsWith('!')).map((entry) => entry.slice(1));
    // An excluded folder takes everything below it, so each parent is asked too.
    const excluded = (path) => path.split('/').some((_, i, parts) => patterns.some(
        (pattern) => minimatch(parts.slice(0, i + 1).join('/'), pattern, { dot: true }),
    ));

    it.each([
        'node_modules/zod/src/v4/classic/tests/string.test.ts',
        'node_modules/@ledgerhq/hw-app-btc/node_modules/@ledgerhq/logs/src/__tests__/index.test.ts',
        'node_modules/@xchain-wallet/extension/Dockerfile',
        'node_modules/@xchain-wallet/extension/scripts/build.sh',
    ])('leaves out %s', (path) => {
        expect(excluded(path)).toBe(true);
    });

    it.each([
        'node_modules/zod/v4/classic/schemas.js',
        'node_modules/some-package/scripts/index.js',
        'node_modules/some-package/lib/tests/index.js',
        'node_modules/some-package/lib/speed.test.js',
        'node_modules/@xchain-wallet/extension/src/background/createBackgroundHost.js',
    ])('keeps %s', (path) => {
        expect(excluded(path)).toBe(false);
    });
});

describe('desktop deb dependencies', () => {
    const FpmTarget = builderLib('app-builder-lib/out/targets/FpmTarget.js').default;
    const defaults = FpmTarget.prototype.getDefaultDepends('deb');

    it('keeps every default electron-builder would have declared', () => {
        expect(defaults).toHaveLength(9);
        expect(config.deb.depends).toEqual(expect.arrayContaining(defaults));
    });

    it('adds the graphics and sound libraries, under both names the sound one has', () => {
        expect(config.deb.depends.filter((name) => !defaults.includes(name))).toEqual([
            'libgbm1',
            'libasound2t64 | libasound2',
        ]);
    });
});

describe('desktop macOS packaging', () => {
    it('packages the QR camera consent text and least-privilege hardened runtime entitlements', () => {
        expect(config.mac.hardenedRuntime).toBe(true);
        expect(config.mac.extendInfo.NSCameraUsageDescription).toMatch(/QR/i);
        expect(trueEntitlements('entitlements.mac.plist')).toEqual([
            'com.apple.security.cs.allow-jit',
            'com.apple.security.device.camera',
        ]);
    });

    it('grants the QR camera to the sandboxed Mac App Store app', () => {
        expect(trueEntitlements('entitlements.mas.plist')).toContain(
            'com.apple.security.device.camera',
        );
    });
});
