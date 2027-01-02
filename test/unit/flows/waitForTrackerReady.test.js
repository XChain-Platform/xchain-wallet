// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    CHANGE_READY_TIMEOUT_MS,
    isChangeNotReadyError,
    isTrackerNotReadyError,
    TRACKER_READY_TIMEOUT_MS,
    waitForTrackerReady,
} from '../../../packages/core/src/flows/waitForTrackerReady.js';
import { hydrateEnvelopeError, serializeError } from '../../../packages/extension/src/background/MessageHost.js';
import {
    coinReadRefusal, LAGGING, NOT_READY, typedRefusal,
} from '../../helpers/trackerRefusals.js';

const overWire = (error) => hydrateEnvelopeError(structuredClone(serializeError(error).error));

describe('isTrackerNotReadyError', () => {
    it('knows the refusal from the SDK, across the messaging boundary and by text alone', () => {
        for (const error of [
            typedRefusal(NOT_READY, 'UTXO_TRACKER_NOT_READY'),
            coinReadRefusal(NOT_READY),
            Object.assign(new Error('x'), { code: 'UTXO_TRACKER_NOT_READY' }),
        ]) {
            expect(isTrackerNotReadyError(error)).toBe(true);
            expect(isTrackerNotReadyError(overWire(error))).toBe(true);
        }
        expect(isTrackerNotReadyError(new Error(`Encoder RPC error: ${NOT_READY}`))).toBe(true);
        expect(isTrackerNotReadyError(new Error(NOT_READY))).toBe(true);
    });

    it('does not match missing blocks, a halt, or a text that only quotes the words', () => {
        for (const error of [
            coinReadRefusal(LAGGING),
            typedRefusal('utxo-tracker view is stale (lag 12 blocks); refusing to select utxos from it', 'UTXO_TRACKER_STALE'),
            coinReadRefusal('utxo-tracker is halted (unrecoverable reorg); refusing to fetch UTXOs'),
            new Error(`broadcast refused after: ${NOT_READY}`),
            new Error('no spendable UTXOs found for the funding address'),
            null, undefined, NOT_READY,
        ]) expect(isTrackerNotReadyError(error)).toBe(false);
    });
});

describe('waitForTrackerReady', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('asks again until the service answers, one request at a time', async () => {
        let open = 0;
        let most = 0;
        const request = vi.fn(async () => {
            open += 1;
            most = Math.max(most, open);
            await new Promise((resolve) => { setTimeout(resolve, 6_000); });
            open -= 1;
            if (request.mock.calls.length < 3) throw coinReadRefusal(NOT_READY);
            return 'built';
        });
        const running = waitForTrackerReady(request);
        await vi.advanceTimersByTimeAsync(28_000);
        await expect(running).resolves.toBe('built');
        expect(request).toHaveBeenCalledTimes(3);
        expect(most).toBe(1);
    });

    it('counts slow answers against the limit and then throws the refusal', async () => {
        const refusal = coinReadRefusal(NOT_READY);
        const request = vi.fn(async () => {
            await new Promise((resolve) => { setTimeout(resolve, 6_000); });
            throw refusal;
        });
        const startedAt = Date.now();
        let lastAskedAt;
        request.mockName('request');
        const ended = waitForTrackerReady(() => { lastAskedAt = Date.now(); return request(); })
            .catch((error) => ({ error, at: Date.now() }));
        await vi.advanceTimersByTimeAsync(60_000);
        const { error, at } = await ended;
        expect(error).toBe(refusal);
        expect(lastAskedAt - startedAt).toBeLessThanOrEqual(TRACKER_READY_TIMEOUT_MS);
        expect(at - startedAt).toBeLessThanOrEqual(TRACKER_READY_TIMEOUT_MS + 6_000);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('asks a last time at the limit, also when the timer fires a little late', async () => {
        const request = vi.fn(async () => { throw coinReadRefusal(NOT_READY); });
        const startedAt = Date.now();
        let lastAskedAt;
        const ended = waitForTrackerReady(() => { lastAskedAt = Date.now(); return request(); }).catch((error) => error);
        await vi.advanceTimersByTimeAsync(41_000);
        vi.setSystemTime(Date.now() + 500);
        await vi.advanceTimersByTimeAsync(10_000);
        await ended;
        expect(request).toHaveBeenCalledTimes(7);
        expect(lastAskedAt - startedAt).toBe(TRACKER_READY_TIMEOUT_MS + 500);
    });

    it('builds nothing when the device wakes after the limit', async () => {
        const refusal = coinReadRefusal(NOT_READY);
        const request = vi.fn(async () => 'built').mockRejectedValueOnce(refusal);
        const ended = waitForTrackerReady(request).catch((error) => error);
        await vi.advanceTimersByTimeAsync(1_000);
        vi.setSystemTime(Date.now() + 3_600_000);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(await ended).toBe(refusal);
        expect(request).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });

    it.each([
        ['missing blocks', coinReadRefusal(LAGGING)],
        ['no coins', Object.assign(new Error('no utxos'), { code: 'NO_UTXOS' })],
        ['a time-out', Object.assign(new Error('Encoder request timed out'), { code: 'ENCODER_TIMEOUT' })],
        ['a 503', Object.assign(new Error('Encoder returned HTTP 503'), { code: 'ENCODER_HTTP_503' })],
    ])('passes %s on at once', async (_name, error) => {
        const request = vi.fn(async () => { throw error; });
        await expect(waitForTrackerReady(request)).rejects.toBe(error);
        expect(request).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('stops asking when it is ended during a pause', async () => {
        const controller = new AbortController();
        const request = vi.fn(async () => { throw coinReadRefusal(NOT_READY); });
        const ended = waitForTrackerReady(request, { signal: controller.signal }).catch((error) => error);
        await vi.advanceTimersByTimeAsync(1_000);
        controller.abort();
        expect((await ended).name).toBe('AbortError');
        await vi.advanceTimersByTimeAsync(60_000);
        expect(request).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('hands back an answer that lands after the end, so its coins can be released', async () => {
        const controller = new AbortController();
        let answer;
        const running = waitForTrackerReady(
            () => new Promise((resolve) => { answer = resolve; }), { signal: controller.signal },
        );
        controller.abort();
        answer('late build');
        await expect(running).resolves.toBe('late build');
    });

    describe('for the change of the last transaction', () => {
        const missing = Object.assign(new Error('x'), { name: 'CoinsHeldError', code: 'CHANGE_NOT_READY' });
        const ask = async (answers, options) => {
            const asked = [];
            const startedAt = Date.now();
            const request = async () => {
                asked.push(Date.now() - startedAt);
                throw answers(asked.length);
            };
            const ended = waitForTrackerReady(request, options).catch((error) => error);
            await vi.advanceTimersByTimeAsync(120_000);
            return { asked, error: await ended };
        };

        it('is its own refusal, so nothing that waits for the tracker takes it', async () => {
            expect(isChangeNotReadyError(overWire(missing))).toBe(true);
            expect(isTrackerNotReadyError(missing)).toBe(false);
            expect(isChangeNotReadyError(coinReadRefusal(NOT_READY))).toBe(false);
            expect(await ask(() => missing)).toEqual({ asked: [0], error: missing });
        });

        it('asks up to the limit, past one pass of the tracker', async () => {
            const { asked, error } = await ask(() => missing, { changeTimeoutMs: CHANGE_READY_TIMEOUT_MS });
            expect(error).toBe(missing);
            expect(asked).toEqual([0, 5, 10, 20, 30, 40, 50, 60, 70, 75].map((s) => s * 1_000));
        });

        it('keeps one clock when the tracker refreshes meanwhile, and the short one without it', async () => {
            const refresh = coinReadRefusal(NOT_READY);
            const mixed = await ask((n) => (n === 1 ? missing : refresh), { changeTimeoutMs: CHANGE_READY_TIMEOUT_MS });
            expect(mixed.asked.at(-1)).toBe(CHANGE_READY_TIMEOUT_MS);
            const plain = await ask(() => refresh, { changeTimeoutMs: CHANGE_READY_TIMEOUT_MS });
            expect(plain.asked.at(-1)).toBe(TRACKER_READY_TIMEOUT_MS);
        });
    });
});
