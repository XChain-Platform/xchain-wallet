// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, test, vi } from 'vitest';

beforeEach(() => {
    vi.resetModules();
});

describe('retry import integrity registry', () => {
    test('retries a failed locale through the registry loader', async () => {
        const i18n = await import('../../packages/core/src/i18n/index.js');
        const dictionary = { 'common.back': 'Pinned loader copy' };
        const loader = vi.fn()
            .mockRejectedValueOnce(new TypeError('chunk unavailable'))
            .mockResolvedValueOnce(dictionary);
        i18n.__setLazyLocaleLoadersForTests({
            './locales/guard-retry/index.js': loader,
        });
        vi.spyOn(console, 'warn').mockImplementation(() => {});

        expect(await i18n.setLocale('guard-retry')).toBe('en');
        expect(await i18n.setLocale('guard-retry')).toBe('guard-retry');
        expect(i18n.t('common.back')).toBe('Pinned loader copy');
        expect(loader).toHaveBeenCalledTimes(2);
    });
});
