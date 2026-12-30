// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// @vitest-environment node

// The coin output of a SEND, on every route that builds one.

import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { buildCoinpayPsbtRequest, coinpayAction } from '../../../packages/core/src/flows/coinpayAction.js';
import { buildSendPsbt } from '../../../packages/core/src/flows/buildSendPsbt.js';
import { composeForConfirm } from '../../../packages/core/src/flows/composeForConfirm.js';
import {
    isBareNativePayment, nativeSendOutput,
} from '../../../packages/core/src/flows/nativePayment.js';
import { sendToken } from '../../../packages/core/src/flows/sendToken.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { submitWithSigner } from '../../../packages/core/src/sdk/submitWithSigner.js';
import { faithfulAtomicBuilds } from '../../helpers/atomicBuild/faithfulBuild.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');

const CHAIN = 'bitcoin-regtest';
const chainRegistry = defaultRegistry();
const descriptor = chainRegistry.get(CHAIN);
const composer = new XChainSDK({ network: CHAIN }).actions;
const SOURCE = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080';
const DEST = 'bcrt1q0yy3juscd3zfavw76g4h3eqdqzda7qyfugpvep';
const OTHER = 'bcrt1qqypqxpq9qcrsszg2pvxq6rs0zqg3yyc5phstwt';
const FROM = { address: SOURCE, publicKey: '02'.padEnd(66, 'a'), derivationPath: "m/84'/1'/0'/0/0" };
const coin = { TICK: 'BTC', AMOUNT: '0.5', DESTINATION: DEST };
const PAYMENT = { address: DEST, value: '50000000' };
const FEE = { address: OTHER, value: 1000 };

function harness() {
    const sdk = {
        config: { network: CHAIN },
        actions: { createAction: ({ action, params }) => composer.composeActionString({ action, params }, { validate: false }) },
        encoder: {
            createTx: vi.fn(async () => ({ psbt: 'PSBT', encoding: 'OP_RETURN' })),
            broadcastTx: vi.fn(async () => ({})),
        },
        wallet: { decomposePsbt: () => ({ inputs: [{}], outputs: [] }) },
        getCoinpayObligations: async () => [{
            action_index: '4242', payer_address: SOURCE, payee_address: DEST, coin_amount: '0.0025',
            coinpay_status: 'pending_coinpay', expiration: Math.floor(Date.now() / 1000) + 3600,
        }],
    };
    faithfulAtomicBuilds(sdk);
    const common = {
        sdkRegistry: { get: () => sdk }, chainRegistry, chainId: CHAIN,
        vault: { pendingTxs: { list: async () => [] }, settings: { get: async () => ({}) } },
    };
    const signer = {
        kind: 'software',
        signPsbt: async ({ psbtHex }) => ({ txHex: `TX(${psbtHex})`, txid: `txid-${psbtHex}` }),
    };
    const built = () => {
        const [{ data, customOutputs = [] }] = sdk.encoder.createTx.mock.calls[0];
        return { data, customOutputs };
    };
    return { common, signer, built };
}

async function submitted(actionData, customOutputs) {
    const h = harness();
    await submitWithSigner({
        ...h.common, actionData, signer: h.signer, signingPaths: [{ inputIndex: 0, path: 'm/0' }],
        encoderOpts: { pubkey: FROM.publicKey, sourceAddress: SOURCE, change: SOURCE, ...(customOutputs ? { customOutputs } : {}) },
    });
    return h.built();
}

async function composed(actionData, customOutputs) {
    const h = harness();
    await composeForConfirm({
        ...h.common, actionData, source: SOURCE,
        encoderOpts: { pubkey: FROM.publicKey, change: SOURCE, ...(customOutputs ? { customOutputs } : {}) },
    });
    return h.built();
}

describe('the coin output of a SEND', () => {
    it.each([
        ['upper case', coin],
        ['lower case', { tick: 'BTC', amount: '0.5', destination: DEST }],
        ['mixed case', { tick: 'btc', Amount: 0.5, DESTINATION: DEST }],
    ])('is read from field names in %s', (_label, params) => {
        const { fields } = composer.composeActionString({ action: 'SEND', params }, { validate: false });
        expect(nativeSendOutput({ action: 'SEND', params }, descriptor)).toEqual({
            address: fields.DESTINATION, value: String(Math.round(Number(fields.AMOUNT) * 1e8)),
        });
        expect(isBareNativePayment({ action: 'SEND', params }, descriptor)).toBe(true);
    });

    it.each([
        ['1', '100000000'], [1, '100000000'], ['.5', '50000000'], ['5.', '500000000'], ['01.50', '150000000'],
        [' 0.5 ', '50000000'], ['+0.5', '50000000'], ['1e-3', '100000'], [0.0000001, '10'],
    ])('is read for the amount %j', (AMOUNT, sats) => {
        const params = { ...coin, AMOUNT };
        const wire = composer.composeActionString({ action: 'SEND', params }, { validate: false }).fields.AMOUNT;
        expect(nativeSendOutput({ action: 'SEND', params }, descriptor)?.value).toBe(sats);
        expect(nativeSendOutput({ action: 'SEND', params: { ...coin, AMOUNT: wire } }, descriptor)?.value).toBe(sats);
    });

    it('stands beside the action string of a SEND with a memo', async () => {
        const params = { ...coin, memo: 'note' };
        expect(await submitted({ action: 'SEND', params }))
            .toEqual({ data: `SEND|0|BTC|0.5|${DEST}|note`, customOutputs: [PAYMENT] });
    });
});

describe("the wallet's own forms keep their coin outputs", () => {
    const send = { from: FROM, to: DEST, tick: 'BTC', amount: '0.5' };

    it('a coin send without a confirm window', async () => {
        const h = harness();
        await sendToken({ ...h.common, ...send, walletId: 'w1', signer: h.signer, trackPendingTx: false });
        expect(h.built()).toEqual({ data: undefined, customOutputs: [PAYMENT] });
    });

    it('a coin send in the confirm window, as the send and dispenser buy forms use', async () => {
        expect(await composed({ action: 'SEND', params: coin })).toEqual({ data: undefined, customOutputs: [PAYMENT] });
    });

    it('a coin send built for another device to sign', async () => {
        const h = harness();
        await buildSendPsbt({ ...h.common, ...send });
        expect(h.built()).toEqual({ data: undefined, customOutputs: [PAYMENT] });
    });

    it('a token send has none', async () => {
        const h = harness();
        await buildSendPsbt({ ...h.common, ...send, tick: 'JDOG' });
        expect(h.built()).toEqual({ data: `SEND|0|JDOG|0.5|${DEST}`, customOutputs: [] });
    });

    it.each([['submit', submitted], ['confirm', composed]])(
        'a gated send and a large send, a BATCH on the %s route, have none',
        async (_route, run) => {
            const COMMAND = `SEND|0|JDOG|1|${DEST};SEND|0|JDOG|1|${OTHER}`;
            expect(await run({ action: 'BATCH', params: { VERSION: '0', COMMAND } }))
                .toEqual({ data: `BATCH|0|${COMMAND}`, customOutputs: [] });
        },
    );

    it('a COINPAY pays the output its own flow names', async () => {
        const payment = { orderMatchActionIndex: '4242', payeeAddress: DEST, coinAmount: 250000 };
        const paid = harness();
        await coinpayAction({ ...paid.common, ...payment, from: FROM, walletId: 'w1', signer: paid.signer, trackPendingTx: false });
        const exported = harness();
        await buildCoinpayPsbtRequest({ ...exported.common, ...payment, from: FROM });
        for (const h of [paid, exported]) {
            expect(h.built().data).toBe('COINPAY|0|4242');
            expect(h.built().customOutputs.map(({ address, value }) => [address, String(value)])).toEqual([[DEST, '250000']]);
        }
    });

    it.each([['submit', submitted], ['confirm', composed]])(
        'a dispenser and a mint on the %s route keep their fee output',
        async (_route, run) => {
            const dispenser = { VERSION: '0', GIVE_TICK: 'JDOG', GIVE_AMOUNT: '1', GIVE_ESCROW: '5' };
            expect((await run({ action: 'DISPENSER', params: dispenser }, [FEE])).customOutputs).toEqual([FEE]);
            expect((await run({ action: 'MINT', params: { ...coin, TICK: 'JDOG' } }, [FEE])).customOutputs).toEqual([FEE]);
            expect((await run({ action: 'SEND', params: coin }, [FEE])).customOutputs).toEqual([FEE, PAYMENT]);
        },
    );
});
