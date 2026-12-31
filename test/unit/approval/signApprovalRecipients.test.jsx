// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// @vitest-environment jsdom

// The recipients and the sentence a transaction request shows. The describer
// is the SDK's own, and the actions are read from their action strings.

import React from 'react';
import { createRequire } from 'node:module';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { bech32 } from '@scure/base';
import { readActionString, shownActionParams } from '../../../packages/core/src/flows/readBackAction.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const require = createRequire(import.meta.url);
const { parse } = require('xchain-sdk/src/decoder/parse.js');
const { describe: describeAction } = require('xchain-sdk/src/decoder/describe.js');

const state = vi.hoisted(() => ({ parsed: null, preview: null, own: [], describe: null }));

vi.mock('../../../packages/core/src/shared/hooks/useFeeFiat.js', () => ({
    useFeeFiat: () => ({ formatNativeFee: () => null }),
}));
vi.mock('../../../packages/core/src/shared/approval/index.js', () => ({
    listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
    getSettings: async () => ({ walletMode: 'full' }),
    getAddressesByChain: async () => ({ 'bitcoin-regtest': state.own.map((address) => ({ address })) }),
    getAddressBalances: async () => ({}),
    getTokenInfo: async () => null,
    parsePsbt: async () => state.parsed,
    parseCoSign: async () => state.preview,
    requoteNativeFee: async () => null,
    resolveApproval: async () => ({}),
    describeAction: async (request) => state.describe(request),
    preflight: async () => ({ verdict: 'pass', findings: [], unverified: [] }),
}));
vi.stubGlobal('React', React);

const { SignApproval } = await import('../../../packages/core/src/shared/approval/SignApproval.jsx');

const CHAIN = 'bitcoin-regtest';
const chainRegistry = defaultRegistry();
const address = (n) => bech32.encode('bcrt', [0, ...bech32.toWords(new Uint8Array(20).fill(n))]);
const FROM = address(1);
const CHANGE = address(2);
const A = address(3);
const B = address(4);

state.own = [FROM, CHANGE];
state.describe = ({ action, version, params, chainId, ownAddresses }) => (
    describeAction({ action, version, params }, { chainId, chainRegistry, ownAddresses })
);

const transaction = (outputs) => {
    const paid = outputs.reduce((sum, output) => sum + output.value, 0);
    return { inputs: [{ address: FROM, value: paid + 1000 }], outputs };
};
const coinPayment = (...outputs) => ({
    decomposed: transaction(outputs), action: null, actionDecodeReason: 'NO_OP_RETURN',
});
function readAction(actionString) {
    const { action, version } = parse(actionString, { validate: false });
    return { actionString, action, version, params: shownActionParams(readActionString(actionString)) };
}

async function open(kind, payload) {
    render(<SignApproval
        id="request"
        kind={kind}
        payload={{ origin: 'https://app.example', chainId: CHAIN, payload }}
        onReject={() => {}}
    />);
    await waitFor(() => {
        expect(document.body.textContent).toContain('Wallet 1');
        expect(document.body.textContent).not.toMatch(/Checking|Decoding/);
        expect(screen.getByTestId('confirm-sentence').textContent)
            .not.toMatch(/^(?:Sign this transaction|Review this action)/);
    });
    const facts = screen.getByTestId('confirm-facts');
    const rows = [...facts.querySelectorAll('dt')].map((label) => ({
        label: label.textContent,
        value: label.nextElementSibling.textContent,
        cell: label.nextElementSibling,
    }));
    return { sentence: screen.getByTestId('confirm-sentence').textContent, rows };
}
const openPsbt = (parsed) => {
    state.parsed = parsed;
    return open('signPsbt', { psbtHex: '70736274ff00' });
};
const openCoSign = (actionString) => {
    const { action, params } = readAction(actionString);
    state.preview = {
        account: { id: 'agent-1', name: 'Agent one', chainId: CHAIN, aggregateAddress: FROM },
        decodeOk: true, policyOk: true, action, params, actionString, coins: { leaving: [], feeSats: '1000' },
    };
    return open('coSign', { accountId: 'agent-1', psbtHex: '70736274ff00' });
};
const pairs = (rows, pattern) => rows.filter(({ label }) => pattern.test(label)).map(({ label, value }) => [label, value]);

afterEach(cleanup);
afterAll(() => vi.unstubAllGlobals());

describe('the recipients of a coin payment', () => {
    it('gives each one a row with its whole address and its amount', async () => {
        const { sentence, rows } = await openPsbt(coinPayment(
            { address: A, value: 50_000 },
            { address: B, value: 7_000 },
            { address: CHANGE, value: 900_000 },
        ));
        expect(sentence).toBe('Send 0.00057 BTC to 2 recipients');
        expect(pairs(rows, /^Recipient/)).toEqual([
            ['Recipient 1', `0.0005 BTC to ${A}`],
            ['Recipient 2', `0.00007 BTC to ${B}`],
        ]);
        for (const { cell } of rows.filter(({ label }) => /^Recipient/.test(label))) {
            expect(cell.className).not.toMatch(/oneLine/);
        }
        expect(screen.getByTestId('confirm-facts')).not.toHaveTextContent(CHANGE);
    });

    it('lists as many as there are', async () => {
        const outputs = Array.from({ length: 30 }, (_, index) => ({ address: address(20 + index), value: 1_000 + index }));
        const { sentence, rows } = await openPsbt(coinPayment(...outputs));
        expect(sentence).toBe('Send 0.00030435 BTC to 30 recipients');
        const listed = pairs(rows, /^Recipient/);
        expect(listed).toHaveLength(30);
        outputs.forEach((output, index) => expect(listed[index][1]).toMatch(new RegExp(` BTC to ${output.address}$`)));
    });

    it('states one recipient for an address that several outputs pay', async () => {
        const one = await openPsbt(coinPayment({ address: A, value: 50_000 }, { address: A, value: 7_000 }));
        expect(one.sentence).toBe('Send 0.00057 BTC to the address below for app.example');
        expect(pairs(one.rows, /^(?:To|Recipient)/)).toEqual([['To', A]]);
        cleanup();
        const two = await openPsbt(coinPayment(
            { address: A, value: 50_000 }, { address: B, value: 1_000 }, { address: A, value: 7_000 },
        ));
        expect(two.sentence).toBe('Send 0.00058 BTC to 2 recipients');
        expect(pairs(two.rows, /^Recipient/)).toEqual([
            ['Recipient 1', `0.00057 BTC to ${A}`],
            ['Recipient 2', `0.00001 BTC to ${B}`],
        ]);
    });

    it('states the total of large amounts', async () => {
        const { sentence, rows } = await openPsbt(coinPayment(
            { address: A, value: 150_000_000_000 }, { address: B, value: 250_050_000_000 },
        ));
        expect(sentence).toBe('Send 4,000.5 BTC to 2 recipients');
        expect(pairs(rows, /^Recipient/)).toEqual([
            ['Recipient 1', `1500 BTC to ${A}`],
            ['Recipient 2', `2500.5 BTC to ${B}`],
        ]);
    });

    it('names the coin paid beside an action in a row of its own', async () => {
        const { sentence, rows } = await openPsbt({
            decomposed: transaction([{ address: A, value: 50_000 }, { address: CHANGE, value: 900_000 }]),
            action: readAction(`SEND|0|GOLD|5|${A}`),
            actionDecodeReason: null,
        });
        expect(sentence).toBe('Send 5 GOLD to the address below for app.example');
        expect(pairs(rows, /^(?:To|Pays to)/)).toEqual([['To', A], [`Pays to ${A}`, '0.0005 BTC']]);
    });
});

describe('the sentence of a transaction request', () => {
    const BELOW = 'the address below for app.example';
    it.each([
        ['SEND', `SEND|0|GOLD|5|${A}`, `Send 5 GOLD to ${BELOW}`],
        ['SEND to several', `SEND|1|GOLD|5|${A}|6|${B}`, 'Send 11 GOLD to 2 recipients'],
        ['SWEEP', `SWEEP|0|${A}|1|1`, `Sweep balances, ownerships to ${BELOW}`],
        ['encrypted MESSAGE', `MESSAGE|2|BTC|${A}|abcd`, `Send encrypted message to ${BELOW}`],
        ['public MESSAGE', `MESSAGE|3|BTC|${A}|hello`, `Send public message to ${BELOW}`],
        ['MESSAGE key of the signing address', `MESSAGE|0|BTC|${FROM}|1|abcd`, `Publish messaging key for ${BELOW}`],
        ['MINT', `MINT|0|GOLD|5|${A}`, `Mint 5 GOLD to ${A}`],
        ['MINT to the signing address', `MINT|0|GOLD|5|${FROM}`, `Mint 5 GOLD to ${BELOW}`],
        ['VOTE delegation to the signing address', `VOTE|3|GOLD|${FROM}`, `Delegate GOLD voting power to ${BELOW}`],
        ['XBRIDGE back', `XBRIDGE|1|${A}|5`, `Bridge 5 XCHAIN back from Bitcoin to ${BELOW}`],
        ['BROADCAST', 'BROADCAST|2|to|1', 'Publish feed to'],
        ['ORDER', 'ORDER|0||GOLD|5|||JUNK|6', 'Buy 6 JUNK for 5 GOLD'],
        ['DESTROY', 'DESTROY|0|GOLD|5', 'Destroy 5 GOLD'],
    ])('%s', async (_name, actionString, sentence) => {
        const shown = await openPsbt({
            decomposed: transaction([{ address: CHANGE, value: 900_000 }]),
            action: readAction(actionString),
            actionDecodeReason: null,
        });
        expect(shown.sentence).toBe(sentence);
        cleanup();
        const coSigned = await openCoSign(actionString);
        expect(coSigned.sentence).toBe(sentence.endsWith(BELOW) ? sentence : `${sentence} for app.example`);
    });
});
