// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, act as domAct, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import React from 'react';
import { setLocale, t } from '../../../packages/core/src/i18n/index.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { DeployContractForm } from '../../../packages/core/src/shared/routes/DeployContractForm.jsx';
import { CONTRACT_GAS_LIMIT_ACTIVATION_HEIGHTS } from '../../../packages/core/src/flows/protocolActivations.js';

const CHAIN = 'bitcoin-mainnet';
const SOURCE = "module.exports = { meta: { name: 'Big', description: 'd', version: '1' } };";
const ADDRESS = Object.freeze({
    id: 'addr-hd-0',
    address: 'bc1qexampleexampleexampleexampleexampleex',
    publicKey: '02aabbcc',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});

function pendingRecord(overrides = {}) {
    return {
        id: 'run-1',
        chainId: CHAIN,
        stage: 'chunking',
        name: 'Big',
        code: SOURCE,
        totalChunks: 2,
        chunks: [{ index: 0, txid: 't0', actionIndex: '900' }, { index: 1, txid: null, actionIndex: null }],
        assembleParams: {
            VERSION: '2', CODE_HASH: 'ab', GAS_LIMIT: '200000', CONSTRUCTOR_PARAMS: ['alpha', 'beta'],
        },
        ...overrides,
    };
}

/** The host's total for a two-part publish and its last transaction. */
const TOTAL = Object.freeze({
    supported: true,
    valid: null,
    xchainFee: '1.5',
    expectedNative: '0.00001500',
    requiredFeeNative: '0.00001500',
    requiredFeeSats: 1500,
    requiredFeeSatsExact: '1500',
    minAcceptable: '0.00001425',
    maxAcceptable: '0.00001650',
    limitFeeSatsExact: '1650',
    limitXchainFee: '1.65',
    multipartFee: true,
    transactionCount: 3,
    payloadBytes: [7881, 1200, 82],
});

async function priced(utils) {
    await waitFor(() => expect(utils.getByTestId('confirm-fee-protocol')).toHaveTextContent('About'), { timeout: 2500 });
}

function mount(records, overrides = {}) {
    const fallback = () => Promise.resolve({});
    const target = {
        getAddressesByChain: () => Promise.resolve({ [CHAIN]: [ADDRESS] }),
        getActiveAddresses: () => Promise.resolve({}),
        getSettings: () => Promise.resolve({ walletMode: 'full' }),
        signerReady: () => Promise.resolve({ ready: false }),
        getSignerStatus: () => Promise.resolve({ status: 'locked' }),
        listContractTemplates: () => Promise.resolve({ templates: [], patterns: [] }),
        listPendingDeploys: () => Promise.resolve(records),
        planDeploy: () => Promise.resolve({ single: false, totalChunks: 2, codeHash: 'ab' }),
        getContractExportedMeta: () => Promise.resolve(null),
        quoteProtocolFee: () => Promise.resolve({ ...TOTAL }),
        ...overrides,
    };
    const messaging = new Proxy(target, {
        get(object, property) {
            return property in object ? object[property] : fallback;
        },
    });
    return render(
        <MessagingProvider shell="web" messaging={messaging}>
            <DeployContractForm walletId="w" onBack={() => {}} />
        </MessagingProvider>,
    );
}

async function drain(rounds = 60) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

const LOCALES = ['en', 'ar', 'es', 'ja', 'ko', 'pt-BR', 'ru', 'zh-CN'];

afterEach(async () => { cleanup(); await setLocale('en'); });

describe('DeployContractForm resuming an unfinished publish', () => {
    async function resumed(records = [pendingRecord()]) {
        let utils;
        await domAct(async () => { utils = mount(records); await drain(); });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Resume Publishing' }));
            await drain();
        });
        return utils;
    }

    it('shows the run\'s own gas and constructor arguments and fixes them', async () => {
        const utils = await resumed();

        const gas = utils.getByLabelText('Gas limit');
        const constructor = utils.getByLabelText('Constructor params');
        expect(gas).toHaveValue('200000');
        expect(constructor).toHaveValue('alpha|beta');
        // The flow assembles from the record, so an edit here would change the
        // review and not the transaction.
        for (const field of [gas, constructor, utils.getByLabelText('Cooldown blocks'), utils.getByLabelText('Slash destination')]) {
            expect(field).toBeDisabled();
        }
    });

    it('blanks a field the run does not carry instead of keeping what was typed before Resume', async () => {
        let utils;
        await domAct(async () => {
            utils = mount([pendingRecord({ assembleParams: { VERSION: '2', CODE_HASH: 'ab', GAS_LIMIT: '200000' } })]);
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Constructor params'), { target: { value: 'typed' } });
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Resume Publishing' }));
            await drain();
        });

        expect(utils.getByLabelText('Constructor params')).toHaveValue('');
    });

    it('leaves the fields editable for a run with no stored plan', async () => {
        const utils = await resumed([pendingRecord({ assembleParams: undefined })]);

        expect(utils.getByLabelText('Gas limit')).not.toBeDisabled();
        expect(utils.getByLabelText('Constructor params')).not.toBeDisabled();
    });

    it('unlocks the fields once the run is discarded', async () => {
        let utils;
        await domAct(async () => {
            utils = mount([pendingRecord()], { clearPendingDeploy: () => Promise.resolve({}) });
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Resume Publishing' }));
            await drain();
        });
        expect(utils.getByLabelText('Gas limit')).toBeDisabled();
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Discard' }));
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(within(utils.getByRole('dialog')).getByRole('button', { name: 'Discard' }));
            await drain();
        });

        expect(utils.getByLabelText('Gas limit')).not.toBeDisabled();
    });

    it('shows a saved whole-contract refusal first and does not offer Resume', async () => {
        let utils;
        await domAct(async () => {
            utils = mount([pendingRecord({
                stage: 'failed',
                failureCode: 'contract-refused',
                failureReason: 'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)',
            })]);
            await drain();
        });

        expect(utils.getByText("This contract is too heavy for the network to load, so it can't be published. Publish a smaller contract. The 1 part already sent stays paid."))
            .toBeInTheDocument();
        expect(utils.container).not.toHaveTextContent('CODE_ENCODING');
        expect(utils.queryByRole('button', { name: 'Resume Publishing' })).toBeNull();
        expect(utils.getByRole('button', { name: 'Discard' })).toBeInTheDocument();
    });

    it('shows a saved constructor failure and does not offer Resume', async () => {
        let utils;
        await domAct(async () => {
            utils = mount([pendingRecord({
                stage: 'failed',
                deployTxid: 'final',
                failureCode: 'constructor-failed',
                failureReason: 'out_of_resource',
            })]);
            await drain();
        });

        expect(utils.getByText("The contract's start-up code failed, so no contract was created. To publish again, change the code or use another address. The 2 parts already sent stay paid."))
            .toBeInTheDocument();
        expect(utils.queryByRole('button', { name: 'Resume Publishing' })).toBeNull();
        expect(utils.getByRole('button', { name: 'Discard' })).toBeInTheDocument();
    });

    it('finishes an older multipart publish whose saved gas is above the new cap', async () => {
        const deployChunked = vi.fn(() => Promise.resolve({ txid: 'assembled' }));
        const record = pendingRecord({
            assembleParams: {
                VERSION: '2', CODE_HASH: 'ab', GAS_LIMIT: '1000000', CONSTRUCTOR_PARAMS: [],
            },
        });
        let utils;
        await domAct(async () => {
            utils = mount([record], {
                signerReady: () => Promise.resolve({ ready: true }),
                getIndexerWatermark: () => Promise.resolve({
                    watermark: CONTRACT_GAS_LIMIT_ACTIVATION_HEIGHTS[CHAIN],
                }),
                validateContractCode: () => Promise.resolve({}),
                deployChunked,
            });
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Resume Publishing' }));
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });
        expect(utils.getByRole('heading', { name: 'Confirm' })).toBeInTheDocument();
        await priced(utils);
        expect(utils.getByText('Gas limit').nextElementSibling).toHaveTextContent('1000000');
        expect(utils.getByText('A contract publish or call is capped at 250,000 gas.')).toBeInTheDocument();
        expect(utils.getByTestId('confirm-status')).toHaveAttribute('data-variant', 'warning');
        expect(utils.queryByText('Will likely fail')).toBeNull();
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: /^Approve/ }));
            await drain(40);
        });
        expect(deployChunked).toHaveBeenCalledWith(expect.objectContaining({
            gasLimit: '1000000', resumeId: 'run-1',
        }));
    });
});

describe('DeployContractForm discarding an unfinished publish', () => {
    it('asks before forgetting chunks that are already paid for', async () => {
        const cleared = [];
        let utils;
        await domAct(async () => {
            utils = mount([pendingRecord()], { clearPendingDeploy: (req) => { cleared.push(req.id); return Promise.resolve({}); } });
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Discard' }));
            await drain();
        });

        const dialog = utils.getByRole('dialog');
        expect(dialog).toHaveTextContent('1 of 3 transactions are already sent and paid for');
        expect(cleared).toEqual([]);

        await domAct(async () => {
            fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
            await drain();
        });
        expect(cleared).toEqual([]);
        expect(utils.getByRole('button', { name: 'Resume Publishing' })).toBeInTheDocument();

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Discard' }));
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(within(utils.getByRole('dialog')).getByRole('button', { name: 'Discard' }));
            await drain();
        });
        expect(cleared).toEqual(['run-1']);
        expect(utils.queryByRole('button', { name: 'Resume Publishing' })).toBeNull();
    });

    it.each([
        ['its final part used them', { stage: 'failed', failureCode: 'final-part-refused', partsUsed: true, deployTxid: 'final' }, 2],
        ['its start-up code failed', { stage: 'failed', failureCode: 'constructor-failed', deployTxid: 'final' }, 2],
        ['another publish used them', { stage: 'failed', failureCode: 'parts-used' }, 1],
    ])('says that this address cannot publish the code again once the parts are used up: %s', async (_name, over, sent) => {
        const shown = {};
        for (const locale of LOCALES) {
            await setLocale(locale);
            let utils;
            await domAct(async () => { utils = mount([pendingRecord(over)]); await drain(); });
            const discard = t('screen.DeployContractForm.discard');
            await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: discard })); await drain(); });
            const dialog = utils.getByRole('dialog');
            expect(dialog).toHaveTextContent(`${t('preflightCopy.contractQuote.partsUsed')} ${t('preflightCopy.contractQuote.partsSent', { count: sent })}`);
            expect(dialog).not.toHaveTextContent(t('screen.DeployContractForm.transactionsAlreadySentAndPaid', { sent, total: 3 }));
            shown[locale] = dialog.textContent;
            cleanup();
        }
        expect(new Set(Object.values(shown)).size).toBe(LOCALES.length);
        expect(shown.en).toContain('the network accepts it only once. To publish again, change the code or use another address.');
        expect(shown.en).not.toContain('again pays for all of them again');
    });

    it.each([
        ['kept', { stage: 'assembling', failureCode: 'coin-fee-refused', partsUsed: false, deployTxid: 'final' }],
        ['not judged', { stage: 'failed', failureCode: 'final-part-refused', partsUsed: null, deployTxid: 'final' }],
    ])('still says what publishing again costs when the parts are %s', async (_name, over) => {
        let utils;
        await domAct(async () => { utils = mount([pendingRecord(over)]); await drain(); });
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: 'Discard' })); await drain(); });
        expect(utils.getByRole('dialog')).toHaveTextContent('publishing this contract again pays for all of them again');
    });

    it('discards at once when no chunk has been sent', async () => {
        const cleared = [];
        let utils;
        await domAct(async () => {
            utils = mount(
                [pendingRecord({ chunks: [{ index: 0, txid: null, actionIndex: null }, { index: 1, txid: null, actionIndex: null }] })],
                { clearPendingDeploy: (req) => { cleared.push(req.id); return Promise.resolve({}); } },
            );
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Discard' }));
            await drain();
        });

        expect(utils.queryByRole('dialog')).toBeNull();
        expect(cleared).toEqual(['run-1']);
    });
});

describe('DeployContractForm after a chunked publish fails', () => {
    const CHECK_FIRST = 'Check your activity first: it may already have gone through.';
    const chunks = (...txids) => txids.map((txid, index) => ({ index, txid, actionIndex: null }));
    const SHORTFALL = Object.assign(new Error('insufficient funds: selected inputs total 1 < 2'), { name: 'SDKEncoderError', code: 'ENCODER_RPC_ERROR' });
    const REFUSED = Object.assign(new Error('broadcast failed (phase1): dust'), { name: 'BroadcastFailedPermanentError' });
    const CHECK_REFUSED = Object.assign(new Error('native-coin fee pre-flight failed (invalid): invalid: VERSION (unknown)'), { name: 'NativeFeeForfeitError' });

    // The run saves its record under the id the page asked for.
    async function failWith(error, records) {
        let listed = [];
        let utils;
        await domAct(async () => {
            utils = mount([], {
                signerReady: () => Promise.resolve({ ready: true }),
                listPendingDeploys: () => Promise.resolve(listed),
                deployChunked: ({ publishId }) => {
                    listed = records.map((record) => (record.id === 'run-1' ? { ...record, id: publishId } : record));
                    return Promise.reject(error);
                },
            });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '200000' } });
            await drain();
        });
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' })); await drain(); });
        await priced(utils);
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: /^Approve/ })); await drain(60); });
        return utils;
    }
    const run = (...txids) => pendingRecord({ codeHash: 'ab', chunks: chunks(...txids) });

    it.each([
        ['a shortfall after the first chunk', SHORTFALL, ['t0', null], 1],
        ['a lost wait after the first chunk', new Error('deployChunkedRun: chunk 1 of 2 did not index'), ['t0', null], 1],
        ['a second chunk refused', REFUSED, ['t0', 't1'], 2],
    ])('says to check first and to finish the run: %s', async (_name, error, txids, sent) => {
        const utils = await failWith(error, [run(...txids)]);

        const shown = utils.getByTestId('confirm-error');
        expect(shown).toHaveTextContent(`${CHECK_FIRST} Unfinished publish: ${sent} of 3 transactions have already been sent. Finishing costs only the remaining ones; starting over pays for all of them again.`);
        expect(shown).not.toHaveTextContent(/nothing was|try again|publish failed/i);
    });

    it.each([
        ['nothing was sent', SHORTFALL, [run(null, null)]],
        ['only another contract has chunks out', SHORTFALL, [{ ...run('t0', null), id: 'other' }]],
        ['the network refused the first chunk', REFUSED, [run('t0', null)]],
    ])('keeps the plain reason when %s', async (_name, error, records) => {
        const utils = await failWith(error, records);

        expect(utils.getByTestId('confirm-error')).not.toHaveTextContent(CHECK_FIRST);
    });

    it('keeps the freeze reason so the way forward is not hidden', async () => {
        const utils = await failWith(Object.assign(new Error('frozen'), { name: 'PanicModeActiveError' }), [run('t0', null)]);

        expect(utils.getByTestId('confirm-error')).not.toHaveTextContent(CHECK_FIRST);
    });

    it('keeps the password error over an older unfinished run', async () => {
        const utils = await failWith(Object.assign(new Error('bad'), { name: 'InvalidPasswordError' }), [run('t0', null)]);

        expect(document.body).toHaveTextContent('Incorrect password.');
        expect(utils.container).not.toHaveTextContent(CHECK_FIRST);
    });

    const stopped = (code) => Object.assign(new Error('stopped'), { name: 'DeployStoppedError', code });

    it('ends on the start-up failure, with nothing left to approve', async () => {
        const utils = await failWith(stopped('constructor-failed'), [pendingRecord({
            codeHash: 'ab', chunks: chunks('t0', 't1'), deployTxid: 'final',
            stage: 'failed', failureCode: 'constructor-failed', failureReason: 'out_of_resource',
        })]);

        expect(utils.getByTestId('confirm-refusal')).toHaveTextContent("The contract's start-up code failed, so no contract was created. To publish again, change the code or use another address. The 3 parts already sent stay paid.");
        expect(utils.container).not.toHaveTextContent('out_of_resource');
    });

    it.each([
        ['fee-not-checked', "The protocol fee couldn't be checked. Try again."],
        ['fee-over-limit', 'The protocol fee is now higher than you approved, so the wallet stopped before paying more.'],
        ['xchain-short', "This address didn't have enough XCHAIN for the last part, so no contract was created. Add XCHAIN, then resume."],
        ['coin-fee-refused', "The network didn't accept the protocol fee paid with the last part, so no contract was created. Resuming sends that part again."],
        ['source-asleep', 'This address is locked, so the network refused the last part and no contract was created. Resume when the lock ends.'],
        ['start-up-failed', "The contract's start-up code failed, so no contract was created. Resuming pays for the last part again, and the same code can fail again."],
        ['final-part-retry', 'The network refused the last part, so no contract was created. Resuming sends that part again.'],
    ])('says why the run paused (%s) and counts what was sent', async (code, reason) => {
        const utils = await failWith(stopped(code), [run('t0', 't1')]);

        expect(utils.getByTestId('confirm-error')).toHaveTextContent(`${reason} Unfinished publish: 2 of 3 transactions have already been sent.`);
        expect(utils.container).not.toHaveTextContent('Nothing was sent');
    });

    it('does not advise finishing a source that the network will refuse', async () => {
        const utils = await failWith(stopped('contract-refused-soon'), [run('t0', 't1')]);

        const shown = utils.getByTestId('confirm-error');
        expect(shown).toHaveTextContent('A network rule that starts soon makes this contract too heavy to load, so the wallet stopped. Publish a smaller contract. The 2 parts already sent stay paid.');
        expect(shown).not.toHaveTextContent('Unfinished publish');
    });

    it('says that nothing was sent only when no part was', async () => {
        const utils = await failWith(stopped('fee-not-checked'), []);

        expect(utils.getByTestId('confirm-error')).toHaveTextContent("The protocol fee couldn't be checked. Try again. Nothing was sent.");
    });

    it('finishes the saved run when it is approved again', async () => {
        const requests = [];
        const asked = [];
        let listed = [];
        let utils;
        await domAct(async () => {
            utils = mount([], {
                signerReady: () => Promise.resolve({ ready: true }),
                listPendingDeploys: () => Promise.resolve(listed),
                quoteProtocolFee: (request) => { asked.push(request.resumeId); return Promise.resolve({ ...TOTAL }); },
                deployChunked: (request) => {
                    requests.push(request);
                    listed = [{ ...run('t0', null), id: requests[0].publishId }];
                    return requests.length === 1 ? Promise.reject(stopped('fee-not-checked')) : Promise.resolve({ txid: 'done' });
                },
            });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '200000' } });
            await drain();
        });
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' })); await drain(); });
        await priced(utils);
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: /^Approve/ })); await drain(60); });
        const { publishId } = requests[0];
        await waitFor(() => expect(asked).toEqual([undefined, publishId]), { timeout: 2500 });
        await priced(utils);
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: /^Approve/ })); await drain(60); });
        expect(requests.map((request) => request.resumeId)).toEqual([undefined, publishId]);
    });
});

describe('DeployContractForm review of a chunked publish', () => {
    async function review(plan) {
        let utils;
        await domAct(async () => {
            utils = mount([], { planDeploy: () => Promise.resolve(plan) });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '200000' } });
            await drain();
        });
        await domAct(async () => {
            // The standard action label is Title Case.
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });
        return utils;
    }

    it('totals the known network fees and names every transaction of the run', async () => {
        const utils = await review({ single: false, totalChunks: 2, codeHash: 'ab' });

        expect(utils.getByRole('heading', { name: 'Confirm' })).toBeInTheDocument();
        expect(utils.getByText('Transactions').nextSibling)
            .toHaveTextContent('2 chunks and 1 assembling transaction');
        await priced(utils);
        expect(utils.getByTestId('confirm-fee-network')).toHaveTextContent('0.00091452 BTC');
        expect(utils.queryByTestId('confirm-total-main')).toBeNull();
    });

    it('requests and shows one protocol-fee total for the carriers and final transaction', async () => {
        const quoteProtocolFee = vi.fn().mockResolvedValue({ ...TOTAL });
        let utils;
        await domAct(async () => {
            utils = mount([], {
                quoteProtocolFee,
                planDeploy: () => Promise.resolve({
                    single: false,
                    totalChunks: 2,
                    codeHash: 'ab',
                }),
            });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '200000' } });
            await drain();
        });

        await waitFor(() => expect(quoteProtocolFee).toHaveBeenCalled(), { timeout: 2500 });
        const request = quoteProtocolFee.mock.calls.at(-1)[0];
        expect(request.actionData).toMatchObject({
            action: 'DEPLOY', params: { CODE: SOURCE, GAS_LIMIT: '200000' },
        });
        expect(quoteProtocolFee).toHaveBeenCalledTimes(1);

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });
        expect(utils.getByTestId('confirm-fee-protocol')).toHaveTextContent('About 1.5 XCHAIN in all, never more than 1.65 XCHAIN');
    });

    it('shows the multipart total in coin when Bitcoin coin payment is selected', async () => {
        const quoteProtocolFee = vi.fn().mockResolvedValue({ ...TOTAL });
        let utils;
        await domAct(async () => {
            utils = mount([], {
                quoteProtocolFee,
                planDeploy: () => Promise.resolve({
                    single: false,
                    totalChunks: 2,
                    codeHash: 'ab',
                }),
            });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '200000' } });
            await drain();
        });
        await waitFor(() => expect(quoteProtocolFee).toHaveBeenCalled(), { timeout: 2500 });
        fireEvent.click(utils.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.click(utils.getByRole('switch', { name: 'Pay protocol fee in BTC' }));
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });

        expect(utils.getByTestId('confirm-fee-protocol')).toHaveTextContent('About 0.000015 BTC in all, never more than 0.0000165 BTC');
    });

    it.each([
        ['has no price', null, "The protocol fee couldn't be checked. Try again."],
        ['is refused for its load', { supported: true, valid: false, error: 'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)' },
            "This contract is too heavy for the network to load, so it can't be published. Publish a smaller contract."],
        ['is refused for its size', { supported: true, valid: false, error: 'invalid: CODE_ENCODING (exceeds max size)' },
            "This contract is over the network's size limit, so it can't be published. Publish a smaller contract."],
    ])('has nothing to approve when the publish %s, and asks again on the next review', async (_name, quote, text) => {
        const deployChunked = vi.fn();
        const quoteProtocolFee = vi.fn().mockResolvedValueOnce(quote).mockResolvedValue({ ...TOTAL });
        let utils;
        await domAct(async () => {
            utils = mount([], { quoteProtocolFee, deployChunked, signerReady: () => Promise.resolve({ ready: true }) });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '200000' } });
            await drain();
        });
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' })); await drain(); });
        await waitFor(() => expect(utils.getByTestId('confirm-refusal')).toHaveTextContent(text), { timeout: 2500 });
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: /^Approve/ })); await drain(40); });
        expect(deployChunked).not.toHaveBeenCalled();

        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: 'Reject' })); await drain(); });
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' })); await drain(); });
        await priced(utils);
        expect(quoteProtocolFee).toHaveBeenCalledTimes(2);
    });

    it('says that start-up gas comes on top when XCHAIN pays and no start-up price is known', async () => {
        let utils;
        await domAct(async () => {
            utils = mount([], { quoteProtocolFee: () => Promise.resolve({ ...TOTAL, startupGasExtra: true }) });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '200000' } });
            await drain();
        });
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' })); await drain(); });
        await priced(utils);
        expect(utils.getByTestId('confirm-fee-protocol'))
            .toHaveTextContent('About 1.5 XCHAIN in all, never more than 1.65 XCHAIN, plus the gas its start-up code uses');
    });

    it('explains the selected start-up limit in the active payment lane', async () => {
        const quoteProtocolFee = vi.fn().mockResolvedValue({
            supported: true,
            valid: null,
            xchainFee: '2.01303',
            requiredFeeNative: '0.02354421',
            requiredFeeSats: 2354421,
            requiredFeeSatsExact: '2354421',
            constructorFeeSelected: true,
            constructorFees: {
                least: { xchain: '1.01303' },
                chosenLimit: {
                    xchain: '2.01303', native: '0.02354421', nativeSatsExact: '2354421',
                },
            },
        });
        let utils;
        await domAct(async () => {
            utils = mount([], { quoteProtocolFee });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '100000' } });
            await drain();
        });

        await waitFor(() => expect(utils.getByText(
            'Start-up code costs up to 1 XCHAIN at this gas limit.',
        )).toBeInTheDocument(), { timeout: 2500 });
        fireEvent.click(utils.getByRole('button', { name: /^Speed and Fees/ }));
        fireEvent.click(utils.getByRole('switch', { name: 'Pay protocol fee in BTC' }));
        expect(utils.getByText(
            "The whole start-up gas limit is paid, and what isn't used isn't returned.",
        )).toBeInTheDocument();
    });

    it('passes the reviewed multipart total as the submission cap', async () => {
        const deployChunked = vi.fn().mockResolvedValue({ txid: 'published' });
        const quoteProtocolFee = vi.fn().mockResolvedValue({ ...TOTAL });
        let utils;
        await domAct(async () => {
            utils = mount([], {
                quoteProtocolFee,
                deployChunked,
                signerReady: () => Promise.resolve({ ready: true }),
                planDeploy: () => Promise.resolve({
                    single: false,
                    totalChunks: 2,
                    codeHash: 'ab',
                }),
            });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '200000' } });
            await drain();
        });
        await waitFor(() => expect(quoteProtocolFee).toHaveBeenCalled(), { timeout: 2500 });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: /^Approve/ }));
            await drain(40);
        });

        expect(deployChunked).toHaveBeenCalledWith(expect.objectContaining({
            approvedNativeFeeSats: '1650',
            approvedXchainFee: '1.65',
        }));
    });
});
