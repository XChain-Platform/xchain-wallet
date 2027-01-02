// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';

import { BUNDLED_DESCRIPTORS, defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { networkFeeEditor, typeCustomRate } from '../../helpers/customNetworkFee.js';
import { CHAIN, fillNativeSend, mountSend, sendButton } from './sendInputHarness.jsx';

const ORIGINAL = BUNDLED_DESCRIPTORS.find((descriptor) => descriptor.id === CHAIN);

afterEach(() => {
    cleanup();
    defaultRegistry().applyRemoteDescriptors([ORIGINAL]);
});

describe('Send descriptor fee-unit updates', () => {
    it('composes with native identity while showing a display ticker override', async () => {
        defaultRegistry().applyRemoteDescriptors([{ ...ORIGINAL, nativeTicker: 'tBTC' }]);
        const messaging = mountSend();

        expect(await screen.findByRole('button', { name: 'Asset: tBTC on Bitcoin' })).toBeInTheDocument();
        await fillNativeSend('0.001');
        fireEvent.click(sendButton());

        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1));
        expect(messaging.composeForConfirm).toHaveBeenCalledWith(expect.objectContaining({ tick: 'BTC' }));
    });

    it('preserves the chosen per-kB rate and refreshes tiers after a unit change', async () => {
        const messaging = mountSend();
        await fillNativeSend('0.001');
        fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/, expanded: false }));
        await typeCustomRate('1', { chainId: CHAIN });
        await waitFor(() => expect(messaging.estimateFee).toHaveBeenCalled());
        const estimatesBefore = messaging.estimateFee.mock.calls.length;

        act(() => {
            defaultRegistry().applyRemoteDescriptors([{
                ...ORIGINAL,
                feeStrategy: { ...ORIGINAL.feeStrategy, unit: 'sats-per-kbyte' },
            }]);
        });

        await waitFor(() => expect(messaging.estimateFee.mock.calls.length).toBeGreaterThan(estimatesBefore));
        // The rate reads the same in the chain's new unit.
        const editor = networkFeeEditor();
        await waitFor(() => expect(Number(editor.value)).toBe(0.00001));
        fireEvent.change(editor, { target: { value: `${editor.value}0` } });
        fireEvent.click(sendButton());

        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1));
        expect(messaging.composeForConfirm).toHaveBeenCalledWith(expect.objectContaining({
            chainId: CHAIN,
            feePerKb: 1000,
        }));
    });
});
