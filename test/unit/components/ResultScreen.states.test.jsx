// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Every result state opens with a StatusMessage notice and closes with the
// same action row, so a form's outcome reads the same whichever state it is in.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { ResultScreen, RESULT_STATES } from '../../../packages/core/src/shared/components/ResultScreen.jsx';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';

afterEach(() => cleanup());

const PROPS = {
    success: { message: 'Minted 5 coins.', title: 'Done' },
    failure: { message: 'The network refused the transaction.', title: 'Failed' },
    pending: { message: 'Waiting for the first confirmation.', title: 'Pending' },
    'signed-not-broadcast': { what: 'mint' },
    unsigned: { result: { psbtHex: 'deadbeef' } },
};

const EXPECTED = {
    success: { tone: 'success', role: 'status' },
    failure: { tone: 'error', role: 'alert' },
    pending: { tone: 'info', role: 'status' },
    'signed-not-broadcast': { tone: 'warning', role: 'status' },
    unsigned: { tone: 'info', role: 'status' },
};

describe('ResultScreen states', () => {
    it('covers every state the tests describe', () => {
        expect([...RESULT_STATES].sort()).toEqual(Object.keys(PROPS).sort());
    });

    for (const state of Object.keys(PROPS)) {
        describe(state, () => {
            it('renders the notice as the first content, in its tone and role', () => {
                const { container } = render(<ResultScreen state={state} onDone={() => {}} {...PROPS[state]} />);
                const first = container.firstElementChild;
                expect(first.getAttribute('data-testid')).toBe('result-screen-notice');
                expect(first.getAttribute('data-variant')).toBe(EXPECTED[state].tone);
                expect(first.getAttribute('role')).toBe(EXPECTED[state].role);
            });

            it('closes with an action row whose primary button is Done', () => {
                const onDone = vi.fn();
                const { container } = render(<ResultScreen state={state} onDone={onDone} {...PROPS[state]} />);
                const row = container.lastElementChild;
                const buttons = row.querySelectorAll('button');
                expect(buttons[buttons.length - 1].textContent).toBe('Done');
                fireEvent.click(buttons[buttons.length - 1]);
                expect(onDone).toHaveBeenCalledTimes(1);
            });
        });
    }

    it('shows details between the notice and the action row for the generic states', () => {
        const { container } = render(
            <ResultScreen state="success" message="Sent." onDone={() => {}}>
                <p>Transaction ID abc</p>
            </ResultScreen>,
        );
        const kids = [...container.children];
        expect(kids).toHaveLength(3);
        expect(kids[0].getAttribute('data-testid')).toBe('result-screen-notice');
        expect(kids[1].textContent).toBe('Transaction ID abc');
        expect(kids[2].querySelectorAll('button')).toHaveLength(1);
    });

    it('puts the secondary action before Done', () => {
        const onSecondary = vi.fn();
        render(
            <ResultScreen
                state="failure"
                message="Could not send."
                onDone={() => {}}
                secondaryLabel="Try Again"
                onSecondary={onSecondary}
            />,
        );
        const buttons = screen.getAllByRole('button');
        expect(buttons.map((b) => b.textContent)).toEqual(['Try Again', 'Done']);
        fireEvent.click(buttons[0]);
        expect(onSecondary).toHaveBeenCalledTimes(1);
    });

    it('offers Build another beside Done in the unsigned state', () => {
        const onBuildAnother = vi.fn();
        render(<ResultScreen state="unsigned" result={{ psbtHex: 'deadbeef' }} onBuildAnother={onBuildAnother} onDone={() => {}} />);
        const buttons = screen.getAllByRole('button').filter((b) => ['Build Another', 'Done'].includes(b.textContent));
        expect(buttons.map((b) => b.textContent)).toEqual(['Build Another', 'Done']);
        fireEvent.click(buttons[0]);
        expect(onBuildAnother).toHaveBeenCalledTimes(1);
    });

    it('shows a watch-only export its local cross-chain pre-flight notice', () => {
        render(<ResultScreen state="unsigned" result={{
            psbtHex: 'deadbeef',
            preflightReport: {
                verdict: 'fail',
                findings: [{
                    code: 'CROSS_CHAIN_OFFERS_NOT_OPEN',
                    severity: 'error',
                    overridable: true,
                    source: 'client',
                    data: { status: 'invalid: GET_COIN (cross-chain not enabled)' },
                }],
            },
        }} onDone={() => {}} />);
        expect(screen.getByText("Trades between two chains aren't open on mainnet yet."))
            .toBeInTheDocument();
        expect(screen.getByRole('checkbox')).toBeInTheDocument();
    });

    it('uses the picked bundle actions instead of generic result actions', async () => {
        render(
            <MessagingProvider shell="web" messaging={{
                getSettings: vi.fn().mockResolvedValue({ fiatCurrency: 'USD', privacy: { priceDataEnabled: false } }),
            }}>
            <ResultScreen state="unsigned" result={{
                chainId: 'bitcoin-mainnet',
                fromAddress: 'bc1qwatcherexampleexampleexampleexample',
                bundle: {
                    chainId: 'bitcoin-mainnet',
                    carrier: 'P2WSH',
                    commitPsbtHex: '00',
                    commitTxid: 'ab'.repeat(32),
                    revealPsbtHex: '11',
                    commitFeeSats: 1240,
                    revealFeeSats: 1860,
                    carrierOutputSats: 5464,
                    carrierScripts: ['0020abcd'],
                    recovery: {},
                },
            }}
            onBuildAnother={() => {}}
            onDone={() => {}}
            />
            </MessagingProvider>,
        );

        expect(screen.getByTestId('result-screen-notice')).toHaveTextContent('Bundle ready for your signer');
        expect(screen.getByTestId('result-screen-notice')).toHaveTextContent('Two transactions are ready. Sign the commit, then the reveal. Both are in this bundle.');
        expect(screen.getByRole('button', { name: /^From\b/ })).toHaveTextContent(/Bitcoin, bc1qwa.*xample/);
        expect(screen.getByRole('button', { name: /^Bundle\b/ })).toHaveAttribute('aria-expanded', 'true');
        const bundleSection = screen.getByRole('button', { name: /^Bundle\b/ }).closest('section');
        const copyBundle = screen.getByRole('button', { name: 'Copy Bundle' });
        const saveFile = screen.getByRole('button', { name: 'Save File' });
        expect(bundleSection).toContainElement(await screen.findByAltText(/^Unsigned bundle QR code/));
        expect(bundleSection).toContainElement(copyBundle);
        expect(bundleSection).toContainElement(saveFile);
        expect(bundleSection).not.toContainElement(screen.getByText('Commit fee'));
        expect(copyBundle.className).toMatch(/outlined/);
        expect(screen.getByRole('button', { name: 'Import Signed Bundle' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Build Another' })).toBe(null);
        expect(screen.queryByRole('button', { name: 'Done' })).toBe(null);
    });

    it('never offers a second signing action in the signed-not-broadcast state', () => {
        render(<ResultScreen state="signed-not-broadcast" onDone={() => {}} what="mint" />);
        expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Done']);
    });
});
