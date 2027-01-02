// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The Network fee line and the "not enough" note of the three file forms judge
// one upload: the same rate, the same size and one note, also right after the
// rate or the file name changes.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { AttachContentForm } from '../../../packages/core/src/shared/routes/AttachContentForm.jsx';
import { GatedPublishForm } from '../../../packages/core/src/shared/routes/GatedPublishForm.jsx';
import { PublishFileForm } from '../../../packages/core/src/shared/routes/PublishFileForm.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const SOURCE = {
    id: 'addr-1', address: ADDRESS, publicKey: `02${'11'.repeat(32)}`, derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd', signerId: 'signer-1', addressType: 'p2wpkh',
};
// The most the coins parked on the way add to the fee, in sats.
const PARKED = 700;

function messagingFor({ balance, settings = Promise.resolve({ walletMode: 'full' }), ...overrides }) {
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [SOURCE] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: SOURCE }),
        getSettings: vi.fn(() => settings),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        listGatedKeys: vi.fn().mockResolvedValue([]),
        getTokenInfo: vi.fn().mockResolvedValue({ creator: ADDRESS, divisibility: 8 }),
        getGenesisForToken: vi.fn().mockResolvedValue({ action_index: 7 }),
        getAddressBalances: vi.fn().mockResolvedValue({ native: { tick: 'BTC', quantity: String(balance), divisibility: 8 }, tokens: [] }),
        getAddressUtxos: vi.fn().mockResolvedValue([]),
        fileMultipart: vi.fn().mockResolvedValue({}),
        listPendingFileUploads: vi.fn().mockResolvedValue({ uploads: [] }),
        ...overrides,
    };
    return new Proxy(target, {
        get: (object, property) => (property in object ? object[property] : vi.fn().mockResolvedValue([])),
    });
}

const FORMS = [
    { form: 'Publish File', input: 'File to publish', ui: <PublishFileForm walletId="w" onBack={() => {}} /> },
    { form: 'Gated Publish', input: 'File to publish', ui: <GatedPublishForm walletId="w" chainId={CHAIN} tick="GATE" issuerAddress={ADDRESS} onBack={() => {}} /> },
    { form: 'Attach Artwork', input: 'Choose file to attach', ui: <AttachContentForm walletId="w" chainId={CHAIN} tick="ART" issuerAddress={ADDRESS} onBack={() => {}} /> },
];

const mount = (ui, messaging) => render(<MessagingProvider shell="web" messaging={messaging}>{ui}</MessagingProvider>);
const savedRate = (customSatsPerKb) => ({ walletMode: 'full', fees: { [CHAIN]: { strategy: 'custom', customSatsPerKb } } });

// Bytes deflate cannot shrink, so the estimate is the real cost.
function noise(size) {
    const out = new Uint8Array(size);
    let x = 123456789;
    for (let i = 0; i < size; i += 1) {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        out[i] = x & 0xff;
    }
    return out;
}

// A tenth of it noise, the rest zeros: it shrinks, and a reader still inflates it.
const shrinking = (size) => noise(size).map((byte, i) => (i < size / 10 ? byte : 0));

const feeSection = () => document.querySelector('[data-form-section="fee"]');
const sats = (text) => {
    const found = /(\d+(?:\.\d+)?)\s*BTC/.exec(text || '');
    return found ? Math.round(Number(found[1]) * 1e8) : null;
};
const feeLine = () => sats(document.querySelector('[data-fees-row="network"] [role="status"]')?.textContent);
const needed = () => sats(/(?:must hold about|sets aside up to about) ([\s\S]*)/.exec(screen.queryByTestId('upload-funds')?.textContent || '')?.[1]);
const notices = () => (document.body.textContent.match(/It holds/g) || []).length;
const speed = (name) => fireEvent.click(within(feeSection()).getByRole('button', { name, hidden: true }));
const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 600); }); });

async function pick(input, bytes) {
    const field = await screen.findByLabelText(input);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Upload method: / })).toHaveTextContent('Taproot upload'));
    const toggle = feeSection().querySelector('[data-form-section-toggle]');
    if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
    fireEvent.change(field, { target: { files: [new File([bytes], 'art.png', { type: 'image/png' })] } });
    await screen.findByRole('textbox', { name: 'File name' });
}

// One note, and its sum is the fee line plus at most the parked coins.
function expectOneSum() {
    const fee = feeLine();
    expect(fee).toBeGreaterThan(0);
    expect(needed()).toBeGreaterThanOrEqual(fee);
    expect(needed()).toBeLessThanOrEqual(fee + PARKED);
    expect(notices()).toBe(1);
    return fee;
}

afterEach(() => {
    cleanup();
    resetWalletModes();
    __clearTokenInfoCache();
    globalThis.localStorage?.clear();
});

describe.each(FORMS)('$form: one sum for the fee and the balance', ({ input, ui }) => {
    it('follows a rate from Settings that arrives late, then a speed, then the file name', async () => {
        let arrive;
        mount(ui, messagingFor({ balance: 1000, settings: new Promise((resolve) => { arrive = resolve; }) }));
        await pick(input, noise(20_000));
        await waitFor(() => expect(needed()).not.toBeNull());
        const normal = expectOneSum();

        await act(async () => { arrive(savedRate(18_000)); });
        await waitFor(() => expect(feeLine()).toBe(normal * 3));
        await waitFor(() => expect(needed()).not.toBeNull());
        expect(expectOneSum()).toBe(normal * 3);

        // A picked speed counts for both at once.
        speed('Fast');
        expect(expectOneSum()).toBe(normal * 2);

        const before = { fee: feeLine(), need: needed() };
        fireEvent.change(screen.getByRole('textbox', { name: 'File name' }), { target: { value: 'n'.repeat(240) } });
        expectOneSum();
        expect(feeLine()).toBeGreaterThan(before.fee);
        expect(Math.abs((needed() - before.need) - (feeLine() - before.fee))).toBeLessThanOrEqual(1);
    });

    it('takes the saved rate for both when it says too little is there', async () => {
        // Enough at Normal, too little at the saved rate.
        mount(ui, messagingFor({ balance: 60_000, settings: Promise.resolve(savedRate(50_000)) }));
        await pick(input, noise(20_000));
        await waitFor(() => expect(needed()).not.toBeNull());
        expectOneSum();
        speed('Normal');
        expect(needed()).toBeNull();
        expect(notices()).toBe(0);
    });

    it('says nothing when only the size before compression is over the balance', async () => {
        const gated = input === 'File to publish' && ui.type === GatedPublishForm;
        mount(ui, messagingFor({ balance: 20_000 }));
        await pick(input, shrinking(20_000));
        await waitFor(() => expect(feeLine()).toBeGreaterThan(20_000));
        await settle();
        // A gated file is encrypted as it is, so it does not shrink.
        expect(notices()).toBe(gated ? 1 : 0);
    });

    it('says nothing about the balance at a saved rate the chain does not take', async () => {
        mount(ui, messagingFor({ balance: 1000, settings: Promise.resolve(savedRate(90_000_000)) }));
        await pick(input, noise(20_000));
        await settle();
        expect(notices()).toBe(0);
        speed('Normal');
        await waitFor(() => expect(needed()).not.toBeNull());
        expectOneSum();
    });
});

describe.each(FORMS)('$form: the red box under the file', ({ form, input, ui }) => {
    const box = () => screen.queryByTestId('upload-funds');

    it('stands between the file and its name, and is announced once', async () => {
        mount(ui, messagingFor({ balance: 1000 }));
        await pick(input, noise(20_000));
        await waitFor(() => expect(box()).toBeTruthy());
        expect(box()).toHaveAttribute('data-variant', 'error');
        expect(box()).toHaveAttribute('role', 'alert');
        const after = Node.DOCUMENT_POSITION_FOLLOWING;
        expect([...document.querySelectorAll('input[readonly]')].find((el) => el.value === 'art.png').compareDocumentPosition(box()) & after).toBeTruthy();
        expect(box().compareDocumentPosition(screen.getByRole('textbox', { name: 'File name' })) & after).toBeTruthy();

        speed('Fast');
        expect(box()).not.toHaveAttribute('role');
        speed('Normal');
        fireEvent.change(screen.getByRole('textbox', { name: 'File name' }), { target: { value: 'other.png' } });
        await settle();
        expect(box()).not.toHaveAttribute('role');
        expect(box()).not.toHaveAttribute('aria-live');
    });

    it('takes the encoder\'s refusal after Publish, with the focus and no second copy', async () => {
        const refusal = vi.fn().mockRejectedValue(new Error(
            'insufficient funds: selected inputs total 1000 but 2554600 is required (outputs 2000000 + fee 554600)',
        ));
        mount(ui, messagingFor({
            getAddressBalances: vi.fn().mockRejectedValue(new Error('offline')),
            composeForConfirm: refusal, composeGatedPublishForConfirm: refusal,
        }));
        await pick(input, noise(20_000));
        expect(box()).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: form === 'Attach Artwork' ? 'Attach Artwork' : 'Publish File' }));
        if (form === 'Attach Artwork') {
            // The review names it there, where the form is not on screen.
            fireEvent.click(await screen.findByRole('button', { name: 'Upload File' }));
            await screen.findByText(/must hold about 0\.025546 BTC/);
            expect(notices()).toBe(1);
            return;
        }
        await waitFor(() => expect(box()).toBeTruthy());
        expect(refusal).toHaveBeenCalledTimes(1);
        expect(box()).toHaveTextContent('must hold about 0.025546 BTC');
        expect(notices()).toBe(1);
        expect(document.querySelectorAll('[data-variant="error"]')).toHaveLength(1);
        await waitFor(() => expect(box().parentElement).toHaveFocus());

        // It was given for that upload, so another rate takes it away.
        speed('Fast');
        expect(box()).toBeNull();
    });
});

describe('Publish File in parts: one sum for the fee and the balance', () => {
    it('follows the speed and keeps the amount while the name is typed', async () => {
        mount(FORMS[0].ui, messagingFor({ balance: 1000 }));
        await pick('File to publish', noise(30_000));
        fireEvent.click(screen.getByRole('button', { name: /^Upload method: / }));
        fireEvent.click(screen.getByRole('option', { name: /^Standard/ }));
        await waitFor(() => expect(screen.getByRole('button', { name: /^Upload method: / })).toHaveTextContent(/parts/));
        await waitFor(() => expect(needed()).not.toBeNull());
        const fee = feeLine();
        expect(needed()).toBe(fee);
        expect(notices()).toBe(1);

        speed('Fast');
        await waitFor(() => expect(feeLine()).toBeGreaterThan(fee * 1.9));
        await waitFor(() => expect(needed()).toBe(feeLine()));
        const fast = feeLine();

        fireEvent.change(screen.getByRole('textbox', { name: 'File name' }), { target: { value: 'another name.png' } });
        expect(feeLine()).toBe(fast);
        expect(needed()).toBeGreaterThanOrEqual(fast);
        expect(notices()).toBe(1);
    });

    // The manifest carries the name and the title, so both sums count them.
    it.each([
        ['file name', () => screen.getByRole('textbox', { name: 'File name' })],
        ['title', () => screen.getByLabelText('Title')],
    ])('counts a longer %s in the fee line and in the red box alike', async (_field, box) => {
        mount(FORMS[0].ui, messagingFor({ balance: 1000 }));
        await pick('File to publish', noise(30_000));
        fireEvent.click(screen.getByRole('button', { name: /^Upload method: / }));
        fireEvent.click(screen.getByRole('option', { name: /^Standard/ }));
        speed('Fast');
        await waitFor(() => expect(screen.getByRole('button', { name: /^Upload method: / })).toHaveTextContent(/parts/));
        await waitFor(() => expect(needed()).not.toBeNull());
        await settle();
        const before = { fee: feeLine(), need: needed() };

        fireEvent.change(box(), { target: { value: 'n'.repeat(120) } });
        expect(notices()).toBe(1);
        await waitFor(() => expect(feeLine()).toBeGreaterThan(before.fee));
        await settle();
        expect(Math.abs((needed() - before.need) - (feeLine() - before.fee))).toBeLessThanOrEqual(1);
        expect(notices()).toBe(1);
    });
});
