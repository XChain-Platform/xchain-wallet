// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Pin each action's own proof verdict in a detail panel reused across rows,
// as wide Home's panel is, never the verdict of the action shown before.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ActionDetail } from '../../../packages/core/src/shared/routes/ActionDetail.jsx';

const CHAIN = 'bitcoin-testnet';
const OURS = 'tb1q0vy8438eeqrc2tx2kk52al8j2rwmcq3nj7jwka';

function confirmedEntry(actionIndex, action, txHash) {
    return {
        key: `${CHAIN}:${actionIndex}:${OURS}`,
        chainId: CHAIN,
        address: OURS,
        actionIndex: String(actionIndex),
        action,
        blockIndex: 167228,
        timestamp: Math.floor(Date.now() / 1000) - 600,
        txHash,
        source: OURS,
        raw: { source: OURS },
        link: null,
    };
}

const FAILING = confirmedEntry(661, 'SEND', 'aa'.repeat(32));
const KEY_SHARE = confirmedEntry(662, 'MESSAGE', '4ad643a4f2d7c14dbe7380f13827ac948544c9ac74e1bd6d1f2abcad907d492f');

function panel(messaging, entry) {
    return React.createElement(
        MessagingProvider,
        { shell: 'web', messaging },
        React.createElement(ActionDetail, { entry, walletId: 'w1', onBack: () => {}, embedded: true }),
    );
}

function badgeStatuses(container) {
    return [...container.querySelectorAll('[data-testid="verified-badge"]')].map((el) => el.getAttribute('data-status'));
}

afterEach(() => { cleanup(); });

describe('ActionDetail proof verdict follows the entry it shows', () => {
    it('re-verifies the newly shown action instead of keeping the previous verdict', async () => {
        const verifyAction = vi.fn().mockImplementation(({ actionIndex }) => Promise.resolve(
            String(actionIndex) === '661'
                ? { status: 'failed', reason: 'LEAF_MISMATCH', trust: 'pinned' }
                : { status: 'verified', reason: null, trust: 'pinned' },
        ));
        const messaging = {
            getAddressHistory: vi.fn().mockResolvedValue([]),
            getActionByIndex: vi.fn().mockResolvedValue(null),
            getSettings: vi.fn().mockResolvedValue({}),
            listContacts: vi.fn().mockResolvedValue([]),
            verifyAction,
        };
        const view = render(panel(messaging, FAILING));
        await waitFor(() => expect(badgeStatuses(view.container)).toContain('failed'));
        expect(view.container.textContent).toContain('Proof failed');

        view.rerender(panel(messaging, KEY_SHARE));
        await waitFor(() => expect(verifyAction).toHaveBeenCalledWith({ chainId: CHAIN, actionIndex: '662' }));
        await verifyAction.mock.results.at(-1).value;
        await waitFor(() => expect(badgeStatuses(view.container)).not.toContain('failed'));
        expect(view.container.textContent).not.toContain('Proof failed');
    });

    it('shows Proof failed for a failing action opened after a verified one', async () => {
        const verifyAction = vi.fn().mockImplementation(({ actionIndex }) => Promise.resolve(
            String(actionIndex) === '661'
                ? { status: 'failed', reason: 'LEAF_MISMATCH', trust: 'pinned' }
                : { status: 'verified', reason: null, trust: 'pinned' },
        ));
        const messaging = {
            getAddressHistory: vi.fn().mockResolvedValue([]),
            getActionByIndex: vi.fn().mockResolvedValue(null),
            getSettings: vi.fn().mockResolvedValue({}),
            listContacts: vi.fn().mockResolvedValue([]),
            verifyAction,
        };
        const view = render(panel(messaging, KEY_SHARE));
        await waitFor(() => expect(verifyAction).toHaveBeenCalledWith({ chainId: CHAIN, actionIndex: '662' }));
        await verifyAction.mock.results.at(-1).value;
        expect(view.container.textContent).not.toContain('Proof failed');

        view.rerender(panel(messaging, FAILING));
        await waitFor(() => expect(view.container.textContent).toContain('Proof failed'));
        expect(verifyAction).toHaveBeenCalledWith({ chainId: CHAIN, actionIndex: '661' });
    });

    it('still shows Proof failed when the shown action itself fails its proof', async () => {
        const verifyAction = vi.fn().mockResolvedValue({ status: 'failed', reason: 'MERKLE_PROOF_INVALID', trust: 'pinned' });
        const messaging = {
            getAddressHistory: vi.fn().mockResolvedValue([]),
            getActionByIndex: vi.fn().mockResolvedValue(null),
            getSettings: vi.fn().mockResolvedValue({}),
            listContacts: vi.fn().mockResolvedValue([]),
            verifyAction,
        };
        const view = render(panel(messaging, KEY_SHARE));
        await waitFor(() => expect(view.container.textContent).toContain('Proof failed'));
        expect(verifyAction).toHaveBeenCalledWith({ chainId: CHAIN, actionIndex: '662' });
    });
});
