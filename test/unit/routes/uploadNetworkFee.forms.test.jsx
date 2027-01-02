// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The Network fee line of the file forms: nothing before a file is picked, then
// the fee of every transaction the upload takes at the file's real size. What a
// form says about the balance is in uploadFeeAndFunds.forms.test.jsx.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { AttachContentForm } from '../../../packages/core/src/shared/routes/AttachContentForm.jsx';
import { PublishFileForm } from '../../../packages/core/src/shared/routes/PublishFileForm.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { compiledPayloadByteLen } from '../../../packages/core/src/flows/envelopeSelection.js';
import { publicFileCompiledBytes, uploadMethodSizes } from '../../../packages/core/src/flows/uploadMethod.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const CHAIN = 'bitcoin-mainnet';
const HD = {
    id: 'address-1',
    address: 'bc1qpublishpublishpublishpublishpublishpub',
    publicKey: `02${'11'.repeat(32)}`,
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
};
const descriptor = defaultRegistry().get(CHAIN);
const FILE = { name: 'art.txt', type: 'text/plain' };
const FILE_BYTES = 2000;
const NORMAL_RATE = 6;

afterEach(() => { cleanup(); __clearTokenInfoCache(); });

const coins = (sats) => (sats / 1e8).toFixed(8).replace(/\.?0+$/, '');
const uploadBytes = (method, bytes = FILE_BYTES) => uploadMethodSizes({
    compiledBytes: publicFileCompiledBytes({ ...FILE, title: '', memo: '' }, bytes), descriptor,
})[method];

function messagingFor(extra = {}, balance = '100000000') {
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [HD] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: { id: HD.id } }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        getAddressBalances: vi.fn().mockResolvedValue({ native: { tick: 'BTC', quantity: balance, divisibility: 8 }, tokens: [] }),
        getTokenInfo: vi.fn().mockResolvedValue({
            chainId: CHAIN, tick: 'ART', divisibility: 0, locks: {}, creator: HD.address, owner: HD.address, actionIndex: '7',
        }),
        preflight: vi.fn().mockResolvedValue({ verdict: 'pass', findings: [] }),
        ...extra,
    };
    return new Proxy(target, {
        get(value, property) {
            return property in value ? value[property] : vi.fn().mockResolvedValue({});
        },
    });
}

const mount = (form, messaging) => render(<MessagingProvider shell="web" messaging={messaging}>{form}</MessagingProvider>);
const publishForm = <PublishFileForm walletId="wallet-1" onBack={() => {}} />;

const feeSection = () => document.querySelector('[data-form-section="fee"]');
const feeToggle = () => feeSection().querySelector('[data-form-section-toggle]');
async function openFees() {
    await waitFor(() => expect(feeSection()).toBeTruthy());
    if (feeToggle().getAttribute('aria-expanded') !== 'true') fireEvent.click(feeToggle());
    await waitFor(() => expect(document.querySelector('[data-fees-row="network"]')).toBeTruthy());
}
const feeLine = () => document.querySelector('[data-fees-row="network"] [role="status"]').textContent;

async function pickFile(label = 'File to publish', size = FILE_BYTES) {
    fireEvent.change(await screen.findByLabelText(label), {
        target: { files: [new File([new Uint8Array(size)], FILE.name, { type: FILE.type })] },
    });
    await waitFor(() => expect(screen.getAllByDisplayValue(FILE.name).length).toBeGreaterThan(0));
    await act(async () => {});
}

describe('Publish File, the Network fee line', () => {
    it('shows no amount before a file is picked, open or closed', async () => {
        mount(publishForm, messagingFor());
        await waitFor(() => expect(feeSection()).toBeTruthy());
        expect(feeToggle().textContent).not.toMatch(/\d/);
        await openFees();
        expect(feeLine()).toBe('Shown once you pick a file');
    });

    it('counts both transactions at the real size, and follows the upload method and the speed', async () => {
        mount(publishForm, messagingFor());
        await openFees();
        await pickFile();
        await waitFor(() => expect(feeLine()).toContain(coins(uploadBytes('taproot') * NORMAL_RATE)));

        fireEvent.click(screen.getByRole('button', { name: /^Upload method: / }));
        fireEvent.click(screen.getByRole('option', { name: /^Standard/ }));
        await waitFor(() => expect(feeLine()).toContain(coins(uploadBytes('standard') * NORMAL_RATE)));

        fireEvent.click(within(feeSection()).getByRole('button', { name: 'Fast', hidden: true }));
        await waitFor(() => expect(feeLine()).toContain(coins(uploadBytes('standard') * 2 * NORMAL_RATE)));
    });

    it('prices a typed rate over the whole upload and composes at it', async () => {
        const composeForConfirm = vi.fn(() => new Promise(() => {}));
        mount(publishForm, messagingFor({ composeForConfirm }));
        await openFees();
        await pickFile();
        const vbytes = uploadBytes('taproot');
        await waitFor(() => expect(feeLine()).toContain(coins(vbytes * NORMAL_RATE)));
        fireEvent.click(screen.getByLabelText(/^Edit fee rate/, { selector: 'button' }));
        fireEvent.change(screen.getByLabelText(/^Custom fee rate/, { selector: 'input' }), { target: { value: '9' } });
        await waitFor(() => expect(feeLine()).toContain(coins(vbytes * 9)));
        fireEvent.click(screen.getByRole('button', { name: 'Publish File' }));
        await waitFor(() => expect(composeForConfirm).toHaveBeenCalled());
        expect(composeForConfirm.mock.calls[0][0].encoderOpts.feePerKb).toBe(9000);
    });
});

describe('Attach Artwork, the Network fee line', () => {
    it('adds the transaction that links the artwork to its token', async () => {
        mount(<AttachContentForm walletId="wallet-1" chainId={CHAIN} tick="ART" issuerAddress={HD.address} onBack={() => {}} />, messagingFor());
        await openFees();
        expect(feeLine()).not.toMatch(/\d/);
        await waitFor(() => expect(screen.getByLabelText('From address')).toHaveValue(HD.address));
        fireEvent.change(screen.getByLabelText('Choose file to attach'), { target: { files: [new File([new Uint8Array(FILE_BYTES)], FILE.name, { type: FILE.type })] } });
        const link = uploadMethodSizes({
            compiledBytes: compiledPayloadByteLen('LINK|0|BTC|9999999999|BTC|9999999999'), descriptor,
        }).standard;
        expect(link).toBeGreaterThan(100);
        await waitFor(() => expect(feeLine()).toContain(coins((uploadBytes('taproot') + link) * NORMAL_RATE)));
    });
});
