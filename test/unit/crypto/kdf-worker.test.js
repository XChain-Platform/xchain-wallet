// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';

import vectorFile from '../../fixtures/crypto/argon2id-vectors.json';
import {
    deriveMasterKey,
    deriveMasterKeyAsync,
    setNativeArgon2id,
} from '../../../packages/core/src/crypto/kdf.js';
import { deriveArgon2idRequest } from '../../../packages/core/src/crypto/kdf.worker.js';

const VECTOR = vectorFile.vectors.find((candidate) => candidate.memoryKib === 8192);
const PARAMS = {
    algorithm: 'argon2id',
    salt: VECTOR.salt,
    iterations: VECTOR.iterations,
    memory: VECTOR.memoryKib,
    parallelism: VECTOR.parallelism,
};

class InlineWorker {
    static starts = 0;

    static requests = [];

    static last = null;

    constructor(url, options) {
        this.url = url;
        this.options = options;
        this.terminated = false;
        InlineWorker.starts += 1;
        InlineWorker.last = this;
    }

    postMessage(request) {
        InlineWorker.requests.push(request);
        setTimeout(() => {
            try {
                this.onmessage?.({ data: { type: 'started' } });
                const key = deriveArgon2idRequest(request);
                const keyBuffer = key.buffer.slice(key.byteOffset, key.byteOffset + key.byteLength);
                this.onmessage?.({ data: { ok: true, key: keyBuffer } });
            } catch (error) {
                this.onerror?.({ error, preventDefault() {} });
            }
        }, 0);
    }

    terminate() {
        this.terminated = true;
    }
}

afterEach(() => {
    setNativeArgon2id(null);
    InlineWorker.starts = 0;
    InlineWorker.requests = [];
    InlineWorker.last = null;
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('Argon2id Web Worker derivation', () => {
    it('matches the in-thread fixed vector byte for byte', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        vi.stubGlobal('Worker', InlineWorker);

        const inThread = deriveMasterKey(VECTOR.password, PARAMS);
        const workerKey = await deriveMasterKeyAsync(VECTOR.password, PARAMS);

        expect(Buffer.from(inThread).toString('hex')).toBe(VECTOR.keyHex);
        expect(workerKey).toEqual(inThread);
        expect(InlineWorker.starts).toBe(1);
        expect(InlineWorker.last.url).toBeInstanceOf(URL);
        expect(InlineWorker.last.url.pathname).toMatch(/\/kdf\.worker\.js$/);
        expect(InlineWorker.last.options).toEqual({ type: 'module', name: 'xchain-kdf' });
        expect(InlineWorker.last.terminated).toBe(true);
        expect(InlineWorker.requests).toHaveLength(1);
        expect(InlineWorker.requests[0]).toMatchObject({
            password: VECTOR.password,
            iterations: VECTOR.iterations,
            memory: VECTOR.memoryKib,
            parallelism: VECTOR.parallelism,
            length: 32,
        });
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('falls back to the in-thread derivation when the worker cannot start', async () => {
        const fastParams = {
            algorithm: 'argon2id',
            salt: Buffer.alloc(8).toString('base64'),
            iterations: 1,
            memory: 8,
            parallelism: 1,
        };
        const expected = deriveMasterKey('fallback', fastParams);
        vi.stubGlobal('Worker', class RefusingWorker {
            constructor() {
                throw new Error('worker unavailable');
            }
        });

        await expect(deriveMasterKeyAsync('fallback', fastParams)).resolves.toEqual(expected);
    });

    it('falls back after the load deadline when a worker never starts', async () => {
        const fastParams = {
            algorithm: 'argon2id',
            salt: Buffer.alloc(8).toString('base64'),
            iterations: 1,
            memory: 8,
            parallelism: 1,
        };
        const expected = deriveMasterKey('load-timeout', fastParams);
        const fetchSpy = vi.fn();
        let worker;
        vi.stubGlobal('fetch', fetchSpy);
        vi.stubGlobal('Worker', class SilentWorker {
            constructor() {
                this.terminated = false;
                worker = this;
            }

            postMessage() {}

            terminate() {
                this.terminated = true;
            }
        });
        vi.useFakeTimers();

        const pending = deriveMasterKeyAsync('load-timeout', fastParams);
        await vi.advanceTimersByTimeAsync(4_999);
        expect(worker.terminated).toBe(false);
        await vi.advanceTimersByTimeAsync(1);

        await expect(pending).resolves.toEqual(expected);
        expect(worker.terminated).toBe(true);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('falls back after the derivation watchdog once a worker has started', async () => {
        const fastParams = {
            algorithm: 'argon2id',
            salt: Buffer.alloc(8).toString('base64'),
            iterations: 1,
            memory: 8,
            parallelism: 1,
        };
        const expected = deriveMasterKey('derivation-timeout', fastParams);
        let worker;
        vi.stubGlobal('Worker', class StalledWorker {
            constructor() {
                this.terminated = false;
                worker = this;
            }

            postMessage() {
                setTimeout(() => this.onmessage?.({ data: { type: 'started' } }), 0);
            }

            terminate() {
                this.terminated = true;
            }
        });
        vi.useFakeTimers();

        const pending = deriveMasterKeyAsync('derivation-timeout', fastParams);
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(19_999);
        expect(worker.terminated).toBe(false);
        await vi.advanceTimersByTimeAsync(1);

        await expect(pending).resolves.toEqual(expected);
        expect(worker.terminated).toBe(true);
    });

    it('starts the scaled derivation watchdog only after the worker starts', async () => {
        const scaledParams = {
            algorithm: 'argon2id',
            salt: Buffer.alloc(8).toString('base64'),
            iterations: 6,
            memory: 128 * 1024,
            parallelism: 1,
        };
        let worker;
        vi.stubGlobal('Worker', class StartedWorker {
            constructor() {
                this.terminated = false;
                worker = this;
            }

            postMessage() {
                setTimeout(() => this.onmessage?.({ data: { type: 'started' } }), 4_000);
            }

            terminate() {
                this.terminated = true;
            }
        });
        vi.useFakeTimers();

        const pending = deriveMasterKeyAsync('scaled-watchdog', scaledParams);
        await vi.advanceTimersByTimeAsync(4_000);
        await vi.advanceTimersByTimeAsync(79_999);
        expect(worker.terminated).toBe(false);

        worker.onmessage({ data: { ok: true, key: new ArrayBuffer(32) } });
        await expect(pending).resolves.toEqual(new Uint8Array(32));
        expect(worker.terminated).toBe(true);
    });

});
