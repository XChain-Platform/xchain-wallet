// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom

// One tap, several tries: every try is built from what the form said at the tap.

import React from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import {
    advancedKey, armAdvanced, armedAdvancedOptions, getAdvancedEntry, pinArmedChoices, resetAdvancedStore, updateAdvanced, withAdvancedOptions,
} from '../../../packages/core/src/shared/components/formStandard/advancedOptions.js';
import { useActionConfirmFlow } from '../../../packages/core/src/shared/hooks/useActionConfirmFlow.js';
import { useConfirmAction } from '../../../packages/core/src/shared/hooks/useConfirmAction.js';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { MintForm } from '../../../packages/core/src/shared/routes/MintForm.jsx';
import { coinReadRefusal } from '../../helpers/trackerRefusals.js';

const CHAIN = 'bitcoin-mainnet';
const ADDRESS = 'bc1qexampleexampleexampleexampleexampleex';
const OWN_CHANGE = 'bc1qownchange0000000000000000000000000000';
const ALL_SHOWN = { rbf: true, coins: true, change: true, encoding: true };
const coin = (n) => ({ txid: String(n).repeat(64), vout: 0, value: 1000 });
const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const built = () => ({
    psbt: 'aa00', encoding: 'psbt', actionString: 'MINT|0|CAPTEST|4000', version: 1, chainId: CHAIN,
    decoded: { summary: 'Mint 4,000 CAPTEST', details: [], warnings: [] },
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetAdvancedStore();
    __clearTokenInfoCache();
    document.body.replaceChildren();
});

/** A form on the page with every Advanced choice made, armed as its submit arms it. */
function armedForm(formKey = 'form') {
    const element = document.createElement('form');
    document.body.append(element);
    const key = advancedKey({ formKey, chainId: CHAIN, address: ADDRESS });
    updateAdvanced(key, {
        shown: ALL_SHOWN, rbf: false, rbfDefault: true, coinControl: true, available: [coin(1), coin(2)],
        selectedKeys: [`${coin(1).txid}:0`], change: OWN_CHANGE, encoding: 'P2WSH',
    });
    armAdvanced(formKey, element);
    return key;
}

const DURING_THE_WAIT = [
    ['a press outside the form', () => fireEvent.pointerDown(document.body)],
    ['other choices on the form', (key) => updateAdvanced(key, {
        rbf: true, selectedKeys: [`${coin(2).txid}:0`], change: 'bc1qother', encoding: '',
    })],
    ['the submit of another form', () => armedForm('another')],
];

describe('the choices of one tap', () => {
    beforeEach(() => { vi.useFakeTimers(); });

    it.each(DURING_THE_WAIT)('are the same in every try after %s', async (_name, meanwhile) => {
        const seen = [];
        const { result } = renderHook(() => useConfirmAction());
        const key = armedForm();
        await act(async () => {
            result.current.confirm({
                chainId: CHAIN,
                compose: async () => {
                    seen.push(withAdvancedOptions({ chainId: CHAIN, from: { address: ADDRESS } }));
                    if (seen.length < 3) throw coinReadRefusal();
                    return built();
                },
                onApprove: async () => ({}),
            }).catch(() => {});
        });
        act(() => { meanwhile(key); });
        await advance(11_000);
        expect(seen).toHaveLength(3);
        expect(seen[0]).toMatchObject({ change: OWN_CHANGE, rbf: false, utxos: [coin(1)], encoding: 'P2WSH' });
        expect(seen[1]).toEqual(seen[0]);
        expect(seen[2]).toEqual(seen[0]);
    });

    it('are the same in every try on the shared route', async () => {
        const composeForConfirm = vi.fn(async () => built())
            .mockRejectedValueOnce(coinReadRefusal()).mockRejectedValueOnce(coinReadRefusal());
        const messaging = { composeForConfirm, preflight: async () => null };
        const { result } = renderHook(() => useActionConfirmFlow({ messaging, walletId: 'w' }), {
            wrapper: ({ children }) => <MessagingProvider shell="web" messaging={messaging}>{children}</MessagingProvider>,
        });
        armedForm();
        await act(async () => {
            result.current.run({
                chainId: CHAIN, from: { address: ADDRESS }, actionData: { action: 'MINT', params: { TICK: 'A' } },
                encoderOpts: { feePerKb: 6000 }, onApprove: async () => ({}),
            }).catch(() => {});
        });
        fireEvent.pointerDown(document.body);
        await advance(11_000);
        expect(composeForConfirm).toHaveBeenCalledTimes(3);
        const [[first], [second], [third]] = composeForConfirm.mock.calls;
        expect(first).toMatchObject({
            change: OWN_CHANGE, encoderOpts: { feePerKb: 6000, rbf: false, utxos: [coin(1)], encoding: 'P2WSH' },
        });
        expect(second).toEqual(first);
        expect(third).toEqual(first);
    });

    it('are read at the tap, before a check that comes ahead of the build', async () => {
        const seen = [];
        const { result } = renderHook(() => useConfirmAction());
        const key = armedForm();
        await act(async () => {
            result.current.confirm({
                chainId: CHAIN,
                preflightBeforeCompose: async () => { updateAdvanced(key, { change: 'bc1qother' }); return null; },
                compose: async () => { seen.push(withAdvancedOptions({ chainId: CHAIN, from: { address: ADDRESS } })); return built(); },
                onApprove: async () => ({}),
            }).catch(() => {});
        });
        await advance(0);
        expect(seen.map((request) => request.change)).toEqual([OWN_CHANGE]);
    });

    it('return to Default once sent, also after a press outside, and no other form loses its own', async () => {
        const compose = vi.fn(async () => built()).mockRejectedValueOnce(coinReadRefusal());
        const { result } = renderHook(() => useConfirmAction());
        const key = armedForm();
        await act(async () => { result.current.confirm({ chainId: CHAIN, compose, onApprove: async () => ({ txid: 'x' }) }); });
        const other = armedForm('another');
        await advance(5_000);
        await act(async () => { await result.current.approve({}); });
        expect(getAdvancedEntry(key)).toMatchObject({ rbf: null, change: '', selectedKeys: [] });
        expect(getAdvancedEntry(other)).toMatchObject({ rbf: false, change: OWN_CHANGE });
    });

    it('reach only the request being built, not one of another action', () => {
        armedForm();
        const pinned = pinArmedChoices();
        fireEvent.pointerDown(document.body);
        const target = { chainId: CHAIN, address: ADDRESS };
        expect(pinned.read(() => armedAdvancedOptions(target))).toMatchObject({ change: OWN_CHANGE });
        expect(() => pinned.read(() => { throw new Error('x'); })).toThrow('x');
        expect(armedAdvancedOptions(target)).toBeNull();
    });
});

describe('Mint while the balance service is catching up', () => {
    async function pressMint({ choose }) {
        const requests = [];
        const known = {
            getAddressesByChain: async () => ({ [CHAIN]: [{ id: 'addr-1', address: ADDRESS, publicKey: '02ab', derivationPath: "m/84'/0'/0'/0/0", source: 'hd' }] }),
            getActiveAddresses: async () => ({}), listContacts: async () => [], getSettings: async () => ({ walletMode: 'full' }),
            getSignerStatus: async () => ({ status: 'unlocked', unlocked: true }), signerReady: async () => ({ ready: true }), isUnlocked: async () => true,
            getAddressUtxos: async () => ({ utxos: [] }),
            getTokenInfo: async () => ({ chainId: CHAIN, tick: 'CAPTEST', creator: ADDRESS, maxSupply: '5000', totalSupply: '1000', mintMax: null, divisibility: 0, locks: {} }),
            composeForConfirm: async (request) => {
                requests.push(structuredClone(request));
                if (requests.length < 3) throw coinReadRefusal();
                return built();
            },
            preflight: async () => null,
        };
        render(
            <MessagingProvider shell="extension" messaging={new Proxy(known, { get: (target, name) => target[name] })}>
                <button type="button">Header</button>
                <MintForm walletId="w" initialChainId={CHAIN} initialTick="CAPTEST" onBack={() => {}} />
            </MessagingProvider>,
        );
        await screen.findByText(/^4,000 available to mint/);
        const amount = await screen.findByLabelText(/^Amount\b/);
        fireEvent.change(amount, { target: { value: '4000' } });
        const advancedRow = screen.getByRole('button', { name: /^Advanced/ });
        if (choose) {
            fireEvent.click(advancedRow);
            fireEvent.click(screen.getByRole('switch', { name: 'Allow a higher network fee later' }));
            act(() => { updateAdvanced(advancedKey({ formKey: 'Mint tokens', chainId: CHAIN, address: ADDRESS }), { change: OWN_CHANGE }); });
        }
        vi.useFakeTimers({ shouldAdvanceTime: true });
        fireEvent.click(screen.getByRole('button', { name: /^Mint$/ }));
        await advance(200);
        expect(requests).toHaveLength(1);
        fireEvent.pointerDown(screen.getByText('Header'));
        await advance(11_000);
        expect(screen.getByTestId('confirm-modal')).toBeInTheDocument();
        return requests;
    }

    it.each([
        ['chosen fee bumping and change address', true, { change: OWN_CHANGE, encoderOpts: { rbf: false } }],
        ['fee bumping of a section never opened', false, { encoderOpts: { rbf: true } }],
    ])('keeps the %s after a press on the page header', async (_name, choose, carried) => {
        const [first, second, third] = await pressMint({ choose });
        expect(first).toMatchObject(carried);
        expect(second).toEqual(first);
        expect(third).toEqual(first);
    });
});

// A retried request may read Advanced only through the kept choices, and
// everything else from the render that was tapped.
describe('every request a review may build again', () => {
    const root = join(import.meta.dirname, '../../../packages/core/src/shared/');
    const files = ['routes', 'hooks', 'components'].flatMap((folder) => readdirSync(`${root}${folder}`, { recursive: true })
        .filter((name) => /\.jsx?$/.test(name)).map((name) => `${folder}/${name}`));

    /** The source text of one property value, up to its closing comma. */
    function valueFrom(text, start) {
        let depth = 0;
        for (let at = start; at < text.length; at += 1) {
            if ('([{'.includes(text[at])) depth += 1;
            else if (')]}'.includes(text[at])) { if (depth === 0) return text.slice(start, at); depth -= 1; }
            else if (text[at] === ',' && depth === 0) return text.slice(start, at);
        }
        return text.slice(start);
    }

    it('is built from the tap alone, without waiting first', () => {
        const found = {};
        for (const file of files) {
            const text = readFileSync(`${root}${file}`, 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '');
            for (const match of text.matchAll(/^\s+compose: /gm)) {
                (found[file] ??= []).push(valueFrom(text, match.index + match[0].length).trim());
            }
        }
        // The pasted transaction of PsbtSignForm asks no service.
        delete found['routes/PsbtSignForm.jsx'];
        expect(Object.keys(found).length).toBeGreaterThanOrEqual(19);
        for (const [file, requests] of Object.entries(found)) {
            for (const request of requests) {
                expect(request, file).toMatch(/^(compose \|\| \()?\(\) => messaging\.compose\w*ForConfirm\(/);
                expect(request, file).not.toMatch(/\bawait\b|\.current\b|Date\.now|Math\.random|\bdocument\b|\bwindow\b|localStorage/);
            }
        }
    });
});
