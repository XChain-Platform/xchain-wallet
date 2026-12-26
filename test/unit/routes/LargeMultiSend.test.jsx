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
    LargeMultiSend,
    LargeMultiSendResumeBanner,
} from '../../../packages/core/src/shared/routes/LargeMultiSend.jsx';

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
    };
    return messaging;
}

function mount(messaging, {
    balances = { BTC: '10' },
    chainId = CHAIN,
    from = FROM,
    nativeTick = 'BTC',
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
                onBack={() => {}}
            />
        </MessagingProvider>,
    );
}

async function uploadCsv(text, name = 'recipients.csv') {
    const input = await screen.findByLabelText('Large send CSV file');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
        target: { files: [new File([text], name, { type: 'text/csv' })] },
    });
    await screen.findByText('Recipients in this file');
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

        expect(screen.getByText('Address is invalid.')).toBeInTheDocument();
        const invalid = screen.getByText('Invalid rows').parentElement;
        const duplicates = screen.getByText('Duplicate groups').parentElement;
        expect(invalid).toHaveTextContent('1');
        expect(duplicates).toHaveTextContent('1');
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

        fireEvent.click(screen.getByRole('button', { name: 'Merge Duplicates' }));

        expect(screen.getByText('Duplicate groups').parentElement).toHaveTextContent('0');
        expect(screen.queryByRole('button', { name: 'Merge Duplicates' })).not.toBeInTheDocument();
    });

    it('blocks Continue when a token total exceeds its balance', async () => {
        mount(host(), { balances: { BTC: '1' } });
        await uploadCsv(`${ALICE},2`);

        expect(screen.getByText('2 of 1 available')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    });

    it.each([
        ['covers the fee but not the coin the job locks up', '0.00001999', false],
        ['covers all the coin the job needs', '0.00002', true],
    ])('shows the fee and gates Continue when the balance %s', async (_name, balance, enabled) => {
        const messaging = host();
        mount(messaging, { balances: { XCHAIN: '10', BTC: balance } });
        await uploadCsv(`${ALICE},2`);

        expect(await screen.findByText('0.00001 BTC')).toBeInTheDocument();
        const button = screen.getByRole('button', { name: 'Continue' });
        if (enabled) expect(button).toBeEnabled();
        else expect(button).toBeDisabled();
    });

    it('keeps Continue disabled when the estimate does not say how much coin is needed', async () => {
        mount(host({ estimate: { transactions: 3, fee: 1_000 } }), {
            balances: { XCHAIN: '10', BTC: '10' },
        });
        await uploadCsv(`${ALICE},2`);

        expect(await screen.findByText('0.00001 BTC')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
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

            expect(await screen.findByText("Couldn't load the sending address and balances. Try again.")).toBeInTheDocument();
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

        await waitFor(() => expect(screen.getByLabelText('Fee rate')).toHaveValue(shown));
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
        expect(screen.getByText('Valid rows').parentElement).toHaveTextContent('2');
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
        expect(screen.getByText('Estimated transactions').parentElement)
            .toHaveTextContent(String(transactions));
        expect(screen.getByText(`${fee} ${nativeTick}`)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(await screen.findByRole('dialog')).toHaveTextContent(
            `about ${transactions} transactions`,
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
        expect(screen.getByText('Batch 1 stopped. Something went wrong that the wallet can’t explain.'))
            .toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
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

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        const dialog = await screen.findByRole('dialog');
        const confirm = within(dialog).getByRole('button', { name: 'Confirm Send' });
        fireEvent.click(confirm);
        fireEvent.click(confirm);

        await screen.findByText('Sending batch 1 of 2.');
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
        const link = screen.getByRole('link', { name: /tx-one/ });
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        expect(link.getAttribute('href')).toContain('/tx/tx-one');
    });

    it('opens an unfinished stopped job without resuming, then resumes exactly once', async () => {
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
            'Batch 2 stopped. Something went wrong that the wallet can’t explain.',
        )).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /tx-old/ })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /tx-stopped/ })).toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        await waitFor(() => expect(messaging.largeMultiSendResume).toHaveBeenCalledOnce());
        expect(messaging.largeMultiSendResume).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            jobId: 'job-old',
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

        expect(await screen.findByText('tx-old')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /tx-old/ })).not.toBeInTheDocument();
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
        expect(visible[0]).toMatch(/^Batch 1 stopped\. /);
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

        expect(await screen.findByText('Sending batch 1 of 1.')).toBeInTheDocument();
        expect(messaging.largeMultiSendResume).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        await waitFor(() => expect(messaging.largeMultiSendResume).toHaveBeenCalledOnce());
        expect(messaging.largeMultiSendResume).toHaveBeenCalledWith({
            walletId: 'wallet-a',
            jobId: 'job-old',
        });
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
        expect(await screen.findByText('Sending batch 1 of 3.')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
        await waitFor(() => expect(messaging.largeMultiSendResume).toHaveBeenCalledOnce());

        await act(async () => { await polling.callback?.(); });
        expect(await screen.findByText('Sending batch 2 of 3.')).toBeInTheDocument();
        await act(async () => { await polling.callback?.(); });
        expect(await screen.findByText('Sending batch 3 of 3.')).toBeInTheDocument();

        pendingResume.resolve({ jobId: 'job-old' });
        expect(await screen.findByText('Every batch is done.')).toBeInTheDocument();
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

        expect(await screen.findByText('Every batch is done.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /tx-done/ })).toBeInTheDocument();
    });
});
