// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';
import { deriveExtensionVersion } from '../../../packages/core/scripts/derive-extension-version.js';

describe('deriveExtensionVersion', () => {
    it('maps a stable wallet version to the same manifest version', () => {
        expect(deriveExtensionVersion('12.34.56')).toBe('12.34.56');
    });

    it('maps an rc prerelease patch into the fourth manifest segment', () => {
        expect(deriveExtensionVersion('12.34.56-rc.7')).toBe('0.12.34.5607');
    });

    it('maps a beta below its stable release', () => {
        const beta = deriveExtensionVersion('0.298.0-beta.1');
        const stable = deriveExtensionVersion('0.298.0');

        expect(beta).toBe('0.0.298.1');
        expect(compareChromeVersions(beta, stable)).toBeLessThan(0);
    });

    it('keeps patch-zero prerelease versions unchanged', () => {
        expect(deriveExtensionVersion('0.342.0-beta.1')).toBe('0.0.342.1');
        expect(deriveExtensionVersion('900.0.0-rc.2')).toBe('0.900.0.2');
    });

    it('keeps prereleases unique and ordered across patches', () => {
        const walletVersions = [
            '0.333.0-beta.1',
            '0.333.0-beta.99',
            '0.333.1-beta.1',
            '0.333.1-beta.99',
            '0.333.2-beta.1',
            '0.333.654-beta.99',
            '0.334.0-beta.1',
        ];
        const manifestVersions = walletVersions.map(deriveExtensionVersion);

        expect(new Set(manifestVersions).size).toBe(manifestVersions.length);
        for (let i = 1; i < manifestVersions.length; i += 1) {
            expect(compareChromeVersions(manifestVersions[i - 1], manifestVersions[i])).toBeLessThan(0);
        }
        expect(deriveExtensionVersion('0.333.1-beta.1')).toBe('0.0.333.101');
    });

    it('bounds prerelease lanes so adjacent patches cannot collide', () => {
        expect(() => deriveExtensionVersion('1.2.3-beta.100')).toThrowError(/at most 99/);
        expect(() => deriveExtensionVersion('1.2.3-rc.789')).toThrowError(/at most 99/);
        expect(() => deriveExtensionVersion('1.2.655-beta.1')).toThrowError(/patch must be at most 654/);
    });

    it('maps a respin above its stable release', () => {
        const stable = deriveExtensionVersion('0.299.4');
        const respin = deriveExtensionVersion('0.299.4-respin.1');

        expect(respin).toBe('0.299.4.1');
        expect(compareChromeVersions(respin, stable)).toBeGreaterThan(0);
    });

    it('rejects build metadata with the documented shape error', () => {
        expect(() => deriveExtensionVersion('1.2.3+build.7')).toThrowError(
            new Error('deriveExtensionVersion: unrecognized wallet version "1.2.3+build.7"; '
                + "expected 'M.m.p', 'M.m.p-rc.N', 'M.m.p-beta.N' or 'M.m.p-respin.N'"),
        );
    });

    it('rejects malformed input with the documented shape error', () => {
        expect(() => deriveExtensionVersion('1.2.3-preview.1')).toThrowError(
            new Error('deriveExtensionVersion: unrecognized wallet version "1.2.3-preview.1"; '
                + "expected 'M.m.p', 'M.m.p-rc.N', 'M.m.p-beta.N' or 'M.m.p-respin.N'"),
        );
    });

    it('rejects a zero-padded segment longer than five digits', () => {
        expect(() => deriveExtensionVersion('1.2.000003')).toThrowError(/unrecognized wallet version/);
        expect(() => deriveExtensionVersion('1.2.3-beta.000001')).toThrowError(/unrecognized wallet version/);
        expect(deriveExtensionVersion('1.2.00003')).toBe('1.2.3');
    });

    it('rejects lane zero because it cannot preserve strict ordering', () => {
        expect(() => deriveExtensionVersion('1.2.3-respin.0')).toThrowError(
            new Error('deriveExtensionVersion: respin-number must be at least 1'),
        );
    });
});

function compareChromeVersions(left, right) {
    const a = left.split('.').map(Number);
    const b = right.split('.').map(Number);
    for (let i = 0; i < 4; i += 1) {
        const difference = (a[i] ?? 0) - (b[i] ?? 0);
        if (difference !== 0) return difference;
    }
    return 0;
}
