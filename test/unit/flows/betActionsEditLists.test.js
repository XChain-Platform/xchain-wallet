// Copyright © 2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act as domAct, fireEvent } from '@testing-library/react';
import React from 'react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

vi.mock('../../../packages/core/src/shared/components/ListPickerScreen.jsx', () => ({
    ListPickerScreen: ({ title, onSelect }) => React.createElement(
        'button',
        { type: 'button', onClick: () => onSelect({ actionIndex: '81', name: 'Picked list' }) },
        `Pick ${title}`,
    ),
}));

afterEach(() => { resetWalletModes(); });
import { OracleConsole } from '../../../packages/core/src/shared/routes/OracleConsole.jsx';
import { decodeAction } from '../../../packages/core/src/decoder/actionDecoder.js';

const { submitCalls } = vi.hoisted(() => ({ submitCalls: [] }));
vi.mock('../../../packages/core/src/flows/submitAction.js', () => ({
    submitAction: async (opts) => {
        submitCalls.push(opts);
        return { txid: 'feed-list-edit' };
    },
}));

import {
    buildEditFeedListsParams,
    editBetFeedListsAction,
} from '../../../packages/core/src/flows/betActions.js';

const CHAIN = 'bitcoin-mainnet';
const OWNER = 'bc1qownerexampleexampleexampleexamplexx';
const ADDRESS = Object.freeze({
    id: 'address-1',
    address: OWNER,
    publicKey: '02aabbcc',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
});

function sdkHarness() {
    const createAction = vi.fn(() => ({ actionString: 'BET|4|42||0' }));
    return { sdk: { actions: { createAction } }, createAction };
}

describe('BET v4 feed-list action flow', () => {
    it('pins v4, preserves retain/detach, and validates with the SDK composer', async () => {
        submitCalls.length = 0;
        const { sdk, createAction } = sdkHarness();
        await editBetFeedListsAction({
            sdkRegistry: { get: () => sdk },
            chainRegistry: {},
            chainId: CHAIN,
            from: ADDRESS,
            signer: {},
            trackPendingTx: false,
            params: { feedActionIndex: 42, allowList: '', blockList: 0 },
        });

        const params = {
            version: 4,
            feedActionIndex: '42',
            allowList: '',
            blockList: '0',
        };
        expect(createAction).toHaveBeenCalledWith({ action: 'BET', params });
        expect(submitCalls).toHaveLength(1);
        expect(submitCalls[0].actionData).toEqual({ action: 'BET', params });
        expect(submitCalls[0].pendingTxMeta).toBeUndefined();
    });

    it('refuses an empty edit before signing and lets the SDK reject bad replacements', () => {
        const { sdk, createAction } = sdkHarness();
        expect(() => buildEditFeedListsParams(sdk, { feedActionIndex: 42 }))
            .toThrow(/allow-list or block-list change/);
        expect(createAction).not.toHaveBeenCalled();

        createAction.mockImplementationOnce(() => { throw new Error('BLOCK_LIST must differ from ALLOW_LIST'); });
        expect(() => buildEditFeedListsParams(sdk, {
            feedActionIndex: 42, allowList: 7, blockList: 7,
        })).toThrow(/must differ/);
    });
});

describe('BET v4 signing description', () => {
    it('explains list semantics and stateful restrictions', () => {
        const decoded = decodeAction({
            action: 'BET',
            params: {
                version: 4,
                feedActionIndex: 42,
                allowList: '',
                blockList: 0,
            },
        });
        expect(decoded.summary).toBe('Edit membership lists for market 42');
        expect(decoded.details.find((row) => row.label === 'Allow list')?.value).toBe('Retain current');
        expect(decoded.details.find((row) => row.label === 'Block list')?.value).toBe('Detach');
        expect(decoded.warnings.join(' ')).toMatch(/market creator.*market is open/);
        expect(decoded.warnings.join(' ')).toContain('future purchases only');
    });
});

async function drain(rounds = 16) {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
}

function routeHarness(feeds, { walletMode = 'full' } = {}) {
    const calls = [];
    // The wallet's mode is read from the wallet list, not from settings.
    publishWalletModes({ wallets: [{ id: 'wallet-1', walletMode }], activeWalletId: 'wallet-1' });
    const target = {
        getAddressesByChain: () => Promise.resolve({ [CHAIN]: [ADDRESS] }),
        getSettings: () => Promise.resolve({}),
        listWallets: () => Promise.resolve([{ id: 'wallet-1', name: 'W', walletMode }]),
        signerReady: () => Promise.resolve({ ready: false }),
        getSignerStatus: () => Promise.resolve({ status: 'locked' }),
        betFeeds: () => Promise.resolve({ data: feeds }),
        getListByActionIndex: ({ actionIndex }) => Promise.resolve(
            actionIndex === '12' ? { name: 'Existing members', list: [] } : { list: [] },
        ),
        preflight: () => Promise.resolve({ verdict: 'pass', findings: [], unverified: [] }),
        composeBetForConfirm: (args) => {
            calls.push({ method: 'composeBetForConfirm', args });
            return Promise.resolve({
                psbt: 'aa00',
                encoding: 'psbt',
                actionString: `BET|4|${args.params.feedActionIndex}|${args.params.allowList}|${args.params.blockList}`,
                version: 4,
                betParams: { version: 4, ...args.params },
            });
        },
        buildBetActionPsbtRequest: (args) => {
            calls.push({ method: 'buildBetActionPsbtRequest', args });
            return Promise.resolve({ psbtHex: '70736274ff00', chainId: args.chainId });
        },
        sendMessage: (method, args) => {
            calls.push({ method, args });
            return Promise.resolve({ txid: 'edit' });
        },
    };
    const messaging = new Proxy(target, {
        get(obj, prop) {
            if (prop in obj) return obj[prop];
            return (args) => {
                calls.push({ method: String(prop), args });
                return Promise.resolve({});
            };
        },
    });
    return { messaging, calls };
}

function mountConsole(messaging) {
    return render(React.createElement(
        MessagingProvider,
        { shell: 'web', messaging },
        React.createElement(OracleConsole, { walletId: 'wallet-1', onBack() {} }),
    ));
}

function buttonsNamed(utils, name) {
    return Array.from(utils.container.querySelectorAll('button'))
        .filter((button) => (button.textContent || '').trim() === name);
}

// An action list row (G101) reads its title then its description, so it is
// found by the title text alone.
function actionRowsTitled(utils, title) {
    return Array.from(utils.container.querySelectorAll('li button'))
        .filter((button) => (button.querySelector('[data-tone]:not([aria-hidden])')?.textContent || '').trim() === title);
}

describe('OracleConsole owner-only open-feed editor', () => {
    const openOwned = {
        action_index: '42', source: OWNER, label: 'Open owned', outcomes: 'Yes,No',
        deadline: 2000000000, expire_at: 2000003600, feed_status: 'open',
        allow_list: '12', block_list: null,
    };
    const closedOwned = {
        ...openOwned, action_index: '43', label: 'Closed owned', feed_status: 'closed',
    };
    const openForeign = {
        ...openOwned, action_index: '44', label: 'Open foreign', source: 'bc1qsomeoneelse',
    };

    it('offers one editor only for the open feed owned by the signing address', async () => {
        const { messaging, calls } = routeHarness([openOwned, closedOwned, openForeign]);
        let utils;
        await domAct(async () => {
            utils = mountConsole(messaging);
            await drain();
        });

        expect(actionRowsTitled(utils, 'Edit lists')).toHaveLength(1);
        await domAct(async () => {
            fireEvent.click(actionRowsTitled(utils, 'Edit lists')[0]);
            await drain();
        });
        // Picker fields (G114): the market's bound list reads by name, an
        // unbound one reads "None set".
        expect(utils.getByRole('button', { name: 'Allow list: Existing members (List #12)' })).toBeTruthy();
        expect(utils.getByRole('button', { name: 'Block list: None set' })).toBeTruthy();
        expect(utils.container.textContent).toContain('Changes affect future purchases only');

        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: /^Allow list:/ }));
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByRole('button', { name: 'Pick Choose Allow-List' }));
            await drain();
        });
        expect(utils.getByRole('button', { name: 'Allow list: Picked list (List #81)' })).toBeTruthy();
        await domAct(async () => {
            fireEvent.click(buttonsNamed(utils, 'Update Lists')[0]);
            await drain();
        });
        const compose = calls.find((call) => call.method === 'composeBetForConfirm');
        expect(compose.args.builder).toBe('editFeedListsParams');
        expect(compose.args.params).toEqual({
            feedActionIndex: '42', allowList: '81', blockList: '',
        });

        await domAct(async () => {
            fireEvent.change(utils.getByLabelText('Password'), { target: { value: 'test password' } });
            await drain();
        });
        await domAct(async () => {
            fireEvent.click(utils.getByTestId('confirm-approve'));
            await drain();
        });
        const submit = calls.find((call) => call.method === 'editBetFeedListsAction');
        expect(submit.args.password).toBe('test password');
        expect(submit.args.params).toEqual(compose.args.params);
        expect(submit.args.prebuiltPsbt).toBeTruthy();
    });

    it('builds an unsigned list edit in watcher mode without a password', async () => {
        const { messaging, calls } = routeHarness([openOwned], { walletMode: 'watcher' });
        let utils;
        await domAct(async () => {
            utils = mountConsole(messaging);
            await drain();
        });
        fireEvent.click(actionRowsTitled(utils, 'Edit lists')[0]);
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: /^Allow list:/ })); await drain(); });
        await domAct(async () => { fireEvent.click(utils.getByRole('button', { name: 'Pick Choose Allow-List' })); await drain(); });
        expect(utils.queryByLabelText('Password')).toBeNull();
        await domAct(async () => {
            fireEvent.click(buttonsNamed(utils, 'Create Unsigned Transaction')[0]);
            await drain();
        });
        expect(calls.find((call) => call.method === 'buildBetActionPsbtRequest')?.args).toMatchObject({
            builder: 'editFeedListsParams',
            params: { feedActionIndex: '42', allowList: '81', blockList: '' },
        });
        expect(calls.some((call) => call.method === 'editBetFeedListsAction')).toBe(false);
        expect(utils.getByLabelText('Unsigned transaction code')).toBeTruthy();
    });
});

describe('BET v4 host wiring', () => {
    it('registers software, hardware, and compose routes', () => {
        // The bet routes live in the betting host module the background host
        // calls (the Mac App Store main process registers none of them).
        const createHost = readFileSync('packages/extension/src/background/createBackgroundHost.js', 'utf8');
        expect(createHost).toContain('registerBettingHostRoutes({');
        const host = readFileSync('packages/extension/src/background/bettingHostRoutes.js', 'utf8');
        expect(host).toContain("registerHwHandler('action.editBetFeedLists.hw', editBetFeedListsAction)");
        expect(host).toContain("host.register('action.editBetFeedLists'");
        expect(host).toContain("'editFeedListsParams'");
    });
});
