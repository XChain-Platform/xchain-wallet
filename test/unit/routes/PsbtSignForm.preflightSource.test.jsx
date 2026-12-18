// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PsbtSignForm } from '../../../packages/core/src/shared/routes/PsbtSignForm.jsx';

const PICKED = 'bcrt1qpickedpickedpickedpickedpickedpickedpick';
const FIRST_INPUT = 'bcrt1qfirstinputfirstinputfirstinputfirstin';
const PSBT = '70736274ff01020304';

function setup(firstInputAddress = FIRST_INPUT) {
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            'bitcoin-regtest': [{
                id: 'picked-address',
                address: PICKED,
                publicKey: '02aa',
                derivationPath: "m/84'/1'/0'/0/1",
                source: 'hd',
            }],
        }),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        parsePsbtRequest: vi.fn().mockResolvedValue({
            decomposed: {
                inputs: [
                    {
                        address: firstInputAddress,
                        value: 2_000,
                        prevTxHash: '11'.repeat(32),
                        prevTxIndex: 0,
                    },
                    {
                        address: PICKED,
                        value: 1_000,
                        prevTxHash: '22'.repeat(32),
                        prevTxIndex: 1,
                    },
                ],
                outputs: [{ address: 'bcrt1qrecipient', value: 2_900 }],
            },
            action: {
                actionString: 'SEND|0|XCHAIN|1|destination',
                action: 'SEND',
                version: 0,
                params: { TICK: 'XCHAIN', AMOUNT: '1', DESTINATION: 'destination' },
                carrier: 'OP_RETURN',
                carrierOutputs: 1,
                summary: 'Send 1 XCHAIN',
                details: [],
                warnings: [],
            },
            actionDecodeReason: null,
        }),
        preflight: vi.fn().mockResolvedValue({ verdict: 'pass', findings: [], unverified: [] }),
        checkInputLiveness: vi.fn().mockResolvedValue({ verdict: 'live', spent: [], unknown: [] }),
        signPsbtUserInitiated: vi.fn().mockResolvedValue({
            signedPsbtHex: PSBT,
            txHex: 'aa',
            txid: 'signed-id',
        }),
        broadcastSignedTxRequest: vi.fn().mockResolvedValue({ txid: 'broadcast-id' }),
    };
    const messaging = new Proxy(target, {
        get: (value, property) => (property in value
            ? value[property]
            : vi.fn().mockResolvedValue({})),
    });
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <PsbtSignForm walletId="wallet" onBack={() => {}} />
        </MessagingProvider>,
    );
    return target;
}

async function openReview() {
    await screen.findByRole('button', { name: /Network: Bitcoin/, hidden: true });
    fireEvent.change(screen.getByLabelText('Unsigned transaction code'), { target: { value: PSBT } });
    await screen.findByTestId('psbt-sign-output');
    fireEvent.click(screen.getByRole('button', { name: /^Sign transaction$/i }));
    await screen.findByTestId('confirm-approve');
}

afterEach(cleanup);

describe('PSBT pre-flight source', () => {
    it('judges the address spent by the first input instead of the picked signer', async () => {
        const target = setup();

        await openReview();

        await waitFor(() => expect(target.preflight).toHaveBeenCalledTimes(1));
        expect(target.preflight).toHaveBeenCalledWith(expect.objectContaining({ source: FIRST_INPUT }));
        expect(target.preflight).not.toHaveBeenCalledWith(expect.objectContaining({ source: PICKED }));

        const approve = screen.getByTestId('confirm-approve');
        await waitFor(() => expect(approve).toBeEnabled());
        fireEvent.click(approve);
        await screen.findByTestId('signed-psbt-hex');
        fireEvent.click(screen.getByRole('button', { name: 'Broadcast' }));
        await waitFor(() => expect(target.broadcastSignedTxRequest).toHaveBeenCalledTimes(1));
        expect(target.broadcastSignedTxRequest).toHaveBeenCalledWith(expect.objectContaining({
            psbtHex: PSBT,
            decodedAction: expect.objectContaining({
                action: 'SEND',
                actionString: 'SEND|0|XCHAIN|1|destination',
                carrier: 'OP_RETURN',
            }),
        }));
    });

    it('names an unavailable input source in the existing pre-flight banner', async () => {
        const target = setup(null);

        await openReview();

        expect(await screen.findByTestId('confirm-status')).toHaveTextContent(
            "Pre-flight unavailable because the first input's address could not be derived for this network.",
        );
        expect(target.preflight).not.toHaveBeenCalled();
    });
});
