// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// G113: Speed and Fees has one custom fee editor, the fee rate. Sliding to
// Custom opens it on a line of its own, right above what the transaction
// costs; no second fee or rate box ever appears.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useMemo, useState } from 'react';

import { customFeeEstimate, estimateNativeSendFeeTiers } from '../../../packages/core/src/flows/feeEstimate.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { FeeSection } from '../../../packages/core/src/shared/components/formStandard/index.js';
import { feeForRate } from '../../helpers/customNetworkFee.js';

vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({ settings: { fiatCurrency: 'USD' } }),
}));

const registry = defaultRegistry();
const CHAIN = 'bitcoin-mainnet';

afterEach(cleanup);

function SpeedAndFees({ onPick }) {
    const tiers = useMemo(() => estimateNativeSendFeeTiers({ chainId: CHAIN, chainRegistry: registry }), []);
    const [value, setValue] = useState({ mode: 'normal' });
    const customEstimate = value.mode === 'custom'
        ? customFeeEstimate({ chainId: CHAIN, chainRegistry: registry, rate: value.customRate })
        : null;
    return (
        <FeeSection
            defaultOpen
            chainId={CHAIN}
            coinTicker="BTC"
            tiers={tiers}
            value={value}
            onChange={(next) => { onPick?.(next); setValue(next); }}
            customEstimate={customEstimate}
            fees={{ quote: { known: true, free: false, amount: '10' }, pending: false }}
        />
    );
}

const section = () => document.querySelector('[data-form-section="fee"]');
const textInputs = () => Array.from(section().querySelectorAll('input:not([type="range"])'));
const networkLine = () => section().querySelector('[data-fees-row="network"]');
const rateLine = () => section().querySelector('[data-fees-row="rate"]');

describe('Speed and Fees custom fee editor (G113)', () => {
    it('opens the fee rate on a line of its own right above the cost, and no second fee input', () => {
        render(<SpeedAndFees />);
        expect(textInputs()).toHaveLength(0);
        expect(rateLine()).toBeNull();

        fireEvent.change(screen.getByRole('slider', { name: 'Network fee' }), { target: { value: '3' } });

        const inputs = textInputs();
        expect(inputs).toHaveLength(1);
        const editor = screen.getByRole('textbox', { name: 'Custom fee rate (sat/vB)' });
        expect(inputs[0]).toBe(editor);
        expect(rateLine()).toContainElement(editor);
        expect(rateLine()).toHaveTextContent('Fee rate');
        expect(rateLine()).toHaveTextContent('sat/vB');
        expect(rateLine().nextElementSibling).toBe(networkLine());
        expect(editor).toHaveFocus();
        const normalRate = estimateNativeSendFeeTiers({ chainId: CHAIN, chainRegistry: registry }).normal.rateValue;
        expect(editor).toHaveValue(String(normalRate));
        expect(networkLine()).toHaveTextContent(feeForRate(normalRate, CHAIN));
    });

    it('keeps the rate open after it was typed and shows what it costs', () => {
        const onPick = vi.fn();
        render(<SpeedAndFees onPick={onPick} />);
        fireEvent.change(screen.getByRole('slider', { name: 'Network fee' }), { target: { value: '3' } });

        const editor = screen.getByRole('textbox', { name: 'Custom fee rate (sat/vB)' });
        fireEvent.change(editor, { target: { value: '25' } });
        expect(onPick).toHaveBeenLastCalledWith({ mode: 'custom', customRate: 25 });
        expect(screen.getByRole('slider', { name: 'Network fee' })).toHaveAttribute('aria-valuetext', 'Custom: 25 sat/vB');
        expect(networkLine()).toHaveTextContent(feeForRate(25, CHAIN));

        fireEvent.blur(editor);
        expect(textInputs()).toEqual([editor]);
        expect(editor).toHaveValue('25');
        expect(networkLine().querySelector('button[aria-label^="Edit"]')).toBeNull();
    });

    it('closes the editor when the slider leaves Custom', () => {
        render(<SpeedAndFees />);
        const slider = screen.getByRole('slider', { name: 'Network fee' });
        fireEvent.change(slider, { target: { value: '3' } });
        expect(textInputs()).toHaveLength(1);

        fireEvent.change(slider, { target: { value: '2' } });
        expect(textInputs()).toHaveLength(0);
        expect(slider.getAttribute('aria-valuetext')).toMatch(/^Fast:/);
    });
});
