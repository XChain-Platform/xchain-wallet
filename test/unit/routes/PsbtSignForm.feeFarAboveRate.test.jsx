// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Sign PSBT warns about a pasted transaction whose network fee is far above the
// wallet's own rate, also when it is a small part of the amount sent.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Psbt, networks, payments } from 'bitcoinjs-lib';
import React from 'react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { PsbtSignForm } from '../../../packages/core/src/shared/routes/PsbtSignForm.jsx';

const pay = (byte) => payments.p2wpkh({ hash: Buffer.alloc(20, byte), network: networks.regtest });
const OWN = pay(1);
const COIN = 100_000_000;

async function paste(fee) {
    const psbt = new Psbt({ network: networks.regtest });
    psbt.addInput({ hash: 'aa'.repeat(32), index: 0, witnessUtxo: { script: OWN.output, value: COIN } });
    psbt.addOutput({ script: pay(2).output, value: COIN - fee });
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            'bitcoin-regtest': [{ id: 'a', address: OWN.address, publicKey: '02aa', derivationPath: "m/84'/0'/0'/0/0", source: 'hd' }],
        }),
        getActiveAddresses: vi.fn().mockResolvedValue({}),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        estimateFee: vi.fn().mockResolvedValue({ low: { rate: 5 }, normal: { rate: 10 }, fast: { rate: 20 } }),
        parsePsbtRequest: vi.fn().mockResolvedValue({
            decomposed: {
                inputs: [{ address: OWN.address, value: COIN, prevTxHash: 'aa'.repeat(32), prevTxIndex: 0 }],
                outputs: [{ address: pay(2).address, value: COIN - fee }],
            },
            action: null,
            actionDecodeReason: 'NO_OP_RETURN',
        }),
    };
    render(
        <MessagingProvider shell="web" messaging={new Proxy(target, { get: (v, p) => (p in v ? v[p] : vi.fn().mockResolvedValue({})) })}>
            <PsbtSignForm walletId="wallet" onBack={() => {}} />
        </MessagingProvider>,
    );
    await screen.findByRole('button', { name: /Network: Bitcoin/, hidden: true });
    fireEvent.change(screen.getByLabelText('Unsigned transaction code'), { target: { value: psbt.toHex() } });
    await waitFor(() => expect(screen.getAllByTestId('psbt-sign-output').length).toBeGreaterThan(0));
    await waitFor(() => expect(target.estimateFee).toHaveBeenCalled());
}

afterEach(cleanup);

describe('the fee of a pasted transaction', () => {
    it('is warned about when it is far above the wallet\'s rate', async () => {
        await paste(200_000);
        expect((await screen.findByTestId('psbt-fee-share-warning')).textContent)
            .toBe("This network fee is more than 5 times the wallet's own rate for a fast transaction. Check it before you approve.");
    });

    it('is not when it is near it', async () => {
        await paste(3_000);
        await new Promise((resolve) => { setTimeout(resolve, 50); });
        expect(screen.queryByTestId('psbt-fee-share-warning')).toBeNull();
    });
});
