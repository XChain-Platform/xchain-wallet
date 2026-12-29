// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Lose the main process's answer to a request, by an empty reply or a handler that threw.
// A request that may have sent must ask for a check first, never for another try.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { BROADCAST_MESSAGE_TYPES } from '../../../packages/core/src/shared/utils/broadcastRoutes.js';
import { rbfFailureMessage } from '../../../packages/core/src/shared/utils/rbfFailureMessage.js';
import { readFailureMessage } from '../../../packages/core/src/shared/utils/readFailureMessage.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';
import { userFacingMessage } from '../../../packages/core/src/shared/utils/userFacingMessage.js';
import { sendMessage } from '../../../packages/desktop/renderer/bridgeMessaging.js';

const CHECK_FIRST = 'Check your activity first: it may already have gone through.';
const TRY_AGAIN = "Couldn't send. Something went wrong. Try again.";
const HANDLER_THREW = 'desktop: message handling failed';

const LOST = [
    ['an empty reply', undefined],
    ['a handler that threw', { ok: false, error: { name: 'Error', message: HANDLER_THREW } }],
];
const MAY_SEND = [
    ...BROADCAST_MESSAGE_TYPES, 'largeMultiSend.start', 'largeMultiSend.resume',
    'action.notKnownYet', 'auth.notKnownYet', 'wallet.notKnownYet', 'future.request',
];
const SENDS_NOTHING = [
    'wallet.list', 'balances.address', 'history.walletBatch', 'token.info', 'settings.update', 'contacts.save',
    'action.composeForConfirm', 'action.bet.composeForConfirm', 'action.send.psbt', 'action.psbt', 'action.preflight',
    'auth.signMessage', 'auth.signPsbt', 'largeMultiSend.estimate', 'wallet.unlock',
];

async function failure(type, reply) {
    vi.stubGlobal('xchainWalletBridge', { sendMessage: vi.fn().mockResolvedValue(reply) });
    return sendMessage(type, {}).then(() => { throw new Error('expected a refusal'); }, (err) => err);
}

const onSendForm = (err) => submitFailureMessage(err, { verb: 'send' });

afterEach(() => { vi.unstubAllGlobals(); });

describe.each(LOST)('desktop request that got %s', (_name, reply) => {
    it.each(MAY_SEND)('asks for a check first after %s', async (type) => {
        expect(onSendForm(await failure(type, reply))).toBe(CHECK_FIRST);
    });

    it.each(SENDS_NOTHING)('keeps the old text after %s, which sends nothing', async (type) => {
        const err = await failure(type, reply);
        expect(err).toMatchObject({ name: 'Error', message: reply ? HANDLER_THREW : `no response for "${type}"` });
        expect(onSendForm(err)).toBe(TRY_AGAIN);
    });

    it.each([
        ['speed up and cancel', (err) => rbfFailureMessage(err, 'Speed up failed. Try again.')],
        ['multisig broadcast and Large Send', (err) => userFacingMessage(err, "Couldn't broadcast the signed transaction.")],
        ['PSBT broadcast', (err) => readFailureMessage(err, 'broadcast this transaction')],
    ])('reaches the screen for %s', async (_screen, render) => {
        const text = render(await failure('tx.replace', reply));
        expect(text).toContain(CHECK_FIRST);
        expect(text).not.toMatch(/try again|safe/i);
    });
});

describe('desktop request the host answered with its own refusal', () => {
    it('keeps that refusal after a send', async () => {
        const err = await failure('action.send', { ok: false, error: { name: 'WalletLockedError', message: 'Wallet is locked.' } });
        expect(err).toMatchObject({ name: 'WalletLockedError', message: 'Wallet is locked.' });
    });
});
