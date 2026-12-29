// @vitest-environment node
// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// Builds that nobody can stop, or that are signed as soon as they answer, ask
// the balance service once: no later attempt may end in a signature.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildActionPsbt } from '../../../packages/core/src/flows/buildActionPsbt.js';
import { buildSendPsbt } from '../../../packages/core/src/flows/buildSendPsbt.js';
import { composeForConfirm } from '../../../packages/core/src/flows/composeForConfirm.js';
import { submitWithSigner } from '../../../packages/core/src/sdk/submitWithSigner.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';
import { coinReadRefusal } from '../../helpers/trackerRefusals.js';

const source = { address: 'bcrt1qsource', publicKey: `02${'ab'.repeat(32)}`, derivationPath: "m/84'/1'/0'/0/0" };
const actionData = { action: 'ISSUE', params: { TICK: 'NEWTICK', SUPPLY: '1000' } };

function setup() {
    const encoder = {
        createTx: vi.fn(async () => { throw coinReadRefusal(); }),
        broadcastTx: vi.fn(),
    };
    const sdk = {
        options: { network: 'bitcoin-regtest' },
        encoder,
        actions: { createAction: () => ({ actionString: 'ISSUE|0|NEWTICK|1000', action: 'ISSUE', version: 0 }) },
        wallet: { decomposePsbt: () => ({ inputs: [{}], outputs: [] }) },
    };
    const signer = { kind: 'software', signPsbt: vi.fn() };
    const common = {
        vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
        sdkRegistry: { get: () => sdk },
        chainRegistry: { get: () => ({ coin: 'BTC', networkKind: 'regtest' }) },
        chainId: 'bitcoin-regtest',
    };
    return { encoder, signer, common };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it.each([
    ['a submit that signs at once', ({ common, signer }) => submitWithSigner({
        ...common, actionData, encoderOpts: { pubkey: source.publicKey, sourceAddress: source.address, change: source.address },
        signer, signingPaths: [{ inputIndex: 0, path: 'm/0' }],
    })],
    ['a watch-only action', ({ common }) => buildActionPsbt({ ...common, from: source, actionData })],
    ['a watch-only send', ({ common }) => buildSendPsbt({ ...common, from: source, to: 'bcrt1qdest', tick: 'NEWTICK', amount: '1' })],
    ['the host side of a review', ({ common }) => composeForConfirm({
        ...common, actionData, encoderOpts: { pubkey: source.publicKey }, source: source.address,
    })],
])('%s asks once and says so plainly', async (_name, build) => {
    const run = setup();
    const error = await build(run).catch((caught) => caught);
    expect(run.encoder.createTx).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(run.encoder.createTx).toHaveBeenCalledOnce();
    expect(run.signer.signPsbt).not.toHaveBeenCalled();
    expect(run.encoder.broadcastTx).not.toHaveBeenCalled();
    expect(submitFailureMessage(error)).toMatch(/still catching up.*nothing was signed or sent/);
});
