// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { base58check } from '@scure/base';
import { sha256 } from '@noble/hashes/sha2';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    act, cleanup, fireEvent, render, screen, waitFor, within,
} from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import {
    BALANCE_RETRY_DELAYS_MS,
    BALANCE_RETRY_INTERVAL_MS,
    LargeMultiSend,
    LargeMultiSendResumeBanner,
} from '../../../packages/core/src/shared/routes/LargeMultiSend.jsx';
import { LargeMultiSendJobPanel } from '../../../packages/core/src/shared/routes/LargeMultiSendJobPanel.jsx';

const CHAIN = 'bitcoin-mainnet';
const FROM = '1QLbz7JHiBTspS962RLKV8GndWFwi5j6Qr';
const ALICE = '1FWDonkMbC6hL64JiysuggHnUAw2CKWszs';
const BOB = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const require = createRequire(import.meta.url);
const bitcoin = require('bitcoinjs-lib');
const base58 = base58check(sha256);
const polling = vi.hoisted(() => ({ callback: null }));

vi.mock('../../../packages/core/src/shared/utils/visibleInterval.js', () => ({
    startVisibleInterval: (callback) => {
        polling.callback = callback;
        return () => {
            if (polling.callback === callback) polling.callback = null;
        };
    },
}));

function launchAddress(chainId, index) {
    const hash = createHash('sha256').update(`airdrop-recipient-${index}`).digest().subarray(0, 20);
    if (chainId === 'bitcoin-mainnet') return bitcoin.address.toBech32(hash, 0, 'bc');
    if (chainId === 'litecoin-mainnet') return bitcoin.address.toBech32(hash, 0, 'ltc');
    return base58.encode(new Uint8Array([30, ...hash]));
}

function launchCsv(chainId, amount) {
    return Array.from({ length: 16_343 }, (_, index) => (
        `${launchAddress(chainId, index)},${amount}`
    )).join('\n');
}

function deferred() {
    let resolve;
    const promise = new Promise((resolvePromise) => { resolve = resolvePromise; });
    return { promise, resolve };
}

function host({
    jobs = [],
    statuses = {},
    startStatus = null,
    estimate = { transactions: 3, fee: 1_000, coinNeeded: 2_000 },
} = {}) {
    const messaging = {
        largeMultiSendList: vi.fn().mockResolvedValue({ jobs }),
        largeMultiSendEstimate: vi.fn().mockResolvedValue(estimate),
        largeMultiSendStart: vi.fn().mockResolvedValue({ jobId: 'job-new' }),
        largeMultiSendStatus: vi.fn().mockImplementation(({ jobId }) => Promise.resolve(
            jobId === 'job-new' ? startStatus : statuses[jobId],
        )),
        largeMultiSendResume: vi.fn().mockResolvedValue({ jobId: 'job-old' }),
        estimateFee: vi.fn().mockResolvedValue({
            low: { rate: 1 }, normal: { rate: 1 }, fast: { rate: 1 },
        }),
        getSettings: vi.fn().mockResolvedValue({}),
    };
    return messaging;
}

function mount(messaging, {
    balances = { BTC: '10' },
    chainId = CHAIN,
    from = FROM,
    nativeTick = 'BTC',
    onBack = () => {},
} = {}) {
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <LargeMultiSend
                walletId="wallet-a"
                chainId={chainId}
                from={from}
                balances={balances}
                divisibilityByTick={{ [nativeTick]: 8, XCHAIN: 8 }}
                nativeTick={nativeTick}
                onBack={onBack}
            />
        </MessagingProvider>,
    );
}

async function chooseCsv(text, name = 'recipients.csv') {
    const input = await screen.findByLabelText('Large send CSV file');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
        target: { files: [new File([text], name, { type: 'text/csv' })] },
    });
}

async function uploadCsv(text, name = 'recipients.csv') {
    await chooseCsv(text, name);
    await screen.findByTestId('confirm-sentence');
}

afterEach(() => {
    cleanup();
    polling.callback = null;
    vi.restoreAllMocks();
});

describe('LargeMultiSend upload and review', () => {
    it('picks the token for a two-column file, reports invalid rows, and merges duplicates', async () => {
        mount(host());

        expect(await screen.findByText('Token for a two-column file')).toBeInTheDocument();
        expect(screen.getByText('Available: 10 BTC')).toBeInTheDocument();

        await uploadCsv([
            `${ALICE},1`,
            `${ALICE},2`,
            'not-an-address,3',
        ].join('\n'));

        expect(screen.getByText('Line 3: This isn’t a valid address')).toBeInTheDocument();
        expect(screen.getByText('1 line in your file can’t be paid')).toBeInTheDocument();
        expect(screen.getByText('1 person is listed more than once')).toBeInTheDocument();
        expect(screen.getByText('Send 3 BTC to 1 person')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Merge Duplicates' }));

        expect(screen.queryByText('1 person is listed more than once')).not.toBeInTheDocument();
        expect(screen.getByText('Send 3 BTC to 1 person')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Merge Duplicates' })).not.toBeInTheDocument();
    });

    it('blocks Continue when a token total exceeds its balance', async () => {
        mount(host(), { balances: { BTC: '1' } });
        await uploadCsv(`${ALICE},2`);

        expect(screen.getByText(
            'Not enough BTC for this send and its fees. Needed: 2.00002 BTC. Available: 1 BTC.',
        )).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('counts only the people and totals whose token balance can pay them', async () => {
        mount(host(), { balances: { BTC: '10', XCHAIN: '1' } });
        await uploadCsv(`${ALICE},XCHAIN,2\n${BOB},BTC,3`);

        expect(screen.getByText('Not enough XCHAIN. Needed: 2 XCHAIN. Available: 1 XCHAIN.'))
            .toBeInTheDocument();
        expect(await screen.findByText('Send 3 BTC to 1 person')).toBeInTheDocument();
        fireEvent.click(screen.getByText('View people'));
        const list = screen.getByRole('list', { name: 'People' });
        expect(within(list).getAllByRole('listitem')).toHaveLength(1);
        expect(within(list).getByLabelText(BOB)).toBeInTheDocument();
        expect(within(list).queryByLabelText(ALICE)).not.toBeInTheDocument();
    });

    it.each([
        ['covers the fee but not the coin the job locks up', '0.00001999', false],
        ['covers all the coin the job needs', '0.00002', true],
    ])('shows the fee and gates Continue when the balance %s', async (_name, balance, enabled) => {
        const messaging = host();
        mount(messaging, { balances: { XCHAIN: '10', BTC: balance } });
        await uploadCsv(`${ALICE},2`);

        expect(await screen.findByText('0.00001')).toBeInTheDocument();
        const button = screen.getByRole('button', { name: 'Continue' });
        expect(button).toBeEnabled();
        fireEvent.click(button);
        if (enabled) expect(await screen.findByRole('dialog')).toBeInTheDocument();
        else expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('keeps Continue disabled when the estimate does not say how much coin is needed', async () => {
        mount(host({ estimate: { transactions: 3, fee: 1_000 } }), {
            balances: { XCHAIN: '10', BTC: '10' },
        });
        await uploadCsv(`${ALICE},2`);

        expect(await screen.findByText('0.00001')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
        expect(screen.getByText('The estimate couldn’t be loaded. Try again.'))
            .toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByText('The estimate is still loading. Wait for it before continuing.'))
            .toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it.each([
        ['unfinished', 'running', 'You already have an unfinished Large Send with this list. Open it instead, so nobody is paid twice.', 'Paused at group 1 of 1. Tap Resume to continue.'],
        ['stopped', 'stopped', 'Check in a block explorer who has been paid before you pay anyone else.', /didn’t pass the wallet’s safety check/],
    ])('warns about the same %s list from another sending address and opens it', async (_name, state, words, opened) => {
        const comparisonId = 'a'.repeat(64);
        const stopped = {
            state,
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: state === 'stopped' ? state : 'planned', txids: [] }],
            stoppedReason: state === 'stopped' ? 'LARGE_MULTI_SEND_ACTION_MISMATCH' : null,
        };
        const messaging = host({
            jobs: [{
                jobId: 'job-from-another-address',
                from: BOB,
                listComparisonIds: [comparisonId],
                ...stopped,
            }],
            statuses: { 'job-from-another-address': stopped },
            estimate: {
                transactions: 1,
                fee: 1_000,
                coinNeeded: 2_000,
                listComparisonIds: [comparisonId],
            },
        });
        mount(messaging, { from: FROM });

        await uploadCsv(`${ALICE},1`);

        expect(await screen.findByText(words)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
        fireEvent.click(screen.getByRole('button', { name: 'Open Job' }));

        expect(await screen.findByText(opened)).toBeInTheDocument();
        expect(messaging.largeMultiSendStatus).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            jobId: 'job-from-another-address',
        });
    });

    it.each([
        ['paused', false, 'Paused. Tap Resume to check the 6 payments.'],
        ['running', true, 'Nothing more for you to do while we wait for the network to record the 6 payments.'],
    ])('names the check, not an unfinished send, for a loaded list whose %s job is all confirmed', async (_name, running, words) => {
        const comparisonId = 'a'.repeat(64);
        const old = {
            state: 'running',
            running,
            batchIndex: 1,
            batchCount: 2,
            chainId: CHAIN,
            batches: [0, 1].map((index) => ({
                index, state: 'confirmed', mined: true, rowCount: 3, txids: [`send-${index}`],
            })),
        };
        mount(host({
            jobs: [{ jobId: 'job-old', listComparisonIds: [comparisonId], ...old }],
            statuses: { 'job-old': old },
            estimate: { transactions: 1, fee: 1_000, coinNeeded: 2_000, listComparisonIds: [comparisonId] },
        }));
        await uploadCsv(`${ALICE},1`);

        expect(await screen.findByText(words)).toBeInTheDocument();
        expect(screen.getByText('Large Send Waiting')).toBeInTheDocument();
        expect(screen.getByText(/^Its recipients may already be paid\. .*don’t send to them again unless/)).toBeInTheDocument();
        expect(screen.queryByText(/unfinished/i)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Open Job' }));
        expect((await screen.findAllByText('Confirmed'))).toHaveLength(2);
        expect(screen.getByText(words)).toBeInTheDocument();
    });

    it('counts distinct people, shows payable token totals, and pluralizes one transaction', async () => {
        mount(host({ estimate: { transactions: 1, fee: 1_000, coinNeeded: 2_000 } }), {
            balances: { BTC: '100', XCHAIN: '100' },
        });
        await uploadCsv([
            `${ALICE},XCHAIN,1`,
            `${ALICE},XCHAIN,2`,
            `${ALICE},BTC,3`,
            `${BOB},XCHAIN,4`,
        ].join('\n'));

        expect(await screen.findByText('Send 2 tokens to 2 people')).toBeInTheDocument();
        const facts = screen.getByTestId('confirm-facts');
        expect(within(facts).getByText('Transaction').nextElementSibling).toHaveTextContent('1');
        expect(within(facts).getByText('XCHAIN').nextElementSibling).toHaveTextContent('7');
        expect(within(facts).getByText('BTC').nextElementSibling).toHaveTextContent('3');

        fireEvent.click(screen.getByRole('button', { name: 'Merge Duplicates' }));
        expect(screen.getByText('Send 2 tokens to 2 people')).toBeInTheDocument();
        await screen.findByText('Transaction');
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(within(await screen.findByRole('dialog')).getByText('Send 2 tokens to 2 people?')).toBeInTheDocument();
        fireEvent.click(screen.getByText('View people'));
        const list = screen.getByRole('list', { name: 'People' });
        expect(within(list).getAllByRole('listitem')).toHaveLength(2);
        expect(within(list).getByText('3 XCHAIN')).toBeInTheDocument();
        expect(within(list).getByText('3 BTC')).toBeInTheDocument();
    });

    it('lists only the first ten mistakes, reports the remainder, and blocks an enabled Continue', async () => {
        const bad = Array.from({ length: 35 }, (_, index) => `not-an-address-${index},1`);
        mount(host());
        await uploadCsv([`${ALICE},1`, `${ALICE},2`, ...bad].join('\n'));

        expect(screen.getByText('35 lines in your file can’t be paid')).toBeInTheDocument();
        expect(screen.getByText('Line 12: This isn’t a valid address')).toBeInTheDocument();
        expect(screen.getByText('and 25 more')).toBeInTheDocument();
        expect(screen.queryByText('Line 13: This isn’t a valid address')).not.toBeInTheDocument();
        expect(screen.getByText('1 person is listed more than once')).toBeInTheDocument();
        const continueButton = screen.getByRole('button', { name: 'Continue' });
        expect(continueButton).toBeEnabled();
        fireEvent.click(continueButton);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('answers Continue while the estimate loads and opens confirm only after it settles', async () => {
        const pending = deferred();
        const messaging = host();
        messaging.largeMultiSendEstimate.mockReturnValue(pending.promise);
        mount(messaging);
        await uploadCsv(`${ALICE},1`);

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.getByText('The estimate is still loading. Wait for it before continuing.'))
            .toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        pending.resolve({ transactions: 1, fee: 1_000, coinNeeded: 2_000 });
        await screen.findByText('Transaction');
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(await screen.findByRole('dialog')).toBeInTheDocument();
    });

    it('reports a failed estimate truthfully and retries it on the next Continue', async () => {
        const messaging = host();
        messaging.largeMultiSendEstimate
            .mockRejectedValueOnce(new Error('estimate unavailable'))
            .mockResolvedValueOnce({ transactions: 1, fee: 1_000, coinNeeded: 2_000 });
        mount(messaging);
        await uploadCsv(`${ALICE},1`);
        await waitFor(() => expect(messaging.largeMultiSendEstimate).toHaveBeenCalledOnce());

        expect(screen.getByText('The estimate couldn’t be loaded. Try again.')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        await waitFor(() => expect(messaging.largeMultiSendEstimate).toHaveBeenCalledTimes(2));

        await screen.findByText('Transaction');
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(await screen.findByRole('dialog')).toBeInTheDocument();
    });

    it('filters and pages 20,000 grouped people without rendering more than 100', async () => {
        const addresses = Array.from({ length: 20_000 }, (_, index) => launchAddress(CHAIN, index + 40_000));
        mount(host({ estimate: { transactions: 20, fee: 10_000, coinNeeded: 20_000 } }), {
            balances: { BTC: '50000000' },
        });
        await uploadCsv(addresses.map((address) => `${address},1000`).join('\n'));

        expect(await screen.findByText('Send 20,000,000 BTC to 20,000 people')).toBeInTheDocument();
        fireEvent.click(screen.getByText('View people'));
        expect(screen.getByRole('heading', { level: 1, name: 'People' })).toBeInTheDocument();
        let list = screen.getByRole('list', { name: 'People' });
        expect(within(list).getAllByRole('listitem')).toHaveLength(100);
        expect(within(list).getAllByText('1,000')).toHaveLength(100);
        expect(screen.queryByText(/^Line /)).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Next' }));
        list = screen.getByRole('list', { name: 'People' });
        expect(within(list).getAllByRole('listitem')).toHaveLength(100);
        expect(within(list).getByLabelText(addresses[100])).toBeInTheDocument();

        expect(screen.queryByLabelText('Look up a person')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Filter people' }));
        fireEvent.change(screen.getByLabelText('Look up a person'), { target: { value: addresses.at(-1) } });
        list = screen.getByRole('list', { name: 'People' });
        expect(within(list).getAllByRole('listitem')).toHaveLength(1);
        expect(within(list).getByLabelText(addresses.at(-1))).toBeInTheDocument();
        expect(screen.queryByText('Valid rows')).not.toBeInTheDocument();
        expect(screen.queryByText('Invalid rows')).not.toBeInTheDocument();
        expect(screen.queryByText('Duplicate groups')).not.toBeInTheDocument();
    }, 20_000);

    it('shows short file reasons with physical line numbers', async () => {
        const wrongNetwork = launchAddress('dogecoin-mainnet', 91_000);
        mount(host());
        await uploadCsv([
            'address,token,amount',
            `${ALICE},BTC,1`,
            'not-an-address,BTC,1',
            `${ALICE},BTC,`,
            `${ALICE},BTC,nope`,
            `${wrongNetwork},BTC,1`,
            `${ALICE}`,
            `${ALICE},UNKNOWN,1`,
        ].join('\n'));

        expect(screen.getByText('Line 3: This isn’t a valid address')).toBeInTheDocument();
        expect(screen.getByText('Line 4: The amount is missing')).toBeInTheDocument();
        expect(screen.getByText('Line 5: The amount isn’t a valid number')).toBeInTheDocument();
        expect(screen.getByText('Line 6: This address is for another network')).toBeInTheDocument();
        expect(screen.getByText('Line 7: Use two or three values on each line')).toBeInTheDocument();
        expect(screen.getByText('Line 8: The decimal places for UNKNOWN aren’t available'))
            .toBeInTheDocument();
    });

    it('names people repeated on three lines without assuming two entries', async () => {
        mount(host());
        await uploadCsv(`${ALICE},1\n${ALICE},2\n${ALICE},3`);

        expect(screen.getByText('1 person is listed more than once')).toBeInTheDocument();
        expect(screen.getByText('Merge to pay each of them once, with the amounts added up.'))
            .toBeInTheDocument();
    });

    it('does not offer the people page when nobody can be paid', async () => {
        mount(host());
        await chooseCsv('not-an-address,1');

        expect(await screen.findByText('Nothing can be sent yet')).toBeInTheDocument();
        expect(screen.queryByText('View people')).not.toBeInTheDocument();
    });

    it('shows the notice about payment lists in the review, before anything is sent', async () => {
        const messaging = host();
        mount(messaging);
        await uploadCsv(`${ALICE},1`);

        expect(screen.getByTestId('large-send-device-notice')).toHaveTextContent(
            "Finish this list on the device where you started it. Another device doesn’t know who has been paid already.",
        );
        expect(messaging.largeMultiSendStart).not.toHaveBeenCalled();
    });

    it('focuses and reveals the refusal after Continue', async () => {
        const original = Element.prototype.scrollIntoView;
        const scrollIntoView = vi.fn();
        Element.prototype.scrollIntoView = scrollIntoView;
        try {
            mount(host());
            await uploadCsv(`${ALICE},1\nnot-an-address,1`);

            fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
            const refusal = screen.getByTestId('large-send-refusal');
            await waitFor(() => expect(refusal).toHaveFocus());
            expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
        } finally {
            Element.prototype.scrollIntoView = original;
        }
    });

    it('returns to the chosen file, reuses it, and rereads the same corrected file', async () => {
        const onBack = vi.fn();
        mount(host(), { onBack });
        await uploadCsv(`${ALICE},1\nnot-an-address,1`, 'kept.csv');

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(await screen.findByText('Choose a CSV File')).toBeInTheDocument();
        expect(screen.getByDisplayValue('kept.csv')).toBeInTheDocument();
        expect(onBack).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(await screen.findByText('Line 2: This isn’t a valid address')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        await chooseCsv(`${ALICE},1\n${BOB},1`, 'kept.csv');
        expect(await screen.findByText('Send 2 BTC to 2 people')).toBeInTheDocument();
        expect(screen.queryByText('Line 2: This isn’t a valid address')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(onBack).toHaveBeenCalledOnce();
    });
});

describe('LargeMultiSend network picker', () => {
    const DOGE_FROM = launchAddress('dogecoin-mainnet', 30_000);
    const REGTEST_FROM = bitcoin.address.toBech32(
        createHash('sha256').update('regtest-source').digest().subarray(0, 20), 0, 'bcrt',
    );
    const DOGE_ALICE = launchAddress('dogecoin-mainnet', 1);

    function walletHost(settings) {
        const messaging = host();
        messaging.getAddressesByChain = vi.fn().mockResolvedValue({
            'bitcoin-regtest': [{ address: REGTEST_FROM }],
            'bitcoin-mainnet': [{ address: FROM }],
            'dogecoin-mainnet': [{ address: DOGE_FROM }],
        });
        messaging.getSettings = vi.fn().mockResolvedValue(settings);
        messaging.getAddressBalances = vi.fn().mockImplementation((chainId) => Promise.resolve({
            native: {
                tick: chainId.startsWith('dogecoin') ? 'DOGE' : 'BTC',
                divisibility: 8,
                quantity: '1000000000',
            },
            tokens: [],
            unavailable: [],
        }));
        render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSend walletId="wallet-a" onBack={() => {}} />
            </MessagingProvider>,
        );
        return messaging;
    }

    async function pickNetwork(name) {
        const trigger = await screen.findByRole('button', { name: /^Network: / });
        await waitFor(() => expect(trigger).toBeEnabled());
        fireEvent.click(trigger);
        const list = screen.getByRole('dialog', { name: 'Network' });
        fireEvent.click(within(list).getByRole('button', { name: `Select ${name}` }));
    }

    async function confirmStart() {
        await screen.findByText('Transactions');
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        const dialog = await screen.findByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm Send' }));
    }

    it('defaults to a chain on the active network, not the first chain listed', async () => {
        const messaging = walletHost({ activeNetwork: 'mainnet' });

        await waitFor(() => expect(messaging.getAddressBalances)
            .toHaveBeenCalledWith('bitcoin-mainnet', FROM));
        expect(messaging.getAddressBalances).not.toHaveBeenCalledWith('bitcoin-regtest', REGTEST_FROM);
        expect(await screen.findByText('Available: 10 BTC')).toBeInTheDocument();
    });

    it('opens on the last-used chain of the active network', async () => {
        const messaging = walletHost({
            activeNetwork: 'mainnet',
            lastUsedChain: { mainnet: 'dogecoin-mainnet' },
        });

        await waitFor(() => expect(messaging.getAddressBalances)
            .toHaveBeenCalledWith('dogecoin-mainnet', DOGE_FROM));
        expect(await screen.findByText('Available: 10 DOGE')).toBeInTheDocument();
    });

    describe('with several addresses on one chain', () => {
        const ADDRESSES = [
            { id: 'hd-0', address: FROM, source: 'hd', derivationPath: "m/44'/0'/0'/0/0" },
            { id: 'hd-1', address: BOB, source: 'hd', derivationPath: "m/44'/0'/0'/0/1" },
            { id: 'imported', address: ALICE, accountId: null, source: 'imported-wif', derivationPath: null },
        ];

        function severalHost(getActiveAddresses) {
            const messaging = host();
            messaging.getAddressesByChain = vi.fn().mockResolvedValue({ [CHAIN]: ADDRESSES });
            messaging.getActiveAddresses = getActiveAddresses;
            messaging.getSettings = vi.fn().mockResolvedValue({ activeNetwork: 'mainnet' });
            messaging.getAddressBalances = vi.fn().mockImplementation((_chainId, address) => Promise.resolve({
                native: { tick: 'BTC', divisibility: 8, quantity: address === ALICE ? '1296316' : '0' },
                tokens: address === ALICE ? [{ tick: 'XCHAIN', divisibility: 8, quantity: '3999999995000000' }] : [],
                unavailable: [],
            }));
            render(
                <MessagingProvider shell="web" messaging={messaging}>
                    <LargeMultiSend walletId="wallet-a" accountId="account-a" onBack={() => {}} />
                </MessagingProvider>,
            );
            return messaging;
        }

        it('reads balances from and sends from the active imported address', async () => {
            const messaging = severalHost(vi.fn().mockResolvedValue({ [CHAIN]: { id: 'imported', address: ALICE } }));

            await uploadCsv(`address,token,amount\n${launchAddress(CHAIN, 1)},XCHAIN,5`);
            await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled());
            await confirmStart();

            await waitFor(() => expect(messaging.largeMultiSendStart).toHaveBeenCalledTimes(1));
            expect(messaging.largeMultiSendStart.mock.calls[0][0].from).toBe(ALICE);
            expect(messaging.getActiveAddresses).toHaveBeenCalledWith('wallet-a', 'account-a');
            expect(messaging.getAddressBalances.mock.calls.every(([, address]) => address === ALICE)).toBe(true);
        });

        it('stops instead of opening on another address when the active one cannot be read', async () => {
            const messaging = severalHost(vi.fn().mockRejectedValue(new Error('unreadable')));

            expect(await screen.findByText('Couldn’t load the sending address and balances. Try again.')).toBeInTheDocument();
            expect(messaging.getAddressBalances).not.toHaveBeenCalled();
        });
    });

    it('sends from the DOGE address when Dogecoin is chosen', async () => {
        const messaging = walletHost({ activeNetwork: 'mainnet' });
        await screen.findByText('Available: 10 BTC');

        await pickNetwork('Dogecoin');
        expect(await screen.findByText('Available: 10 DOGE')).toBeInTheDocument();
        await uploadCsv(`${DOGE_ALICE},1`);

        await waitFor(() => expect(messaging.largeMultiSendEstimate).toHaveBeenCalled());
        expect(messaging.largeMultiSendEstimate).toHaveBeenLastCalledWith(expect.objectContaining({
            chainId: 'dogecoin-mainnet',
            from: DOGE_FROM,
            rows: [{ address: DOGE_ALICE, tick: 'DOGE', amount: '1' }],
        }));
        await confirmStart();
        await waitFor(() => expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce());
        expect(messaging.largeMultiSendStart).toHaveBeenCalledWith(expect.objectContaining({
            chainId: 'dogecoin-mainnet',
            from: DOGE_FROM,
        }));
    });

    it('sends from the BTC address when Bitcoin is chosen', async () => {
        const messaging = walletHost({
            activeNetwork: 'mainnet',
            lastUsedChain: { mainnet: 'dogecoin-mainnet' },
        });
        await screen.findByText('Available: 10 DOGE');

        await pickNetwork('Bitcoin');
        expect(await screen.findByText('Available: 10 BTC')).toBeInTheDocument();
        await uploadCsv(`${ALICE},1`);

        await waitFor(() => expect(messaging.largeMultiSendEstimate).toHaveBeenCalled());
        expect(messaging.largeMultiSendEstimate).toHaveBeenLastCalledWith(expect.objectContaining({
            chainId: 'bitcoin-mainnet',
            from: FROM,
            rows: [{ address: ALICE, tick: 'BTC', amount: '1' }],
        }));
        await confirmStart();
        await waitFor(() => expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce());
        expect(messaging.largeMultiSendStart).toHaveBeenCalledWith(expect.objectContaining({
            chainId: 'bitcoin-mainnet',
            from: FROM,
        }));
    });

    it.each([
        ['the new chain has no live quote', null, '1'],
        ['the new chain quotes its own rate', { normal: { rate: 7 } }, '7'],
    ])('drops the Dogecoin fee rate after switching to Bitcoin when %s', async (_name, btcQuote, shown) => {
        const messaging = walletHost({
            activeNetwork: 'mainnet',
            lastUsedChain: { mainnet: 'dogecoin-mainnet' },
        });
        messaging.estimateFee = vi.fn().mockImplementation(async ({ chainId }) => (
            chainId === 'dogecoin-mainnet' ? { normal: { rate: 1_230 } } : btcQuote
        ));
        await screen.findByText('Available: 10 DOGE');
        await waitFor(() => expect(messaging.estimateFee)
            .toHaveBeenCalledWith({ chainId: 'dogecoin-mainnet' }));

        await pickNetwork('Bitcoin');
        await screen.findByText('Available: 10 BTC');
        await waitFor(() => expect(messaging.estimateFee)
            .toHaveBeenCalledWith({ chainId: 'bitcoin-mainnet' }));
        await uploadCsv(`${ALICE},1`);

        await waitFor(() => expect(messaging.largeMultiSendEstimate).toHaveBeenLastCalledWith(
            expect.objectContaining({ chainId: 'bitcoin-mainnet', feeRate: Number(shown) }),
        ));
    });

    it('accepts a Large Send CSV larger than the 2 MB default drop limit', async () => {
        walletHost({ activeNetwork: 'mainnet' });
        await screen.findByText('Available: 10 BTC');
        const text = `${ALICE},1\n${' '.repeat(3 * 1024 * 1024)}\n${BOB},2\n`;

        await uploadCsv(text);

        expect(screen.queryByText(/File is too large/)).not.toBeInTheDocument();
        expect(screen.getByText('Send 3 BTC to 2 people')).toBeInTheDocument();
    });

    it('discards an older list when a newer file cannot be read', async () => {
        walletHost({ activeNetwork: 'mainnet' });
        await screen.findByText('Available: 10 BTC');
        await uploadCsv(`${ALICE},1`, 'old.csv');
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        expect(screen.getByRole('textbox', { name: 'Choose a CSV File' })).toHaveValue('old.csv');

        const reader = vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function failRead() {
            Object.defineProperty(this, 'error', {
                configurable: true,
                value: new Error('unreadable'),
            });
            this.onerror?.({ target: this });
        });
        fireEvent.change(screen.getByLabelText('Large send CSV file'), {
            target: { files: [new File([`${BOB},2`], 'new.csv', { type: 'text/csv' })] },
        });

        await waitFor(() => expect(screen.getByText(/choose a file again/i)).toBeInTheDocument());
        expect(screen.queryByRole('textbox', { name: 'Choose a CSV File' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument();
        reader.mockRestore();
    });
});

describe('LargeMultiSend unavailable balances', () => {
    function mountSdkBalances(getAddressBalances, {
        chainId = CHAIN,
        from = FROM,
        tokenOptions = null,
    } = {}) {
        const messaging = host();
        messaging.getAddressBalances = getAddressBalances;
        render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSend
                    walletId="wallet-a"
                    chainId={chainId}
                    from={from}
                    tokenOptions={tokenOptions}
                    onBack={() => {}}
                />
            </MessagingProvider>,
        );
        return messaging;
    }

    async function uploadWithFakeTimers(text) {
        const reader = vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(function readImmediately() {
            Object.defineProperty(this, 'result', { configurable: true, value: text });
            this.onload?.({ target: this });
        });
        const input = screen.getByLabelText('Large send CSV file');
        expect(input).toBeEnabled();
        await act(async () => {
            fireEvent.change(input, {
                target: { files: [new File([text], 'recipients.csv', { type: 'text/csv' })] },
            });
            await Promise.resolve();
        });
        expect(screen.getByText('View people')).toBeInTheDocument();
        return reader;
    }

    function sdkAnswer(nativeTick, kind = 'both') {
        return {
            native: { tick: nativeTick, divisibility: 8, quantity: '1000000000' },
            tokens: kind === 'coin' || kind === 'neither' ? []
                : [{ tick: 'XCHAIN', divisibility: 8, quantity: '1000000000' }],
            unavailable: kind === 'coin' || kind === 'coin-with-token' ? ['tokens']
                : kind === 'tokens' ? ['native']
                    : kind === 'neither' ? ['native', 'tokens']
                        : [],
        };
    }

    async function advance(milliseconds) {
        await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
    }

    it('does not show a retry notice while the opening balance read is pending', async () => {
        const openingRead = deferred();
        const getAddressBalances = vi.fn().mockReturnValue(openingRead.promise);

        mountSdkBalances(getAddressBalances);

        expect(getAddressBalances).toHaveBeenCalledOnce();
        expect(screen.queryByText('Your balance did not load. The wallet is trying again.'))
            .not.toBeInTheDocument();

        openingRead.resolve(sdkAnswer('BTC'));
        expect(await screen.findByText('Available: 10 BTC')).toBeInTheDocument();
    });

    it.each([
        ['a rejected read', () => Promise.reject(new Error('unavailable'))],
        ['a read with one half missing', () => Promise.resolve(sdkAnswer('BTC', 'coin'))],
    ])('shows the retry notice after %s and removes it after a complete read', async (
        _name,
        firstRead,
    ) => {
        vi.useFakeTimers();
        try {
            const getAddressBalances = vi.fn()
                .mockImplementationOnce(firstRead)
                .mockResolvedValueOnce(sdkAnswer('BTC'));
            mountSdkBalances(getAddressBalances);
            await advance(0);

            expect(screen.getByText('Your balance did not load. The wallet is trying again.'))
                .toBeInTheDocument();

            await advance(BALANCE_RETRY_DELAYS_MS[0]);

            expect(screen.queryByText('Your balance did not load. The wallet is trying again.'))
                .not.toBeInTheDocument();
            expect(screen.getByText('Available: 10 BTC')).toBeInTheDocument();
        } finally {
            vi.useRealTimers();
        }
    });

    it('starts without a retry notice again after the sending address changes', async () => {
        const nextRead = deferred();
        const getAddressBalances = vi.fn()
            .mockResolvedValueOnce(sdkAnswer('BTC', 'coin'))
            .mockReturnValueOnce(nextRead.promise);
        const messaging = host();
        messaging.getAddressBalances = getAddressBalances;
        const view = render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSend walletId="wallet-a" chainId={CHAIN} from={FROM} onBack={() => {}} />
            </MessagingProvider>,
        );
        expect(await screen.findByText('Your balance did not load. The wallet is trying again.'))
            .toBeInTheDocument();

        view.rerender(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSend walletId="wallet-a" chainId={CHAIN} from={BOB} onBack={() => {}} />
            </MessagingProvider>,
        );
        await waitFor(() => expect(getAddressBalances).toHaveBeenLastCalledWith(CHAIN, BOB));

        expect(screen.queryByText('Your balance did not load. The wallet is trying again.'))
            .not.toBeInTheDocument();

        nextRead.resolve(sdkAnswer('BTC', 'tokens'));
        expect(await screen.findByText('Your balance did not load. The wallet is trying again.'))
            .toBeInTheDocument();
    });

    it.each([
        ['the coin half', 'tokens'],
        ['both halves', 'neither'],
    ])('keeps both inputs disabled and keeps retrying when %s never loads', async (
        _name,
        kind,
    ) => {
        vi.useFakeTimers();
        try {
            const getAddressBalances = vi.fn().mockResolvedValue(sdkAnswer('BTC', kind));
            mountSdkBalances(getAddressBalances);
            await advance(0);

            expect(screen.getByText('Your balance did not load. The wallet is trying again.'))
                .toBeInTheDocument();
            expect(screen.getByLabelText('Token for a two-column file')).toBeDisabled();
            expect(screen.getByLabelText('Large send CSV file')).toBeDisabled();
            expect(BALANCE_RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0)).toBeGreaterThan(60_000);

            await advance(64_999);
            expect(getAddressBalances).toHaveBeenCalledTimes(4);
            await advance(1);
            expect(getAddressBalances).toHaveBeenCalledTimes(5);
            await advance(BALANCE_RETRY_INTERVAL_MS);
            expect(getAddressBalances).toHaveBeenCalledTimes(6);
            cleanup();
            await advance(2 * BALANCE_RETRY_INTERVAL_MS);
            expect(getAddressBalances).toHaveBeenCalledTimes(6);
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('accepts the fifth coin-only answer at 65 seconds and never reads again', async () => {
        vi.useFakeTimers();
        try {
            const getAddressBalances = vi.fn().mockResolvedValue(sdkAnswer('BTC', 'coin'));
            mountSdkBalances(getAddressBalances);
            await advance(65_000);

            const notice = 'Your tokens did not load, so only BTC can be sent from here. '
                + 'Go back and open Large Send to try again.';
            expect(getAddressBalances).toHaveBeenCalledTimes(5);
            expect(screen.getByText(notice)).toBeInTheDocument();
            expect(screen.getByLabelText('Token for a two-column file')).toHaveValue('BTC');
            expect(screen.getByLabelText('Large send CSV file')).toBeEnabled();

            await advance(10 * BALANCE_RETRY_INTERVAL_MS);
            expect(getAddressBalances).toHaveBeenCalledTimes(5);

            await uploadWithFakeTimers(`${ALICE},1`);
            expect(screen.getByText(notice)).toBeInTheDocument();
            expect(getAddressBalances).toHaveBeenCalledTimes(5);
        } finally {
            vi.useRealTimers();
        }
    });

    it('marks an unloaded token invalid in a mixed file under a coin-only snapshot', async () => {
        vi.useFakeTimers();
        try {
            const messaging = mountSdkBalances(
                vi.fn().mockResolvedValue(sdkAnswer('BTC', 'coin')),
            );
            await advance(65_000);

            await uploadWithFakeTimers(`${ALICE},BTC,1\n${BOB},XCHAIN,1`);

            expect(screen.getByText('Send 1 BTC to 1 person')).toBeInTheDocument();
            expect(screen.getByText('1 line in your file can’t be paid')).toBeInTheDocument();
            expect(screen.getByText('Line 2: The decimal places for XCHAIN aren’t available')).toBeInTheDocument();
            expect(messaging.largeMultiSendEstimate).toHaveBeenCalledWith(expect.objectContaining({
                rows: [{ address: ALICE, tick: 'BTC', amount: '1' }],
            }));
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps usable tokens from the fifth answer and describes the partial token list', async () => {
        vi.useFakeTimers();
        try {
            const getAddressBalances = vi.fn()
                .mockResolvedValue(sdkAnswer('BTC', 'coin-with-token'));
            mountSdkBalances(getAddressBalances);
            await advance(65_000);

            expect(screen.getByText(
                'Some tokens did not load, so only BTC and the tokens shown can be sent from here. '
                + 'Go back and open Large Send to try again.',
            )).toBeInTheDocument();
            fireEvent.click(screen.getByLabelText('Token for a two-column file'));
            expect(screen.getByRole('option', { name: /XCHAIN.*Available: 10 XCHAIN/ }))
                .toBeInTheDocument();
            expect(getAddressBalances).toHaveBeenCalledTimes(5);
        } finally {
            vi.useRealTimers();
        }
    });

    it('accepts a complete token answer on the third read without waiting 65 seconds', async () => {
        vi.useFakeTimers();
        try {
            const getAddressBalances = vi.fn()
                .mockResolvedValueOnce(sdkAnswer('BTC', 'coin'))
                .mockResolvedValueOnce(sdkAnswer('BTC', 'coin'))
                .mockResolvedValueOnce(sdkAnswer('BTC'));
            mountSdkBalances(getAddressBalances);
            await advance(15_000);

            expect(getAddressBalances).toHaveBeenCalledTimes(3);
            fireEvent.click(screen.getByLabelText('Token for a two-column file'));
            expect(screen.getByRole('option', { name: /XCHAIN.*Available: 10 XCHAIN/ }))
                .toBeInTheDocument();
            expect(screen.queryByText(/Go back and open Large Send/)).not.toBeInTheDocument();
            await advance(10 * BALANCE_RETRY_INTERVAL_MS);
            expect(getAddressBalances).toHaveBeenCalledTimes(3);
        } finally {
            vi.useRealTimers();
        }
    });

    const PARTIAL_KINDS = ['coin', 'tokens', 'neither', 'rejected'];
    const PARTIAL_ORDERS = Array.from({ length: 64 }, (_, value) => [
        PARTIAL_KINDS[Math.floor(value / 16) % 4],
        PARTIAL_KINDS[Math.floor(value / 4) % 4],
        PARTIAL_KINDS[value % 4],
    ]);
    const CHAINS = [
        ['bitcoin-mainnet', 'BTC'],
        ['litecoin-mainnet', 'LTC'],
        ['dogecoin-mainnet', 'DOGE'],
    ];

    it.each(CHAINS.flatMap(([chainId, nativeTick]) => PARTIAL_ORDERS.map((order) => [
        chainId, nativeTick, order,
    ])))('publishes one fixed %s (%s) snapshot after partial order %j', async (
        chainId,
        nativeTick,
        order,
    ) => {
        vi.useFakeTimers();
        try {
            const getAddressBalances = vi.fn();
            for (const kind of order) {
                if (kind === 'rejected') getAddressBalances.mockRejectedValueOnce(new Error('unavailable'));
                else getAddressBalances.mockResolvedValueOnce(sdkAnswer(nativeTick, kind));
            }
            getAddressBalances.mockResolvedValueOnce(sdkAnswer(nativeTick));
            const from = launchAddress(chainId, 30_000);
            const recipient = launchAddress(chainId, 1);
            const messaging = mountSdkBalances(getAddressBalances, { chainId, from });
            await advance(0);
            const tokenPicker = screen.getByLabelText('Token for a two-column file');
            const fileInput = screen.getByLabelText('Large send CSV file');
            for (let replyIndex = 0; replyIndex < order.length; replyIndex += 1) {
                expect(tokenPicker).toBeDisabled();
                expect(fileInput).toBeDisabled();
                expect(tokenPicker).toHaveValue('');
                await advance(BALANCE_RETRY_DELAYS_MS[replyIndex]);
            }
            expect(tokenPicker).toBeEnabled();
            expect(fileInput).toBeEnabled();
            expect(tokenPicker).toHaveValue(nativeTick);
            await uploadWithFakeTimers(`${recipient},2`);
            await act(async () => {
                await Promise.resolve();
                await Promise.resolve();
            });
            const continueButton = screen.getByRole('button', { name: 'Continue' });
            expect(continueButton).toBeEnabled();
            fireEvent.click(continueButton);
            const dialog = screen.getByRole('dialog');
            fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm Send' }));
            await act(async () => { await Promise.resolve(); });

            expect(messaging.largeMultiSendStart).toHaveBeenCalledWith(expect.objectContaining({
                chainId,
                from,
                rows: [{ address: recipient, tick: nativeTick, amount: '2' }],
            }));
        } finally {
            vi.useRealTimers();
        }
    });

    it('reads once after loading, parses once, preserves a merge, and keeps every recipient', async () => {
        vi.useFakeTimers();
        try {
            const getAddressBalances = vi.fn()
                .mockResolvedValueOnce(sdkAnswer('BTC'))
                .mockResolvedValue(sdkAnswer('BTC', 'tokens'));
            mountSdkBalances(getAddressBalances);
            await advance(0);
            const reader = await uploadWithFakeTimers([
                `${ALICE},BTC,1`,
                `${ALICE},BTC,2`,
                `${BOB},XCHAIN,1`,
            ].join('\n'));
            fireEvent.click(screen.getByRole('button', { name: 'Merge Duplicates' }));
            expect(screen.getByText('Send 2 tokens to 2 people')).toBeInTheDocument();

            await advance(10 * BALANCE_RETRY_INTERVAL_MS);

            expect(getAddressBalances).toHaveBeenCalledOnce();
            expect(reader).toHaveBeenCalledOnce();
            fireEvent.click(screen.getByText('View people'));
            expect(screen.getByLabelText(ALICE)).toBeInTheDocument();
            expect(screen.getByLabelText(BOB)).toBeInTheDocument();
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps the network picker usable and drops a late answer from the old network', async () => {
        const bitcoinAnswer = deferred();
        const dogeFrom = launchAddress('dogecoin-mainnet', 30_000);
        const messaging = host();
        messaging.getAddressesByChain = vi.fn().mockResolvedValue({
            'bitcoin-mainnet': [{ address: FROM }],
            'dogecoin-mainnet': [{ address: dogeFrom }],
        });
        messaging.getSettings = vi.fn().mockResolvedValue({ activeNetwork: 'mainnet' });
        messaging.getAddressBalances = vi.fn().mockImplementation((chainId) => (
            chainId === CHAIN ? bitcoinAnswer.promise : Promise.resolve(sdkAnswer('DOGE'))
        ));
        render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSend walletId="wallet-a" onBack={() => {}} />
            </MessagingProvider>,
        );

        const network = await screen.findByRole('button', { name: /^Network: / });
        expect(network).toBeEnabled();
        expect(screen.queryByText('Your balance did not load. The wallet is trying again.'))
            .not.toBeInTheDocument();
        fireEvent.click(network);
        fireEvent.click(within(screen.getByRole('dialog', { name: 'Network' }))
            .getByRole('button', { name: 'Select Dogecoin' }));
        expect(await screen.findByText('Available: 10 DOGE')).toBeInTheDocument();

        bitcoinAnswer.resolve(sdkAnswer('BTC'));
        await act(async () => { await Promise.resolve(); });
        expect(screen.getByText('Available: 10 DOGE')).toBeInTheDocument();
        expect(screen.queryByText('Available: 10 BTC')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Network: / })).toBeEnabled();
    });

    it('retains and re-reads a chosen file when the sending address changes', async () => {
        const messaging = host();
        messaging.getAddressBalances = vi.fn().mockResolvedValue(sdkAnswer('BTC'));
        const view = render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSend walletId="wallet-a" chainId={CHAIN} from={FROM} onBack={() => {}} />
            </MessagingProvider>,
        );
        await uploadCsv(`${ALICE},1`);
        expect(screen.getByText('View people')).toBeInTheDocument();

        view.rerender(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSend walletId="wallet-a" chainId={CHAIN} from={BOB} onBack={() => {}} />
            </MessagingProvider>,
        );

        expect(await screen.findByText('Choose a CSV File')).toBeInTheDocument();
        await waitFor(() => expect(messaging.getAddressBalances).toHaveBeenLastCalledWith(CHAIN, BOB));
        expect(screen.getByLabelText('Large send CSV file')).toBeEnabled();
        expect(screen.getByDisplayValue('recipients.csv')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(await screen.findByText('Send 1 BTC to 1 person')).toBeInTheDocument();
        await waitFor(() => expect(messaging.largeMultiSendEstimate).toHaveBeenLastCalledWith(
            expect.objectContaining({ from: BOB }),
        ));
    });

    it('disables Confirm Send without an estimate and when the refreshed review is over balance', async () => {
        vi.useFakeTimers();
        try {
            const changedEstimate = deferred();
            const messaging = host();
            messaging.estimateFee = vi.fn().mockResolvedValue({
                low: { rate: 1 }, normal: { rate: 6 }, fast: { rate: 12 },
            });
            messaging.largeMultiSendEstimate
                .mockResolvedValueOnce({ transactions: 3, fee: 1_000, coinNeeded: 2_000 })
                .mockReturnValueOnce(changedEstimate.promise);
            mount(messaging, { balances: { BTC: '1' } });
            await advance(0);
            await uploadWithFakeTimers(`${ALICE},0.1`);
            await act(async () => { await Promise.resolve(); });
            fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
            const dialog = screen.getByRole('dialog');
            const confirm = within(dialog).getByRole('button', { name: 'Confirm Send' });
            expect(confirm).toBeEnabled();

            fireEvent.click(screen.getByRole('button', { name: /^Speed and Fees/ }));
            fireEvent.change(screen.getByLabelText('Network fee', { selector: 'input[type="range"]' }), {
                target: { value: '2' },
            });
            await act(async () => { await Promise.resolve(); });
            expect(messaging.largeMultiSendEstimate).toHaveBeenCalledTimes(2);
            expect(confirm).toBeDisabled();
            fireEvent.click(confirm);
            expect(messaging.largeMultiSendStart).not.toHaveBeenCalled();

            changedEstimate.resolve({ transactions: 4, fee: 2_000, coinNeeded: 200_000_000 });
            await act(async () => { await Promise.resolve(); });
            expect(confirm).toBeDisabled();
            fireEvent.click(confirm);
            expect(messaging.largeMultiSendStart).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('LargeMultiSend confirmation and progress', () => {
    it.each([
        ['bitcoin-mainnet', 'BTC', '100', 5, '0.00242448'],
        ['dogecoin-mainnet', 'DOGE', '100', 159, '0.79003598'],
    ])('quotes the 16,343-recipient %s review with the start path carrier', async (
        chainId,
        nativeTick,
        amount,
        transactions,
        fee,
    ) => {
        const feeUnits = Math.round(Number(fee) * 100_000_000);
        const messaging = host({ estimate: { transactions, fee: feeUnits, coinNeeded: 2 * feeUnits } });
        mount(messaging, {
            chainId,
            from: launchAddress(chainId, 20_000),
            nativeTick,
            balances: { XCHAIN: '100000000', [nativeTick]: '10' },
        });

        await uploadCsv(launchCsv(chainId, amount));

        await waitFor(() => expect(messaging.largeMultiSendEstimate).toHaveBeenCalledOnce());
        expect(screen.getByText('Transactions').parentElement).toHaveTextContent(String(transactions));
        expect(screen.getByText(fee)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(await screen.findByRole('dialog')).toHaveTextContent(
            `About ${transactions} transactions.`,
        );
    });

    it('opens the job panel directly from the ordinary Send view banner', async () => {
        const stopped = {
            state: 'stopped',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'stopped', txids: ['tx-banner'] }],
            stoppedReason: 'The connection was lost.',
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...stopped }],
            statuses: { 'job-old': stopped },
        });
        const open = vi.fn();
        render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSendResumeBanner walletId="wallet-a" onOpen={open} />
            </MessagingProvider>,
        );

        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));
        expect(open).toHaveBeenCalledOnce();
        cleanup();

        mount(messaging);

        expect(await screen.findByText('Large Send Stopped')).toBeInTheDocument();
        expect(screen.getByText('Send stopped. Something went wrong that the wallet can’t explain.'))
            .toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
    });

    it.each([
        ['all confirmed and paused', {}, false, 'Paused. Tap Resume to check the 6 payments.'],
        ['all confirmed and running', {}, true, 'Nothing more for you to do while we wait for the network to record the 6 payments.'],
        ['partly sent and paused', { state: 'planned', mined: false, txids: [] }, false, 'An unfinished large send is at batch 2 of 2.'],
        ['partly sent and running', { state: 'broadcast', mined: false }, true, 'Sending to group 2 of 2. Keep the wallet open.'],
        ['waiting for a second transaction', { state: 'awaiting-reveal', mined: false, commitConfirmed: true }, false, 'An unfinished large send is at batch 2 of 2.'],
        ['held', { state: 'needs-attention' }, false, 'An unfinished large send is at batch 2 of 2.', 'needs-attention'],
    ])('says in the Home banner and on the page what a job %s needs', async (_name, last, running, words, state = 'running') => {
        const job = {
            jobId: 'job-old',
            state,
            running,
            batchIndex: 1,
            batchCount: 2,
            chainId: CHAIN,
            batches: [
                { index: 0, state: 'confirmed', mined: true, rowCount: 3, txids: ['send-0'] },
                { index: 1, state: 'confirmed', mined: true, rowCount: 3, txids: ['send-1'], ...last },
            ],
        };
        const messaging = host({ jobs: [job] });
        render(
            <MessagingProvider shell="web" messaging={messaging}>
                <LargeMultiSendResumeBanner walletId="wallet-b" onOpen={() => {}} />
            </MessagingProvider>,
        );
        expect(await screen.findByText(words)).toBeInTheDocument();
        expect(screen.getByText('Large Send Waiting')).toBeInTheDocument();
        cleanup();

        mount(messaging);
        expect(await screen.findByText(words)).toBeInTheDocument();
        expect(screen.queryAllByText(/unfinished/i)).toHaveLength(/unfinished/.test(words) ? 1 : 0);
    });

    it('confirms once, starts exactly once, and links every transaction to the explorer', async () => {
        const messaging = host({
            startStatus: {
                state: 'running',
                batchIndex: 0,
                batchCount: 2,
                batches: [
                    { index: 0, state: 'broadcast', txids: ['tx-one'] },
                    { index: 1, state: 'planned', txids: [] },
                ],
                stoppedReason: null,
            },
        });
        mount(messaging);
        await uploadCsv(`${ALICE},1\n${BOB},2`);

        await screen.findByText('Transactions');
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        const dialog = await screen.findByRole('dialog');
        const confirm = within(dialog).getByRole('button', { name: 'Confirm Send' });
        fireEvent.click(confirm);
        fireEvent.click(confirm);

        await screen.findByText('Paused at group 1 of 2. Tap Resume to continue.');
        expect(messaging.largeMultiSendStart).toHaveBeenCalledOnce();
        expect(messaging.largeMultiSendStart).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            chainId: CHAIN,
            from: FROM,
            rows: [
                { address: ALICE, tick: 'BTC', amount: '1' },
                { address: BOB, tick: 'BTC', amount: '2' },
            ],
            feeRate: 1,
        });
        expect(messaging.largeMultiSendStatus).toHaveBeenCalledOnce();
        const link = screen.getByRole('link', { name: /Open Send to group 1.*Sent/ });
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        expect(link.getAttribute('href')).toContain('/tx/tx-one');
    });

    it('opens an unfinished stopped job without resuming and offers Done', async () => {
        const stopped = {
            state: 'stopped',
            batchIndex: 1,
            batchCount: 3,
            chainId: CHAIN,
            batches: [
                { index: 0, state: 'broadcast', txids: ['tx-old'] },
                { index: 1, state: 'stopped', txids: ['tx-stopped'] },
                { index: 2, state: 'planned', txids: [] },
            ],
            stoppedReason: 'The network fee changed.',
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...stopped }],
            statuses: { 'job-old': stopped },
        });
        mount(messaging);

        expect(await screen.findByText('Large Send Waiting')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Open Job' }));

        expect(await screen.findByText(
            'Send to group 2 stopped. Something went wrong that the wallet can’t explain.',
        )).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Open Send to group 1.*Sent/ })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Open Send to group 2.*Stopped/ })).toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    });

    it('does not carry a rejected file notice into a live job panel', async () => {
        const live = {
            state: 'running',
            running: true,
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', txids: [] }],
            stoppedReason: null,
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...live }],
            statuses: { 'job-old': live },
        });
        mount(messaging);
        const input = await screen.findByLabelText('Large send CSV file');
        await waitFor(() => expect(input).toBeEnabled());
        fireEvent.change(input, {
            target: { files: [new File(['wrong'], 'wrong.png', { type: 'image/png' })] },
        });
        expect(await screen.findByRole('alert')).toHaveTextContent('File type not accepted');

        fireEvent.click(screen.getByRole('button', { name: 'Open Job' }));

        await waitFor(() => {
            expect(screen.queryByRole('button', { name: 'Open Job' })).not.toBeInTheDocument();
            expect(screen.getByText('Sending to group 1 of 1. Keep the wallet open.'))
                .toBeInTheDocument();
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        });
    });

    it('opens an old stored job with no chain id and shows its transaction without a link', async () => {
        const old = {
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            batches: [{ index: 0, state: 'broadcast', txids: ['tx-old'] }],
            stoppedReason: null,
        };
        mount(host({ jobs: [{ jobId: 'job-old', ...old }], statuses: { 'job-old': old } }));

        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));

        expect(await screen.findByText('Send')).toBeInTheDocument();
        expect(screen.queryByText('tx-old')).not.toBeInTheDocument();
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    const MAY_ARRIVE = /could still go through later.*don’t send to these recipients again unless/;
    const MAY_BE_PAID = /may already be paid.*don’t send to them again unless/;
    const PAY_OTHERS = /Check in a block explorer who has been paid, then pay only the others/;

    it.each([
        ['stopped', 'evicted-input-spent', /Another transaction used the coins/, MAY_ARRIVE],
        ['stopped', 'reconcile-stop', /Another transaction used the coins/, MAY_ARRIVE],
        ['stopped', 'evicted-funding-missing', /no longer has the transaction/, MAY_ARRIVE],
        ['stopped', 'evicted-resend-limit', /kept dropping its transaction/, MAY_ARRIVE],
        ['stopped', 'evicted-input-unchecked', /couldn’t tell if it was safe/, MAY_ARRIVE],
        ['stopped', 'LARGE_MULTI_SEND_ACTION_MISMATCH', /didn’t pass the wallet’s safety check/, PAY_OTHERS],
        ['stopped', 'REVEAL_INPUTS_REFUSED', /didn’t pass the wallet’s safety check/, PAY_OTHERS],
        ['stopped', 'SOMETHING_NEW', /Something went wrong/, MAY_ARRIVE],
        ['stopped', null, /didn’t receive a reason/, MAY_ARRIVE],
        ['failed', 'invalid: insufficient funds', /refused it, so its recipients weren’t paid/, PAY_OTHERS],
        ['failed', '2 of 40 legs refused (invalid: destination); 38 credited',
            /only some recipients were paid/, PAY_OTHERS],
        ['failed', 'something new', /Something went wrong/, MAY_BE_PAID],
        ['needs-attention', 'LARGE_MULTI_SEND_INDEXER_STALLED: processed tip 9 did not advance for four hours '
            + 'while carrier block 10 waited', /didn’t update for four hours/, MAY_BE_PAID],
        ['needs-attention', 'LARGE_MULTI_SEND_INDEXER_CAUGHT_UP_NO_VERDICT: processed tip 9 reached '
            + 'carrier block 9 without a verdict', /couldn’t confirm that its recipients were paid/, MAY_BE_PAID],
        ['needs-attention', 'something new', /Something went wrong/, MAY_BE_PAID],
    ])('explains a %s batch stored as %j and keeps the raw text behind closed details', async (
        state,
        reason,
        happened,
        next,
    ) => {
        const halted = {
            state,
            batchIndex: 0,
            batchCount: 2,
            chainId: CHAIN,
            batches: [
                { index: 0, state, txids: ['tx-halted'] },
                { index: 1, state: 'planned', txids: [] },
            ],
            stoppedReason: state === 'stopped' ? reason : null,
            failedReason: state === 'failed' ? reason : null,
            attentionReason: state === 'needs-attention' ? reason : null,
        };
        mount(host({
            jobs: [{ jobId: 'job-old', ...halted }],
            statuses: { 'job-old': halted },
        }));
        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));

        const banner = (await screen.findByText('Large Send Stopped')).closest('[role="alert"]');
        const details = banner.querySelector('details');
        const visible = [...banner.querySelectorAll('p')].map((line) => line.textContent);
        expect(visible).toHaveLength(2);
        expect(visible[0]).toMatch(/^Send to group 1 stopped\. /);
        expect(visible[0]).toMatch(happened);
        expect(visible[1]).toMatch(next);
        expect(visible.join(' ')).not.toMatch(/try again|resume|raise the fee|evicted|LARGE_MULTI|carrier|legs/i);
        if (reason === null) {
            expect(details).toBeNull();
            return;
        }
        expect(details).not.toHaveAttribute('open');
        expect(within(details).getByText('Technical details')).toBeInTheDocument();
        expect(within(details).getByText(reason)).toBeInTheDocument();
        expect(visible.join(' ')).not.toContain(reason);
    });

    it('offers Resume for a job a reload interrupted, then resumes exactly once', async () => {
        const interrupted = {
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'signed', txids: [] }],
            stoppedReason: null,
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...interrupted }],
            statuses: { 'job-old': interrupted },
        });
        mount(messaging);

        expect(await screen.findByText('Large Send Waiting')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Open Job' }));

        expect(await screen.findByText('Paused at group 1 of 1. Tap Resume to continue.')).toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        await waitFor(() => expect(messaging.largeMultiSendResume).toHaveBeenCalledOnce());
        expect(messaging.largeMultiSendResume).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            jobId: 'job-old',
        });
    });

    it.each([
        ['setupLost', 'The network no longer has the transaction that set aside coins for this batch.'],
        ['ended', 'You ended this send before it was finished.'],
    ])('says why a Resume did nothing: %s', async (held, words) => {
        const waiting = {
            state: 'running', batchIndex: 0, batchCount: 1, chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', txids: [] }], stoppedReason: null,
        };
        const messaging = host({ jobs: [{ jobId: 'job-old', ...waiting }], statuses: { 'job-old': waiting } });
        messaging.largeMultiSendResume.mockResolvedValue({ jobId: 'job-old', held });
        mount(messaging);
        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));
        expect(await screen.findByText(words)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    });

    it('asks for a fee before it resumes a job stored without one, and passes the fee shown', async () => {
        const rateless = {
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', rowCount: 2, peopleCount: 1, txids: [] }],
            stoppedReason: null,
            needsFeeRate: true,
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...rateless }],
            statuses: { 'job-old': rateless },
        });
        messaging.estimateFee.mockResolvedValue({
            low: { rate: 2 }, normal: { rate: 5 }, fast: { rate: 9 },
        });
        mount(messaging);
        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));

        const resume = await screen.findByRole('button', { name: 'Resume' });
        await waitFor(() => expect(messaging.largeMultiSendEstimate).toHaveBeenCalledWith({
            walletId: 'wallet-a', jobId: 'job-old', feeRate: 5,
        }));
        const fee = await screen.findByText('0.00001');
        expect(fee.compareDocumentPosition(resume) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();

        fireEvent.click(resume);
        await waitFor(() => expect(messaging.largeMultiSendResume).toHaveBeenCalledOnce());
        expect(messaging.largeMultiSendResume).toHaveBeenCalledWith({
            walletId: 'wallet-a', jobId: 'job-old', feeRate: 5,
        });
        expect(messaging.largeMultiSendStart).not.toHaveBeenCalled();
    });

    it('does not resume a job without a fee while its fee is still unread', async () => {
        const rateless = {
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', rowCount: 1, peopleCount: 1, txids: [] }],
            needsFeeRate: true,
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...rateless }],
            statuses: { 'job-old': rateless },
        });
        messaging.largeMultiSendEstimate.mockReturnValue(new Promise(() => {}));
        mount(messaging);
        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));

        expect(await screen.findByText('The estimate is still loading. Wait for it before continuing.'))
            .toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
    });

    it('asks for no fee when the stored job has one', async () => {
        const stored = {
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', rowCount: 1, peopleCount: 1, txids: [] }],
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...stored }],
            statuses: { 'job-old': stored },
        });
        mount(messaging);
        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));

        expect(await screen.findByRole('button', { name: 'Resume' })).toBeInTheDocument();
        expect(screen.queryByText('0.00001')).not.toBeInTheDocument();
        expect(messaging.largeMultiSendEstimate).not.toHaveBeenCalled();
    });

    it('opens a damaged job as stopped, offers no Resume, and never reads it complete', async () => {
        const damaged = {
            state: 'needs-attention',
            running: false,
            batchIndex: 0,
            batchCount: 0,
            chainId: CHAIN,
            batches: [],
            stoppedReason: null,
            failedReason: null,
            attentionReason: null,
        };
        mount(host({
            jobs: [{ jobId: 'job-old', ...damaged }],
            statuses: { 'job-old': damaged },
        }));

        expect(await screen.findByText('Something went wrong that the wallet can’t explain.')).toBeInTheDocument();
        expect(screen.queryByText(/batch 0|batch 1 of 0/)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Open Job' }));
        expect(await screen.findByText('Large Send Stopped')).toBeInTheDocument();
        expect(screen.getByText(/^Large Send stopped\. /)).toBeInTheDocument();
        expect(screen.queryByText(/recorded/)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    });

    it('shows a failed Resume reason in the job page error notice', async () => {
        const interrupted = {
            state: 'running',
            running: false,
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'signed', txids: [] }],
            stoppedReason: null,
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...interrupted }],
            statuses: { 'job-old': interrupted },
        });
        const failure = Object.assign(new Error('The wallet connection closed.'), {
            name: 'RuntimeConnectionError',
        });
        messaging.largeMultiSendResume.mockRejectedValue(failure);
        mount(messaging);

        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));

        expect(await screen.findByText('The wallet connection closed.')).toBeInTheDocument();
        expect(screen.getByText('Paused at group 1 of 1. Tap Resume to continue.'))
            .toBeInTheDocument();
    });

    it('shows a live run in the banner and reopened page, then follows its end', async () => {
        const live = {
            state: 'running',
            running: true,
            batchIndex: 11,
            batchCount: 30,
            chainId: CHAIN,
            batches: [{
                index: 11,
                state: 'broadcast',
                rowCount: 10,
                mined: false,
                txids: ['send-12'],
            }],
            stoppedReason: null,
        };
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...live }],
            statuses: { 'job-old': live },
        });
        mount(messaging);

        expect(await screen.findByText(
            'Sending to group 12 of 30. Keep the wallet open.',
        )).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Open Job' }));
        await screen.findByRole('heading', { name: 'Transactions' });
        expect(screen.getByText(
            'Sending to group 12 of 30. Keep the wallet open.',
        )).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();

        messaging.largeMultiSendStatus.mockResolvedValue({ ...live, running: false });
        await act(async () => { await polling.callback?.(); });

        expect(await screen.findByText(
            'Paused at group 12 of 30. Tap Resume to continue.',
        )).toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
    });

    it('shows batches 1, 2 and 3 in order while a resumed job is running', async () => {
        const status = (batchIndex) => ({
            state: 'running',
            batchIndex,
            batchCount: 3,
            chainId: CHAIN,
            batches: [0, 1, 2].map((index) => ({
                index,
                state: index < batchIndex ? 'confirmed' : 'planned',
                txids: index < batchIndex ? [`tx-${index + 1}`] : [],
            })),
            stoppedReason: null,
        });
        const pendingResume = deferred();
        const messaging = host({
            jobs: [{ jobId: 'job-old', ...status(0) }],
            statuses: { 'job-old': status(0) },
        });
        messaging.largeMultiSendResume.mockReturnValue(pendingResume.promise);
        messaging.largeMultiSendStatus
            .mockResolvedValueOnce(status(0))
            .mockResolvedValueOnce(status(1))
            .mockResolvedValueOnce(status(2))
            .mockResolvedValueOnce({ ...status(2), state: 'complete' });
        mount(messaging);

        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));
        expect(await screen.findByText('Paused at group 1 of 3. Tap Resume to continue.')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        await waitFor(() => expect(messaging.largeMultiSendResume).toHaveBeenCalledOnce());

        await act(async () => { await polling.callback?.(); });
        expect(await screen.findByText('Sending to group 2 of 3. Keep the wallet open.')).toBeInTheDocument();
        await act(async () => { await polling.callback?.(); });
        expect(await screen.findByText('Sending to group 3 of 3. Keep the wallet open.')).toBeInTheDocument();

        pendingResume.resolve({ jobId: 'job-old' });
        expect(await screen.findByText('All payments are recorded.')).toBeInTheDocument();
    });

    it('shows the done state after an opened job completes', async () => {
        const listed = {
            jobId: 'job-old',
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', txids: [] }],
            stoppedReason: null,
        };
        const complete = {
            state: 'complete',
            batchIndex: 0,
            batchCount: 1,
            batches: [{ index: 0, state: 'confirmed', txids: ['tx-done'] }],
            stoppedReason: null,
        };
        const messaging = host({
            jobs: [listed],
            statuses: { 'job-old': complete },
        });
        mount(messaging);

        fireEvent.click(await screen.findByRole('button', { name: 'Open Job' }));

        expect(await screen.findByText('All payments are recorded.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Open Send.*Confirmed/ })).toBeInTheDocument();
    });

    it('renders an empty shell mount when no job status was supplied', () => {
        expect(() => render(
            <LargeMultiSendJobPanel busy={false} onResume={() => {}} onDone={() => {}} />,
        )).not.toThrow();
    });

    function showJob(job, busy = true) {
        const onResume = vi.fn();
        const onDone = vi.fn();
        render(<LargeMultiSendJobPanel job={job} busy={busy} onResume={onResume} onDone={onDone} />);
        return { onResume, onDone };
    }

    it('shows preparing, sending, and network-only waiting without offering an active job action', () => {
        const base = {
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            stoppedReason: null,
        };
        const { rerender } = render(
            <LargeMultiSendJobPanel
                job={{
                    ...base,
                    batches: [{
                        index: 0, state: 'planned', fundingTxid: 'funding', rowCount: 200, peopleCount: 200, mined: false, txids: [],
                    }],
                }}
                busy
                onResume={() => {}}
                onDone={() => {}}
            />,
        );
        expect(screen.getByText('Sending to group 1 of 1. Keep the wallet open.')).toBeInTheDocument();
        expect(screen.getByText('Prepare coins')).toBeInTheDocument();
        expect(screen.getByText('Sent')).toBeInTheDocument();
        expect(screen.getByText('Send to 200 people')).toBeInTheDocument();
        expect(screen.getByText('Not Sent Yet')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Resume|Done/ })).not.toBeInTheDocument();

        rerender(
            <LargeMultiSendJobPanel
                job={{
                    ...base,
                    batches: [{
                        index: 0, state: 'broadcast', fundingTxid: 'funding', rowCount: 200, peopleCount: 200, mined: false, txids: ['send'],
                    }],
                }}
                busy
                onResume={() => {}}
                onDone={() => {}}
            />,
        );
        expect(screen.getByRole('link', { name: /Open Send to 200 people.*Sent/ })).toBeInTheDocument();

        rerender(
            <LargeMultiSendJobPanel
                job={{
                    ...base,
                    batches: [{
                        index: 0,
                        state: 'broadcast',
                        fundingTxid: 'funding',
                        rowCount: 200,
                        peopleCount: 200,
                        mined: true,
                        txids: ['commit', 'reveal'],
                    }],
                }}
                busy
                onResume={() => {}}
                onDone={() => {}}
            />,
        );
        expect(screen.getByText(
            'Nothing more for you to do while we wait for the network to record the 200 payments.',
        )).toBeInTheDocument();
        expect(screen.getByText('Prepare coins')).toBeInTheDocument();
        expect(screen.getByText('Send to 200 people, 1 of 2')).toBeInTheDocument();
        expect(screen.getByText('Send to 200 people, 2 of 2')).toBeInTheDocument();
        expect(screen.getAllByText('Confirmed')).toHaveLength(3);
        expect(screen.queryByText(/funding|commit|reveal/)).not.toBeInTheDocument();
    });

    it.each([
        ['one payment is unclear', { paid: 0, unclear: 1 }, false],
        ['every payment was made', { paid: 1, unclear: 0 }, true],
    ])('says that nothing is left to send only when it is certain: %s', (_name, counted, certain) => {
        showJob({
            state: 'running', batchIndex: 0, batchCount: 1, chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', rowCount: 1, peopleCount: 1, txids: [] }],
            paidElsewhere: { id: 'question', rest: 0, canSplit: true, ...counted },
        }, false);
        expect(Boolean(screen.queryByText(/^Nothing else is left to send/))).toBe(certain);
        expect(screen.queryByRole('button', { name: 'Pay Everyone' })).not.toBeInTheDocument();
    });

    it('offers to pay everyone on a new list again, and passes that answer on', () => {
        const { onResume } = showJob({
            state: 'running', batchIndex: 0, batchCount: 1, chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', rowCount: 1, peopleCount: 1, txids: [] }],
            paidElsewhere: { id: 'question', paid: 1, unclear: 0, rest: 0, canSplit: true, canPayAgain: true },
        }, false);
        fireEvent.click(screen.getByRole('button', { name: 'Pay Everyone' }));
        expect(onResume).toHaveBeenCalledWith({ id: 'question', choice: 'sendAll' });
    });

    it('shows Resume only for a paused job, and Done for failed or finished jobs', () => {
        const running = {
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{ index: 0, state: 'planned', rowCount: 1, peopleCount: 1, txids: [] }],
        };
        const paused = showJob(running, false);
        expect(screen.getByText('Paused at group 1 of 1. Tap Resume to continue.')).toBeInTheDocument();
        expect(screen.queryByText(/Nothing more for you to do|Sending to group/)).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        expect(paused.onResume).toHaveBeenCalledOnce();
        expect(screen.getByText('Send to 1 person')).toBeInTheDocument();
        cleanup();

        const failed = showJob({
            ...running,
            state: 'failed',
            failedReason: 'invalid: refused',
            batches: [{
                index: 0,
                state: 'failed',
                fundingTxid: 'funding',
                rowCount: 200,
                peopleCount: 200,
                mined: true,
                txids: ['commit', 'reveal'],
            }],
        }, false);
        expect(screen.getByText('Send to 200 people, 2 of 2 stopped. The network refused it, so its recipients weren’t paid. The technical details show why.'))
            .toBeInTheDocument();
        expect(screen.getByText('Refused')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(failed.onDone).toHaveBeenCalledOnce();
        cleanup();

        showJob({
            ...running,
            state: 'complete',
            batches: [{ index: 0, state: 'confirmed', rowCount: 1, peopleCount: 1, mined: true, txids: ['send'] }],
        }, false);
        expect(screen.getByText('The payment is recorded.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    });

    it('counts one person who gets two tokens once and calls the rows payments', () => {
        const batch = { index: 0, rowCount: 2, peopleCount: 1, mined: false, txids: ['send'] };
        const job = { batchIndex: 0, batchCount: 1, chainId: CHAIN };
        showJob({ ...job, state: 'running', batches: [{ ...batch, state: 'broadcast', mined: true }] }, false);
        expect(screen.getByText('Send to 1 person')).toBeInTheDocument();
        expect(screen.getByText('Paused. Tap Resume to check the 2 payments.')).toBeInTheDocument();
        cleanup();

        showJob({ ...job, state: 'complete', batches: [{ ...batch, state: 'confirmed', mined: true }] }, false);
        expect(screen.getByText('Send to 1 person')).toBeInTheDocument();
        expect(screen.getByText('All 2 payments are recorded.')).toBeInTheDocument();
        expect(screen.queryByText(/2 people/)).not.toBeInTheDocument();
    });

    it('names group 12 of 30 and keeps an old job numberless', () => {
        const batches = Array.from({ length: 30 }, (_, index) => ({
            index,
            state: index < 11 ? 'confirmed' : index === 11 ? 'broadcast' : 'planned',
            fundingTxid: index < 24 ? 'funding-1' : index === 24 ? 'funding-2' : null,
            rowCount: 10,
            mined: index < 11,
            txids: index <= 11 ? [`send-${index + 1}`] : [],
        }));
        showJob({ state: 'running', batchIndex: 11, batchCount: 30, chainId: CHAIN, batches });
        expect(screen.getByText('Sending to group 12 of 30. Keep the wallet open.')).toBeInTheDocument();
        expect(screen.getByText('Send to group 12')).toBeInTheDocument();
        cleanup();

        showJob({
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: '',
            batches: [{ index: 0, state: 'broadcast', txids: ['old-send'] }],
        }, false);
        expect(screen.getByText('Send')).toBeInTheDocument();
        expect(screen.queryByText(/0 people|1 people|old-send/)).not.toBeInTheDocument();
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
    });

    it('shows a saved job with no live run as paused', () => {
        showJob({
            state: 'running',
            running: false,
            batchIndex: 11,
            batchCount: 30,
            chainId: CHAIN,
            batches: [{
                index: 11,
                state: 'broadcast',
                fundingTxid: null,
                fundingState: null,
                commitConfirmed: false,
                rowCount: 10,
                mined: false,
                txids: ['send-12'],
            }],
        }, false);

        expect(screen.getByText('Paused at group 12 of 30. Tap Resume to continue.')).toBeInTheDocument();
        const resume = screen.getByRole('button', { name: 'Resume' });
        const transactions = screen.getByRole('heading', { name: 'Transactions' });
        expect(resume.compareDocumentPosition(transactions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('keeps the running sentence and hides Resume while the wallet is busy', () => {
        showJob({
            state: 'running',
            running: true,
            batchIndex: 11,
            batchCount: 30,
            chainId: CHAIN,
            batches: [{
                index: 11,
                state: 'broadcast',
                fundingTxid: null,
                fundingState: null,
                commitConfirmed: false,
                rowCount: 10,
                mined: false,
                txids: ['send-12'],
            }],
        }, true);

        expect(screen.getByText('Sending to group 12 of 30. Keep the wallet open.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    });

    it('asks a paused reopened job to check mined payments and omits unavailable numbers', () => {
        showJob({
            state: 'running',
            batchIndex: 0,
            batchCount: 1,
            chainId: CHAIN,
            batches: [{
                index: 0,
                state: 'broadcast',
                fundingTxid: null,
                fundingState: null,
                commitConfirmed: false,
                rowCount: 200,
                mined: true,
                txids: ['send'],
            }],
        }, false);
        expect(screen.getByText('Paused. Tap Resume to check the 200 payments.')).toBeInTheDocument();
        cleanup();

        showJob({
            state: 'running',
            chainId: '',
            batches: [{ index: 0, state: 'planned', txids: [] }],
        }, false);
        expect(screen.getByText('Paused. Tap Resume to continue.')).toBeInTheDocument();
    });

    it('shows signed transactions as maybe sent and follows a saved unmined state', () => {
        const base = {
            state: 'running', batchIndex: 0, batchCount: 1, chainId: CHAIN,
        };
        const { rerender } = render(
            <LargeMultiSendJobPanel
                job={{
                    ...base,
                    batches: [{
                        index: 0,
                        state: 'signed',
                        fundingTxid: 'funding',
                        fundingState: 'signed',
                        commitConfirmed: false,
                        rowCount: 1,
                        mined: false,
                        txids: ['send'],
                    }],
                }}
                busy
                onResume={() => {}}
                onDone={() => {}}
            />,
        );
        expect(screen.getAllByText('May Be Sent')).toHaveLength(2);
        expect(screen.queryByText('Not Sent Yet')).not.toBeInTheDocument();

        rerender(
            <LargeMultiSendJobPanel
                job={{
                    ...base,
                    batches: [{
                        index: 0,
                        state: 'confirmed',
                        fundingTxid: null,
                        fundingState: null,
                        commitConfirmed: false,
                        rowCount: 1,
                        mined: false,
                        txids: ['send'],
                    }],
                }}
                busy
                onResume={() => {}}
                onDone={() => {}}
            />,
        );
        expect(screen.getByText('Sent')).toBeInTheDocument();
        expect(screen.getByText('Sending to group 1 of 1. Keep the wallet open.')).toBeInTheDocument();
        expect(screen.queryByText(/Nothing more for you to do/)).not.toBeInTheDocument();
    });
});
