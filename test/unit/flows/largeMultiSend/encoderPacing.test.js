// @vitest-environment node
// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    createEncoderPacer,
    pacedEncoder,
    rateLimitWaitSeconds,
    withPacedEncoder,
} from '../../../../packages/core/src/flows/largeMultiSend/encoderPacing.js';
import { peakRequestsPerWindow } from './fakeUtxoChain.js';

function rateLimited(method, seconds) {
    return Object.assign(
        new Error(`Encoder returned HTTP 429 for method ${method}; retry after ${seconds} seconds`),
        { name: 'SDKRateLimitedError', code: 'RATE_LIMITED', service: 'encoder', retryAfterSeconds: seconds },
    );
}

function loggingEncoder(log) {
    const encoder = {
        createTx: vi.fn(async (params) => {
            if (params.utxos === undefined && params.sourceAddress) log.push({ method: 'get_utxos', at: Date.now() });
            log.push({ method: 'create_tx', at: Date.now() });
            return { psbt: 'p' };
        }),
        broadcastTx: vi.fn(async () => { log.push({ method: 'broadcast_tx', at: Date.now() }); }),
        getUTXOs: vi.fn(async () => { log.push({ method: 'get_utxos', at: Date.now() }); return []; }),
    };
    // The SDK client binds get_tx_block as a fixed own property.
    Object.defineProperty(encoder, 'getTxBlock', {
        value: vi.fn(async function getTxBlock() {
            log.push({ method: 'get_tx_block', at: Date.now(), self: this });
            return null;
        }),
    });
    return encoder;
}

describe('large multi-send encoder pacing', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('admits at most the budget in any window across every method, a source-read build counting twice', async () => {
        const log = [];
        const encoder = loggingEncoder(log);
        const paced = pacedEncoder(encoder, createEncoderPacer({ limit: 10, windowMs: 60_000 }));
        let done = false;
        const work = (async () => {
            for (let i = 0; i < 8; i += 1) {
                await paced.createTx({ sourceAddress: 'nZsource', customOutputs: [] });
                await paced.broadcastTx(`hex-${i}`);
                await paced.getTxBlock(`txid-${i}`);
            }
            done = true;
        })();

        while (!done) await vi.advanceTimersByTimeAsync(1_000);
        await work;

        expect(log).toHaveLength(32);
        expect(peakRequestsPerWindow(log)).toBeLessThanOrEqual(10);
        expect(log.filter((entry) => entry.method === 'get_tx_block').every((entry) => entry.self === encoder))
            .toBe(true);
    });

    it('holds every method through a Retry-After and resends the refused call unchanged', async () => {
        const log = [];
        const encoder = loggingEncoder(log);
        encoder.broadcastTx.mockRejectedValueOnce(rateLimited('broadcast_tx', 30));
        const progress = vi.fn();
        const pacer = createEncoderPacer();
        const paced = pacedEncoder(encoder, pacer, { onProgress: progress });

        const relayed = paced.broadcastTx('signed-reveal');
        await vi.advanceTimersByTimeAsync(0);
        const read = paced.getUTXOs('nZsource');
        await vi.advanceTimersByTimeAsync(29_000);
        expect(log).toEqual([]);

        await vi.advanceTimersByTimeAsync(1_000);
        await Promise.all([relayed, read]);
        expect(encoder.broadcastTx.mock.calls).toEqual([['signed-reveal'], ['signed-reveal']]);
        expect(progress).toHaveBeenCalledWith('rate-limited', {
            method: 'broadcast_tx', retryAfterSeconds: 30, attempt: 1,
        });
    });

    it('gives up after the attempt bound and keeps the hold for the next call', async () => {
        const encoder = loggingEncoder([]);
        encoder.broadcastTx.mockRejectedValue(rateLimited('broadcast_tx', 2));
        const paced = pacedEncoder(encoder, createEncoderPacer(), { attempts: 3 });

        const relayed = paced.broadcastTx('signed');
        relayed.catch(() => {});
        await vi.advanceTimersByTimeAsync(10_000);

        await expect(relayed).rejects.toThrow(/HTTP 429/);
        expect(encoder.broadcastTx).toHaveBeenCalledTimes(3);
    });

    it('reads the wait from the SDK field, then the message, and clamps it', () => {
        expect(rateLimitWaitSeconds(rateLimited('create_tx', 12))).toBe(12);
        expect(rateLimitWaitSeconds(Object.assign(
            new Error('Encoder returned HTTP 429 for method create_tx; retry after 9 seconds'),
            { code: 'ENCODER_HTTP_429' },
        ))).toBe(9);
        expect(rateLimitWaitSeconds(rateLimited('create_tx', 900))).toBe(120);
        expect(rateLimitWaitSeconds(new Error('Encoder returned HTTP 500 for method create_tx'))).toBeNull();
    });

    it('routes SDK helpers that reach the encoder through this.encoder', async () => {
        const log = [];
        const sdk = {
            encoder: loggingEncoder(log),
            async getUTXOs(address) { return this.encoder.getUTXOs(address); },
        };
        const pacer = createEncoderPacer({ limit: 1 });
        const routed = withPacedEncoder(sdk, pacer);

        await routed.getUTXOs('nZsource');
        const second = routed.getUTXOs('nZsource');
        await vi.advanceTimersByTimeAsync(59_000);
        expect(log).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(1_000);
        await second;
        expect(log).toHaveLength(2);
        expect(sdk.encoder.getUTXOs).toHaveBeenCalledTimes(2);
    });
});
