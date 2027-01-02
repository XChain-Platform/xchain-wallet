// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The signed pairs of a stuck upload wait in the vault. Until they are numbered,
// no other payment of this wallet may spend a coin they spend.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sendTokenMock } = vi.hoisted(() => ({ sendTokenMock: vi.fn() }));
vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, flows: { ...actual.flows, sendToken: sendTokenMock } };
});

import { chainedSends, OLD, OTHER } from '../../helpers/chainedSends.js';

const OWN = { txid: 'f0'.repeat(32), vout: 0, value: 900 };
const uploadOver = (added, piece = {}, record = {}) => ({
    id: 'upload-1',
    walletId: 'w1',
    chainId: 'bitcoin-regtest',
    stage: 'sending',
    wave: {
        fundingOutputs: [OWN],
        pieces: [{ index: 0, txid: 'ab'.repeat(32), resend: ['commit', 'reveal'], added: [added], ...piece }],
    },
    ...record,
});

beforeEach(() => {
    sendTokenMock.mockReset();
    sendTokenMock.mockResolvedValue({ txid: 'cc'.repeat(32) });
});

describe('a payment beside a saved pair', () => {
    it('is refused over the added coin before it signs', async () => {
        const w = chainedSends('bitcoin', { uploads: [uploadOver(OLD)] });
        expect(await w.first()).toMatchObject({ ok: false, error: { name: 'CoinsHeldError', message: expect.stringContaining('set aside for an unfinished upload') } });
        expect(sendTokenMock).not.toHaveBeenCalled();
    });

    it('is built around it when another coin is free', async () => {
        const w = chainedSends('bitcoin', { uploads: [uploadOver(OLD)] });
        w.tracker.rows = [OTHER, OLD];
        expect(await w.compose({ to: 'recipient', tick: 'JDOG', amount: '1' })).toMatchObject({ ok: true });
        expect(w.createTx.mock.calls[0][0].utxos.map((coin) => coin.txid)).toEqual([OTHER.txid]);
    });

    it.each([
        ['the part is numbered', uploadOver(OLD, { actionIndex: '9' })],
        ['the wallet of the upload is gone', uploadOver(OLD, {}, { walletId: 'removed' })],
        ['the pair spends other coins', uploadOver(OTHER)],
    ])('goes out as before once %s', async (_name, upload) => {
        const w = chainedSends('bitcoin', { uploads: [upload] });
        expect(await w.first()).toMatchObject({ ok: true });
    });
});
