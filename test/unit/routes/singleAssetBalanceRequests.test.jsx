// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { readTokenDetailBalances } from '../../../packages/core/src/shared/routes/TokenDetail.jsx';
import { readDispenserAddressBalance } from '../../../packages/core/src/shared/routes/DispenserDetail.jsx';

const CHAINS = ['bitcoin-mainnet', 'litecoin-mainnet', 'dogecoin-mainnet'];
const TARGET_CHAIN = CHAINS[0];
const TARGET_ADDRESS = 'bc1qtarget';

function walletTransport(rowsPerChain) {
    let calls = 0;
    const answer = Object.fromEntries(CHAINS.map((chainId) => [
        chainId,
        Array.from({ length: rowsPerChain }, (_, index) => ({
            address: `${chainId}-${index}`,
            balances: { native: null, tokens: [] },
            error: null,
        })),
    ]));
    const getWalletBalances = vi.fn(async (_walletId, _accountId, chainId) => {
        calls += chainId ? 1 : CHAINS.length;
        return chainId ? { [chainId]: answer[chainId] } : answer;
    });
    return { getWalletBalances, count: () => calls, reset: () => { calls = 0; } };
}

function addressTransport(tokens = []) {
    let calls = 0;
    const sdk = {
        getBalances: vi.fn(async () => {
            calls += 1;
            return tokens;
        }),
        getAddress: vi.fn(async () => {
            calls += 1;
            return { balance: 12 };
        }),
    };
    return {
        getAddressBalances: vi.fn(async () => {
            await Promise.all([sdk.getBalances(TARGET_ADDRESS), sdk.getAddress(TARGET_ADDRESS)]);
            return {
                native: { tick: 'BTC', quantity: '12', divisibility: 8 },
                tokens,
            };
        }),
        count: () => calls,
    };
}

describe('single-scope balance request counts', () => {
    it.each([1, 1000])('keeps token detail at one batched chain request with %i address rows', async (rows) => {
        const transport = walletTransport(rows);

        await transport.getWalletBalances('wallet-1', 'account-1');
        expect(transport.count()).toBe(3);
        transport.reset();

        await readTokenDetailBalances({
            messaging: transport,
            walletId: 'wallet-1',
            accountId: 'account-1',
            chainId: TARGET_CHAIN,
        });

        expect(transport.count()).toBe(1);
        expect(transport.getWalletBalances).toHaveBeenLastCalledWith(
            'wallet-1',
            'account-1',
            TARGET_CHAIN,
        );
    });

    it.each([1, 1000])('keeps dispenser refill at two parallel address requests with %i asset rows', async (rows) => {
        const transport = walletTransport(5);
        const tokens = Array.from({ length: rows }, (_, index) => ({
            tick: `TOKEN${index}`,
            quantity: String(index),
            divisibility: 0,
        }));
        const address = addressTransport(tokens);
        const messaging = {
            ...transport,
            getAddressBalances: address.getAddressBalances,
        };

        await transport.getWalletBalances('wallet-1');
        expect(transport.count()).toBe(3);
        transport.reset();

        const entry = await readDispenserAddressBalance({
            messaging,
            walletId: 'wallet-1',
            chainId: TARGET_CHAIN,
            address: TARGET_ADDRESS,
        });

        expect(address.count()).toBe(2);
        expect(transport.count()).toBe(0);
        expect(entry.balances.tokens).toHaveLength(rows);
    });

});
