// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { BackupSection } from '../../../packages/core/src/shared/components/settings/BackupSection.jsx';
import { AboutSection } from '../../../packages/core/src/shared/components/settings/AboutSection.jsx';

const CHAIN_ID = 'bitcoin-mainnet';
const FROM = {
    id: 'address-1',
    address: 'bc1qlabelbackupfrom00000000000000000000000',
    publicKey: '03'.padEnd(66, 'b'),
    derivationPath: "m/84'/0'/0'/0/2",
    source: 'hd',
};
const PREPARATION = {
    chainId: CHAIN_ID,
    from: FROM,
    actionData: {
        action: 'FILE',
        params: {
            VERSION: '0',
            NAME: 'label-discovery-name',
            TYPE: 'application/octet-stream',
            TITLE: 'wallet-labels',
            MEMO: '',
        },
    },
    encoderOpts: {
        rawData: 'aabbccdd',
        sourceAddress: FROM.address,
        change: FROM.address,
    },
    discoveryName: 'label-discovery-name',
    sizeBytes: 4,
};
const COMPOSED = {
    actionString: 'FILE|0|label-discovery-name|application/octet-stream|wallet-labels|',
    action: 'FILE',
    version: 0,
    psbt: 'label-commit-psbt',
    encoding: 'TAPROOT',
    revealPsbt: { psbtHex: 'label-reveal-psbt' },
    envelope: { kind: 'taproot', commitAddress: 'bc1penvelope' },
    expectedOutputs: { addressed: [], encoding: 'TAPROOT' },
    tamperVerified: true,
};

function setVisibility(state) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
    document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
    cleanup();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    vi.useRealTimers();
});

function mount(overrides = {}) {
    const messaging = {
        labelSyncStatusRequest: vi.fn(async () => ({ due: false })),
        getAddressesByChain: vi.fn(async () => ({ [CHAIN_ID]: [FROM] })),
        getSettings: vi.fn(async () => ({ walletMode: 'full' })),
        signerReady: vi.fn(async () => ({ ready: false })),
        prepareLabelsRequest: vi.fn(async () => PREPARATION),
        composeForConfirm: vi.fn(async () => COMPOSED),
        preflight: vi.fn(async () => ({ verdict: 'pass', findings: [], unverified: [] })),
        checkInputLiveness: vi.fn(async () => ({ verdict: 'live', spent: [] })),
        requoteNativeFee: vi.fn(async () => null),
        reserve: vi.fn(async () => {}),
        releaseReservation: vi.fn(async () => {}),
        publishLabelsRequest: vi.fn(async () => ({
            txid: 'label-txid',
            chainId: CHAIN_ID,
            discoveryName: PREPARATION.discoveryName,
            sizeBytes: PREPARATION.sizeBytes,
            fromAddress: FROM.address,
        })),
        ...overrides,
    };
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <BackupSection activeWallet={{ id: 'wallet-1', name: 'Wallet' }} />
        </MessagingProvider>,
    );
    return messaging;
}

describe('BackupSection label publication confirmation', () => {
    it('pauses status reads while hidden and catches up on return', async () => {
        vi.useFakeTimers();
        const messaging = mount();
        await act(async () => { await Promise.resolve(); });
        expect(messaging.labelSyncStatusRequest).toHaveBeenCalledOnce();

        act(() => { setVisibility('hidden'); });
        await act(async () => { await vi.advanceTimersByTimeAsync(45_000); });
        expect(messaging.labelSyncStatusRequest).toHaveBeenCalledOnce();

        await act(async () => { setVisibility('visible'); await vi.advanceTimersByTimeAsync(0); });
        expect(messaging.labelSyncStatusRequest).toHaveBeenCalledTimes(2);
    });

    it('asks for the wallet password when Publish is pressed', async () => {
        const messaging = mount();

        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
        // The standard Network field (operator ruling 2026-11-13).
        await screen.findByRole('button', { name: /^Network: / });
        expect(screen.getByText(/labels \+ contacts are encrypted/i).textContent)
            .toMatch(/stored on the blockchain[\s\S]*seed can decrypt them/);
        const action = screen.getByRole('button', { name: 'Publish Labels' });

        expect(action).toBeEnabled();
        fireEvent.click(action);

        expect(await screen.findByText('Enter your wallet password to publish labels.')).toBeTruthy();
        expect(messaging.prepareLabelsRequest).not.toHaveBeenCalled();
    });

    it('confirms and dry-runs the prepared FILE envelope before publication', async () => {
        const messaging = mount();

        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
        fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));

        await waitFor(() => expect(messaging.prepareLabelsRequest).toHaveBeenCalledWith({
            walletId: 'wallet-1',
            password: 'secret',
            chainId: CHAIN_ID,
        }));
        await waitFor(() => expect(messaging.preflight).toHaveBeenCalledWith(expect.objectContaining({
            actionString: COMPOSED.actionString,
            source: FROM.address,
        })));
        expect(messaging.publishLabelsRequest).not.toHaveBeenCalled();
        // The confirm page names the address in its summary and again under Technical details.
        expect(screen.getAllByLabelText(FROM.address).length).toBeGreaterThan(0);
        // The generic FILE warning can't see this payload's encryption, so
        // the backup confirm page must say it itself.
        expect(screen.getByTestId('publish-labels-encrypted-note').textContent)
            .toMatch(/unreadable\s+without your seed/);

        fireEvent.click(screen.getByTestId('confirm-approve'));

        await waitFor(() => expect(messaging.publishLabelsRequest).toHaveBeenCalledWith(expect.objectContaining({
            walletId: 'wallet-1',
            password: 'secret',
            chainId: CHAIN_ID,
            preparation: PREPARATION,
            prebuiltPsbt: expect.objectContaining({
                psbtHex: COMPOSED.psbt,
                revealPsbt: COMPOSED.revealPsbt,
                envelope: COMPOSED.envelope,
            }),
        })));
        expect(await screen.findByText('✓ Labels published')).toBeTruthy();
    });

    it('clears the label-backup password when confirmation is rejected', async () => {
        mount();

        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
        fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));

        await waitFor(() => expect(screen.getByLabelText('Wallet password')).toHaveValue(''));
    });

    it('clears the label-backup password when preparation fails', async () => {
        mount({ prepareLabelsRequest: vi.fn(async () => { throw new Error('compose failed'); }) });

        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
        fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));

        expect(await screen.findByText('compose failed')).toBeTruthy();
        expect(screen.getByLabelText('Wallet password')).toHaveValue('');
    });

    // The confirm-time tamper check refuses with its own sentence and a
    // TAMPER_DETECTED code; the generic filter treats the code as developer
    // output, so the form must use the shared submit wording to show it.
    it('shows the confirm refusal sentence when the composed transaction fails its check', async () => {
        const messaging = mount({
            composeForConfirm: vi.fn(async () => {
                throw Object.assign(
                    new Error('The action encoded in the transaction does not match what you approved.'),
                    { name: 'TamperDetectedError', code: 'TAMPER_DETECTED' },
                );
            }),
        });

        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
        fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));

        expect(await screen.findByText(
            'The action encoded in the transaction does not match what you approved. Nothing was signed.',
        )).toBeTruthy();
        expect(screen.queryByText('Failed to publish labels.')).toBeNull();
        expect(messaging.preflight).not.toHaveBeenCalled();
        expect(messaging.publishLabelsRequest).not.toHaveBeenCalled();
    });

    it('keeps the plain fallback for a developer-only compose failure', async () => {
        mount({
            composeForConfirm: vi.fn(async () => {
                throw new TypeError("Cannot read properties of undefined (reading 'inflateRawSync')");
            }),
        });

        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
        fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));

        expect(await screen.findByText('Failed to publish labels.')).toBeTruthy();
        expect(document.body.textContent).not.toMatch(/inflateRawSync/);
    });

    it('says the password is wrong when preparing the labels fails its seed decrypt', async () => {
        mount({
            prepareLabelsRequest: vi.fn(async () => {
                throw Object.assign(new Error('aes/gcm: invalid ghash tag'), { name: 'AeadAuthError' });
            }),
        });

        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
        fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'typo' } });
        fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));

        expect(await screen.findByText('Incorrect password.')).toBeTruthy();
        expect(document.body.textContent).not.toMatch(/aes\/gcm|ghash/);
    });

    it('does not prefill the label-backup password after a successful publish', async () => {
        mount();

        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
        fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));
        fireEvent.click(await screen.findByTestId('confirm-approve'));
        fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));

        expect(await screen.findByLabelText('Wallet password')).toHaveValue('');
    });

    it('shows a recovery message when copying the transaction id is unavailable', async () => {
        const prior = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
        try {
            mount();
            fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
            fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'secret' } });
            fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));
            fireEvent.click(await screen.findByTestId('confirm-approve'));
            fireEvent.click(await screen.findByRole('button', { name: 'Copy Transaction ID' }));

            expect(await screen.findByText(/Copy failed: the clipboard is unavailable/)).toBeTruthy();
        } finally {
            if (prior) Object.defineProperty(navigator, 'clipboard', prior);
            else delete navigator.clipboard;
        }
    });

    it('announces a copied transaction id and restores the control label', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 5 });
        const prior = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
        try {
            mount();
            fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
            fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'secret' } });
            fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));
            fireEvent.click(await screen.findByTestId('confirm-approve'));

            const button = await screen.findByRole('button', { name: 'Copy Transaction ID' });
            fireEvent.click(button);

            expect(await screen.findByRole('status')).toHaveTextContent('Copied');
            expect(writeText).toHaveBeenCalledWith('label-txid');
            expect(button).toHaveTextContent('Copied');
            act(() => vi.advanceTimersByTime(1501));
            expect(screen.queryByRole('status')).toBeNull();
            expect(button).toHaveTextContent('Copy Transaction ID');
        } finally {
            vi.useRealTimers();
            if (prior) Object.defineProperty(navigator, 'clipboard', prior);
            else delete navigator.clipboard;
        }
    });

    // A transient broadcast failure resolves queued: the signed bytes wait in the
    // broadcast queue, so the panel must not say the labels were published, and the
    // pending batch notice must survive because nothing has landed yet.
    it('reports a queued publish as signed, not published, and keeps the auto-sync notice', async () => {
        const messaging = mount({
            labelSyncStatusRequest: vi.fn(async () => ({ due: true, batch: { changeCount: 2 } })),
            publishLabelsRequest: vi.fn(async () => {
                throw Object.assign(new Error('ECONNREFUSED'), { name: 'BroadcastFailedTransientError' });
            }),
        });

        await screen.findByText('Labels changed since the last publish');
        fireEvent.click(screen.getByRole('button', { name: 'Publish Now…' }));
        fireEvent.change(await screen.findByLabelText('Wallet password'), { target: { value: 'secret' } });
        fireEvent.click(screen.getByRole('button', { name: 'Publish Labels' }));
        fireEvent.click(await screen.findByTestId('confirm-approve'));

        const queued = await screen.findByTestId('publish-labels-queued');
        expect(messaging.publishLabelsRequest).toHaveBeenCalled();
        expect(queued.textContent).toMatch(/queued-transactions banner/);
        expect(screen.queryByText('✓ Labels published')).toBeNull();

        fireEvent.click(within(queued).getByRole('button', { name: 'Done' }));
        expect(await screen.findByText('Labels changed since the last publish')).toBeTruthy();
    });
});

describe('AboutSection copy confirmation', () => {
    it('announces copied diagnostics and restores the control label', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 5 });
        const prior = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
        try {
            render(
                <MessagingProvider
                    shell="web"
                    messaging={{ getDiagnosticDump: vi.fn(async () => ({ version: 'test' })) }}
                >
                    <AboutSection />
                </MessagingProvider>,
            );

            const button = screen.getByRole('button', { name: /^Copy diagnostics/ });
            fireEvent.click(button);

            // The message row leads with its (aria-hidden) tone icon.
            expect(await screen.findByRole('status')).toHaveTextContent(/^\W*Copied/);
            expect(writeText).toHaveBeenCalledOnce();
            expect(button).toHaveTextContent('Copied');
            act(() => vi.advanceTimersByTime(1501));
            expect(screen.queryByRole('status')).toBeNull();
            expect(button).toHaveTextContent('Copy diagnostics');
        } finally {
            vi.useRealTimers();
            if (prior) Object.defineProperty(navigator, 'clipboard', prior);
            else delete navigator.clipboard;
        }
    });
});
