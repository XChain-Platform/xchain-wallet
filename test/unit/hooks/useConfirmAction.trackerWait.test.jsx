// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom

// The review's wait for the balance service, from the tap to the broadcast:
// the build goes through the real host route and the wire a shell uses, and
// Approve runs the real submit with the reviewed transaction.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import { prebuiltPsbtFromComposed } from '../../../packages/core/src/flows/prebuiltPsbtFromComposed.js';
import { submitWithSigner } from '../../../packages/core/src/sdk/submitWithSigner.js';
import {
    isConfirmActive, useConfirmAction,
} from '../../../packages/core/src/shared/hooks/useConfirmAction.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';
import { userFacingMessage } from '../../../packages/core/src/shared/utils/userFacingMessage.js';
import {
    hydrateEnvelopeError, MessageHost, RELEASE_ENCODER_INPUTS_TYPE,
} from '../../../packages/extension/src/background/MessageHost.js';
import { coinReadRefusal, LAGGING, NOT_READY } from '../../helpers/trackerRefusals.js';

const actionData = { action: 'SEND', params: { TICK: 'JDOG', AMOUNT: '1', DESTINATION: 'addr' } };
const CATCHING_UP = /still catching up.*nothing was signed or sent/;

/** A host whose encoder gives each of `answers` in turn, then builds. */
function shell(answers = []) {
    const queue = [...answers];
    const held = new Set();
    const encoder = {
        createTx: vi.fn(async () => {
            const next = queue.shift();
            if (next) await next();
            const id = `input-${encoder.createTx.mock.calls.length}`;
            held.add(id);
            return { psbt: `PSBT-${id}`, encoding: 'OP_RETURN', reservation: { id } };
        }),
        releaseInputs: vi.fn(async (id) => { held.delete(id); }),
        broadcastTx: vi.fn(async () => ({})),
    };
    const sdk = {
        encoder,
        actions: { createAction: () => ({ actionString: 'SEND|0|JDOG|1|addr', action: 'SEND', version: 0 }) },
        wallet: { decomposePsbt: () => ({ outputs: [{ address: 'source', value: 100 }] }) },
        decoder: {
            decodeActionStringFromPsbt: () => ({ ok: true, actionString: 'SEND|0|JDOG|1|addr', pushes: ['action'] }),
            rawDataMatches: () => true,
            parse: () => ({ ok: false }),
        },
    };
    const deps = {
        vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
        sdkRegistry: { get: () => sdk },
        chainRegistry: { get: () => ({ coin: 'BTC', networkKind: 'regtest' }) },
    };
    const host = new MessageHost(deps);
    host.register('action.composeForConfirm', () => composeActionForConfirm({
        ...deps, chainId: 'btc', actionData, encoderOpts: { pubkey: 'pub' }, source: 'source',
    }));
    const send = async (type, request) => {
        const reply = structuredClone(await host.handle({ type, request }));
        if (!reply.ok) throw hydrateEnvelopeError(reply.error);
        return reply.result;
    };
    const signer = { kind: 'software', signPsbt: vi.fn(async ({ psbtHex }) => ({ txHex: `TX(${psbtHex})`, txid: 'txid' })) };
    return {
        encoder,
        held,
        signer,
        args: {
            chainId: 'btc',
            compose: () => send('action.composeForConfirm', {}),
            releaseEncoderInputs: (token) => send(RELEASE_ENCODER_INPUTS_TYPE, { token }),
            onApprove: (_credentials, composed) => submitWithSigner({
                sdkRegistry: deps.sdkRegistry,
                chainId: 'btc',
                actionData,
                encoderOpts: { pubkey: 'pub' },
                signer,
                signingPaths: [{ inputIndex: 0, path: 'm/0' }],
                prebuiltPsbt: prebuiltPsbtFromComposed(composed),
            }),
        },
    };
}

const refuse = (text = NOT_READY) => async () => { throw coinReadRefusal(text); };
const outcome = (promise) => {
    const seen = {};
    promise.then((value) => { seen.value = value; }, (error) => { seen.error = error; });
    return seen;
};
const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

async function review(run, extra = {}) {
    const view = renderHook(() => useConfirmAction());
    let seen;
    await act(async () => { seen = outcome(view.result.current.confirm({ ...run.args, ...extra })); });
    await advance(0);
    return { ...view, seen };
}

function field(attributes = {}) {
    const input = document.createElement('input');
    for (const [name, value] of Object.entries(attributes)) input.setAttribute(name, value);
    document.body.append(input);
    return input;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
    cleanup();
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('a review while the balance service is catching up', () => {
    it('is built on the third try, then signed and broadcast exactly once', async () => {
        const run = shell([refuse(), refuse()]);
        const { result, seen } = await review(run);
        expect(result.current.phase).toBe('composing');
        expect(result.current.composing).toBe(true);
        await advance(5_000);
        expect(run.encoder.createTx).toHaveBeenCalledTimes(2);
        expect(result.current.phase).toBe('composing');
        await advance(5_000);
        expect(result.current.phase).toBe('ready');
        expect(run.signer.signPsbt).not.toHaveBeenCalled();

        await act(async () => { await Promise.all([result.current.approve({}), result.current.approve({})]); });
        expect(seen.value).toMatchObject({ txid: 'txid' });
        expect(run.encoder.createTx).toHaveBeenCalledTimes(3);
        expect(run.signer.signPsbt).toHaveBeenCalledOnce();
        expect(run.signer.signPsbt.mock.calls[0][0].psbtHex).toBe('PSBT-input-3');
        expect(run.encoder.broadcastTx).toHaveBeenCalledOnce();
    });

    it('gives up after about 45 s with the plain sentence and nothing signed', async () => {
        const run = shell(Array.from({ length: 20 }, () => refuse()));
        const { result, seen } = await review(run);
        await advance(44_000);
        expect(seen.error).toBeUndefined();
        await advance(2_000);
        expect(submitFailureMessage(seen.error, { fallback: seen.error.message })).toMatch(CATCHING_UP);
        expect(result.current).toMatchObject({ phase: 'idle', composing: false });
        expect(isConfirmActive()).toBe(false);
        const asked = run.encoder.createTx.mock.calls.length;
        await advance(60_000);
        expect(run.encoder.createTx).toHaveBeenCalledTimes(asked);
        expect(run.signer.signPsbt).not.toHaveBeenCalled();
    });

    it.each([
        ['missing blocks', LAGGING, CATCHING_UP],
        ['another refusal', 'insufficient funds in the funding set', /insufficient funds/],
    ])('shows %s at once', async (_name, text, sentence) => {
        const run = shell([refuse(text), refuse(text)]);
        const { seen } = await review(run);
        expect(submitFailureMessage(seen.error, { fallback: '' })).toMatch(sentence);
        expect(submitFailureMessage(seen.error, { fallback: '' })).not.toMatch(/utxo-tracker|RPC/);
        const asked = run.encoder.createTx.mock.calls.length;
        await advance(60_000);
        expect(run.encoder.createTx).toHaveBeenCalledTimes(asked);
    });

    it('ends when the page goes away, as leaving, locking and closing do', async () => {
        const run = shell([refuse()]);
        const { unmount, seen } = await review(run);
        unmount();
        await advance(0);
        expect(seen.error).toMatchObject({ reason: 'user-rejected' });
        await advance(60_000);
        expect(run.encoder.createTx).toHaveBeenCalledOnce();
        expect(run.held.size).toBe(0);
        expect(isConfirmActive()).toBe(false);
    });

    it('releases a build that answers after the page went away, and leaves the next review alone', async () => {
        let answer;
        const run = shell([refuse(), () => new Promise((resolve) => { answer = resolve; })]);
        const first = await review(run);
        await advance(5_000);
        first.unmount();
        const next = await review(shell());
        expect(next.result.current.phase).toBe('ready');
        answer();
        await advance(0);
        expect(run.held.size).toBe(0);
        expect(next.result.current.phase).toBe('ready');
        expect(isConfirmActive()).toBe(true);
    });

    it('ends when a field is edited during the wait', async () => {
        const run = shell([refuse()]);
        const amount = field();
        const { result, seen } = await review(run);
        fireEvent.input(amount, { target: { value: '2' } });
        await advance(0);
        expect(seen.error).toMatchObject({ reason: 'user-rejected' });
        expect(result.current).toMatchObject({ phase: 'idle', composing: false });
        await advance(60_000);
        expect(run.encoder.createTx).toHaveBeenCalledOnce();
    });

    it('does not begin a wait for values edited while the first request ran', async () => {
        let answer;
        const run = shell([() => new Promise((_resolve, reject) => { answer = reject; })]);
        const amount = field();
        const { seen } = await review(run);
        fireEvent.input(amount, { target: { value: '2' } });
        answer(coinReadRefusal());
        await advance(60_000);
        expect(seen.error).toMatchObject({ reason: 'user-rejected' });
        expect(run.encoder.createTx).toHaveBeenCalledOnce();
    });

    it('releases a build that lands after an edit instead of opening it', async () => {
        let answer;
        const run = shell([refuse(), () => new Promise((resolve) => { answer = resolve; })]);
        const amount = field();
        const { result, seen } = await review(run);
        await advance(5_000);
        fireEvent.input(amount, { target: { value: '2' } });
        answer();
        await advance(0);
        expect(seen.error).toMatchObject({ reason: 'user-rejected' });
        expect(result.current.phase).toBe('idle');
        expect(run.held.size).toBe(0);
        expect(run.signer.signPsbt).not.toHaveBeenCalled();
    });

    it.each(['the build', 'a refusal'])('ends when the form changes, and %s that comes late leaves the next review alone', async (late) => {
        let answer;
        const run = shell([refuse(), () => new Promise((resolve, reject) => {
            answer = () => (late === 'the build' ? resolve() : reject(coinReadRefusal()));
        })]);
        const { result, seen } = await review(run);
        await advance(5_000);
        await act(async () => { result.current.cancelCompose(); });
        expect(seen.error).toMatchObject({ reason: 'user-rejected' });

        const next = shell();
        let second;
        await act(async () => { second = outcome(result.current.confirm(next.args)); });
        await advance(0);
        expect(result.current.phase).toBe('ready');
        const shown = result.current.composed;
        answer();
        await advance(60_000);
        expect(second).toEqual({});
        expect(result.current).toMatchObject({ phase: 'ready', composed: shown });
        expect(run.encoder.createTx).toHaveBeenCalledTimes(2);
        expect(run.held.size).toBe(0);
        expect(next.held.size).toBe(1);

        await act(async () => { await result.current.approve({}); });
        expect(second.value).toMatchObject({ txid: 'txid' });
        expect(run.signer.signPsbt).not.toHaveBeenCalled();
        expect(next.signer.signPsbt).toHaveBeenCalledOnce();
    });

    it('keeps waiting while someone types in a search box', async () => {
        const run = shell([refuse()]);
        const search = field({ type: 'search' });
        const { result } = await review(run);
        fireEvent.input(search, { target: { value: 'pepe' } });
        await advance(5_000);
        expect(result.current.phase).toBe('ready');
    });

    it('starts one wait for two fast taps', async () => {
        const run = shell([refuse()]);
        const { result } = renderHook(() => useConfirmAction());
        let second;
        await act(async () => {
            result.current.confirm(run.args).catch(() => {});
            second = outcome(result.current.confirm(run.args));
        });
        expect(second.error).toMatchObject({ reason: 'busy' });
        await advance(5_000);
        expect(run.encoder.createTx).toHaveBeenCalledTimes(2);
        expect(result.current.phase).toBe('ready');
    });

    it('tells another form what is under way, in its own words for the wait and for the open review', async () => {
        const run = shell([refuse()]);
        const first = await review(run);
        const other = renderHook(() => useConfirmAction());
        const said = async () => {
            let seen;
            await act(async () => { seen = outcome(other.result.current.confirm(run.args)); });
            expect(seen.error).toMatchObject({ name: 'ConfirmActionBusyError', reason: 'busy' });
            expect(userFacingMessage(seen.error)).toBe(seen.error.message);
            return submitFailureMessage(seen.error, { verb: 'cancel this order' });
        };
        expect(await said()).toBe('Another request is still being prepared. Wait for it to finish, then try again.');
        await advance(5_000);
        expect(first.result.current.phase).toBe('ready');
        expect(await said()).toBe('A confirmation is already in progress in this window.');
        await act(async () => { first.result.current.reject(); });
        await advance(0);
        const next = await review(shell([refuse()]));
        expect(await said()).toMatch(/still being prepared/);
        next.unmount();
    });

    it('opens nothing on waking from an hour asleep, and says why', async () => {
        const run = shell([refuse()]);
        const { result, seen } = await review(run);
        vi.setSystemTime(Date.now() + 3_600_000);
        await advance(5_000);
        expect(submitFailureMessage(seen.error)).toMatch(CATCHING_UP);
        expect(run.encoder.createTx).toHaveBeenCalledOnce();
        expect(result.current.phase).toBe('idle');
        expect(isConfirmActive()).toBe(false);
    });

    it('checks again at Approve when the early check is older than the wait', async () => {
        const early = { verdict: 'fail', findings: [{ severity: 'error', code: 'X', message: 'x' }], unverified: [] };
        const preflight = vi.fn(async () => early);
        const run = shell(Array.from({ length: 5 }, () => refuse()));
        const { result } = await review(run, { preflightBeforeCompose: async () => early, preflight });
        await advance(40_000);
        expect(result.current.phase).toBe('ready');
        expect(preflight).not.toHaveBeenCalled();
        await act(async () => { result.current.approve({}).catch(() => {}); await vi.advanceTimersByTimeAsync(0); });
        expect(preflight).toHaveBeenCalled();
    });
});
