// Copyright © 2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Balances show one address per chain: the active one, or the first listed
// address on a chain that has none. A failed read is never a total.

import { describe, expect, it, vi } from 'vitest';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { buildBalanceRows } from '../../../packages/core/src/shared/components/BalanceList.jsx';
import { readActiveAddresses, shownAddresses } from '../../../packages/core/src/shared/utils/activeAddresses.js';
import { loadDisplayBalances } from '../../../packages/core/src/shared/utils/displayBalances.js';

const CHAIN = 'bitcoin-mainnet';
const entry = (address, quantity) => ({
    address,
    balances: { native: { tick: 'BTC', quantity, divisibility: 8 }, tokens: [{ tick: 'PEPE', quantity, divisibility: 0 }] },
});
const BALANCES = { [CHAIN]: [entry('bc1qfirst', '5'), entry('bc1qsecond', '2')] };
const quantities = (rows) => rows.map((row) => `${row.tick} ${row.quantity}`);

describe('the one address a chain shows', () => {
    it('is the active address, else the first listed one', () => {
        expect(shownAddresses(BALANCES, { [CHAIN]: { id: 'b', address: 'bc1qsecond' } })[CHAIN]).toEqual({ id: 'b', address: 'bc1qsecond' });
        expect(shownAddresses(BALANCES, {})[CHAIN]).toEqual({ address: 'bc1qfirst' });
        expect(shownAddresses({ [CHAIN]: [] }, {})).toEqual({});
    });

    it('rejects a failed read and passes the account on', async () => {
        const getActiveAddresses = vi.fn().mockRejectedValue(new Error('locked'));
        await expect(readActiveAddresses({ getActiveAddresses }, 'w', 'a')).rejects.toThrow('locked');
        expect(getActiveAddresses).toHaveBeenCalledWith('w', 'a');
        await expect(readActiveAddresses({}, 'w')).resolves.toEqual({});
    });
});

describe('balance rows never add up two addresses', () => {
    it('shows the active address, and one address when the map names none for the chain', () => {
        const registry = defaultRegistry();
        expect(quantities(buildBalanceRows(BALANCES, registry, { [CHAIN]: { address: 'bc1qsecond' } }))).toEqual(['BTC 2', 'PEPE 2']);
        expect(quantities(buildBalanceRows(BALANCES, registry, {}))).toEqual(['BTC 5', 'PEPE 5']);
    });

    it('gives the command palette the active address only, and nothing when that read fails', async () => {
        const messaging = {
            getWalletBalances: vi.fn().mockResolvedValue(BALANCES),
            getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: { address: 'bc1qsecond' } }),
        };
        const shown = await loadDisplayBalances(messaging, 'w', 'a');
        expect(quantities(buildBalanceRows(shown, defaultRegistry(), null))).toEqual(['BTC 2', 'PEPE 2']);
        messaging.getActiveAddresses.mockRejectedValue(new Error('locked'));
        await expect(loadDisplayBalances(messaging, 'w', 'a')).rejects.toThrow('locked');
    });
});
