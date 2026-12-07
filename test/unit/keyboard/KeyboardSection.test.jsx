// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Settings → Keyboard rebinding UI (§34.1): capture flow, conflict refusal,
// persistence via messaging.updateSettings, and reset.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, screen, waitFor, act, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { KeyboardSection } from '../../../packages/core/src/shared/components/settings/KeyboardSection.jsx';
import { updateSettings } from '../../../packages/core/src/flows/settings.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';

afterEach(() => cleanup());

function makeMessaging(initialBindings = {}, updateError = null) {
    let settings = { keyboard: { bindings: { ...initialBindings } } };
    return {
        getSettings: vi.fn(() => Promise.resolve(settings)),
        updateSettings: vi.fn((patch) => {
            if (updateError) return Promise.reject(updateError);
            settings = { ...settings, ...patch };
            return Promise.resolve(settings);
        }),
        _get: () => settings,
    };
}

async function setup(initialBindings, updateError, hasDexSurface) {
    const messaging = makeMessaging(initialBindings, updateError);
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <KeyboardSection hasDexSurface={hasDexSurface} />
        </MessagingProvider>,
    );
    await waitFor(() => expect(screen.getByText('Lock wallet')).toBeTruthy());
    return messaging;
}

// The capture listener is on window with capture=true.
const press = (init) => act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
});

describe('KeyboardSection', () => {
    it('lists rebindable rows with Rebind buttons and fixed context rows without', () => {
        return setup().then(() => {
            expect(screen.getByText(
                'Select Rebind, then press the new key combination. Screen-specific shortcuts are fixed and only work on their screen.',
            )).toBeTruthy();
            expect(screen.queryByText(/Click Rebind/)).toBeNull();
            expect(screen.getByText('Export history')).toBeTruthy();
            expect(screen.getByText('? / Ctrl+/')).toBeTruthy();
            // Display's options live on the Appearance page now.
            expect(screen.getByText('Requires “Show pin button on rows” in Appearance.')).toBeTruthy();
            expect(screen.getByText('Requires “Show hide button on rows” in Appearance.')).toBeTruthy();
            const rebinds = screen.getAllByRole('button', { name: 'Rebind' });
            // General (5, incl. palette) + Go to (6) are rebindable; the six
            // context shortcuts are not.
            expect(rebinds).toHaveLength(11);
        });
    });

    it('doesn\'t list the DEX shortcut when that surface is unavailable', async () => {
        await setup({}, null, false);
        expect(screen.queryByText('Go to DEX')).toBeNull();
        expect(screen.getByText('Go to balances')).toBeTruthy();
        expect(screen.getAllByRole('button', { name: 'Rebind' })).toHaveLength(10);
    });

    it('uses compact standard-height rows with aligned key and Rebind columns', async () => {
        await setup({ lock: 'mod+j' });

        const lockRow = screen.getByText('Lock wallet').closest('div');
        const exportRow = screen.getByText('Export history').closest('div');
        for (const row of [lockRow, exportRow]) {
            expect(row.style.boxSizing).toBe('border-box');
            expect(row.style.minHeight).toBe('var(--xc-control-h-lg)');
            expect(row.style.paddingBlock).toBe('var(--xc-space-1)');
            expect(row.querySelector('kbd').style.minWidth).toBe('7rem');
        }

        const lockActions = lockRow.lastElementChild;
        expect(lockActions.style.justifyContent).toBe('flex-end');
        expect(lockActions.lastElementChild).toBe(within(lockRow).getByRole('button', { name: 'Rebind' }));
    });

    it('captures a new combo and persists it', async () => {
        const messaging = await setup();
        const lockRow = screen.getByText('Lock wallet').closest('div');
        fireEvent.click(lockRow.querySelector('button'));
        press({ key: 'j', ctrlKey: true });
        await waitFor(() => expect(messaging.updateSettings).toHaveBeenCalledWith({
            keyboard: { bindings: { lock: 'mod+j' } },
        }));
    });

    it('refuses a conflicting binding', async () => {
        const messaging = await setup();
        const lockRow = screen.getByText('Lock wallet').closest('div');
        fireEvent.click(lockRow.querySelector('button'));
        press({ key: 'k', ctrlKey: true }); // taken by the wallet menu
        await waitFor(() => expect(screen.getByText(/already used by "Open the wallet menu"/)).toBeTruthy());
        expect(messaging.updateSettings).not.toHaveBeenCalled();
    });

    it.each([
        ['Ctrl+W', { key: 'w', ctrlKey: true }],
        ['Ctrl+T', { key: 't', ctrlKey: true }],
        ['Ctrl+N', { key: 'n', ctrlKey: true }],
        ['Ctrl+Q', { key: 'q', ctrlKey: true }],
        ['Ctrl+R', { key: 'r', ctrlKey: true }],
        ['Ctrl+L', { key: 'l', ctrlKey: true }],
        ['Ctrl+,', { key: ',', ctrlKey: true }],
        ['Ctrl+Shift+T', { key: 'T', ctrlKey: true, shiftKey: true }],
        ['Ctrl+Shift+N', { key: 'N', ctrlKey: true, shiftKey: true }],
        ['F5', { key: 'F5' }],
    ])('refuses to rebind to %s, which the browser keeps', async (label, init) => {
        const messaging = await setup();
        const lockRow = screen.getByText('Lock wallet').closest('div');
        fireEvent.click(lockRow.querySelector('button'));
        press(init);
        await waitFor(() => expect(screen.getByText(`${label} is already used by the browser or the system.`)).toBeTruthy());
        expect(messaging.updateSettings).not.toHaveBeenCalled();
    });

    it('resets an override back to the default', async () => {
        const messaging = await setup({ lock: 'mod+j' });
        const lockRow = await waitFor(() => screen.getByText('Lock wallet').closest('div'));
        const reset = screen.getByRole('button', { name: 'Reset' });
        fireEvent.click(reset);
        await waitFor(() => expect(messaging.updateSettings).toHaveBeenCalledWith({
            keyboard: { bindings: {} },
        }));
        expect(lockRow).toBeTruthy();
    });

    it('removes an override when capture returns to the built-in binding', async () => {
        const messaging = await setup({ 'command-palette': 'mod+j' });
        const row = screen.getByText('Open the wallet menu').closest('div');
        fireEvent.click(within(row).getByRole('button', { name: 'Rebind' }));
        press({ key: 'k', ctrlKey: true });
        await waitFor(() => expect(messaging.updateSettings).toHaveBeenCalledWith({
            keyboard: { bindings: {} },
        }));
    });

    it('resets every override in one persisted update', async () => {
        const messaging = await setup({ lock: 'mod+j', settings: 'mod+.' });
        fireEvent.click(screen.getByRole('button', { name: 'Reset All Shortcuts' }));
        await waitFor(() => expect(messaging.updateSettings).toHaveBeenCalledWith({
            keyboard: { bindings: {} },
        }));
        expect(await screen.findByText('All shortcuts reset to defaults.')).toBeTruthy();
    });

    it('hides a developer save error behind shortcut copy', async () => {
        await setup({}, new Error('updateSettings: invalid settings: keyboard.bindings'));
        fireEvent.click(screen.getByText('Lock wallet').closest('div').querySelector('button'));
        press({ key: 'j', ctrlKey: true });

        expect(await screen.findByText('Couldn\'t save this shortcut. Try again.')).toBeTruthy();
        expect(document.body).not.toHaveTextContent(/updateSettings|keyboard.bindings/);
    });

    it('uses reset-specific copy when resetting one shortcut fails', async () => {
        await setup({ lock: 'mod+j' }, new Error('updateSettings: patch must be an object'));
        fireEvent.click(screen.getByRole('button', { name: 'Reset' }));

        expect(await screen.findByText('Couldn\'t reset this shortcut. Try again.')).toBeTruthy();
        expect(document.body).not.toHaveTextContent(/updateSettings|patch must be/);
    });

    it('uses reset-all copy when resetting every shortcut fails', async () => {
        await setup({ lock: 'mod+j' }, new Error('updateSettings: patch must be an object'));
        fireEvent.click(screen.getByRole('button', { name: 'Reset All Shortcuts' }));

        expect(await screen.findByText('Couldn\'t reset shortcuts. Try again.')).toBeTruthy();
        expect(document.body).not.toHaveTextContent(/updateSettings|patch must be/);
    });
});

describe('Settings reset boundaries', () => {
    function settingsVault(initial) {
        let stored = initial;
        return {
            read: () => stored,
            settings: {
                get: vi.fn(async () => stored),
                put: vi.fn(async (next) => { stored = next; }),
            },
            wallets: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
            contacts: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
        };
    }

    it('replaces reset maps while leaving wallets, contacts, and other settings untouched', async () => {
        const vault = settingsVault({
            ...createDefaultSettings(),
            theme: 'dark',
            keyboard: { bindings: { lock: 'mod+j', settings: 'mod+.' } },
            pinnedTokensByWallet: {
                'wallet-a': ['bitcoin-mainnet:BTC'],
                'wallet-b': ['litecoin-mainnet:LTC'],
            },
        });

        await updateSettings(vault, { keyboard: { bindings: { settings: 'mod+.' } } });
        await updateSettings(vault, { pinnedTokensByWallet: {} });

        const stored = vault.read();
        expect(stored.keyboard.bindings).toEqual({ settings: 'mod+.' });
        expect(stored.pinnedTokensByWallet).toEqual({});
        expect(stored.theme).toBe('dark');
        expect(vault.wallets.get).not.toHaveBeenCalled();
        expect(vault.wallets.put).not.toHaveBeenCalled();
        expect(vault.wallets.delete).not.toHaveBeenCalled();
        expect(vault.contacts.get).not.toHaveBeenCalled();
        expect(vault.contacts.put).not.toHaveBeenCalled();
        expect(vault.contacts.delete).not.toHaveBeenCalled();
    });

    it('keeps every setting when the whole patch is empty', async () => {
        const vault = settingsVault({ ...createDefaultSettings(), theme: 'dark' });

        await updateSettings(vault, {});

        expect(vault.read().theme).toBe('dark');
    });
});
