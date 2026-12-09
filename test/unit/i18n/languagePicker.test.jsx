// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import { LanguagePage } from '../../../packages/core/src/shared/components/settings/AppearancePages.jsx';
import { getSettings, updateSettings } from '../../../packages/core/src/flows/settings.js';
import { InMemoryBackend, Vault } from '../../../packages/core/src/storage/index.js';
import {
    __setLazyLocaleLoadersForTests,
    availableLocales,
    getLocale,
    setLocale,
} from '../../../packages/core/src/i18n/index.js';
import { DICTIONARIES } from '../../../packages/core/src/i18n/store.js';

const LOCALES_DIR = join(process.cwd(), 'packages/core/src/i18n/locales');
const LISTED_LANGUAGES = [
    ['en', 'English'],
    ['es', 'Español'],
    ['zh-CN', '简体中文'],
    ['ja', '日本語'],
    ['ko', '한국어'],
    ['ru', 'Русский'],
    ['pt-BR', 'Português (Brasil)'],
    ['ar', 'العربية'],
];

const localeDirectories = readdirSync(LOCALES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(`${LOCALES_DIR}/${entry.name}/index.js`))
    .map((entry) => entry.name)
    .sort();
const loadedDictionaries = new Map();

beforeAll(async () => {
    for (const locale of localeDirectories) {
        await setLocale(locale);
        loadedDictionaries.set(locale, Object.keys(DICTIONARIES[locale] || {}).length);
    }
    await setLocale('en');

    const missingListedLocales = LISTED_LANGUAGES
        .map(([locale]) => locale)
        .filter((locale) => !localeDirectories.includes(locale));
    __setLazyLocaleLoadersForTests(Object.fromEntries(missingListedLocales.map((locale) => [
        `./locales/${locale}/index.js`,
        async () => ({ [`languagePicker.stub.${locale}`]: locale }),
    ])));
});

afterAll(async () => {
    await setLocale('en');
});

function renderLanguagePage(messaging) {
    return render(
        <MessagingContext.Provider value={{ shell: 'web', messaging }}>
            <LanguagePage onBack={() => {}} />
        </MessagingContext.Provider>,
    );
}

function messagingFor(vault) {
    return {
        getSettings: () => getSettings(vault),
        updateSettings: (patch) => updateSettings(vault, patch),
    };
}

describe('Language page locale registry', () => {
    it('discovers every locale directory and loads its non-empty dictionary through the production registry', () => {
        expect(localeDirectories.length).toBeGreaterThan(0);
        for (const locale of localeDirectories) {
            expect(availableLocales()).toContain(locale);
            expect(loadedDictionaries.get(locale), locale).toBeGreaterThan(0);
        }
    });

    it('lists the launch languages by their own names and hides pseudo-RTL outside Developer Mode', async () => {
        const settings = { language: 'en', developerMode: false };
        const messaging = {
            getSettings: async () => settings,
            updateSettings: async (patch) => ({ ...settings, ...patch }),
        };
        renderLanguagePage(messaging);
        const list = await screen.findByRole('list', { name: 'Languages' });
        for (const [, name] of LISTED_LANGUAGES) {
            expect(within(list).getByText(name)).toBeTruthy();
        }
        expect(within(list).queryByText('pseudo-rtl')).toBeNull();
    });

    it('persists an Arabic row click through a real vault save and reload', async () => {
        const backend = new InMemoryBackend();
        const masterKey = new Uint8Array(32).fill(35);
        const vault = new Vault({ backend, masterKey: masterKey.slice() });
        await vault.open();

        const first = renderLanguagePage(messagingFor(vault));
        const list = await screen.findByRole('list', { name: 'Languages' });
        fireEvent.click(within(list).getByRole('button', { name: /^العربية/ }));

        await waitFor(async () => {
            expect((await getSettings(vault)).language).toBe('ar');
        });
        expect(getLocale()).toBe('ar');
        expect(document.documentElement).toHaveAttribute('lang', 'ar');
        expect(document.documentElement).toHaveAttribute('dir', 'rtl');

        first.unmount();
        await vault.close();
        await setLocale('en');

        const reloadedVault = new Vault({ backend, masterKey: masterKey.slice() });
        await reloadedVault.open();
        renderLanguagePage(messagingFor(reloadedVault));
        const reloadedList = await screen.findByRole('list', { name: 'Languages' });
        await waitFor(() => {
            expect(within(reloadedList).getByRole('button', { name: /^العربية/ }))
                .toHaveAttribute('aria-current', 'true');
        });
        expect((await getSettings(reloadedVault)).language).toBe('ar');
        await reloadedVault.close();
    });
});
