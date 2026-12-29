// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    contractActionKind,
    FEE_QUOTE_MAX_ATTEMPTS,
    feeQuoteIsDefiniteRefusal,
    feeQuoteIsUnfinished,
    feeQuoteLacksCoinPrice,
    quoteNativeFeeAfterBusy,
    retryFeeQuoteAfterBusy,
} from '../../../packages/core/src/flows/feeQuoteRetry.js';

const busy = (extra = {}) => ({
    supported: true,
    valid: false,
    busy: true,
    retryable: true,
    error: 'fee quote busy; retry shortly',
    ...extra,
});

afterEach(() => vi.useRealTimers());

describe('fee quote busy retry', () => {
    it('runs at most four serial attempts and caps the supplied delay', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        let active = 0;
        let maxActive = 0;
        const request = vi.fn(async () => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            active -= 1;
            return busy({ retryAfterMs: 60_000 });
        });
        const pending = retryFeeQuoteAfterBusy(request);
        await vi.runAllTimersAsync();
        await expect(pending).resolves.toMatchObject({ busy: true });
        expect(request).toHaveBeenCalledTimes(FEE_QUOTE_MAX_ATTEMPTS);
        expect(maxActive).toBe(1);
        expect(Date.now()).toBe(30_000);
    });

    it('uses two seconds when no delay is supplied and stops after a good answer', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        const request = vi.fn()
            .mockResolvedValueOnce(busy())
            .mockResolvedValueOnce(busy())
            .mockResolvedValueOnce({ supported: true, valid: true });
        const pending = retryFeeQuoteAfterBusy(request);
        await vi.runAllTimersAsync();
        await expect(pending).resolves.toMatchObject({ valid: true });
        expect(request).toHaveBeenCalledTimes(3);
        expect(Date.now()).toBe(4_000);
    });

    it('cancels during the wait without another transport call', async () => {
        vi.useFakeTimers();
        const controller = new AbortController();
        const request = vi.fn().mockResolvedValue(busy({ retryAfterMs: 8_000 }));
        const pending = retryFeeQuoteAfterBusy(request, { signal: controller.signal });
        await Promise.resolve();
        controller.abort();
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        expect(request).toHaveBeenCalledOnce();
    });

    it('discards an in-flight answer after cancellation', async () => {
        let finish;
        const controller = new AbortController();
        const request = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
        const pending = retryFeeQuoteAfterBusy(request, { signal: controller.signal });
        await Promise.resolve();
        controller.abort();
        finish({ supported: true, valid: true });
        await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
        expect(request).toHaveBeenCalledOnce();
    });

    it('retries a thrown busy answer and returns the next one', async () => {
        const request = vi.fn()
            .mockRejectedValueOnce(Object.assign(new Error('not priced'), { quote: busy({ retryAfterMs: 0 }) }))
            .mockResolvedValueOnce({ supported: true, valid: true });
        await expect(retryFeeQuoteAfterBusy(request)).resolves.toMatchObject({ valid: true });
        expect(request).toHaveBeenCalledTimes(2);
    });

    it.each([
        { supported: true, valid: false, error: 'missing or stale price' },
        { supported: false, valid: false, error: 'not supported' },
        { supported: true, valid: true },
    ])('does not retry a non-busy answer', async (answer) => {
        const request = vi.fn().mockResolvedValue(answer);
        await expect(retryFeeQuoteAfterBusy(request)).resolves.toBe(answer);
        expect(request).toHaveBeenCalledOnce();
    });

    it.each([
        { supported: false, denied: true, valid: false, error: 'native fee pre-flight not supported for BATCH (pay the fee in XCHAIN)' },
        { supported: false, valid: false, error: 'native coin fee not enabled (no FEE_DESTINATION configured)' },
        { supported: false, valid: false, guardInert: true, error: 'native fee pre-flight not supported for a controller-bound EXECUTE (pay the fee in XCHAIN)' },
        { supported: true, valid: false, retryable: true, error: 'upstream restarting' },
        { supported: true, valid: false, error: 'no current oracle price for BTC/USD (missing or stale beyond 1800s)' },
        { supported: true, valid: false, error: 'invalid oracle price for BTC/USD' },
        { supported: true, valid: false, error: 'invalid oracle price for XCHAIN/USD' },
        { supported: true, valid: false, error: 'dry-run produced no status' },
        { supported: true, valid: false, error: 'invalid: insufficient funds (GAS)' },
        { supported: true, valid: false, error: 'invalid: SOURCE (sleeping)' },
        { supported: true, valid: null, noVerdict: true, retryable: true, error: 'fee quote produced no verdict (the dry-run did not finish: handler threw: timeout); retry shortly' },
        busy(),
        { supported: true, valid: false },
        null,
    ])('does not turn an XCHAIN answer without a final reason into a refusal: %j', (answer) => {
        expect(feeQuoteIsDefiniteRefusal(answer)).toBe(false);
    });

    it.each([
        'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)',
        'invalid: CONTRACT_ACTION_INDEX (unknown)',
        'invalid: contract (not active)',
        'reverted',
    ])('is a refusal in both payment modes: %s', (error) => {
        for (const payFeeInNativeCoin of [false, true]) {
            expect(feeQuoteIsDefiniteRefusal({ supported: true, valid: false, error }, { payFeeInNativeCoin })).toBe(true);
        }
    });

    it.each([
        [{ supported: true, valid: null, noVerdict: true }, true],
        [{ supported: true, valid: false, error: 'no current oracle price for XCHAIN/USD' }, true],
        [{ supported: true, valid: false, error: 'invalid oracle price for LTC/USD' }, true],
        [{ supported: true, valid: false, error: 'dry-run produced no status' }, true],
        [{ supported: true, valid: false, retryable: true, error: 'upstream restarting' }, true],
        [{ supported: true, valid: false, error: 'invalid: VERSION (unknown)' }, false],
        [{ supported: true, valid: false, error: 'invalid: insufficient funds (GAS)' }, false],
        [{ supported: true, valid: null }, false],
        [{ supported: true, valid: true }, false],
        [null, false],
    ])('tells an unfinished check from an answer, on a quote and on its error: %j', (quote, unfinished) => {
        expect(feeQuoteIsUnfinished(quote)).toBe(unfinished);
        expect(feeQuoteIsUnfinished({ message: 'stopped', quote })).toBe(unfinished);
    });

    it.each([
        [{ error: 'no current oracle price for XCHAIN/USD (missing or stale beyond 1800s)' }, true],
        [{ error: 'no current oracle price for LTC/USD (missing or stale beyond 1800s)' }, true],
        [{ error: 'invalid oracle price for BTC/USD' }, true],
        [{ error: 'invalid oracle price for BTC/USD', busy: true }, false],
        [{ error: 'invalid oracle price for BTC/USD', noVerdict: true }, false],
        [{ error: 'invalid oracle price for BTC/USD', supported: false }, false],
        [{ error: 'invalid oracle price for BTC/USD', denied: true }, false],
        [{ error: 'invalid oracle price for BTC/USD', valid: null }, false],
        [{ error: 'invalid: ORACLE_ADDRESS (no effective oracle price)' }, false],
        [{ error: 'dry-run produced no status' }, false],
        [{ error: 'upstream restarting', retryable: true }, false],
        [{ error: 'invalid: insufficient funds (GAS)' }, false],
        [{ error: '' }, false],
    ])('tells a missing coin price from every other answer: %j', (answer, missing) => {
        expect(feeQuoteLacksCoinPrice({ supported: true, valid: false, xchainFee: '1', ...answer })).toBe(missing);
        expect(feeQuoteLacksCoinPrice(null)).toBe(false);
    });

    it.each([
        'invalid oracle price for LTC/USD',
        'invalid oracle price for XCHAIN/USD',
        'dry-run produced no status',
        'invalid: ORACLE_ADDRESS (no effective oracle price)',
    ])('is a refusal only for a coin payment: %s', (error) => {
        const answer = { supported: true, valid: false, error };
        expect(feeQuoteIsDefiniteRefusal(answer, { payFeeInNativeCoin: true })).toBe(true);
        expect(feeQuoteIsDefiniteRefusal(answer)).toBe(false);
    });

    it.each([
        [{ action: 'DEPLOY', params: {} }, 'DEPLOY'],
        [{ action: 'EXECUTE', params: {} }, 'EXECUTE'],
        [{ action: 'BATCH', params: { COMMAND: 'DEPOSIT|0|7|XCHAIN|1;EXECUTE|0|7|run' } }, 'EXECUTE'],
        [{ action: 'BATCH', params: { COMMAND: 'BROADCAST|0|hi' } }, ''],
        [{ action: 'DEPOSIT', params: {} }, ''],
    ])('names the contract kind of %j', (actionData, kind) => {
        expect(contractActionKind(actionData)).toBe(kind);
    });

    it('keeps unsupported and denied answers as refusals for coin payment', () => {
        expect(feeQuoteIsDefiniteRefusal({ supported: false, denied: true }, {
            payFeeInNativeCoin: true,
        })).toBe(true);
    });

    it('counts the SDK busy retry inside a four-request budget', async () => {
        const sdk = {
            quoteNativeFee: vi.fn().mockResolvedValue(busy({ retryAfterMs: 0 })),
        };
        await expect(quoteNativeFeeAfterBusy(sdk, 'DEPLOY|0')).resolves.toMatchObject({ busy: true });
        expect(sdk.quoteNativeFee).toHaveBeenCalledTimes(2);
    });
});
