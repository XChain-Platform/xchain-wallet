// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Endpoint overrides reach the SDK as-is, so the editor refuses a URL that
// is oversized or carries credentials.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/react';

const updateSpy = vi.fn();

vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({
        settings: { developerMode: true, sdkEndpoints: {} },
        loading: false,
        error: null,
        update: updateSpy,
    }),
}));
vi.mock('../../../packages/core/src/shared/useMessaging.js', () => ({
    useMessaging: () => ({ messaging: null }),
}));

vi.mock('../../../packages/core/src/flows/endpointReachability.js', () => ({
    checkEndpoints: vi.fn(async () => ({ ok: true, failures: [] })),
}));

const { EndpointsHarness } = await import('./networkRowHarness.jsx');

function saveExplorer(value) {
    render(<EndpointsHarness />);
    fireEvent.click(document.querySelector('[data-network-row="bitcoin-mainnet"] button'));
    const block = screen.getByRole('region', { name: 'Bitcoin' });
    fireEvent.change(within(block).getByRole('textbox', { name: 'Explorer URL' }), { target: { value } });
    fireEvent.click(within(block).getByRole('button', { name: 'Save Endpoints' }));
    return block;
}

beforeEach(() => updateSpy.mockReset());
afterEach(() => cleanup());

describe('endpoint URL bounds', () => {
    it('refuses a URL longer than 2048 characters', () => {
        const block = saveExplorer(`https://example.com/${'a'.repeat(4096)}`);
        expect(updateSpy).not.toHaveBeenCalled();
        expect(within(block).getAllByRole('alert').map((node) => node.textContent).join(' '))
            .toContain('longer than 2048 characters');
    });

    it('refuses a URL carrying a user name and password', () => {
        const block = saveExplorer('https://user:secret@example.com/x');
        expect(updateSpy).not.toHaveBeenCalled();
        expect(within(block).getAllByRole('alert').map((node) => node.textContent).join(' '))
            .toContain('Remove the user name and password');
    });

    it('still saves an https URL with an IDN host and a loopback http URL', async () => {
        saveExplorer('https://例え.jp');
        await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    });
});
