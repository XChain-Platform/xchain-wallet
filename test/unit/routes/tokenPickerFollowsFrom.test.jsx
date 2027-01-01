// Copyright © 2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The token list shows what one address holds: the form's From address, or the
// active address where there is no From. The amount in the list, "Max" and the
// address that signs are the same one, also after From is changed, and a token
// only another address holds is named in one sentence instead of listed.

import React from 'react';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const CHAIN = 'bitcoin-mainnet';
const LTC = 'litecoin-mainnet';
const record = (id, address, index) => ({ id, address, publicKey: `02a${index}`, derivationPath: `m/84'/0'/0'/0/${index}`, source: 'hd' });
const FIRST = record('first', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 0);
const SECOND = record('second', 'bc1qxvenxvenxvenxvenxvenxvenxvenxven9dh3cw', 1);
const LTC_FIRST = record('ltc-first', 'ltc1qyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zuxktx9', 0);
const LTC_SECOND = record('ltc-second', 'ltc1qzyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3nmndwj', 1);
const RECORDS = { first: FIRST, second: SECOND, 'ltc-first': LTC_FIRST, 'ltc-second': LTC_SECOND };

// The real screen is the whole address list; one button per address is enough.
vi.mock('../../../packages/core/src/shared/components/OwnAddressPickerScreen.jsx', () => ({
    OwnAddressPickerScreen: ({ chainId, onChainChange, onPick }) => Object.values(RECORDS).map((entry) => (
        <button
            key={entry.id}
            type="button"
            onClick={() => {
                const chain = entry.id.startsWith('ltc') ? LTC : CHAIN;
                if (chain !== chainId) onChainChange?.(chain);
                onPick(entry);
            }}
        >
            {`use ${entry.id}`}
        </button>
    )),
}));

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { TokenPicker } from '../../../packages/core/src/shared/routes/TokenPicker.jsx';
import { AirdropForm } from '../../../packages/core/src/shared/routes/AirdropForm.jsx';
import { DestroyForm } from '../../../packages/core/src/shared/routes/DestroyForm.jsx';
import { DispenserForm } from '../../../packages/core/src/shared/routes/DispenserForm.jsx';
import { Send } from '../../../packages/core/src/shared/routes/Send.jsx';
import { SwapForm } from '../../../packages/core/src/shared/routes/SwapForm.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const holding = (owner, coin, tokens, coinTick = 'BTC') => ({
    address: owner.address,
    balances: {
        native: { tick: coinTick, quantity: coin, divisibility: 8 },
        tokens: Object.entries(tokens).map(([tick, quantity]) => ({ tick, quantity: String(quantity), divisibility: 0 })),
    },
});
// SHARED: 30 on the first address, 400 on the second, so 430 is the total no list may show.
const BALANCES = {
    [CHAIN]: [holding(FIRST, '50000000', { SHARED: 30, ONLYFIRST: 7 }), holding(SECOND, '20000000', { SHARED: 400, ONLYSECOND: 9 })],
    [LTC]: [holding(LTC_FIRST, '100000000', { LSHARED: 5 }, 'LTC'), holding(LTC_SECOND, '200000000', { LSHARED: 60, LSECOND: 8 }, 'LTC')],
};

function wire(over = {}, balances = BALANCES) {
    const base = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [FIRST, SECOND], [LTC]: [LTC_FIRST, LTC_SECOND] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: FIRST, [LTC]: LTC_FIRST }),
        getWalletBalances: vi.fn(async (_w, _a, chainId) => (chainId ? { [chainId]: balances[chainId] } : balances)),
        getAddressBalances: vi.fn(async (chainId, address) => balances[chainId].find((entry) => entry.address === address)?.balances),
        getSettings: vi.fn().mockResolvedValue({ walletMode: 'full', lastUsedChainId: CHAIN, grace: { testSendThresholdSats: 0 } }),
        listWallets: vi.fn().mockResolvedValue([{ id: 'w', name: 'W', walletMode: 'full' }]),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'unlocked' }),
        getTokenInfo: vi.fn(async ({ chainId, tick }) => ({ chainId, tick, divisibility: 0, locks: {} })),
        listContacts: vi.fn().mockResolvedValue([]),
        getRecentDestinations: vi.fn().mockResolvedValue([]),
        getAddressHistory: vi.fn().mockResolvedValue([]),
        gatedSendReadiness: vi.fn().mockResolvedValue({ state: 'ungated' }),
        preflight: vi.fn().mockResolvedValue({ verdict: 'pass', findings: [] }),
        searchTokens: vi.fn().mockResolvedValue([]),
        composeForConfirm: vi.fn().mockResolvedValue({ psbt: '70736274ff', encoding: 'P2SH', actionString: 'X', version: 1 }),
        ...over,
    };
    return new Proxy(base, {
        get(target, prop) {
            if (prop in target) return target[prop];
            if (typeof prop !== 'string') return undefined;
            target[prop] = vi.fn().mockResolvedValue(null);
            return target[prop];
        },
    });
}
function show(element, messaging = wire()) {
    publishWalletModes({ wallets: [{ id: 'w', walletMode: 'full' }], activeWalletId: 'w' });
    render(<MessagingProvider shell="web" messaging={messaging}>{element}</MessagingProvider>);
    return messaging;
}
const picker = (props) => <TokenPicker purpose="send" walletId="w" onBack={() => {}} onSelect={() => {}} {...props} />;
const rowOf = (tick) => screen.findByRole('button', { name: (name) => name.startsWith(`Select ${tick} on `) });
const listed = () => screen.queryAllByRole('button', { name: /^Select .* on / })
    .map((row) => row.getAttribute('aria-label').replace(/^Select (.*?) on .*$/, '$1')).sort();
const amountIn = async (tick) => (await rowOf(tick)).textContent.replace(tick, '');

afterEach(() => { cleanup(); resetWalletModes(); __clearTokenInfoCache(); });

describe('the token list shows one address', () => {
    it('lists the active address on every network when there is no From', async () => {
        show(picker());
        expect(await amountIn('SHARED')).toContain('30');
        expect(await amountIn('SHARED')).not.toContain('430');
        expect(await amountIn('LSHARED')).toContain('5');
        expect(listed()).toEqual(['Bitcoin', 'LSHARED', 'Litecoin', 'ONLYFIRST', 'SHARED']);
    });

    it('lists the From address on its network and the active one on the others', async () => {
        show(picker({ from: { chainId: CHAIN, address: SECOND.address } }));
        expect(await amountIn('SHARED')).toContain('400');
        await rowOf('LSHARED');
        expect(listed()).toEqual(['Bitcoin', 'LSHARED', 'Litecoin', 'ONLYSECOND', 'SHARED']);
    });

    it('says which tokens another address holds, and how to get to them', async () => {
        show(picker({ from: { chainId: CHAIN, address: FIRST.address } }));
        await rowOf('SHARED');
        await rowOf('LSHARED');
        expect(await screen.findByText(
            'Another address in this wallet holds ONLYSECOND. Choose that address in From. '
            + 'Another address in this wallet holds LSECOND. Set that address active to use it here.',
        )).toBeInTheDocument();
    });

    it('does not call the wallet empty when only another address holds something', async () => {
        show(picker({ chainIdFilter: CHAIN }), wire({}, { ...BALANCES, [CHAIN]: [holding(FIRST, '0', {}), holding(SECOND, '0', { A1: 1, A2: 1, A3: 1, A4: 1 })] }));
        expect(await screen.findByText('Another address in this wallet holds A1, A2, A3 +1. Set that address active to use it here.')).toBeInTheDocument();
        expect(screen.getByText('No tokens to choose')).toBeInTheDocument();
        expect(screen.queryByText('Nothing to send yet')).toBeNull();
    });

    it('answers a search for a token only another address holds', async () => {
        show(picker({ tokenQuery: 'onlysec', from: { chainId: CHAIN, address: FIRST.address } }));
        expect(await screen.findByText('Another address in this wallet holds ONLYSECOND. Choose that address in From.')).toBeInTheDocument();
        expect(screen.getByText('No matching balances')).toBeInTheDocument();
        expect(screen.queryByText(/No balances match/)).toBeNull();
    });

    it('stays quiet in a Receive list until a search finds nothing', async () => {
        show(picker({ purpose: 'receive' }));
        await rowOf('SHARED');
        await rowOf('LSHARED');
        expect(screen.queryByText(/Another address in this wallet/)).toBeNull();
    });

    it('shows the error and no total when the active address cannot be read', async () => {
        const messaging = show(picker(), wire({ getActiveAddresses: vi.fn().mockRejectedValue(new Error('locked')) }));
        await screen.findByRole('button', { name: 'Try Again' });
        expect(listed()).toEqual([]);
        expect(messaging.getWalletBalances).not.toHaveBeenCalled();
    });

    it('asks the same number of questions for 2 and for 200 tokens', async () => {
        const counts = [];
        for (const size of [2, 200]) {
            const many = Object.fromEntries(Array.from({ length: size }, (_, i) => [`T${i}`, i + 1]));
            const messaging = show(picker(), wire({}, { ...BALANCES, [CHAIN]: [holding(FIRST, '1', many), holding(SECOND, '1', { ...many, EXTRA: 1 })] }));
            await rowOf(`T${size - 1}`);
            await rowOf('LSHARED');
            counts.push(['getActiveAddresses', 'getAddressesByChain', 'getWalletBalances', 'getAddressBalances', 'getTokenInfo']
                .map((name) => messaging[name].mock.calls.length));
            cleanup();
        }
        expect(counts[0]).toEqual([1, 1, 2, 0, 0]);
        expect(counts[1]).toEqual(counts[0]);
    });
});

describe('every form hands its From address to the list', () => {
    const dir = join(process.cwd(), 'packages/core/src/shared/routes');
    // No From of their own: these show the active address.
    const WITHOUT_FROM = { 'CrossChainOrderForm.jsx': 1, 'CrossChainSwapForm.jsx': 1, 'MarketActivity.jsx': 2, 'Receive.jsx': 1, 'ReceivePicker.jsx': 1, 'SendPicker.jsx': 1 };
    it('leaves out only the screens that have none', () => {
        const without = {};
        for (const file of readdirSync(dir).filter((name) => name.endsWith('.jsx'))) {
            const tags = readFileSync(join(dir, file), 'utf8').match(/<TokenPicker\n[\s\S]*?\n\s*\/>/g) || [];
            for (const tag of tags) {
                if (/\n\s*from=\{/.test(tag) || /\n\s*rows=\{/.test(tag)) continue;
                without[file] = (without[file] || 0) + 1;
            }
        }
        expect(without).toEqual(WITHOUT_FROM);
    });
});

async function changeFrom(id) {
    const [header] = await screen.findAllByRole('button', { name: /^From/ });
    if (header.getAttribute('aria-expanded') === 'false') fireEvent.click(header);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose source address' }));
    fireEvent.click(await screen.findByRole('button', { name: `use ${id}` }));
}

const FORMS = [
    { name: 'Send', element: <Send walletId="w" prefill={{ chainId: CHAIN }} onBack={() => {}} />, field: /^Asset/ },
    { name: 'DestroyForm', element: <DestroyForm walletId="w" initialChainId={CHAIN} onBack={() => {}} />, field: /^Token:|^Token$/ },
    { name: 'AirdropForm', element: <AirdropForm walletId="w" initialChainId={CHAIN} onBack={() => {}} />, field: /^Token to drop/ },
    { name: 'SwapForm', element: <SwapForm walletId="w" initialChainId={CHAIN} onBack={() => {}} />, field: /^Give/ },
    { name: 'DispenserForm', element: <DispenserForm walletId="w" initialChainId={CHAIN} onBack={() => {}} />, field: /^Token/ },
];

describe('the list, the available amount and From name one address', () => {
    it.each(FORMS)('$name', async ({ element, field }) => {
        show(element);
        const openList = async () => fireEvent.click((await screen.findAllByRole('button', { name: field }))[0]);
        await openList();
        expect(await amountIn('SHARED')).toContain('30');
        expect(listed()).not.toContain('ONLYSECOND');
        fireEvent.click(await rowOf('SHARED'));
        // The dispenser form's search for the best holder must not move From to the 400.
        await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 900); }); });
        expect(screen.getAllByText(/^30 SHARED available/).length).toBeGreaterThan(0);

        await changeFrom('second');
        await waitFor(() => expect(screen.getAllByText(/^400 SHARED available/).length).toBeGreaterThan(0), { timeout: 5000 });
        await openList();
        expect(await amountIn('SHARED')).toContain('400');
        expect(listed()).toContain('ONLYSECOND');
        expect(listed()).not.toContain('ONLYFIRST');
    });

    it.each([['first', FIRST, '30'], ['second', SECOND, '400']])('Send from the %s address: list, Max, balance check and signer agree', async (id, owner, held) => {
        const messaging = show(<Send walletId="w" prefill={{ chainId: CHAIN }} onBack={() => {}} />);
        await waitFor(() => expect(screen.getByLabelText(/^From address$/).value).toBe(FIRST.address));
        await changeFrom(id);
        fireEvent.click(await screen.findByRole('button', { name: /^Asset/ }));
        expect(await amountIn('SHARED')).toMatch(new RegExp(`(^|\\D)${held}(\\D|$)`));
        fireEvent.click(await rowOf('SHARED'));
        await screen.findByText(new RegExp(`^${held} SHARED available`));
        fireEvent.change(screen.getByLabelText(/^To$/), { target: { value: 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3' } });

        fireEvent.change(screen.getByLabelText(/^Amount \(/), { target: { value: String(Number(held) + 1) } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Send$/ })); });
        expect(messaging.composeForConfirm).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Use max available amount' }));
        await waitFor(() => expect(screen.getByLabelText(/^Amount \(/).value).toBe(held));
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Send$/ })); });
        await waitFor(() => expect(messaging.composeForConfirm).toHaveBeenCalled());
        const sent = messaging.composeForConfirm.mock.calls[0][0];
        expect(sent.from.address).toBe(owner.address);
        expect(sent.amount).toBe(held);
    });

    it('Send comes back to a network with the address its list showed', async () => {
        show(<Send walletId="w" prefill={{ chainId: CHAIN }} onBack={() => {}} />);
        await waitFor(() => expect(screen.getByLabelText(/^From address$/).value).toBe(FIRST.address));
        await changeFrom('second');
        const pickOn = async (network, tick) => {
            fireEvent.click(await screen.findByRole('button', { name: /^Asset/ }));
            fireEvent.click(await screen.findByRole('button', { name: 'Filter coins and tokens' }));
            fireEvent.click(screen.getByRole('button', { name: /^Filter by network/ }));
            fireEvent.click(within(screen.getByRole('dialog', { name: 'Network' })).getByRole('button', { name: `Select ${network}` }));
            const amount = await amountIn(tick);
            fireEvent.click(await rowOf(tick));
            return amount;
        };
        expect(await pickOn('Litecoin', 'LSHARED')).toContain('5');
        await waitFor(() => expect(screen.getByLabelText(/^From address$/).value).toBe(LTC_FIRST.address));
        expect(await pickOn('Bitcoin', 'SHARED')).toContain('30');
        await waitFor(() => expect(screen.getByLabelText(/^From address$/).value).toBe(FIRST.address));
    });

    it('Destroy comes back to a network with the address its list showed', async () => {
        show(<DestroyForm walletId="w" initialChainId={CHAIN} onBack={() => {}} />);
        await changeFrom('second');
        const pick = async (tick) => {
            fireEvent.click((await screen.findAllByRole('button', { name: /^Token:|^Token$/ }))[0]);
            const amount = await amountIn(tick);
            fireEvent.click(await rowOf(tick));
            return amount;
        };
        expect(await pick('LSHARED')).toContain('5');
        expect(await pick('SHARED')).toContain('30');
        expect(await screen.findByText(/^30 SHARED available/)).toBeInTheDocument();
    });
});
