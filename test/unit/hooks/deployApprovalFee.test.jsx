// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.


// A one-part publish paid in coin, from the built fee output through the
// confirm flow's re-quote on the host to the signature.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';

vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({ settings: { preflightPrivacy: 'local' } }),
}));

import { useActionConfirmFlow } from '../../../packages/core/src/shared/hooks/useActionConfirmFlow.js';
import { applyNativeFeePreflight } from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { FROM, publishBench } from '../../helpers/deployPublishBench.js';

afterEach(() => cleanup());

async function approve(bench) {
    const signed = vi.fn(async () => ({ txid: 'signed' }));
    const { actionData, sdk, chainId } = bench;
    const encoderOpts = { payFeeInNativeCoin: true };
    let outputs;
    const messaging = {
        checkInputLiveness: async () => ({ live: true }),
        releaseEncoderInputs: async () => null,
        reserve: async () => ({ id: 'r' }),
        releaseReservation: async () => null,
        preflight: async () => ({ verdict: 'pass', findings: [], unverified: [], stateHeight: 1 }),
        requoteNativeFee: (request) => bench.ask('action.requoteNativeFee', request),
        composeForConfirm: async () => {
            const built = await applyNativeFeePreflight({ sdk, actionData, encoderOpts, source: FROM.address });
            outputs = built.encoderOpts.customOutputs;
            return {
                action: 'DEPLOY', actionString: sdk.actions.createAction(actionData).actionString, version: 0,
                psbt: 'PSBT', encoding: 'OP_RETURN', expectedOutputs: { addressed: [], encoding: 'OP_RETURN' },
                tamperVerified: true, quote: built.quote,
            };
        },
    };
    const { result } = renderHook(() => useActionConfirmFlow({ messaging, walletId: 'w' }));
    await act(async () => {
        result.current.run({ chainId, from: FROM, actionData, encoderOpts, onApprove: signed }).catch(() => {});
    });
    await waitFor(() => expect(result.current.confirmAction.phase).toBe('ready'), { timeout: 5000 });
    await act(async () => { await result.current.confirmAction.approve({}); });
    return { signed, outputs, error: result.current.confirmAction.error };
}

const cases = [];
for (const coin of ['BTC', 'LTC', 'DOGE']) {
    for (const height of ['before', 'window', 'after']) for (const today of [false, true]) cases.push([coin, height, today]);
}

describe('a one-part publish with start-up code, paid in coin', () => {
    it.each(cases)('%s, %s the start, older answers: %s', async (coin, height, today) => {
        const bench = publishBench({ coin, contract: 'startupOne', height, today });
        const shown = await bench.review();
        const { signed, outputs, error } = await approve(bench);
        expect(error).toBeNull();
        expect(signed).toHaveBeenCalledOnce();
        const { whole } = bench.answers;
        const due = whole.constructorFees?.chosenLimit.nativeSatsExact ?? whole.requiredFeeSatsExact;
        expect(outputs).toEqual([{ address: whole.feeDestination, value: Number(due) }]);
        expect(shown.requiredFeeSatsExact).toBe(due);
        expect(shown.multipartFee).toBeUndefined();
    });
});
