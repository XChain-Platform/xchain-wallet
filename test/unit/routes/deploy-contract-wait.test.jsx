// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// A contract publish while the balance service is catching up: the page, the
// host's routes, the quotes and the build are real. The encoder's answer, the
// signature and the chain are stood in for.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor as waitForDom } from '@testing-library/react';
import React from 'react';

const seen = vi.hoisted(() => ({ quote: null }));
vi.mock('../../../packages/core/src/flows/submitAction.js', () => ({ submitAction: vi.fn() }));
vi.mock('../../../packages/core/src/flows/sendToken.js', async (original) => ({
    ...await original(), normalizeSource: (from) => ({ ...from }), assertValidDestination: vi.fn(),
}));
vi.mock('../../../packages/core/src/flows/composeActionForConfirm.js', async (original) => {
    const real = await original();
    const { applyNativeFeePreflight } = await import('../../../packages/core/src/sdk/nativeFeePreflight.js');
    const { composeUpToEncoder } = await import('../../helpers/composeUpToEncoder.js');
    return {
        ...real,
        composeActionForConfirm: composeUpToEncoder(real.composeActionForConfirm, applyNativeFeePreflight, seen),
    };
});

import { submitAction } from '../../../packages/core/src/flows/submitAction.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { DeployContractForm } from '../../../packages/core/src/shared/routes/DeployContractForm.jsx';
import { checkActivityFirst } from '../../../packages/core/src/shared/alertCopy.js';
import { ActionDetail } from '../../../packages/core/src/shared/routes/ActionDetail.jsx';
import { normalizeHistoryRow } from '../../../packages/core/src/shared/utils/historyRow.js';
import { isConfirmActive } from '../../../packages/core/src/shared/hooks/useConfirmAction.js';
import { FROM, GAS_LIMIT, publishBench, scaled } from '../../helpers/deployPublishBench.js';
import { coinReadRefusal } from '../../helpers/trackerRefusals.js';

const FORM_FROM = { ...FROM, id: 'a1', source: 'hd' };
const CATCHING_UP = /still catching up/;
const NOTHING_SENT = /nothing was signed or sent/;
const REFUSED = { supported: true, valid: false, error: 'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)' };

const OWN_LIMIT = 3000;
const waitFor = (check) => waitForDom(check, { timeout: OWN_LIMIT });
const realTimeout = globalThis.setTimeout;
beforeEach(() => {
    submitAction.mockReset();
    seen.quote = null;
    // Waits keep their order and lose their length; waitFor keeps its own limits.
    vi.stubGlobal('setTimeout', (fn, ms, ...args) => realTimeout(
        fn, ms === OWN_LIMIT ? ms : Math.min(Number(ms) || 0, 10), ...args,
    ));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** A publish whose encoder gives each of `answers` in turn, then builds. */
function waitingBench(contract, answers = []) {
    const bench = publishBench({ coin: 'LTC', contract });
    const { createTx } = bench.sdk.encoder;
    bench.asks = 0;
    bench.requests = [];
    Object.defineProperty(bench.sdk, 'encoder', {
        configurable: true,
        value: {
            createTx: async (request) => {
                bench.asks += 1;
                const next = answers.shift();
                if (next) await next();
                return createTx(request);
            },
        },
    });
    return bench;
}

function openPage(bench, over = {}) {
    const routes = {
        planDeploy: 'deploy.plan',
        checkDeployParts: 'deploy.checkParts',
        quoteProtocolFee: 'action.quoteProtocolFee',
        requoteNativeFee: 'action.requoteNativeFee',
        composeForConfirm: 'action.composeForConfirm',
        listPendingDeploys: 'pendingDeploys.listForWallet',
        clearPendingDeploy: 'pendingDeploys.clear',
    };
    const target = {
        getAddressesByChain: async () => ({ [bench.chainId]: [FORM_FROM] }),
        getActiveAddresses: async () => ({ [bench.chainId]: FORM_FROM }),
        getSettings: async () => ({ walletMode: 'full' }),
        signerReady: async () => ({ ready: true }),
        listContractTemplates: async () => ({ templates: [], patterns: [] }),
        getContractExportedMeta: async () => null,
        preflight: async () => ({ verdict: 'pass', findings: [], unverified: [] }),
        ...Object.fromEntries(Object.entries(routes).map(([name, type]) => [name, (req) => bench.ask(type, req)])),
        deployAction: vi.fn(async () => ({ txid: 'signed' })),
        deployChunked: (req) => {
            bench.requests.push(structuredClone(req));
            return bench.ask('action.deployChunked', {
                ...req, waitOpts: { timeout: 40, pollInterval: 5 }, indexPatienceMs: 60, feeRetryMs: 1,
            });
        },
        ...over,
    };
    bench.signed = target.deployAction;
    const messaging = new Proxy(target, { get: (object, name) => (name in object ? object[name] : async () => ({})) });
    return render(
        <MessagingProvider shell="web" messaging={messaging}>
            <DeployContractForm walletId="w" onBack={() => {}} />
        </MessagingProvider>,
    );
}

const settle = (ms = 60) => act(async () => { await new Promise((resolve) => { realTimeout(resolve, ms); }); });
const click = async (page, name) => { await act(async () => { fireEvent.click(page.getByRole('button', { name })); }); await settle(); };
const type = (page, label, value) => act(async () => { fireEvent.change(page.getByLabelText(label), { target: { value } }); });
async function publish(page, code) {
    await waitFor(() => expect(page.getByLabelText('Code source')).toBeInTheDocument());
    await type(page, 'Code source', code);
    await type(page, 'Gas limit', GAS_LIMIT);
    await settle();
    await click(page, 'Publish Contract');
}
const reviewed = (page) => waitFor(() => expect(page.getByTestId('confirm-modal')).toBeInTheDocument());
const refuse = () => { throw coinReadRefusal(); };
/** An answer the test gives when it is ready. */
function held() {
    let give;
    const gate = new Promise((resolve) => { give = resolve; });
    return { answer: () => gate, give: () => act(async () => { give(); }) };
}
const outputs = (quote) => [Number(quote.constructorFees?.chosenLimit.nativeSatsExact ?? quote.requiredFeeSatsExact)];

describe('a one-part publish that waits', () => {
    it('is built with the price of that moment, and Approve asks for the price once more', async () => {
        const bench = waitingBench('startupOne', [
            () => { bench.change = (quote) => scaled(quote, 1.5); refuse(); },
            refuse,
        ]);
        const page = openPage(bench);
        await publish(page, bench.code);
        await reviewed(page);
        await settle();
        expect(bench.asks).toBe(3);
        expect(bench.built).toEqual([outputs(scaled(bench.answers.whole, 1.5))]);
        expect(bench.signed).not.toHaveBeenCalled();

        bench.change = (quote) => scaled(quote, 3);
        await click(page, /^Approve/);
        await waitFor(() => expect(page.getByTestId('confirm-modal')).toHaveTextContent(/fee/i));
        expect(bench.signed).not.toHaveBeenCalled();

        bench.change = (quote) => scaled(quote, 1.5);
        await click(page, /^Approve/);
        await waitFor(() => expect(page.container).toHaveTextContent('Contract published.'));
        expect(bench.signed).toHaveBeenCalledOnce();
        expect(bench.signed.mock.calls[0][0]).toMatchObject({
            payFeeInNativeCoin: true, params: { GAS_LIMIT }, prebuiltPsbt: { psbtHex: 'checked' },
        });
        expect(bench.asks).toBe(3);
    });

    it('ends on a final refusal instead of asking again', async () => {
        const bench = waitingBench('startupOne', [
            () => { bench.change = () => ({ ...REFUSED }); refuse(); },
        ]);
        const page = openPage(bench);
        await publish(page, bench.code);
        await waitFor(() => expect(isConfirmActive()).toBe(false));
        await settle(200);
        expect(page.queryByTestId('confirm-modal')).toBeNull();
        expect(page.container).toHaveTextContent(/gas/i);
        expect(page.container).not.toHaveTextContent(CATCHING_UP);
        expect(bench.asks).toBe(1);
        expect(bench.built).toEqual([]);
        expect(bench.signed).not.toHaveBeenCalled();
    });

    it.each([
        ['the code is edited', (page, bench) => type(page, 'Code source', `${bench.code}\n// edited`)],
        ['the gas limit is edited', (page) => type(page, 'Gas limit', '200000')],
        ['the page is left', async () => { cleanup(); }],
    ])('opens and signs nothing once %s, and asks no more', async (_name, change) => {
        const late = held();
        const bench = waitingBench('startupOne', [refuse, late.answer]);
        const page = openPage(bench);
        await publish(page, bench.code);
        await waitFor(() => expect(bench.asks).toBe(2));
        await change(page, bench);
        await settle();
        expect(isConfirmActive()).toBe(false);
        await late.give();
        await settle(200);
        expect(page.queryByTestId('confirm-modal')).toBeNull();
        expect(bench.asks).toBe(2);
        expect(bench.signed).not.toHaveBeenCalled();
    });

    it('says that nothing was signed or sent when the service stays behind', async () => {
        const start = Date.now();
        let hours = 0;
        vi.spyOn(Date, 'now').mockImplementation(() => start + hours * 3_600_000);
        const bench = waitingBench('startupOne', [refuse, () => { hours = 1; refuse(); }]);
        const page = openPage(bench);
        await publish(page, bench.code);
        await waitFor(() => expect(page.container).toHaveTextContent(CATCHING_UP));
        expect(page.container).toHaveTextContent(NOTHING_SENT);
        expect(bench.asks).toBe(2);
        expect(isConfirmActive()).toBe(false);
        vi.mocked(Date.now).mockRestore();
    });
});

describe('a publish in parts that is refused on the way', () => {
    it.each([['listed', false], ['not readable', true]])(
        'stops, and the next Approve sends only the parts left, with the saved list %s',
        async (_name, unreadable) => {
            const bench = waitingBench('startupParts');
            let failing = false;
            const sign = (stop) => submitAction.mockImplementation(bench.submitter(() => seen.quote, stop));
            const page = openPage(bench, {
                listPendingDeploys: (req) => (failing ? Promise.reject(new Error('locked')) : bench.ask('pendingDeploys.listForWallet', req)),
            });
            await publish(page, bench.code);
            await reviewed(page);
            const priced = () => waitFor(() => expect(page.getByTestId('confirm-fee-protocol')).toHaveTextContent('About'));
            await priced();
            let refusals = 0;
            sign((leg) => { if (leg === 2) { refusals += 1; refuse(); } });
            failing = unreadable;
            await click(page, /^Approve/);
            await waitFor(() => expect(page.getByTestId('confirm-error')).toBeInTheDocument());
            await settle(200);
            expect(refusals).toBe(1);
            expect(bench.requests).toHaveLength(1);
            expect(bench.paid.map(([leg]) => leg)).toEqual([0, 1]);
            expect(page.getByTestId('confirm-error')).not.toHaveTextContent(NOTHING_SENT);
            const shown = page.getByTestId('confirm-modal').textContent;
            expect(shown.split(checkActivityFirst()).length - 1).toBe(1);
            expect(shown).not.toMatch(CATCHING_UP);

            sign();
            await priced();
            await click(page, /^Approve/);
            await waitFor(() => expect(page.container).toHaveTextContent('Contract published.'));
            expect(bench.paid.map(([leg]) => leg)).toEqual([0, 1, 2, 3, 'final']);
            expect(bench.requests).toHaveLength(2);
            for (const request of bench.requests) {
                expect(Number(request.approvedNativeFeeSats)).toBeGreaterThan(0);
            }
        },
    );
});

describe('a publish in parts whose first part is refused', () => {
    it('says once that the service is behind and that nothing was sent, then sends each part once', async () => {
        const bench = waitingBench('startupParts');
        const sign = (stop) => submitAction.mockImplementation(bench.submitter(() => seen.quote, stop));
        const page = openPage(bench);
        const priced = () => waitFor(() => expect(page.getByTestId('confirm-fee-protocol')).toHaveTextContent(/^About [\d.]+ LTC in all/));
        await publish(page, bench.code);
        await reviewed(page);
        await priced();
        sign(refuse);
        await click(page, /^Approve/);
        await waitFor(() => expect(page.getByTestId('confirm-error')).toHaveTextContent(CATCHING_UP));
        await settle(200);
        const shown = page.getByTestId('confirm-modal').textContent;
        expect(shown.match(new RegExp(CATCHING_UP, 'g'))).toHaveLength(1);
        expect(shown.match(new RegExp(NOTHING_SENT, 'g'))).toHaveLength(1);
        expect(shown).not.toContain(checkActivityFirst());
        expect(bench.paid).toBeUndefined();

        sign();
        await priced();
        await click(page, /^Approve/);
        await waitFor(() => expect(page.container).toHaveTextContent('Contract published.'));
        expect(bench.paid.map(([leg]) => leg)).toEqual([0, 1, 2, 3, 'final']);
    });
});

describe('a publish that waited and then stops at its limit', () => {
    it('names the limit once, prices what is left, and sends no part twice', async () => {
        const bench = waitingBench('startupParts');
        const sign = (stop) => submitAction.mockImplementation(bench.submitter(() => seen.quote, stop));
        const page = openPage(bench);
        const fee = () => page.getByTestId('confirm-fee-protocol');
        const stop = () => page.getByTestId('confirm-error');
        await publish(page, bench.code);
        await reviewed(page);
        await waitFor(() => expect(fee()).toHaveTextContent(/^About [\d.]+ LTC in all/));

        sign((leg) => { if (leg === 2) refuse(); });
        await click(page, /^Approve/);
        await waitFor(() => expect(stop()).toHaveTextContent('2 of 5 transactions have already been sent'));
        await waitFor(() => expect(fee()).toHaveTextContent(/^About [\d.]+ LTC for the transactions still to send/));

        sign((leg) => { if (leg === 3) bench.change = (quote) => scaled(quote, 1.6); });
        await click(page, /^Approve/);
        await waitFor(() => expect(stop()).toHaveTextContent('The protocol fee is now higher than you approved'));
        await settle(200);
        const shown = page.getByTestId('confirm-modal').textContent;
        expect(shown.split('The protocol fee is now higher').length - 1).toBe(1);
        expect(shown).not.toMatch(CATCHING_UP);
        expect(shown).not.toMatch(NOTHING_SENT);
        expect(stop()).toHaveTextContent('4 of 5 transactions have already been sent');
        expect(fee()).toHaveTextContent(/^About [\d.]+ LTC for the transactions still to send/);
        expect(bench.paid.map(([leg]) => leg)).toEqual([0, 1, 2, 3]);

        sign();
        await click(page, /^Approve/);
        await waitFor(() => expect(page.container).toHaveTextContent('Contract published.'));
        expect(bench.paid.map(([leg]) => leg)).toEqual([0, 1, 2, 3, 'final']);
        expect(bench.requests).toHaveLength(3);
    });
});

describe('a publish that waited, opened in History', () => {
    it.each([
        ['reverted', 'error', 'This contract action failed. Reason: Closed'],
        ['invalid: BLOCK_LIMIT', 'warn', 'The network fee, and the contract fee you paid in LTC, are already spent.'],
        ['valid', 'done', null],
    ])('shows how %s ended, from the block and not from the wait', async (status, state, words) => {
        const bench = waitingBench('startupOne', [refuse]);
        const page = openPage(bench);
        await publish(page, bench.code);
        await reviewed(page);
        await settle();
        await click(page, /^Approve/);
        await waitFor(() => expect(page.container).toHaveTextContent('Contract published.'));
        expect(bench.asks).toBe(2);
        const { txid } = await bench.signed.mock.results[0].value;
        cleanup();
        const entry = normalizeHistoryRow({
            action_index: 12, action: 'DEPLOY', action_format: 0, block_index: 100, tx_hash: txid, status,
        }, { chainId: bench.chainId, address: FORM_FROM.address });
        const target = { getActionByIndex: async () => ({ data: { error_message: 'Closed' } }), getSettings: async () => ({}) };
        const history = render(
            <MessagingProvider shell="web" messaging={new Proxy(target, { get: (object, name) => object[name] || (async () => []) })}>
                <ActionDetail entry={entry} walletId="w" onBack={() => {}} />
            </MessagingProvider>,
        );
        await settle();
        const steps = history.getByRole('list', { name: 'Transaction Status' }).querySelectorAll('li');
        expect([...steps].map((step) => step.dataset.state)).toEqual(['done', 'done', 'done', state]);
        if (words) expect(history.container).toHaveTextContent(words);
        else expect(history.container).not.toHaveTextContent('This contract action');
        expect(history.container).not.toHaveTextContent(CATCHING_UP);
    });
});
