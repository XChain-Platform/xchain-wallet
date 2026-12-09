// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { composeForConfirm } from '../../../packages/core/src/flows/composeForConfirm.js';
import { createDefaultSettings } from '../../../packages/core/src/schemas/settings.js';

const rateRefresh = vi.hoisted(() => vi.fn());

vi.mock('../../../packages/core/src/flows/priceLookup.js', async (importOriginal) => ({
    ...(await importOriginal()),
    refreshFiatRates: (...args) => rateRefresh(...args),
    getFiatRate: vi.fn(() => ({
        rate: 100000,
        stale: false,
        chainCoin: 'bitcoin',
        fiatCurrency: 'USD',
    })),
}));

function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
}

describe('composeForConfirm quote concurrency', () => {
    it('starts native, oracle, and ADS quotes together and preserves output order', async () => {
        const native = deferred();
        const oracle = deferred();
        const ads = deferred();
        const started = [];
        const createTx = vi.fn(async (opts) => ({
            psbt: 'PSBTHEX',
            encoding: 'OP_RETURN',
            _opts: opts,
        }));
        const feeDestination = '1FeesxM9LTEjBYVTkynK6jfDBgvksuh2WL';
        const oracleAddress = 'oracle-address';
        const sdk = {
            options: { network: 'bitcoin-mainnet' },
            actions: {
                createAction: vi.fn(() => ({
                    actionString: 'DISPENSER|0|JDOG|100|10|oracle-address',
                })),
            },
            encoder: { createTx },
            wallet: { getBitcoinNetwork: () => ({ dustThreshold: 546 }) },
            quoteNativeFee: vi.fn(() => {
                started.push('native');
                return native.promise;
            }),
            explorer: {
                getOracleFeeQuote: vi.fn(() => {
                    started.push('oracle');
                    return oracle.promise;
                }),
            },
        };
        rateRefresh.mockImplementationOnce(() => {
            started.push('ads');
            return ads.promise;
        });
        const defaults = createDefaultSettings();
        let stored = {
            ...defaults,
            ads: { ...defaults.ads, queued: '5', sendAt: '5' },
        };
        const vault = {
            settings: {
                get: vi.fn(async () => structuredClone(stored)),
                put: vi.fn(async (next) => { stored = structuredClone(next); }),
            },
        };
        const composing = composeForConfirm({
            sdkRegistry: { get: () => sdk },
            chainRegistry: {
                get: () => ({
                    coin: 'bitcoin',
                    networkKind: 'mainnet',
                    adsDonationAddress: 'donate-address',
                }),
            },
            vault,
            chainId: 'btc',
            source: 'source-address',
            actionData: {
                action: 'DISPENSER',
                params: {
                    GIVE_TICK: 'JDOG',
                    GIVE_ESCROW: '100',
                    ORACLE_ADDRESS: oracleAddress,
                },
            },
            encoderOpts: {
                pubkey: 'pubkey',
                change: 'change-address',
                payFeeInNativeCoin: true,
            },
        });

        await vi.waitFor(() => expect(started).toEqual(['native', 'oracle', 'ads']));
        expect(createTx).not.toHaveBeenCalled();

        native.resolve({
            supported: true,
            valid: true,
            feeDestination,
            requiredFeeSats: 1000,
            requiredFeeNative: '0.00001000',
        });
        oracle.resolve({
            valid: true,
            oracleAddress,
            requiredFeeSats: 2000,
            belowDust: false,
        });
        ads.resolve({ updated: [] });

        await composing;
        expect(createTx).toHaveBeenCalledOnce();
        expect(createTx.mock.calls[0][0].customOutputs).toEqual([
            { address: feeDestination, value: 1000 },
            { address: oracleAddress, value: 2000 },
            { address: 'donate-address', value: 5000 },
        ]);
        expect(createTx.mock.calls[0][0]).not.toHaveProperty('payFeeInNativeCoin');
        expect(createTx.mock.calls[0][0]).not.toHaveProperty('oracleFeeAddress');
    });

    it('reports a native-fee error before a simultaneous oracle error', async () => {
        const nativeError = new Error('native fee failed');
        const oracleError = new Error('oracle fee failed');
        const quoteNativeFee = vi.fn(async () => { throw nativeError; });
        const getOracleFeeQuote = vi.fn(async () => { throw oracleError; });
        const sdk = {
            options: { network: 'bitcoin-mainnet' },
            actions: {
                createAction: vi.fn(() => ({
                    actionString: 'DISPENSER|0|JDOG|100|10|oracle-address',
                })),
            },
            encoder: { createTx: vi.fn() },
            wallet: { getBitcoinNetwork: () => ({ dustThreshold: 546 }) },
            quoteNativeFee,
            explorer: { getOracleFeeQuote },
        };
        const settings = createDefaultSettings();
        const composing = composeForConfirm({
            sdkRegistry: { get: () => sdk },
            chainRegistry: {
                get: () => ({ coin: 'bitcoin', networkKind: 'mainnet' }),
            },
            vault: { settings: { get: vi.fn(async () => settings) } },
            chainId: 'btc',
            source: 'source-address',
            actionData: {
                action: 'DISPENSER',
                params: {
                    GIVE_TICK: 'JDOG',
                    GIVE_ESCROW: '100',
                    ORACLE_ADDRESS: 'oracle-address',
                },
            },
            encoderOpts: {
                pubkey: 'pubkey',
                change: 'change-address',
                payFeeInNativeCoin: true,
            },
        });

        await expect(composing).rejects.toBe(nativeError);
        expect(quoteNativeFee).toHaveBeenCalledOnce();
        expect(getOracleFeeQuote).toHaveBeenCalledOnce();
        expect(sdk.encoder.createTx).not.toHaveBeenCalled();
    });
});
