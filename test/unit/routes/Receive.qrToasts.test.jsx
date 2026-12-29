// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Receive's Copy QR and Share QR toasts speak plain words. What the
// Clipboard and Web Share APIs throw ("Failed to execute 'write' on
// 'Clipboard': Document is not focused.") is developer text, so it goes to
// the log and the toast says what failed in the user's terms.

import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { userEvent } from '../../helpers/userEvent.js';

const showToast = vi.fn();
const { qrToDataURL } = vi.hoisted(() => ({
    qrToDataURL: vi.fn(async () => 'data:image/png;base64,iVBORw0KGgo='),
}));

vi.mock('../../../packages/core/src/shared/components/ToastHost.jsx', () => ({
    useToast: () => ({ showToast, dismissToast: () => {}, clearToasts: () => {} }),
}));

vi.mock('../../../packages/core/src/shared/hooks/useFiatRate.js', async (importOriginal) => ({
    ...(await importOriginal()),
    useFiatRate: () => ({ rate: 50000, chainCoin: 'bitcoin', fiatCurrency: 'USD' }),
}));

// jsdom has no canvas, so the real encoder cannot draw the QR; a fixed PNG
// data URL lets the Copy and Share buttons enable.
vi.mock('qrcode', () => ({
    default: { toDataURL: qrToDataURL },
}));

const { Receive, qrPixelSizeFor } = await import('../../../packages/core/src/shared/routes/Receive.jsx');

const REGTEST_SETTINGS = {
    schemaVersion: 1,
    activeNetwork: 'regtest',
    fees: { 'bitcoin-regtest': { strategy: 'normal' } },
};
const ADDRESS = {
    id: 'a1',
    address: 'bcrt1qexample',
    addressType: 'p2wpkh',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    label: 'Daily deposits',
};
const MOBILE_ADDRESS = 'bcrt1pqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
const BROWSER_TEXT = "Failed to execute 'write' on 'Clipboard': Document isn't focused.";
const PHONE_QR_CARD_PX = 14 * 16;
const PHONE_QR_SURFACE_PX = PHONE_QR_CARD_PX - 2 * 8 - 2;
const receiveCss = readFileSync(
    'packages/core/src/shared/routes/Receive.module.css',
    'utf8',
);

function precedes(first, second) {
    return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function renderReceive(overrides = {}, props = {}) {
    const messaging = {
        getSettings: async () => REGTEST_SETTINGS,
        getAddressesByChain: async () => ({ 'bitcoin-regtest': [ADDRESS] }),
        getNewestAddress: async () => ADDRESS,
        ...overrides,
    };
    return render(
        <MessagingProvider shell="web" messaging={messaging}>
            <Receive walletId="w1" accountId="acct-1" {...props} />
        </MessagingProvider>,
    );
}

/** Install the clipboard and share surfaces the screen feature-detects. */
function stubBrowser({ write, writeText, share, canShare = () => true }) {
    globalThis.ClipboardItem = class ClipboardItem {
        constructor(items) { this.items = items; }
    };
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { ...(write ? { write } : {}), ...(writeText ? { writeText } : {}) },
    });
    if (share) {
        Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    }
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShare });
}

async function clickWhenEnabled(name) {
    const button = await screen.findByRole('button', { name: typeof name === 'string' ? new RegExp(`^${name}`) : name });
    // The QR actions are ActionList rows, which wait with aria-disabled.
    await waitFor(() => expect(button.getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(button);
}

let consoleError;
beforeEach(() => {
    showToast.mockClear();
    qrToDataURL.mockReset();
    qrToDataURL.mockResolvedValue('data:image/png;base64,iVBORw0KGgo=');
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    cleanup();
    consoleError.mockRestore();
    delete globalThis.ClipboardItem;
    delete navigator.clipboard;
    delete navigator.share;
    delete navigator.canShare;
});

describe('Receive QR copy and share toasts', () => {
    it('waits for a non-empty address before building or rendering a payment request', async () => {
        const pendingAddress = { ...ADDRESS, address: '' };
        renderReceive({
            getAddressesByChain: async () => ({ 'bitcoin-regtest': [pendingAddress] }),
            getNewestAddress: async () => pendingAddress,
        });

        expect(await screen.findByRole('button', { name: 'Generate new address' }))
            .toBeInTheDocument();
        expect(qrToDataURL).not.toHaveBeenCalled();
        expect(screen.queryByText('Rendering QR…')).toBeNull();
        expect(screen.queryByRole('button', { name: /^Copy payment link/ })).toBeNull();
        expect(screen.queryByRole('textbox', { name: /^Amount/ })).toBeNull();
    });

    it('doesn\'t render fee controls or fee estimates', async () => {
        renderReceive();

        expect(await screen.findByRole('textbox', { name: 'Amount (BTC)' })).toBeInTheDocument();
        // Share is an ActionList row: its title, then what it does (G101).
        const shareRow = screen.getByRole('button', { name: /^Share QR payment link/ });
        await waitFor(() => expect(shareRow)
            .toHaveTextContent(/^Share QR payment link\s*Send the link and QR through another app$/));
        expect(screen.queryByRole('slider', { name: /fee/i })).toBeNull();
        expect(screen.queryByText(/network fee|sat\/vB|fee estimate/i)).toBeNull();
        expect(screen.queryByText('0.000015 BTC')).toBeNull();
    });

    it.each([320, 360])('keeps the receive request usable at %ipx', async (viewportWidth) => {
        const originalInnerWidth = window.innerWidth;
        const originalResizeObserver = globalThis.ResizeObserver;
        const measuredQrWidth = PHONE_QR_SURFACE_PX;
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: viewportWidth });
        globalThis.ResizeObserver = class ResizeObserver {
            constructor(callback) { this.callback = callback; }
            observe(target) {
                this.callback([{ target, contentRect: { width: measuredQrWidth } }]);
            }
            disconnect() {}
        };

        try {
            renderReceive({
                getAddressesByChain: async () => ({
                    'bitcoin-regtest': [{ ...ADDRESS, address: MOBILE_ADDRESS }],
                }),
                getNewestAddress: async () => ({ ...ADDRESS, address: MOBILE_ADDRESS }),
            });

            expect(await screen.findByDisplayValue(MOBILE_ADDRESS)).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /^Asset: / })).toBeInTheDocument();
            expect(screen.getByRole('textbox', { name: /^Amount/ })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /^Copy payment link/ })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /^Share QR payment link/ })).toBeInTheDocument();
            await waitFor(() => expect(qrToDataURL).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({
                    margin: 4,
                    width: measuredQrWidth,
                }),
            ));
        } finally {
            globalThis.ResizeObserver = originalResizeObserver;
            Object.defineProperty(window, 'innerWidth', {
                configurable: true,
                value: originalInnerWidth,
            });
        }
    });

    it('puts the QR above the address, asset and amount fields and the actions at 360x800', async () => {
        const widthDescriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');
        const heightDescriptor = Object.getOwnPropertyDescriptor(window, 'innerHeight');
        Object.defineProperties(window, {
            innerWidth: { configurable: true, value: 360 },
            innerHeight: { configurable: true, value: 800 },
        });

        try {
            renderReceive({
                getAddressesByChain: async () => ({
                    'bitcoin-regtest': [{ ...ADDRESS, address: MOBILE_ADDRESS }],
                }),
                getNewestAddress: async () => ({ ...ADDRESS, address: MOBILE_ADDRESS }),
            });

            const qr = await screen.findByAltText(`QR code for ${MOBILE_ADDRESS}`);
            const address = screen.getByDisplayValue(MOBILE_ADDRESS);
            const token = screen.getByRole('button', { name: /^Asset: / });
            const amount = screen.getByRole('textbox', { name: /^Amount/ });
            const copy = screen.getByRole('button', { name: /^Copy payment link/ });
            const share = screen.getByRole('button', { name: /^Share QR payment link/ });
            const generate = screen.getByRole('button', { name: /^Generate new address/ });

            expect(precedes(qr, address)).toBe(true);
            expect(precedes(address, token)).toBe(true);
            expect(precedes(token, amount)).toBe(true);
            expect(precedes(amount, copy)).toBe(true);
            expect(precedes(copy, share)).toBe(true);
            expect(precedes(share, generate)).toBe(true);

            // The shared QR frame fills the column up to the receive frame size,
            // so it shrinks with a phone column instead of needing a phone rule.
            const qrDisplayCss = readFileSync('packages/core/src/ui/QrDisplay.module.css', 'utf8');
            expect(receiveCss).toMatch(/\.receiveQrDisplay\s*\{[^}]*--xc-qr-frame-size:\s*20rem;/);
            expect(qrDisplayCss).toMatch(/\.frame\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*var\(--xc-qr-frame-size\);/);
            expect(receiveCss).toMatch(/\.qrActions\s*\{[^}]*margin-top:\s*0;/);
            expect(PHONE_QR_CARD_PX).toBeLessThan(360 - 2 * 16);
        } finally {
            if (widthDescriptor) Object.defineProperty(window, 'innerWidth', widthDescriptor);
            else delete window.innerWidth;
            if (heightDescriptor) Object.defineProperty(window, 'innerHeight', heightDescriptor);
            else delete window.innerHeight;
        }
    });

    it('tabs from token to amount and keeps Enter on the live request form', async () => {
        const user = userEvent.setup();
        renderReceive();
        const amount = await screen.findByRole('textbox', { name: 'Amount (BTC)' });
        const token = await screen.findByRole('button', { name: /^Asset: / });
        token.focus();

        await user.tab();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: /^About Amount/ }));
        await user.tab();
        expect(document.activeElement).toBe(amount);
        fireEvent.change(amount, { target: { value: '1.25' } });
        await user.keyboard('{Enter}');

        expect(amount).toHaveValue('1.25');
        expect(screen.getByRole('form', { name: 'Receive payment' })).toBeInTheDocument();
        expect(showToast).not.toHaveBeenCalled();
        await user.tab();
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Switch input to USD' }));
    });

    it('names the address field Address and offers no label editor on Receive', async () => {
        // Labels are not edited or shown on Receive; the address field is
        // always named "Address".
        const unlabeled = { ...ADDRESS, label: '' };
        const setAddressLabel = vi.fn().mockResolvedValue({ ok: true });
        renderReceive({
            getAddressesByChain: async () => ({ 'bitcoin-regtest': [unlabeled] }),
            getNewestAddress: async () => unlabeled,
            setAddressLabel,
        });

        const field = await screen.findByRole('textbox', { name: 'Address' });
        expect(field).toHaveValue(unlabeled.address);
        expect(screen.queryByRole('textbox', { name: 'Address label' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Save Label' })).toBeNull();
        expect(setAddressLabel).not.toHaveBeenCalled();
    });

    it('offers the newest unused address and marks used addresses in the picker', async () => {
        const unused = {
            ...ADDRESS,
            id: 'a1-unused',
            address: 'bcrt1qunused',
            label: 'Unused deposits',
            derivationPath: "m/84'/0'/0'/0/4",
        };
        const used = {
            ...ADDRESS,
            id: 'a1-used',
            address: 'bcrt1qused',
            label: 'Used deposits',
            derivationPath: "m/84'/0'/0'/0/5",
        };
        const getAddressHistory = vi.fn(async ({ chainId, address }) => {
            expect(chainId).toBe('bitcoin-regtest');
            return address === used.address ? [{ action_index: 1 }] : [];
        });
        renderReceive({
            getAddressesByChain: async () => ({ 'bitcoin-regtest': [unused, used] }),
            getNewestAddress: async () => used,
            getAddressHistory,
            getWalletBalances: async () => ({}),
        });

        await waitFor(() => expect(screen.getByDisplayValue(unused.address)).toBeInTheDocument());
        expect(getAddressHistory).toHaveBeenCalledTimes(2);

        fireEvent.click(screen.getByRole('button', { name: 'Choose receive address' }));
        expect(await screen.findByText('Used')).toBeInTheDocument();
        expect(screen.getByText('Used deposits')).toBeInTheDocument();
        expect(screen.getByText('Unused deposits')).toBeInTheDocument();
    });

    it('renders a four-module quiet zone at the measured device-pixel width', async () => {
        const originalResizeObserver = globalThis.ResizeObserver;
        const originalDevicePixelRatio = window.devicePixelRatio;
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2.5 });
        globalThis.ResizeObserver = class ResizeObserver {
            constructor(callback) { this.callback = callback; }
            observe(target) {
                this.callback([{ target, contentRect: { width: 320 } }]);
            }
            disconnect() {}
        };

        try {
            renderReceive();

            await waitFor(() => expect(qrToDataURL).toHaveBeenCalledWith(
                expect.any(String),
                expect.objectContaining({
                    errorCorrectionLevel: 'M',
                    margin: 4,
                    width: 800,
                    color: { dark: '#0F172A', light: '#FFFFFF' },
                }),
            ));
            const address = await screen.findByRole('textbox', { name: 'Address' });
            expect(address.readOnly).toBe(true);
            expect(address.style.userSelect).toBe('text');
        } finally {
            globalThis.ResizeObserver = originalResizeObserver;
            Object.defineProperty(window, 'devicePixelRatio', {
                configurable: true,
                value: originalDevicePixelRatio,
            });
        }
    });

    it('rounds fractional device pixels up and falls back before layout', () => {
        expect(qrPixelSizeFor(319.5, 2)).toBe(639);
        expect(qrPixelSizeFor(320, 3)).toBe(960);
        expect(qrPixelSizeFor(0, 3)).toBe(512);
    });

    it('copies the exact visible address without payment-request formatting', async () => {
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        renderReceive();

        expect(await screen.findByRole('textbox', {
            name: 'Address',
        })).toBeTruthy();
        expect(screen.getByRole('button', { name: /^Copy payment link/ })).toBeTruthy();
        const amount = await screen.findByRole('textbox', { name: /^Amount/ });
        fireEvent.change(amount, { target: { value: '0.00000001' } });
        await waitFor(() => expect(qrToDataURL.mock.calls.some(
            ([value]) => value.includes('amount=0.00000001'),
        )).toBe(true));
        const paymentRequest = qrToDataURL.mock.calls.findLast(
            ([value]) => value.includes('amount=0.00000001'),
        )[0];

        expect(paymentRequest).toMatch(
            /^bitcoin:bcrt1qexample\?chain=bitcoin-regtest&amount=0\.00000001&label=Daily%20deposits$/,
        );
        fireEvent.click(screen.getByDisplayValue(ADDRESS.address));

        await waitFor(() => expect(writeText).toHaveBeenCalledWith(ADDRESS.address));
        expect(writeText).not.toHaveBeenCalledWith(paymentRequest);
        expect(showToast).toHaveBeenCalledWith({
            message: 'Address copied to clipboard.',
            variant: 'default',
        });
    });

    it('converts fiat to coin precision without changing the copied address', async () => {
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        renderReceive();

        fireEvent.click(await screen.findByRole('button', { name: /Switch input to USD/ }));
        const amount = screen.getByRole('textbox', { name: 'Amount (USD)' });
        fireEvent.change(amount, { target: { value: '10.123456789' } });

        expect(amount).toHaveValue('10.123456789');
        await waitFor(() => expect(qrToDataURL.mock.calls.some(
            ([value]) => value.includes('amount=0.00020247'),
        )).toBe(true));
        const paymentRequest = qrToDataURL.mock.calls.findLast(
            ([value]) => value.includes('amount=0.00020247'),
        )[0];

        fireEvent.click(screen.getByDisplayValue(ADDRESS.address));
        await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(ADDRESS.address));
        expect(writeText).not.toHaveBeenCalledWith(paymentRequest);
    });

    it('clears the amount from the QR without changing the copied address', async () => {
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        renderReceive();
        const amount = await screen.findByRole('textbox', { name: 'Amount (BTC)' });

        fireEvent.change(amount, { target: { value: '1.25' } });
        await waitFor(() => expect(qrToDataURL.mock.calls.some(
            ([value]) => value.includes('amount=1.25'),
        )).toBe(true));
        fireEvent.change(amount, { target: { value: '' } });
        fireEvent.click(screen.getByDisplayValue(ADDRESS.address));
        await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(ADDRESS.address));
        await waitFor(() => expect(qrToDataURL).toHaveBeenLastCalledWith(
            `bitcoin:${ADDRESS.address}?chain=bitcoin-regtest&label=Daily%20deposits`,
            expect.any(Object),
        ));
    });

    it('shows plain copy-failure text and logs the browser message', async () => {
        stubBrowser({
            write: vi.fn(async () => { throw new Error(BROWSER_TEXT); }),
            share: vi.fn(async () => {}),
        });
        renderReceive();

        await clickWhenEnabled('Copy QR code');

        await waitFor(() => expect(showToast).toHaveBeenCalled());
        const messages = showToast.mock.calls.map(([t]) => t.message);
        expect(messages).toEqual(['Couldn\'t copy the QR code. Clipboard access is unavailable.']);
        expect(showToast).toHaveBeenCalledWith({
            message: 'Couldn\'t copy the QR code. Clipboard access is unavailable.',
            variant: 'error',
        });
        expect(messages.join(' ')).not.toContain('Document isn\'t focused');
        expect(consoleError.mock.calls.some(([, err]) => err?.message === BROWSER_TEXT)).toBe(true);
    });

    it('copies the payment link through the shared fallback when image copying rejects', async () => {
        const write = vi.fn(async () => { throw new Error('permission denied'); });
        const writeText = vi.fn(async () => {});
        stubBrowser({ write, writeText });
        renderReceive();

        await clickWhenEnabled('Copy QR code');

        await waitFor(() => expect(writeText).toHaveBeenCalledWith('bitcoin:bcrt1qexample?chain=bitcoin-regtest&label=Daily%20deposits'));
        expect(showToast).toHaveBeenCalledWith({
            message: 'Couldn\'t copy the QR code, so the payment link was copied instead.',
        });
    });

    it('shares a title and text carrying the exact payment link when Web Share is available', async () => {
        const share = vi.fn(async () => {});
        const writeText = vi.fn(async () => {});
        stubBrowser({ writeText, share, canShare: () => false });
        renderReceive();

        const amount = await screen.findByRole('textbox', { name: /^Amount/ });
        fireEvent.change(amount, { target: { value: '0.00000001' } });
        await clickWhenEnabled(/Share QR/);

        await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
        expect(share).toHaveBeenCalledWith({
            title: 'Receive BTC with XChain',
            text: 'Send 0.00000001 BTC to this XChain wallet.\nbitcoin:bcrt1qexample?chain=bitcoin-regtest&amount=0.00000001&label=Daily%20deposits',
        });
        expect(writeText).not.toHaveBeenCalled();
        expect(showToast).not.toHaveBeenCalled();
    });

    it('keeps Share QR available and copies the payment URL when Web Share is absent', async () => {
        const writeText = vi.fn(async () => {});
        stubBrowser({ writeText });
        renderReceive();

        await clickWhenEnabled(/Share QR/);

        await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
        // The address-only request retains its network and payee label.
        expect(writeText).toHaveBeenCalledWith(
            'bitcoin:bcrt1qexample?chain=bitcoin-regtest&label=Daily%20deposits',
        );
        expect(showToast).toHaveBeenCalledWith({
            message: 'Sharing is unavailable, so the payment link was copied to the clipboard.',
        });
    });

    it('copies with a toast when Web Share rejects for a non-cancel reason', async () => {
        const writeText = vi.fn(async () => {});
        stubBrowser({
            writeText,
            share: vi.fn(async () => {
                throw Object.assign(new Error('NotAllowedError: Permission denied by user agent.'), {
                    name: 'NotAllowedError',
                });
            }),
        });
        renderReceive();

        await clickWhenEnabled(/Share QR/);

        await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
        const messages = showToast.mock.calls.map(([t]) => t.message);
        expect(messages).toEqual(['Sharing is unavailable, so the payment link was copied to the clipboard.']);
        expect(messages.join(' ')).not.toContain('Permission denied');
    });

    it('stays silent when the user closes the share sheet', async () => {
        const writeText = vi.fn(async () => {});
        const share = vi.fn(async () => {
            throw Object.assign(new Error('Share canceled'), { name: 'AbortError' });
        });
        stubBrowser({ writeText, share });
        renderReceive();

        await clickWhenEnabled(/Share QR/);

        await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
        await Promise.resolve();
        expect(writeText).not.toHaveBeenCalled();
        expect(showToast).not.toHaveBeenCalled();
        expect(consoleError).not.toHaveBeenCalled();
    });
});

describe('Receive address handling', () => {
    it('ignores a generated address that resolves after the wallet changes', async () => {
        let resolveGeneration;
        const oldGeneration = new Promise((resolve) => { resolveGeneration = resolve; });
        const nextAddress = {
            ...ADDRESS,
            id: 'b1',
            address: 'bcrt1qnextwallet',
            label: 'Next wallet',
        };
        const messaging = {
            getSettings: async () => REGTEST_SETTINGS,
            getAddressesByChain: async (walletId) => ({
                'bitcoin-regtest': [walletId === 'w1' ? ADDRESS : nextAddress],
            }),
            getNewestAddress: async (walletId) => (walletId === 'w1' ? ADDRESS : nextAddress),
            generateReceiveAddress: vi.fn(() => oldGeneration),
        };
        const view = renderReceive(messaging);

        fireEvent.click(await screen.findByRole('button', { name: /Generate new address/ }));
        view.rerender(
            <MessagingProvider shell="web" messaging={messaging}>
                <Receive walletId="w2" accountId="acct-2" />
            </MessagingProvider>,
        );

        expect(await screen.findByDisplayValue(nextAddress.address)).toBeInTheDocument();
        await act(async () => {
            resolveGeneration({
                ...ADDRESS,
                id: 'stale-generated',
                address: 'bcrt1qstalewallet',
            });
        });

        expect(screen.getByDisplayValue(nextAddress.address)).toBeInTheDocument();
        expect(screen.queryByDisplayValue('bcrt1qstalewallet')).toBeNull();
        expect(qrToDataURL.mock.calls.some(([value]) => value.includes('bcrt1qstalewallet')))
            .toBe(false);
    });

    it('updates the QR token when Receive is reused for another asset', async () => {
        const messaging = {
            getSettings: async () => REGTEST_SETTINGS,
            getAddressesByChain: async () => ({ 'bitcoin-regtest': [ADDRESS] }),
            getNewestAddress: async () => ADDRESS,
        };
        const view = renderReceive(messaging, {
            prefill: { chainId: 'bitcoin-regtest', tick: 'XCP' },
        });

        await waitFor(() => expect(qrToDataURL.mock.calls.some(
            ([value]) => value.includes('tick=XCP'),
        )).toBe(true));
        view.rerender(
            <MessagingProvider shell="web" messaging={messaging}>
                <Receive
                    walletId="w1"
                    accountId="acct-1"
                    prefill={{ chainId: 'bitcoin-regtest', tick: 'PEPE' }}
                />
            </MessagingProvider>,
        );

        expect(await screen.findByRole('button', { name: /^Asset: PEPE on / })).toBeInTheDocument();
        await waitFor(() => expect(qrToDataURL.mock.calls.some(
            ([value]) => value.includes('tick=PEPE'),
        )).toBe(true));
        expect(qrToDataURL.mock.calls.at(-1)[0]).toContain('tick=PEPE');
    });

    it('labels the address field plain Address and never writes a label from Receive', async () => {
        // The label editor and its concurrent saves are retired with it:
        // generating a new address swaps the field to that address, the field
        // keeps the plain Address label (never the address's own name), and
        // nothing on the page saves a label.
        const generated = {
            ...ADDRESS,
            id: 'a2',
            address: 'bcrt1qgenerated',
            label: 'Second address',
            derivationPath: "m/84'/0'/0'/0/1",
        };
        const setAddressLabel = vi.fn().mockResolvedValue({ ok: true });
        let newest = ADDRESS;
        renderReceive({
            setAddressLabel,
            getNewestAddress: async () => newest,
            generateReceiveAddress: vi.fn(async () => { newest = generated; return generated; }),
        });

        expect(await screen.findByRole('textbox', { name: 'Address' })).toHaveValue(ADDRESS.address);
        expect(screen.queryByRole('textbox', { name: 'Daily deposits' })).toBeNull();
        // Generate new address opens the Add Addresses page; its Add Address makes it.
        fireEvent.click(screen.getByRole('button', { name: /Generate new address/ }));
        fireEvent.click(await screen.findByTestId('add-address-generate'));
        expect(await screen.findByDisplayValue(generated.address)).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Address' })).toHaveValue(generated.address);
        expect(screen.queryByRole('textbox', { name: 'Second address' })).toBeNull();
        expect(screen.queryByRole('textbox', { name: 'Address label' })).toBeNull();
        expect(setAddressLabel).not.toHaveBeenCalled();
    });

    it('handles an invalid multisig address without an unhandled rejection', async () => {
        renderReceive({
            listMultisigReceiveAddresses: async () => [{
                multisigConfigId: 'bad-config',
                address: '',
                schemeLabel: '2-of-3',
                threshold: 2,
                cosignerCount: 3,
                cosignerNames: [],
                scheme: 'p2wsh-multisig',
            }],
        });

        expect(await screen.findByRole('group', { name: 'Multisig receive address' }))
            .toBeInTheDocument();
        await act(async () => { await Promise.resolve(); });
        expect(screen.getByText('Rendering multisig QR…')).toBeInTheDocument();
    });

    it('ignores hardware verification that completes for a previous address', async () => {
        let resolveVerification;
        const verification = new Promise((resolve) => { resolveVerification = resolve; });
        const hardwareAddress = {
            ...ADDRESS,
            source: 'ledger',
            signerId: 'ledger-1',
        };
        const nextHardwareAddress = {
            ...hardwareAddress,
            id: 'ledger-address-2',
            address: 'bcrt1qledgernext',
            derivationPath: "m/84'/0'/0'/0/1",
        };
        let newest = hardwareAddress;
        renderReceive({
            getAddressesByChain: async () => ({ 'bitcoin-regtest': [hardwareAddress] }),
            getNewestAddress: async () => newest,
            verifyReceiveAddress: vi.fn(() => verification),
            generateReceiveAddress: vi.fn(async () => { newest = nextHardwareAddress; return nextHardwareAddress; }),
        });

        fireEvent.click(await screen.findByRole('button', { name: 'Verify on Your Ledger' }));
        fireEvent.click(screen.getByRole('button', { name: /Generate new address/ }));
        fireEvent.click(await screen.findByTestId('add-address-generate'));
        expect(await screen.findByDisplayValue(nextHardwareAddress.address)).toBeInTheDocument();

        await act(async () => { resolveVerification({ confirmed: true }); });
        expect(screen.queryByText(/Confirmed on your Ledger/)).toBeNull();
        expect(screen.getByRole('button', { name: 'Verify on Your Ledger' })).toBeInTheDocument();
    });

    it('generates the wallet default address type (no type select) and copies its address', async () => {
        const legacy = {
            id: 'a2',
            address: 'mlegacyexample',
            addressType: 'p2pkh',
            derivationPath: "m/44'/0'/0'/0/2",
            source: 'hd',
            label: 'Legacy deposits',
        };
        const generated = {
            id: 'a3',
            address: 'mnewlegacyexample',
            addressType: 'p2pkh',
            derivationPath: "m/44'/0'/0'/0/3",
            source: 'hd',
            label: 'BTC Address #4',
        };
        const generateReceiveAddress = vi.fn(async () => generated);
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        let newest = legacy;
        generateReceiveAddress.mockImplementation(async () => { newest = generated; return generated; });
        renderReceive({
            getAddressesByChain: async () => ({ 'bitcoin-regtest': [ADDRESS, legacy] }),
            // Receive has no Address type select of its own.
            getNewestAddress: async () => newest,
            generateReceiveAddress,
        });

        expect(await screen.findByLabelText('Address')).toHaveValue(legacy.address);
        expect(screen.queryByLabelText('Address type')).toBeNull();

        // The Add Addresses page opens for this chain; its own default type applies.
        fireEvent.click(screen.getByRole('button', { name: /Generate new address/ }));
        fireEvent.click(await screen.findByTestId('add-address-generate'));
        await waitFor(() => expect(generateReceiveAddress).toHaveBeenCalledWith({
            walletId: 'w1',
            accountId: 'acct-1',
            chainId: 'bitcoin-regtest',
            addressType: 'p2wpkh',
        }));
        await screen.findByDisplayValue(generated.address);
        const generatedField = screen.getByLabelText('Address');
        expect(generatedField).toHaveValue(generated.address);

        fireEvent.click(generatedField);
        await waitFor(() => expect(writeText).toHaveBeenCalled());
        expect(writeText.mock.calls.at(-1)[0]).toBe(generated.address);
        expect(qrToDataURL.mock.calls.at(-1)[0]).toBe(
            `bitcoin:${generated.address}?chain=bitcoin-regtest&label=BTC%20Address%20%234`,
        );
    });

    it('shows amount validation and never encodes a rejected value', async () => {
        renderReceive();
        const amount = await screen.findByRole('textbox', { name: /^Amount/ });

        fireEvent.change(amount, { target: { value: '1.123456789' } });

        expect(await screen.findByRole('alert')).toHaveTextContent('at most 8 decimal places');
        expect(amount).toHaveValue('');
        expect(qrToDataURL.mock.calls.some(([value]) => value.includes('1.123456789'))).toBe(false);

        fireEvent.change(amount, { target: { value: '1.12345678' } });
        await waitFor(() => expect(screen.queryByText(/at most 8 decimal places/)).toBeNull());
        await waitFor(() => expect(qrToDataURL.mock.calls.some(
            ([value]) => value.includes('amount=1.12345678'),
        )).toBe(true));
    });

    it('hides an old QR while the current payment request is still rendering', async () => {
        /** @type {Array<(value: string) => void>} */
        const resolveQr = [];
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        qrToDataURL.mockImplementation(() => new Promise((resolve) => resolveQr.push(resolve)));
        renderReceive();

        await waitFor(() => expect(resolveQr).toHaveLength(1));
        resolveQr[0]('data:image/png;base64,aW5pdGlhbA==');
        expect(await screen.findByRole('img', { name: /QR code for/ })).toBeInTheDocument();

        fireEvent.change(screen.getByRole('textbox', { name: /^Amount/ }), {
            target: { value: '2' },
        });
        await waitFor(() => expect(resolveQr).toHaveLength(2));
        expect(screen.queryByRole('img', { name: /QR code for/ })).toBeNull();
        expect(screen.getByText('Rendering QR…')).toBeInTheDocument();
        fireEvent.click(screen.getByDisplayValue(ADDRESS.address));
        await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(ADDRESS.address));

        resolveQr[1]('data:image/png;base64,Y3VycmVudA==');
        const currentQr = await screen.findByRole('img', { name: /QR code for/ });
        expect(currentQr).toHaveAttribute('src', 'data:image/png;base64,Y3VycmVudA==');
    });
});

describe('Receive QR actions as an ActionList (G101)', () => {
    it('draws Copy, Share and New address as list rows, each with what it does', async () => {
        renderReceive();
        const list = await screen.findByRole('list', { name: 'Payment request actions' });
        const rows = list.querySelectorAll(':scope > li');
        expect(rows.length).toBeGreaterThanOrEqual(3);
        const copy = screen.getByRole('button', { name: /^Copy (QR code|payment link)/ });
        const share = screen.getByRole('button', { name: /^Share QR payment link/ });
        const generate = screen.getByRole('button', { name: /^Generate new address/ });
        for (const row of [copy, share, generate]) expect(list.contains(row)).toBe(true);
        await waitFor(() => expect(copy).not.toHaveAttribute('aria-disabled'));
        expect(copy).toHaveTextContent(/payment link|QR image/);
        expect(share).toHaveTextContent('Send the link and QR through another app');
        expect(generate).toHaveTextContent('A fresh address on this network for the next payment');
        // No short button row is left under the QR.
        expect(screen.queryByRole('button', { name: /^Copy$/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /^Share$/ })).toBeNull();
    });

    it('keeps Copy and Share as disabled rows with their reason until the QR renders', async () => {
        let resolveQr;
        qrToDataURL.mockImplementation(() => new Promise((resolve) => { resolveQr = resolve; }));
        renderReceive();
        const copy = await screen.findByRole('button', { name: /^Copy (QR code|payment link)/ });
        const share = screen.getByRole('button', { name: /^Share QR payment link/ });
        await waitFor(() => expect(typeof resolveQr).toBe('function'));
        for (const row of [copy, share]) {
            expect(row).toHaveAttribute('aria-disabled', 'true');
            expect(row).toHaveTextContent('Ready once the QR code appears');
        }
        fireEvent.click(share);
        expect(showToast).not.toHaveBeenCalled();
        await act(async () => { resolveQr('data:image/png;base64,iVBORw0KGgo='); });
        await waitFor(() => expect(copy).not.toHaveAttribute('aria-disabled'));
    });

    it('runs the existing copy handler from its row', async () => {
        const write = vi.fn().mockResolvedValue(undefined);
        stubBrowser({ write });
        renderReceive();
        await clickWhenEnabled('Copy QR code');
        await waitFor(() => expect(write).toHaveBeenCalledOnce());
        expect(showToast).toHaveBeenCalledWith({ message: 'QR code copied to clipboard.' });
    });
});
