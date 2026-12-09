// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A keyed encoder refuses a keyless wallet; the wallet replays the refused call
// through the hub's encoder relay and never carries a key itself.

import { describe, it, expect, vi } from 'vitest';
import {
    ENCODER_RELAY_PATH,
    encoderRelayUrl,
    installEncoderRelayFallback,
    isEncoderUnauthorized,
} from '../../../packages/core/src/sdk/encoderRelayFallback.js';
import { SDKRegistry } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const unauthorized = () => Object.assign(new Error('Encoder returned HTTP 401 for method create_tx'), {
    code: 'ENCODER_HTTP_401',
    details: { status: 401, rpcError: { code: -32001, message: 'Unauthorized' } },
});

describe('sdk/encoderRelayFallback', () => {
    describe('isEncoderUnauthorized', () => {
        it('recognises the encoder key refusal by HTTP code or JSON-RPC code', () => {
            expect(isEncoderUnauthorized(unauthorized())).toBe(true);
            expect(isEncoderUnauthorized({ details: { rpcError: { code: -32001 } } })).toBe(true);
        });

        it('does not treat other failures as a key refusal', () => {
            expect(isEncoderUnauthorized({ code: 'ENCODER_HTTP_429' })).toBe(false);
            expect(isEncoderUnauthorized({ code: 'ENCODER_RPC_ERROR', details: { rpcError: { code: -32603 } } })).toBe(false);
            expect(isEncoderUnauthorized(null)).toBe(false);
        });
    });

    describe('encoderRelayUrl', () => {
        it('appends the relay path to the hub endpoint', () => {
            expect(encoderRelayUrl('https://hub.example/BTC/')).toBe(`https://hub.example/BTC${ENCODER_RELAY_PATH}`);
            expect(encoderRelayUrl('')).toBe('');
            expect(encoderRelayUrl(undefined)).toBe('');
        });
    });

    describe('installEncoderRelayFallback', () => {
        const encoderWith = (rpc) => ({ rpc, async broadcastTx(hex) { return this.rpc('broadcast_tx', { tx_hex: hex }); } });

        it('replays a refused call through the relay and returns its answer', async () => {
            const relayRpc = vi.fn(async () => 'relayed');
            const encoder = installEncoderRelayFallback(
                encoderWith(vi.fn(async () => { throw unauthorized(); })),
                () => ({ rpc: relayRpc }),
            );
            await expect(encoder.broadcastTx('aa')).resolves.toBe('relayed');
            expect(relayRpc).toHaveBeenCalledWith('broadcast_tx', { tx_hex: 'aa' });
        });

        it('goes straight to the relay after the first refusal', async () => {
            const direct = vi.fn(async () => { throw unauthorized(); });
            const relayRpc = vi.fn(async () => 'relayed');
            const encoder = installEncoderRelayFallback(encoderWith(direct), () => ({ rpc: relayRpc }));
            await encoder.broadcastTx('aa');
            await encoder.broadcastTx('bb');
            expect(direct).toHaveBeenCalledTimes(1);
            expect(relayRpc).toHaveBeenCalledTimes(2);
        });

        it('never touches the relay while the encoder answers', async () => {
            const getRelay = vi.fn();
            const encoder = installEncoderRelayFallback(encoderWith(vi.fn(async () => 'direct')), getRelay);
            await expect(encoder.broadcastTx('aa')).resolves.toBe('direct');
            expect(getRelay).not.toHaveBeenCalled();
        });

        it('does not replay a failure that is not a key refusal', async () => {
            const getRelay = vi.fn();
            const boom = Object.assign(new Error('mempool conflict'), { code: 'ENCODER_RPC_ERROR' });
            const encoder = installEncoderRelayFallback(encoderWith(vi.fn(async () => { throw boom; })), getRelay);
            await expect(encoder.broadcastTx('aa')).rejects.toBe(boom);
            expect(getRelay).not.toHaveBeenCalled();
        });

        it('surfaces the original refusal when no relay client can be built', async () => {
            const refusal = unauthorized();
            const encoder = installEncoderRelayFallback(
                encoderWith(vi.fn(async () => { throw refusal; })),
                () => null,
            );
            await expect(encoder.broadcastTx('aa')).rejects.toBe(refusal);
        });
    });

    describe('SDKRegistry wiring', () => {
        const chainRegistry = defaultRegistry();
        const factoryWith = (rpcFor) => {
            const calls = [];
            const factory = (opts) => {
                calls.push(opts);
                return { network: opts.network, encoder: { rpc: rpcFor(opts) } };
            };
            return { calls, factory };
        };
        const refusedUnlessRelay = (relayUrl) => (opts) => async () => {
            if (opts.encoderUrl === relayUrl) return 'relayed';
            throw unauthorized();
        };

        it('builds the relay client from the hub endpoint only after a refusal', async () => {
            const hub = chainRegistry.get('bitcoin-mainnet').hub;
            const relayUrl = encoderRelayUrl(`${hub.defaultUrl}`);
            const { calls, factory } = factoryWith(refusedUnlessRelay(relayUrl));
            const reg = new SDKRegistry({ chainRegistry, sdkFactory: factory, rateLimiter: null });
            const sdk = reg.get('bitcoin-mainnet');
            expect(calls).toHaveLength(1);
            await expect(sdk.encoder.rpc('create_tx', {})).resolves.toBe('relayed');
            expect(calls).toHaveLength(2);
            expect(calls[1].encoderUrl).toBe(relayUrl);
        });

        it('leaves a user-chosen encoder alone', async () => {
            const { calls, factory } = factoryWith(() => async () => { throw unauthorized(); });
            const reg = new SDKRegistry({
                chainRegistry,
                sdkFactory: factory,
                rateLimiter: null,
                endpointOverrides: { 'bitcoin-mainnet': { encoderUrl: 'https://mine.example/BTC' } },
            });
            await expect(reg.get('bitcoin-mainnet').encoder.rpc('create_tx', {})).rejects.toMatchObject({ code: 'ENCODER_HTTP_401' });
            expect(calls).toHaveLength(1);
        });

        it('keeps regtest on its own open encoder', async () => {
            const { calls, factory } = factoryWith(() => async () => { throw unauthorized(); });
            const reg = new SDKRegistry({ chainRegistry, sdkFactory: factory, rateLimiter: null });
            await expect(reg.get('bitcoin-regtest').encoder.rpc('create_tx', {})).rejects.toMatchObject({ code: 'ENCODER_HTTP_401' });
            expect(calls).toHaveLength(1);
        });

        // Pin: passes on develop too. The wallet is a public client and must
        // never hand an encoder key to any SDK it builds.
        it('pin: no SDK the wallet builds is handed an encoder key', async () => {
            const hub = chainRegistry.get('litecoin-mainnet').hub;
            const { calls, factory } = factoryWith(refusedUnlessRelay(encoderRelayUrl(hub.defaultUrl)));
            const reg = new SDKRegistry({ chainRegistry, sdkFactory: factory, rateLimiter: null });
            await reg.get('litecoin-mainnet').encoder.rpc('create_tx', {});
            for (const opts of calls) {
                expect(Object.keys(opts).filter((k) => /api.?key/i.test(k))).toEqual([]);
            }
        });
    });
});
