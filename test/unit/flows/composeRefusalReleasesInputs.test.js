// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The encoder reserves a build's inputs for five minutes. A compose that the
// wallet itself refuses after the build (tamper check, compression report that
// does not match) never reaches a confirm surface, so nothing else hands the
// reservation back, and the next compose on an address with one coin fails
// "all candidate inputs are reserved". Refusing must release.

import { describe, expect, it, vi } from 'vitest';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';

const ACTION = 'SEND|0|JDOG|1|addr';

function harness({
    carried = ACTION,
    compression,
    actionString = ACTION,
    actionData = { action: 'SEND', params: { TICK: 'JDOG', AMOUNT: '1', DESTINATION: 'addr' } },
    quote,
    quoteError,
} = {}) {
    const releaseInputs = vi.fn(async () => ({ found: true }));
    const sdk = {
        encoder: {
            createTx: vi.fn(async () => ({
                psbt: 'PSBTHEX',
                encoding: 'OP_RETURN',
                reservation: { id: 'input-1' },
                ...(compression ? { compression } : {}),
            })),
            releaseInputs,
        },
        actions: { createAction: () => ({ actionString, action: actionData.action, version: 0 }) },
        quoteNativeFee: vi.fn(async () => {
            if (quoteError) throw quoteError;
            return quote;
        }),
        wallet: { decomposePsbt: () => ({ outputs: [{ address: 'source', value: 100 }] }) },
        decoder: {
            decodeActionStringFromPsbt: () => ({ ok: true, actionString: carried, pushes: ['action'] }),
            rawDataMatches: () => true,
            parse: () => ({ ok: false }),
        },
    };
    return {
        releaseInputs,
        args: {
            vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
            sdkRegistry: { get: () => sdk },
            chainRegistry: { get: () => ({ coin: 'BTC', networkKind: 'regtest' }) },
            chainId: 'btc',
            actionData,
            encoderOpts: { pubkey: 'pub' },
            source: 'source',
        },
    };
}

describe('a refused compose gives the encoder its inputs back', () => {
    it('releases the reservation when the built bytes fail the tamper check', async () => {
        const h = harness({ carried: 'SEND|0|JDOG|9|attacker' });
        await expect(composeActionForConfirm(h.args)).rejects.toThrow();
        expect(h.releaseInputs).toHaveBeenCalledWith('input-1');
    });

    it('releases the reservation when the compression report does not match', async () => {
        const h = harness({ compression: { compressed: true, data: 'NOT|THE|ACTION', rawData: 'aa' } });
        await expect(composeActionForConfirm(h.args)).rejects.toThrow(/does not match what you approved/);
        expect(h.releaseInputs).toHaveBeenCalledWith('input-1');
    });

    it('does not release a reservation it never refused', async () => {
        const h = harness();
        const composed = await composeActionForConfirm(h.args);
        expect(composed.psbt).toBe('PSBTHEX');
        expect(h.releaseInputs).not.toHaveBeenCalled();
    });

    it.each([
        ['DEPLOY', 'DEPLOY|0|Y29kZQ==|100000', { VERSION: '0', CODE: 'Y29kZQ==', GAS_LIMIT: '100000' },
            'invalid: CODE_ENCODING (contract needs more than 250000 gas to load)'],
        ['EXECUTE', 'EXECUTE|0|7|run', { VERSION: '0', CONTRACT_ACTION_INDEX: '7', METHOD: 'run' },
            'invalid: CONTRACT_ACTION_INDEX (unknown)'],
    ])('releases the reservation when an XCHAIN-lane %s quote is refused', async (action, actionString, params, error) => {
        const h = harness({
            carried: actionString,
            actionString,
            actionData: { action, params },
            quote: { supported: true, valid: false, error },
        });
        await expect(composeActionForConfirm(h.args)).rejects.toMatchObject({ name: 'NativeFeeForfeitError' });
        expect(h.releaseInputs).toHaveBeenCalledWith('input-1');
    });

    it('opens the review for a Bitcoin batch the quote service does not price', async () => {
        const actionString = 'BATCH|0|EXECUTE|0|7|run';
        const h = harness({
            carried: actionString,
            actionString,
            actionData: { action: 'BATCH', params: { VERSION: '0', COMMAND: 'EXECUTE|0|7|run' } },
            quote: {
                supported: false, action: 'BATCH', coin: 'BTC', valid: false, denied: true,
                error: 'native fee pre-flight not supported for BATCH (pay the fee in XCHAIN)',
            },
        });
        await expect(composeActionForConfirm(h.args)).resolves.toMatchObject({ action: 'BATCH' });
        expect(h.releaseInputs).not.toHaveBeenCalled();
    });

    it.each([
        [{ supported: true, valid: false, error: 'no current oracle price for BTC/USD (missing or stale beyond 1800s)' }, 'stale price'],
        [{ supported: true, valid: false, error: 'invalid oracle price for BTC/USD' }, 'price fault'],
        [{ supported: true, valid: false, error: 'dry-run produced no status' }, 'dry run without a status'],
        [{
            supported: true, valid: false, busy: true, retryable: true, retryAfterMs: 0,
            error: 'fee quote busy (8 quotes already pending); retry shortly',
        }, 'busy answer'],
        [{
            supported: true, valid: null, noVerdict: true, retryable: true, retryAfterMs: 0,
            error: 'fee quote produced no verdict (the dry-run did not finish: handler threw: timeout); retry shortly',
        }, 'answer without a verdict'],
        [{
            supported: false, valid: false, guardInert: true,
            error: 'native fee pre-flight not supported for a controller-bound EXECUTE (pay the fee in XCHAIN)',
        }, 'inert guard'],
        [{ supported: true, valid: false, retryable: true, error: 'upstream restarting' }, 'retryable answer'],
        [{ supported: true, valid: false, error: 'invalid: insufficient funds (GAS)' }, 'changing refusal'],
        [{ supported: true, valid: false }, 'odd answer'],
        [null, 'empty answer'],
    ])('keeps a contract compose available for a non-refusal %s', async (quote, _label) => {
        const actionString = 'EXECUTE|0|7|run';
        const h = harness({
            carried: actionString,
            actionString,
            actionData: { action: 'EXECUTE', params: { VERSION: '0', CONTRACT: '7', METHOD: 'run' } },
            quote,
        });
        await expect(composeActionForConfirm(h.args)).resolves.toMatchObject({ action: 'EXECUTE' });
        expect(h.releaseInputs).not.toHaveBeenCalled();
    });

    it('keeps another action kind available when its display quote is invalid', async () => {
        const h = harness({
            quote: { supported: true, valid: false, error: 'invalid: DESTINATION' },
        });
        await expect(composeActionForConfirm(h.args)).resolves.toMatchObject({ action: 'SEND' });
    });

    it('does not retry a busy display quote for another action kind', async () => {
        const h = harness({
            quote: { valid: false, busy: true, retryable: true, retryAfterMs: 0 },
        });
        await expect(composeActionForConfirm(h.args)).resolves.toMatchObject({ action: 'SEND' });
        expect(h.args.sdkRegistry.get().quoteNativeFee).toHaveBeenCalledOnce();
    });

    it('opens the review for a contract action when the quote service cannot be reached', async () => {
        const actionString = 'EXECUTE|0|7|run';
        const h = harness({
            carried: actionString,
            actionString,
            actionData: { action: 'EXECUTE', params: { VERSION: '0', CONTRACT_ACTION_INDEX: '7', METHOD: 'run' } },
            quoteError: new Error('timeout'),
        });
        await expect(composeActionForConfirm(h.args)).resolves.toMatchObject({ action: 'EXECUTE' });
        expect(h.releaseInputs).not.toHaveBeenCalled();
    });
});
