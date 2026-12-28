// Copyright (c) 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Everything typed, picked or read for one token stays with that token. After
// a token or network switch the form shows the new token's own record, also
// when that record was already at hand, and sends nothing chosen for the last.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { TokenAdminForm } from '../../../packages/core/src/shared/routes/TokenAdminForm.jsx';
import { isConfirmActive } from '../../../packages/core/src/shared/hooks/useConfirmAction.js';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { invalidateTokenInfo, writeTokenInfoCache } from '../../../packages/core/src/shared/utils/tokenInfoCache.js';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';

const CHAIN = 'bitcoin-mainnet';
const OTHER_CHAIN = 'litecoin-mainnet';

vi.mock('../../../packages/core/src/shared/routes/TokenPicker.jsx', () => ({
    TokenPicker: ({ onSelect }) => (
        <div>
            {[
                ['bitcoin-mainnet', 'FIRST'],
                ['bitcoin-mainnet', 'SECOND'],
                ['litecoin-mainnet', 'FIRST'],
            ].map(([chainId, tick]) => (
                <button key={`${chainId}:${tick}`} type="button" onClick={() => onSelect({ chainId, tick })}>
                    {`Pick ${tick} on ${chainId}`}
                </button>
            ))}
        </div>
    ),
}));

const SOURCE = {
    id: 'addr-1',
    address: 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu',
    publicKey: '02aa',
    derivationPath: "m/84'/0'/0'/0/0",
    source: 'hd',
    signerId: 'signer-1',
};
const RECIPIENT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const LIST_NAMES = { 11: 'Friends', 12: 'Refused', 21: 'Partners', 22: 'Closed' };

const BASE = { divisibility: 8, locks: {}, creator: SOURCE.address, totalSupply: '10', maxSupply: null };
const FIRST = {
    ...BASE,
    chainId: CHAIN,
    tick: 'FIRST',
    mintMax: '1000',
    mintAddressMax: '5000',
    mintStartBlock: '800000',
    mintStopBlock: '950000',
    callbackBlock: '800000',
    callbackTick: 'PAY',
    callbackAmount: '2',
};
const SECOND = {
    ...BASE,
    chainId: CHAIN,
    tick: 'SECOND',
    mintMax: '200',
    mintAddressMax: '7000',
    mintStartBlock: '700000',
    mintStopBlock: '960000',
    callbackBlock: '700000',
    callbackTick: 'OTHERPAY',
    callbackAmount: '4',
};
// A token bound to a list cannot be bridged, so each mode has its own records.
const RECORDS = {
    'mint-settings': [FIRST, SECOND],
    'callback-settings': [FIRST, SECOND],
    'access-lists': [
        { ...FIRST, allowList: '11', blockList: '12' },
        { ...SECOND, allowList: '21', blockList: '22' },
    ],
    'bridge-settings': [
        { ...FIRST, bridgeChains: 'LTC', minDepth: 20 },
        { ...SECOND, bridgeChains: 'DOGE', minDepth: 40 },
    ],
};
const PREFILLED = Object.keys(RECORDS);

const MAX_TX = 'Max mint per transaction';
const OPENS = 'Minting opens at block';
const MINT_NOW = 'Mint supply now';
const SEND_TO = 'Send that new supply to';
const CALLBACK_BLOCK = 'Callback allowed from block';
const DEPTH = 'Minimum confirmations';
const FREEZE = 'Freeze settings permanently';
const LOCK_WORD = 'Type LOCK to confirm';

const SUBMIT = {
    'mint-settings': 'Update Mint Settings',
    'callback-settings': 'Update Callback Settings',
    'access-lists': 'Update Access Lists',
    'bridge-settings': 'Update Bridge Settings',
    description: 'Update Description',
    transfer: 'Transfer Ownership',
    lock: 'Lock Token',
};
const UNCHANGED = {
    'mint-settings': 'Enter at least one field to update.',
    'callback-settings': 'Enter at least one callback field to update.',
    'access-lists': 'Pick a different allow-list or block-list to apply.',
    'bridge-settings': 'Change a destination network, the minimum confirmations, or the freeze before applying.',
};

const field = (label) => screen.getByLabelText(label);
const picker = (name) => screen.getByRole('button', { name });
const type = (label, value) => fireEvent.change(field(label), { target: { value } });

// What the form shows once the given record has filled its fields.
const SHOWS = {
    'mint-settings': (r) => {
        expect(field(MAX_TX)).toHaveValue(r.mintMax);
        expect(field('Max mint per address')).toHaveValue(r.mintAddressMax);
        expect(field(OPENS)).toHaveValue(r.mintStartBlock);
        expect(field('Minting closes at block')).toHaveValue(r.mintStopBlock);
    },
    'callback-settings': (r) => {
        expect(field(CALLBACK_BLOCK)).toHaveValue(r.callbackBlock);
        expect(Number(field('Payout per unit').value)).toBe(Number(r.callbackAmount));
        expect(picker(new RegExp(`^Callback token: ${r.callbackTick}`))).toBeInTheDocument();
    },
    'access-lists': (r) => {
        expect(picker(/^Allow list: /)).toHaveTextContent(LIST_NAMES[r.allowList]);
        expect(picker(/^Block list: /)).toHaveTextContent(LIST_NAMES[r.blockList]);
    },
    'bridge-settings': (r) => {
        expect(picker(/^Destination networks: /)).toHaveTextContent(r.bridgeChains === 'LTC' ? 'Litecoin' : 'Dogecoin');
        expect(field(DEPTH)).toHaveValue(String(r.minDepth));
    },
};
const shows = (mode, record) => waitFor(() => SHOWS[mode](record));

/** Mounts the form over records keyed `chainId:tick`; an entry may be a promise. */
function mount(mode, records, { preset = false, walletMode = 'full', extra = {} } = {}) {
    publishWalletModes({ wallets: [{ id: 'w', walletMode }], activeWalletId: 'w' });
    const target = {
        getAddressesByChain: vi.fn().mockResolvedValue({ [CHAIN]: [SOURCE], [OTHER_CHAIN]: [SOURCE] }),
        getActiveAddresses: vi.fn().mockResolvedValue({ [CHAIN]: SOURCE, [OTHER_CHAIN]: SOURCE }),
        getSettings: vi.fn().mockResolvedValue({ walletMode }),
        signerReady: vi.fn().mockResolvedValue({ ready: true }),
        getSignerStatus: vi.fn().mockResolvedValue({ status: 'available' }),
        getTokenInfo: vi.fn(({ chainId, tick }) => Promise.resolve(
            records[`${chainId}:${tick}`] ?? { ...BASE, chainId, tick },
        )),
        getListByActionIndex: vi.fn(({ actionIndex }) => Promise.resolve({
            name: LIST_NAMES[actionIndex], members: ['a', 'b'],
        })),
        getIndexerWatermark: vi.fn().mockResolvedValue({ watermark: 900000 }),
        tokenHolderSummary: vi.fn().mockResolvedValue({ isDistributed: false, holderCount: 1 }),
        composeForConfirm: vi.fn(() => new Promise(() => {})),
        ...extra,
    };
    const messaging = new Proxy(target, {
        get(object, property) {
            return property in object ? object[property] : vi.fn().mockResolvedValue([]);
        },
    });
    render(
        <MessagingProvider shell="web" messaging={messaging}>
            <TokenAdminForm
                walletId="w"
                mode={mode}
                {...(preset ? { initialChainId: CHAIN, initialTick: 'FIRST', initialFromAddress: SOURCE.address } : {})}
                onBack={() => {}}
            />
        </MessagingProvider>,
    );
    return target;
}

const pair = (first, second) => ({ [`${CHAIN}:FIRST`]: first, [`${CHAIN}:SECOND`]: second });
const never = () => new Promise(() => {});
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

async function pick(tick, chainId = CHAIN) {
    await waitFor(() => expect(document.getElementById('token-admin-token')).not.toBeNull());
    fireEvent.click(document.getElementById('token-admin-token'));
    fireEvent.click(await screen.findByRole('button', { name: `Pick ${tick} on ${chainId}` }));
    await settle();
}

async function press(mode) {
    const button = screen.getByRole('button', { name: SUBMIT[mode] });
    await waitFor(() => expect(button).not.toHaveAttribute('aria-disabled', 'true'));
    await settle();
    await act(async () => { fireEvent.click(button); });
}

async function composedParams(target) {
    await waitFor(() => expect(target.composeForConfirm).toHaveBeenCalledTimes(1));
    return target.composeForConfirm.mock.calls[0][0].actionData.params;
}

async function expectRefused(target, message) {
    expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent(message);
    expect(target.composeForConfirm).not.toHaveBeenCalled();
}

afterEach(() => {
    cleanup();
    resetWalletModes();
    __clearTokenInfoCache();
});

describe.each(PREFILLED)('%s follows the chosen token', (mode) => {
    const [first, second] = RECORDS[mode];

    it('fills the fields again when the owner comes back before the other record loads', async () => {
        const target = mount(mode, pair(first, never()));
        await pick('FIRST');
        await shows(mode, first);
        await pick('SECOND');
        await pick('FIRST');
        await shows(mode, first);
        await press(mode);
        await expectRefused(target, UNCHANGED[mode]);
    });

    it('fills each token\'s own values when both records are at hand', async () => {
        const target = mount(mode, pair(first, second));
        await pick('FIRST');
        await shows(mode, first);
        await pick('SECOND');
        await shows(mode, second);
        await pick('FIRST');
        await shows(mode, first);
        await pick('SECOND');
        await shows(mode, second);
        expect(target.getTokenInfo.mock.calls.filter(([request]) => request.tick === 'SECOND')).toHaveLength(1);
        await press(mode);
        await expectRefused(target, UNCHANGED[mode]);
    });

    it('never fills the new token from a late record of the old one', async () => {
        let arrive;
        mount(mode, pair(new Promise((resolve) => { arrive = resolve; }), second));
        await pick('FIRST');
        await pick('SECOND');
        await shows(mode, second);
        await act(async () => { arrive(first); });
        await settle();
        SHOWS[mode](second);
    });

    it('fills from a late record of the new token, and of the first one again', async () => {
        const arrive = {};
        const late = (name) => new Promise((resolve) => { arrive[name] = resolve; });
        mount(mode, pair(late('first'), late('second')));
        await pick('FIRST');
        await act(async () => { arrive.first(first); });
        await shows(mode, first);
        await pick('SECOND');
        await act(async () => { arrive.second(second); });
        await shows(mode, second);
        await pick('FIRST');
        await shows(mode, first);
    });

    it('fills from the record that follows a failed read', async () => {
        const target = mount(mode, pair(first, { chainId: CHAIN, tick: 'SECOND', loadError: true }));
        await pick('FIRST');
        await shows(mode, first);
        await pick('SECOND');
        const again = await screen.findByRole('button', { name: 'Try Again' });
        target.getTokenInfo.mockImplementation(() => Promise.resolve(second));
        await act(async () => { fireEvent.click(again); });
        await shows(mode, second);
    });

    it('follows a network switch the same way', async () => {
        const abroad = { ...second, chainId: OTHER_CHAIN, tick: 'FIRST', ...(second.bridgeChains ? { bridgeChains: 'DOGE' } : {}) };
        mount(mode, { [`${CHAIN}:FIRST`]: first, [`${OTHER_CHAIN}:FIRST`]: abroad });
        await pick('FIRST');
        await shows(mode, first);
        await pick('FIRST', OTHER_CHAIN);
        await shows(mode, abroad);
        await pick('FIRST');
        await shows(mode, first);
    });

    it.each([['read when the form opens', false], ['already at hand', true]])(
        'fills the fields of a token given by the page that opened the form, %s',
        async (_what, cached) => {
            if (cached) writeTokenInfoCache(`${CHAIN}:FIRST`, first);
            const target = mount(mode, { [`${CHAIN}:FIRST`]: first }, { preset: true });
            await waitFor(() => expect(screen.getByRole('button', { name: SUBMIT[mode] })).toBeInTheDocument());
            await shows(mode, first);
            await press(mode);
            await expectRefused(target, UNCHANGED[mode]);
        },
    );
});

describe('lock switches follow the chosen token', () => {
    const lock = (key) => document.getElementById(`token-admin-lock-${key}`);
    const showsLocked = (locked) => waitFor(() => {
        expect(lock('mint').checked).toBe(locked);
        expect(lock('mint').disabled).toBe(locked);
        expect(lock('max_mint')).toBeEnabled();
        expect(lock('max_mint')).not.toBeChecked();
    });

    it.each([['at hand', false], ['late', true]])('shows each token\'s own locks when its record is %s', async (_what, late) => {
        let arrive;
        const locked = { ...FIRST, locks: { mint: true } };
        mount('lock', pair(locked, late ? new Promise((resolve) => { arrive = resolve; }) : SECOND));
        await pick('FIRST');
        await showsLocked(true);
        fireEvent.click(lock('max_mint'));
        await pick('SECOND');
        if (late) {
            expect(lock('mint')).toBeDisabled();
            await pick('FIRST');
            await showsLocked(true);
            await pick('SECOND');
            await act(async () => { arrive(SECOND); });
        }
        await showsLocked(false);
        fireEvent.click(lock('mint'));
        await pick('FIRST');
        await showsLocked(true);
        await pick('SECOND');
        await showsLocked(false);
    });
});

describe('what the owner chose for one token is not sent for the next', () => {
    it.each([['SECOND', CHAIN], ['FIRST', OTHER_CHAIN]])('empties the new supply and its destination for %s on %s', async (tick, chainId) => {
        const target = mount('mint-settings', {
            [`${CHAIN}:FIRST`]: FIRST,
            [`${chainId}:${tick}`]: { ...SECOND, chainId, tick },
        });
        await pick('FIRST');
        await shows('mint-settings', FIRST);
        type(MINT_NOW, '25');
        type(SEND_TO, RECIPIENT);
        await pick(tick, chainId);
        await shows('mint-settings', SECOND);
        expect(field(MINT_NOW)).toHaveValue('');
        expect(field(SEND_TO)).toHaveValue('');
        await press('mint-settings');
        await expectRefused(target, UNCHANGED['mint-settings']);
    });

    it('changes a token whose mint supply is locked without the amount typed for the last one', async () => {
        const target = mount('mint-settings', pair(FIRST, { ...SECOND, locks: { mint_supply: true } }));
        await pick('FIRST');
        await shows('mint-settings', FIRST);
        type(MINT_NOW, '25');
        type(SEND_TO, RECIPIENT);
        await pick('SECOND');
        await shows('mint-settings', SECOND);
        expect(field(MINT_NOW)).toBeDisabled();
        expect(field(MINT_NOW)).toHaveValue('');
        type(MAX_TX, '300');
        await press('mint-settings');
        expect(await composedParams(target)).toEqual({ VERSION: '2', TICK: 'SECOND', MAX_MINT: '300' });
    });

    it('keeps an amount typed before any token was chosen', async () => {
        mount('mint-settings', pair(FIRST, SECOND));
        await waitFor(() => expect(field(MINT_NOW)).toBeInTheDocument());
        type(MINT_NOW, '25');
        await pick('FIRST');
        await shows('mint-settings', FIRST);
        expect(field(MINT_NOW)).toHaveValue('25');
    });

    it('freezes the next token without the networks, depth or freeze of the last', async () => {
        const [first, second] = RECORDS['bridge-settings'];
        const target = mount('bridge-settings', pair(first, { ...second, bridgeChains: '-', minDepth: null }));
        await pick('FIRST');
        await shows('bridge-settings', first);
        fireEvent.click(picker(/^Destination networks: /));
        fireEvent.click(within(await screen.findByRole('group', { name: 'Destination Networks' })).getByLabelText('Dogecoin'));
        fireEvent.click(screen.getByRole('button', { name: 'Back to previous screen' }));
        type(DEPTH, '60');
        fireEvent.click(await screen.findByRole('switch', { name: FREEZE }));
        await pick('SECOND');
        await waitFor(() => expect(picker('Destination networks: None set')).toBeInTheDocument());
        expect(field(DEPTH)).toHaveValue('');
        expect(screen.getByRole('switch', { name: FREEZE })).not.toBeChecked();
        fireEvent.click(screen.getByRole('switch', { name: FREEZE }));
        await press('bridge-settings');
        expect(await composedParams(target)).toEqual({ VERSION: '7', TICK: 'SECOND', LOCK_BRIDGE: '1' });
    });

    it('asks for a change when the depth is only cleared', async () => {
        const [first] = RECORDS['bridge-settings'];
        const target = mount('bridge-settings', { [`${CHAIN}:FIRST`]: first }, { preset: true });
        await waitFor(() => expect(field(DEPTH)).toHaveValue('20'));
        type(DEPTH, '');
        await press('bridge-settings');
        await expectRefused(target, UNCHANGED['bridge-settings']);
    });

    it.each([
        ['description', 'Description', 'A note about the first token'],
        ['transfer', 'New owner address', RECIPIENT],
        ['lock', LOCK_WORD, 'LOCK'],
    ])('empties what was typed in %s', async (mode, label, value) => {
        const target = mount(mode, pair(FIRST, SECOND));
        await pick('FIRST');
        fireEvent.change(screen.getByRole('textbox', { name: new RegExp(label) }), { target: { value } });
        await pick('SECOND');
        expect(screen.getByRole('textbox', { name: new RegExp(label) })).toHaveValue('');
        await press(mode);
        expect(await screen.findByRole('alert', { name: 'Form errors' })).toBeInTheDocument();
        expect(target.composeForConfirm).not.toHaveBeenCalled();
    });

    it('drops the refusal shown for the last token', async () => {
        const target = mount('mint-settings', pair({ ...FIRST, maxSupply: '12' }, SECOND));
        await pick('FIRST');
        await shows('mint-settings', FIRST);
        type(MINT_NOW, '25');
        await press('mint-settings');
        await expectRefused(target, 'FIRST can still be minted.');
        await pick('SECOND');
        await shows('mint-settings', SECOND);
        expect(screen.queryByRole('alert', { name: 'Form errors' })).toBeNull();
        expect(document.body).not.toHaveTextContent('can still be minted');
    });

    it('does not call the next token distributed while its holders are being read', async () => {
        mount('callback-settings', pair(FIRST, SECOND), {
            extra: {
                tokenHolderSummary: vi.fn(({ tick }) => (tick === 'FIRST'
                    ? Promise.resolve({ isDistributed: true, holderCount: 3 }) : never())),
            },
        });
        await pick('FIRST');
        await waitFor(() => expect(field(CALLBACK_BLOCK)).toBeDisabled());
        await pick('SECOND');
        await shows('callback-settings', SECOND);
        expect(field(CALLBACK_BLOCK)).toBeEnabled();
    });

    it('does not show one network\'s height for another while it is being read', async () => {
        mount('mint-settings', { [`${CHAIN}:FIRST`]: FIRST, [`${OTHER_CHAIN}:FIRST`]: { ...SECOND, chainId: OTHER_CHAIN, tick: 'FIRST' } }, {
            extra: {
                getIndexerWatermark: vi.fn(({ chainId }) => (chainId === CHAIN
                    ? Promise.resolve({ watermark: 900000 }) : never())),
            },
        });
        await pick('FIRST');
        await waitFor(() => expect(document.body).toHaveTextContent('Current block: 900000.'));
        await pick('FIRST', OTHER_CHAIN);
        await shows('mint-settings', SECOND);
        expect(document.body).not.toHaveTextContent('Current block:');
    });
});

describe('list names after a switch', () => {
    const [first, second] = RECORDS['access-lists'];

    it('names a list both tokens are bound to', async () => {
        const shared = { ...second, allowList: '11' };
        mount('access-lists', pair(first, shared));
        await pick('FIRST');
        await shows('access-lists', first);
        await pick('SECOND');
        await shows('access-lists', shared);
        await pick('FIRST');
        await shows('access-lists', first);
        await settle();
        SHOWS['access-lists'](first);
    });

    it('never puts the last token\'s list name on the next token\'s list', async () => {
        mount('access-lists', pair(first, second), {
            extra: {
                getListByActionIndex: vi.fn(({ actionIndex }) => (String(actionIndex).startsWith('1')
                    ? Promise.resolve({ name: LIST_NAMES[actionIndex], members: ['a'] }) : never())),
            },
        });
        await pick('FIRST');
        await shows('access-lists', first);
        await pick('SECOND');
        await waitFor(() => expect(picker(/^Allow list: /)).toHaveTextContent('21'));
        expect(document.body).not.toHaveTextContent(/Friends|Refused/);
    });
});

describe('another token picked while Review still works', () => {
    const COMPOSED = {
        action: 'ISSUE', chainId: CHAIN, psbt: 'psbt-1', encoding: 'OP_RETURN', actionString: 'ISSUE|2|FIRST',
        decoded: { summary: 'Issue FIRST', details: [], warnings: [], valid: true },
        rawVsize: 200, outputs: [], quote: null, tamperVerified: true,
    };
    const holding = (value) => {
        let release;
        const gate = new Promise((resolve) => { release = () => resolve(value); });
        return { gate, release };
    };

    it('opens no confirm page for either token when it composes', async () => {
        const { gate, release } = holding(COMPOSED);
        const target = mount('mint-settings', pair(FIRST, SECOND), { extra: { composeForConfirm: vi.fn(() => gate) } });
        await pick('FIRST');
        await shows('mint-settings', FIRST);
        type(MAX_TX, '1500');
        await press('mint-settings');
        expect((await composedParams(target)).TICK).toBe('FIRST');
        await pick('SECOND');
        await act(async () => { release(); });
        await settle();
        expect(screen.queryByTestId('confirm-modal')).toBeNull();
        expect(screen.queryByRole('alert', { name: 'Form errors' })).toBeNull();
        await shows('mint-settings', SECOND);
        // The page works on for the token now chosen.
        type(MAX_TX, '1700');
        await press('mint-settings');
        await waitFor(() => expect(target.composeForConfirm).toHaveBeenCalledTimes(2));
        expect(target.composeForConfirm.mock.calls[1][0].actionData.params).toMatchObject({ TICK: 'SECOND', MAX_MINT: '1700' });
    });

    it.each(['full', 'watcher'])('stops when it still checks the first token, in a %s wallet', async (walletMode) => {
        const target = mount('mint-settings', pair(FIRST, SECOND), { walletMode });
        await pick('FIRST');
        await shows('mint-settings', FIRST);
        type(MAX_TX, '1500');
        const { gate, release } = holding({ ...FIRST, mintMax: '9' });
        const read = target.getTokenInfo.getMockImplementation();
        target.getTokenInfo.mockImplementation((req) => (req.tick === 'FIRST' ? gate : read(req)));
        await press('mint-settings');
        await pick('SECOND');
        await act(async () => { release(); });
        await settle();
        expect(target.composeForConfirm).not.toHaveBeenCalled();
        expect(screen.queryByTestId('confirm-modal')).toBeNull();
        // The first token's refusal is not shown for the second.
        expect(screen.queryByRole('alert', { name: 'Form errors' })).toBeNull();
    });

    it('still opens the confirm page of a token that stays', async () => {
        const target = mount('mint-settings', pair(FIRST, SECOND), { extra: { composeForConfirm: vi.fn().mockResolvedValue(COMPOSED) } });
        await pick('FIRST');
        await shows('mint-settings', FIRST);
        type(MAX_TX, '1500');
        await press('mint-settings');
        expect(await screen.findByTestId('confirm-modal')).toHaveTextContent('FIRST');
        expect(target.composeForConfirm).toHaveBeenCalledTimes(1);
    });
});

describe('a watch-only review with nothing left to send', () => {
    const watch = (record, buildActionPsbtRequest) => mount('mint-settings', { [`${CHAIN}:FIRST`]: record }, {
        preset: true, walletMode: 'watcher', extra: { buildActionPsbtRequest },
    });
    const unsigned = () => vi.fn().mockResolvedValue({ psbtHex: '70736274ff00', chainId: CHAIN });

    async function reviewThenMove(target, moved) {
        await shows('mint-settings', FIRST);
        type(MAX_TX, '1500');
        await press('mint-settings');
        await screen.findByTestId('confirm-modal');
        target.getTokenInfo.mockImplementation(() => Promise.resolve(moved));
        await act(async () => { invalidateTokenInfo(CHAIN, 'FIRST'); });
        await settle();
        await act(async () => { fireEvent.click(screen.getByTestId('confirm-approve')); });
    }

    it('builds nothing and says the token changed', async () => {
        const build = unsigned();
        const target = watch(FIRST, build);
        await reviewThenMove(target, { ...FIRST, mintMax: '1500' });
        expect(await screen.findByRole('alert', { name: 'Form errors' })).toHaveTextContent('FIRST changed since this form opened.');
        expect(build).not.toHaveBeenCalled();
        // The form works on: another value goes to review and is built.
        type(MAX_TX, '1600');
        await press('mint-settings');
        await screen.findByTestId('confirm-modal');
        await act(async () => { fireEvent.click(screen.getByTestId('confirm-approve')); });
        await waitFor(() => expect(build).toHaveBeenCalledTimes(1));
        expect(build.mock.calls[0][0].actionData.params).toEqual({ VERSION: '2', TICK: 'FIRST', MAX_MINT: '1600' });
    });

    it('still builds what is left to send', async () => {
        const build = unsigned();
        const target = watch(FIRST, build);
        await reviewThenMove(target, { ...FIRST, mintAddressMax: '6000' });
        await waitFor(() => expect(build).toHaveBeenCalledTimes(1));
        expect(build.mock.calls[0][0].actionData.params).toEqual({ VERSION: '2', TICK: 'FIRST', MAX_MINT: '1500' });
    });
});

describe('a review that is still being built', () => {
    it('is not opened for the last token once another one is picked', async () => {
        const answers = [];
        const target = mount('mint-settings', pair(FIRST, SECOND), {
            extra: { composeForConfirm: vi.fn(() => new Promise((resolve) => { answers.push(resolve); })) },
        });
        await pick('FIRST');
        await shows('mint-settings', FIRST);
        type(MAX_TX, '900');
        await press('mint-settings');
        await composedParams(target);
        expect(isConfirmActive()).toBe(true);
        await pick('SECOND');
        expect(isConfirmActive()).toBe(false);
        await act(async () => { answers[0]({ psbt: 'OLD', actionString: 'ISSUE|x', tamperVerified: true }); });
        await settle();
        expect(screen.queryByTestId('confirm-modal')).toBeNull();
        await shows('mint-settings', SECOND);
    });
});
