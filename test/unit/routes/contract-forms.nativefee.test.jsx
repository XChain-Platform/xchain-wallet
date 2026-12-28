// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The native-coin fee lane on the two contract authoring forms.
//
// DEPLOY and EXECUTE were the last fee-bearing forms with no fee lane at all,
// which was defensible only while contracts were Bitcoin-only: there the
// protocol fee comes out of an XCHAIN balance by default and the user never has
// to say anything. On LTC/DOGE there is no XCHAIN lane, so an action composed
// without a FEE_DESTINATION output is broadcast, spends a real miner fee, and
// then indexes `insufficient fee (native coin output required)`. The lane has
// to be here, and non-optional, BEFORE BTC_EXCLUSIVE_ACTIONS opens these two.
//
// What is worth driving rather than reading:
//
//   1. On a chain with no XCHAIN lane the row is a statement and the flag is on
//      without the user touching anything. An unticked opt-in there is the
//      pre-fix bug wearing the post-fix hook.
//   2. Compose AND submit carry the flag. Compose is the load-bearing one: the
//      fee output has to be inside the PSBT the user approves and the tamper
//      check verifies, not bolted on afterwards.
// 3. The valid:null caveat is SHOWN. prices these two off the gas
//      schedule without a dry-run, so "the quote came back fine" does not mean
//      "the action will be accepted", and the fee is spent either way. Every
//      other form's quote carries a verdict; these two must not imply one.

import { afterEach, describe, it, expect } from 'vitest';
import { render, act as domAct, fireEvent } from '@testing-library/react';
import React from 'react';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { DeployContractForm } from '../../../packages/core/src/shared/routes/DeployContractForm.jsx';
import { ExecuteContractForm } from '../../../packages/core/src/shared/routes/ExecuteContractForm.jsx';
import { NATIVE_FEE_UNVERIFIED_NOTICE } from '../../../packages/core/src/sdk/nativeFeePreflight.js';

const BTC_CHAIN = 'bitcoin-mainnet';
// A chain with NO XCHAIN fee lane, where the native-coin output is the only way
// to pay a protocol fee. EXECUTE reaches it through a chainId prop today; DEPLOY
// picks its own chains off the registry, which still gates contracts to BTC.
const LTC_CHAIN = 'litecoin-regtest';

const HD_ADDRESS = Object.freeze({
    id: 'addr-hd-0',
    address: 'bc1qexampleexampleexampleexampleexampleex',
    publicKey: '02aabbcc',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});

const CONTRACT_SOURCE = 'function main() { return 1; }';

function blockLimitRefusal() {
    return Object.assign(new Error('Encoder RPC error: invalid: BLOCK_LIMIT'), {
        name: 'SDKEncoderError',
        code: 'ENCODER_RPC_ERROR',
    });
}

const rejectAtBlockLimit = () => Promise.reject(blockLimitRefusal());

function harness(chainId, overrides = {}) {
    const calls = [];
    const record = (method) => (args) => {
        calls.push({ method, args });
        return Promise.resolve({});
    };
    const target = {
        getAddressesByChain: () => Promise.resolve({ [chainId]: [HD_ADDRESS] }),
        getActiveAddresses: () => Promise.resolve({}),
        getSettings: () => Promise.resolve({ walletMode: 'full' }),
        signerReady: () => Promise.resolve({ ready: false }),
        getSignerStatus: () => Promise.resolve({ status: 'locked' }),
        preflight: () => Promise.resolve({ verdict: 'pass', findings: [], unverified: [] }),
        // EXECUTE picks its method from the declared list.
        getContractByActionIndex: () => Promise.resolve({
            data: { abi: { version: 1, methods: { ping: { params: [] } } } },
        }),
        listContractTemplates: () => Promise.resolve({ templates: [], patterns: [] }),
        listPendingDeploys: () => Promise.resolve([]),
        planDeploy: () => Promise.resolve({ single: true, totalChunks: 0, codeHash: 'ab' }),
        composeForConfirm: (args) => {
            calls.push({ method: 'composeForConfirm', args });
            return Promise.resolve({
                psbt: 'aa00', encoding: 'psbt', actionString: 'ACT|0', version: 0,
            });
        },
        deployAction: record('deployAction'),
        executeAction: record('executeAction'),
    };
    Object.assign(target, overrides);
    const messaging = new Proxy(target, {
        get(t, prop) {
            if (prop in t) return t[prop];
            if (prop === 'quoteProtocolFee') return undefined;
            return record(String(prop));
        },
    });
    return { messaging, calls };
}

async function drain(rounds = 16) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

function mount(Component, messaging, props) {
    return render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(Component, { walletId: 'w', onBack() {}, ...props }),
        ),
    );
}

function button(utils, re) {
    return Array.from(utils.container.querySelectorAll('button'))
        .find((b) => re.test(b.textContent || ''));
}

async function mountExecute(messaging, chainId) {
    let utils;
    await domAct(async () => {
        utils = mount(ExecuteContractForm, messaging, { chainId, contractActionIndex: '2308' });
        await drain();
    });
    // The declared list's only method, ping, is preselected.
    expect(utils.getByLabelText('Method')).toHaveValue('ping');
    return utils;
}

async function mountDeploy(messaging) {
    let utils;
    await domAct(async () => {
        utils = mount(DeployContractForm, messaging, {});
        await drain();
    });
    await domAct(async () => {
        fireEvent.change(utils.getByLabelText('Code source'), { target: { value: CONTRACT_SOURCE } });
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '50000' } });
        await drain();
    });
    return utils;
}

// Compose -> approve, the one path a full-mode wallet takes.
async function reviewAndApprove(utils, label) {
    await domAct(async () => {
        fireEvent.click(button(utils, label));
        await drain();
    });
    await domAct(async () => {
        fireEvent.change(utils.getByLabelText('Password'), { target: { value: 'hunter2' } });
        await drain();
    });
    await domAct(async () => {
        fireEvent.click(utils.getByTestId('confirm-approve'));
        await drain();
    });
}

describe('EXECUTE carries the native-coin fee lane', () => {
    it('forces the fee on a chain with no XCHAIN lane, and states it instead of offering a choice', async () => {
        const { messaging, calls } = harness(LTC_CHAIN);
        const utils = await mountExecute(messaging, LTC_CHAIN);

        expect(utils.container.textContent).toContain('Priced at review');
        // Anchored: the row's help tip is labelled "About Pay protocol fee in …".
        const feeSwitch = utils.getByLabelText(/^Pay protocol fee in LTC/);
        expect(feeSwitch.checked).toBe(true);
        expect(feeSwitch.disabled).toBe(true);
        // The caveat rides along on the mandatory variant too: there is no
        // opting out of the forfeiture risk on this chain, only knowing about it.
        expect(utils.container.textContent).toContain(NATIVE_FEE_UNVERIFIED_NOTICE);

        await reviewAndApprove(utils, /^Call/);

        const compose = calls.find((c) => c.method === 'composeForConfirm');
        expect(compose.args.encoderOpts.payFeeInNativeCoin).toBe(true);
        const submit = calls.find((c) => c.method === 'executeAction');
        expect(submit.args.payFeeInNativeCoin).toBe(true);
        // Approve signs the composed PSBT, so the fee output the user saw is the
        // one that gets broadcast.
        expect(submit.args.prebuiltPsbt).toMatchObject({ psbtHex: 'aa00' });
    });

    it('keeps it an opt-in on Bitcoin, absent (not false) until ticked', async () => {
        const off = harness(BTC_CHAIN);
        const utils = await mountExecute(off.messaging, BTC_CHAIN);

        expect(utils.getByLabelText(/^Pay protocol fee in BTC/)).toBeTruthy();
        // Nothing to warn about while the fee is an XCHAIN debit: a rejected
        // action costs no protocol fee at all.
        expect(utils.container.textContent).not.toContain(NATIVE_FEE_UNVERIFIED_NOTICE);

        await reviewAndApprove(utils, /^Call/);
        expect(off.calls.find((c) => c.method === 'composeForConfirm').args.encoderOpts.payFeeInNativeCoin)
            .toBeUndefined();
        expect(off.calls.find((c) => c.method === 'executeAction').args.payFeeInNativeCoin)
            .toBeUndefined();

        const on = harness(BTC_CHAIN);
        const ticked = await mountExecute(on.messaging, BTC_CHAIN);
        await domAct(async () => {
            fireEvent.click(ticked.getByLabelText(/^Pay protocol fee in BTC/));
            await drain();
        });
        // Ticking it is what makes the unverified caveat relevant, so it appears
        // with the choice rather than before it.
        expect(ticked.container.textContent).toContain(NATIVE_FEE_UNVERIFIED_NOTICE);

        await reviewAndApprove(ticked, /^Call/);
        expect(on.calls.find((c) => c.method === 'composeForConfirm').args.encoderOpts.payFeeInNativeCoin)
            .toBe(true);
        expect(on.calls.find((c) => c.method === 'executeAction').args.payFeeInNativeCoin).toBe(true);
    });

    it('reports whether the refused call paid its contract fee in XCHAIN or BTC', async () => {
        const off = harness(BTC_CHAIN, { executeAction: rejectAtBlockLimit });
        const xchainFee = await mountExecute(off.messaging, BTC_CHAIN);
        await reviewAndApprove(xchainFee, /^Call/);
        expect(xchainFee.container.textContent).toContain(
            'No XCHAIN was charged. The network fee is already spent.',
        );
        expect(xchainFee.container.textContent).not.toContain('contract fee you paid in BTC');
        xchainFee.unmount();

        const on = harness(BTC_CHAIN, { executeAction: rejectAtBlockLimit });
        const btcFee = await mountExecute(on.messaging, BTC_CHAIN);
        await domAct(async () => {
            fireEvent.click(btcFee.getByLabelText(/^Pay protocol fee in BTC/));
            await drain();
        });
        await reviewAndApprove(btcFee, /^Call/);
        expect(btcFee.container.textContent).toContain(
            'The network fee, and the contract fee you paid in BTC, are already spent.',
        );
    });
});

describe('DEPLOY carries the native-coin fee lane', () => {
    it('threads the opt-in into both the composed PSBT and the signing submit', async () => {
        const { messaging, calls } = harness(BTC_CHAIN);
        const utils = await mountDeploy(messaging);

        await domAct(async () => {
            fireEvent.click(utils.getByLabelText(/^Pay protocol fee in BTC/));
            await drain();
        });
        expect(utils.container.textContent).toContain(NATIVE_FEE_UNVERIFIED_NOTICE);

        await reviewAndApprove(utils, /^Publish/);

        const compose = calls.find((c) => c.method === 'composeForConfirm');
        expect(compose.args.actionData.action).toBe('DEPLOY');
        expect(compose.args.encoderOpts.payFeeInNativeCoin).toBe(true);
        const submit = calls.find((c) => c.method === 'deployAction');
        expect(submit.args.payFeeInNativeCoin).toBe(true);
        expect(submit.args.prebuiltPsbt).toMatchObject({ psbtHex: 'aa00' });
    });

    it('leaves the flag off the payload when the fee stays in XCHAIN', async () => {
        const { messaging, calls } = harness(BTC_CHAIN);
        const utils = await mountDeploy(messaging);

        await reviewAndApprove(utils, /^Publish/);

        expect(calls.find((c) => c.method === 'composeForConfirm').args.encoderOpts.payFeeInNativeCoin)
            .toBeUndefined();
        expect(calls.find((c) => c.method === 'deployAction').args.payFeeInNativeCoin).toBeUndefined();
    });

    it('reports whether the refused publish paid its contract fee in XCHAIN or BTC', async () => {
        const off = harness(BTC_CHAIN, { deployAction: rejectAtBlockLimit });
        const xchainFee = await mountDeploy(off.messaging);
        await reviewAndApprove(xchainFee, /^Publish/);
        expect(xchainFee.container.textContent).toContain(
            'No XCHAIN was charged. The network fee is already spent.',
        );
        expect(xchainFee.container.textContent).not.toContain('contract fee you paid in BTC');
        xchainFee.unmount();

        const on = harness(BTC_CHAIN, { deployAction: rejectAtBlockLimit });
        const btcFee = await mountDeploy(on.messaging);
        await domAct(async () => {
            fireEvent.click(btcFee.getByLabelText(/^Pay protocol fee in BTC/));
            await drain();
        });
        await reviewAndApprove(btcFee, /^Publish/);
        expect(btcFee.container.textContent).toContain(
            'The network fee, and the contract fee you paid in BTC, are already spent.',
        );
    });
});

describe('a form changed while the wallet composes', () => {
    // Each compose waits until the test lands it.
    function heldComposes(chainId) {
        const lands = [];
        const composed = [];
        const released = [];
        const { messaging } = harness(chainId, {
            getAddressesByChain: () => Promise.resolve({ [chainId]: [HD_ADDRESS] }),
            composeForConfirm: (args) => {
                composed.push(args);
                const token = `token-${composed.length}`;
                return new Promise((resolve) => {
                    lands.push(() => resolve({
                        psbt: 'aa00', encoding: 'psbt', actionString: 'ACT|0', version: 0, releaseEncoderInputsToken: token,
                    }));
                });
            },
            releaseEncoderInputs: ({ token }) => { released.push(token); return Promise.resolve({ released: true }); },
        });
        return { messaging, lands, composed, released };
    }
    const tap = (utils, label) => domAct(async () => { fireEvent.click(button(utils, label)); await drain(); });

    it.each([
        ['call', /^Call/, (messaging) => mountExecute(messaging, BTC_CHAIN), (utils) => {
            fireEvent.click(utils.getByLabelText(/^Pay protocol fee in BTC/));
        }, (args) => args.encoderOpts.payFeeInNativeCoin === true],
        ['publish', /^Publish Contract/, mountDeploy, (utils) => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: `${CONTRACT_SOURCE} // two` } });
        }, (args) => args.actionData.params.CODE !== undefined],
    ])('ends the wait for the old %s, hands its inputs back and reviews the new one', async (_kind, label, open, change, isNew) => {
        const h = heldComposes(BTC_CHAIN);
        const utils = await open(h.messaging);
        await tap(utils, label);
        expect(h.composed).toHaveLength(1);

        await domAct(async () => { change(utils); await drain(); });
        expect(button(utils, label)).not.toBeDisabled();
        await domAct(async () => { h.lands[0](); await drain(); });
        expect(utils.queryByTestId('confirm-approve')).toBeNull();
        expect(h.released).toEqual(['token-1']);

        await tap(utils, label);
        expect(h.composed).toHaveLength(2);
        expect(isNew(h.composed[1])).toBe(true);
        expect(h.composed[1]).not.toEqual(h.composed[0]);
        await domAct(async () => { h.lands[1](); await drain(); });
        expect(utils.getByTestId('confirm-approve')).toBeTruthy();
        expect(h.released).toEqual(['token-1']);
    });
});

describe('a refusal beside the review', () => {
    afterEach(() => resetWalletModes());

    const NOT_CHECKED = /Not checked with the network/;
    const forfeit = (error) => Object.assign(
        new Error(`native-coin fee pre-flight failed (invalid): ${error}`), { name: 'NativeFeeForfeitError' },
    );
    const tap = (utils, label) => domAct(async () => { fireEvent.click(button(utils, label)); await drain(); });

    it.each([
        [BTC_CHAIN, 'invalid: CONTRACT_ACTION_INDEX (unknown)', /contract couldn't be found/, false],
        [LTC_CHAIN, 'fee quote busy (8 quotes already pending); retry shortly', /network is busy/, true],
    ])('says the watch-only call was not checked only while that is true, on %s: %s', async (chainId, error, words, noteStays) => {
        const { messaging } = harness(chainId, {
            getSettings: () => Promise.resolve({ walletMode: 'watcher' }),
            buildActionPsbtRequest: () => Promise.reject(forfeit(error)),
        });
        publishWalletModes({ wallets: [{ id: 'w', walletMode: 'watcher' }], activeWalletId: 'w' });
        const utils = await mountExecute(messaging, chainId);
        await tap(utils, /^Call/);
        expect(utils.container.textContent).toMatch(NOT_CHECKED);
        await tap(utils, /^Approve/);
        expect(utils.container.textContent).toMatch(words);
        expect(NOT_CHECKED.test(utils.container.textContent)).toBe(noteStays);
    });

    it('does not say nothing was sent when a many-part publish cannot read its saved parts', async () => {
        let lists = 0;
        const { messaging } = harness(BTC_CHAIN, {
            planDeploy: () => Promise.resolve({ single: false, totalChunks: 3, codeHash: 'ab' }),
            listPendingDeploys: () => { lists += 1; return lists === 1 ? Promise.resolve([]) : Promise.reject(new Error('locked')); },
            quoteProtocolFee: () => Promise.resolve({
                supported: true, valid: null, multipartFee: true, transactionCount: 4, xchainFee: '4',
                requiredFeeSats: 4000, requiredFeeSatsExact: '4000', limitFeeSatsExact: '4400', limitXchainFee: '4.4',
            }),
            deployChunked: () => Promise.reject(forfeit('invalid: CODE_HASH (assembly mismatch)')),
            validateContractCode: () => Promise.resolve({ valid: true, errors: [], warnings: [] }),
        });
        const utils = await mountDeploy(messaging);
        await domAct(async () => { await new Promise((resolve) => { setTimeout(resolve, 700); }); });
        await tap(utils, /^Publish Contract/);
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Password'), { target: { value: 'hunter2' } });
            await drain();
        });
        await domAct(async () => { fireEvent.click(utils.getByTestId('confirm-approve')); await drain(); });
        expect(utils.getByTestId('confirm-refusal')).toHaveTextContent("The network won't accept this contract as written. Its reason: CODE_HASH (assembly mismatch)");
        expect(utils.container.textContent).not.toMatch(/Nothing was sent|Check your activity first/);
    });
});
