// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// A failure after a transaction went out says to check activity first. Each error
// crosses the message envelope and the mapper its own screen uses, as it does live.

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../packages/core/src/flows/submitAction.js', () => ({
    submitAction: vi.fn(async () => ({ txid: 'txid-1' })),
}));

import { hydrateEnvelopeError, serializeError } from '../../../packages/extension/src/background/MessageHost.js';
import { BROADCAST_FAILED_PERMANENT_NAME } from '../../../packages/core/src/flows/broadcastPermanence.js';
import { broadcastWatcherBundle } from '../../../packages/core/src/flows/broadcastWatcherBundle.js';
import { gatedPublishAction } from '../../../packages/core/src/flows/gatedPublishAction.js';
import { submitAction } from '../../../packages/core/src/flows/submitAction.js';
import { BroadcastFailedError } from '../../../packages/core/src/sdk/submitWithSigner.js';
import { readFailureMessage } from '../../../packages/core/src/shared/utils/readFailureMessage.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const CHECK_FIRST = 'Check your activity first: it may already have gone through.';
const throughEnvelope = (err) => hydrateEnvelopeError(serializeError(err).error);
const failureOf = async (promise) => throughEnvelope(await promise.then(
    () => { throw new Error('expected a failure'); },
    (err) => err,
));

function refused(phase, reason) {
    const err = new BroadcastFailedError({
        cause: new Error(reason), signedTxHex: '0200', txid: '22'.repeat(32),
        chainId: 'bitcoin-mainnet', signedAt: 1, encoding: 'P2WSH', phase,
    });
    err.name = BROADCAST_FAILED_PERMANENT_NAME;
    return throughEnvelope(err);
}

describe('a second transaction refused for good after the first went out', () => {
    const PLACE_ORDER = {
        chainId: 'bitcoin-mainnet', coinTicker: 'BTC', mandatory: false, verb: 'place this order',
        fallback: "Couldn't place this order. Something went wrong. Try again.",
    };

    it.each([
        ['phase2', 'dust'],
        ['phase2', 'bad-txns-inputs-missingorspent'],
        ['envelope_reveal', 'dust'],
        ['envelope_reveal', 'mandatory-script-verify-flag-failed'],
    ])('says to check activity first: %s, %s', (phase, reason) => {
        expect(submitFailureMessage(refused(phase, reason), PLACE_ORDER)).toBe(CHECK_FIRST);
        expect(submitFailureMessage(refused(phase, reason), { verb: 'send' })).toBe(CHECK_FIRST);
    });

    it('keeps the plain reason when the first transaction itself was refused', () => {
        expect(submitFailureMessage(refused('phase1', 'dust'), { verb: 'send' })).toMatch(/Nothing was spent/);
    });
});

describe('a gated publish whose key could not be saved after the broadcast', () => {
    const publish = (put) => gatedPublishAction({
        vault: { gatedKeys: { get: async () => null, put } },
        walletId: 'wallet-1',
        chainRegistry: { get: () => ({ coin: 'bitcoin' }) },
        sdkRegistry: {
            get: () => ({
                gatedFile: {
                    generateKey: () => ({ key: Buffer.alloc(32, 7), keyHash: 'a'.repeat(64) }),
                    encryptWithKey: (plaintext) => Buffer.from(plaintext),
                    serializeKeyPayload: (keys) => Buffer.concat([Buffer.from([1]), ...keys]),
                },
                messaging: { eciesEncryptBytes: () => ({ ciphertext: 'handoff' }) },
            }),
        },
        chainId: 'bitcoin-mainnet',
        from: {
            id: 'address-1', address: 'bc1qsource', publicKey: '02'.padEnd(66, 'a'),
            derivationPath: "m/84'/0'/0'/0/0",
        },
        gateTicker: 'GATE', name: 'file.txt', type: 'text/plain', plainData: 'content',
    });
    const shown = (err) => submitFailureMessage(err, { chainId: 'bitcoin-mainnet', coinTicker: 'BTC', fallback: err.message });

    beforeEach(() => { vi.mocked(submitAction).mockClear(); });

    it('says to check activity first', async () => {
        const err = await failureOf(publish(async () => { throw new Error('storage quota exceeded'); }));

        expect(submitAction).toHaveBeenCalledOnce();
        expect(shown(err)).toBe(CHECK_FIRST);
    });

    it('leaves a failure before the broadcast as it was', async () => {
        vi.mocked(submitAction).mockRejectedValueOnce(new Error('storage quota exceeded'));
        const err = await failureOf(publish(async () => {}));

        expect(shown(err)).toBe("Couldn't complete this. Something went wrong. Try again.");
    });
});

describe('a watcher bundle whose record could not be saved after a transaction was accepted', () => {
    const COMMIT = '11'.repeat(32);
    const REVEAL = '22'.repeat(32);
    const send = ({ failAt, broadcastTx }) => broadcastWatcherBundle({
        bundle: { carrier: 'P2SH', commitPsbtHex: '70736274ff0100', commitTxid: COMMIT, revealPsbtHex: '70736274ff0101' },
        signed: { commit: { txHex: '0200', txid: COMMIT }, reveal: { txHex: '0300', txid: REVEAL } },
        broadcastTx,
        waitForCommit: async () => {},
        persistPending: async () => {},
        patchPending: async ({ phase }) => { if (phase === failAt) throw new TypeError('storage is not a function'); },
    });
    const accepted = async (hex) => ({ txid: hex === '0200' ? COMMIT : REVEAL });
    const revealRefused = async (hex) => {
        if (hex === '0300') throw new Error('dust');
        return { txid: COMMIT };
    };
    const shown = (err) => readFailureMessage(err, 'broadcast this transaction');

    it.each([
        ['commit-accepted', accepted],
        ['reveal-accepted', accepted],
        ['commit-mismatch', async () => ({ txid: '33'.repeat(32) })],
        ['reveal-failed', revealRefused],
        ['reveal-mismatch', async () => ({ txid: COMMIT })],
    ])('says to check activity first when the %s write fails', async (failAt, broadcastTx) => {
        const err = await failureOf(send({ failAt, broadcastTx }));

        expect(shown(err)).toBe(`Couldn't broadcast this transaction. ${CHECK_FIRST}`);
    });

    it.each(['dust', 'min relay fee not met'])('says to check activity first when the reveal is refused: %s', async (reason) => {
        const err = await failureOf(send({
            broadcastTx: async (hex) => {
                if (hex === '0300') throw new Error(reason);
                return { txid: COMMIT };
            },
        }));

        expect(shown(err)).toBe(`Couldn't broadcast this transaction. ${CHECK_FIRST}`);
    });

    it('leaves a refused commit as it was', async () => {
        const err = await failureOf(send({ broadcastTx: async () => { throw new Error('dust'); } }));

        expect(shown(err)).toMatch(/Nothing was spent/);
    });
});
