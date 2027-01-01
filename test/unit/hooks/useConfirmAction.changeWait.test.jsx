// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom

// The next transaction right after the last one, from the tap to the send:
// the real review hook and the real background host, over an address whose one
// coin just went out.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const { sendTokenMock } = vi.hoisted(() => ({ sendTokenMock: vi.fn() }));
vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, flows: { ...actual.flows, sendToken: sendTokenMock } };
});

import { MessagingProvider } from '../../../packages/core/src/shared/MessagingProvider.jsx';
import { isConfirmActive, useConfirmAction } from '../../../packages/core/src/shared/hooks/useConfirmAction.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';
import { hydrateEnvelopeError } from '../../../packages/extension/src/background/MessageHost.js';
import { CHANGE, chainedSends, OLD, queuedSpendOf } from '../../helpers/chainedSends.js';

const WAITING = 'Waiting for the change from your last transaction. This usually takes less than a minute.';
const GAVE_UP = "Your last transaction was sent, but its change isn't ready to spend yet. Wait a minute and try again. Nothing was signed or sent.";
const ISSUE = { actionData: { action: 'ISSUE', params: { TICK: 'JDOG', MAX_SUPPLY: '1000' } } };
const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const dialog = () => screen.queryByRole('dialog', { name: WAITING });
const messaging = new Proxy({}, { get: (_target, prop) => (typeof prop === 'string' ? async () => null : undefined) });

/** One wallet window whose form asks the host for a build and sends on Approve. */
function openWindow(w) {
    const shown = { outcomes: [] };
    const reply = async (type, request) => {
        const answer = structuredClone(await w.ask(type, request));
        if (!answer.ok) throw hydrateEnvelopeError(answer.error);
        return answer.result;
    };
    shown.compose = vi.fn(() => reply('action.composeForConfirm', ISSUE));
    function Form() {
        shown.confirm = useConfirmAction();
        return <main>form</main>;
    }
    shown.press = () => act(async () => {
        const outcome = {};
        shown.outcomes.push(outcome);
        shown.confirm.confirm({
            chainId: w.chainId,
            compose: shown.compose,
            onApprove: (_credentials, composed) => reply('action.send', { to: 'next', prebuiltPsbt: { psbtHex: composed.psbt } }),
        }).then((value) => { outcome.value = value; }, (error) => { outcome.error = error; });
        await vi.advanceTimersByTimeAsync(0);
    });
    const view = render(<MessagingProvider shell="web" messaging={messaging}><Form /></MessagingProvider>);
    shown.close = view.unmount;
    return shown;
}

/** A wallet whose only coin left with a transaction a moment ago. */
async function afterASend(coin = 'bitcoin') {
    const w = chainedSends(coin);
    expect(await w.first()).toMatchObject({ ok: true });
    sendTokenMock.mockClear();
    return w;
}

beforeEach(() => {
    vi.useFakeTimers();
    sendTokenMock.mockReset();
    sendTokenMock.mockResolvedValue({ txid: CHANGE.txid });
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('the next transaction while the change is not listed yet', () => {
    it.each(['bitcoin', 'litecoin', 'dogecoin'])('on %s: waits in plain sight, goes on by itself and is sent once', async (coin) => {
        const w = await afterASend(coin);
        const form = openWindow(w);
        await form.press();
        expect(dialog()).toBeInTheDocument();
        await advance(58_000);
        expect(dialog()).toBeInTheDocument();
        expect(w.createTx).not.toHaveBeenCalled();
        expect(sendTokenMock).not.toHaveBeenCalled();

        w.tracker.rows = [CHANGE];
        await advance(10_000);
        expect(dialog()).toBeNull();
        expect(form.confirm.phase).toBe('ready');
        expect(w.createTx).toHaveBeenCalledTimes(1);
        expect(sendTokenMock).not.toHaveBeenCalled();

        await act(async () => { await Promise.all([form.confirm.approve({}), form.confirm.approve({})]); });
        expect(form.outcomes[0].value).toMatchObject({ txid: CHANGE.txid });
        expect(sendTokenMock).toHaveBeenCalledTimes(1);
    });

    it('gives up after about 75 s, says so, and builds nothing later', async () => {
        const w = await afterASend();
        const form = openWindow(w);
        await form.press();
        await advance(74_000);
        expect(form.outcomes[0]).toEqual({});
        await advance(2_000);
        expect(submitFailureMessage(form.outcomes[0].error, { verb: 'create this token' })).toBe(GAVE_UP);
        expect(dialog()).toBeNull();
        expect(form.confirm).toMatchObject({ phase: 'idle', composing: false });
        const asked = form.compose.mock.calls.length;
        w.tracker.rows = [CHANGE];
        await advance(120_000);
        expect(form.compose).toHaveBeenCalledTimes(asked);
        expect(w.createTx).not.toHaveBeenCalled();
        expect(sendTokenMock).not.toHaveBeenCalled();
    });

    it.each([
        ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
        ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ])('%s ends the wait at once and nothing is built', async (_name, end) => {
        const w = await afterASend();
        const form = openWindow(w);
        await form.press();
        await act(async () => { end(); });
        expect(dialog()).toBeNull();
        expect(form.outcomes[0].error).toMatchObject({ reason: 'user-rejected' });
        expect(isConfirmActive()).toBe(false);
        w.tracker.rows = [CHANGE];
        await advance(120_000);
        expect(w.createTx).not.toHaveBeenCalled();
        expect(form.confirm.phase).toBe('idle');
    });

    it('a tap beside the dialog keeps waiting', async () => {
        const form = openWindow(await afterASend());
        await form.press();
        await act(async () => { fireEvent.click(dialog()); });
        expect(dialog()).toBeInTheDocument();
        expect(form.outcomes[0]).toEqual({});
    });
});

describe('no second payment', () => {
    it('pressing again and again during the wait builds and sends once', async () => {
        const w = await afterASend();
        const form = openWindow(w);
        for (let i = 0; i < 5; i += 1) await form.press();
        expect(form.outcomes.slice(1).map((outcome) => outcome.error?.reason)).toEqual(['busy', 'busy', 'busy', 'busy']);
        w.tracker.rows = [CHANGE];
        await advance(10_000);
        expect(w.createTx).toHaveBeenCalledTimes(1);
        await act(async () => { await form.confirm.approve({}); });
        await advance(120_000);
        expect(w.createTx).toHaveBeenCalledTimes(1);
        expect(sendTokenMock).toHaveBeenCalledTimes(1);
    });

    it('closing the window ends the wait for good', async () => {
        const w = await afterASend();
        const form = openWindow(w);
        await form.press();
        form.close();
        w.tracker.rows = [CHANGE];
        await advance(120_000);
        expect(form.outcomes[0].error).toMatchObject({ reason: 'user-rejected' });
        expect(w.createTx).not.toHaveBeenCalled();
        expect(sendTokenMock).not.toHaveBeenCalled();
        // A new window starts with nothing under way.
        openWindow(w);
        await advance(120_000);
        expect(dialog()).toBeNull();
        expect(w.createTx).not.toHaveBeenCalled();
    });

    it('a restart of the background keeps the wait, and one build follows', async () => {
        const stored = {};
        vi.stubGlobal('chrome', { storage: { session: {
            get: (key, reply) => reply({ [key]: structuredClone(stored[key]) }),
            set: (items, done) => { Object.assign(stored, structuredClone(items)); done?.(); },
            remove: (_key, done) => done?.(),
        } } });
        const w = await afterASend();
        const form = openWindow(w);
        await form.press();
        w.restart();
        await advance(20_000);
        expect(dialog()).toBeInTheDocument();
        expect(w.createTx).not.toHaveBeenCalled();
        w.tracker.rows = [CHANGE];
        await advance(10_000);
        expect(form.confirm.phase).toBe('ready');
        expect(w.createTx).toHaveBeenCalledTimes(1);
        expect(sendTokenMock).not.toHaveBeenCalled();
    });

    it('a device that slept through the limit builds nothing on waking', async () => {
        const w = await afterASend();
        const form = openWindow(w);
        await form.press();
        w.tracker.rows = [CHANGE];
        vi.setSystemTime(Date.now() + 3_600_000);
        await advance(5_000);
        expect(form.outcomes[0].error).toMatchObject({ code: 'CHANGE_NOT_READY' });
        expect(w.createTx).not.toHaveBeenCalled();
        expect(dialog()).toBeNull();
    });
});

it('control: a queued send is refused at once, with no wait', async () => {
    const w = chainedSends('bitcoin');
    sendTokenMock.mockImplementationOnce(async (opts) => {
        await opts.onBroadcastFailure({ signedTxHex: queuedSpendOf(OLD), txid: 'tx-q', chainId: w.chainId, signedAt: 1 });
        throw Object.assign(new Error('broadcast failed (phase1): ECONNREFUSED'), { name: 'BroadcastFailedTransientError' });
    });
    await w.first();
    const form = openWindow(w);
    await form.press();
    expect(dialog()).toBeNull();
    expect(submitFailureMessage(form.outcomes[0].error, { verb: 'create this token' })).toMatch(/^Every coin at this address is held by another send\./);
});
