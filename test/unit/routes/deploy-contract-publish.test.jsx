// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A multipart publish from the page through the host's routes to the run, over
// the platform's recorded answers. Only the encoder, the signature and the
// chain are stood in for.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, getConfig, render, waitFor, within } from '@testing-library/react';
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
import { createPendingDeploy } from '../../../packages/core/src/schemas/pendingDeploy.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { DeployContractForm } from '../../../packages/core/src/shared/routes/DeployContractForm.jsx';
import { FROM, GAS_LIMIT, publishBench, scaled, withoutCoinPrice } from '../../helpers/deployPublishBench.js';

const FORM_FROM = { ...FROM, id: 'a1', source: 'hd' };
const SECOND = { ...FROM, id: 'a2', address: 'addr-2', source: 'hd' };
const AFTER = 900_000_000;
const RUNNING = 'A publish of this code from this address is already running.';
const OPEN = 'A publish of this code from this address has sent its last part. Go back and tap Resume Publishing to finish it.';
const CHANGE = 'To publish again, change the code or use another address.';
const ONCE = `This address has already published or tried to publish this code, and the network accepts it only once. ${CHANGE}`;
const NOT_CHECKED = "The wallet couldn't check whether this code was already published from this address.";
const TRY_AGAIN = "Couldn't complete this request. Try again.";
const LOAD = { supported: true, valid: false, error: 'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)' };
const VERSION = { supported: true, valid: false, error: 'invalid: VERSION (unknown)' };
const GAS_FUNDS = { supported: true, valid: false, error: 'invalid: insufficient funds (GAS)' };
const BUSY = { supported: true, valid: false, busy: true, error: 'fee quote busy' };

const realTimeout = globalThis.setTimeout;
beforeEach(() => {
    submitAction.mockReset();
    seen.quote = null;
    // The page's and the run's waits keep their order and lose their length; waitFor keeps its own limits.
    const own = [3000, getConfig().asyncUtilTimeout];
    vi.stubGlobal('setTimeout', (fn, ms, ...args) => realTimeout(
        fn, own.includes(ms) ? ms : Math.min(Number(ms) || 0, 10), ...args,
    ));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** The page over one bench; `over` replaces single messages. */
function openPage(bench, over = {}) {
    const routes = {
        planDeploy: 'deploy.plan',
        checkDeployParts: 'deploy.checkParts',
        quoteProtocolFee: 'action.quoteProtocolFee',
        listPendingDeploys: 'pendingDeploys.listForWallet',
        clearPendingDeploy: 'pendingDeploys.clear',
    };
    const target = {
        getAddressesByChain: async () => ({ [bench.chainId]: [FORM_FROM, SECOND] }),
        getActiveAddresses: async () => ({ [bench.chainId]: FORM_FROM }),
        getSettings: async () => ({ walletMode: 'full' }),
        signerReady: async () => ({ ready: true }),
        listContractTemplates: async () => ({ templates: [], patterns: [] }),
        getContractExportedMeta: async () => null,
        ...Object.fromEntries(Object.entries(routes).map(([name, type]) => [name, (req) => bench.ask(type, req)])),
        deployChunked: (req) => {
            bench.requests = [...(bench.requests || []), structuredClone(req)];
            return bench.ask('action.deployChunked', {
                ...req, waitOpts: { timeout: 40, pollInterval: 5 }, indexPatienceMs: bench.patienceMs || 60, feeRetryMs: 1,
            });
        },
        ...over,
    };
    const messaging = new Proxy(target, { get: (object, name) => (name in object ? object[name] : async () => ({})) });
    return render(
        <MessagingProvider shell="web" messaging={messaging}>
            <DeployContractForm walletId="w" onBack={() => {}} />
        </MessagingProvider>,
    );
}

const settle = (ms = 40) => act(async () => { await new Promise((resolve) => { realTimeout(resolve, ms); }); });
const click = async (page, name) => { await act(async () => { fireEvent.click(page.getByRole('button', { name })); }); await settle(); };
async function fill(page, code, params) {
    await waitFor(() => expect(page.getByLabelText('Code source')).toBeInTheDocument());
    await act(async () => {
        fireEvent.change(page.getByLabelText('Code source'), { target: { value: code } });
        if (!page.getByLabelText('Gas limit').disabled) fireEvent.change(page.getByLabelText('Gas limit'), { target: { value: GAS_LIMIT } });
        if (params) fireEvent.change(page.getByLabelText('Constructor params'), { target: { value: params } });
    });
    await settle();
}
const review = async (page) => {
    await click(page, 'Publish Contract');
    await waitFor(() => expect(page.getByTestId('confirm-modal')).toBeInTheDocument(), { timeout: 3000 });
};
const priced = (page) => waitFor(() => expect(page.getByTestId('confirm-fee-protocol')).toHaveTextContent('About'), { timeout: 3000 });
const refused = (page, text) => waitFor(() => expect(page.getByTestId('confirm-refusal')).toHaveTextContent(text), { timeout: 3000 });
const stoppedWith = (page, text) => waitFor(() => expect(page.getByTestId('confirm-error')).toHaveTextContent(text), { timeout: 3000 });
const published = (page) => waitFor(() => expect(page.container).toHaveTextContent('Contract published.'), { timeout: 3000 });
const approve = (page) => click(page, /^Approve/);

const legs = (bench) => (bench.paid || []).map(([leg]) => leg);
const records = (bench) => [...bench.store.values()];
const finals = () => submitAction.mock.calls.map(([opts]) => opts.actionData.params).filter((p) => p.VERSION === '2');
const sign = (bench, stop) => submitAction.mockImplementation(bench.submitter(() => seen.quote, stop));
const litecoin = (extra) => {
    const bench = publishBench({ coin: 'LTC', contract: 'startupParts', ...extra });
    sign(bench);
    return bench;
};
/** A saved publish of the bench's source, as an earlier session left it. */
function save(bench, over = {}) {
    const record = {
        ...createPendingDeploy({
            walletId: 'w', chainId: bench.chainId, sourceAddress: FROM.address, codeHash: bench.plan.codeHash,
            code: bench.code, totalChunks: bench.plan.totalChunks, name: 'Big',
            assembleParams: { VERSION: '2', CODE_HASH: bench.plan.codeHash, GAS_LIMIT },
        }),
        ...over,
    };
    bench.store.set(record.id, structuredClone(record));
    return record;
}
/** Every part on chain and saved, and the final part too unless told otherwise. */
function saveSent(bench, over = {}) {
    bench.plan.parts.forEach((_, index) => bench.sent.set(`tx${900 + index}`, index));
    bench.sent.set('tx950', 'final');
    return save(bench, {
        stage: 'assembling', deployTxid: 'tx950',
        chunks: bench.plan.parts.map((_, index) => ({ index, txid: `tx${900 + index}`, actionIndex: String(900 + index) })),
        ...over,
    });
}

describe('a second Approve', () => {
    it.each([
        ['other parameters', { assembleParams: { VERSION: '2', CODE_HASH: 'x', GAS_LIMIT: '50000', CONSTRUCTOR_PARAMS: ['first', '1'] } }],
        ['another address', { sourceAddress: 'addr-2' }],
    ])('starts fresh after a stop before any part, and leaves a saved publish with %s alone', async (_name, over) => {
        const bench = litecoin();
        const older = save(bench, over);
        const page = openPage(bench);
        await fill(page, bench.code, 'second|2');
        await review(page);
        await priced(page);
        bench.change = () => ({ ...BUSY });
        await approve(page);
        await stoppedWith(page, "The protocol fee couldn't be checked. Try again. Nothing was sent.");
        expect(records(bench)).toEqual([older]);
        expect(bench.sent.size).toBe(0);
        expect(submitAction).not.toHaveBeenCalled();

        bench.change = (quote) => quote;
        await priced(page);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(finals()).toEqual([expect.objectContaining({ GAS_LIMIT, CONSTRUCTOR_PARAMS: ['second', '2'] })]);
        expect(records(bench)[0]).toEqual(older);
        expect(records(bench)).toHaveLength(2);
    });

    it.each([['listed', false], ['not readable', true]])('finishes its own saved publish when the saved list is %s', async (_name, unreadable) => {
        const bench = litecoin();
        let failing = false;
        const quoteProtocolFee = vi.fn((req) => bench.ask('action.quoteProtocolFee', req));
        const page = openPage(bench, {
            quoteProtocolFee,
            listPendingDeploys: (req) => (failing ? Promise.reject(new Error('locked')) : bench.ask('pendingDeploys.listForWallet', req)),
        });
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        sign(bench, (leg) => { if (leg === 2) throw new Error('interrupted'); });
        failing = unreadable;
        await approve(page);
        await waitFor(() => expect(page.getByTestId('confirm-error')).toBeInTheDocument());
        expect(legs(bench)).toEqual([0, 1]);
        const [{ id }] = records(bench);
        // Priced as the saved publish it is, for the parts still to send.
        await waitFor(() => expect(quoteProtocolFee.mock.lastCall[0]).toMatchObject({ resumeId: id }));

        sign(bench);
        await priced(page);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(records(bench).map((record) => [record.id, record.stage])).toEqual([[id, 'done']]);
    });

    it('from a new review of the same publish still finishes it when the saved list is not readable', async () => {
        const bench = litecoin();
        const page = openPage(bench, { listPendingDeploys: () => Promise.reject(new Error('locked')) });
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        sign(bench, (leg) => { if (leg === 1) throw new Error('interrupted'); });
        await approve(page);
        await click(page, 'Reject');
        sign(bench);
        await review(page);
        await priced(page);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(records(bench)).toHaveLength(1);
    });
});

describe('start-up code that failed', () => {
    it.each([
        'invalid: constructor state write failed: SEND: invalid: insufficient funds',
        'invalid: constructor state write failed: invalid: no current oracle price',
        'invalid: constructor failed: contract needs more than 250000 gas to load',
        'out_of_resource',
    ])('ends the publish whatever its status goes on to say: %s', async (status) => {
        const bench = litecoin();
        bench.final = () => ({ status, assembly_status: status, deployed_contract_index: null, block_index: AFTER });
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await refused(page, `The contract's start-up code failed, so no contract was created. ${CHANGE} The 5 parts already sent stay paid.`);
        expect(records(bench)[0]).toMatchObject({ stage: 'failed', failureCode: 'constructor-failed', partsUsed: true });

        cleanup();
        const again = openPage(bench);
        await waitFor(() => expect(again.container).toHaveTextContent("The contract's start-up code failed"));
        expect(again.queryByRole('button', { name: 'Resume Publishing' })).toBeNull();
        await fill(again, bench.code);
        await review(again);
        await refused(again, CHANGE);
        await approve(again);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });
});

describe('a change on the page', () => {
    async function paused(bench) {
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        sign(bench, (leg) => { if (leg === 1) throw new Error('interrupted'); });
        await approve(page);
        await waitFor(() => expect(page.getByTestId('confirm-error')).toHaveTextContent('Unfinished publish: 1 of 5 transactions'));
        await click(page, 'Reject');
        expect(page.getByLabelText('Gas limit')).toBeDisabled();
        sign(bench);
        return page;
    }

    it('of the code lets go of the saved publish, which keeps its Resume', async () => {
        const bench = litecoin();
        const page = await paused(bench);
        const [held] = records(bench);
        const other = `${bench.code}\n// other`;
        await fill(page, other);
        expect(page.getByLabelText('Gas limit')).not.toBeDisabled();
        expect(page.getByLabelText('Constructor params')).not.toBeDisabled();
        expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument();

        await review(page);
        await priced(page);
        await approve(page);
        await waitFor(() => expect(bench.requests).toHaveLength(2));
        expect(bench.requests[1]).toMatchObject({ code: other });
        expect(bench.requests[1].resumeId).toBeUndefined();
        expect(bench.requests[1].publishId).not.toBe(held.id);
        expect(bench.store.get(held.id)).toEqual(held);
    });

    it('of the address lets go of it too, and Resume goes back to the address that started it', async () => {
        const bench = litecoin();
        const page = await paused(bench);
        const [held] = records(bench);
        await act(async () => { fireEvent.click(page.getAllByRole('button', { name: /^From/ })[0]); });
        await click(page, 'Choose source address');
        await waitFor(() => expect(page.getAllByText(/addr-2/).length).toBeGreaterThan(0));
        await act(async () => { fireEvent.click(page.getAllByText(/addr-2/)[0]); });
        await settle();
        expect(page.getByLabelText('Gas limit')).not.toBeDisabled();

        await click(page, 'Resume Publishing');
        expect(page.getByLabelText('Gas limit')).toBeDisabled();
        await review(page);
        await priced(page);
        await approve(page);
        await published(page);
        expect(bench.requests[1]).toMatchObject({ resumeId: held.id, from: { address: FROM.address } });
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });
});

describe('parts that are used up', () => {
    const saved = (stage, failureCode, partsUsed = true) => ({ stage, failureCode, partsUsed, deployTxid: 'tx950' });
    it.each([
        ['done', saved('done', null), ONCE],
        ['done, saved before the wallet kept the verdict', { ...saved('done', null), partsUsed: undefined, contractActionIndex: '950' }, ONCE],
        ['ended by its start-up code', saved('failed', 'constructor-failed'), CHANGE],
        ['refused with its final part', saved('failed', 'final-part-refused'), CHANGE],
    ])('stop the review of the same code: %s', async (_name, over, text) => {
        const bench = litecoin();
        saveSent(bench, over);
        bench.final = () => ({ status: 'valid', block_index: AFTER });
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await refused(page, text);
        await approve(page);
        expect(bench.requests).toBeUndefined();
    });

    it('stop the run before its first part when the publish ended after the review', async () => {
        const bench = litecoin();
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        saveSent(bench, saved('done', null));
        await approve(page);
        await refused(page, `${ONCE} Nothing was sent.`);
        expect(submitAction).not.toHaveBeenCalled();
        expect(records(bench)).toHaveLength(1);
    });

    it.each([
        ['made its contract below the height', saved('done', null, false), 'tx950'],
        ['belongs to another address', { ...saved('done', null), sourceAddress: 'addr-2' }],
        ['has other code', { ...saved('done', null), codeHash: 'cd'.repeat(32) }],
        ['was refused over its own fields', saved('failed', 'final-part-refused', false)],
    ])('do not stop a publish when the saved one %s', async (_name, over) => {
        const bench = litecoin();
        save(bench, over);
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it.each([
        ['uses up', AFTER, true], ['keeps', 1, false],
    ])('are recorded with the contract: a final part %s them at height %s', async (_name, height, used) => {
        const bench = litecoin();
        bench.final = (index) => ({ status: 'valid', assembly_status: 'valid', deployed_contract_index: index, block_index: height });
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await published(page);
        expect(records(bench)[0]).toMatchObject({ stage: 'done', partsUsed: used });
    });

    it.each([
        ['LTC', 'The network fee, the contract fee you paid in LTC, and the parts\' own fees are already spent.'],
        ['BTC', 'The network fee is already spent, and the parts\' own fees stay spent.'],
    ])('are named with the full block that refused the final part on %s, now and in the saved list', async (coin, paid) => {
        const text = `The block had no room left for this contract, so it did not run. ${paid} Its parts are used up. ${CHANGE}`;
        const bench = litecoin({ coin });
        bench.final = () => ({
            status: 'invalid: BLOCK_LIMIT', assembly_status: 'invalid: BLOCK_LIMIT', deployed_contract_index: null, block_index: AFTER,
        });
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await refused(page, text);
        expect(page.getByTestId('confirm-refusal').textContent.trim()).toBe(text);

        cleanup();
        const again = openPage(bench);
        expect(await again.findByText(text)).toBeInTheDocument();
        expect(again.queryByRole('button', { name: 'Resume Publishing' })).toBeNull();
    });

    it('stop the review when the fee quote says so', async () => {
        const bench = litecoin();
        bench.change = (quote, leg) => (leg === 'final'
            ? { supported: true, valid: false, error: 'invalid: CODE_HASH (chunk group consumed)' } : quote);
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await refused(page, ONCE);
        expect(page.container).not.toHaveTextContent('CODE_HASH');
    });

    const group = { consuming_action_index: 9, carriers: [1, 2, 3, 4], assembler_action_index: 9 };
    it.each([
        ['used up', { ...group, consumed: true }],
        ['used up, rule in force', { data: { ...group, consumed: true, rule_active: true } }],
    ])('stop the review when the explorer answers %s', async (_name, answer) => {
        const bench = litecoin();
        bench.sdk.getDeployChunkGroup = vi.fn(async () => answer);
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await refused(page, ONCE);
        expect(bench.sdk.getDeployChunkGroup).toHaveBeenCalledTimes(1);
        expect(bench.sdk.getDeployChunkGroup).toHaveBeenCalledWith(FROM.address, bench.plan.codeHash, { noRetry: true });
    });

    it.each([
        ['not used up', async () => ({ consumed: false, carriers: [] }), false],
        ['used up by a rule that is not in force', async () => ({ ...group, consumed: true, rule_active: false }), false],
        ['nothing clear', async () => ({}), true],
        ['with an error', async () => { throw new Error('HTTP 503'); }, true],
        ['that it has no such route', async () => { throw Object.assign(new Error('no'), { code: 'EXPLORER_HTTP_404' }); }, true],
    ])('are asked about once per review and once per run; the explorer answers %s', async (_name, answer, says) => {
        const bench = litecoin();
        bench.sdk.getDeployChunkGroup = vi.fn(answer);
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        expect(bench.sdk.getDeployChunkGroup).toHaveBeenCalledTimes(1);
        expect(document.body.textContent.includes(NOT_CHECKED)).toBe(says);
        sign(bench, (leg) => { if (leg === 1) throw new Error('interrupted'); });
        await approve(page);
        await waitFor(() => expect(page.getByTestId('confirm-error')).toBeInTheDocument());
        expect(bench.sdk.getDeployChunkGroup).toHaveBeenCalledTimes(2);

        // What is left of it is a saved publish: its own parts are the group.
        sign(bench);
        await priced(page);
        await approve(page);
        await published(page);
        expect(bench.sdk.getDeployChunkGroup).toHaveBeenCalledTimes(2);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    // Four parts and the final one each take a later block, and the rule starts at 3235500.
    it.each([
        ['goes on while its final part can land below the height', 3235494, false],
        ['is stopped when its final part lands at the height', 3235495, true],
        ['is stopped past the height', 3300000, true],
    ])('and an explorer that does not name the rule: a publish %s', async (_name, height, stops) => {
        const bench = litecoin();
        bench.sdk.getDeployChunkGroup = vi.fn(async () => ({ ...group, consumed: true }));
        bench.sdk.getStatus = vi.fn(async () => ({ last_block: { [bench.sdk.explorer.coin]: height } }));
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        if (stops) {
            await refused(page, ONCE);
            await approve(page);
            expect(submitAction).not.toHaveBeenCalled();
            return;
        }
        await priced(page);
        expect(document.body).not.toHaveTextContent(NOT_CHECKED);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it('stop the next review on the page whose publish ended', async () => {
        const bench = litecoin();
        bench.final = () => ({ status: 'failed', assembly_status: 'failed', deployed_contract_index: null, block_index: AFTER });
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await refused(page, "The contract's start-up code failed");
        await click(page, 'Reject');
        await review(page);
        await refused(page, `The contract's start-up code failed, so no contract was created. ${CHANGE}`);
        await approve(page);
        expect(bench.requests).toHaveLength(1);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it('stop the run when the explorer says so only then', async () => {
        const bench = litecoin();
        bench.sdk.getDeployChunkGroup = vi.fn(async () => ({ ...group, consumed: true }))
            .mockResolvedValueOnce({ consumed: false });
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await refused(page, `${ONCE} Nothing was sent.`);
        expect(submitAction).not.toHaveBeenCalled();
    });

    it('are read from a failed publish saved without a verdict', async () => {
        const bench = litecoin();
        const record = saveSent(bench, { stage: 'failed', failureCode: 'constructor-failed' });
        expect(record.partsUsed ?? null).toBeNull();
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await refused(page, `The contract's start-up code failed, so no contract was created. ${CHANGE}`);
        await approve(page);
        expect(submitAction).not.toHaveBeenCalled();

        cleanup();
        bench.store.set(record.id, { ...record, failureCode: 'final-part-refused' });
        const unsure = openPage(bench);
        await fill(unsure, bench.code);
        await review(unsure);
        await priced(unsure);
        expect(document.body).toHaveTextContent(NOT_CHECKED);
    });

    it('are called not checked with an SDK without the read, and publishing goes on', async () => {
        const bench = litecoin();
        bench.sdk.getDeployChunkGroup = undefined;
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        expect(document.body).toHaveTextContent(NOT_CHECKED);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it('are not asked about for one transaction', async () => {
        const one = litecoin({ contract: 'startupOne' });
        const checkDeployParts = vi.fn();
        const small = openPage(one, { checkDeployParts });
        await fill(small, one.code);
        await click(small, 'Publish Contract');
        expect(checkDeployParts).not.toHaveBeenCalled();
    });
});

describe('one saved publish', () => {
    /** Start a publish and hold it at its second part. */
    async function held(bench) {
        let release;
        const gate = new Promise((resolve, reject) => { release = { finish: resolve, fail: () => reject(new Error('interrupted')) }; });
        sign(bench, (leg) => (leg === 1 ? gate : undefined));
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await waitFor(() => expect(legs(bench)).toEqual([0]));
        cleanup();
        return release;
    }
    async function resume(bench) {
        const page = openPage(bench);
        await waitFor(() => expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument());
        await click(page, 'Resume Publishing');
        await review(page);
        await priced(page);
        await approve(page);
        return page;
    }

    it('has one run at a time, also from a page opened again, and is then finished once', async () => {
        const bench = litecoin();
        const release = await held(bench);
        const page = await resume(bench);
        await refused(page, RUNNING);
        expect(page.getByTestId('confirm-refusal').textContent).toBe(RUNNING);

        // Asked again while it runs, the page says the same and starts nothing.
        await approve(page);
        expect(page.getByTestId('confirm-refusal').textContent).toBe(RUNNING);
        expect(bench.requests).toHaveLength(2);

        release.finish();
        await waitFor(() => expect(records(bench)[0].stage).toBe('done'), { timeout: 3000 });
        // The other run finished it, so the next tap says so and starts nothing.
        await approve(page);
        await published(page);
        expect(page.container).toHaveTextContent(records(bench)[0].deployTxid);
        expect(page.container).not.toHaveTextContent('The transaction was broadcast');
        expect(page.queryByRole('button', { name: /^Approve/ })).toBeNull();
        expect(bench.requests).toHaveLength(2);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(records(bench)).toHaveLength(1);
    });

    it('is not started a second time as a new publish while it runs', async () => {
        const bench = litecoin();
        bench.final = (index) => ({ status: 'valid', assembly_status: 'valid', deployed_contract_index: index, block_index: AFTER });
        const release = await held(bench);
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await refused(page, RUNNING);
        release.finish();
        await waitFor(() => expect(records(bench)[0].stage).toBe('done'), { timeout: 3000 });
        await approve(page);
        expect(bench.requests).toHaveLength(2);
        await refused(page, ONCE);
        expect(records(bench)).toHaveLength(1);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it('is finished from a review it was running behind, with no part sent twice', async () => {
        const bench = litecoin();
        const release = await held(bench);
        const page = await resume(bench);
        await refused(page, RUNNING);
        release.fail();
        await settle();
        sign(bench);
        await approve(page);
        await waitFor(() => expect(page.queryByTestId('confirm-refusal')).toBeNull());
        await priced(page);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(records(bench)).toHaveLength(1);
    });

    it('is offered on the form when another review started it and it stopped', async () => {
        const bench = litecoin();
        const release = await held(bench);
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await refused(page, RUNNING);
        release.fail();
        await settle();
        sign(bench);
        await approve(page);
        await waitFor(() => expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument());
        expect(page.queryByTestId('confirm-modal')).toBeNull();
        expect(bench.requests).toHaveLength(2);
        expect(legs(bench)).toEqual([0]);
        expect(records(bench)).toHaveLength(1);
    });

    it('stays refused while the wallet cannot say whether it still runs', async () => {
        const bench = litecoin();
        const release = await held(bench);
        const page = openPage(bench, { checkDeployParts: async () => { throw new Error('locked'); } });
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await refused(page, RUNNING);
        release.fail();
        await settle();
        await approve(page);
        expect(page.getByTestId('confirm-refusal').textContent).toBe(TRY_AGAIN);
        expect(bench.requests).toHaveLength(2);
        expect(legs(bench)).toEqual([0]);
    });

    it.each(['checkDeployParts', 'listPendingDeploys'])('answers a tap when %s cannot be read, then goes on once it can', async (name) => {
        const bench = litecoin();
        const release = await held(bench);
        const routes = { checkDeployParts: 'deploy.checkParts', listPendingDeploys: 'pendingDeploys.listForWallet' };
        let locked = false;
        const page = openPage(bench, {
            [name]: (req) => (locked ? Promise.reject(new Error('locked')) : bench.ask(routes[name], req)),
        });
        await waitFor(() => expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument());
        await click(page, 'Resume Publishing');
        await review(page);
        await priced(page);
        await approve(page);
        await refused(page, RUNNING);
        if (name === 'checkDeployParts') {
            locked = true;
            await approve(page);
            expect(page.getByTestId('confirm-refusal').textContent).toBe(TRY_AGAIN);
            // Read again while the other run still goes on, the page says that.
            locked = false;
            await approve(page);
            expect(page.getByTestId('confirm-refusal').textContent).toBe(RUNNING);
        }
        release.finish();
        await waitFor(() => expect(records(bench)[0].stage).toBe('done'), { timeout: 3000 });
        locked = true;
        await approve(page);
        expect(page.getByTestId('confirm-refusal').textContent).toBe(TRY_AGAIN);
        locked = false;
        await approve(page);
        await published(page);
        expect(bench.requests).toHaveLength(2);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it('can be resumed after its run failed', async () => {
        const bench = litecoin();
        const release = await held(bench);
        release.fail();
        await settle();
        sign(bench);
        await published(await resume(bench));
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it('can be resumed after the wallet started again in the middle of its run', async () => {
        const bench = litecoin();
        await held(bench);
        bench.restart();
        sign(bench);
        await published(await resume(bench));
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(records(bench)).toHaveLength(1);
    });
});

describe('a final part without a result yet', () => {
    const MADE_NONE = (status) => () => ({ status, assembly_status: status, deployed_contract_index: null, block_index: AFTER });
    const contractAt = (height) => (index) => ({ status: 'valid', assembly_status: 'valid', deployed_contract_index: index, block_index: height });
    /** The leg is sent under this txid and the wallet stops before it has a result. */
    const sendAndStop = async (opts, txid) => {
        opts.onProgress('waiting', { txid });
        await Promise.resolve();
        throw new Error('interrupted');
    };
    /** Publish until the final part is sent as tx950, then start the wallet again. */
    async function sentOnly(bench) {
        sign(bench, (leg, opts) => (leg === 'final' ? sendAndStop(opts, 'tx950') : undefined));
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await waitFor(() => expect(records(bench)[0]).toMatchObject({ stage: 'assembling', deployTxid: 'tx950' }));
        await settle();
        cleanup();
        bench.restart();
        sign(bench);
    }
    /** The network holds the final part nowhere: no block, no unspent output, no mempool row. */
    function dropFinalPart(bench) {
        const { waitForAction, encoder } = bench.sdk;
        bench.patienceMs = 3000;
        bench.sdk.waitForAction = async (txid, ...rest) => {
            await new Promise((resolve) => { realTimeout(resolve, 5); });
            if (!bench.sent.has(txid)) throw Object.assign(new Error('not indexed'), { code: 'CONFIRMATION_TIMEOUT' });
            return waitForAction(txid, ...rest);
        };
        Object.defineProperty(bench.sdk, 'encoder', {
            value: { ...encoder, getTxBlock: async () => null, getUTXOs: async () => [] }, configurable: true,
        });
        bench.sdk.getUnconfirmed = async () => [];
    }
    async function refusedThenResumed(bench) {
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await refused(page, OPEN);
        await approve(page);
        expect(bench.requests).toHaveLength(1);
        await click(page, 'Reject');
        await click(page, 'Resume Publishing');
        await review(page);
        await priced(page);
        return page;
    }

    it.each(['BTC', 'LTC', 'DOGE'])('stops a new publish of the same code, and Resume finishes the first: %s', async (coin) => {
        const bench = litecoin({ coin });
        await sentOnly(bench);
        const page = await refusedThenResumed(bench);
        bench.sent.set('tx950', 'final');
        bench.final = contractAt(AFTER);
        await approve(page);
        await published(page);
        expect(page.container).not.toHaveTextContent('broadcast');
        expect(legs(bench)).toEqual([0, 1, 2, 3]);
        expect(records(bench)).toEqual([expect.objectContaining({ stage: 'done', contractActionIndex: '950', partsUsed: true })]);
    });

    it.each(['BTC', 'LTC', 'DOGE'])('that the network dropped is sent again by Resume, and no other part is: %s', async (coin) => {
        const bench = litecoin({ coin });
        await sentOnly(bench);
        dropFinalPart(bench);
        const page = await refusedThenResumed(bench);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(records(bench)).toEqual([expect.objectContaining({ stage: 'done' })]);
    });

    it('stops the run too when it was sent after the review', async () => {
        const bench = litecoin();
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        const first = saveSent(bench);
        bench.sent.delete('tx950');
        await approve(page);
        await refused(page, OPEN);
        expect(page.getByTestId('confirm-refusal').textContent).toBe(OPEN);
        expect(submitAction).not.toHaveBeenCalled();
        expect(records(bench)).toEqual([first]);
        await click(page, 'Reject');
        expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument();
    });

    it('gives a page opened before it was sent its Resume button', async () => {
        const bench = litecoin();
        const page = openPage(bench);
        await fill(page, bench.code);
        saveSent(bench);
        bench.sent.delete('tx950');
        await review(page);
        await refused(page, OPEN);
        await click(page, 'Reject');
        expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument();
    });

    it('holds another saved publish of the code, which can still be resumed', async () => {
        const bench = litecoin();
        const other = save(bench, { name: 'Other' });
        const page = openPage(bench);
        await waitFor(() => expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument());
        await click(page, 'Resume Publishing');
        await review(page);
        await priced(page);
        saveSent(bench);
        bench.sent.delete('tx950');
        await approve(page);
        await refused(page, OPEN);
        expect(bench.store.get(other.id)).toEqual(other);
        expect(submitAction).not.toHaveBeenCalled();
    });

    it('counts again after an earlier one that kept its parts', async () => {
        const bench = litecoin();
        saveSent(bench, { failureCode: 'xchain-short', partsUsed: false });
        bench.final = MADE_NONE('invalid: insufficient funds (GAS)');
        sign(bench, (_leg, opts) => sendAndStop(opts, 'tx960'));
        const page = openPage(bench);
        await waitFor(() => expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument());
        await click(page, 'Resume Publishing');
        await review(page);
        await priced(page);
        await approve(page);
        await waitFor(() => expect(records(bench)[0]).toMatchObject({ deployTxid: 'tx960' }));
        await settle();

        cleanup();
        const again = openPage(bench);
        await fill(again, bench.code);
        await review(again);
        await refused(again, OPEN);
    });

    it.each([
        ['a contract below the height lets a new publish go on', contractAt(1), null],
        ['a refused fee lets a new publish go on', MADE_NONE('invalid: insufficient fee'), null],
        ['a contract past the height stops it for good', contractAt(AFTER), ONCE],
        ['failed start-up code past the height stops it for good', MADE_NONE('failed'), CHANGE],
    ])('is over once its result is on chain, though the wallet has not saved it: %s', async (_name, first, text) => {
        const bench = litecoin();
        saveSent(bench);
        bench.final = (index) => (String(index) === '950' ? first : contractAt(1))(index);
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        if (text) {
            await refused(page, text);
            await approve(page);
            expect(submitAction).not.toHaveBeenCalled();
            return;
        }
        await priced(page);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it.each([
        ['another address', { sourceAddress: 'addr-2' }], ['another chain', { chainId: 'dogecoin-mainnet' }],
        ['other code', { codeHash: 'cd'.repeat(32) }],
    ])('does not stop a publish when it belongs to %s', async (_name, over) => {
        const bench = litecoin();
        save(bench, { stage: 'assembling', deployTxid: 'tx950', ...over });
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        await approve(page);
        await published(page);
    });
});

describe('a saved publish whose final part was sent', () => {
    it.each([
        ['is refused', () => ({ ...LOAD })], ['cannot be read', () => ({ ...BUSY })],
    ])('is finished with nothing sent when its contract exists, though its price %s', async (_name, answer) => {
        const bench = litecoin();
        const record = saveSent(bench);
        bench.change = answer;
        const page = openPage(bench);
        await waitFor(() => expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument());
        await click(page, 'Resume Publishing');
        await review(page);
        // Nothing is left to pay, so the review names no fee and no fee risk.
        await waitFor(() => expect(page.queryByTestId('confirm-fee-network')).toBeNull());
        expect(page.queryByTestId('confirm-fee-protocol')).toBeNull();
        expect(page.queryByTestId('confirm-refusal')).toBeNull();
        expect(page.getByTestId('confirm-modal')).not.toHaveTextContent('You are paying the network protocol fee');
        expect(page.getByTestId('confirm-modal')).not.toHaveTextContent('assembling transaction');
        expect(page.getByTestId('confirm-modal')).not.toHaveTextContent('Not checked with the network');
        await approve(page);
        await published(page);
        expect(page.container).not.toHaveTextContent('broadcast');
        expect(bench.asked).toEqual([]);
        expect(submitAction).not.toHaveBeenCalled();
        expect(bench.store.get(record.id)).toMatchObject({ stage: 'done', contractActionIndex: '950' });
    });

    it('is priced as before when the final part made no contract', async () => {
        const bench = litecoin();
        saveSent(bench);
        bench.final = () => ({ status: 'invalid: insufficient funds (GAS)', assembly_status: 'invalid: insufficient funds (GAS)', deployed_contract_index: null, block_index: AFTER });
        const page = openPage(bench);
        await waitFor(() => expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument());
        await click(page, 'Resume Publishing');
        await review(page);
        await priced(page);
        expect(page.getByTestId('confirm-fee-protocol')).not.toHaveTextContent('About 0 LTC');
        expect(bench.asked).toContain('final');
    });
});

describe('a missing coin price', () => {
    const UNREAD = "The protocol fee couldn't be checked. Try again.";
    const open = async (coin) => {
        const bench = publishBench({ coin, contract: 'startupParts' });
        sign(bench);
        bench.change = (quote) => withoutCoinPrice(quote);
        const page = openPage(bench);
        await fill(page, bench.code);
        return { bench, page };
    };

    it('does not stop a publish paid in XCHAIN, whose review shows its total and limit', async () => {
        const { bench, page } = await open('BTC');
        await review(page);
        await priced(page);
        expect(page.getByTestId('confirm-fee-protocol')).toHaveTextContent('About 7.27014 XCHAIN in all, never more than 7.997154 XCHAIN');
        await approve(page);
        await published(page);
        expect(bench.requests[0]).toMatchObject({ approvedXchainFee: '7.997154' });
        expect(bench.requests[0].approvedNativeFeeSats).toBeUndefined();
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it.each(['LTC', 'BTC'])('stops a publish paid in coin on %s, and Approve asks for the price again', async (coin) => {
        const { bench, page } = await open(coin);
        if (coin === 'BTC') {
            await act(async () => { fireEvent.click(page.getByRole('switch', { name: /Pay protocol fee in BTC/, hidden: true })); });
            await settle();
        }
        await review(page);
        await refused(page, UNREAD);
        const before = bench.asked.length;
        await approve(page);
        await refused(page, UNREAD);
        expect(bench.asked.length).toBeGreaterThan(before);
        expect(bench.requests).toBeUndefined();

        bench.change = (quote) => quote;
        await approve(page);
        await priced(page);
        // The new price is shown first; only the next Approve pays it.
        expect(bench.requests).toBeUndefined();
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
    });

    it('is not asked about again when the network has refused the publish', async () => {
        const { bench, page } = await open('LTC');
        bench.change = (quote) => ({ ...quote, valid: false, error: 'invalid: VERSION (unknown)' });
        await fill(page, `${bench.code}\n`);
        await review(page);
        await refused(page, "This contract uses a version the network doesn't support.");
        const before = bench.asked.length;
        await approve(page);
        await settle();
        expect(bench.asked).toHaveLength(before);
    });
});

describe('a contract the network refuses', () => {
    it.each([
        ['invalid: VERSION (unknown)', "This contract uses a version the network doesn't support. Nothing was sent. Choose a supported version."],
        ['invalid: CODE_ENCODING (required)', "The contract code is missing or couldn't be read. Nothing was sent. Check the code and try again."],
    ])('has its reason in the review instead of an unread price: %s', async (error, text) => {
        const bench = litecoin();
        bench.change = (quote) => ({ ...quote, valid: false, error });
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await refused(page, text);
        await approve(page);
        expect(bench.requests).toBeUndefined();
        expect(submitAction).not.toHaveBeenCalled();
    });
});

describe('a contract too heavy to load', () => {
    const heavy = (lookahead) => (quote, leg) => (leg === 'whole' ? { ...LOAD }
        : { ...quote, constructorRuleLookahead: lookahead });
    it.each([
        ['before the rule starts', true, "A network rule that starts soon makes this contract too heavy to load, so the wallet stopped. Publish a smaller contract."],
        ['once the rule is in force', false, "This contract is too heavy for the network to load, so it can't be published. Publish a smaller contract."],
    ])('gets the same words from the review and the run %s', async (_name, lookahead, text) => {
        const bench = litecoin();
        bench.change = heavy(lookahead);
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await refused(page, text);

        bench.change = (quote) => quote;
        await click(page, 'Reject');
        await review(page);
        await priced(page);
        bench.change = heavy(lookahead);
        await approve(page);
        await waitFor(() => expect(document.body).toHaveTextContent(`${text} Nothing was sent.`));
        expect(submitAction).not.toHaveBeenCalled();
    });
});

describe('a refusal in the middle of a publish', () => {
    // The network answers this way for every part after the first.
    async function refusedAfterOne(answer, over) {
        const bench = litecoin();
        const page = openPage(bench, over);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        sign(bench, (leg) => { if (leg === 0) bench.change = () => ({ ...answer }); });
        await approve(page);
        return { bench, page };
    }

    it('names the reason, counts the parts that stay paid, and keeps the saved publish', async () => {
        const { bench, page } = await refusedAfterOne(VERSION);
        await refused(page, /^!?\s*This contract uses a version the network doesn't support\. Choose a supported version\. The 1 part already sent stays paid\.$/);
        expect(page.container).not.toHaveTextContent(/Check your activity|Finishing costs|Nothing was sent/);
        expect(legs(bench)).toEqual([0]);
        const [held] = records(bench);
        expect(held.stage).toBe('chunking');
        expect(held.failureCode).toBeFalsy();

        const asked = bench.requests.length;
        await approve(page);
        expect(bench.requests).toHaveLength(asked);
        expect(page.getByTestId('confirm-refusal').parentElement).toHaveFocus();

        await click(page, 'Reject');
        await click(page, 'Resume Publishing');
        sign(bench);
        bench.change = (quote) => quote;
        await review(page);
        await priced(page);
        await approve(page);
        await published(page);
        expect(legs(bench)).toEqual([0, 1, 2, 3, 'final']);
        expect(records(bench).map(({ id }) => id)).toEqual([held.id]);
    });

    it('names a reason that can change beside the way to finish', async () => {
        const { page } = await refusedAfterOne(GAS_FUNDS);
        await stoppedWith(page, "There aren't enough gas funds");
        const shown = page.getByTestId('confirm-error');
        expect(shown).toHaveTextContent('Unfinished publish: 1 of 5 transactions have already been sent.');
        expect(shown).not.toHaveTextContent(/Check your activity|Nothing was sent/);
        // The price is missing too: that line stands under the reason.
        await refused(page, /protocol fee/i);
        expect(shown.compareDocumentPosition(page.getByTestId('confirm-refusal')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('names the reason when the saved list is not readable', async () => {
        let lists = 0;
        const { page } = await refusedAfterOne(VERSION, {
            listPendingDeploys: async () => { lists += 1; if (lists > 1) throw new Error('locked'); return []; },
        });
        await refused(page, "This contract uses a version the network doesn't support. Choose a supported version.");
        expect(page.container).not.toHaveTextContent(/Check your activity|Nothing was sent/);
    });
});

describe('the review of a multipart publish', () => {
    it('shows its transactions and both fees in full, on as many lines as they need', async () => {
        const bench = litecoin();
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        const transactions = page.getByTestId('confirm-modal').querySelector('dt[title="Transactions"]').nextElementSibling;
        expect(transactions).toHaveTextContent('4 chunks and 1 assembling transaction');
        for (const value of [transactions, page.getByTestId('confirm-fee-network'), page.getByTestId('confirm-fee-protocol')]) {
            expect(value.className).not.toMatch(/oneLine/);
            expect(value.previousElementSibling.className).not.toMatch(/oneLine/);
        }
    });
});

describe('the network fee of a multipart publish', () => {
    // What the commit and spend transactions of these five parts pay, built and signed at the Normal rate.
    it.each([
        ['BTC', 'BTC', 266322, 274728], ['LTC', 'LTC', 74319, 74336], ['DOGE', 'DOGE', 93370000, 100976000],
    ])('covers both transactions of every part on %s', async (coin, ticker, paid, shown) => {
        const bench = litecoin({ coin });
        const page = openPage(bench);
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        const text = page.getByTestId('confirm-fee-network').textContent;
        expect(text).toBe(`${Number((shown / 1e8).toFixed(8))} ${ticker}`);
        expect(Math.round(parseFloat(text) * 1e8)).toBeGreaterThanOrEqual(paid);
    });

    it('names no amount when the sizes are not known', async () => {
        const bench = litecoin();
        const page = openPage(bench, {
            quoteProtocolFee: async (req) => {
                const { payloadBytes: _sizes, ...quote } = await bench.ask('action.quoteProtocolFee', req);
                return quote;
            },
        });
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        expect(page.getByTestId('confirm-modal')).not.toHaveTextContent('0.0000125');
        expect(page.queryByTestId('confirm-fee-network')?.textContent || '').not.toMatch(/\d/);
    });
});

describe('a publish that stopped at its limit', () => {
    it.each([['is unlocked', true], ['asks for the password', false]])('names what is left to pay, and says why once, when the wallet %s', async (_name, ready) => {
        const bench = litecoin();
        const page = openPage(bench, { signerReady: async () => ({ ready }) });
        await fill(page, bench.code);
        await review(page);
        await priced(page);
        expect(page.getByTestId('confirm-fee-protocol')).toHaveTextContent(/^About [\d.]+ LTC in all, never more than [\d.]+ LTC, not refunded if rejected$/);
        const before = parseFloat(page.getByTestId('confirm-fee-network').textContent);
        if (!ready) fireEvent.change(page.getByLabelText('Password'), { target: { value: 'pw' } });
        sign(bench, (leg) => { if (leg === 2) bench.change = (quote) => scaled(quote, 1.6); });
        await approve(page);
        await stoppedWith(page, 'The protocol fee is now higher than you approved, so the wallet stopped before paying more.');
        await waitFor(() => expect(page.getByTestId('confirm-fee-protocol')).toHaveTextContent(
            /^About [\d.]+ LTC for the transactions still to send, never more than [\d.]+ LTC, on top of those already paid, not refunded if rejected$/), { timeout: 3000 });
        expect(page.getByTestId('confirm-modal').textContent.split('The protocol fee is now higher').length - 1).toBe(1);
        expect(page.getByTestId('confirm-error')).toHaveTextContent('4 of 5 transactions have already been sent');
        expect(parseFloat(page.getByTestId('confirm-fee-network').textContent)).toBeLessThan(before);
    });

    it('says so for a saved publish that is resumed, and marks a wrong password on its field', async () => {
        const bench = litecoin();
        bench.sent.set('tx900', 0);
        save(bench, { chunks: bench.plan.parts.map((_, index) => ({ index, txid: index ? null : 'tx900', actionIndex: index ? null : '900' })) });
        const page = openPage(bench, {
            signerReady: async () => ({ ready: false }),
            deployChunked: () => Promise.reject(Object.assign(new Error('bad'), { name: 'InvalidPasswordError' })),
        });
        await waitFor(() => expect(page.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument());
        await click(page, 'Resume Publishing');
        await review(page);
        await priced(page);
        expect(page.getByTestId('confirm-fee-protocol')).toHaveTextContent('for the transactions still to send');
        fireEvent.change(page.getByLabelText('Password'), { target: { value: 'no' } });
        await approve(page);
        await waitFor(() => expect(page.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true'));
        expect(page.getByLabelText('Password')).toHaveAccessibleDescription(/Incorrect password\./);
    });
});

describe('the count of a multipart publish', () => {
    it('is the same in the review, the banner and the discard question', async () => {
        const bench = litecoin();
        save(bench, { stage: 'chunking', chunks: bench.plan.parts.map((_, index) => ({ index, txid: index < 2 ? `tx${900 + index}` : null, actionIndex: null })) });
        const page = openPage(bench);
        await waitFor(() => expect(page.container).toHaveTextContent('2 of 5 transactions have already been sent'));
        await click(page, 'Discard');
        expect(page.getByRole('dialog')).toHaveTextContent('2 of 5 transactions are already sent and paid for');
        await act(async () => { fireEvent.click(within(page.getByRole('dialog')).getByRole('button', { name: 'Cancel' })); });
        await click(page, 'Resume Publishing');
        await review(page);
        expect(page.getByTestId('confirm-modal')).toHaveTextContent('4 chunks and 1 assembling transaction');
    });

    it.each([
        ['counts a final part that waits for its result', {}, '5 of 5'],
        ['leaves out a final part that Resume sends again', { stage: 'assembling', failureCode: 'final-part-refused', failureReason: 'invalid: BLOCK_LIMIT' }, '4 of 5'],
    ])('%s', async (_name, over, count) => {
        const bench = litecoin();
        saveSent(bench, over);
        const page = openPage(bench);
        await waitFor(() => expect(page.container).toHaveTextContent(`${count} transactions have already been sent`));
    });

    it('never comes with a word that the total is exact', async () => {
        const bench = litecoin();
        const page = openPage(bench);
        await fill(page, bench.code);
        await waitFor(() => expect(page.container.querySelector('[data-fees-unverified-hint]')).toBeTruthy(), { timeout: 3000 });
        expect(page.container.querySelector('[data-fees-unverified-hint]')).toHaveTextContent(/^The network doesn't check contract actions in advance/);
        await review(page);
        await priced(page);
        expect(page.container).toHaveTextContent("The network doesn't check contract actions in advance");
        expect(page.container).not.toHaveTextContent(/exact/i);
    });
});
