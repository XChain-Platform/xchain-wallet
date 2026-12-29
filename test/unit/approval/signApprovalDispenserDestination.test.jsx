// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// @vitest-environment jsdom

import React from 'react';
import {
    afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';
import {
    act, cleanup, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import { injectApprovalAdapter } from '../../../packages/core/src/shared/approval/adapter.js';
import { SignApproval } from '../../../packages/core/src/shared/approval/SignApproval.jsx';
import {
    _resetPriceLookupForTests,
    configureFiatRateSource,
} from '../../../packages/core/src/flows/priceLookup.js';

const CHAIN = 'bitcoin-mainnet';
const PAYER = 'bcrt1qpayerpayerpayerpayerpayerpayerpayer0';
const PAY_TO = 'bcrt1qpaytopaytopaytopaytopaytopaytopay0';

const OPEN_TOKEN = {
    action_index: '81',
    address: PAY_TO,
    source: 'bcrt1qownerownerownerownerownerownerowner00',
    give_tick: 'DOGI',
    give_amount: '5',
    get_coin: 'BTC',
    get_tick: 'XCHAIN',
    get_amount: '5',
    current_status: 'open',
    escrow_remaining: '50',
};

function payload(tick = 'XCHAIN', amount = '4') {
    return {
        chainId: CHAIN,
        origin: 'https://shop.example',
        action: 'SEND',
        payload: {
            TICK: tick,
            AMOUNT: amount,
            DESTINATION: PAY_TO,
            from: { address: PAYER },
            actionString: `SEND|0|${tick}|${amount}|${PAY_TO}`,
        },
    };
}

function install({
    getDispensersForAddress,
    own = [PAYER],
    detail = OPEN_TOKEN,
    getAddressesByChain = async () => ({
        [CHAIN]: own.map((address) => ({ address })),
    }),
    getAddressBalances = async () => ({
        native: { tick: 'BTC', quantity: '10', divisibility: 8 },
        tokens: [{ tick: 'XCHAIN', quantity: '10', divisibility: 0 }],
    }),
}) {
    const resolveApproval = vi.fn(async () => ({}));
    const dispenserDestinationMessaging = {
        getDispensersForAddress,
        getDispenserByActionIndex: async () => {
            const selected = typeof detail === 'function' ? await detail() : detail;
            return { ...selected, state: { status: 'open', allow_list: '7' } };
        },
        getListByActionIndex: async () => ({ list: [{ address: PAY_TO }] }),
        oracleFeeds: async () => [],
    };
    injectApprovalAdapter({
        listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
        fetchApproval: async () => null,
        resolveApproval,
        getAddressBalances,
        getTokenInfo: async () => null,
        getAddressesByChain,
        getSettings: async () => ({ walletMode: 'full' }),
        parsePsbt: async () => null,
        requoteNativeFee: async () => ({ valid: true, requiredFeeSatsExact: '0' }),
        preflight: async () => ({ verdict: 'pass', findings: [] }),
        describeAction: async () => ({ summary: 'Send token.', details: [], warnings: [] }),
        parseCoSign: async () => null,
        getDispenserDestinationMessaging: () => dispenserDestinationMessaging,
    });
    return resolveApproval;
}

beforeEach(() => {
    _resetPriceLookupForTests();
    const now = Date.parse('2026-12-26T12:00:00Z');
    configureFiatRateSource({
        now: () => now,
        explorerUrlByCoin: { bitcoin: 'https://explorer.test' },
        fetch: async () => ({ ok: true, json: async () => ({ data: [] }) }),
    });
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    _resetPriceLookupForTests();
});

describe('SignApproval dispenser destination notice', () => {
    it('does not request a price for an ordinary no-fee website payment', async () => {
        const fetchPrice = vi.fn(async () => ({
            ok: true, json: async () => ({ data: [] }),
        }));
        configureFiatRateSource({
            now: () => Date.parse('2026-12-26T12:00:00Z'),
            explorerUrlByCoin: { bitcoin: 'https://explorer.test' },
            fetch: fetchPrice,
        });
        const getDispensersForAddress = vi.fn().mockResolvedValue({ data: [], total: 0 });
        install({ getDispensersForAddress });

        render(<SignApproval id="ordinary" kind="signAction" payload={payload('BTC', '0.01')} onReject={() => {}} />);
        await waitFor(() => expect(getDispensersForAddress).toHaveBeenCalledOnce());
        expect(fetchPrice).not.toHaveBeenCalled();
    });

    it('uses the default signing wallet addresses when no sender is named', async () => {
        const closed = {
            ...OPEN_TOKEN, get_tick: null, get_coin: 'BTC', current_status: 'cancelled',
        };
        const getDispensersForAddress = vi.fn().mockResolvedValue({ data: [closed], total: 1 });
        install({ getDispensersForAddress, own: [PAYER, PAY_TO], detail: closed });
        const request = payload('BTC', '0.01');
        delete request.payload.from;

        render(<SignApproval id="default-sender" kind="signAction" payload={request} onReject={() => {}} />);
        await waitFor(() => expect(getDispensersForAddress).toHaveBeenCalledOnce());
        expect(screen.queryByTestId('approval-dispenser-notice')).toBeNull();
    });

    it('uses the default sender before its balance read settles', async () => {
        let releaseBalances;
        const balancesReady = new Promise((resolve) => { releaseBalances = resolve; });
        const getAddressBalances = vi.fn(async () => {
            await balancesReady;
            return {
                native: { tick: 'BTC', quantity: '10', divisibility: 8 },
                tokens: [],
            };
        });
        const getDispensersForAddress = vi.fn().mockResolvedValue({ data: [OPEN_TOKEN], total: 1 });
        install({ getDispensersForAddress, getAddressBalances });
        const request = payload();
        delete request.payload.from;

        render(<SignApproval id="late-default-sender" kind="signAction" payload={request} onReject={() => {}} />);

        expect(await screen.findByText(/isn't allowed to buy/)).toBeInTheDocument();
        expect(getAddressBalances).toHaveBeenCalledOnce();
        releaseBalances();
    });

    it('waits for a missing sender before approving a listed dispenser payment', async () => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        let addressRead = 0;
        let releaseSender;
        const senderReady = new Promise((resolve) => { releaseSender = resolve; });
        const getAddressesByChain = vi.fn(async () => {
            addressRead += 1;
            if (addressRead > 1) await senderReady;
            return { [CHAIN]: [{ address: PAYER }] };
        });
        const getDispensersForAddress = vi.fn().mockResolvedValue({
            data: [OPEN_TOKEN], total: 1,
        });
        const resolveApproval = install({ getDispensersForAddress, getAddressesByChain });
        const request = payload();
        delete request.payload.from;

        render(<SignApproval id="missing-sender" kind="signAction" payload={request} onReject={() => {}} />);
        fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
        await waitFor(() => expect(getDispensersForAddress).toHaveBeenCalledOnce());
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

        await act(async () => { await Promise.resolve(); });
        expect(resolveApproval).not.toHaveBeenCalled();
        await act(async () => { releaseSender(); });
        expect(await screen.findByText(/isn't allowed to buy/)).toBeInTheDocument();
        expect(screen.getByText(/Dispenser information changed/)).toBeInTheDocument();
        expect(resolveApproval).not.toHaveBeenCalled();
    });

    it('stops once when the approval read first learns a refusal', async () => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        const getDispensersForAddress = vi.fn()
            .mockRejectedValueOnce(new Error('opening failed'))
            .mockResolvedValue({ data: [OPEN_TOKEN], total: 1 });
        const resolveApproval = install({ getDispensersForAddress });

        render(<SignApproval id="first-refusal" kind="signAction" payload={payload()} onReject={() => {}} />);
        fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
        await waitFor(() => expect(getDispensersForAddress).toHaveBeenCalledOnce());
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

        expect(await screen.findByText(/Dispenser information changed/)).toBeInTheDocument();
        expect(screen.getByText(/isn't allowed to buy/)).toBeInTheDocument();
        expect(resolveApproval).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await waitFor(() => expect(resolveApproval).toHaveBeenCalledOnce());
    });

    it('stops when the approval read finds a different dispenser and token', async () => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        let current = OPEN_TOKEN;
        const getDispensersForAddress = vi.fn(async () => ({ data: [current], total: 1 }));
        const resolveApproval = install({
            getDispensersForAddress,
            detail: () => current,
        });

        render(<SignApproval id="changed-token" kind="signAction" payload={payload()} onReject={() => {}} />);
        expect(await screen.findByText(/This pays dispenser #81/)).toBeInTheDocument();
        current = {
            ...OPEN_TOKEN, action_index: '82', give_tick: 'JUNK', give_amount: '1',
        };
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

        expect(await screen.findByText(/Dispenser information changed/)).toBeInTheDocument();
        expect(screen.getByText(/This pays dispenser #82/)).toBeInTheDocument();
        expect(resolveApproval).not.toHaveBeenCalled();
    });

    it('stops and names a dispenser seen closed in an unfinished address read', async () => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        let current = OPEN_TOKEN;
        const oldRows = Array.from({ length: 1100 }, (_, index) => ({
            ...OPEN_TOKEN,
            action_index: String(5000 - index),
            current_status: 'cancelled',
        }));
        const getDispensersForAddress = vi.fn(async ({ opts }) => {
            const page = opts?.page || 1;
            const rows = [current, ...oldRows];
            return {
                data: rows.slice((page - 1) * 100, page * 100),
                total: rows.length,
            };
        });
        const resolveApproval = install({ getDispensersForAddress });

        render(<SignApproval id="partial-close" kind="signAction" payload={payload()} onReject={() => {}} />);
        expect(await screen.findByText(/This pays dispenser #81/)).toBeInTheDocument();
        current = { ...current, current_status: 'cancelled' };
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

        expect(await screen.findByText(/Dispenser #81 is closed/)).toBeInTheDocument();
        expect(screen.getByText(/Dispenser information changed/)).toBeInTheDocument();
        expect(resolveApproval).not.toHaveBeenCalled();
    });

    it.each(['pending', 'failed'])('knows an owned closed destination before an opening read that is %s', async (opening) => {
        vi.spyOn(window, 'close').mockImplementation(() => {});
        const closed = {
            ...OPEN_TOKEN, get_tick: null, get_coin: 'BTC', current_status: 'cancelled',
        };
        const getDispensersForAddress = vi.fn();
        if (opening === 'pending') {
            getDispensersForAddress.mockImplementationOnce(() => new Promise(() => {}));
        } else {
            getDispensersForAddress.mockRejectedValueOnce(new Error('offline'));
        }
        getDispensersForAddress.mockResolvedValue({ data: [closed], total: 1 });
        const resolveApproval = install({
            getDispensersForAddress,
            own: [PAYER, PAY_TO],
        });

        render(<SignApproval id={`own-opening-${opening}`} kind="signAction" payload={payload('BTC', '0.01')} onReject={() => {}} />);
        fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

        await waitFor(() => expect(resolveApproval).toHaveBeenCalledOnce());
        expect(screen.queryByTestId('approval-dispenser-notice')).toBeNull();
        expect(getDispensersForAddress).toHaveBeenCalledTimes(2);
    });

    it('derives a no-fee website warning when the real price store answers later', async () => {
        let releasePrice;
        const priceReady = new Promise((resolve) => { releasePrice = resolve; });
        const now = Date.parse('2026-12-26T12:00:00Z');
        const fetchPrice = vi.fn(async () => {
            await priceReady;
            return {
                ok: true,
                json: async () => ({
                    data: [{
                        coin_pair: 'BTC/USD',
                        price: '70000',
                        block_timestamp: Math.floor(now / 1000) - 60,
                    }],
                }),
            };
        });
        configureFiatRateSource({
            now: () => now,
            explorerUrlByCoin: { bitcoin: 'https://explorer.test' },
            fetch: fetchPrice,
        });
        vi.spyOn(window, 'close').mockImplementation(() => {});
        const fiat = {
            ...OPEN_TOKEN,
            get_tick: null,
            get_coin: 'BTC',
            get_amount: null,
            fiat_code: 'USD',
            fiat_amount: '0.2',
        };
        const getDispensersForAddress = vi.fn().mockResolvedValue({ data: [fiat], total: 1 });
        const resolveApproval = install({ getDispensersForAddress, detail: fiat });
        render(<SignApproval id="late-price" kind="signAction" payload={payload('BTC', '0.000001')} onReject={() => {}} />);
        expect(await screen.findByText(/This pays dispenser #81/)).toBeInTheDocument();
        expect(screen.queryByText(/below the 0\.2 USD needed for one fill/i)).toBeNull();
        expect(getDispensersForAddress).toHaveBeenCalledOnce();

        await act(async () => { releasePrice(); });
        expect(await screen.findByText(/worth about 0\.07 USD, below the 0\.2 USD needed for one fill/i))
            .toBeInTheDocument();
        expect(fetchPrice).toHaveBeenCalledOnce();
        expect(getDispensersForAddress).toHaveBeenCalledOnce();
        getDispensersForAddress.mockRejectedValue(new Error('offline'));
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

        await waitFor(() => expect(resolveApproval).toHaveBeenCalledOnce());
        expect(screen.getByText(/below the 0\.2 USD needed for one fill/i)).toBeInTheDocument();
        expect(screen.queryByTestId('approval-dispenser-changed')).toBeNull();
    });
});
