// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The editable on-chain file name and the whole-upload shortage note, in
// Publish File, Gated Publish and Attach Artwork alike.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PublishFileForm } from '../../../packages/core/src/shared/routes/PublishFileForm.jsx';
import { GatedPublishForm } from '../../../packages/core/src/shared/routes/GatedPublishForm.jsx';
import { AttachContentForm } from '../../../packages/core/src/shared/routes/AttachContentForm.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const SOURCE = {
    id: 'addr-1',
    address: ADDRESS,
    publicKey: `02${'11'.repeat(32)}`,
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
    addressType: 'p2wpkh',
};
const SHORTAGE = 'insufficient funds: selected inputs total 1000 but 25546 is required (outputs 20546 + fee 5000)';

function balanceOf(quantity, extra = {}) {
    return { native: { tick: 'BTC', quantity: String(quantity), divisibility: 8, ...extra }, tokens: [] };
}

function messagingFor(overrides = {}) {
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [SOURCE] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: SOURCE }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        listGatedKeys: vi.fn().mockResolvedValue([]),
        getTokenInfo: vi.fn().mockResolvedValue({ creator: ADDRESS, divisibility: 8 }),
        getGenesisForToken: vi.fn().mockResolvedValue({ action_index: 7 }),
        getAddressBalances: vi.fn().mockResolvedValue(balanceOf(100_000_000)),
        getAddressUtxos: vi.fn().mockResolvedValue([]),
        composeForConfirm: vi.fn().mockRejectedValue(new Error('Encoder offline')),
        composeGatedPublishForConfirm: vi.fn().mockRejectedValue(new Error('Encoder offline')),
        fileMultipart: vi.fn().mockResolvedValue({}),
        listPendingFileUploads: vi.fn().mockResolvedValue({ uploads: [] }),
        ...overrides,
    };
    return new Proxy(target, {
        get(object, property) {
            if (property in object) return object[property];
            return vi.fn().mockResolvedValue([]);
        },
    });
}

const FORMS = [
    {
        form: 'Publish File',
        input: 'File to publish',
        ui: <PublishFileForm walletId="w" onBack={() => {}} />,
        async publish() {
            fireEvent.click(screen.getByRole('button', { name: 'Publish File' }));
        },
        sentName: (client) => client.composeForConfirm.mock.calls[0]?.[0].actionData.params.NAME,
        composed: (client) => client.composeForConfirm,
    },
    {
        form: 'Gated Publish',
        input: 'File to publish',
        ui: <GatedPublishForm walletId="w" chainId={CHAIN} tick="GATE" issuerAddress={ADDRESS} onBack={() => {}} />,
        async publish() {
            fireEvent.click(screen.getByRole('button', { name: 'Publish File' }));
        },
        sentName: (client) => client.composeGatedPublishForConfirm.mock.calls[0]?.[0].name,
        composed: (client) => client.composeGatedPublishForConfirm,
    },
    {
        form: 'Attach Artwork',
        input: 'Choose file to attach',
        ui: <AttachContentForm walletId="w" chainId={CHAIN} tick="ART" issuerAddress={ADDRESS} onBack={() => {}} />,
        async publish() {
            fireEvent.click(screen.getByRole('button', { name: 'Attach Artwork' }));
            const upload = await screen.findByRole('button', { name: 'Upload File' }, { timeout: 2000 }).catch(() => null);
            if (upload) fireEvent.click(upload);
        },
        sentName: (client) => client.composeForConfirm.mock.calls[0]?.[0].actionData.params.NAME,
        composed: (client) => client.composeForConfirm,
    },
];

function mount(ui, client) {
    return render(<MessagingProvider shell="web" messaging={client}>{ui}</MessagingProvider>);
}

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

async function pick(input, { name = 'picked.png', size = 2000, bytes = null, type = 'image/png' } = {}) {
    const field = await screen.findByLabelText(input);
    // The fee estimate shows once the signing address is known.
    await waitFor(() => expect(screen.getByRole('button', { name: /^Upload method: / })).toHaveTextContent('Taproot upload'));
    fireEvent.change(field, { target: { files: [new File([bytes || noise(size)], name, { type })] } });
    await waitFor(() => expect(document.querySelector('[data-file-name]')
        || [...document.querySelectorAll('input[readonly]')].find((el) => el.value === name)).toBeTruthy());
}

const nameField = () => screen.findByRole('textbox', { name: 'File name' });
const note = () => screen.queryByTestId('upload-funds');

afterEach(() => {
    cleanup();
    resetWalletModes();
    __clearTokenInfoCache();
    globalThis.localStorage?.clear();
});

describe.each(FORMS)('$form: the on-chain file name', ({ input, ui, publish, sentName, composed }) => {
    it('offers the picked name for editing and publishes what was typed', async () => {
        const client = messagingFor();
        mount(ui, client);
        await pick(input);
        const field = await nameField();
        expect(field).toHaveValue('picked.png');

        fireEvent.change(field, { target: { value: '  cover art.png ' } });
        // The file field still names the file on this device.
        expect([...document.querySelectorAll('input[readonly]')].some((el) => el.value === 'picked.png')).toBe(true);
        await publish();

        await waitFor(() => expect(composed(client)).toHaveBeenCalledTimes(1));
        expect(String(sentName(client)).trim()).toBe('cover art.png');
    });

    it.each([
        ['a separator', 'a|b.png', "File name can't contain | or ;"],
        ['a hidden direction control', 'a\u202eb.png', "File name can't contain text-direction control characters."],
        ['251 characters', 'n'.repeat(251), "File name can't be longer than 250 characters."],
    ])('refuses %s on the field and composes nothing', async (_case, value, message) => {
        const client = messagingFor();
        mount(ui, client);
        await pick(input);
        const field = await nameField();
        fireEvent.change(field, { target: { value } });
        expect(field).toHaveAccessibleDescription(expect.stringContaining(message));

        await publish();
        expect(composed(client)).not.toHaveBeenCalled();
    });

    it('takes 250 characters, and a file with no name, as the chain does', async () => {
        const client = messagingFor();
        mount(ui, client);
        await pick(input);
        const field = await nameField();
        fireEvent.change(field, { target: { value: 'n'.repeat(250) } });
        expect(field).not.toHaveAttribute('aria-invalid', 'true');
        fireEvent.change(field, { target: { value: '' } });
        expect(field).not.toHaveAttribute('aria-invalid', 'true');

        await publish();
        await waitFor(() => expect(composed(client)).toHaveBeenCalledTimes(1));
        expect(sentName(client)).toBe('');
    });

    it('prices the changed name', async () => {
        const client = messagingFor();
        mount(ui, client);
        await pick(input);
        const trigger = screen.getByRole('button', { name: /^Upload method: / });
        await waitFor(() => expect(trigger).toHaveTextContent(/Network fee about/));
        const before = trigger.textContent;
        fireEvent.change(await nameField(), { target: { value: 'n'.repeat(250) } });
        await waitFor(() => expect(trigger.textContent).not.toBe(before));
    });

    it('says the type stays when the ending changes', async () => {
        mount(ui, messagingFor());
        await pick(input);
        const field = await nameField();
        expect(screen.queryByText(/Its type stays image\/png/)).toBeNull();
        fireEvent.change(field, { target: { value: 'picked.jpg' } });
        expect(screen.getByText('The picked file ends in .png. Its type stays image/png.')).toBeInTheDocument();
    });
});

describe.each(FORMS)('$form: an upload the balance does not cover', ({ input, ui, publish, composed }) => {
    it('names the whole need, the holding and what helps, and leaves Publish alone', async () => {
        const client = messagingFor({ getAddressBalances: vi.fn().mockResolvedValue(balanceOf(700)) });
        mount(ui, client);
        await pick(input);

        await waitFor(() => expect(note()).toBeTruthy());
        expect(note()).toHaveTextContent(/For the whole upload this address must hold about 0\.0000\d+ BTC/);
        expect(note()).toHaveTextContent('It holds 0.000007 BTC.');
        expect(note()).toHaveTextContent(/smaller file or a lower fee, or add BTC/);
        expect(client.getAddressBalances).toHaveBeenCalledWith(CHAIN, ADDRESS);

        await publish();
        await waitFor(() => expect(composed(client)).toHaveBeenCalledTimes(1));
    });

    it.each([
        ['the balance covers it', async () => balanceOf(100_000_000)],
        ['the balance cannot be read', async () => { throw new Error('offline'); }],
        ['the coin balance is unavailable', async () => ({ ...balanceOf(0), unavailable: ['native'] })],
        ['unconfirmed spends are not fully known', async () => balanceOf(0, { pendingUnknown: true })],
        ['the read answers for another coin', async () => ({ native: { tick: 'LTC', quantity: '0' } })],
    ])('says nothing when %s', async (_case, read) => {
        const getAddressBalances = vi.fn(read);
        mount(ui, messagingFor({ getAddressBalances }));
        await pick(input);
        await waitFor(() => expect(getAddressBalances).toHaveBeenCalled());
        await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 500); }); });
        expect(note()).toBeNull();
    });

    it('says nothing while balances are hidden', async () => {
        globalThis.localStorage.setItem('xc:balancesHidden', '1');
        const getAddressBalances = vi.fn().mockResolvedValue(balanceOf(700));
        mount(ui, messagingFor({ getAddressBalances }));
        await pick(input);
        await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 500); }); });
        expect(note()).toBeNull();
    });

    it('names the same sum after Publish when the encoder refuses', async () => {
        const refusal = vi.fn().mockRejectedValue(new Error(SHORTAGE));
        mount(ui, messagingFor({
            getAddressBalances: vi.fn().mockResolvedValue(balanceOf(1000)),
            composeForConfirm: refusal,
            composeGatedPublishForConfirm: refusal,
        }));
        await pick(input);
        await publish();
        expect(await screen.findByText(
            /Not enough BTC for this file\. For the whole upload this address must hold about 0\.00025546 BTC, and what is left over comes back\. It holds 0\.00001 BTC\./,
        )).toBeInTheDocument();
        expect(document.body.textContent).not.toContain('this payment needs');
    });
});
