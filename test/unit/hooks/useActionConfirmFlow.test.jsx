// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocked = vi.hoisted(() => ({
    settings: { preflightPrivacy: 'local' },
    confirmAction: null,
}));

vi.mock('../../../packages/core/src/shared/hooks/useSettings.js', () => ({
    useSettings: () => ({ settings: mocked.settings }),
}));

vi.mock('../../../packages/core/src/shared/hooks/useConfirmAction.js', () => ({
    useConfirmAction: () => mocked.confirmAction,
    isConfirmOpenPhase: (phase) => phase !== 'idle',
}));

import {
    isUserRejection,
    useActionConfirmFlow,
    useConfirmSubmit,
} from '../../../packages/core/src/shared/hooks/useActionConfirmFlow.js';

beforeEach(() => {
    mocked.settings = { preflightPrivacy: 'local' };
    mocked.confirmAction = {
        phase: 'ready',
        composing: true,
        confirm: vi.fn(async (options) => options),
    };
});

describe('useActionConfirmFlow helpers', () => {
    it('recognizes only the documented user rejection shapes', () => {
        expect(isUserRejection({ reason: 'user-rejected' })).toBe(true);
        expect(isUserRejection({ name: 'UserRejectedError' })).toBe(true);
        expect(isUserRejection(new Error('cancelled'))).toBe(false);
        expect(isUserRejection(null)).toBe(false);
    });

    it('keeps software passwords and hardware signer ids in their own lanes', async () => {
        const messaging = {
            submitSoftware: vi.fn(async (request) => request),
            submitHardware: vi.fn(async (request) => request),
        };
        const passwordRef = { current: 'latest password' };
        const initialProps = {
            messaging,
            isHw: false,
            signerId: 'signer-1',
            passwordRef,
            software: 'submitSoftware',
            hardware: 'submitHardware',
        };
        const { result, rerender } = renderHook((props) => useConfirmSubmit(props), {
            initialProps,
        });

        await expect(result.current({ tx: 'software' })).resolves.toEqual({
            tx: 'software', password: 'latest password',
        });
        expect(messaging.submitHardware).not.toHaveBeenCalled();

        rerender({ ...initialProps, isHw: true });
        await expect(result.current({ tx: 'hardware' })).resolves.toEqual({
            tx: 'hardware', signerId: 'signer-1',
        });
        expect(messaging.submitHardware).toHaveBeenCalledWith({
            tx: 'hardware', signerId: 'signer-1',
        });
    });
});

describe('useActionConfirmFlow orchestration', () => {
    it('wires compose, safety checks, reservation, and the previewed PSBT', async () => {
        const messaging = {
            checkInputLiveness: vi.fn(async () => 'live'),
            releaseEncoderInputs: vi.fn(async () => 'released'),
            requoteNativeFee: vi.fn(async () => 'quoted'),
            composeForConfirm: vi.fn(async () => 'composed'),
            preflight: vi.fn(async () => 'report'),
            reserve: vi.fn(async () => 'reserved'),
            releaseReservation: vi.fn(async () => 'unreserved'),
        };
        const onApprove = vi.fn(async () => 'submitted');
        const from = { address: 'source-address', addressId: 'address-1' };
        const actionData = { action: 'SEND', params: { quantity: '2' } };
        const { result } = renderHook(() => useActionConfirmFlow({
            messaging, walletId: 'wallet-1',
        }));

        let options;
        await act(async () => {
            options = await result.current.run({
                chainId: 'bitcoin-regtest',
                from,
                actionData,
                encoderOpts: { feePerKb: 1200 },
                onApprove,
            });
        });

        expect(result.current).toMatchObject({ open: true, composing: true });
        expect(options).toMatchObject({
            chainId: 'bitcoin-regtest',
            source: 'source-address',
            preflightOpts: { mode: 'local' },
        });

        await expect(options.compose()).resolves.toBe('composed');
        expect(messaging.composeForConfirm).toHaveBeenCalledWith({
            walletId: 'wallet-1',
            chainId: 'bitcoin-regtest',
            from,
            actionData,
            encoderOpts: { feePerKb: 1200 },
        });
        await options.preflight({ actionString: 'SEND|0' });
        expect(messaging.preflight).toHaveBeenCalledWith({
            chainId: 'bitcoin-regtest', actionString: 'SEND|0',
        });
        expect(options).not.toHaveProperty('preflightBeforeCompose');
        await options.checkInputs('psbt-hex');
        expect(messaging.checkInputLiveness).toHaveBeenCalledWith({
            chainId: 'bitcoin-regtest', psbtHex: 'psbt-hex',
        });
        await options.releaseEncoderInputs('token-1');
        expect(messaging.releaseEncoderInputs).toHaveBeenCalledWith({ token: 'token-1' });
        await options.requoteNativeFee({ actionString: 'SEND|0', source: 'source-address' });
        expect(messaging.requoteNativeFee).toHaveBeenCalledWith({
            chainId: 'bitcoin-regtest', actionString: 'SEND|0', source: 'source-address',
        });
        await options.reservationLedger.reserve({ id: 'reservation-1' });
        await options.reservationLedger.release('reservation-1');
        expect(messaging.reserve).toHaveBeenCalledWith({ id: 'reservation-1' });
        expect(messaging.releaseReservation).toHaveBeenCalledWith({ id: 'reservation-1' });

        const composed = {
            psbt: 'previewed-psbt',
            encoding: 'OP_RETURN',
            actionString: 'SEND|0',
            version: 0,
            deferredOutputs: [{ value: 1 }],
            adsPlan: { canSubmit: true, donationFiat: '25', currency: 'USD' },
        };
        const approval = { acknowledgedRefusals: [] };
        await expect(options.onApprove({}, composed, approval)).resolves.toBe('submitted');
        expect(onApprove).toHaveBeenCalledWith(expect.objectContaining({
            psbtHex: 'previewed-psbt',
            deferredOutputs: [{ value: 1 }],
            adsDonation: { included: true, fiat: '25', currency: 'USD' },
        }), composed, approval);
    });

    it.each([
        ['EXECUTE', { VERSION: '0', CONTRACT: '1' }],
        ['BATCH', { VERSION: '0', COMMAND: 'DEPOSIT|0|1|TOK|5;EXECUTE|0|1|fund' }],
    ])('preflights %s action data before compose', async (action, params) => {
        const messaging = {
            checkInputLiveness: vi.fn(),
            releaseEncoderInputs: vi.fn(),
            requoteNativeFee: vi.fn(),
            composeForConfirm: vi.fn(),
            preflight: vi.fn(async () => 'report'),
            reserve: vi.fn(),
            releaseReservation: vi.fn(),
        };
        const actionData = { action, params };
        const { result } = renderHook(() => useActionConfirmFlow({ messaging, walletId: 'wallet-1' }));

        let options;
        await act(async () => {
            options = await result.current.run({
                chainId: 'litecoin-mainnet',
                from: { address: 'source-address' },
                actionData,
                encoderOpts: { payFeeInNativeCoin: true },
                onApprove: vi.fn(),
            });
        });
        await options.preflightBeforeCompose({ source: 'source-address', localDeltas: [], mode: 'local' });
        expect(messaging.preflight).toHaveBeenCalledWith({
            chainId: 'litecoin-mainnet',
            actionData,
            source: 'source-address',
            localDeltas: [],
            mode: 'local',
            feeMode: 'native',
        });
    });

    it('leaves a batch without a contract call on the compose-first order', async () => {
        const { result } = renderHook(() => useActionConfirmFlow({ messaging: {}, walletId: 'wallet-1' }));
        let options;
        await act(async () => {
            options = await result.current.run({
                chainId: 'litecoin-mainnet',
                from: { address: 'source-address' },
                actionData: { action: 'BATCH', params: { VERSION: '0', COMMAND: 'SEND|0|TOK|1|addr;MINT|0|TOK|1' } },
                onApprove: vi.fn(),
            });
        });
        expect(options).not.toHaveProperty('preflightBeforeCompose');
    });

    it('uses a compose override without adding confirm-session persistence', async () => {
        const messaging = {
            putConfirmSession: vi.fn(async () => {}),
            clearConfirmSession: vi.fn(async () => {}),
            reserve: vi.fn(),
            releaseReservation: vi.fn(),
        };
        const compose = vi.fn(async () => ({ psbt: 'custom' }));
        const from = { address: 'source-address' };
        const { result } = renderHook(() => useActionConfirmFlow({
            messaging, walletId: 'wallet-1',
        }));

        let options;
        await act(async () => {
            options = await result.current.run({
                chainId: 'litecoin', from, compose, onApprove: vi.fn(),
            });
        });

        expect(options).not.toHaveProperty('session');
        expect(options).not.toHaveProperty('resume');
        expect(options).not.toHaveProperty('resumeRequest');
        await expect(options.compose()).resolves.toEqual({ psbt: 'custom' });
        expect(compose).toHaveBeenCalledTimes(1);
        expect(messaging.putConfirmSession).not.toHaveBeenCalled();
        expect(messaging.clearConfirmSession).not.toHaveBeenCalled();
    });
});
