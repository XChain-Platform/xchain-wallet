// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Pin that Issue Token refuses a new top-level name under four characters before
// composing, on every chain, while a subtoken's own name stays exempt.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { createRequire } from 'node:module';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { IssueTokenForm } from '../../../packages/core/src/shared/routes/IssueTokenForm.jsx';
import { preflightFindingHasOverride } from '../../../packages/core/src/shared/components/PreflightPanel.jsx';
import { isHardPreflightFinding } from '../../../packages/core/src/shared/utils/preflightFindingKey.js';
import { ownedTokensFor, pickParentToken } from '../../helpers/issueParentPicker.js';

const OWNER = 'tb1qownerownerownerownerownerownerownerow';
const FLOOR = /Ticker must be at least 4 characters\./;

let messaging;

function mount(chainId, { parents = [] } = {}) {
    messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({
            [chainId]: [{
                id: 'addr-0',
                address: OWNER,
                publicKey: '02ab',
                derivationPath: "m/84'/1'/0'/0/0",
                source: 'hd',
            }],
        }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: false }),
        listContacts: vi.fn().mockResolvedValue([]),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: 900000 }),
        getOwnedTokens: ownedTokensFor(vi.fn, OWNER, parents),
        // A parent is this wallet's; every other name is free.
        getTokenInfo: vi.fn(({ tick }) => Promise.resolve(parents.includes(tick) ? { creator: OWNER } : {})),
        composeForConfirm: vi.fn().mockResolvedValue({
            psbt: 'aa00', encoding: 'psbt', actionString: 'ACT', version: 0,
        }),
        preflight: vi.fn().mockResolvedValue({ verdict: 'pass', findings: [] }),
        issueToken: vi.fn().mockResolvedValue({ txid: 'deadbeef' }),
    };
    render(React.createElement(
        MessagingProvider,
        { shell: 'web', messaging },
        React.createElement(IssueTokenForm, { walletId: 'w', onBack() {} }),
    ));
}

async function fillAndSubmit(label, tick) {
    fireEvent.change(await screen.findByLabelText(label), { target: { value: tick } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Max supply' }), { target: { value: '1000' } });
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    fireEvent.click(screen.getByRole('button', { name: 'Issue Token' }));
}

async function composedTick() {
    await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1));
    return messaging.composeForConfirm.mock.calls[0][0].actionData.params.TICK;
}

describe('Issue Token new top-level name floor', () => {
    afterEach(cleanup);

    it.each(['bitcoin-testnet', 'litecoin-testnet', 'dogecoin-testnet'])(
        'refuses a 3-character name on %s before anything is composed',
        async (chainId) => {
            mount(chainId);
            await fillAndSubmit('Ticker', 'XXX');
            expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent(FLOOR);
            expect(messaging.composeForConfirm).not.toHaveBeenCalled();
            expect(messaging.getTokenInfo).not.toHaveBeenCalledWith(expect.objectContaining({ tick: 'XXX' }));
        },
    );

    it('composes a 4-character name, which is the floor itself', async () => {
        mount('bitcoin-testnet');
        await fillAndSubmit('Ticker', 'XXXX');
        expect(await composedTick()).toBe('XXXX');
        expect(screen.queryByText(FLOOR)).toBeNull();
    });

    it('composes a subtoken whose own name is shorter than the floor', async () => {
        mount('bitcoin-testnet', { parents: ['PARENT1'] });
        fireEvent.click(await screen.findByRole('button', { name: /^Select template/ }));
        fireEvent.click(screen.getByRole('option', { name: /Subtoken/ }));
        await pickParentToken('PARENT1');
        await fillAndSubmit('Subtoken name', 'KID');
        expect(await composedTick()).toBe('PARENT1.KID');
        expect(screen.queryByText(FLOOR)).toBeNull();
    });
});

describe('network refusal of a short name at Confirm', () => {
    const require = createRequire(import.meta.url);
    const { applyTier1 } = require('xchain-sdk/src/preflight/index/tier1_findings.js');

    it('is a hard finding with no Sign anyway box', () => {
        const findings = applyTier1([], { kind: 'verdict', valid: false, status: 'invalid: TICK (length)' });
        const refusal = findings.find((f) => f.severity === 'error');
        expect(refusal).toBeTruthy();
        expect(preflightFindingHasOverride(refusal)).toBe(false);
        expect(isHardPreflightFinding(refusal)).toBe(true);
    });

    it('keeps Sign anyway on a refusal that depends on state', () => {
        const findings = applyTier1([], { kind: 'verdict', valid: false, status: 'invalid: insufficient funds' });
        const refusal = findings.find((f) => f.severity === 'error');
        expect(preflightFindingHasOverride(refusal)).toBe(true);
    });
});
