// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DisplayPrefsGate } from '../../../packages/core/src/shared/DisplayPrefsGate.jsx';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import { ToastHost } from '../../../packages/core/src/shared/components/ToastHost.jsx';
import {
    ResetDisplayPage,
    ThemePage,
} from '../../../packages/core/src/shared/components/settings/AppearancePages.jsx';
import {
    applyTheme,
    loadStandardTheme,
    resetTheme,
    themeForSettings,
} from '../../../packages/core/src/theme/applyTheme.js';
import { getSettings, updateSettings } from '../../../packages/core/src/flows/settings.js';
import {
    createDefaultSettings,
    inflateSettings,
    validateSettings,
} from '../../../packages/core/src/schemas/settings.js';

function messagingHarness(initial = createDefaultSettings()) {
    let stored = structuredClone(initial);
    const vault = {
        settings: {
            get: vi.fn(async () => structuredClone(stored)),
            put: vi.fn(async (next) => { stored = structuredClone(next); }),
        },
    };
    const messaging = {
        getSettings: vi.fn(() => getSettings(vault)),
        updateSettings: vi.fn((patch) => updateSettings(vault, patch)),
    };
    return { messaging, read: () => getSettings(vault) };
}

function renderWithSettings(messaging, child) {
    return render(
        <MessagingContext.Provider value={{ shell: 'web', messaging }}>
            <ToastHost>
                <DisplayPrefsGate />
                {child}
            </ToastHost>
        </MessagingContext.Provider>,
    );
}

afterEach(() => {
    cleanup();
    resetTheme();
});

describe('wallet color themes', () => {
    it('picks Midnight, applies its tokens, and keeps the choice after a reload', async () => {
        const harness = messagingHarness();
        const view = renderWithSettings(harness.messaging, <ThemePage />);
        const colors = await screen.findByRole('list', { name: 'Color themes' });

        fireEvent.click(within(colors).getByRole('button', { name: 'Midnight' }));

        await waitFor(() => expect(document.documentElement.style.getPropertyValue('--xc-bg')).toBe('#F4F1FF'));
        await waitFor(() => expect(harness.messaging.updateSettings).toHaveBeenCalledWith({ colorTheme: 'midnight' }));
        expect((await harness.read()).colorTheme).toBe('midnight');

        view.unmount();
        renderWithSettings(harness.messaging, <ThemePage />);
        const reloaded = await screen.findByRole('list', { name: 'Color themes' });
        await waitFor(() => expect(within(reloaded).getByRole('button', { name: 'Midnight' }).getAttribute('aria-current')).toBe('true'));
        expect(document.documentElement.style.getPropertyValue('--xc-bg')).toBe('#F4F1FF');
    });

    it('refuses an imported theme containing a url value and reports every validation reason', async () => {
        const harness = messagingHarness();
        renderWithSettings(harness.messaging, <ThemePage />);
        const unsafe = structuredClone(await loadStandardTheme('midnight'));
        unsafe.id = 'unsafe';
        unsafe.name = 'Unsafe';
        unsafe.modes.light.tokens['--xc-bg'] = 'url(https://example.test/image.png)';
        await screen.findByRole('list', { name: 'Themes' });

        fireEvent.change(screen.getByLabelText('Theme file'), {
            target: { files: [{ text: vi.fn(async () => JSON.stringify(unsafe)) }] },
        });

        expect(await screen.findByText(/value must be a supported color literal/)).toBeTruthy();
        expect(harness.messaging.updateSettings).not.toHaveBeenCalled();
    });

    it('Reset restores the default palette and removes imported themes', async () => {
        const imported = structuredClone(await loadStandardTheme('midnight'));
        imported.id = 'my-midnight';
        imported.name = 'My Midnight';
        const initial = createDefaultSettings();
        initial.colorTheme = imported.id;
        initial.importedThemes = [imported];
        const harness = messagingHarness(initial);
        renderWithSettings(harness.messaging, <ResetDisplayPage />);

        await waitFor(() => expect(document.documentElement.style.getPropertyValue('--xc-bg')).toBe('#F4F1FF'));
        fireEvent.click(await screen.findByRole('button', { name: 'Reset Display Settings' }));

        await waitFor(async () => {
            const loaded = await harness.read();
            expect(loaded.colorTheme).toBe('xchain');
            expect(loaded.importedThemes).toEqual([]);
        });
        await waitFor(() => expect(document.documentElement.style.getPropertyValue('--xc-bg')).toBe('#FFFFFF'));
    });

    it('removes an imported theme and returns an active removed choice to XChain', async () => {
        const imported = structuredClone(await loadStandardTheme('paper'));
        imported.id = 'my-paper';
        imported.name = 'My Paper';
        const initial = createDefaultSettings();
        initial.colorTheme = imported.id;
        initial.importedThemes = [imported];
        const harness = messagingHarness(initial);
        renderWithSettings(harness.messaging, <ThemePage />);
        const colors = await screen.findByRole('list', { name: 'Color themes' });

        fireEvent.click(within(colors).getByRole('button', { name: 'Delete My Paper' }));

        await waitFor(async () => {
            const loaded = await harness.read();
            expect(loaded.colorTheme).toBe('xchain');
            expect(loaded.importedThemes).toEqual([]);
        });
        await waitFor(() => expect(within(colors).queryByRole('button', { name: 'My Paper' })).toBeNull());
    });

    it('removes all inline theme tokens on reset', async () => {
        expect(applyTheme(await loadStandardTheme('midnight'), 'dark')).toEqual({ ok: true, errors: [] });
        expect(document.documentElement.style.getPropertyValue('--xc-bg')).toBe('#080B18');
        resetTheme();
        expect(document.documentElement.style.getPropertyValue('--xc-bg')).toBe('');
        expect(document.documentElement.style.getPropertyValue('--xc-accent-primary')).toBe('');
    });

    it('loads a hand-written pre-theme version-5 record with the default color theme', async () => {
        const storedBeforeColorThemes = { schemaVersion: 5 };
        const loaded = inflateSettings(storedBeforeColorThemes);

        expect(validateSettings(loaded)).toEqual({ ok: true, errors: [] });
        expect(loaded.colorTheme).toBe('xchain');
        expect(loaded.importedThemes).toEqual([]);
        const theme = await themeForSettings(loaded);
        expect(theme.id).toBe('xchain');
        expect(applyTheme(theme, loaded.theme)).toEqual({ ok: true, errors: [] });
        expect(document.documentElement.style.getPropertyValue('--xc-bg')).toBe('#FFFFFF');
    });
});
