// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
    afterEach, describe, expect, it, vi,
} from 'vitest';
import {
    cleanup, fireEvent, screen, waitFor,
} from '@testing-library/react';
import { resetAdvancedStore } from '../../../packages/core/src/shared/components/formStandard/advancedOptions.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';
import { fillNativeSend, mountSend } from './sendInputHarness.jsx';

const COINS = [
    { txid: '11'.repeat(32), vout: 0, value: 1_000_000, scriptPubKey: '0014aa' },
    { txid: '22'.repeat(32), vout: 0, value: 50_000_000, scriptPubKey: '0014bb' },
];

afterEach(() => {
    cleanup();
    resetAdvancedStore();
    vi.restoreAllMocks();
});

const ALL = 'Every coin at this address is set aside for an unfinished large send. Open Large Send to finish or end it, then try again.';

function mountWith(native, methods = {}) {
    return mountSend({
        ...methods,
        getAddressBalances: vi.fn().mockResolvedValue({
            native: { tick: 'BTC', divisibility: 8, ...native }, tokens: [],
        }),
    });
}

describe('Send while a saved upload sets coins aside', () => {
    const EVERY = 'Every coin at this address is set aside for an unfinished upload. Open Publish File and choose Continue or Discard, then try again.';
    const MAX = 'The coins for this payment are set aside for an unfinished upload, so Max has no coins to use. Open Publish File and choose Continue or Discard.';

    it('refuses an address without a free coin with one message', async () => {
        const messaging = mountWith({ quantity: '0', heldForUpload: '900' }, {
            quoteMaxSendable: vi.fn().mockResolvedValue({ maxSats: '0', coinsHeld: true, heldForUpload: true }),
        });
        await fillNativeSend('0.1');
        await screen.findByText(EVERY);
        for (const name of ['Use max available amount', 'Send']) {
            fireEvent.click(screen.getByRole('button', { name }));
            await waitFor(() => expect(screen.getByRole('button', { name: 'Use max available amount' })).toBeEnabled());
            expect(screen.getAllByText(/set aside/)).toHaveLength(1);
            expect(screen.queryByText(/Amount exceeds|This address holds no BTC|Max has no coins/)).toBeNull();
        }
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
    });

    it('says why the free coins do not cover an amount', async () => {
        mountWith({ quantity: '1000000', heldForUpload: '900' });
        await fillNativeSend('0.1');
        expect((await screen.findAllByText(/This is more than the free coins at this address\. The other coins are set aside for an unfinished upload\./)).length).toBeGreaterThan(0);
    });

    it('says why Max has no coins', async () => {
        mountWith({ quantity: '1000000' }, {
            quoteMaxSendable: vi.fn().mockResolvedValue({ maxSats: '0', coinsHeld: true, heldForUpload: true }),
        });
        await fillNativeSend('0.001');
        fireEvent.click(screen.getByRole('button', { name: 'Use max available amount' }));
        expect((await screen.findAllByText(MAX)).length).toBeGreaterThan(0);
    });
});

describe('Send while a large send sets coins aside', () => {
    it('says why an address without a free coin cannot pay', async () => {
        mountWith({ quantity: '0', heldForLargeSend: true });
        await fillNativeSend('0.1');
        expect(await screen.findAllByText(ALL)).toHaveLength(1);
        expect(screen.queryByText(/Amount exceeds the available balance/)).toBeNull();
        expect(screen.queryByText(/This address holds no BTC/)).toBeNull();
        expect(screen.queryByText(/more than the free coins/)).toBeNull();
    });

    it('refuses Send alone with that one message', async () => {
        const messaging = mountWith({ quantity: '0', heldForLargeSend: true });
        await fillNativeSend('0.1');
        await screen.findByText(ALL);
        fireEvent.click(screen.getByRole('button', { name: 'Send' }));
        await new Promise((resolve) => { setTimeout(resolve, 50); });
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
        expect(screen.getAllByRole('alert')).toHaveLength(1);
        expect(screen.getByRole('alert')).toHaveTextContent(ALL);
    });

    it('refuses Send and Max with that same one message', async () => {
        const messaging = mountWith({ quantity: '0', heldForLargeSend: true }, {
            quoteMaxSendable: vi.fn().mockResolvedValue({ maxSats: '0', coinsHeld: true, heldForLargeSend: true }),
        });
        await fillNativeSend('0.1');
        await screen.findByText(ALL);
        for (const name of ['Use max available amount', 'Send']) {
            fireEvent.click(screen.getByRole('button', { name }));
            await waitFor(() => expect(screen.getByRole('button', { name: 'Use max available amount' })).toBeEnabled());
            expect(screen.getAllByText(/set aside/)).toHaveLength(1);
            expect(screen.queryByText(/Amount exceeds|Max has no coins|must be a positive/)).toBeNull();
        }
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
    });

    it('says why the free coins do not cover an amount', async () => {
        mountWith({ quantity: '1000000', heldForLargeSend: true });
        await fillNativeSend('0.1');
        expect((await screen.findAllByText(/This is more than the free coins at this address\. The other coins are set aside/)).length).toBeGreaterThan(0);
    });

    it('judges a chosen coin by itself, not by the free coins', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const refused = Object.assign(new Error('A coin this transaction needs is set aside for an unfinished large send. Choose other coins, or open Large Send to finish or end it.'), { name: 'CoinsHeldError' });
        const messaging = mountWith({ quantity: '1000000', heldForLargeSend: true }, {
            getAddressUtxos: vi.fn().mockResolvedValue({ utxos: COINS }),
            composeForConfirm: vi.fn().mockRejectedValue(refused),
        });
        await fillNativeSend('0.1');
        expect(await screen.findByText(/more than the free coins/)).toBeInTheDocument();
        fireEvent.click(screen.getByText('Advanced', { selector: '[data-form-section-title]' }));
        const coinControl = screen.getByRole('switch', { name: 'Coin control enabled' });
        await waitFor(() => expect(coinControl).not.toBeDisabled());
        fireEvent.click(coinControl);
        fireEvent.click(screen.getByRole('checkbox', { name: /0\.5 BTC/ }));

        expect(screen.queryByText(/more than the free coins/)).toBeNull();
        expect(screen.getByText(/^0\.01 BTC available/i)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Send' }));
        expect(await screen.findAllByText(/A coin this transaction needs is set aside/)).toHaveLength(1);
        expect(messaging.composeForConfirm.mock.calls[0][0].utxos).toEqual([COINS[1]]);
    });

    it('keeps the plain wording when no coin is set aside', async () => {
        mountWith({ quantity: '1000000' });
        await fillNativeSend('0.1');
        expect((await screen.findAllByText(/Amount exceeds the available balance/)).length).toBeGreaterThan(0);
        expect(screen.queryByText(/set aside/)).toBeNull();
    });

    it('shows the refusal of a held coin as it is, and that nothing was signed', () => {
        const sentence = 'A coin this transaction needs is set aside for an unfinished large send. Choose other coins, or open Large Send to finish or end it.';
        const refused = Object.assign(new Error(sentence), { name: 'CoinsHeldError' });
        expect(submitFailureMessage(refused, { verb: 'send', fallback: "Couldn't send." })).toBe(`${sentence} Nothing was signed.`);
    });
});
