// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import appSource from '../../../packages/web/src/App.jsx?raw';
import lockedSource from '../../../packages/core/src/shared/routes/Locked.jsx?raw';
import wipeSource from '../../../packages/core/src/shared/utils/wipeWalletStorage.js?raw';

describe('first-load failure safety', () => {
    it('keeps the duress trip synchronously available and records the failed unlock first', () => {
        expect(lockedSource).toMatch(
            /import \{ tripDuressIfMatch \} from '\.\.\/\.\.\/flows\/duressPassphrase\.js';/,
        );
        expect(lockedSource).not.toContain('loadDuressPassphrase');

        const invalidPassword = lockedSource.slice(
            lockedSource.indexOf('if (isBadPassword)'),
            lockedSource.indexOf('} else {', lockedSource.indexOf('if (isBadPassword)')),
        );
        expect(invalidPassword.indexOf('recordLockoutFailure()')).toBeLessThan(
            invalidPassword.indexOf('tripDuressIfMatch(password)'),
        );
        expect(invalidPassword.indexOf('setError(')).toBeLessThan(
            invalidPassword.indexOf('tripDuressIfMatch(password)'),
        );
    });

    it('loads every deferred wipe dependency before removing vault data', () => {
        const body = wipeSource.slice(wipeSource.indexOf('export async function wipeWalletStorage()'));
        const imports = body.indexOf('await Promise.all([');
        expect(imports).toBeGreaterThan(-1);
        expect(imports).toBeLessThan(body.indexOf('removeItem(VAULT_META_STORAGE_KEY)'));
        expect(imports).toBeLessThan(body.indexOf('await deleteVaultDatabase()'));
        expect(imports).toBeLessThan(body.indexOf('await wipeShellStorage()'));
    });

    it('rechecks held Send links after loading the router and reports a refused chunk', () => {
        const body = appSource.slice(
            appSource.indexOf('const applyUriIntent'),
            appSource.indexOf('// §47 / Cluster L', appSource.indexOf('const applyUriIntent')),
        );
        const loaded = body.indexOf('await loadDeepLinkRoute()');
        const heldChecks = [...body.matchAll(/sendLinksHeldRef\.current/g)].map(({ index }) => index);

        expect(loaded).toBeGreaterThan(-1);
        expect(heldChecks.some((index) => index > loaded)).toBe(true);
        expect(body).toMatch(/catch[^}]*setDeepLinkNotice\(/s);
    });
});
