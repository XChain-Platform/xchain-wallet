// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.
// The batch composer pays its protocol fee in coin on Litecoin and Dogecoin.
// Its words about that follow what the chain's servers accept.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { BatchComposerForm } from '../../../packages/core/src/shared/routes/BatchComposerForm.jsx';
import { FeeSection } from '../../../packages/core/src/shared/components/formStandard/FeeSection.jsx';
import { clearFeeScheduleCache } from '../../../packages/core/src/shared/utils/feeScheduleCache.js';
import { selectOption } from '../../helpers/selectOption.js';

const REFUSED = {
    supported: false, action: 'BATCH', coin: 'DOGE', denied: true, valid: false, deniedSubAction: 'EXECUTE',
    error: 'native fee quote not supported for BATCH with a EXECUTE sub-command (the public quote cannot safely run it)',
};
const chain = 'dogecoin-mainnet';

async function review(schedule) {
    const from = {
        id: 'a1', address: 'batch-sender', publicKey: '02'.padEnd(66, 'a'), derivationPath: "m/44'/3'/0'/0/0", source: 'hd',
    };
    const messaging = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [chain]: [from] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [chain]: from }),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full' }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        listActions: vi.fn().mockResolvedValue(['SEND', 'BROADCAST']),
        validateAction: vi.fn().mockResolvedValue({ valid: true, errors: [] }),
        getAddressBalances: vi.fn().mockResolvedValue({ native: { tick: 'X', quantity: '1', divisibility: 8 }, tokens: [] }),
        buildBatchCommand: vi.fn().mockResolvedValue({ command: 'BROADCAST|0|1|hello', subStrings: [] }),
        quoteProtocolFee: vi.fn().mockResolvedValue(REFUSED),
        composeForConfirm: vi.fn(async () => { throw new Error('stop here'); }),
        getFeeSchedule: vi.fn().mockResolvedValue(schedule),
    };
    render(<MessagingProvider shell="web" messaging={messaging}><BatchComposerForm walletId="w" onBack={() => {}} /></MessagingProvider>);
    selectOption(await screen.findByRole('combobox', { name: 'Action' }), 'BROADCAST');
    fireEvent.click(screen.getByRole('button', { name: 'Review 1 Transaction' }));
    const sign = await screen.findByRole('button', { name: 'Sign Batch' });
    const refusal = await screen.findByText(/network can't price a contract call inside a batch/);
    return { messaging, sign, refusal };
}

beforeEach(() => clearFeeScheduleCache());
afterEach(cleanup);

describe('a batch on Dogecoin', () => {
    it('calls DOGE the only way while the servers say nothing', async () => {
        const { refusal } = await review({ gasSchedule: {} });
        expect(refusal).toHaveTextContent('DOGE is the only way to pay');
    });

    it('stops saying so once they take XCHAIN, and still pays in coin', async () => {
        const { messaging, sign, refusal } = await review({ gasSchedule: {}, xchainFeeAccepted: true });
        await waitFor(() => expect(document.body.textContent).not.toMatch(/only way/));
        expect(refusal).toHaveTextContent('whose protocol fee is paid in DOGE');
        fireEvent.submit(sign.closest('form'));
        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalled());
        expect(messaging.composeForConfirm.mock.calls[0][0].encoderOpts.payFeeInNativeCoin).toBe(true);
    });
});

describe('the locked switch', () => {
    it.each([[undefined, 'DOGE is the only way to pay'], [false, 'This screen pays the protocol fee in DOGE']])(
        'says why it is locked (onlyWay %s)', async (onlyWay, words) => {
            render(<FeeSection chainId={chain} coinTicker="DOGE" tiers={null} value={{ mode: 'normal' }} onChange={() => {}}
                fees={{ quote: { xchainFee: '1', requiredFeeSats: 100 }, nativeSwitch: true, nativeFeeProps: { checked: true, mandatory: true, onlyWay } }} />);
            fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
            expect(await screen.findByRole('switch', { name: 'Pay protocol fee in DOGE' })).toBeDisabled();
            const tips = screen.getAllByRole('button').filter((node) => node.getAttribute('aria-expanded') !== 'true');
            for (const tip of tips) fireEvent.click(tip);
            await waitFor(() => expect(document.body.textContent).toContain(words));
        },
    );
});
