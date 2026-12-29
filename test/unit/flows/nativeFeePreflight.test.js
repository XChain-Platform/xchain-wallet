// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Unit tests for the native-coin fee pre-flight guardrail.

import { describe, it, expect, vi } from 'vitest';
import { XChainSDK } from 'xchain-sdk';
import {
    applyNativeFeePreflight,
    NativeFeeForfeitError,
    quoteContractActionInXchain,
    NATIVE_FEE_WARNING,
    nativeFeeErrorMessage,
    nativeFeeToggleLabel,
    oracleFeeRefusalMessage,
    resolveDustThreshold,
} from '../../../packages/core/src/sdk/nativeFeePreflight.js';
import { protocolFeeRowCopy } from '../../../packages/core/src/flows/protocolFeeRow.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const FEE_DESTINATIONS = Object.freeze({
    'bitcoin-mainnet': '1FeesxM9LTEjBYVTkynK6jfDBgvksuh2WL',
    'litecoin-mainnet': 'Lfees7tszAx5Gqam2fuqf6biaX3LXafM4H',
    'dogecoin-mainnet': 'DFeesjvoMoVqd9UDuwDSAxzHMF5xZFgeG9',
});

// Minimal SDK stub whose quoteNativeFee returns a canned quote and records its args.
// It is a bitcoin SDK by default, so a test that pads to 546 says that it assumes Bitcoin.
function makeSdk(quote, network = 'bitcoin-mainnet') {
    return {
        seen: null,
        options: { network },
        wallet: { getBitcoinNetwork: () => ({ dustThreshold: 546 }) },
        async quoteNativeFee(actionData, opts) {
            this.seen = { actionData, opts };
            return Object.assign(
                { supported: true, valid: true, requiredFeeSats: 2000,
                  feeDestination: FEE_DESTINATIONS[network] },
                quote || {},
            );
        },
    };
}

const ACTION = { action: 'ISSUE', params: { tick: 'NEWTICK' } };

describe('applyNativeFeePreflight', () => {
    it('is a no-op when payFeeInNativeCoin is not set', async () => {
        const sdk = makeSdk();
        const encoderOpts = { pubkey: 'pk', customOutputs: [{ address: 'x', value: 1 }] };
        const out = await applyNativeFeePreflight({ sdk, actionData: ACTION, encoderOpts });
        expect(out.quote).toBe(null);
        expect(out.encoderOpts).toBe(encoderOpts); // same reference, untouched
        expect(sdk.seen).toBe(null); // no quote fetched
    });

    it('sizes the FEE_DESTINATION output to requiredFeeSats and strips the flag', async () => {
        const sdk = makeSdk();
        const out = await applyNativeFeePreflight({
            sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true, pubkey: 'pk' }, source: 'src1',
        });
        expect(out.quote.requiredFeeSats).toBe(2000);
        expect(out.encoderOpts.customOutputs).toEqual([{
            address: FEE_DESTINATIONS['bitcoin-mainnet'], value: 2000,
        }]);
        expect(out.encoderOpts.payFeeInNativeCoin).toBeUndefined();
        expect(out.encoderOpts.pubkey).toBe('pk');
        expect(sdk.seen.opts.source).toBe('src1');
    });

    it('sizes a start-up deploy to the chosen gas limit and strips the internal flag', async () => {
        const sdk = makeSdk({
            requiredFeeSats: 1000,
            requiredFeeSatsExact: '1000',
            requiredFeeNative: '0.00001000',
            xchainFee: '1',
            constructorFees: {
                chosenLimit: {
                    gasLimit: 100000,
                    gasCost: 200000,
                    xchain: '2',
                    native: '0.00002000',
                    nativeSatsExact: '2000',
                },
            },
        });
        const out = await applyNativeFeePreflight({
            sdk,
            actionData: { action: 'DEPLOY', params: { CODE: 'source', GAS_LIMIT: '100000' } },
            encoderOpts: {
                payFeeInNativeCoin: true,
                fundDeployConstructor: true,
                approvedNativeFeeSats: '2000',
            },
        });

        expect(out.quote).toMatchObject({
            requiredFeeSats: 2000,
            requiredFeeSatsExact: '2000',
            constructorFeeSelected: true,
        });
        expect(out.encoderOpts.customOutputs).toEqual([{
            address: FEE_DESTINATIONS['bitcoin-mainnet'], value: 2000,
        }]);
        expect(out.encoderOpts.fundDeployConstructor).toBeUndefined();
        expect(out.encoderOpts.approvedNativeFeeSats).toBeUndefined();
    });

    it('keeps the approved amount as the upper bound for a start-up deploy', async () => {
        const sdk = makeSdk({
            requiredFeeSats: 1000,
            requiredFeeSatsExact: '1000',
            requiredFeeNative: '0.00001000',
            xchainFee: '1',
            constructorFees: {
                chosenLimit: {
                    gasLimit: 100000,
                    gasCost: 200000,
                    xchain: '2',
                    native: '0.00002000',
                    nativeSatsExact: '2000',
                },
            },
        });

        await expect(applyNativeFeePreflight({
            sdk,
            actionData: { action: 'DEPLOY', params: { CODE: 'source', GAS_LIMIT: '100000' } },
            encoderOpts: {
                payFeeInNativeCoin: true,
                fundDeployConstructor: true,
                approvedNativeFeeSats: '1999',
            },
        })).rejects.toMatchObject({ name: 'NativeFeeForfeitError', reason: 'increased' });
    });

    it('merges the native output with caller-supplied customOutputs', async () => {
        const sdk = makeSdk();
        const out = await applyNativeFeePreflight({
            sdk, actionData: ACTION,
            encoderOpts: { payFeeInNativeCoin: true, customOutputs: [{ address: 'extra', value: 5 }] },
        });
        expect(out.encoderOpts.customOutputs).toHaveLength(2);
        expect(out.encoderOpts.customOutputs.map(o => o.address)).toContain('extra');
        expect(out.encoderOpts.customOutputs.map(o => o.address))
            .toContain(FEE_DESTINATIONS['bitcoin-mainnet']);
    });

    it('does not mutate the caller-supplied customOutputs array', async () => {
        const sdk = makeSdk();
        const original = [{ address: 'extra', value: 5 }];
        await applyNativeFeePreflight({ sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true, customOutputs: original } });
        expect(original).toHaveLength(1);
    });

    it('refuses (throws NativeFeeForfeitError) when the quote is unsupported', async () => {
        const sdk = makeSdk({ supported: false, valid: false, error: 'not supported' });
        await expect(
            applyNativeFeePreflight({ sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true } }),
        ).rejects.toMatchObject({ name: 'NativeFeeForfeitError', reason: 'unsupported' });
    });

    it('refuses when the oracle price is stale/invalid', async () => {
        const sdk = makeSdk({ supported: true, valid: false, error: 'missing or stale beyond 1800s' });
        let err;
        try {
            await applyNativeFeePreflight({ sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true } });
        } catch (e) { err = e; }
        expect(err).toBeInstanceOf(NativeFeeForfeitError);
        expect(err.reason).toBe('invalid');
        expect(err.quote.error).toMatch(/stale/);
    });

    const DEPLOY = { action: 'DEPLOY', params: { VERSION: '0', CODE: 'Y29kZQ==', GAS_LIMIT: '100000' } };
    const CALL = { action: 'EXECUTE', params: { VERSION: '0', CONTRACT_ACTION_INDEX: '7', METHOD: 'run' } };
    const CALL_BATCH = { action: 'BATCH', params: { VERSION: '0', COMMAND: 'EXECUTE|0|7|run' } };
    const TOO_HEAVY = {
        supported: true, staticQuote: true, validated: false, valid: false, xchainFee: null,
        error: 'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)',
    };
    const UNKNOWN_CONTRACT = {
        supported: true, valid: false, status: 'invalid: CONTRACT_ACTION_INDEX (unknown)',
        error: 'invalid: CONTRACT_ACTION_INDEX (unknown)', xchainFee: '0.01000000',
    };
    const BATCH_DENIED = {
        supported: false, action: 'BATCH', denied: true, valid: false, deniedSubAction: 'EXECUTE',
        error: 'native fee quote not supported for BATCH with a EXECUTE sub-command (the public quote cannot safely run it)',
    };
    const BUSY = {
        supported: true, valid: false, busy: true, retryable: true,
        error: 'fee quote busy (8 quotes already pending); retry shortly',
    };
    const NO_VERDICT = {
        supported: true, valid: null, retryable: true, noVerdict: true, status: null, validated: false, xchainFee: null,
        error: 'fee quote produced no verdict (the dry-run did not finish: handler threw: timeout); retry shortly',
    };
    const NETWORKS = ['bitcoin-mainnet', 'litecoin-mainnet', 'dogecoin-mainnet'];

    it.each(NETWORKS.flatMap((network) => [
        [network, DEPLOY, TOO_HEAVY, 'invalid'],
        [network, CALL, UNKNOWN_CONTRACT, 'invalid'],
        [network, CALL_BATCH, BATCH_DENIED, 'unsupported'],
    ]))('stops a network-refused action on %s before adding an output', async (network, actionData, quote, reason) => {
        const sdk = makeSdk({}, network);
        sdk.quoteNativeFee = vi.fn().mockResolvedValue(quote);
        await expect(applyNativeFeePreflight({
            sdk, actionData, encoderOpts: { payFeeInNativeCoin: true },
        })).rejects.toMatchObject({ name: 'NativeFeeForfeitError', reason });
        expect(sdk.quoteNativeFee).toHaveBeenCalledOnce();
    });

    // The SDK itself, answering from a stubbed explorer, so its own busy retry counts.
    function realSdk(network, ...answers) {
        const sdk = new XChainSDK({ network, preflight: false });
        const getFeeQuote = vi.fn(async () => ({ ...(answers.length > 1 ? answers.shift() : answers[0]) }));
        sdk.explorer = { getFeeQuote };
        return { sdk, getFeeQuote };
    }
    async function settled(promise) {
        promise.catch(() => {});
        await vi.runAllTimersAsync();
        return promise;
    }

    it.each([
        ['bitcoin-mainnet', 1_013],
        ['litecoin-mainnet', 1_184_830],
        ['dogecoin-mainnet', 1_184_830],
    ])('waits out serial busy replies before sizing one output on %s', async (network, sats) => {
        vi.useFakeTimers();
        try {
            const { sdk, getFeeQuote } = realSdk(network, BUSY, BUSY, {
                supported: true, staticQuote: true, validated: false, valid: null, error: null,
                requiredFeeSats: sats, requiredFeeSatsExact: String(sats),
                xchainFee: '1.01303000', feeDestination: FEE_DESTINATIONS[network],
            });
            const out = await settled(applyNativeFeePreflight({
                sdk, actionData: DEPLOY, encoderOpts: { payFeeInNativeCoin: true },
            }));
            expect(getFeeQuote).toHaveBeenCalledTimes(3);
            expect(out.encoderOpts.customOutputs).toEqual([{ address: FEE_DESTINATIONS[network], value: sats }]);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([['busy', BUSY, 4], ['no verdict', NO_VERDICT, 2]])(
        'after the tries, %s stops a coin payment and returns to an XCHAIN payment',
        async (_label, answer, requests) => {
            vi.useFakeTimers();
            try {
                const coin = realSdk('litecoin-mainnet', answer);
                await expect(settled(applyNativeFeePreflight({
                    sdk: coin.sdk, actionData: DEPLOY, encoderOpts: { payFeeInNativeCoin: true },
                }))).rejects.toMatchObject({ name: 'NativeFeeForfeitError', reason: 'invalid' });
                expect(coin.getFeeQuote).toHaveBeenCalledTimes(requests);

                const xchain = realSdk('bitcoin-mainnet', answer);
                await expect(settled(quoteContractActionInXchain({ sdk: xchain.sdk, actionData: DEPLOY })))
                    .resolves.toMatchObject({ error: answer.error });
                expect(xchain.getFeeQuote).toHaveBeenCalledTimes(requests);
            } finally {
                vi.useRealTimers();
            }
        },
    );

    it('returns no quote to an XCHAIN payment when the service cannot be reached', async () => {
        const sdk = { quoteNativeFee: vi.fn().mockRejectedValue(new Error('timeout')) };
        await expect(quoteContractActionInXchain({ sdk, actionData: CALL })).resolves.toBeNull();
        await expect(quoteContractActionInXchain({ sdk: {}, actionData: CALL })).resolves.toBeNull();
    });

    const PRICED_BATCH = { supported: true, valid: true, requiredFeeSats: 2000, feeDestination: FEE_DESTINATIONS['litecoin-mainnet'] };
    const batchSdk = (...answers) => {
        const sdk = makeSdk({}, 'litecoin-mainnet');
        sdk.actions = { createAction: () => ({ actionString: 'BATCH|0|EXECUTE|0|7|run' }) };
        sdk.quoteNativeFee = vi.fn();
        answers.forEach((answer) => sdk.quoteNativeFee.mockResolvedValueOnce(answer));
        return sdk;
    };

    it('asks about a batched call once, after one priced batch answer', async () => {
        const sdk = batchSdk(PRICED_BATCH, { supported: true, valid: true, validated: true, estimatedGasCost: 1052 });
        await applyNativeFeePreflight({
            sdk, actionData: CALL_BATCH, encoderOpts: { payFeeInNativeCoin: true }, source: 'src',
        });
        expect(sdk.quoteNativeFee.mock.calls.map(([asked]) => asked)).toEqual([CALL_BATCH, 'EXECUTE|0|7|run']);
    });

    it('refuses a batched call that needs more gas than a batch gives it', async () => {
        const sdk = batchSdk(PRICED_BATCH, { supported: true, valid: true, validated: true, estimatedGasCost: 50000 });
        await expect(applyNativeFeePreflight({
            sdk, actionData: CALL_BATCH, encoderOpts: { payFeeInNativeCoin: true }, source: 'src',
        })).rejects.toMatchObject({ name: 'BatchExecuteGasError', reason: 'unsafe' });
    });

    it('asks nothing more about a batched call once the tries are used up', async () => {
        const sdk = batchSdk({ ...BUSY, retryAfterMs: 0 }, PRICED_BATCH);
        await expect(applyNativeFeePreflight({
            sdk, actionData: CALL_BATCH, encoderOpts: { payFeeInNativeCoin: true }, source: 'src',
        })).rejects.toMatchObject({ name: 'BatchExecuteGasError', reason: 'unavailable' });
        expect(sdk.quoteNativeFee).toHaveBeenCalledTimes(2);
    });

    it.each([
        ['UNKNOWN', { quote: { supported: false, action: 'BATCH', deniedSubAction: 'EXECUTE', error: 'native fee quote not supported for BATCH with a EXECUTE sub-command' } }, 'NativeFeeForfeitError', 'unsupported'],
        ['UNKNOWN', { cause: 'HTTP 400' }, 'NativeFeeForfeitError', 'unsupported'],
        ['UNKNOWN', { quote: { supported: true, valid: false, error: 'invalid: SOURCE (sleeping)' } }, 'NativeFeeForfeitError', 'invalid'],
        ['UNKNOWN', { quote: { supported: true, valid: true, subCommands: [] } }, 'BatchExecuteGasError', 'unavailable'],
        ['UNSAFE', { quote: { supported: true, valid: true } }, 'BatchExecuteGasError', 'unsafe'],
    ])('words the SDK refusal of a batched call for the user: %s %j', async (code, details, name, reason) => {
        const sdk = batchSdk();
        sdk.quoteNativeFee.mockRejectedValue(Object.assign(
            new Error('BATCH command index 0 gas need could not be determined; send this call on its own'),
            { name: 'SDKConfigError', code: `BATCH_EXECUTE_GAS_${code}`, details },
        ));
        const err = await applyNativeFeePreflight({
            sdk, actionData: CALL_BATCH, encoderOpts: { payFeeInNativeCoin: true }, source: 'src',
        }).catch((e) => e);
        expect(err).toMatchObject({ name, reason });
        const shown = submitFailureMessage({ name: err.name, code: err.code, message: err.message }, {
            chainId: 'litecoin-mainnet', coinTicker: 'LTC', mandatory: true, action: 'EXECUTE', fallback: 'Batch failed.',
        });
        expect(shown).not.toMatch(/BATCH command|Batch failed|went wrong/);
        if (reason === 'unsupported' || reason === 'unsafe') expect(shown).toContain('Send the contract call as its own transaction.');
    });

    it('does not retry busy for another action kind', async () => {
        const sdk = makeSdk();
        sdk.quoteNativeFee = vi.fn().mockResolvedValue({
            valid: false, busy: true, retryable: true, retryAfterMs: 0,
        });
        await expect(applyNativeFeePreflight({
            sdk,
            actionData: ACTION,
            encoderOpts: { payFeeInNativeCoin: true },
        })).rejects.toMatchObject({ name: 'NativeFeeForfeitError' });
        expect(sdk.quoteNativeFee).toHaveBeenCalledOnce();
    });

    it('adds no output when the required native fee is zero', async () => {
        const sdk = makeSdk({ requiredFeeSats: 0 });
        const out = await applyNativeFeePreflight({ sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true } });
        expect(out.encoderOpts.customOutputs).toEqual([]);
        expect(out.quote.requiredFeeSats).toBe(0);
    });

    it('rounds a Litecoin SWEEP fee up to the relay dust floor', async () => {
        const sdk = Object.assign(makeSdk({
            requiredFeeSats: 600, requiredFeeNative: '0.00000600',
        }, 'litecoin-mainnet'), {
            wallet: { getBitcoinNetwork: () => ({ dustThreshold: 5460 }) },
        });
        const out = await applyNativeFeePreflight({
            sdk,
            actionData: { action: 'SWEEP', params: { DESTINATION: 'dest' } },
            encoderOpts: { payFeeInNativeCoin: true },
        });

        expect(out.encoderOpts.customOutputs).toEqual([{
            address: FEE_DESTINATIONS['litecoin-mainnet'], value: 5460,
        }]);
        expect(out.quote).toMatchObject({
            requiredFeeSats: 5460,
            requiredFeeNative: '0.00005460',
            quotedFeeSats: 600,
            quotedFeeNative: '0.00000600',
            dustThresholdSats: 5460,
        });
    });

    it('reads the dust threshold off the SDK network when sizing the output', async () => {
        // 600 sats clears Bitcoin's 546 and is far below Dogecoin's 100000.
        const withNetwork = (network, dustThreshold) => Object.assign(makeSdk({
            requiredFeeSats: 600,
        }, network), {
            wallet: { getBitcoinNetwork: () => ({ dustThreshold }) },
        });
        const btc = await applyNativeFeePreflight({
            sdk: withNetwork('bitcoin-mainnet', 546), actionData: ACTION,
            encoderOpts: { payFeeInNativeCoin: true },
        });
        expect(btc.encoderOpts.customOutputs).toEqual([{
            address: FEE_DESTINATIONS['bitcoin-mainnet'], value: 600,
        }]);

        const doge = await applyNativeFeePreflight({
            sdk: withNetwork('dogecoin-mainnet', 100000), actionData: ACTION,
            encoderOpts: { payFeeInNativeCoin: true },
        });
        expect(doge.encoderOpts.customOutputs).toEqual([{
            address: FEE_DESTINATIONS['dogecoin-mainnet'], value: 100000,
        }]);
    });

    it('still attaches a fee at or above the threshold', async () => {
        const sdk = makeSdk({ requiredFeeSats: 546 });
        const out = await applyNativeFeePreflight({ sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true } });
        expect(out.encoderOpts.customOutputs).toEqual([{
            address: FEE_DESTINATIONS['bitcoin-mainnet'], value: 546,
        }]);
    });

    it('exposes a non-empty forfeiture warning string', () => {
        expect(NATIVE_FEE_WARNING).toMatch(/forfeit/i);
    });
});

// With no network the chain's dust floor is unknown, and guessing Bitcoin's 546 would pad a
// Dogecoin or Litecoin fee to an output the node rejects, so a positive fee is refused instead.
describe('applyNativeFeePreflight without a resolvable dust floor', () => {
    const networkless = {
        'no wallet': (sdk) => Object.assign(sdk, { wallet: undefined }),
        'a null network': (sdk) => Object.assign(sdk, { wallet: { getBitcoinNetwork: () => null } }),
        'a throwing network read': (sdk) => Object.assign(sdk, {
            wallet: { getBitcoinNetwork: () => { throw new Error('Network not configured'); } },
        }),
        'a network with no dust floor': (sdk) => Object.assign(sdk, { wallet: { getBitcoinNetwork: () => ({}) } }),
    };

    it.each(Object.keys(networkless))('refuses a positive fee with %s', async (shape) => {
        const sdk = networkless[shape](makeSdk({ requiredFeeSats: 600 }));
        await expect(applyNativeFeePreflight({
            sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true },
        })).rejects.toThrow(/dust threshold/);
    });

    it('still builds no output for a zero fee with no network', async () => {
        const sdk = networkless['no wallet'](makeSdk({ requiredFeeSats: 0 }));
        const out = await applyNativeFeePreflight({ sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true } });
        expect(out.encoderOpts.customOutputs).toEqual([]);
    });

    it('reports an unknown floor as null rather than any coin\'s number', () => {
        expect(resolveDustThreshold({})).toBe(null);
        expect(resolveDustThreshold({ wallet: { getBitcoinNetwork: () => ({ dustThreshold: 100000 }) } })).toBe(100000);
    });
});

// The fee output's address comes from the local chain pin. The quote must name that exact
// address so a malformed or redirected reply is refused before it reaches the encoder.
describe('applyNativeFeePreflight fee destination', () => {
    it.each([
        ['undefined', undefined],
        ['an empty string', ''],
        ['whitespace', '   '],
        ['a number', 123],
        ['null', null],
        ['an object', { address: FEE_DESTINATIONS['bitcoin-mainnet'] }],
        ['a different network', 'mfees5QurRs5BHXofdGpTG5pXB6uC6R8RU'],
    ])('refuses a positive fee whose destination is %s', async (_label, feeDestination) => {
        const sdk = makeSdk({ feeDestination });
        const caller = [{ address: 'extra', value: 5 }];
        let err;
        try {
            await applyNativeFeePreflight({
                sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true, customOutputs: caller },
            });
        } catch (e) { err = e; }
        expect(err).toBeInstanceOf(NativeFeeForfeitError);
        expect(err.reason).toBe('invalid');
        expect(caller).toEqual([{ address: 'extra', value: 5 }]);
    });

    it('refuses a zero-fee quote with a blank destination', async () => {
        const sdk = makeSdk({ requiredFeeSats: 0, feeDestination: '' });
        await expect(applyNativeFeePreflight({
            sdk, actionData: ACTION, encoderOpts: { payFeeInNativeCoin: true },
        })).rejects.toMatchObject({ name: 'NativeFeeForfeitError', reason: 'invalid' });
    });
});

// "turn it off to pay in XCHAIN" is only actionable advice on a chain
// that HAS an XCHAIN fee lane. On LTC/DOGE it sends the user to build a
// transaction the network rejects outright.
describe('nativeFeeErrorMessage', () => {
    it('names the amount and the XCHAIN lane on a dust refusal', () => {
        const err = { reason: 'dust', quote: { requiredFeeNative: '0.00000002' } };
        const btc = nativeFeeErrorMessage(err, { coinTicker: 'BTC', mandatory: false });
        expect(btc).toMatch(/0\.00000002 BTC/);
        expect(btc).toMatch(/pay it from your XCHAIN balance/);
        // No XCHAIN lane off Bitcoin: say the action cannot be submitted, not "turn it off".
        const doge = nativeFeeErrorMessage(err, { coinTicker: 'DOGE', mandatory: true });
        expect(doge).toMatch(/cannot be submitted/);
        expect(doge).not.toMatch(/Turn off/i);
    });

    // The popup/extension gets this error back across the messaging boundary, which carries
    // only { name, message }. Before this, every refusal that crossed it read as
    // "the price is temporarily unavailable" - wrong for a dust fee and wrong for an
    // unpriceable action, neither of which is temporary.
    it('recovers the reason from the message when the boundary stripped the field', () => {
        const crossed = {
            name: 'NativeFeeForfeitError',
            message: 'native-coin fee pre-flight failed (dust): 0.00000002 is below the dust threshold',
        };
        const msg = nativeFeeErrorMessage(crossed, { coinTicker: 'BTC' });
        expect(msg).toMatch(/too small to send/);
        // The amount survives the boundary because the constructor put it in the message.
        expect(msg).toMatch(/0\.00000002 BTC/);
        const unsupported = {
            name: 'NativeFeeForfeitError',
            message: 'native-coin fee pre-flight failed (unsupported): unsupported',
        };
        expect(nativeFeeErrorMessage(unsupported, { coinTicker: 'BTC' })).toMatch(/not available for this action/);
        // An unrecognised error still gets the temporary-price wording.
        expect(nativeFeeErrorMessage(new Error('boom'), { coinTicker: 'BTC' })).toMatch(/temporarily unavailable/);
    });

    it('offers the XCHAIN fallback only where one exists', () => {
        const err = { reason: 'unsupported' };
        expect(nativeFeeErrorMessage(err, { coinTicker: 'BTC', mandatory: false }))
            .toMatch(/Untick "Pay protocol fee in BTC"/);
        const ltc = nativeFeeErrorMessage(err, { coinTicker: 'LTC', mandatory: true });
        expect(ltc).not.toMatch(/untick/i);
        expect(ltc).toMatch(/only way to pay a protocol fee here/);
    });

    it('drops the turn-it-off suggestion from the stale-price message too', () => {
        const err = { reason: 'invalid' };
        expect(nativeFeeErrorMessage(err, { coinTicker: 'BTC', mandatory: false }))
            .toMatch(/untick "Pay protocol fee in BTC"/);
        expect(nativeFeeErrorMessage(err, { coinTicker: 'DOGE', mandatory: true }))
            .toBe('The DOGE fee price is temporarily unavailable. Try again in a moment.');
    });

    // The refusal message has to name the control by the exact words printed beside
    // it on the form, not a generic "turn off native-coin fee payment" that matches
    // no control the user can find: a pre-flight that has already refused the action
    // forfeits the native fee output on mainnet if signed anyway, so the advice has
    // to be something the user can act on. The sentence quotes the control's own
    // label, and the label has ONE definition (nativeFeeToggleLabel) shared with the
    // row that renders it.
    describe('names the control the user has to find', () => {
        const REFUSALS = [
            ['dust', { reason: 'dust', quote: { requiredFeeNative: '0.00000002' } }],
            ['unsupported', { reason: 'unsupported' }],
            ['stale price', { reason: 'invalid' }],
        ];

        for (const [label, err] of REFUSALS) {
            it(`quotes the checkbox label verbatim on a ${label} refusal`, () => {
                const msg = nativeFeeErrorMessage(err, { coinTicker: 'BTC', mandatory: false });
                expect(msg).toContain('"Pay protocol fee in BTC"');
                expect(msg).toContain('pay it from your XCHAIN balance instead');
            });
        }

        it('uses the SAME words the form prints beside the checkbox', () => {
            const row = protocolFeeRowCopy({ fee: '0.5', coinTicker: 'BTC', mandatory: false });
            expect(row.variant).toBe('toggle');
            expect(nativeFeeToggleLabel('BTC')).toBe(row.label);
            expect(nativeFeeErrorMessage({ reason: 'unsupported' }, { coinTicker: 'BTC' }))
                .toContain(`"${row.label}"`);
        });

        it('has no checkbox to name where the native fee is the only lane', () => {
            for (const coinTicker of ['LTC', 'DOGE']) {
                const msg = nativeFeeErrorMessage({ reason: 'dust' }, { coinTicker, mandatory: true });
                expect(msg).not.toContain('Pay protocol fee in');
                expect(msg).not.toMatch(/XCHAIN balance/);
            }
        });
    });

    // The other half: "pay in XCHAIN instead" is only actionable if the
    // user can GET XCHAIN, and on testnet/regtest anyone can mint it. The wallet knows
    // the network from the chain id it is submitting on, so it can name the screen.
    describe('says where the XCHAIN comes from on a test network', () => {
        const MINT_PATH = 'All actions > Mint';

        it('points a testnet user at the Mint action', () => {
            const msg = nativeFeeErrorMessage(
                { reason: 'invalid' },
                { coinTicker: 'BTC', mandatory: false, chainId: 'bitcoin-testnet' },
            );
            expect(msg).toContain('Anyone can mint XCHAIN on this test network');
            expect(msg).toContain(MINT_PATH);
        });

        it('accepts the network kind directly, for a caller holding the descriptor', () => {
            const msg = nativeFeeErrorMessage(
                { reason: 'unsupported' },
                { coinTicker: 'BTC', mandatory: false, networkKind: 'regtest' },
            );
            expect(msg).toContain(MINT_PATH);
        });

        it('says nothing about minting on mainnet, or when the chain is unknown', () => {
            for (const where of [{}, { chainId: 'bitcoin-mainnet' }, { networkKind: 'mainnet' },
                { chainId: 'not-a-chain' }, { chainId: null }]) {
                const msg = nativeFeeErrorMessage(
                    { reason: 'dust' }, { coinTicker: 'BTC', mandatory: false, ...where },
                );
                expect(msg).not.toMatch(/mint/i);
            }
        });

        // XCHAIN exists on the bitcoin chain only, and LTC/DOGE have no XCHAIN fee
        // lane at all, so a mandatory-chain refusal must not send anyone minting.
        it('never offers the mint route where there is no XCHAIN lane', () => {
            const msg = nativeFeeErrorMessage(
                { reason: 'dust' },
                { coinTicker: 'LTC', mandatory: true, chainId: 'litecoin-testnet' },
            );
            expect(msg).not.toMatch(/mint/i);
        });
    });

    // An insufficient balance is not a price failure and can change when funds arrive.
    it('reports a non-price rejection as itself instead of blaming the price feed', () => {
        const err = new NativeFeeForfeitError({
            reason: 'invalid',
            quote: { valid: false, error: 'invalid: insufficient funds (AMOUNT)' },
        });
        const msg = nativeFeeErrorMessage(err, { coinTicker: 'LTC', mandatory: true });

        expect(msg).not.toMatch(/temporarily unavailable/);
        expect(msg).not.toMatch(/try again in a moment/i);
        expect(msg).toMatch(/insufficient funds \(AMOUNT\)/);
        // The doubled "invalid:" the indexer prefixes its verdict with is not user copy.
        expect(msg).not.toMatch(/invalid: insufficient/);
        expect(msg).toMatch(/Nothing was signed or sent/);
        expect(msg).not.toMatch(/Waiting will not change this/);
    });

    it.each([
        'invalid: MINT_START_BLOCK',
        'MINT_START_BLOCK',
        'invalid: CALLBACK_BLOCK (block index)',
        'CALLBACK_BLOCK (block index)',
        'invalid: not admitted before mainnet launch (only validator and seed-source transactions are indexed until then)',
        'not admitted before mainnet launch (only validator and seed-source transactions are indexed until then)',
        'invalid: ACTION is not yet activated',
        'ACTION is not yet activated',
        'invalid: SOURCE (sleeping)',
        'invalid: ANCHOR before activation',
        'invalid: CONTROLLER (not active)',
        'invalid: no active stake',
        'invalid: EPOCH_HEIGHT (in the future)',
    ])('does not call the changeable network reason permanent: %s', (detail) => {
        const err = new NativeFeeForfeitError({ reason: 'invalid', quote: { valid: false, error: detail } });
        const msg = nativeFeeErrorMessage(err, { coinTicker: 'LTC', mandatory: true });

        expect(msg).not.toMatch(/Waiting will not change this/i);
    });

    it.each([
        'invalid: MINT_STOP_BLOCK',
        'invalid: CALLBACK_BLOCK (format)',
        'invalid: MINT_START_BLOCK < BLOCK_INDEX',
    ])('keeps permanent advice for the submitted action: %s', (detail) => {
        const err = new NativeFeeForfeitError({ reason: 'invalid', quote: { valid: false, error: detail } });
        expect(nativeFeeErrorMessage(err, { coinTicker: 'LTC', mandatory: true }))
            .toMatch(/Waiting will not change this/i);
    });

    it.each([
        'fee quote busy (the indexer is processing a block; waited 1500ms for the database transaction lock); retry shortly',
        'fee quote busy (12 quotes already pending); retry shortly',
        'fee quote produced no verdict (dry run aborted); retry shortly',
    ])('says to try again when the fee service is only busy: %s', (detail) => {
        const err = new NativeFeeForfeitError({ reason: 'invalid', quote: { valid: false, error: detail } });
        // The second form is what is left of the error after it crosses to the page.
        for (const shown of [err, { name: err.name, message: err.message }]) {
            for (const mandatory of [true, false]) {
                expect(nativeFeeErrorMessage(shown, { coinTicker: 'LTC', mandatory })).toBe(
                    "The network is busy and couldn't check this yet. Nothing was sent. Try again in a few seconds.",
                );
            }
        }
    });

    it('keeps the temporary wording when the rejection really is the price feed', () => {
        for (const detail of [
            'invalid: no current oracle price for LTC/USD (missing or stale beyond 1800s)',
            'invalid: price snapshot is stale',
        ]) {
            const err = new NativeFeeForfeitError({ reason: 'invalid', quote: { valid: false, error: detail } });
            expect(nativeFeeErrorMessage(err, { coinTicker: 'LTC', mandatory: true }))
                .toBe('The LTC fee price is temporarily unavailable. Try again in a moment.');
        }
    });

    // D-146, found live (wallet E2E session 33) driving the first Mode B
    // dispenser this platform has composed. The oracle-usage-fee verdicts are the
    // one family that contains the words the price heuristic above looks for
    // while being neither temporary nor about the validator feed, so they were
    // swallowed by it: an operator who had just published a quote, and been
    // warned twice on screen that it matures in 24 hours, was told the LTC fee
    // price was temporarily unavailable and to try again in a moment.
    it('names the oracle maturation instead of blaming the coin price feed', () => {
        const err = new NativeFeeForfeitError({
            reason: 'invalid',
            quote: { valid: false, error: 'invalid: ORACLE_ADDRESS (no effective oracle price)' },
        });
        const msg = nativeFeeErrorMessage(err, { coinTicker: 'LTC', mandatory: true });

        expect(msg).not.toMatch(/temporarily unavailable/);
        expect(msg).not.toMatch(/try again in a moment/i);
        expect(msg).not.toMatch(/ORACLE_ADDRESS/);
        expect(msg).toMatch(/24 hours/);
        expect(msg).toMatch(/Nothing was signed or sent/);
    });

    it('treats the current stale oracle verdict as a wait-or-publish condition', () => {
        const err = new NativeFeeForfeitError({
            reason: 'invalid',
            quote: { valid: false, error: 'invalid: ORACLE_ADDRESS (stale oracle price)' },
        });
        const msg = nativeFeeErrorMessage(err, { coinTicker: 'DOGE', mandatory: true });

        expect(msg).toMatch(/no price in effect right now/i);
        expect(msg).toMatch(/24 hours after its block/i);
        expect(msg).toMatch(/wait for a pending price or publish a new one/i);
        expect(msg).not.toMatch(/Waiting will not change this/i);
        expect(msg).not.toMatch(/ORACLE_ADDRESS/);

        const crossed = {
            name: 'OracleFeeUnpayableError',
            message: 'oracle usage fee pre-flight failed (invalid): invalid: ORACLE_ADDRESS (stale oracle price)',
        };
        expect(oracleFeeRefusalMessage(crossed, { coinTicker: 'DOGE' })).toBe(msg);
    });

    it('describes a validator pairing failure without blaming the oracle usage fee', () => {
        const err = new NativeFeeForfeitError({
            reason: 'invalid',
            quote: {
                valid: false,
                error: 'invalid: ORACLE_ADDRESS (no validator price pairs with the oracle price)',
            },
        });
        const msg = nativeFeeErrorMessage(err, { coinTicker: 'DOGE', mandatory: true });

        expect(msg).toMatch(/can.t be paired with a current network price for DOGE/i);
        expect(msg).not.toMatch(/usage fee/i);
        expect(msg).not.toMatch(/ORACLE_ADDRESS/);
    });

    // The four ORACLE_ADDRESS verdicts have four different remedies, and one of
    // them genuinely IS "wait a moment". Collapsing them would trade one wrong
    // sentence for another.
    it('separates the oracle verdicts that are temporary from the ones that are not', () => {
        const say = (detail) => nativeFeeErrorMessage(
            new NativeFeeForfeitError({ reason: 'invalid', quote: { valid: false, error: detail } }),
            { coinTicker: 'LTC', mandatory: true },
        );
        expect(say('invalid: ORACLE_ADDRESS (no validator price to value the oracle fee)'))
            .toMatch(/try again in a moment/i);
        expect(say('invalid: ORACLE_ADDRESS (missing oracle fee output)'))
            .toMatch(/usage fee/i);
        expect(say('invalid: ORACLE_ADDRESS (insufficient oracle fee, paid 0.00001000, expected 0.00002000)'))
            .toMatch(/usage fee/i);
        // An unrecognised ORACLE_ADDRESS verdict still must not be reported as a
        // stale price feed: quoting the chain verbatim is the safe fallback.
        expect(say('invalid: ORACLE_ADDRESS (some future rule)'))
            .toMatch(/Waiting will not change this/);
    });

    // A bare reason with no indexer verdict must not invent one.
    it('still says "temporarily unavailable" when there is no detail to report', () => {
        expect(nativeFeeErrorMessage({ reason: 'invalid' }, { coinTicker: 'LTC', mandatory: true }))
            .toBe('The LTC fee price is temporarily unavailable. Try again in a moment.');
    });

    it('falls back to a generic coin name when the ticker is unknown', () => {
        expect(nativeFeeErrorMessage({ reason: 'unsupported' }, {})).toMatch(/the native coin/);
    });
});
