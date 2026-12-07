// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { afterEach, describe, expect, it } from 'vitest';
import {
    BOOT_CSP_SETTINGS_KEY,
    appendBootCsp,
    saveBootCspSettings,
} from '../../../packages/web/src/bootCsp.js';

const FIXED_SOURCES = [
    "'self'",
    'https://explorer.xchain.io',
    'https://encoder.xchain.io',
    'https://hub.xchain.io',
    'https://api.coingecko.com',
    'https://ipfs.io',
    'https://arweave.net',
    'https://downloads.xchain.io',
    'http://localhost:18080',
    'http://localhost:3023',
    'http://localhost:10000',
    'http://localhost:3123',
    'http://localhost:3223',
    'http://localhost:3005',
    'wss://explorer.xchain.io',
    'ws://localhost:18080',
];

afterEach(() => {
    document.head.querySelectorAll('[data-xchain-boot-csp]').forEach((meta) => meta.remove());
});

describe('boot CSP', () => {
    it('lists exactly the fixed sources plus saved custom origins', () => {
        const saved = {
            sdkEndpoints: {
                bitcoin: {
                    custom: true,
                    explorerUrl: 'wss://socket.custom.example/explorer/path',
                    encoderUrl: 'https://custom.example/encoder',
                    hubUrl: 'https://hub.custom.example/api',
                },
                litecoin: {
                    custom: false,
                    explorerUrl: 'https://ignored.example',
                },
            },
        };
        const storage = {
            getItem: (key) => key === BOOT_CSP_SETTINGS_KEY ? JSON.stringify(saved) : null,
        };

        const meta = appendBootCsp({ documentRef: document, storage });

        expect(meta.httpEquiv).toBe('Content-Security-Policy');
        expect(meta.content).toBe(`connect-src ${[
            ...FIXED_SOURCES,
            'wss://socket.custom.example',
            'https://custom.example',
            'https://hub.custom.example',
        ].join(' ')}`);
        expect(meta.content.split(';')).toHaveLength(1);
        expect(meta.content).not.toContain('ignored.example');
        expect(meta.content).not.toContain('/explorer/path');
        expect(meta.content.split(/\s+/)).not.toContain('wss:');
    });

    it('falls back to only the fixed sources when saved settings are unreadable', () => {
        const storage = { getItem: () => { throw new Error('storage denied'); } };

        const meta = appendBootCsp({ documentRef: document, storage });

        expect(meta.content).toBe(`connect-src ${FIXED_SOURCES.join(' ')}`);
    });

    it('persists only the endpoint projection needed at boot', () => {
        const writes = new Map();
        const stored = saveBootCspSettings({
            language: 'fr',
            sdkEndpoints: { bitcoin: { custom: true, explorerUrl: 'https://custom.example' } },
        }, {
            setItem: (key, value) => writes.set(key, value),
        });

        expect(stored).toBe(true);
        expect(JSON.parse(writes.get(BOOT_CSP_SETTINGS_KEY))).toEqual({
            sdkEndpoints: {
                bitcoin: { custom: true, explorerUrl: 'https://custom.example' },
            },
        });
    });
});
