// Copyright (c) 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { encoderErrorCode } from '../../sdk/encoderErrorCode.js';

// The encoder admits 60 requests a minute per client across every method, and
// the wallet's own balance and price reads share that budget, so a job keeps
// to two thirds of it.
export const ENCODER_REQUESTS_PER_WINDOW = 40;
export const ENCODER_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_DEFAULT_WAIT_S = 60;
const RATE_LIMIT_MAX_WAIT_S = 120;

const WIRE_METHODS = Object.freeze({
    createTx: 'create_tx',
    spendP2sh: 'spend_p2sh',
    broadcastTx: 'broadcast_tx',
    getTxBlock: 'get_tx_block',
    getUTXOs: 'get_utxos',
    getFeeTiers: 'estimate_fee',
});

export function abortError(signal) {
    if (signal?.reason instanceof Error) return signal.reason;
    if (typeof DOMException === 'function') {
        return new DOMException('The job was cancelled.', 'AbortError');
    }
    return Object.assign(new Error('The job was cancelled.'), { name: 'AbortError' });
}

export function assertNotAborted(signal) {
    if (signal?.aborted) throw abortError(signal);
}

export function wait(ms, signal) {
    assertNotAborted(signal);
    return new Promise((resolve, reject) => {
        const timer = setTimeout(done, ms);
        function done() {
            signal?.removeEventListener('abort', cancelled);
            resolve();
        }
        function cancelled() {
            clearTimeout(timer);
            signal?.removeEventListener('abort', cancelled);
            reject(abortError(signal));
        }
        signal?.addEventListener('abort', cancelled, { once: true });
    });
}

/**
 * Seconds an encoder 429 asks the caller to wait, or null when the error is
 * not an encoder 429. Reads the SDK's own field first, then its message.
 *
 * @param {unknown} error
 * @returns {number|null}
 */
export function rateLimitWaitSeconds(error) {
    if (encoderErrorCode(error) !== 'ENCODER_HTTP_429') return null;
    const e = /** @type {any} */ (error);
    const stated = [e.retryAfterSeconds, e.details?.retryAfterSeconds]
        .find((value) => Number.isFinite(value) && value >= 0);
    const quoted = /retry after (\d+) seconds/i.exec(String(e.message || ''));
    const seconds = stated ?? (quoted ? Number(quoted[1]) : RATE_LIMIT_DEFAULT_WAIT_S);
    return Math.min(RATE_LIMIT_MAX_WAIT_S, Math.max(1, Math.ceil(seconds)));
}

// A build with no hand-picked inputs makes the SDK read the source address's
// UTXOs first, so that one call costs the encoder two requests.
function requestWeight(name, args) {
    const params = args[0];
    if (name === 'createTx' && params && typeof params === 'object'
        && params.utxos === undefined && params.sourceAddress) return 2;
    return 1;
}

/**
 * One request budget shared by every encoder call a job makes: at most `limit`
 * requests in any `windowMs`, and nothing at all while a 429's Retry-After runs.
 *
 * @param {{ limit?: number, windowMs?: number }} [options]
 */
export function createEncoderPacer({
    limit = ENCODER_REQUESTS_PER_WINDOW,
    windowMs = ENCODER_WINDOW_MS,
} = {}) {
    const sent = [];
    let heldUntil = 0;

    function prune(now) {
        while (sent.length > 0 && sent[0] <= now - windowMs) sent.shift();
    }

    async function acquire(weight, signal) {
        const cost = Math.min(Math.max(1, weight), limit);
        while (true) {
            assertNotAborted(signal);
            const now = Date.now();
            prune(now);
            const over = sent.length + cost - limit;
            const freeAt = over > 0 ? sent[over - 1] + windowMs : now;
            const wakeAt = Math.max(freeAt, heldUntil);
            if (wakeAt <= now) {
                for (let i = 0; i < cost; i += 1) sent.push(now);
                return;
            }
            await wait(wakeAt - now, signal);
        }
    }

    function hold(seconds) {
        heldUntil = Math.max(heldUntil, Date.now() + seconds * 1000);
    }

    // The encoder's limiter refuses a request before any method runs, so a 429
    // left nothing built, reserved or relayed: the same request is sent again
    // once the stated wait has passed, up to `attempts` times in all.
    async function call(method, invoke, {
        weight = 1, signal, onProgress, attempts = RATE_LIMIT_MAX_ATTEMPTS,
    } = {}) {
        for (let attempt = 1; ; attempt += 1) {
            await acquire(weight, signal);
            try {
                return await invoke();
            } catch (error) {
                const seconds = rateLimitWaitSeconds(error);
                if (seconds === null) throw error;
                hold(seconds);
                if (attempt >= attempts) throw error;
                if (typeof onProgress === 'function') {
                    await onProgress('rate-limited', { method, retryAfterSeconds: seconds, attempt });
                }
            }
        }
    }

    return { acquire, hold, call, limit, windowMs };
}

function methodNames(target) {
    const names = new Set();
    for (let owner = target; owner && owner !== Object.prototype; owner = Object.getPrototypeOf(owner)) {
        for (const name of Object.getOwnPropertyNames(owner)) {
            if (name === 'constructor') continue;
            let value;
            try { value = owner[name]; } catch { continue; }
            if (typeof value === 'function') names.add(name);
        }
    }
    return names;
}

/**
 * The encoder with every method routed through the pacer. Each call reaches
 * the encoder's own current method with the encoder as `this`, so one call is
 * one request and the client's internals are untouched.
 *
 * @param {object} encoder
 * @param {ReturnType<typeof createEncoderPacer>} pacer
 * @param {{ signal?: AbortSignal, onProgress?: Function, attempts?: number }} [options]
 */
export function pacedEncoder(encoder, pacer, options = {}) {
    const paced = Object.create(encoder);
    for (const name of methodNames(encoder)) {
        Object.defineProperty(paced, name, {
            configurable: true,
            enumerable: false,
            writable: true,
            value: (...args) => pacer.call(
                WIRE_METHODS[name] ?? name,
                () => encoder[name](...args),
                { ...options, weight: requestWeight(name, args) },
            ),
        });
    }
    return paced;
}

/**
 * The SDK seen through a paced encoder. Everything else, the explorer reads
 * included, is the caller's SDK unchanged; SDK helpers that reach the encoder
 * through `this.encoder` are paced as well.
 */
export function withPacedEncoder(sdk, pacer, options = {}) {
    const routed = Object.create(sdk);
    Object.defineProperty(routed, 'encoder', {
        configurable: true,
        enumerable: true,
        value: pacedEncoder(sdk.encoder, pacer, options),
    });
    return routed;
}
