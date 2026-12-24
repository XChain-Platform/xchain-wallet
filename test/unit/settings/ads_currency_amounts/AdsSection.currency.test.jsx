// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Settings > Automatic Donations, its summary row's amounts and the onboarding
// notice in currencies other than USD: defaults, presets, bounds and patches.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { updateSettings } from '../../../../packages/core/src/flows/settings.js';
import { createDefaultSettings, deflateSettings, inflateSettings } from '../../../../packages/core/src/schemas/settings.js';
import { selectOption } from '../../../helpers/selectOption.js';

let settings;
let update;

vi.mock('../../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({ settings, loading: false, error: null, update }),
}));

const { AdsSection } = await import('../../../../packages/core/src/shared/components/settings/AdsSection.jsx');
const { AdsNotice } = await import('../../../../packages/core/src/shared/components/AdsNotice.jsx');

function show(fiatCurrency, ads = {}) {
    settings = inflateSettings({ schemaVersion: 5, fiatCurrency, ads });
    update = vi.fn(async () => settings);
    render(<AdsSection />);
}
const row = (id) => document.querySelector(`[data-settings-row-id="${id}"]`);
const trigger = (id) => within(row(id)).getByRole('combobox');
function optionsOf(id) {
    fireEvent.click(trigger(id));
    return Array.from(document.querySelectorAll('[role="option"]')).map((o) => o.textContent.trim());
}
function type(field, value) {
    const input = screen.getByTestId(`ads-custom-${field}`);
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
}

afterEach(cleanup);

describe('the page on the default amounts', () => {
    it.each([
        ['JPY', '¥5.00', '¥500.00'],
        ['INR', '₹4.00', '₹400.00'],
    ])('shows the %s defaults before and after the first send', (code, perTransaction, sendAt) => {
        for (const ads of [{}, { currency: code, queued: '3.45' }]) {
            show(code, ads);
            expect(screen.getByTestId('ads-hero')).toHaveTextContent(`${perTransaction} per transaction`);
            expect(screen.getByTestId('ads-hero')).toHaveTextContent(`When the total reaches ${sendAt}`);
            expect(screen.queryByTestId('ads-custom-perTransaction')).toBeNull();
            expect(screen.queryByTestId('ads-custom-sendAt')).toBeNull();
            fireEvent.click(screen.getByRole('button', { name: 'About Send at' }));
            expect(document.body).toHaveTextContent(`The default is ${sendAt}, about 100 transactions`);
            cleanup();
        }
    });

    it('shows a won queue in won', () => {
        show('USD', { currency: 'KRW', queued: '50' });
        expect(screen.getByTestId('ads-hero')).toHaveTextContent('₩50.00 per transaction');
        expect(optionsOf('ads-per-transaction')).toEqual(['None', '₩10', '₩50', '₩100', '₩300', 'Custom']);
    });

    it('offers yen presets', () => {
        show('JPY');
        expect(optionsOf('ads-per-transaction')).toEqual(['None', '¥1', '¥5', '¥15', '¥40', 'Custom']);
        cleanup();
        show('JPY');
        expect(optionsOf('ads-send-at')).toEqual(['¥500', '¥1,500', '¥4,000', '¥7,500', '¥15,000', 'Custom']);
    });
});

describe('what the page saves', () => {
    it('sends both amounts when the pick moves the queue to yen, and yen alone afterwards', async () => {
        show('JPY');
        selectOption(trigger('ads-send-at'), '1500');
        expect(update).toHaveBeenCalledWith({ ads: { perTransaction: '5', sendAt: '1500', currency: 'JPY' } });
        let stored = deflateSettings(settings);
        const vault = { settings: { get: async () => inflateSettings(stored), put: async (s) => { stored = deflateSettings(s); } } };
        await updateSettings(vault, update.mock.calls[0][0]);
        expect(stored.ads).toEqual({ sendAt: '1500', currency: 'JPY' });
        cleanup();
        show('JPY', { currency: 'JPY', queued: '5' });
        selectOption(trigger('ads-send-at'), '1500');
        expect(update).toHaveBeenCalledWith({ ads: { sendAt: '1500', currency: 'JPY' } });
    });

    it('takes a yen amount up to the yen cap and names the bounds past it', () => {
        show('JPY');
        selectOption(trigger('ads-per-transaction'), 'custom');
        type('perTransaction', '1501');
        expect(update).not.toHaveBeenCalled();
        expect(row('ads-per-transaction')).toHaveTextContent('Enter an amount from 0 to ¥1,500.00');
        type('perTransaction', '1500');
        expect(update).toHaveBeenCalledWith({ ads: { perTransaction: '1500', sendAt: '500', currency: 'JPY' } });
        selectOption(trigger('ads-send-at'), 'custom');
        type('sendAt', '99');
        expect(row('ads-send-at')).toHaveTextContent('Enter an amount from ¥100.00 to ¥1,500,000.00');
    });
});

describe("a user's own amounts", () => {
    it('stay in USD on the page when the display currency is yen', () => {
        show('JPY', { perTransaction: '0.1' });
        expect(screen.getByTestId('ads-hero')).toHaveTextContent('$0.10 per transaction');
        selectOption(trigger('ads-send-at'), '10');
        expect(update).toHaveBeenCalledWith({ ads: { sendAt: '10', currency: 'USD' } });
    });

    it('below the yen bounds open as Custom and are not refused when left alone', () => {
        show('JPY', { currency: 'JPY', sendAt: '10', queued: '9' });
        expect(screen.getByTestId('ads-custom-sendAt').value).toBe('10');
        fireEvent.blur(screen.getByTestId('ads-custom-sendAt'));
        expect(row('ads-send-at')).not.toHaveTextContent('Enter an amount');
        expect(update).not.toHaveBeenCalled();
    });
});

describe('the onboarding notice', () => {
    it.each([['JPY', '¥5.00', '¥500.00'], ['EUR', '€0.05', '€5.00'], ['USD', '$0.05', '$5.00']])(
        'names the %s defaults',
        (code, perTransaction, sendAt) => {
            settings = { ...createDefaultSettings(), fiatCurrency: code };
            render(<AdsNotice onContinue={() => {}} />);
            expect(document.body).toHaveTextContent(`adds ${perTransaction} to one queue, and when the queue reaches ${sendAt}`);
        },
    );
});
