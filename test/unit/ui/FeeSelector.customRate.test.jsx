// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
    customFeeEstimate, displayRateToSettingsCustom, estimateNativeSendFeeTiers, settingsCustomToDisplayRate,
} from '../../../packages/core/src/flows/feeEstimate.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { FeeSelector } from '../../../packages/core/src/ui/FeeSelector.jsx';

const chainRegistry = defaultRegistry();

function Harness({ chainId, onPick }) {
    const [value, setValue] = useState({ mode: 'normal' });
    return (
        <FeeSelector
            chainId={chainId}
            tiers={estimateNativeSendFeeTiers({ chainId, chainRegistry })}
            value={value}
            onChange={(next) => { onPick(next); setValue(next); }}
            customEstimate={value.mode === 'custom'
                ? customFeeEstimate({ chainId, chainRegistry, rate: value.customRate })
                : null}
            lineLabel="Network fee"
        />
    );
}

const line = () => document.querySelector('[data-fees-row="network"]');

describe('Custom takes a fee rate', () => {
    it.each([
        ['bitcoin-mainnet', 'sat/vB', '2.5', 2.5, '0.00000625'],
        ['litecoin-mainnet', 'sat/vB', '3', 3, '0.0000075'],
        ['dogecoin-mainnet', 'DOGE/kB', '0.035', 0.035, '0.00875'],
    ])('on %s in %s, and shows what it costs', (chainId, unit, typed, rate, cost) => {
        const onPick = vi.fn();
        render(<Harness chainId={chainId} onPick={onPick} />);
        fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } });
        const editor = screen.getByRole('textbox', { name: `Custom fee rate (${unit})` });
        expect(screen.getAllByRole('textbox')).toHaveLength(1);
        fireEvent.change(editor, { target: { value: typed } });
        expect(onPick).toHaveBeenLastCalledWith({ mode: 'custom', customRate: rate });
        expect(line()).toHaveTextContent(cost);
        expect(editor).toHaveValue(typed);
    });

    // The encoder takes whole base units per kB: three places on sat/vB, eight on DOGE/kB.
    it.each([
        ['bitcoin-mainnet', '1.00051', 1.001, '0.00000251'],
        ['litecoin-mainnet', '2.00049', 2, '0.000005'],
        ['litecoin-mainnet', '2.5', 2.5, '0.00000625'],
        ['dogecoin-mainnet', '0.03500001', 0.03500001, '0.00875001'],
    ])('on %s takes %s at the encoder\'s precision, for the cost, the signed rate and the field', (chainId, typed, rate, cost) => {
        const onPick = vi.fn();
        render(<Harness chainId={chainId} onPick={onPick} />);
        fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } });
        const editor = screen.getByRole('textbox');
        for (let end = 1; end <= typed.length; end += 1) {
            fireEvent.change(editor, { target: { value: typed.slice(0, end) } });
            expect(editor).toHaveValue(typed.slice(0, end));
        }
        expect(onPick).toHaveBeenLastCalledWith({ mode: 'custom', customRate: rate });
        expect(line()).toHaveTextContent(cost);
        const { unit } = estimateNativeSendFeeTiers({ chainId, chainRegistry });
        expect(settingsCustomToDisplayRate(unit, displayRateToSettingsCustom(unit, rate))).toBe(rate);
        fireEvent.blur(editor);
        expect(editor).toHaveValue(String(rate));
    });

    it('still refuses a rate with more places than it reads', () => {
        const onPick = vi.fn();
        render(<Harness chainId="bitcoin-mainnet" onPick={onPick} />);
        fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } });
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '2.123456789' } });
        expect(screen.getByRole('alert')).toHaveTextContent(/decimal places/);
        expect(onPick).toHaveBeenLastCalledWith({ mode: 'custom', customRate: 2.123456789 });
    });

    it('starts from the rate of the speed whose amount was selected', () => {
        const onPick = vi.fn();
        render(<Harness chainId="bitcoin-mainnet" onPick={onPick} />);
        fireEvent.change(screen.getByRole('slider'), { target: { value: '2' } });
        fireEvent.click(screen.getByRole('button', { name: 'Edit fee rate (sat/vB)' }));
        expect(onPick).toHaveBeenLastCalledWith({ mode: 'custom', customRate: 12 });
        expect(screen.getByRole('textbox')).toHaveFocus();
    });

    it('refuses a rate above the limit and keeps the typed text', () => {
        render(<Harness chainId="bitcoin-mainnet" onPick={vi.fn()} />);
        fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } });
        const editor = screen.getByRole('textbox');
        fireEvent.change(editor, { target: { value: '5000' } });
        fireEvent.blur(editor);
        expect(editor).toHaveValue('5000');
        expect(screen.getByRole('alert')).toHaveTextContent(/no higher than/);
    });
});
