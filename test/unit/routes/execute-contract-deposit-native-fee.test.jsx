// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A contract call with a deposit on a chain where the native coin pays every protocol fee.

import { describe, it, expect, vi } from 'vitest';
import { render, act as domAct, fireEvent, screen } from '@testing-library/react';
import React from 'react';

vi.mock('../../../packages/core/src/shared/routes/TokenPicker.jsx', () => ({
    TokenPicker: ({ title, onSelect }) => (
        <button type="button" onClick={() => onSelect({ chainId: 'litecoin-regtest', tick: 'MGRTEST' })}>
            Choose {title}
        </button>
    ),
}));

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ExecuteContractForm } from '../../../packages/core/src/shared/routes/ExecuteContractForm.jsx';
import { NativeFeeForfeitError } from '../../../packages/core/src/sdk/nativeFeePreflight.js';

const LTC_CHAIN = 'litecoin-regtest';
const BTC_CHAIN = 'bitcoin-regtest';

const HD_ADDRESS = Object.freeze({
    id: 'addr-hd-0',
    address: 'rltc1qexampleexampleexampleexampleexample0',
    publicKey: '02aabbcc',
    derivationPath: "m/84'/1'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});

// The refusal as it reaches the popup: name and message only.
function batchRefusal() {
    const err = new NativeFeeForfeitError({
        reason: 'unsupported',
        quote: {
            supported: false,
            action: 'BATCH',
            deniedSubAction: 'EXECUTE',
            error: 'native fee quote not supported for BATCH with a EXECUTE sub-command '
                + '(the public quote cannot safely run it)',
        },
    });
    return { name: err.name, message: err.message };
}

// The wallet's own refusal, with the fields the messaging boundary keeps.
function gasRefusal() {
    return Object.assign(new Error('Send the contract call as its own transaction.'), {
        name: 'BatchExecuteGasError', code: 'BATCH_EXECUTE_GAS_UNSAFE',
    });
}

function harness(chainId, composeForConfirm) {
    const calls = [];
    const target = {
        getAddressesByChain: () => Promise.resolve({ [chainId]: [HD_ADDRESS] }),
        getActiveAddresses: () => Promise.resolve({}),
        getSettings: () => Promise.resolve({ walletMode: 'full' }),
        signerReady: () => Promise.resolve({ ready: false }),
        getSignerStatus: () => Promise.resolve({ status: 'locked' }),
        preflight: () => Promise.resolve({ verdict: 'pass', findings: [], unverified: [] }),
        getContractByActionIndex: () => Promise.resolve({
            data: { abi: { version: 1, methods: { fund: { params: [] } } } },
        }),
        buildBatchCommand: () => Promise.resolve({ command: 'DEPOSIT|0|6441|MGRTEST|5;EXECUTE|0|6441|fund' }),
        getTokenBalance: () => Promise.resolve({ balance: '100' }),
        composeForConfirm: (args) => {
            calls.push({ method: 'composeForConfirm', args });
            return composeForConfirm(args);
        },
    };
    const messaging = new Proxy(target, {
        get(t, prop) {
            if (prop in t) return t[prop];
            if (prop === 'quoteProtocolFee') return undefined;
            return () => Promise.resolve({});
        },
    });
    return { messaging, calls };
}

async function drain(rounds = 16) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

async function mountWithDeposit(messaging, chainId) {
    let utils;
    await domAct(async () => {
        utils = render(
            <MessagingProvider shell="web" messaging={messaging}>
                <ExecuteContractForm walletId="w" onBack={() => {}} chainId={chainId} contractActionIndex="6441" />
            </MessagingProvider>,
        );
        await drain();
    });
    expect(utils.getByLabelText('Method')).toHaveValue('fund');
    await domAct(async () => {
        fireEvent.click(utils.container.querySelector('[data-form-section="deposit"] [data-form-section-toggle]'));
        await drain();
    });
    await domAct(async () => {
        fireEvent.click(screen.getByRole('button', { name: /^Token:/ }));
        await drain();
    });
    await domAct(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Choose Token to Deposit' }));
        await drain();
    });
    await domAct(async () => {
        fireEvent.change(screen.getByLabelText(/^Deposit amount/), { target: { value: '5' } });
        await drain();
    });
    return utils;
}

async function pressCall(utils) {
    await domAct(async () => {
        const call = Array.from(utils.container.querySelectorAll('button'))
            .find((b) => /^Call/.test(b.textContent || ''));
        fireEvent.click(call);
        await drain(32);
    });
}

describe('Call contract with a deposit where the native coin is the only fee lane', () => {
    it('says the deposit has to go first, in the Deposit section, instead of blaming the price', async () => {
        const { messaging, calls } = harness(LTC_CHAIN, () => Promise.reject(batchRefusal()));
        const utils = await mountWithDeposit(messaging, LTC_CHAIN);
        // Close the Deposit section, so only the refusal can reopen it.
        const toggle = utils.container.querySelector('[data-form-section="deposit"] [data-form-section-toggle]');
        await domAct(async () => { fireEvent.click(toggle); await drain(); });
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        await pressCall(utils);

        const compose = calls.find((c) => c.method === 'composeForConfirm');
        expect(compose.args.actionData.action).toBe('BATCH');
        const text = utils.container.textContent;
        expect(text).not.toMatch(/has no LTC price/);
        expect(text).toContain("can't be sent with a contract call on this network");
        expect(text).toContain("use this contract's Deposit action first, then call the method without a deposit");
        const depositSection = utils.container.querySelector('[data-form-section="deposit"]');
        expect(depositSection.querySelector('[data-form-section-toggle]').getAttribute('aria-expanded')).toBe('true');
    });

    it.each([
        ['the network refuses to price the batch', batchRefusal],
        ['the wallet refuses the gas the batched call gets', gasRefusal],
    ])('asks for two transactions when %s', async (_label, refusal) => {
        const { messaging } = harness(LTC_CHAIN, () => Promise.reject(refusal()));
        const utils = await mountWithDeposit(messaging, LTC_CHAIN);
        await pressCall(utils);

        const text = utils.container.textContent;
        expect(text).toContain('Send two transactions: remove the deposit');
        expect(text).toContain("use this contract's Deposit action first, then call the method without a deposit");
        expect(text).toContain('gets its full gas only when sent on its own');
        expect(text).toContain('Nothing was signed or sent.');
    });

    it('notes on every chain that the deposit stays in the contract if the call fails', async () => {
        for (const chainId of [LTC_CHAIN, BTC_CHAIN]) {
            const { messaging } = harness(chainId, () => Promise.reject(new Error('unused')));
            const utils = await mountWithDeposit(messaging, chainId);
            expect(utils.container.textContent)
                .toContain('If the call fails, the deposit still goes through and stays in the contract.');
            utils.unmount();
        }
    });
});
