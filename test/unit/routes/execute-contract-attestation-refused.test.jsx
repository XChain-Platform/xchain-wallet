// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A contract call the pre-flight refuses is never composed, and the page says why.

import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ExecuteContractForm } from '../../../packages/core/src/shared/routes/ExecuteContractForm.jsx';

const CHAIN = 'litecoin-regtest';
const ADDRESS = Object.freeze({
    id: 'addr-hd-0',
    address: 'rltc1qexampleexampleexampleexampleexample0',
    publicKey: '02aabbcc',
    derivationPath: "m/84'/1'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});
const REFUSED = {
    verdict: 'fail',
    findings: [{
        code: 'ATTESTATION_BITCOIN_ONLY',
        severity: 'error',
        overridable: true,
        message: 'An EXECUTE call emitted ATTEST on litecoin.',
    }],
    unverified: [],
    stateHeight: 9,
};
const COMPOSED = {
    chainId: CHAIN,
    action: 'EXECUTE',
    actionString: 'EXECUTE|0|6441|fund',
    psbt: 'psbt',
    networkFeeSats: 1200,
    payFeeInNativeCoin: true,
    decoded: { summary: 'Call contract 6441', details: [], warnings: [] },
};

afterEach(() => cleanup());

async function drain(rounds = 32) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

async function callContract(report) {
    const order = [];
    const target = {
        getAddressesByChain: () => Promise.resolve({ [CHAIN]: [ADDRESS] }),
        getActiveAddresses: () => Promise.resolve({}),
        getSettings: () => Promise.resolve({ walletMode: 'full' }),
        signerReady: () => Promise.resolve({ ready: false }),
        getSignerStatus: () => Promise.resolve({ status: 'locked' }),
        getContractByActionIndex: () => Promise.resolve({
            data: { abi: { version: 1, methods: { fund: { params: [] } } } },
        }),
        preflight: vi.fn((args) => { order.push('preflight'); return Promise.resolve(report(args)); }),
        composeForConfirm: vi.fn(() => { order.push('compose'); return Promise.resolve(COMPOSED); }),
    };
    const messaging = new Proxy(target, {
        get(t, prop) {
            if (prop in t) return t[prop];
            if (prop === 'quoteProtocolFee') return undefined;
            return () => Promise.resolve({});
        },
    });
    let utils;
    await act(async () => {
        utils = render(
            <MessagingProvider shell="web" messaging={messaging}>
                <ExecuteContractForm walletId="w" onBack={() => {}} chainId={CHAIN} contractActionIndex="6441" />
            </MessagingProvider>,
        );
        await drain();
    });
    await act(async () => {
        fireEvent.click(Array.from(utils.container.querySelectorAll('button'))
            .find((button) => /^Call/.test(button.textContent || '')));
        await drain();
    });
    return { messaging: target, order };
}

describe('Call contract refused by the pre-flight', () => {
    it('shows the attestation refusal without composing or offering Sign anyway', async () => {
        const { messaging } = await callContract(() => REFUSED);

        expect(messaging.composeForConfirm).not.toHaveBeenCalled();
        expect(messaging.preflight).toHaveBeenCalledTimes(1);
        expect(messaging.preflight).toHaveBeenCalledWith(expect.objectContaining({
            chainId: CHAIN,
            source: ADDRESS.address,
            feeMode: 'native',
            actionData: expect.objectContaining({ action: 'EXECUTE' }),
        }));
        const page = screen.getByTestId('confirm-modal').textContent;
        expect(page).toContain('This contract call asks for an attestation, which is only answered on Bitcoin.');
        expect(page).toContain("Send it on Bitcoin, or call a method that doesn't request an attestation.");
        expect(page).not.toContain('emitted ATTEST');
        expect(page).not.toMatch(/sign anyway/i);
    });

    it('composes after a warning and shows the composed call', async () => {
        const { messaging, order } = await callContract(() => ({
            verdict: 'warn',
            findings: [{ code: 'NATIVE_FEE_FORFEIT', severity: 'warning', message: 'fee' }],
            unverified: [],
            stateHeight: 9,
        }));

        expect(messaging.composeForConfirm).toHaveBeenCalledTimes(1);
        expect(order).toEqual(['preflight', 'compose', 'preflight']);
        expect(screen.getByTestId('confirm-modal')).toBeTruthy();
    });
});
