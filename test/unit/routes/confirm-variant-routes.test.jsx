// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The PSBT surface retains its transaction approval page. Sign message is
// covered here as a counterexample: a request started inside the wallet signs
// directly while external message requests retain their separate approval.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, act as domAct, fireEvent } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { PsbtSignForm } from '../../../packages/core/src/shared/routes/PsbtSignForm.jsx';
import { SignMessageForm } from '../../../packages/core/src/shared/routes/SignMessageForm.jsx';

const CHAIN = 'bitcoin-mainnet';
const OWN = 'bc1qexampleexampleexampleexampleexampleex';
const OTHER = 'bc1qotherotherotherotherotherotherotherx';

const HD_ADDRESS = Object.freeze({
    id: 'addr-hd-0',
    address: OWN,
    publicKey: '02aabbcc',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});

// Any even-length hex normalizes; the host mock decides what it "contains".
const PSBT_HEX = '70736274ff01000000';
const MULTISIGN_SCRIPT = `5121${`02${'11'.repeat(32)}`}21${`03${'22'.repeat(32)}`}21${`02${'33'.repeat(32)}`}53ae`;
const fixture = (name) => readFileSync(resolve('test/fixtures', name), 'utf8').trim();

const DECOMPOSED = Object.freeze({
    inputs: [{ address: OWN, value: 100000 }],
    outputs: [
        { address: OTHER, value: 90000 },
        { address: OWN, value: 5000 },
    ],
});

beforeEach(() => {
    resetWalletModes();
    vi.useFakeTimers({
        toFake: [
            'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
            'setImmediate', 'clearImmediate', 'requestAnimationFrame',
            'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
        ],
    });
});

// `walletMode` among the overrides is the mode of wallet `w`, published the way
// the shell does from the wallet list; every other override is a messaging method.
function recordingMessaging({ walletMode = 'full', ...overrides } = {}) {
    const calls = [];
    publishWalletModes({ wallets: [{ id: 'w', walletMode }], activeWalletId: 'w' });
    const target = {
        getAddressesByChain: () => Promise.resolve({ [CHAIN]: [HD_ADDRESS] }),
        getActiveAddresses: () => Promise.resolve({}),
        signerReady: () => Promise.resolve({ ready: false }),
        getSettings: () => Promise.resolve({}),
        listWallets: () => Promise.resolve([{ id: 'w', name: 'W', walletMode }]),
        getSignerStatus: () => Promise.resolve({ status: 'locked' }),
        preflight: (args) => {
            calls.push({ method: 'preflight', args });
            return Promise.resolve({ verdict: 'pass', findings: [], unverified: [] });
        },
    };
    Object.assign(target, overrides);
    const messaging = new Proxy(target, {
        get(t, prop) {
            if (prop in t) return t[prop];
            return (args) => {
                calls.push({ method: String(prop), args });
                return Promise.resolve({});
            };
        },
    });
    return { messaging, calls };
}

async function drainMicrotasks(rounds = 12) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

function mount(Form, messaging, props = {}) {
    return render(
        React.createElement(
            MessagingProvider,
            { shell: 'web', messaging },
            React.createElement(Form, { walletId: 'w', onBack() {}, ...props }),
        ),
    );
}

const typeIn = (utils, label, value) => {
    fireEvent.change(utils.getByLabelText(label), { target: { value } });
};

function findButton(utils, re) {
    return Array.from(utils.container.querySelectorAll('button'))
        .find((b) => re.test(b.textContent || ''));
}

describe('§5.5 PsbtSignForm routes through the PSBT confirm variant', () => {
    it('watcher mode never offers a password or a signing action', async () => {
        const { messaging, calls } = recordingMessaging({
            walletMode: 'watcher',
        });
        let utils;
        await domAct(async () => {
            utils = mount(PsbtSignForm, messaging);
            await drainMicrotasks();
        });

        expect(utils.queryByLabelText(/Password/i)).toBeNull();
        expect(utils.container.textContent).toContain('This watch-only wallet can\'t sign transactions');
        expect(findButton(utils, /Sign transaction/i)).toBeUndefined();
        expect(calls.some((c) => c.method === 'signPsbtUserInitiated')).toBe(false);
    });

    async function drive(parseResult, { openConfirm = true, input = PSBT_HEX } = {}) {
        const { messaging, calls } = recordingMessaging({
            parsePsbtRequest: (args) => {
                calls.push({ method: 'parsePsbtRequest', args });
                return Promise.resolve(parseResult);
            },
            signPsbtUserInitiated: (args) => {
                calls.push({ method: 'signPsbtUserInitiated', args });
                return Promise.resolve({ signedPsbtHex: 'bb11', txHex: 'cc22' });
            },
        });
        let utils;
        await domAct(async () => {
            utils = mount(PsbtSignForm, messaging);
            await drainMicrotasks();
        });
        await domAct(async () => {
            typeIn(utils, 'Unsigned transaction code', input);
            await drainMicrotasks();
        });
        if (openConfirm) {
            await domAct(async () => {
                fireEvent.click(findButton(utils, /Sign transaction/i));
                await drainMicrotasks();
            });
        }
        return { utils, calls };
    }

    it('shows the decoded transaction exactly before and during approval', async () => {
        const recipientA = 'bc1qrecipientaaaaaaaaaaaaaaaaaaaaaaaaaaa';
        const recipientB = 'bc1qrecipientbbbbbbbbbbbbbbbbbbbbbbbbbbb';
        const parsed = {
            decomposed: {
                inputs: [
                    { address: OWN, value: 150000 },
                    { address: null, value: 50000 },
                ],
                outputs: [
                    { address: recipientA, value: 120000 },
                    { address: recipientB, value: 20000 },
                    { address: OWN, value: 55000 },
                ],
            },
            action: null,
            actionDecodeReason: 'NO_OP_RETURN',
        };
        const { utils, calls } = await drive(parsed, { openConfirm: false });

        expect(utils.getAllByTestId('psbt-sign-input').map((row) => row.textContent)).toEqual([
            `Input${OWN}0.0015 BTC`,
            'Unknown input(unknown source script)0.0005 BTC',
        ]);
        expect(utils.getAllByTestId('psbt-sign-output').map((row) => row.textContent)).toEqual([
            `Recipient${recipientA}0.0012 BTC`,
            `Recipient${recipientB}0.0002 BTC`,
            `Change (back to you)${OWN}0.00055 BTC`,
        ]);
        expect(utils.container.textContent).toContain('Total in: 0.002 BTC');
        expect(utils.container.textContent).toContain('Total out: 0.00195 BTC');
        expect(utils.container.textContent).toContain('Network fee: 0.00005 BTC');

        await domAct(async () => {
            fireEvent.click(findButton(utils, /Sign transaction/i));
            await drainMicrotasks();
        });

        expect(utils.queryByTestId('psbt-input')).toBeNull();
        expect(utils.queryByTestId('psbt-output')).toBeNull();
        expect(utils.getByTestId('confirm-sentence')).toHaveTextContent('Sign this transaction');
        expect(utils.getByTestId('confirm-network')).toHaveTextContent('Bitcoin');
        expect(calls.some((call) => call.method === 'signPsbtUserInitiated')).toBe(false);
    });

    it('opens the confirm page with the input/output enumeration instead of signing inline', async () => {
        const { utils, calls } = await drive({
            decomposed: DECOMPOSED,
            action: { actionString: 'SEND|0|JDOG|1|bc1q', action: 'SEND', version: 0 },
            actionDecodeReason: null,
        });

        expect(utils.getByTestId('confirm-modal')).toBeTruthy();
        expect(utils.getByTestId('psbt-intent-panel')).toBeTruthy();
        expect(utils.getByTestId('psbt-action-intent')).toHaveTextContent('Carries an XChain Send action');
        // Nothing signed yet: opening the page is not authorizing.
        expect(calls.some((c) => c.method === 'signPsbtUserInitiated')).toBe(false);
    });

    it.each([
        {
            name: 'multisign-send.psbt.txt',
            carrierOutputs: 3,
            actionString: 'SEND|1|XCHAIN|50000000|1AirdropPLR7UaYMtMNN6tRhiVL39tdRrD|15000000|1ReserveD3HuFyyiNrs7FVN2S6wEJydND|5000000|1RewardsRQTXMAytLt4bBQvPEscKsSEXt',
            summary: 'Send 70000000 XCHAIN to 3 recipients',
            details: [
                ['Recipient 1', '50000000 XCHAIN to 1AirdropPLR7UaYMtMNN6tRhiVL39tdRrD'],
                ['Recipient 2', '15000000 XCHAIN to 1ReserveD3HuFyyiNrs7FVN2S6wEJydND'],
                ['Recipient 3', '5000000 XCHAIN to 1RewardsRQTXMAytLt4bBQvPEscKsSEXt'],
            ],
        },
        {
            name: 'multisign-fund.psbt.txt',
            carrierOutputs: 4,
            actionString: 'SEND|1|XCHAIN|25000|1Verify1vi11HodauDsRcsKbzshUyasdW|25000|1Verify2BwbHv7ixwu7nUqpNcoZmMNEZ9|25000|1Verify3UbCvjygFEfFYDMY1pfvRUPiXF|25000|1Verify4AqdJ9Uup5F4rPY7LE92TC21fQ|25000|1Verify5mVLUKjGpSjJHQD5n86kyPM2M1',
            summary: 'Send 125000 XCHAIN to 5 recipients',
            details: [
                ['Recipient 1', '25000 XCHAIN to 1Verify1vi11HodauDsRcsKbzshUyasdW'],
                ['Recipient 2', '25000 XCHAIN to 1Verify2BwbHv7ixwu7nUqpNcoZmMNEZ9'],
                ['Recipient 3', '25000 XCHAIN to 1Verify3UbCvjygFEfFYDMY1pfvRUPiXF'],
                ['Recipient 4', '25000 XCHAIN to 1Verify4AqdJ9Uup5F4rPY7LE92TC21fQ'],
                ['Recipient 5', '25000 XCHAIN to 1Verify5mVLUKjGpSjJHQD5n86kyPM2M1'],
            ],
        },
    ])('shows SEND v1 legs from $name without a refusal', async (sample) => {
        const input = fixture(sample.name);
        const parsed = {
            decomposed: {
                inputs: [{ address: OWN, value: 1000000 }],
                outputs: [
                    ...Array.from({ length: sample.carrierOutputs }, () => ({
                        address: null,
                        value: 800,
                        scriptType: 'unknown',
                        scriptPubKeyHex: MULTISIGN_SCRIPT,
                    })),
                    { address: OWN, value: 990000 },
                ],
            },
            action: {
                actionString: sample.actionString,
                action: 'SEND',
                version: 1,
                carrier: 'MULTISIGN',
                carrierOutputs: sample.carrierOutputs,
                summary: sample.summary,
                details: sample.details.map(([label, value]) => ({ label, value })),
                warnings: [],
            },
            actionDecodeReason: null,
        };
        const { utils, calls } = await drive(parsed, { input, openConfirm: false });

        expect(calls.find((call) => call.method === 'parsePsbtRequest')?.args.psbtHex)
            .toBe(Buffer.from(input, 'base64').toString('hex'));
        expect(utils.getAllByTestId('psbt-sign-output').slice(0, sample.carrierOutputs)
            .every((row) => row.textContent.includes('XChain data output'))).toBe(true);
        await domAct(async () => {
            fireEvent.click(findButton(utils, /Sign transaction/i));
            await drainMicrotasks();
        });
        expect(utils.queryByTestId('confirm-refusal')).toBe(null);
        expect(utils.getByTestId('psbt-action-name')).toHaveTextContent('SEND v1');
        expect(utils.getByTestId('psbt-action-intent')).toHaveTextContent(sample.summary);
        for (const [label, value] of sample.details) {
            expect(utils.getByTestId('psbt-action-details')).toHaveTextContent(label);
            expect(utils.getByTestId('psbt-action-details')).toHaveTextContent(value);
        }
    });

    it('Reject returns to the form with the transaction and selections intact', async () => {
        const { utils, calls } = await drive({
            decomposed: DECOMPOSED,
            action: null,
            actionDecodeReason: 'NO_OP_RETURN',
        });

        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-reject'));
            await drainMicrotasks();
        });

        expect(utils.queryByTestId('confirm-modal')).toBeNull();
        expect(utils.getByLabelText('Unsigned transaction code').value).toBe(PSBT_HEX);
        expect(utils.getByLabelText('Signing address').value).toBe(HD_ADDRESS.address);
        expect(calls.some((c) => c.method === 'signPsbtUserInitiated')).toBe(false);
    });

    it('runs pre-flight only when the PSBT carries a readable action', async () => {
        const { calls } = await drive({
            decomposed: DECOMPOSED,
            action: { actionString: 'SEND|0|JDOG|1|bc1q', action: 'SEND', version: 0 },
            actionDecodeReason: null,
        });
        expect(calls.some((c) => c.method === 'preflight')).toBe(true);
    });

    it('signs with the password typed ON the confirm page', async () => {
        const { utils, calls } = await drive({
            decomposed: DECOMPOSED,
            action: { actionString: 'SEND|0|JDOG|1|bc1q', action: 'SEND', version: 0 },
            actionDecodeReason: null,
        });
        await domAct(async () => {
            typeIn(utils, 'Password', 'hunter2');
            await drainMicrotasks();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-approve'));
            await drainMicrotasks();
        });
        const submit = calls.find((c) => c.method === 'signPsbtUserInitiated');
        expect(submit).toBeTruthy();
        expect(submit.args).toMatchObject({ psbtHex: PSBT_HEX, password: 'hunter2' });
    });

    it('signs an ORDINARY PAYMENT that spends our own inputs (no false block)', async () => {
        // The regression this pins: NO_OP_RETURN means there is no XChain
        // action at all, which decodeActionFromPsbt reports the same way it
        // reports an unreadable one. Refusing here would block the commonest
        // use of this screen outright.
        const { utils, calls } = await drive({
            decomposed: DECOMPOSED,
            action: null,
            actionDecodeReason: 'NO_OP_RETURN',
        });
        expect(utils.queryByTestId('confirm-refusal')).toBe(null);
        expect(utils.queryByTestId('psbt-action-none')).toBe(null);
        expect(utils.getByTestId('confirm-sentence')).toHaveTextContent('Sign this transaction');
        await domAct(async () => {
            typeIn(utils, 'Password', 'hunter2');
            await drainMicrotasks();
        });
        expect(utils.getByTestId('confirm-approve').disabled).toBe(false);
        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-approve'));
            await drainMicrotasks();
        });
        expect(calls.find((c) => c.method === 'signPsbtUserInitiated')).toBeTruthy();
    });

    it('REFUSES a wallet-spending PSBT whose action is present but unreadable', async () => {
        const { utils, calls } = await drive({
            decomposed: DECOMPOSED,
            action: null,
            actionDecodeReason: 'P2SH_P2WSH_UNSUPPORTED',
        });
        expect(utils.getByTestId('confirm-refusal')).toBeTruthy();
        // G130: Approve keeps its colour; a tap repeats the refusal at the
        // top of the page and signs nothing.
        expect(utils.getByTestId('confirm-approve').disabled).toBe(false);
        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-approve'));
            await drainMicrotasks();
        });
        expect(utils.getByTestId('confirm-blocked')).toBeTruthy();
        expect(calls.find((c) => c.method === 'signPsbtUserInitiated')).toBeFalsy();
        // No password field is even offered on a refusal.
        expect(utils.queryByLabelText('Password')).toBe(null);
        // A refusal must not be a dead end: Reject still works.
        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-reject'));
            await drainMicrotasks();
        });
        expect(utils.queryByTestId('confirm-modal')).toBe(null);
        expect(calls.some((c) => c.method === 'signPsbtUserInitiated')).toBe(false);
    });
});

describe('SignMessageForm signs directly from the wallet form', () => {
    it('watcher mode never offers a password or a signing action', async () => {
        const { messaging, calls } = recordingMessaging({
            walletMode: 'watcher',
        });
        let utils;
        await domAct(async () => {
            utils = mount(SignMessageForm, messaging);
            await drainMicrotasks();
        });

        expect(utils.queryByLabelText(/Password/i)).toBeNull();
        expect(utils.container.textContent).toContain('This watch-only wallet can\'t sign messages');
        expect(findButton(utils, /Sign message/i)).toBeUndefined();
        expect(calls.some((c) => c.method === 'signMessageRequest')).toBe(false);
    });

    async function drive(message) {
        const { messaging, calls } = recordingMessaging({
            signerReady: () => Promise.resolve({ ready: true }),
            signMessageRequest: (args) => {
                calls.push({ method: 'signMessageRequest', args });
                return Promise.resolve({ signature: 'sig-abc' });
            },
        });
        let utils;
        await domAct(async () => {
            utils = mount(SignMessageForm, messaging);
            await drainMicrotasks();
        });
        await domAct(async () => {
            typeIn(utils, 'Message', message);
            await drainMicrotasks();
        });
        await domAct(async () => {
            fireEvent.click(findButton(utils, /Sign message/i));
            await drainMicrotasks();
        });
        return { utils, calls };
    }

    it('submits the exact text without opening a confirm page', async () => {
        const MESSAGE = 'proof of control\n  indented line';
        const { utils, calls } = await drive(MESSAGE);
        expect(utils.queryByTestId('confirm-modal')).toBeNull();
        expect(calls.find((c) => c.method === 'signMessageRequest')?.args)
            .toMatchObject({ message: MESSAGE, addressId: HD_ADDRESS.id });
        expect(utils.container.textContent).toContain('sig-abc');
    });

    it('keeps the signature and copy action on the form', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        const { utils, calls } = await drive('proof of control');
        const submit = calls.find((c) => c.method === 'signMessageRequest');
        expect(submit).toBeTruthy();
        expect(submit.args).toMatchObject({ message: 'proof of control', password: '' });
        expect(utils.getByLabelText('Message')).toHaveValue('proof of control');
        expect(utils.container.textContent).toContain('sig-abc');
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Copy Signature' }));
            await drainMicrotasks();
        });
        expect(writeText).toHaveBeenCalledWith('sig-abc');
    });

    it('clears a settled signature when the message changes', async () => {
        const { utils } = await drive('approved message');
        expect(utils.container.textContent).toContain('sig-abc');
        await domAct(async () => {
            typeIn(utils, 'Message', 'later edit');
            await drainMicrotasks();
        });
        expect(utils.container.textContent).not.toContain('sig-abc');
        expect(utils.container.textContent).toContain('The signature appears here after you sign.');
    });

    it('surfaces a rejected signing request without leaking its promise', async () => {
        const { messaging } = recordingMessaging({
            signMessageRequest: () => Promise.reject(new Error('signing backend unavailable')),
        });
        let utils;
        await domAct(async () => {
            utils = mount(SignMessageForm, messaging);
            await drainMicrotasks();
        });
        await domAct(async () => {
            typeIn(utils, 'Message', 'proof of control');
            typeIn(utils, 'Password', 'hunter2');
            fireEvent.click(findButton(utils, /Sign message/i));
            await drainMicrotasks();
        });

        expect(utils.getByRole('alert').textContent).toContain('signing backend unavailable');
    });

    it('never renders approval controls for an in-wallet sign', async () => {
        const { utils, calls } = await drive('keep me');
        expect(utils.queryByTestId('confirm-modal')).toBe(null);
        expect(utils.queryByTestId('confirm-reject')).toBe(null);
        expect(utils.queryByTestId('confirm-approve')).toBe(null);
        expect(calls.some((c) => c.method === 'signMessageRequest')).toBe(true);
        expect(utils.getByLabelText('Message').value).toBe('keep me');
    });
});
