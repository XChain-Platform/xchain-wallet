// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Regression (F4): COINPAY must re-derive the obligation at sign time.
//
// A COINPAY carries a native-coin output paying `payeeAddress` `coinAmount`.
// Both values were fetched by an indexer query, hydrated into form state, and
// handed back down to the signing flow, which trusted them. Anything that could
// alter them in between - a compromised renderer, a stale draft, a caller
// passing its own values - got a signed, broadcast payment of real coin to an
// address of its choosing, on a review screen that agreed with itself.
//
// coinpayAction now re-reads the obligation and refuses on any disagreement.

import { describe, it, expect } from 'vitest';
import {
    buildCoinpayPsbtRequest,
    coinpayAction,
} from '../../../packages/core/src/flows/coinpayAction.js';
import { verifyCoinpayObligation } from '../../../packages/core/src/flows/coinpayQueries.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const PAYER = 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn';       // BTC testnet
const PAYEE = 'n2eMqTT929pb1RDNuqEnxdaLau1rxy3efi';       // BTC testnet
const ATTACKER = 'mzBc4XEFSdzCDcTxAgf6EZXgsZWpztRhef';    // BTC testnet
// The explorer serves the obligation's coin_amount as a decimal COIN figure;
// the flow's coinAmount is the same debt in base units.
const COIN_AMOUNT = '0.0025';
const AMOUNT = 250000;

const OBLIGATION = {
    action_index: '4242',
    payer_address: PAYER,
    payee_address: PAYEE,
    coin_amount: COIN_AMOUNT,
    coinpay_status: 'pending_coinpay',
    // An hour ahead: the deadline is a UNIX time in seconds, judged against now.
    expiration: Math.floor(Date.now() / 1000) + 3600,
};

// Returns an sdkRegistry whose obligation row can be overridden per-test.
// `encoderCalls` records what the encoder was actually asked to build, so the
// watcher tests can assert on the outputs that would reach an air-gapped signer.
function fakeSdkRegistry(row = OBLIGATION, { envelope = 'bare', encoderCalls } = {}) {
    const rows = row === null ? [] : [row];
    const resp = envelope === 'bare' ? rows : { data: rows };
    return {
        get: () => ({
            getCoinpayObligations: async () => resp,
            actions: { createAction: () => ({ actionString: 'COINPAY|0|4242' }) },
            encoder: {
                createTx: async (args) => {
                    encoderCalls?.push(args);
                    return { psbt: 'deadbeef', encoding: 'opreturn' };
                },
            },
        }),
    };
}

const chainRegistry = {
    get: () => ({ id: 'bitcoin-testnet', coin: 'bitcoin', networkKind: 'testnet' }),
};

// coinpayAction's opts. vault/walletId are stubs: every test here must fail
// during verification, BEFORE any signing machinery is reached. If a test ever
// gets past the guard it will die on the stub vault instead, and the assertion
// on the message text will catch that.
const baseOpts = {
    vault: {},
    walletId: 'w1',
    password: 'pw',
    chainRegistry,
    chainId: 'bitcoin-testnet',
    from: {
        address: PAYER,
        publicKey: '02'.padEnd(66, 'a'),
        derivationPath: "m/44'/1'/0'/0/0",
    },
    orderMatchActionIndex: '4242',
    payeeAddress: PAYEE,
    coinAmount: AMOUNT,
};

describe('coinpayAction: refuses to sign an unverified payment', () => {
    it('rejects a swapped payee (the attack this closes)', async () => {
        const err = await coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(),
            payeeAddress: ATTACKER,          // tampered after the obligation was fetched
        }).catch((e) => e);
        expect(err.message).toMatch(/payee mismatch for ORDER_MATCH #4242/);
        // The error names both addresses, so the mismatch is diagnosable.
        expect(err.message).toContain(PAYEE);
        expect(err.message).toContain(ATTACKER);
    });

    it('rejects an inflated amount', async () => {
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(),
            coinAmount: AMOUNT * 100,
        })).rejects.toThrow(/obligation owes 250000 base units, asked to sign 25000000/);
    });

    it('rejects an underpayment', async () => {
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(),
            coinAmount: 1,
        })).rejects.toThrow(/amount mismatch/);
    });

    it('rejects an obligation that does not exist', async () => {
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(null),
        })).rejects.toThrow(/no COINPAY obligation for ORDER_MATCH #4242/);
    });

    it('rejects paying an already-fulfilled obligation', async () => {
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry({ ...OBLIGATION, coinpay_status: 'fulfilled' }),
        })).rejects.toThrow(/is "fulfilled", not pending/);
    });

    it('rejects paying an expired obligation', async () => {
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry({ ...OBLIGATION, coinpay_status: 'expired' }),
        })).rejects.toThrow(/is "expired", not pending/);
    });

    it("rejects an obligation owed by somebody else's address", async () => {
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry({ ...OBLIGATION, payer_address: ATTACKER }),
        })).rejects.toThrow(/is owed by .* not by/);
    });

    it('rejects an obligation with no payer address', async () => {
        const { payer_address: _payer, ...withoutPayer } = OBLIGATION;
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(withoutPayer),
        })).rejects.toThrow(/has no payer address/);
    });

    it('rejects an obligation with an empty payer address', async () => {
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry({ ...OBLIGATION, payer_address: '' }),
        })).rejects.toThrow(/has no payer address/);
    });

    it('rejects a malformed payee even when the obligation agrees', async () => {
        // A payee the obligation itself vouches for, but which no chain can pay:
        // the output would be unspendable and the coin lost.
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry({ ...OBLIGATION, payee_address: 'not-an-address' }),
            payeeAddress: 'not-an-address',
        })).rejects.toThrow(/coinpayAction: "not-an-address" is not a valid bitcoin testnet address/);
    });
});

// The air-gapped watcher build used to call the GENERIC buildActionPsbt
// with customOutputs straight from form state, so it was the one COINPAY route
// that skipped verification entirely. An air-gapped signer only ever sees the
// outputs it is handed, so an unverified watcher build is a signed payment to
// whoever the watcher was talked into encoding.
describe('buildCoinpayPsbtRequest: the watcher build is verified too', () => {
    it('refuses to encode a PSBT paying a swapped payee', async () => {
        const encoderCalls = [];
        await expect(buildCoinpayPsbtRequest({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(OBLIGATION, { encoderCalls }),
            payeeAddress: ATTACKER,
        })).rejects.toThrow(/payee mismatch for ORDER_MATCH #4242/);
        // Nothing was handed to the encoder at all.
        expect(encoderCalls).toHaveLength(0);
    });

    it('refuses to encode a PSBT with a tampered amount', async () => {
        const encoderCalls = [];
        await expect(buildCoinpayPsbtRequest({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(OBLIGATION, { encoderCalls }),
            coinAmount: 1,
        })).rejects.toThrow(/amount mismatch/);
        expect(encoderCalls).toHaveLength(0);
    });

    it('refuses to encode against a fulfilled obligation', async () => {
        await expect(buildCoinpayPsbtRequest({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry({ ...OBLIGATION, coinpay_status: 'fulfilled' }),
        })).rejects.toThrow(/not pending/);
    });

    it('builds the native output from the VERIFIED obligation, not the request', async () => {
        const encoderCalls = [];
        const res = await buildCoinpayPsbtRequest({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(OBLIGATION, { encoderCalls }),
        });
        expect(res.psbtHex).toBe('deadbeef');
        expect(encoderCalls).toHaveLength(1);
        expect(encoderCalls[0].customOutputs).toEqual([
            { address: PAYEE, value: AMOUNT },
        ]);
    });
});

// A whole-coin debt arrives as a bare integer ("10" for ten coins). Read as
// ten BASE units it builds a payee output of 0.0000001 coin, which confirms
// and settles nothing because the indexer sees it short. Every shape of
// coin_amount is coin units.
describe('prepareCoinpay: a whole-coin obligation pays whole coins', () => {
    const WHOLE = { ...OBLIGATION, coin_amount: '10' };
    const FRACTIONAL = { ...OBLIGATION, coin_amount: '10.5' };

    it('[REGRESSION] "10" builds a payee output of exactly 1000000000 base units', async () => {
        const encoderCalls = [];
        await buildCoinpayPsbtRequest({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(WHOLE, { encoderCalls }),
            coinAmount: 1_000_000_000,
        });
        expect(encoderCalls).toHaveLength(1);
        expect(encoderCalls[0].customOutputs).toEqual([
            { address: PAYEE, value: 1_000_000_000 },
        ]);
    });

    it('"10.5" builds a payee output of exactly 1050000000 base units', async () => {
        const encoderCalls = [];
        await buildCoinpayPsbtRequest({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(FRACTIONAL, { encoderCalls }),
            coinAmount: 1_050_000_000,
        });
        expect(encoderCalls).toHaveLength(1);
        expect(encoderCalls[0].customOutputs).toEqual([
            { address: PAYEE, value: 1_050_000_000 },
        ]);
    });

    it('[REGRESSION] refuses a caller that still passes the bare figure as base units', async () => {
        // The old reader made 10 base units agree with a "10" obligation, so
        // nothing rejected the short payment. Now the verifier owes ten coins.
        const encoderCalls = [];
        await expect(buildCoinpayPsbtRequest({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(WHOLE, { encoderCalls }),
            coinAmount: 10,
        })).rejects.toThrow(/obligation owes 1000000000 base units, asked to sign 10\b/);
        expect(encoderCalls).toHaveLength(0);
        await expect(coinpayAction({
            ...baseOpts,
            sdkRegistry: fakeSdkRegistry(WHOLE),
            coinAmount: 10,
        })).rejects.toThrow(/amount mismatch for ORDER_MATCH #4242/);
    });

    it('a numeric whole-coin figure from the explorer is coin units too', async () => {
        const row = await verifyCoinpayObligation({
            sdkRegistry: fakeSdkRegistry({ ...OBLIGATION, coin_amount: 10 }),
            chainId: 'bitcoin-testnet',
            payerAddress: PAYER,
            orderMatchActionIndex: '4242',
            payeeAddress: PAYEE,
            coinAmount: 1_000_000_000,
        });
        expect(row.coin_amount).toBe(10);
    });
});

describe('verifyCoinpayObligation: accepts the honest payment', () => {
    it('returns the obligation row when everything agrees', async () => {
        const row = await verifyCoinpayObligation({
            sdkRegistry: fakeSdkRegistry(),
            chainId: 'bitcoin-testnet',
            payerAddress: PAYER,
            orderMatchActionIndex: '4242',
            payeeAddress: PAYEE,
            coinAmount: AMOUNT,
        });
        expect(row.payee_address).toBe(PAYEE);
        expect(row.coin_amount).toBe(COIN_AMOUNT);
    });

    it('reads the row through a wrapped response envelope too', async () => {
        // The verifier fails closed on zero rows, so mis-reading a legitimate
        // envelope would block real payments. Cover the wrapped shape.
        const row = await verifyCoinpayObligation({
            sdkRegistry: fakeSdkRegistry(OBLIGATION, { envelope: 'wrapped' }),
            chainId: 'bitcoin-testnet',
            payerAddress: PAYER,
            orderMatchActionIndex: '4242',
            payeeAddress: PAYEE,
            coinAmount: AMOUNT,
        });
        expect(row.action_index).toBe('4242');
    });

    it('tolerates a numeric action_index from the explorer', async () => {
        const row = await verifyCoinpayObligation({
            sdkRegistry: fakeSdkRegistry({ ...OBLIGATION, action_index: 4242 }),
            chainId: 'bitcoin-testnet',
            payerAddress: PAYER,
            orderMatchActionIndex: '4242',
            payeeAddress: PAYEE,
            coinAmount: AMOUNT,
        });
        expect(row.coin_amount).toBe(COIN_AMOUNT);
    });
});

describe('verifyCoinpayObligation: refuses a payment whose deadline has passed', () => {
    // The indexer keeps the row pending_coinpay until the first block past the
    // deadline, so a confirm screen left open past it still reads as payable.
    const lapsed = { ...OBLIGATION, expiration: Math.floor(Date.now() / 1000) - 5 };

    it('refuses a pending_coinpay row whose deadline is in the past', async () => {
        await expect(verifyCoinpayObligation({
            sdkRegistry: fakeSdkRegistry(lapsed),
            chainId: 'bitcoin-testnet',
            payerAddress: PAYER,
            orderMatchActionIndex: '4242',
            payeeAddress: PAYEE,
            coinAmount: AMOUNT,
        })).rejects.toMatchObject({ name: 'OfferLifecycleRefusal', message: expect.stringMatching(/expired\. Nothing was sent/) });
    });

    it('coinpayAction stops at the deadline before any signing', async () => {
        await expect(coinpayAction({ ...baseOpts, sdkRegistry: fakeSdkRegistry(lapsed) }))
            .rejects.toThrow(/payment window has expired/);
    });

    it('the watcher build refuses it too, so no PSBT reaches an air-gapped signer', async () => {
        const encoderCalls = [];
        await expect(buildCoinpayPsbtRequest({
            ...baseOpts, sdkRegistry: fakeSdkRegistry(lapsed, { encoderCalls }),
        })).rejects.toThrow(/payment window has expired/);
        expect(encoderCalls).toHaveLength(0);
    });

    it('the refusal reaches the payment screen as its own sentence', async () => {
        const err = await coinpayAction({ ...baseOpts, sdkRegistry: fakeSdkRegistry(lapsed) }).catch((e) => e);
        const copy = submitFailureMessage(err, {
            chainId: 'bitcoin-testnet',
            coinTicker: 'BTC',
            verb: 'prepare this payment',
            fallback: "Couldn't prepare this payment. Check your connection and try again.",
        });
        expect(copy).toMatch(/payment window has expired\. Nothing was sent/);
    });

    it('a row with no usable deadline keeps the existing behaviour', async () => {
        const { expiration, ...noDeadline } = OBLIGATION;
        const row = await verifyCoinpayObligation({
            sdkRegistry: fakeSdkRegistry(noDeadline),
            chainId: 'bitcoin-testnet',
            payerAddress: PAYER,
            orderMatchActionIndex: '4242',
            payeeAddress: PAYEE,
            coinAmount: AMOUNT,
        });
        expect(row.action_index).toBe('4242');
        expect(expiration).toBeGreaterThan(0);
    });
});
