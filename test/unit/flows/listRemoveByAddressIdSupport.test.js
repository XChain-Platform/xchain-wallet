// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it, vi } from 'vitest';
import { listRemoveByAddressIdSupport } from '../../../packages/core/src/flows/listRemoveByAddressIdSupport.js';
import { isValidAddressForAnyCoin } from '../../../packages/core/src/shared/utils/addressValidation.js';

const sdkAt = (height) => ({ explorer: { coin: 'BTC' }, getStatus: vi.fn(async () => ({ last_block: { BTC: height } })) });
const registryOf = (sdk) => ({ get: vi.fn(() => sdk) });

describe('listRemoveByAddressIdSupport', () => {
    it.each(['bitcoin', 'litecoin', 'dogecoin'])('answers per network for %s without reading a height', async (coin) => {
        const sdkRegistry = registryOf(sdkAt(1));
        expect(await listRemoveByAddressIdSupport({ sdkRegistry, chainId: `${coin}-mainnet` })).toBe(false);
        expect(await listRemoveByAddressIdSupport({ sdkRegistry, chainId: `${coin}-testnet` })).toBe(false);
        expect(await listRemoveByAddressIdSupport({ sdkRegistry, chainId: `${coin}-regtest` })).toBe(true);
        expect(sdkRegistry.get).not.toHaveBeenCalled();
    });

    it.each([[999, false], [1000, true], [1001, true]])('turns on by itself at the scheduled height: block %s is %s', async (height, active) => {
        expect(await listRemoveByAddressIdSupport({
            sdkRegistry: registryOf(sdkAt(height)), chainId: 'bitcoin-mainnet', heights: { mainnet: 1000 },
        })).toBe(active);
    });

    it('answers false when the height cannot be read or the chain is unknown', async () => {
        const failing = { get: () => { throw new Error('no client'); } };
        expect(await listRemoveByAddressIdSupport({ sdkRegistry: failing, chainId: 'bitcoin-mainnet', heights: { mainnet: 1000 } })).toBe(false);
        expect(await listRemoveByAddressIdSupport({ sdkRegistry: failing, chainId: undefined })).toBe(false);
    });
});

describe('isValidAddressForAnyCoin', () => {
    it('takes every supported coin on the network and refuses other networks and mixed case', () => {
        expect(isValidAddressForAnyCoin('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'mainnet')).toBe(true);
        expect(isValidAddressForAnyCoin('BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4', 'mainnet')).toBe(true);
        expect(isValidAddressForAnyCoin('ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9', 'mainnet')).toBe(true);
        expect(isValidAddressForAnyCoin('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'testnet')).toBe(false);
        expect(isValidAddressForAnyCoin('bc1qW508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'mainnet')).toBe(false);
        expect(isValidAddressForAnyCoin('', 'mainnet')).toBe(false);
    });
});
