// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Loading Simplified Chinese leaves the English text alone, so a switch back
// to English, and another language's English fallback, stay English.

import { afterEach, expect, it } from 'vitest';
import { setLocale, t } from '../../../packages/core/src/i18n/index.js';
import { DICTIONARIES } from '../../../packages/core/src/i18n/store.js';
import '../../../packages/core/src/i18n/locales/en/receive.js';
import '../../../packages/core/src/i18n/locales/en/send.js';

afterEach(() => setLocale('en'));

it('keeps English after Simplified Chinese has loaded', async () => {
    const before = { ...DICTIONARIES.en };
    await setLocale('zh-CN');
    expect(t('locked.unlockWallet')).toMatch(/[\u4e00-\u9fff]/);
    await setLocale('en');
    expect(t('locked.unlockWallet')).toBe(before['locked.unlockWallet']);
    const changed = Object.keys(before).filter((key) => DICTIONARIES.en[key] !== before[key]);
    expect(changed).toEqual([]);
});
