// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { Psbt } from 'bitcoinjs-lib';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ResultScreen } from '../../../packages/core/src/shared/components/ResultScreen.jsx';
import {
    encodeSignedWatcherBundle,
    encodeWatcherBundle,
    watcherBundleFromParts,
} from '../../../packages/core/src/flows/watcherPsbtBundle.js';
import {
    publishWalletModes,
    resetWalletModes,
} from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const WALLET_ID = 'watcher-wallet';
const CHAIN_ID = 'bitcoin-regtest';
const FROM_ADDRESS = 'bcrt1qwatcherexampleexampleexampleexample';

function finalizedPsbt({ hash, outputByte }) {
    const psbt = new Psbt();
    psbt.addInput({
        hash,
        index: 0,
        witnessUtxo: {
            script: Buffer.from(`0014${'11'.repeat(20)}`, 'hex'),
            value: 10_000,
        },
    });
    psbt.addOutput({
        script: Buffer.from(`0014${outputByte.repeat(20)}`, 'hex'),
        value: 9_000,
    });
    psbt.finalizeInput(0, () => ({ finalScriptWitness: Buffer.from('0100', 'hex') }));
    return psbt;
}

function fixture() {
    const commit = finalizedPsbt({ hash: '01'.repeat(32), outputByte: '22' });
    const commitTx = commit.extractTransaction();
    const reveal = finalizedPsbt({ hash: commitTx.getId(), outputByte: '33' });
    const revealTx = reveal.extractTransaction();
    const bundle = watcherBundleFromParts({
        carrier: 'P2WSH',
        chainId: CHAIN_ID,
        commitPsbtHex: commit.clone().clearFinalizedInput(0).toHex(),
        commitTxid: commitTx.getId(),
        revealPsbtHex: reveal.clone().clearFinalizedInput(0).toHex(),
        commitFeeSats: 1_000,
        revealFeeSats: 1_000,
        carrierOutputSats: 9_000,
        carrierScripts: ['0020abcd'],
        recovery: {},
    });
    const signed = {
        commit: { signedPsbtHex: commit.toHex(), txHex: commitTx.toHex(), txid: commitTx.getId() },
        reveal: { signedPsbtHex: reveal.toHex(), txHex: revealTx.toHex(), txid: revealTx.getId() },
    };
    return { bundle, signed };
}

function messagingFor() {
    const target = {
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'watcher' }),
        listWallets: vi.fn().mockResolvedValue([{ id: WALLET_ID, walletMode: 'watcher' }]),
        broadcastWatcherBundleRequest: vi.fn().mockResolvedValue({ txid: '44'.repeat(32) }),
        signWatcherBundleRequest: vi.fn(),
    };
    return new Proxy(target, {
        get(value, prop) {
            if (prop in value) return value[prop];
            return vi.fn().mockResolvedValue({});
        },
    });
}

function mountExport(bundle, onTitleChange, openImport = true) {
    const messaging = messagingFor();
    publishWalletModes({
        wallets: [{ id: WALLET_ID, walletMode: 'watcher' }],
        activeWalletId: WALLET_ID,
    });
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <ResultScreen
                state="unsigned"
                result={{ bundle, chainId: CHAIN_ID, fromAddress: FROM_ADDRESS }}
                onDone={() => {}}
                onTitleChange={onTitleChange}
            />
        </MessagingProvider>,
    );
    if (openImport) fireEvent.click(screen.getByRole('button', { name: 'Import Signed Bundle' }));
    return messaging;
}

afterEach(() => {
    cleanup();
    resetWalletModes();
});

describe('watcher signed bundle import', () => {
    it('reports the top bar title for every bundle screen', async () => {
        const { bundle, signed } = fixture();
        const onTitleChange = vi.fn();
        mountExport(bundle, onTitleChange, false);

        expect(onTitleChange).toHaveBeenLastCalledWith('Export Bundle');
        fireEvent.click(screen.getByRole('button', { name: 'Import Signed Bundle' }));
        await screen.findByLabelText('Signed bundle code');
        expect(onTitleChange).toHaveBeenLastCalledWith('Import Signed Bundle');
        fireEvent.change(await screen.findByLabelText('Signed bundle code'), {
            target: { value: encodeSignedWatcherBundle({ bundle, signed }) },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Import Signed Bundle' }));

        await screen.findByRole('button', { name: 'Broadcast In Order' });
        expect(onTitleChange).toHaveBeenLastCalledWith('Broadcast Bundle');
    });

    it('imports both offline-signed legs and reaches ordered broadcast without signing locally', async () => {
        const { bundle, signed } = fixture();
        const messaging = mountExport(bundle);

        fireEvent.change(await screen.findByLabelText('Signed bundle code'), {
            target: { value: encodeSignedWatcherBundle({ bundle, signed }) },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Import Signed Bundle' }));

        expect(await screen.findByRole('button', { name: 'Broadcast In Order' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Transactions' })).toBeTruthy();
        expect(messaging.signWatcherBundleRequest).not.toHaveBeenCalled();
    });

    it('collects individual signed PSBTs and checks the two legs together', async () => {
        const { bundle, signed } = fixture();
        mountExport(bundle);

        const input = await screen.findByLabelText('Signed bundle code');
        fireEvent.change(input, { target: { value: signed.commit.signedPsbtHex } });
        fireEvent.click(screen.getByRole('button', { name: 'Import Signed Bundle' }));
        expect(await screen.findByText('Signed commit loaded. Add the signed reveal PSBT.')).toBeTruthy();

        fireEvent.change(input, { target: { value: signed.reveal.signedPsbtHex } });
        fireEvent.click(screen.getByRole('button', { name: 'Import Signed Bundle' }));
        expect(await screen.findByRole('button', { name: 'Broadcast In Order' })).toBeTruthy();
    });

    it('refuses an unsigned bundle with the watch-only message', async () => {
        const { bundle } = fixture();
        mountExport(bundle);

        fireEvent.change(await screen.findByLabelText('Signed bundle code'), {
            target: { value: encodeWatcherBundle(bundle) },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Import Signed Bundle' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('watch-only wallet can\'t sign transactions');
    });

    it('refuses a signed bundle that differs from the export', async () => {
        const expected = fixture();
        const different = fixture();
        different.bundle = watcherBundleFromParts({
            ...different.bundle,
            revealFeeSats: Number(different.bundle.revealFeeSats) + 1,
        });
        mountExport(expected.bundle);

        fireEvent.change(await screen.findByLabelText('Signed bundle code'), {
            target: { value: encodeSignedWatcherBundle(different) },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Import Signed Bundle' }));

        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent("doesn't match the exported bundle"));
    });
});
