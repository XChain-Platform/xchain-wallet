// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A contract call the pre-flight refuses is composed and keeps its explicit override.

import { afterEach, describe, it, expect, vi } from 'vitest';
import {
    act, cleanup, fireEvent, render, renderHook, screen, waitFor,
} from '@testing-library/react';
import React from 'react';

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ExecuteContractForm } from '../../../packages/core/src/shared/routes/ExecuteContractForm.jsx';
import { useConfirmAction } from '../../../packages/core/src/shared/hooks/useConfirmAction.js';
import { applyWalletPreflightPolicy } from '../../../packages/core/src/flows/walletPreflightPolicy.js';
import { CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS } from '../../../packages/core/src/flows/protocolActivations.js';

const CHAIN = 'litecoin-regtest';
const BTC_START = CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS['bitcoin-mainnet'];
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
    it('shows the attestation refusal after composing and offers Sign anyway', async () => {
        const { messaging } = await callContract(() => REFUSED);

        expect(messaging.composeForConfirm).toHaveBeenCalledOnce();
        expect(messaging.preflight).toHaveBeenCalledTimes(1);
        expect(messaging.preflight).toHaveBeenCalledWith(expect.objectContaining({
            chainId: CHAIN,
            source: ADDRESS.address,
            feeMode: 'native',
            actionData: expect.objectContaining({ action: 'EXECUTE' }),
        }));
        const page = screen.getByTestId('confirm-modal').textContent;
        expect(page).toContain('This contract call requests an external answer, which is available only on Bitcoin.');
        expect(page).toContain('On this network the call spends its protocol fee without an answer.');
        expect(page).not.toContain('emitted ATTEST');
        expect(page).toMatch(/sign anyway/i);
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

    it('builds and approves a batch with cross-chain ORDER and EXECUTE at the BTC start height', async () => {
        const actionString = 'BATCH|0|ORDER|0|BTC|1|LTC|2|dest|0;EXECUTE|0|6441|fund';
        const sdk = {
            decoder: {
                parse: vi.fn(() => ({
                    ok: true,
                    action: 'BATCH',
                    commands: [
                        {
                            ok: true,
                            action: 'ORDER',
                            version: 0,
                            params: { GIVE_COIN: 'BTC', GET_COIN: 'LTC' },
                        },
                        { ok: true, action: 'EXECUTE', version: 0, params: {} },
                    ],
                })),
            },
            explorer: { coin: 'BTC' },
            getStatus: vi.fn(async () => ({ last_block: { BTC: BTC_START } })),
        };
        const policy = () => applyWalletPreflightPolicy({
            sdk,
            chainId: 'bitcoin-mainnet',
            actionString,
            report: null,
        });
        const compose = vi.fn(async () => ({ ...COMPOSED, chainId: 'bitcoin-mainnet', actionString }));
        const approve = vi.fn(async () => 'approved');
        const hook = renderHook(() => useConfirmAction());
        let pending;

        await act(async () => {
            pending = hook.result.current.confirm({
                chainId: 'bitcoin-mainnet',
                source: ADDRESS.address,
                preflightBeforeCompose: policy,
                preflight: policy,
                compose,
                onApprove: approve,
            });
        });
        await waitFor(() => expect(hook.result.current.phase).toBe('ready'));
        expect(compose).toHaveBeenCalledOnce();
        expect(hook.result.current.report).toMatchObject({
            stateHeight: BTC_START,
            findings: [{ code: 'CROSS_CHAIN_OFFERS_NOT_OPEN', overridable: true }],
        });
        expect(hook.result.current.canApprove).toBe(false);

        await act(async () => {
            hook.result.current.acknowledge('CROSS_CHAIN_OFFERS_NOT_OPEN#0');
        });
        expect(hook.result.current.canApprove).toBe(true);
        await act(async () => { await hook.result.current.approve({ password: 'pw' }); });
        await expect(pending).resolves.toBe('approved');
        expect(approve).toHaveBeenCalledOnce();
    });
});
