/**
 * @vitest-environment node
 */

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The Mac App Store build asks for no camera (Apple review, guideline
// 2.4.5(i)). The direct-download Mac build keeps it, and so do iOS, Android,
// Windows, Linux and the extension.

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { surfaceTwinPlugin, twinPathOf, PACKAGES_ROOT } from '../../../packages/web/surfaceBuild.js';
import { MAC_APP_STORE_TWINS, hiddenSurfacesFor } from '../../../packages/web/src/surfaces/registry.js';
import * as realCameraScan from '../../../packages/core/src/shared/cameraScan.js';
import * as hiddenCameraScan from '../../../packages/core/src/shared/cameraScan.hidden.js';

const here = dirname(fileURLToPath(import.meta.url));
const desktop = join(here, '..', '..', '..', 'packages', 'desktop');
const requireCjs = createRequire(import.meta.url);
const config = requireCjs(join(desktop, 'electron-builder.config.cjs'));

function entitlementKeys(name) {
    const xml = readFileSync(join(desktop, 'build', name), 'utf8');
    return [...xml.matchAll(/<key>([^<]+)<\/key>/g)].map((match) => match[1]);
}

describe('Mac App Store build carries no camera', () => {
    it('grants no camera entitlement, true or false', () => {
        expect(entitlementKeys('entitlements.mas.plist')).not.toContain('com.apple.security.device.camera');
        expect(entitlementKeys('entitlements.mas.inherit.plist')).not.toContain('com.apple.security.device.camera');
    });

    it('keeps the camera entitlement on the direct-download Mac build', () => {
        expect(entitlementKeys('entitlements.mac.plist')).toContain('com.apple.security.device.camera');
    });

    it('writes no NSCameraUsageDescription into the store Info.plist, and keeps it on the mac target', () => {
        expect(config.mac.extendInfo.NSCameraUsageDescription).toMatch(/QR/i);
        // null overrides the inherited text in deepAssign, and electron-builder
        // deletes null keys from the written plist.
        expect(Object.prototype.hasOwnProperty.call(config.mas.extendInfo, 'NSCameraUsageDescription')).toBe(true);
        expect(config.mas.extendInfo.NSCameraUsageDescription).toBeNull();
        const effective = { ...config.mac.extendInfo, ...config.mas.extendInfo };
        expect(effective.NSCameraUsageDescription ?? null).toBeNull();
        expect(effective.ITSAppUsesNonExemptEncryption).toBe(false);
    });
});

describe('Mac App Store renderer swaps the camera flag for its twin', () => {
    it('lists the flag module as a Mac App Store only twin, not a profile surface', () => {
        expect(MAC_APP_STORE_TWINS).toEqual(['core/src/shared/cameraScan.js']);
        // The apple-store profile is shared with iOS, which keeps the camera.
        expect(hiddenSurfacesFor('apple-store')).toEqual(['betting']);
    });

    it('exports the same names from both modules, and the twin is off', () => {
        expect(Object.keys(hiddenCameraScan).sort()).toEqual(Object.keys(realCameraScan).sort());
        expect(realCameraScan.CAMERA_SCAN_ENABLED).toBe(true);
        expect(hiddenCameraScan.CAMERA_SCAN_ENABLED).toBe(false);
        const twin = readFileSync(join(PACKAGES_ROOT, twinPathOf(MAC_APP_STORE_TWINS[0])), 'utf8');
        expect(twin).not.toMatch(/^\s*import\s/m);
    });

    it('swaps the module only when the Mac App Store flag is set', async () => {
        const real = join(PACKAGES_ROOT, MAC_APP_STORE_TWINS[0]);
        const ctx = { resolve: async () => ({ id: real }), error: (message) => { throw new Error(message); } };
        const swapped = await surfaceTwinPlugin('apple-store', { macAppStore: true }).resolveId.call(ctx, '../cameraScan.js', 'x.js', {});
        expect(swapped).toBe(join(PACKAGES_ROOT, twinPathOf(MAC_APP_STORE_TWINS[0])));
        for (const [profile, options] of [['apple-store', undefined], ['apple-store', { macAppStore: false }], ['default', {}], ['store', undefined]]) {
            const kept = await surfaceTwinPlugin(profile, options).resolveId.call(ctx, '../cameraScan.js', 'x.js', {});
            expect(kept).toBeNull();
        }
    });

    it('turns the swap on from XCHAIN_BUILD_MAS in the desktop renderer config', () => {
        const vite = readFileSync(join(desktop, 'vite.config.js'), 'utf8');
        expect(vite).toMatch(/MAC_APP_STORE_RENDERER = process\.env\.XCHAIN_BUILD_MAS === '1'/);
        expect(vite).toMatch(/surfaceBuildPlugins\(RENDERER_PROFILE, \{ macAppStore: MAC_APP_STORE_RENDERER \}\)/);
    });
});

describe('every scan entry point reads the one flag', () => {
    const core = join(here, '..', '..', '..', 'packages', 'core', 'src');
    for (const file of [
        'shared/routes/ImportWallet.jsx',
        'shared/routes/MultisigSigningSession.jsx',
        'shared/routes/PairPartnerWallet.jsx',
        'shared/routes/PsbtSignForm.jsx',
        'shared/routes/ScanRoute.jsx',
        'shared/routes/ContactsList.jsx',
        'shared/walletMenu.js',
        'ui/QrScanner.jsx',
    ]) {
        it(`${file} gates on CAMERA_SCAN_ENABLED`, () => {
            const source = readFileSync(join(core, file), 'utf8');
            expect(source).toMatch(/import \{ CAMERA_SCAN_ENABLED \} from '[./]+(?:shared\/)?cameraScan\.js'/);
            expect(source).toMatch(/CAMERA_SCAN_ENABLED \?|CAMERA_SCAN_ENABLED;|CAMERA_SCAN_ENABLED \?\s/);
        });
    }
});
