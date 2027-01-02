// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// A file in several parts names its cost in three places: the red box under the
// file, the Network fee line and the review page. All three name one sum, and
// it is the sum for the bytes and the manifest the publisher stores.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { multipartFundingFee } from '../../../packages/core/src/flows/uploadFunds.js';
import { multipartPairSizes } from '../../../packages/core/src/flows/uploadMethod.js';
import { artworkLinkVbytes } from '../../../packages/core/src/flows/uploadNetworkFee.js';
import { planMultipartFile, quoteMultipartFile } from '../../../packages/core/src/flows/multipartFilePlan.js';
import { multipartQuoteLanes } from '../../../packages/core/src/flows/multipartQuoteLanes.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { AttachContentForm } from '../../../packages/core/src/shared/routes/AttachContentForm.jsx';
import { GatedPublishForm } from '../../../packages/core/src/shared/routes/GatedPublishForm.jsx';
import { PublishFileForm } from '../../../packages/core/src/shared/routes/PublishFileForm.jsx';
import { resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const CHAIN = 'bitcoin-mainnet';
const RATE = 2.5;
const COIN = defaultRegistry().get(CHAIN);
const ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const SOURCE = {
    id: 'addr-1', address: ADDRESS, publicKey: `02${'11'.repeat(32)}`, derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd', signerId: 'signer-1', addressType: 'p2wpkh',
};
const messaging = new Proxy({
    getAddressesByChain: async () => ({ [CHAIN]: [SOURCE] }),
    getActiveAddresses: async () => ({ [CHAIN]: SOURCE }),
    getSettings: async () => ({ walletMode: 'full', fees: { [CHAIN]: { strategy: 'custom', customSatsPerKb: RATE * 1000 } } }),
    signerReady: async () => ({ ready: true }),
    getSignerStatus: async () => ({ status: 'unlocked' }),
    getGenesisForToken: async () => ({ action_index: 7 }),
    getTokenInfo: async () => ({ creator: ADDRESS, divisibility: 8 }),
    getAddressBalances: async () => ({ native: { tick: 'BTC', quantity: '1000', divisibility: 8 }, tokens: [] }),
    fileMultipart: async () => ({}),
    listPendingFileUploads: async () => ({ uploads: [] }),
}, { get: (object, property) => object[property] ?? vi.fn().mockResolvedValue([]) });

const noise = (size) => {
    let x = 123456789;
    return Uint8Array.from({ length: size }, () => {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        return x & 0xff;
    });
};
const sats = (text) => {
    const found = /(\d+(?:\.\d+)?)\s*BTC/.exec(text || '');
    return found ? Math.round(Number(found[1]) * 1e8) : null;
};
const feeLine = () => sats(document.querySelector('[data-fees-row="network"] [role="status"]')?.textContent);
const redBox = () => sats(/(?:must hold about|sets aside up to about) ([\s\S]*)/.exec(screen.queryByTestId('upload-funds')?.textContent || '')?.[1]);

afterEach(() => { cleanup(); resetWalletModes(); });


// What the publisher would quote for this file, the funding transactions included.
async function publishedSum({ bytes, name, gated }) {
    const meta = { name, type: 'image/png', title: '', memo: '' };
    const gate = gated ? { ticker: 'GATE', minAmount: '', key: new Uint8Array(32), iv: new Uint8Array(12) } : null;
    const plan = await planMultipartFile(bytes, meta, { carrier: 'standard', gate });
    const quote = quoteMultipartFile(plan, RATE, multipartQuoteLanes({ descriptor: COIN }).standard, multipartPairSizes(COIN));
    return { parts: plan.totalParts, sum: quote.fundingTotal + multipartFundingFee({ quote, descriptor: COIN, perByte: RATE }) };
}

const FORMS = {
    publish: { ui: <PublishFileForm walletId="w" onBack={() => {}} />, input: 'File to publish', submit: 'Publish File' },
    gated: { ui: <GatedPublishForm walletId="w" chainId={CHAIN} tick="GATE" issuerAddress={ADDRESS} onBack={() => {}} />, input: 'File to publish', submit: 'Publish File', gated: true },
    artwork: { ui: <AttachContentForm walletId="w" chainId={CHAIN} tick="ART" issuerAddress={ADDRESS} onBack={() => {}} />, input: 'Choose file to attach', submit: 'Attach Artwork', after: Math.ceil(RATE * artworkLinkVbytes({ descriptor: COIN, coinTicker: 'BTC' })) },
};
const LONG = `${'n'.repeat(200)}.png`;
const text = (size) => noise(size).map((byte) => 97 + (byte & 15));

describe('a file in several parts: the red box, the fee line and the review name one sum', () => {
    it.each([
        ['publish', 'plain', noise(30_000)],
        ['publish', 'compressible', text(60_000)],
        ['publish', 'very compressible', new Uint8Array(30_000)],
        ['publish', 'renamed', noise(30_000), LONG],
        ['publish', 'large plain', noise(400_000)],
        ['publish', 'large compressible', text(500_000)],
        ['publish', 'large very compressible', new Uint8Array(400_000)],
        ['publish', 'large renamed', noise(400_000), LONG],
        ['publish', 'many-wave', noise(900_000)],
        ['gated', 'encrypted', noise(30_000)],
        ['gated', 'encrypted compressible', text(60_000)],
        ['gated', 'encrypted very compressible', new Uint8Array(30_000)],
        ['gated', 'encrypted renamed', noise(30_000), LONG],
        ['artwork', 'plain', noise(30_000)],
        ['artwork', 'very compressible', new Uint8Array(30_000)],
        ['artwork', 'renamed', noise(30_000), LONG],
    ])('%s: %s', async (form, _kind, bytes, name = 'art.png') => {
        const { ui, input, submit, gated = false, after = 0 } = FORMS[form];
        render(<MessagingProvider shell="web" messaging={messaging}>{ui}</MessagingProvider>);
        const field = await screen.findByLabelText(input);
        const method = () => screen.getByRole('button', { name: /^Upload method: / });
        await waitFor(() => expect(method()).toHaveTextContent('Taproot upload'));
        const toggle = document.querySelector('[data-form-section="fee"] [data-form-section-toggle]');
        if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
        const file = new File([bytes], 'art.png', { type: 'image/png' });
        file.stream = () => new Response(bytes).body;
        fireEvent.change(field, { target: { files: [file] } });
        const nameField = await screen.findByRole('textbox', { name: 'File name' });
        fireEvent.click(method());
        fireEvent.click(screen.getByRole('option', { name: /^Standard/ }));
        if (name !== 'art.png') fireEvent.change(nameField, { target: { value: name } });

        const { parts, sum } = await publishedSum({ bytes, name, gated });
        await waitFor(() => expect(method()).toHaveTextContent(`${parts} parts`));
        await waitFor(() => expect(redBox()).toBe(sum + after), { timeout: 3000 });
        expect(feeLine()).toBe(sum + after);

        fireEvent.click(screen.getByRole('button', { name: submit }));
        // The artwork's LINK has a review of its own.
        expect(sats((await screen.findByTestId('review-upload-fee')).textContent)).toBe(sum);
        expect(screen.getByTestId('review-upload-method')).toHaveTextContent(`${parts} parts`);
    });
});
