// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// An action the host could not read back from the composed transaction cannot
// be approved, and the page never fills the gap with what the form asked for.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ActionConfirmScreen } from '../../../packages/core/src/shared/components/ActionConfirmScreen.jsx';
import { approveSettle } from '../../../packages/core/src/shared/utils/approveSettle.js';

const REFUSAL = "We couldn't read this action from the composed transaction. It can't be approved. Go back and try again.";
const SOURCE = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const RECIPIENT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

function mount(composed, props = {}) {
    const approve = vi.fn(async () => {});
    render(
        <ActionConfirmScreen
            confirmAction={{
                phase: 'ready', report: null, acknowledged: new Set(), acknowledge() {}, canApprove: true,
                approve, reject() {}, error: null, source: SOURCE,
                composed: { chainId: 'bitcoin-mainnet', networkFeeSats: 1200, action: 'SEND', actionString: 'SEND|0|x', ...composed },
            }}
            chainLabel="Bitcoin"
            signerReady
            password=""
            onPasswordChange={() => {}}
            summary={{
                verb: 'Send', amount: '4321', ticker: 'PEPECASH', direction: 'out', recipient: RECIPIENT,
                facts: [{ label: 'Memo', value: 'form memo' }],
            }}
            {...props}
        />,
    );
    return { approve };
}

const settle = approveSettle.ms;
afterEach(() => {
    cleanup();
    approveSettle.ms = settle;
});

describe('ActionConfirmScreen with an action the host could not read', () => {
    it.each([['null', { decoded: null }], ['undefined', { decoded: undefined }]])('refuses approval when the decode is %s', (_name, composed) => {
        approveSettle.ms = 0;
        const { approve } = mount(composed);
        expect(screen.getByTestId('confirm-refusal').textContent).toBe(REFUSAL);

        fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
        expect(approve).not.toHaveBeenCalled();
        expect(screen.getByTestId('confirm-blocked').textContent).toBe(REFUSAL);
    });

    it('shows nothing the form asked for as if it had been read', () => {
        mount({ decoded: null });
        const text = document.body.textContent;
        for (const formText of ['4321', '4,321', 'PEPECASH', RECIPIENT, 'form memo']) expect(text).not.toContain(formText);
    });

    it('asks for no password when there is nothing to approve', () => {
        mount({ decoded: null }, { signerReady: false });
        expect(document.querySelector('input[type="password"]')).toBeNull();
    });

    it('approves a readable action as before', () => {
        approveSettle.ms = 0;
        const { approve } = mount({ decoded: { summary: 'Send 4321 PEPECASH', details: [], warnings: [] } });
        expect(screen.queryByTestId('confirm-refusal')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
        expect(approve).toHaveBeenCalledOnce();
    });
});
