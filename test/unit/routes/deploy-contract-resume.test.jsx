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
import { render, act as domAct, cleanup, fireEvent, within } from '@testing-library/react';
import React from 'react';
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

async function drain(rounds = 24) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

afterEach(() => cleanup());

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
        expect(dialog).toHaveTextContent('1 of 2 chunk transactions are already sent and paid for');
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

    async function failWith(error, records) {
        let listed = [];
        let utils;
        await domAct(async () => {
            utils = mount([], {
                signerReady: () => Promise.resolve({ ready: true }),
                listPendingDeploys: () => Promise.resolve(listed),
                deployChunked: () => { listed = records; return Promise.reject(error); },
            });
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '200000' } });
            await drain();
        });
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' })); await drain(); });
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
        expect(shown).toHaveTextContent(`${CHECK_FIRST} Unfinished publish: ${sent} of 2 chunk transactions have already been sent. Finishing costs only the remaining ones; starting over pays for all of them again.`);
        expect(shown).not.toHaveTextContent(/nothing was|try again|publish failed/i);
    });

    it.each([
        ['nothing was sent', SHORTFALL, [run(null, null)]],
        ['only another contract has chunks out', SHORTFALL, [{ ...run('t0', null), codeHash: 'cd' }]],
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
        expect(utils.getByTestId('confirm-fee-network')).toHaveTextContent('0.000045 BTC');
        expect(utils.queryByTestId('confirm-total-main')).toBeNull();
    });
});
