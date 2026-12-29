// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The move form while the balance service is catching up, through the real
// review hook and the extension's own message client and clocks.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { publishWalletModes, resetWalletModes } from '../../../packages/core/src/shared/hooks/useWalletMode.js';
import { BridgeMoveForm } from '../../../packages/core/src/shared/routes/BridgeMoveForm.jsx';
import { __clearTokenInfoCache } from '../../../packages/core/src/shared/hooks/useTokenInfo.js';
import { serializeError } from '../../../packages/extension/src/background/MessageHost.js';
import { sendMessage } from '../../../packages/extension/src/shared/chromeMessaging.js';
import { coinReadRefusal, LAGGING, NOT_READY } from '../../helpers/trackerRefusals.js';

const BY_CHAIN = {
    'bitcoin-mainnet': [{ id: 'a', address: 'bc1qdevmock02aa', publicKey: '02aa', derivationPath: "m/84'/0'/0'/0/0", source: 'hd' }],
    'dogecoin-mainnet': [{ id: 'b', address: 'Ddevmock02bb', publicKey: '02bb', derivationPath: "m/44'/3'/0'/0/0", source: 'hd' }],
};
const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** Presses Move; every build takes `answerMs` in a worker and is refused with `text`. */
async function pressMove(text, answerMs = 0) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    publishWalletModes({ wallets: [{ id: 'w', walletMode: 'full' }], activeWalletId: 'w' });
    const worker = vi.fn((_message, reply) => {
        setTimeout(() => reply(serializeError(coinReadRefusal(text))), answerMs);
    });
    vi.stubGlobal('chrome', { runtime: { lastError: undefined, sendMessage: worker } });
    const balances = Object.fromEntries(Object.entries(BY_CHAIN).map(([id, [entry]]) => [id, [{
        address: entry.address, balances: { tokens: [{ tick: 'XCHAIN', quantity: 10e8, divisibility: 8 }] },
    }]]));
    const known = {
        getAddressesByChain: async () => BY_CHAIN,
        getActiveAddresses: async () => ({}),
        getNewestAddress: async (_wallet, id) => BY_CHAIN[id]?.[0] ?? null,
        getWalletBalances: async () => balances,
        getSettings: async () => ({}),
        listWallets: async () => [{ id: 'w', name: 'W', walletMode: 'full' }],
        signerReady: async () => ({ ready: true }),
        getSignerStatus: async () => ({ status: 'unlocked' }),
        composeForConfirm: (request) => sendMessage('action.composeForConfirm', request),
    };
    const messaging = new Proxy(known, {
        get: (target, prop) => target[prop] ?? (typeof prop === 'string' ? async () => null : undefined),
        has: (target, prop) => prop in target,
    });
    const view = render(
        <MessagingProvider shell="web" messaging={messaging}>
            <BridgeMoveForm walletId="w" onBack={() => {}} />
        </MessagingProvider>,
    );
    const input = (pattern) => [...view.container.querySelectorAll('input')].find((node) => (
        pattern.test(view.container.querySelector(`label[for="${node.id}"]`)?.textContent.trim() ?? '')));
    await waitFor(() => expect(input(/^Receive at/)?.value).toBe('Ddevmock02bb'), { timeout: 4000 });
    fireEvent.change(input(/^Amount/i), { target: { value: '1' } });
    const button = [...view.container.querySelectorAll('button[type="submit"]')].at(-1);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(worker).toHaveBeenCalled(), { timeout: 4000 });
    return { ...view, button, worker };
}

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetWalletModes();
    __clearTokenInfoCache();
});

describe('Move Across Networks while the balance service is catching up', () => {
    it('stays busy with nothing on screen, then says why in plain words', async () => {
        const { container, button, worker } = await pressMove(NOT_READY, 6_000);
        for (let waited = 0; waited < 40_000; waited += 4_000) {
            expect(button).toBeDisabled();
            expect(container).not.toHaveTextContent(/catching up|utxo-tracker|restarted|try again/i);
            await advance(4_000);
        }
        await advance(15_000);
        expect(container).toHaveTextContent(/still catching up.*nothing was signed or sent/);
        expect(container).not.toHaveTextContent(/utxo-tracker|RPC/);
        expect(button).toBeEnabled();
        expect(worker.mock.calls.length).toBeGreaterThan(2);
    });

    it('says so at once when blocks are missing', async () => {
        const { container, worker } = await pressMove(LAGGING);
        await advance(100);
        expect(container).toHaveTextContent(/still catching up.*nothing was signed or sent/);
        const asked = worker.mock.calls.length;
        await advance(60_000);
        expect(worker).toHaveBeenCalledTimes(asked);
    });
});
