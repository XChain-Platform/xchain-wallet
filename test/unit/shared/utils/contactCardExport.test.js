// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { exportContactCard } from '../../../../packages/core/src/shared/utils/contactCardExport.js';

const contact = {
    name: 'Ada',
    entries: [{ chain: 'bitcoin', address: 'bc1qexample', label: 'Main' }],
};

function pluginEnv(saveCard) {
    return {
        Capacitor: {
            isNativePlatform: () => true,
            Plugins: { XChainContacts: { saveCard } },
        },
    };
}

describe('contact card export', () => {
    it('exports crypto addresses through the native contacts plugin by default', async () => {
        const saveCard = vi.fn().mockResolvedValue({ saved: true });

        await expect(exportContactCard(contact, { env: pluginEnv(saveCard) })).resolves.toBe(true);
        expect(saveCard).toHaveBeenCalledWith({
            fileName: 'Ada.vcf',
            text: expect.stringContaining('X-XCHAIN-ADDRESS'),
        });
    });

    it('omits crypto addresses and returns a false plugin result', async () => {
        const saveCard = vi.fn().mockResolvedValue({ saved: false });

        await expect(exportContactCard(contact, {
            includeCryptoAddresses: false,
            env: pluginEnv(saveCard),
        })).resolves.toBe(false);
        const { text } = saveCard.mock.calls[0][0];
        expect(text).toContain('FN:Ada');
        expect(text).not.toContain('X-XCHAIN-ADDRESS');
    });

    it('downloads the contact card in a browser', async () => {
        const anchor = { click: vi.fn(), remove: vi.fn() };
        const env = {
            Blob,
            URL: {
                createObjectURL: vi.fn(() => 'blob:contact-card'),
                revokeObjectURL: vi.fn(),
            },
            document: {
                createElement: vi.fn(() => anchor),
                body: { appendChild: vi.fn() },
            },
            setTimeout: vi.fn((callback) => callback()),
        };

        await expect(exportContactCard(contact, { env })).resolves.toBe(true);
        expect(anchor.download).toBe('Ada.vcf');
        expect(anchor.click).toHaveBeenCalledOnce();
    });
});
