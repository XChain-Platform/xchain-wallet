// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A contract's constructor arguments are the repeating tail of its DEPLOY v0
// (inline) or v2 (assembling) action. Past 8192 compiled bytes that action
// rides a Taproot envelope the wallet cannot verify, and for a chunked source
// every chunk before it is already paid for. The form refuses before compose,
// naming the limit, how many arguments fit and how many were given.

import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, act as domAct, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { DeployContractForm } from '../../../packages/core/src/shared/routes/DeployContractForm.jsx';

const CHAIN = 'bitcoin-mainnet';
const SOURCE = 'module.exports = { meta: { name: "T", description: "d" }, run() { return 1; } };';
const ADDRESS = Object.freeze({
    id: 'addr-hd-0',
    address: 'bc1qexampleexampleexampleexampleexampleex',
    publicKey: '02aabbcc',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
});
const args = (n) => Array.from({ length: n }, (_, i) => String(i).padStart(44, 'x'));

/** The host's total for a three-part publish and its last transaction. */
const TOTAL = Object.freeze({
    supported: true, valid: null, xchainFee: '1.5', expectedNative: '0.00001500', minAcceptable: '0.00001425',
    maxAcceptable: '0.00001650', requiredFeeNative: '0.00001500', requiredFeeSats: 1500, requiredFeeSatsExact: '1500',
    limitFeeSatsExact: '1650', limitXchainFee: '1.65', multipartFee: true, transactionCount: 4,
});

function mount({ single }) {
    const composeForConfirm = vi.fn().mockResolvedValue(null);
    const planDeploy = vi.fn().mockResolvedValue(single
        ? { single: true, totalChunks: 0, codeHash: 'ab' }
        : { single: false, totalChunks: 3, codeHash: 'ab' });
    const target = {
        getAddressesByChain: () => Promise.resolve({ [CHAIN]: [ADDRESS] }),
        getActiveAddresses: () => Promise.resolve({}),
        getSettings: () => Promise.resolve({ walletMode: 'full' }),
        signerReady: () => Promise.resolve({ ready: false }),
        getSignerStatus: () => Promise.resolve({ status: 'locked' }),
        listContractTemplates: () => Promise.resolve({ templates: [], patterns: [] }),
        listPendingDeploys: () => Promise.resolve([]),
        planDeploy,
        getContractExportedMeta: () => Promise.resolve(null),
        composeForConfirm,
    };
    const messaging = new Proxy(target, {
        get(object, property) {
            return property in object ? object[property] : () => Promise.resolve({});
        },
    });
    return { messaging, composeForConfirm, planDeploy };
}

async function drain(rounds = 16) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

async function fillAndPublish({ messaging, source, constructorParams }) {
    let utils;
    await domAct(async () => {
        utils = render(
            <MessagingProvider shell="web" messaging={messaging}>
                <DeployContractForm walletId="w" onBack={() => {}} />
            </MessagingProvider>,
        );
        await drain();
    });
    await domAct(async () => {
        fireEvent.change(utils.getByLabelText('Code source'), { target: { value: source } });
        fireEvent.change(utils.getByLabelText('Gas limit'), { target: { value: '100000' } });
        fireEvent.change(utils.getByLabelText('Constructor params'), { target: { value: constructorParams } });
        await drain();
    });
    await domAct(async () => {
        // The standard action label is Title Case.
        fireEvent.click(utils.getByRole('button', { name: 'Publish Contract' }));
        await drain();
    });
    return utils;
}

afterEach(() => cleanup());

describe('DeployContractForm refuses constructor arguments too large to verify, before compose', () => {
    it('refuses an inline deploy whose arguments push it past 8192 bytes', async () => {
        const { messaging, composeForConfirm } = mount({ single: false });
        const utils = await fillAndPublish({ messaging, source: SOURCE, constructorParams: args(300).join('|') });

        expect(utils.container.textContent).toMatch(
            /This deploy has 300 arguments \(13,\d{3} bytes\), but one action holds 8,192 bytes, which fits 1[78]\d of them\. Remove 1[12]\d arguments\./,
        );
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('refuses a chunked source whose assembling action cannot be verified', async () => {
        const { messaging, composeForConfirm } = mount({ single: false });
        const bigSource = `${SOURCE}\n// ${'z'.repeat(9000)}`;
        const utils = await fillAndPublish({ messaging, source: bigSource, constructorParams: args(300).join('|') });

        expect(utils.container.textContent).toMatch(/This deploy has 300 arguments/);
        expect(composeForConfirm).not.toHaveBeenCalled();
    });

    it('lets a chunked source with no arguments through to review', async () => {
        const { messaging } = mount({ single: false });
        const bigSource = `${SOURCE}\n// ${'z'.repeat(9000)}`;
        const utils = await fillAndPublish({ messaging, source: bigSource, constructorParams: '' });

        expect(utils.container.textContent).not.toMatch(/one action holds/);
    });
});

describe('DeployContractForm plans the action shape it will send', () => {
    it('replans with normalized staking fields', async () => {
        const { messaging, planDeploy } = mount({ single: true });
        let utils;
        await domAct(async () => {
            utils = render(
                <MessagingProvider shell="web" messaging={messaging}>
                    <DeployContractForm walletId="w" onBack={() => {}} />
                </MessagingProvider>,
            );
            await drain();
        });
        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Code source'), { target: { value: SOURCE } });
            fireEvent.change(utils.getByLabelText('Cooldown blocks'), { target: { value: '144' } });
            await drain();
        });
        expect(planDeploy).toHaveBeenLastCalledWith(expect.objectContaining({
            cooldownBlocks: '144', slashDestination: 'BURN',
        }));
    });
});

describe('Back on the hardware sign page during a chunked deploy', () => {
    it('returns to the review with no error and re-lists the resumable run', async () => {
        const { messaging } = mount({ single: false });
        const back = Object.assign(new Error('signPsbt failed: Signing stopped from the hardware wallet page (HW_SIGN_BACK).'), { code: 'HW_SIGN_BACK' });
        const deployChunkedHw = vi.fn().mockRejectedValue(back);
        const listPendingDeploys = vi.fn().mockResolvedValue([]);
        Object.assign(messaging, {
            getAddressesByChain: () => Promise.resolve({ [CHAIN]: [{ ...ADDRESS, source: 'trezor' }] }),
            getActiveAddresses: () => Promise.resolve({ [CHAIN]: { id: ADDRESS.id, address: ADDRESS.address } }),
            getSignerStatus: () => Promise.resolve({ status: 'available' }),
            quoteProtocolFee: () => Promise.resolve({ ...TOTAL }),
            deployChunkedHw,
            listPendingDeploys,
        });
        const bigSource = `${SOURCE}\n// ${'z'.repeat(9000)}`;
        const utils = await fillAndPublish({ messaging, source: bigSource, constructorParams: '' });
        const publish = await utils.findByRole('button', { name: 'Approve' });
        await waitFor(() => expect(utils.getByTestId('confirm-fee-protocol')).toHaveTextContent('never more than 1.65 XCHAIN'), { timeout: 2500 });
        const listedBefore = listPendingDeploys.mock.calls.length;
        await domAct(async () => {
            fireEvent.click(publish);
            await drain(32);
        });

        expect(deployChunkedHw).toHaveBeenCalledTimes(1);
        expect(utils.container.textContent).not.toMatch(/HW_SIGN_BACK|hardware wallet page/);
        expect(utils.queryByRole('alert')).toBeNull();
        expect(utils.getByRole('button', { name: 'Approve' })).toBeTruthy();
        expect(listPendingDeploys.mock.calls.length).toBeGreaterThan(listedBefore);
    });
});
