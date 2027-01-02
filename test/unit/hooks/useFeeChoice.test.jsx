// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The starting fee choice of a form: the one saved in Settings, until the user
// picks another or the form is handed one.

import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { MessagingContext } from '../../../packages/core/src/shared/MessagingContext.js';
import { useFeeChoice } from '../../../packages/core/src/shared/hooks/useFeeChoice.js';
import { carriedFeeChoice, savedFeeChoice } from '../../../packages/core/src/flows/savedFeeChoice.js';

const BTC = 'bitcoin-mainnet';
const LTC = 'litecoin-mainnet';
const DOGE = 'dogecoin-mainnet';
const FEES = {
    [BTC]: { strategy: 'custom', customSatsPerKb: 2500, rbfByDefault: null },
    [LTC]: { strategy: 'fast', customSatsPerKb: null, rbfByDefault: null },
    [DOGE]: { strategy: 'custom', customSatsPerKb: 3_500_000, rbfByDefault: null },
};

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

function mount(getSettings, { chainId = BTC, carried } = {}) {
    const value = { shell: 'web', messaging: { getSettings, updateSettings: async (patch) => patch } };
    return renderHook((props) => useFeeChoice(props.chainId, { carried }), {
        initialProps: { chainId },
        wrapper: ({ children }) => <MessagingContext.Provider value={value}>{children}</MessagingContext.Provider>,
    });
}

const choice = (hook) => hook.result.current[0];
const pick = (hook, ...args) => act(async () => { hook.result.current[1](...args); });

describe('useFeeChoice', () => {
    it('starts from the custom rate saved for the chain', async () => {
        const hook = mount(async () => ({ fees: FEES }));
        await waitFor(() => expect(choice(hook)).toEqual({ mode: 'custom', customRate: 2.5 }));
        expect(hook.result.current[2]).toBe(false);
    });

    it('keeps a pick made before the settings arrive', async () => {
        const settings = deferred();
        const hook = mount(() => settings.promise);
        expect(choice(hook)).toEqual({ mode: 'normal' });
        await pick(hook, { mode: 'low' });
        await act(async () => { settings.resolve({ fees: FEES }); });
        expect(choice(hook)).toEqual({ mode: 'low' });
        expect(hook.result.current[2]).toBe(true);
    });

    it('takes the saved choice of another chain and drops the pick', async () => {
        const hook = mount(async () => ({ fees: FEES }));
        await waitFor(() => expect(choice(hook).mode).toBe('custom'));
        await pick(hook, { mode: 'low' });
        hook.rerender({ chainId: LTC });
        expect(choice(hook)).toEqual({ mode: 'fast' });
        hook.rerender({ chainId: DOGE });
        expect(choice(hook)).toEqual({ mode: 'custom', customRate: 0.035 });
        hook.rerender({ chainId: BTC });
        expect(choice(hook)).toEqual({ mode: 'custom', customRate: 2.5 });
    });

    it('stays usable when the settings cannot be read', async () => {
        const settings = deferred();
        const hook = mount(() => settings.promise);
        await act(async () => { settings.reject(new Error('no')); });
        expect(choice(hook)).toEqual({ mode: 'normal' });
        await pick(hook, { mode: 'fast' });
        expect(choice(hook)).toEqual({ mode: 'fast' });
    });

    it('keeps a carried choice, also when the form finds its chain later', async () => {
        const hook = mount(async () => ({ fees: FEES }), { chainId: null, carried: { mode: 'custom', customRate: 9 } });
        hook.rerender({ chainId: BTC });
        await act(async () => {});
        expect(choice(hook)).toEqual({ mode: 'custom', customRate: 9 });
        hook.rerender({ chainId: LTC });
        expect(choice(hook)).toEqual({ mode: 'fast' });
    });

    it('keeps a pick that is set together with its chain', async () => {
        const hook = mount(async () => ({ fees: FEES }));
        await waitFor(() => expect(choice(hook).mode).toBe('custom'));
        act(() => {
            hook.result.current[1]({ mode: 'low' }, LTC);
            hook.rerender({ chainId: LTC });
        });
        expect(choice(hook)).toEqual({ mode: 'low' });
    });

    it('gives an updater the choice on screen and goes back to the saved one on null', async () => {
        const hook = mount(async () => ({ fees: FEES }));
        await waitFor(() => expect(choice(hook).mode).toBe('custom'));
        await pick(hook, (shown) => ({ ...shown, customRate: shown.customRate + 1 }));
        expect(choice(hook)).toEqual({ mode: 'custom', customRate: 3.5 });
        await pick(hook, null);
        expect(choice(hook)).toEqual({ mode: 'custom', customRate: 2.5 });
    });
});

describe('savedFeeChoice', () => {
    const read = (entry, chainId = BTC) => savedFeeChoice({
        settings: entry === undefined ? null : { fees: { [chainId]: entry } },
        chainId,
        chainRegistry: defaultRegistry(),
    });

    it.each([
        ['a speed', { strategy: 'low', customSatsPerKb: null }, { mode: 'low' }],
        ['a rate above the range as it stands', { strategy: 'custom', customSatsPerKb: 5_000_000 }, { mode: 'custom', customRate: 5000 }],
        ['a rate below the range as it stands', { strategy: 'custom', customSatsPerKb: 100 }, { mode: 'custom', customRate: 0.1 }],
        ['the default for an unknown speed', { strategy: 'warp', customSatsPerKb: null }, { mode: 'normal' }],
        ['the default for nothing saved', undefined, { mode: 'normal' }],
    ])('returns %s', (_name, entry, expected) => {
        expect(read(entry)).toEqual(expected);
    });

    it('takes only a choice that names a fee from another screen', () => {
        expect(carriedFeeChoice({ mode: 'fast', customFee: 1 })).toEqual({ mode: 'fast' });
        expect(carriedFeeChoice({ mode: undefined })).toBeNull();
        expect(carriedFeeChoice(null)).toBeNull();
    });
});
