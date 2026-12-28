// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { ToastHost } from '../../../packages/core/src/shared/components/ToastHost.jsx';
import { DetailCard, EntryRow } from '../../../packages/core/src/shared/routes/History.jsx';
import { ActionDetail } from '../../../packages/core/src/shared/routes/ActionDetail.jsx';
import { formatLocalDateTime } from '../../../packages/core/src/shared/utils/dateTime.js';
import { normalizeHistoryRow } from '../../../packages/core/src/shared/utils/historyRow.js';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

function provider(messaging, child, shell = 'web') {
    return (
        <MessagingProvider shell={shell} messaging={messaging}>
            <ToastHost>{child}</ToastHost>
        </MessagingProvider>
    );
}

function blockLimitEntry(action, actionFormat, blockIndex = 100) {
    return normalizeHistoryRow({
        action_index: 12,
        action,
        block_index: blockIndex,
        status: 'invalid: BLOCK_LIMIT',
        action_format: actionFormat,
    }, { chainId: CHAIN, address: ADDRESS });
}

afterEach(() => cleanup());

describe('History usability', () => {
    it.each([
        ['EXECUTE', 'contract call'],
        ['DEPLOY', 'contract'],
    ])('shows an exact mined BLOCK_LIMIT refusal for %s in the detail row', (action, subject) => {
        render(provider(
            { listContacts: vi.fn().mockResolvedValue([]), getSettings: vi.fn().mockResolvedValue({}) },
            <DetailCard
                entry={{
                    action,
                    actionIndex: '12',
                    blockIndex: 100,
                    chainId: CHAIN,
                    raw: { status: 'invalid: BLOCK_LIMIT' },
                }}
                walletId="wallet-a"
                showFiatInHistory={false}
                fiatCurrency="USD"
            />,
        ));
        expect(screen.getByText(new RegExp(`no room left for this ${subject}`))).toBeInTheDocument();
    });

    it('does not infer a block-full message from a pending or nonexact status', () => {
        render(provider(
            { listContacts: vi.fn().mockResolvedValue([]), getSettings: vi.fn().mockResolvedValue({}) },
            <DetailCard
                entry={{
                    action: 'EXECUTE', actionIndex: '12', blockIndex: 0, chainId: CHAIN,
                    raw: { status: 'invalid: BLOCK_LIMIT' },
                }}
                walletId="wallet-a"
                showFiatInHistory={false}
                fiatCurrency="USD"
            />,
        ));
        expect(screen.queryByText(/no room left/)).toBeNull();
    });

    it.each([
        ['a call without a recorded fee mode', 'EXECUTE', 0, 'contract call', 'If its contract fee was paid in BTC, LTC or DOGE'],
        ['a one-part publish without a recorded fee mode', 'DEPLOY', 1, 'contract', 'If its contract fee was paid in BTC, LTC or DOGE'],
        ['a two-part publish', 'DEPLOY', 2, 'contract', "parts' own fees stay spent"],
        ['a three-part publish', 'DEPLOY', 3, 'contract', "parts' own fees stay spent"],
        ['a four-part publish', 'DEPLOY', 4, 'contract', "parts' own fees stay spent"],
    ])('shows the shipped Action detail notice for %s', (_name, action, actionFormat, subject, feeText) => {
        render(provider(
            {
                getSettings: vi.fn().mockResolvedValue({}),
                listContacts: vi.fn().mockResolvedValue([]),
                verifyAction: vi.fn().mockResolvedValue({ status: 'verified', reason: null }),
            },
            <ActionDetail
                entry={blockLimitEntry(action, actionFormat)}
                walletId="wallet-a"
                onBack={() => {}}
            />,
        ));
        const notice = screen.getByText(new RegExp(`no room left for this ${subject}`));
        expect(notice).toHaveTextContent(feeText);
    });

    it.each([
        ['a multipart publish', 2, 990_000, /Its parts are used up\. To publish again, change the code or use another address\.$/, /send it again/],
        ['a multipart publish before parts are used up', 2, 981_499, /You can send it again\.$/, /used up/],
        ['a one-part publish', 0, 990_000, /You can send it again\.$/, /used up/],
    ])('says how to publish again in both History views: %s', (_name, actionFormat, blockIndex, ending, absent) => {
        const entry = blockLimitEntry('DEPLOY', actionFormat, blockIndex);
        const messaging = {
            getSettings: vi.fn().mockResolvedValue({}),
            listContacts: vi.fn().mockResolvedValue([]),
            verifyAction: vi.fn().mockResolvedValue({ status: 'verified', reason: null }),
        };
        for (const view of [
            <ActionDetail entry={entry} walletId="wallet-a" onBack={() => {}} />,
            <DetailCard entry={entry} walletId="wallet-a" showFiatInHistory={false} fiatCurrency="USD" />,
        ]) {
            render(provider(messaging, view));
            const notice = screen.getByText(/no room left for this contract/).textContent.trim();
            expect(notice).toMatch(ending);
            expect(notice).not.toMatch(absent);
            cleanup();
        }
    });

    it('uses conservative fee copy for a real call history row without a fee mode', () => {
        render(provider(
            { getSettings: vi.fn().mockResolvedValue({}), listContacts: vi.fn().mockResolvedValue([]) },
            <ActionDetail
                entry={blockLimitEntry('EXECUTE', 0)}
                walletId="wallet-a"
                onBack={() => {}}
            />,
        ));
        const notice = screen.getByText(/no room left for this contract call/);
        expect(notice).toHaveTextContent(
            'The block had no room left for this contract call, so it did not run. '
            + 'No XCHAIN was charged. The network fee is already spent. '
            + 'If its contract fee was paid in BTC, LTC or DOGE, that fee is already spent too. '
            + 'You can send it again.',
        );
    });

    it.each([
        ['a multipart final part', 'DEPLOY', 2, 'contract', "parts' own fees"],
        ['a batch call', 'EXECUTE', 0, 'contract call', 'contract fee you paid in LTC'],
    ])('names the mandatory coin fee for %s in History', (_name, action, actionFormat, subject, feeText) => {
        const entry = normalizeHistoryRow({
            action_index: 12,
            action,
            block_index: 100,
            status: 'invalid: BLOCK_LIMIT',
            action_format: actionFormat,
            ...(action === 'DEPLOY' ? { fee_payment_mode: 1 } : { parent_batch_action_index: 11 }),
        }, {
            chainId: 'litecoin-mainnet',
            address: 'ltc1qhistorysender0000000000000000000000000',
        });
        render(provider(
            {
                getSettings: vi.fn().mockResolvedValue({}),
                listContacts: vi.fn().mockResolvedValue([]),
                verifyAction: vi.fn().mockResolvedValue({ status: 'verified', reason: null }),
            },
            <ActionDetail entry={entry} walletId="wallet-a" onBack={() => {}} />,
        ));
        const notice = screen.getByText(new RegExp(`no room left for this ${subject}`));
        expect(notice).toHaveTextContent('contract fee you paid in LTC');
        expect(notice).toHaveTextContent(feeText);
    });

    it('draws extension explorer actions with bundled logos, never an outside favicon URL', () => {
        const view = render(provider(
            {
                listContacts: vi.fn().mockResolvedValue([]),
                getSettings: vi.fn().mockResolvedValue({}),
            },
            <DetailCard
                entry={{
                    action: 'SEND',
                    actionIndex: '12',
                    blockIndex: 100,
                    chainId: CHAIN,
                    txHash: 'abc123',
                    timestamp: Date.now() / 1000,
                    raw: {},
                }}
                peerCache={{}}
                walletId="wallet-a"
                showFiatInHistory={false}
                fiatCurrency="USD"
            />,
            'extension',
        ));

        const mempool = screen.getByRole('link', { name: /Mempool/ });
        expect(mempool.querySelector('img[data-explorer-logo="mempool"]')).toBeTruthy();
        const imageSources = [...view.container.querySelectorAll('img')]
            .map((image) => image.getAttribute('src'));
        expect(imageSources).not.toEqual(expect.arrayContaining([
            expect.stringMatching(/^https:\/\/(?:mempool\.space|blockstream\.info|litecoinspace\.org|blockchair\.com|www\.blockcypher\.com)/),
        ]));
    });

    it('shows an exact History timestamp in local time', () => {
        const timestamp = Date.parse('2024-01-15T20:30:00Z') / 1000;
        const messaging = {
            listContacts: vi.fn().mockResolvedValue([]),
        };
        const entry = {
            action: 'SEND',
            actionIndex: '12',
            blockIndex: 100,
            chainId: CHAIN,
            timestamp,
            raw: {},
        };
        const expected = formatLocalDateTime(timestamp);

        render(provider(
            messaging,
            <DetailCard
                entry={entry}
                peerCache={{}}
                walletId="wallet-a"
                showFiatInHistory={false}
                fiatCurrency="USD"
            />,
        ));

        expect(screen.getByText(expected)).toBeInTheDocument();
        // On a host whose local zone is UTC the local rendering legitimately
        // ends in UTC, so the absence check only means something elsewhere.
        const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (localZone !== 'UTC' && localZone !== 'Etc/UTC') {
            expect(screen.queryByText(/ UTC$/)).toBeNull();
        }
    });

    it('opens the selected row', () => {
        const onClick = vi.fn();
        render(provider(
            {},
            <ul>
                <EntryRow
                    entry={{
                        key: 'bitcoin-mainnet:12',
                        action: 'SEND',
                        actionIndex: '12',
                        blockIndex: 100,
                        chainId: CHAIN,
                        source: ADDRESS,
                        raw: {},
                    }}
                    selected={false}
                    showConnector={false}
                    onClick={onClick}
                    peerCache={{}}
                    walletId="wallet-a"
                    walletAddresses={new Set([ADDRESS.toLowerCase()])}
                />
            </ul>,
        ));

        fireEvent.click(screen.getByRole('button', { name: /Send.*Confirmed/i }));

        expect(onClick).toHaveBeenCalledOnce();
    });

    it('announces signed settled amounts as sent or received phrases', () => {
        render(provider(
            {},
            <ul>
                <EntryRow
                    entry={{
                        key: 'bitcoin-mainnet:sent',
                        action: 'SEND',
                        actionIndex: '12',
                        blockIndex: 100,
                        chainId: CHAIN,
                        source: ADDRESS,
                        address: ADDRESS,
                        raw: { amount: '2', tick: 'BTC' },
                    }}
                    selected={false}
                    showConnector={false}
                    onClick={() => {}}
                    peerCache={{}}
                    walletId="wallet-a"
                />
                <EntryRow
                    entry={{
                        key: 'bitcoin-mainnet:received',
                        action: 'SEND',
                        actionIndex: '13',
                        blockIndex: 101,
                        chainId: CHAIN,
                        source: 'bc1qsender',
                        address: ADDRESS,
                        raw: { amount: '3.5', tick: 'BTC' },
                    }}
                    selected={false}
                    showConnector={false}
                    onClick={() => {}}
                    peerCache={{}}
                    walletId="wallet-a"
                />
            </ul>,
        ));

        expect(screen.getByLabelText('Sent 2 BTC')).toHaveTextContent('-2 BTC');
        expect(screen.getByLabelText('Received 3.5 BTC')).toHaveTextContent('+3.5 BTC');
    });

    it('keeps a regtest row chip-free and single-line at 360px', () => {
        const widthDescriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
        render(provider(
            {},
            <ul>
                <EntryRow
                    entry={{
                        key: 'litecoin-regtest:12',
                        action: 'SEND',
                        actionIndex: '12',
                        blockIndex: 100,
                        chainId: 'litecoin-regtest',
                        source: 'rltc1qsource',
                        address: 'rltc1qwallet',
                        timestamp: 1787880118,
                        raw: { amount: '2', tick: 'LTC', source: 'rltc1qsource' },
                    }}
                    selected={false}
                    showConnector={false}
                    onClick={() => {}}
                    peerCache={{}}
                    walletId="wallet-a"
                />
            </ul>,
        ));

        const row = screen.getByRole('button', { name: /Receive.*Confirmed/i });
        const rowCss = readFileSync(
            'packages/core/src/shared/components/ActivityRow.module.css',
            'utf8',
        );
        expect(row).toHaveTextContent('Receive');
        expect(row).toHaveTextContent('+2 LTC');
        expect(row).not.toHaveTextContent(/regtest/i);
        expect(row.querySelector('[data-asset-mark]')).not.toBeNull();
        expect(rowCss).toMatch(/\.row\s*\{[^}]*display:\s*grid;[^}]*white-space:\s*nowrap;/s);
        expect(window.innerWidth).toBe(360);

        if (widthDescriptor) Object.defineProperty(window, 'innerWidth', widthDescriptor);
        else Reflect.deleteProperty(window, 'innerWidth');
    });

    it('caps a large recipient preview without creating a nested scroll area', async () => {
        const recipients = Array.from({ length: 25 }, (_, i) => ({
            address: `bc1qrecipient${String(i).padStart(2, '0')}`,
            balance: String(i + 1),
        }));
        const messaging = {
            getDividendRecipients: vi.fn().mockResolvedValue({ recipients }),
            saveContact: vi.fn(),
            listContacts: vi.fn().mockResolvedValue([]),
        };
        const entry = {
            action: 'DIVIDEND',
            actionIndex: '12',
            blockIndex: 100,
            chainId: CHAIN,
            raw: { TICK: 'PEPE' },
        };
        render(provider(
            messaging,
            <DetailCard
                entry={entry}
                peerCache={{}}
                walletId="wallet-a"
                showFiatInHistory={false}
                fiatCurrency="USD"
            />,
        ));

        fireEvent.click(screen.getByRole('button', { name: 'Show Holders' }));

        expect(await screen.findByText('25 holders')).toBeInTheDocument();
        expect(screen.getByText('… and 5 more not shown')).toBeInTheDocument();
        expect(screen.getByText('bc1qrecipient19')).toBeInTheDocument();
        expect(screen.queryByText('bc1qrecipient20')).toBeNull();
        const preview = screen.getByText('bc1qrecipient00').parentElement.parentElement;
        expect(preview.style.overflowY).toBe('');
        expect(preview.style.maxHeight).toBe('');
    });

    it('reports copy failures for receipts, with no copy buttons in Details', async () => {
        Object.defineProperty(document, 'execCommand', {
            configurable: true,
            value: vi.fn(() => false),
        });
        const messaging = {
            listContacts: vi.fn().mockResolvedValue([]),
        };
        const entry = {
            action: 'SEND',
            actionIndex: '12',
            blockIndex: 100,
            chainId: CHAIN,
            txHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff0',
            source: ADDRESS,
            address: ADDRESS,
            raw: {},
        };
        render(provider(
            messaging,
            <DetailCard
                entry={entry}
                peerCache={{}}
                walletId="wallet-a"
                showFiatInHistory={false}
                fiatCurrency="USD"
            />,
        ));

        // Copying lives in the Actions list; Details values carry no copy
        // button of their own (operator ruling 2026-11-13).
        fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
        expect(within(screen.getByRole('tabpanel', { name: 'Details' }))
            .queryAllByRole('button', { name: /copy/i })).toHaveLength(0);

        // Copy receipt is a row of the Actions tab's list (G101).
        fireEvent.click(screen.getByRole('tab', { name: 'Actions' }));
        fireEvent.click(await screen.findByRole('button', { name: /^Copy receipt/ }));
        expect(document.execCommand).toHaveBeenCalledTimes(1);
        expect(await screen.findByText('Copy failed: clipboard unavailable')).toBeInTheDocument();
    });

    it('shows the full transaction hash in Details and builds working explorer destinations', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        const txHash = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff0';
        const entry = {
            action: 'SEND',
            actionIndex: '12',
            blockIndex: 100,
            chainId: CHAIN,
            txHash,
            source: ADDRESS,
            address: ADDRESS,
            raw: {},
        };

        try {
            render(provider(
                { listContacts: vi.fn().mockResolvedValue([]) },
                <DetailCard
                    entry={entry}
                    peerCache={{}}
                    walletId="wallet-a"
                    showFiatInHistory={false}
                    fiatCurrency="USD"
                />,
            ));

            fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
            const details = screen.getByRole('tabpanel', { name: 'Details' });
            expect(details.querySelector(`[title="${txHash}"]`)).toBeTruthy();
            expect(within(details).queryAllByRole('button', { name: /copy/i })).toHaveLength(0);
            expect(writeText).not.toHaveBeenCalled();

            // The explorers are "View on" rows of the Actions tab's list (G101).
            fireEvent.click(screen.getByRole('tab', { name: 'Actions' }));
            expect(screen.getByRole('link', { name: /^View on XChain/ }))
                .toHaveAttribute('href', 'https://explorer.xchain.io/BTC/action/12');
            expect(screen.getByRole('link', { name: /^View on Mempool/ }))
                .toHaveAttribute('href', `https://mempool.space/tx/${txHash}`);
            expect(screen.getByRole('link', { name: /^View on Blockstream/ }))
                .toHaveAttribute('href', `https://blockstream.info/tx/${txHash}`);
        } finally {
            if (clipboardDescriptor) {
                Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
            } else {
                delete navigator.clipboard;
            }
        }
    });

    it('copies a plain-text transaction receipt from the detail menu', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        const txHash = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff0';
        const entry = {
            action: 'SEND',
            actionIndex: '12',
            blockIndex: 100,
            chainId: 'dogecoin-testnet',
            timestamp: 1705350600,
            txHash,
            source: 'private-source',
            address: 'private-wallet-address',
            raw: {
                amount: '15',
                tick: 'DOGE',
                fee: '0.25',
                destination: 'private-destination',
                memo: 'private memo',
            },
        };

        try {
            render(provider(
                { listContacts: vi.fn().mockResolvedValue([]) },
                <DetailCard
                    entry={entry}
                    peerCache={{}}
                    walletId="wallet-a"
                    showFiatInHistory={false}
                    fiatCurrency="USD"
                />,
            ));

            fireEvent.click(await screen.findByRole('button', { name: /^Copy receipt/ }));

            await waitFor(() => expect(writeText).toHaveBeenCalledWith([
                'Date: 2024-01-15T20:30:00.000Z',
                'Chain: Dogecoin Testnet',
                'Amount: 15 DOGE',
                'Network fee: 0.25 DOGE',
                `Transaction ID: ${txHash}`,
                `Explorer: https://explorer.xchain.io/TDOGE/tx/${txHash}`,
            ].join('\n')));
            expect(writeText.mock.calls[0][0]).not.toMatch(/private|memo|wallet-a/i);
            expect(await screen.findByText('Transaction receipt copied.')).toBeInTheDocument();
        } finally {
            if (clipboardDescriptor) {
                Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
            } else {
                delete navigator.clipboard;
            }
        }
    });

    it('copies a receipt when sharing is missing and stays silent when sharing is cancelled', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
        const shareDescriptor = Object.getOwnPropertyDescriptor(navigator, 'share');
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText },
        });
        delete navigator.share;
        const entry = {
            action: 'SEND',
            actionIndex: '12',
            blockIndex: 100,
            chainId: CHAIN,
            timestamp: 1705350600,
            txHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff0',
            raw: { amount: '2', tick: 'BTC', fee: '0.0001' },
        };
        const detail = () => provider(
            { listContacts: vi.fn().mockResolvedValue([]) },
            <DetailCard
                entry={entry}
                peerCache={{}}
                walletId="wallet-a"
                showFiatInHistory={false}
                fiatCurrency="USD"
            />,
        );

        try {
            render(detail());
            fireEvent.click(await screen.findByRole('button', { name: /^Share receipt/ }));

            await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
            expect(await screen.findByText('Transaction receipt copied.')).toBeInTheDocument();

            cleanup();
            writeText.mockClear();
            const share = vi.fn().mockRejectedValue(
                Object.assign(new Error('Share cancelled'), { name: 'AbortError' }),
            );
            Object.defineProperty(navigator, 'share', { configurable: true, value: share });
            render(detail());
            fireEvent.click(await screen.findByRole('button', { name: /^Share receipt/ }));

            await waitFor(() => expect(share).toHaveBeenCalledOnce());
            expect(writeText).not.toHaveBeenCalled();
            expect(screen.queryByText('Transaction receipt copied.')).toBeNull();
            expect(screen.queryByText('Sharing is unavailable.')).toBeNull();
        } finally {
            if (clipboardDescriptor) {
                Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
            } else {
                delete navigator.clipboard;
            }
            if (shareDescriptor) {
                Object.defineProperty(navigator, 'share', shareDescriptor);
            } else {
                delete navigator.share;
            }
        }
    });
});
