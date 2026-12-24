// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { setLocale } from '../../../packages/core/src/i18n/index.js';
import es from '../../../packages/core/src/i18n/locales/es/alerts.js';

const PAYER = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

vi.mock('../../../packages/core/src/shared/hooks/useCoinpayObligations.js', () => ({
    useCoinpayObligations: () => ({
        obligations: [{
            chainId: 'bitcoin-mainnet', address: PAYER, payeeAddress: PAYER, orderMatchActionIndex: '7',
            coinAmount: '0.0015', expiration: Math.floor(Date.now() / 1000) + 7200, attention: 'autopay-cannot-sign',
        }],
        incomplete: false, scanning: false, error: null, refresh: vi.fn(),
    }),
}));
vi.mock('../../../packages/core/src/shared/hooks/useNetworkOffline.js', () => ({
    useNetworkOffline: () => ({ offline: false, recheck: vi.fn() }),
}));

const { ObligationsView } = await import('../../../packages/core/src/shared/routes/ObligationsView.jsx');

afterEach(async () => {
    cleanup();
    await act(async () => { await setLocale('en'); });
});

it('says why auto pay cannot pay in the chosen language, on the row and in its name', async () => {
    await setLocale('es');
    const messaging = {
        getSettings: async () => ({ language: 'es' }),
        getAutopayStatus: async () => null,
        getCoinpayMatchSides: async () => ({}),
        getActionByIndex: vi.fn(),
    };
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <ObligationsView walletId="w1" onPay={vi.fn()} onBack={() => {}} />
        </MessagingProvider>,
    );
    const copy = es['alerts.paymentDue.autoPayCannotSign'];
    const row = await screen.findByRole('button', { name: (name) => name.includes(copy) });
    expect(row.textContent).toContain(copy);
    expect(document.body.textContent).not.toContain("Auto Pay can't sign");
});
