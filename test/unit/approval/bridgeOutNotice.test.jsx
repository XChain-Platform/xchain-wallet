// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// @vitest-environment jsdom

// The transfer form and a website request, each through the wallet host's own
// pre-flight and the real SDK. Only the explorer's answers are stubbed.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createBackgroundHost } from '../../../packages/extension/src/background/createBackgroundHost.js';
import { CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS } from '../../../packages/core/src/flows/protocolActivations.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { SDKRegistry } from '../../../packages/core/src/sdk/SDKRegistry.js';
import { adaptXChainSDK } from '../../../packages/core/src/sdk/defaultFactory.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { injectApprovalAdapter } from '../../../packages/core/src/shared/approval/adapter.js';
import { SignApproval } from '../../../packages/core/src/shared/approval/SignApproval.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { BridgeMoveForm } from '../../../packages/core/src/shared/routes/BridgeMoveForm.jsx';
import { requireSdkDeep, sdkInstalled } from '../../helpers/sdkDeepPaths.js';
import { slowTimeout } from '../../helpers/testEnvSpeed.js';
import { batchStepDetails } from '../../helpers/batchStepDetails.js';
import { CLOSED, batchAnswer, refusedAlone, sdkFinding } from '../../helpers/bridgeOutReports.js';
import { memCollection } from '../background/_addressesByChainFixture.js';

const MAINNET = "Sending tokens to another chain isn't open on mainnet yet. Tokens already on another chain can still be sent back.";
const TEST_NETWORK = "Sending tokens to another chain isn't open on this network yet. Tokens already on another chain can still be sent back.";
const WAIT = { timeout: slowTimeout(15000) };
const LIMIT = slowTimeout(40000);
const START = CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS;
const TICKER = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' };
const ADDRESSES = {
    'bitcoin-mainnet': 'bc1qdevmock02aa',
    'litecoin-mainnet': 'ltc1qdevmock02cc',
    'dogecoin-mainnet': 'Ddevmock02bb',
};

const ACCEPTED = { supported: true, valid: true, status: 'valid' };

/** The host's pre-flight for one chain, at one height, with the dry run's answer and the SDK's own findings. */
function preflightAt(chainId, height, dryRun = ACCEPTED, sdkFindings = []) {
    const XChainSDK = requireSdkDeep('xchainSdkIndex').XChainSDK;
    const registry = new SDKRegistry({ chainRegistry: defaultRegistry(), sdkFactory: adaptXChainSDK(XChainSDK) });
    const sdk = registry.get(chainId);
    sdk.explorer.get = async () => { throw new Error('unexpected explorer read'); };
    sdk.explorer.getPreflight = async () => dryRun;
    sdk.explorer.getStatus = async () => ({ last_block: { [sdk.explorer.coin]: height } });
    sdk.explorer.getToken = async (tick) => ({
        tick, info: { tick, decimals: 8 }, supply: { max: '0', current: '1000', decimals: 8 },
    });
    sdk.explorer.getBalances = async () => ({
        data: ['XCHAIN', 'JDOG', 'BTC.JDOG'].map((tick) => ({ tick, quantity: '1000', divisibility: 8 })),
    });
    sdk.getAddress = async () => ({ balances: { confirmed: '5' } });
    const report = sdk.preflight.bind(sdk);
    sdk.preflight = async (...args) => {
        const result = await report(...args);
        return { ...result, findings: [...sdkFindings, ...result.findings] };
    };
    const host = createBackgroundHost({
        vault: {
            wallets: memCollection(),
            accounts: memCollection(),
            addresses: memCollection(),
            signers: memCollection(),
            pendingTxs: memCollection(),
            settings: {
                async get() { return { schemaVersion: 1, activeNetwork: 'mainnet', fees: {}, ads: { perChain: {} } }; },
                async put() {},
            },
        },
        chainRegistry: defaultRegistry(),
        sdkRegistry: { get: () => sdk },
        signerPool: { get: () => null, has: () => false },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    });
    return vi.fn(async (request) => {
        const response = await host.handle({ type: 'action.preflight', request });
        if (!response.ok) throw new Error(response.error?.message || 'pre-flight failed');
        return response.result;
    });
}

function openRequest(chainId, actionString, preflight, quote = { supported: true, valid: true, requiredFeeSats: 100000 }) {
    const source = `source-${chainId}`;
    injectApprovalAdapter({
        listWallets: async () => [{ id: 'wallet-1', name: 'Wallet 1' }],
        fetchApproval: async () => null,
        resolveApproval: async () => ({ approved: true }),
        getAddressBalances: async () => ({ native: null, tokens: [] }),
        getTokenInfo: async () => null,
        getAddressesByChain: async () => ({ [chainId]: [{ address: source }] }),
        getSettings: async () => ({ walletMode: 'full' }),
        parsePsbt: async () => { throw new Error('not used'); },
        requoteNativeFee: async () => quote,
        preflight,
        describeAction: async () => ({ summary: 'Bridge transfer.', details: batchStepDetails(actionString), warnings: [] }),
        parseCoSign: async () => { throw new Error('not used'); },
    });
    render(
        <SignApproval
            id="bridge-request"
            kind="signAction"
            payload={{
                origin: 'https://app.example',
                chainId,
                action: actionString.split('|')[0],
                actionString,
                payload: { from: { address: source } },
            }}
            onReject={() => {}}
        />,
    );
}

function openForm(chainId, tick, destChainId, preflight) {
    publishWalletModes({ wallets: [{ id: 'w', walletMode: 'full' }], activeWalletId: 'w' });
    const byChain = Object.fromEntries([chainId, destChainId].map((id) => [id, [{
        id: `a-${id}`, address: ADDRESSES[id], publicKey: '02aa', derivationPath: "m/84'/0'/0'/0/0", source: 'hd',
    }]]));
    const known = {
        getAddressesByChain: async () => byChain,
        getActiveAddresses: async () => ({}),
        getNewestAddress: async (_wallet, id) => byChain[id]?.[0] || null,
        getWalletBalances: async () => Object.fromEntries(Object.entries(byChain).map(([id, [a]]) => [id, [{
            address: a.address, balances: { tokens: [{ tick, quantity: 10e8, divisibility: 8 }] },
        }]])),
        getSettings: async () => ({}),
        listWallets: async () => [{ id: 'w', name: 'W', walletMode: 'full' }],
        signerReady: async () => ({ ready: true }),
        getSignerStatus: async () => ({ status: 'unlocked' }),
        composeForConfirm: vi.fn(async ({ actionData: { action, params } }) => ({
            psbt: 'aa00',
            encoding: 'psbt',
            chainId,
            version: Number(params.VERSION),
            actionString: [action, params.VERSION, ...['TICK', 'DEST_COIN', 'DEST_ADDRESS', 'BTC_ADDRESS', 'ORIGIN_ADDRESS', 'AMOUNT']
                .filter((field) => params[field] !== undefined).map((field) => params[field])].join('|'),
        })),
        preflight,
    };
    const messaging = new Proxy(known, {
        get: (target, prop) => (prop in target || typeof prop !== 'string' ? target[prop] : async () => null),
    });
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <BridgeMoveForm walletId="w" initialChainId={chainId} initialTick={tick} onBack={() => {}} />
        </MessagingProvider>,
    );
    return known;
}

async function reviewForm(chainId, tick, destChainId, preflight) {
    const known = openForm(chainId, tick, destChainId, preflight);
    await waitFor(() => expect(screen.getByLabelText('Receive at')).toHaveValue(ADDRESSES[destChainId]), WAIT);
    fireEvent.change(screen.getByLabelText(/^Amount/i), { target: { value: '1' } });
    fireEvent.submit(screen.getByLabelText('Receive at').closest('form'));
    await waitFor(() => expect(known.composeForConfirm).toHaveBeenCalled(), WAIT);
    return known;
}

/** The status notice once the check has answered. */
async function settledStatus() {
    await waitFor(() => {
        const status = screen.queryByTestId('confirm-status');
        expect(status).not.toBeNull();
        expect(status.getAttribute('data-state')).not.toBe('checking');
    }, WAIT);
    return screen.getByTestId('confirm-status');
}

async function expectNotice(text, boxes = 1) {
    const status = await settledStatus();
    expect(status).toHaveTextContent(text);
    expect(screen.getAllByRole('checkbox', { name: /Sign anyway/ })).toHaveLength(boxes);
    expect(screen.getByTestId('confirm-reject')).toBeEnabled();
    expect(screen.getByTestId('confirm-approve')).toBeEnabled();
    // With more than one box, each box repeats the line it answers.
    expect(status.textContent.split(text)).toHaveLength(boxes === 1 ? 2 : 2 * boxes + 1);
    // The wallet mode and the protocol fee quote load before the check is asked about.
    await waitFor(() => {
        fireEvent.click(screen.getByTestId('confirm-approve'));
        expect(screen.getByTestId('confirm-blocked')).toHaveAttribute('data-reason', 'signAnyway');
    }, WAIT);
    for (const box of screen.getAllByRole('checkbox', { name: /Sign anyway/ })) fireEvent.click(box);
    expect(screen.queryByText('Tick Sign anyway to approve it.')).toBeNull();
}

async function expectNoNotice() {
    const status = await settledStatus();
    expect(status).not.toHaveTextContent('Sending tokens to another chain');
    expect(screen.queryByRole('checkbox', { name: /Sign anyway/ })).toBeNull();
}

afterEach(() => {
    cleanup();
    resetWalletModes();
    __clearTokenInfoCache();
});

describe.skipIf(!sdkInstalled())('the transfer form at the start height', () => {
    it.each([
        ['bitcoin-mainnet', 'XCHAIN', 'dogecoin-mainnet'],
        ['litecoin-mainnet', 'JDOG', 'dogecoin-mainnet'],
        ['dogecoin-mainnet', 'JDOG', 'bitcoin-mainnet'],
    ])('from %s, %s to %s shows the notice with Sign anyway', async (chainId, tick, destChainId) => {
        await reviewForm(chainId, tick, destChainId, preflightAt(chainId, START[chainId]));
        await expectNotice(MAINNET);
    }, LIMIT);

    it.each([
        ['bitcoin-mainnet', 'XCHAIN', 'litecoin-mainnet', 0],
        ['bitcoin-mainnet', 'JDOG', 'dogecoin-mainnet', 3],
        ['litecoin-mainnet', 'JDOG', 'dogecoin-mainnet', 3],
        ['dogecoin-mainnet', 'JDOG', 'bitcoin-mainnet', 3],
    ])('from %s, %s to %s shows one notice when the SDK and the network refuse', async (chainId, tick, destChainId, version) => {
        const finding = sdkFinding({ version, targetHeight: START[chainId] });
        await reviewForm(chainId, tick, destChainId, preflightAt(chainId, START[chainId], refusedAlone, [finding]));
        await expectNotice(MAINNET);
    }, LIMIT);

    it.each([
        ['litecoin-mainnet', 'XCHAIN', 'bitcoin-mainnet', 0],
        ['dogecoin-mainnet', 'BTC.JDOG', 'bitcoin-mainnet', 0],
        ['bitcoin-mainnet', 'XCHAIN', 'dogecoin-mainnet', -1],
    ])('from %s, %s to %s at start %i has no notice', async (chainId, tick, destChainId, offset) => {
        await reviewForm(chainId, tick, destChainId, preflightAt(chainId, START[chainId] + offset));
        await expectNoNotice();
    }, LIMIT);
});

describe.skipIf(!sdkInstalled())('a website request at the start height', () => {
    it.each(Object.keys(START))('to send a token out from %s shows the notice with Sign anyway', async (chainId) => {
        const to = chainId.startsWith('dogecoin') ? 'BTC' : 'DOGE';
        openRequest(chainId, `XBRIDGE|3|JDOG|${to}|address|1`, preflightAt(chainId, START[chainId]));
        await expectNotice(chainId.endsWith('-mainnet') ? MAINNET : TEST_NETWORK);
    }, LIMIT);

    it.each(Object.keys(START))('to send a token out from %s before the start has no notice', async (chainId) => {
        const to = chainId.startsWith('dogecoin') ? 'BTC' : 'DOGE';
        openRequest(chainId, `XBRIDGE|3|JDOG|${to}|address|1`, preflightAt(chainId, START[chainId] - 1));
        await expectNoNotice();
    }, LIMIT);

    it.each(Object.keys(START))('to send a token home from %s has no notice', async (chainId) => {
        const ticker = TICKER[chainId.split('-')[0]];
        const home = ticker === 'BTC' ? 'XBRIDGE|4|LTC.JDOG|address|1' : 'XBRIDGE|1|address|1';
        openRequest(chainId, home, preflightAt(chainId, START[chainId]));
        await expectNoNotice();
    }, LIMIT);

    describe.each(Object.keys(START))('on %s', (chainId) => {
        const own = TICKER[chainId.split('-')[0]];
        const other = own === 'BTC' ? 'LTC' : 'BTC';
        const height = START[chainId];
        const words = chainId.endsWith('-mainnet') ? MAINNET : TEST_NETWORK;
        const orderWords = `Trades between two chains aren't open on ${chainId.endsWith('-mainnet') ? 'mainnet' : 'this network'} yet.`;
        const orderClosed = 'invalid: GET_COIN (cross-chain not enabled)';
        const outgoing = `XBRIDGE|3|JDOG|${other}|address|1`;
        const order = `ORDER|0|${own}|JDOG|1||${other}|XCHAIN|2|||99999999`;
        const goingHome = `XBRIDGE|4|${other}.JDOG|address|1`;
        const finding = (fields) => sdkFinding({ version: 3, targetHeight: height, ...fields });

        it('shows one notice for a refused transfer', async () => {
            openRequest(chainId, outgoing, preflightAt(chainId, height, refusedAlone, [finding()]));
            await expectNotice(words);
        }, LIMIT);

        it('shows one notice for a refused batch command', async () => {
            openRequest(chainId, `BATCH|0|${goingHome};${outgoing}`, preflightAt(
                chainId, height, batchAnswer('valid', CLOSED), [finding({ commandIndex: 1 })],
            ));
            await expectNotice(words);
        }, LIMIT);

        it('shows one notice for a transfer the network accepts', async () => {
            openRequest(chainId, outgoing, preflightAt(chainId, height, ACCEPTED, [finding({ accepted: true })]));
            await expectNotice(words);
        }, LIMIT);

        it('treats a refused coin fee quote as it treats one for an order', async () => {
            const page = async (actionString, status, notice) => {
                const refused = { supported: true, valid: false, status, error: status };
                openRequest(chainId, actionString, preflightAt(chainId, height, refused), refused);
                const box = await settledStatus();
                for (const input of screen.getAllByRole('checkbox', { name: /Sign anyway/ })) fireEvent.click(input);
                if (own !== 'BTC') await screen.findByText(`${notice} Nothing was signed or sent.`, {}, WAIT);
                fireEvent.click(screen.getByTestId('confirm-approve'));
                const state = {
                    status: box.textContent.split(notice).join('NOTICE'),
                    page: document.body.textContent.split(notice).join('NOTICE'),
                    blocked: screen.queryByTestId('confirm-blocked')?.getAttribute('data-reason') ?? null,
                };
                cleanup();
                return state;
            };
            const transfer = await page(outgoing, CLOSED, words);
            expect(transfer.page).toContain('NOTICE');
            expect(transfer).toEqual(await page(order, orderClosed, orderWords));
        }, LIMIT * 2);
    });

    it('asks once for each outgoing command of a batch', async () => {
        const chainId = 'bitcoin-mainnet';
        openRequest(
            chainId,
            'BATCH|0|XBRIDGE|0|DOGE|address|1;XBRIDGE|4|LTC.JDOG|address|1;XBRIDGE|3|JDOG|LTC|address|1',
            preflightAt(chainId, START[chainId]),
        );
        await expectNotice(MAINNET, 2);
    }, LIMIT);
});
