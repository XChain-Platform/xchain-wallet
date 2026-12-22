// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit: the agent page explains a rolling limit still filling its first window,
// and Edit rules says so before the save that starts the wait.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { CoSignerAccountDetail } from '../../../packages/core/src/shared/routes/CoSignerAccountDetail.jsx';
import { CoSignerPolicyEditor, emptyPolicyDraft } from '../../../packages/core/src/shared/routes/CoSignerPolicyEditor.jsx';

const HOUR = 3600 * 1000;

afterEach(() => cleanup());

function mount({ policy = { allowedActions: ['SEND'] }, window = null, pending = [] } = {}) {
    const account = {
        id: 'acct-1', walletId: 'wallet-1', name: 'Trading bot', chainId: 'bitcoin-regtest',
        aggregateAddress: 'bcrt1pagent', enabled: true, allowedOutputs: [], policy, window,
    };
    const messaging = {
        getCoSignerAccount: vi.fn().mockResolvedValue(account),
        getCoSignerAccountBalances: vi.fn().mockResolvedValue({}),
        listCoSignRequests: vi.fn().mockResolvedValue(pending),
        focusCoSignRequest: vi.fn().mockResolvedValue({ focused: true }),
        getSettings: () => Promise.resolve({}),
    };
    render(
        <MessagingProvider shell="extension" messaging={messaging}>
            <CoSignerAccountDetail accountId="acct-1" walletId="wallet-1" onBack={() => {}} />
        </MessagingProvider>,
    );
    return messaging;
}

async function openRollingLimit() {
    fireEvent.click(await screen.findByRole('button', { name: /^Edit rules/ }));
    fireEvent.click(screen.getAllByRole('button').find((b) => b.hasAttribute('aria-expanded') && b.textContent.startsWith('Rolling limit')));
}

describe('a waiting request while the first full window fills', () => {
    const request = () => ({
        id: 'req-1', action: 'SEND', amount: '5', tick: 'XCHAIN', decodeOk: true,
        policyOk: false, policyReason: 'WINDOW_HISTORY_PENDING', windowReadyAt: Date.now() + 5 * HOUR,
    });

    it('says why and when, not that the request breaks the rules', async () => {
        mount({ pending: [request()] });
        expect(await screen.findByText(/Approvals start again in 5 hours\./)).toBeInTheDocument();
        expect(screen.getByText('Wants to Send 5 XCHAIN')).toBeInTheDocument();
        expect(document.body.textContent).not.toMatch(/Outside the rules|WINDOW_/);
    });

    it('answers Approve with the same words once, as a note', async () => {
        const messaging = mount({ pending: [request()] });
        await screen.findByText(/Approvals start again/);
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        const note = await screen.findByTestId('cosign-approve-refusal');
        expect(note).toHaveAttribute('data-tone', 'info');
        expect(note).toHaveAttribute('role', 'alert');
        expect(screen.getAllByText(/Approvals start again/)).toHaveLength(1);
        expect(messaging.focusCoSignRequest).not.toHaveBeenCalled();
    });
});

describe('Edit rules before a save that pauses approvals', () => {
    it('shows the line when a limit is added, and drops it when switched off again', async () => {
        mount();
        await openRollingLimit();
        expect(screen.queryByTestId('policy-save-pause')).toBeNull();
        const toggle = screen.getByRole('switch', { name: 'Enforce a rolling limit' });
        fireEvent.click(toggle);
        fireEvent.change(screen.getByLabelText('Window length (hours)'), { target: { value: '24' } });
        await waitFor(() => expect(screen.getByTestId('policy-save-pause')).toHaveTextContent(
            'Saving this pauses approvals for this agent for 24 hours, while the first full window is recorded.',
        ));
        fireEvent.click(toggle);
        expect(screen.queryByTestId('policy-save-pause')).toBeNull();
    });

    it('stays silent for a saved limit that is not made longer', async () => {
        mount({
            policy: { allowedActions: ['SEND'], maxPerWindow: { hours: 24, maxActions: 5 } },
            window: { version: 1, entries: [], coverageStart: Date.now() - 24 * HOUR },
        });
        await openRollingLimit();
        expect(screen.getByLabelText('Window length (hours)')).toHaveValue('24');
        expect(screen.queryByTestId('policy-save-pause')).toBeNull();
    });

    it('stays silent while a new agent account is made, whose limit works at once', () => {
        render(<CoSignerPolicyEditor value={{ ...emptyPolicyDraft(), windowEnabled: true, windowHours: '24' }} onChange={() => {}} />);
        expect(screen.queryByTestId('policy-save-pause')).toBeNull();
    });
});
