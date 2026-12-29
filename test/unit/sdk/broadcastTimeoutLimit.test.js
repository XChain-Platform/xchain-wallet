// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A broadcast waits longer than the encoder waits for its node, so the wallet
// does not give up on a send the encoder is still delivering. Every other call
// keeps the short interactive limit.

import { describe, it, expect } from 'vitest';
import { SDKRegistry, DEFAULT_SDK_NETWORK_OPTIONS } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { HostRateLimiter } from '../../../packages/core/src/sdk/explorerRateLimit.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { requireSdkDeep, sdkInstalled } from '../../helpers/sdkDeepPaths.js';

const ENCODER_NODE_TIMEOUT_MS = 30_000;

describe.skipIf(!sdkInstalled())('broadcast limit on the real SDK encoder client', () => {
    function encoderWith({ timeout } = {}) {
        const EncoderClient = requireSdkDeep('encoderClient');
        const limits = [];
        const watch = (client) => {
            client.defaults.adapter = async (config) => {
                limits.push([JSON.parse(config.data).method, config.timeout]);
                return { status: 200, statusText: 'OK', headers: {}, config, data: { jsonrpc: '2.0', id: 1, result: {} } };
            };
        };
        const registry = new SDKRegistry({
            chainRegistry: defaultRegistry(),
            networkOptions: timeout === undefined ? {} : { timeout },
            rateLimiter: new HostRateLimiter(),
            sdkFactory: (opts) => {
                const encoder = new EncoderClient(opts);
                watch(encoder.client);
                return { encoder };
            },
        });
        return { encoder: registry.get('bitcoin-regtest').encoder, limits, watch };
    }

    it('gives broadcast_tx longer than the encoder gives its node, and create_tx 10 s', async () => {
        const { encoder, limits } = encoderWith();

        await encoder.rpc('create_tx', {});
        await encoder.broadcastTx('00');
        await encoder.rpc('get_utxos', { address: 'a' });

        const byMethod = Object.fromEntries(limits);
        expect(byMethod.broadcast_tx).toBeGreaterThan(ENCODER_NODE_TIMEOUT_MS);
        expect(byMethod.create_tx).toBe(10_000);
        expect(byMethod.get_utxos).toBe(10_000);
        expect(DEFAULT_SDK_NETWORK_OPTIONS.timeout).toBe(10_000);
    });

    it('keeps the longer limit after hub discovery rebuilds the client', async () => {
        const { encoder, limits, watch } = encoderWith();
        encoder.setBase('http://encoder.example', 3999);
        watch(encoder.client);

        await encoder.broadcastTx('00');

        expect(limits.at(-1)[0]).toBe('broadcast_tx');
        expect(limits.at(-1)[1]).toBeGreaterThan(ENCODER_NODE_TIMEOUT_MS);
    });

    it('never shortens a limit the shell set higher', async () => {
        const { encoder, limits } = encoderWith({ timeout: 90_000 });

        await encoder.broadcastTx('00');

        expect(limits).toEqual([['broadcast_tx', 90_000]]);
    });
});
