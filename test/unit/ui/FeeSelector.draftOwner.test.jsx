// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => ({ settings: null, listeners: new Set() }));
vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', async () => {
    const { useEffect, useReducer } = await import('react');
    return {
        useSettings: () => {
            const [, again] = useReducer((n) => n + 1, 0);
            useEffect(() => {
                saved.listeners.add(again);
                return () => saved.listeners.delete(again);
            }, []);
            return { settings: saved.settings };
        },
    };
});

import { customFeeEstimate, estimateNativeSendFeeTiers } from '../../../packages/core/src/flows/feeEstimate.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { useFeeChoice } from '../../../packages/core/src/shared/hooks/useFeeChoice.js';
import { FeeSelector } from '../../../packages/core/src/ui/FeeSelector.jsx';

const chainRegistry = defaultRegistry();
const BITCOIN = 'bitcoin-mainnet';
const LITECOIN = 'litecoin-mainnet';
const custom = (satsPerVb) => ({ strategy: 'custom', customSatsPerKb: satsPerVb * 1000 });
const save = (fees) => {
    saved.settings = { fees };
    act(() => saved.listeners.forEach((listener) => listener()));
};

function Form({ chainId }) {
    const [pick, setPick] = useFeeChoice(chainId);
    const [address, setAddress] = useState(1);
    const tiers = { ...estimateNativeSendFeeTiers({ chainId, chainRegistry }) };
    return (
        <>
            <button type="button" onClick={() => setAddress((n) => n + 1)}>From address {address}</button>
            <button type="button" onClick={() => setPick(null)}>Saved choice</button>
            <FeeSelector
                chainId={chainId}
                tiers={tiers}
                value={pick}
                onChange={setPick}
                customEstimate={pick.mode === 'custom' ? customFeeEstimate({ chainId, chainRegistry, rate: pick.customRate }) : null}
                lineLabel="Network fee"
            />
        </>
    );
}

const field = () => screen.getByRole('textbox');
const type = (text) => {
    fireEvent.change(field(), { target: { value: text } });
    fireEvent.blur(field());
};

describe('a typed fee rate belongs to the network it was typed on', () => {
    beforeEach(() => { saved.settings = { fees: { [BITCOIN]: custom(2), [LITECOIN]: custom(3) } }; });

    it.each(['999999', '', '0.0'])('drops a refused "%s" when Litecoin, with the same unit, takes over', (typed) => {
        const view = render(<Form chainId={BITCOIN} />);
        type(typed);
        expect(field()).toHaveValue(typed);
        expect(screen.getByRole('alert')).toBeInTheDocument();
        view.rerender(<Form chainId={LITECOIN} />);
        expect(field()).toHaveValue('3');
        expect(field()).not.toHaveAttribute('aria-invalid');
        expect(field().validationMessage).toBe('');
        expect(screen.queryByRole('alert')).toBeNull();
        view.rerender(<Form chainId={BITCOIN} />);
        expect(field()).toHaveValue('2');
    });

    it('drops it when the form goes back to the saved choice of the same network', () => {
        render(<Form chainId={BITCOIN} />);
        type('999999');
        fireEvent.click(screen.getByRole('button', { name: 'Saved choice' }));
        expect(field()).toHaveValue('2');
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('keeps the text in a form that rounds the rate, and drops it with the next choice', () => {
        function Rounding() {
            const [rate, setRate] = useState(5);
            return (
                <>
                    <button type="button" onClick={() => setRate(7)}>Another rate</button>
                    <FeeSelector
                        chainId={BITCOIN}
                        tiers={estimateNativeSendFeeTiers({ chainId: BITCOIN, chainRegistry })}
                        value={{ mode: 'custom', customRate: Math.ceil(rate) }}
                        onChange={(pick) => setRate(pick.customRate)}
                    />
                </>
            );
        }
        render(<Rounding />);
        for (const text of ['2.5', '2.57']) {
            fireEvent.change(field(), { target: { value: text } });
            expect(field()).toHaveValue(text);
        }
        fireEvent.click(screen.getByRole('button', { name: 'Another rate' }));
        expect(field()).toHaveValue('7');
    });

    it('keeps what is being typed through new estimates, a late saved rate and another address', () => {
        saved.settings = null;
        const view = render(<Form chainId={BITCOIN} />);
        fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } });
        fireEvent.change(field(), { target: { value: '4.0' } });
        view.rerender(<Form chainId={BITCOIN} />);
        expect(field()).toHaveValue('4.0');
        save({ [BITCOIN]: custom(9) });
        expect(field()).toHaveValue('4.0');
        fireEvent.click(screen.getByRole('button', { name: /From address/ }));
        expect(field()).toHaveValue('4.0');
    });
});
