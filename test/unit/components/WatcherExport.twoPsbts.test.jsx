// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The Two PSBTs hand-off exports one phase at a time, so the Commit / Reveal
// switch must drive Save File, the QR and the copy action together.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

const qrInputs = vi.hoisted(() => []);
const copied = vi.hoisted(() => []);

vi.mock('../../../packages/core/src/uri/psbtQr.js', async (importOriginal) => {
    const real = await importOriginal();
    return {
        ...real,
        encodeXcwChunks: (input) => {
            qrInputs.push(input);
            return real.encodeXcwChunks(input);
        },
    };
});

vi.mock('../../../packages/core/src/shared/clipboard.js', async (importOriginal) => {
    const real = await importOriginal();
    return {
        ...real,
        copyText: async (value) => {
            copied.push(value);
            return { ok: true };
        },
    };
});

const { WatcherExport } = await import('../../../packages/core/src/shared/components/WatcherExport.jsx');
const { MessagingProvider } = await import('../../../packages/core/src/shared/MessagingProvider.jsx');
const { encodeWatcherBundle } = await import('../../../packages/core/src/flows/watcherPsbtBundle.js');

const COMMIT_HEX = 'c0'.repeat(24);
const REVEAL_HEX = 'e1'.repeat(24);

const BUNDLE = {
    chainId: 'bitcoin-mainnet',
    carrier: 'P2WSH',
    commitPsbtHex: COMMIT_HEX,
    commitTxid: 'ab'.repeat(32),
    revealPsbtHex: REVEAL_HEX,
    commitFeeSats: 1240,
    revealFeeSats: 1860,
    carrierOutputSats: 5464,
    carrierScripts: ['0020abcd'],
    recovery: {},
};

let saved;
let urlStatics;

beforeEach(() => {
    qrInputs.length = 0;
    copied.length = 0;
    saved = [];
    let pendingBlob = null;
    urlStatics = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = (blob) => { pendingBlob = blob; return 'blob:watcher-export'; };
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
        saved.push({ name: this.download, blob: pendingBlob });
    });
});

afterEach(() => {
    cleanup();
    URL.createObjectURL = urlStatics.create;
    URL.revokeObjectURL = urlStatics.revoke;
    vi.restoreAllMocks();
});

function renderExport() {
    return render(
        <MessagingProvider shell="web" messaging={{
            getSettings: vi.fn().mockResolvedValue({ fiatCurrency: 'USD', privacy: { priceDataEnabled: false } }),
        }}>
            <WatcherExport result={{ chainId: 'bitcoin-mainnet', fromAddress: 'bc1qwatcherexample', bundle: BUNDLE }} />
        </MessagingProvider>,
    );
}

function handoffTrigger() {
    return screen.queryAllByRole('button', { name: /Hand-off format/ })
        .find((b) => b.getAttribute('aria-haspopup') === 'listbox');
}

function pickHandoff(label) {
    if (!handoffTrigger()) {
        fireEvent.click(screen.getByRole('button', { name: /^Advanced\b/ }));
    }
    fireEvent.click(handoffTrigger());
    fireEvent.click(screen.getByRole('option', { name: new RegExp(label) }));
}

async function saveFile() {
    fireEvent.click(screen.getByRole('button', { name: 'Save File' }));
    const last = saved[saved.length - 1];
    const text = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsText(last.blob);
    });
    return { name: last.name, text };
}

function lastQrInput() {
    const input = qrInputs[qrInputs.length - 1];
    return typeof input === 'string' ? input : new TextDecoder().decode(input);
}

async function copyFromBundleSection() {
    const section = screen.getByRole('button', { name: /^Bundle\b/ }).closest('section');
    const copy = within(section).getAllByRole('button').find((b) => /^Copy\b/.test(b.textContent || ''));
    await act(async () => { fireEvent.click(copy); });
    return copied[copied.length - 1];
}

describe('WatcherExport Two PSBTs hand-off', () => {
    it('shows no phase switch in One bundle mode and exports the whole bundle', async () => {
        renderExport();
        expect(screen.queryByRole('tablist')).toBe(null);
        const file = await saveFile();
        expect(file.name).toBe('xchain-watcher-bundle.xcw');
        expect(file.text).toBe(encodeWatcherBundle(BUNDLE));
        expect(lastQrInput()).toBe(encodeWatcherBundle(BUNDLE));
        expect(screen.getByRole('button', { name: 'Copy Bundle' })).toBeTruthy();
        expect(await copyFromBundleSection()).toBe(encodeWatcherBundle(BUNDLE));
    });

    it('starts on Commit and exports the commit PSBT', async () => {
        renderExport();
        pickHandoff('Two PSBTs');
        const tabs = screen.getByRole('tablist');
        expect(within(tabs).getByRole('tab', { name: 'Commit' })).toHaveAttribute('aria-selected', 'true');
        const file = await saveFile();
        expect(file.name).toBe('xchain-commit.psbt');
        expect(file.text).toBe(COMMIT_HEX);
        expect(lastQrInput()).toBe(COMMIT_HEX);
        expect(await copyFromBundleSection()).toBe(COMMIT_HEX);
    });

    it('exports the reveal PSBT once Reveal is selected', async () => {
        renderExport();
        pickHandoff('Two PSBTs');
        fireEvent.click(screen.getByRole('tab', { name: 'Reveal' }));
        expect(screen.getByRole('tab', { name: 'Reveal' })).toHaveAttribute('aria-selected', 'true');
        const file = await saveFile();
        expect(file.name).toBe('xchain-reveal.psbt');
        expect(file.text).toBe(REVEAL_HEX);
        expect(lastQrInput()).toBe(REVEAL_HEX);
        expect(await copyFromBundleSection()).toBe(REVEAL_HEX);
    });

    it('resets to Commit when the hand-off format changes', async () => {
        renderExport();
        pickHandoff('Two PSBTs');
        fireEvent.click(screen.getByRole('tab', { name: 'Reveal' }));
        pickHandoff('One bundle');
        expect(screen.queryByRole('tablist')).toBe(null);
        expect((await saveFile()).name).toBe('xchain-watcher-bundle.xcw');
        pickHandoff('Two PSBTs');
        expect(screen.getByRole('tab', { name: 'Commit' })).toHaveAttribute('aria-selected', 'true');
        const file = await saveFile();
        expect(file.name).toBe('xchain-commit.psbt');
        expect(file.text).toBe(COMMIT_HEX);
    });
});
