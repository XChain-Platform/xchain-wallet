// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// @vitest-environment node

// A website's SEND from the bridge handler to the encoder call, with the real
// SDK composer.

import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitWithSigner } from '../../../packages/core/src/sdk/submitWithSigner.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const lane = vi.hoisted(() => ({ advancedAction: vi.fn() }));
vi.mock('@xchain-wallet/core', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, flows: { ...actual.flows, ...lane } };
});
const { MessageHost } = await import('../../../packages/extension/src/background/MessageHost.js');
const { registerBridgeHandlers } = await import('../../../packages/extension/src/bridge/handlers.js');

const ORIGIN = 'https://coin.example';
const CHAIN = 'bitcoin-regtest';
const FROM = 'bcrt1qw508d6qejxtdg4y5r3zarvary0c5xw7kygt080';
const DEST = 'bcrt1q0yy3juscd3zfavw76g4h3eqdqzda7qyfugpvep';
const PUBKEY = '02'.padEnd(66, 'a');
const chainRegistry = defaultRegistry();
const { actions } = new XChainSDK({ network: CHAIN });
const createTx = vi.fn(async () => { throw new Error('stopped at the encoder'); });
const sdk = { actions, validateAction: (action, params) => actions.validateAction(action, params), encoder: { createTx } };
const sdkRegistry = { get: () => sdk };

lane.advancedAction.mockImplementation(({ action, params, chainId }) => submitWithSigner({
    sdkRegistry, chainRegistry, chainId, actionData: { action, params },
    encoderOpts: { pubkey: PUBKEY, sourceAddress: FROM, change: FROM },
    signer: {}, signingPaths: [{ inputIndex: 0, path: 'm' }],
}));

const row = (value) => ({ list: async () => [value], get: async () => value, findBy: async () => [value] });
const site = { id: 's', origin: ORIGIN, permissions: { chains: [CHAIN], accounts: [], canSignAction: {}, canSignMessage: false } };
const vault = {
    settings: { get: async () => ({ activeNetwork: 'regtest', blockedOrigins: [] }) },
    connectedSites: { ...row(site), update: async () => true },
    wallets: row({ id: 'w' }),
    accounts: row({ id: 'a', walletId: 'w' }),
    addresses: row({
        id: 'x', accountId: 'a', chain: 'bitcoin', network: 'regtest', address: FROM, publicKey: PUBKEY, derivationPath: "m/84'/1'/0'/0/0",
    }),
};

async function request(action, params) {
    const signAction = vi.fn(async () => ({ approved: true, password: 'pw', walletId: 'w' }));
    const host = new MessageHost({ vault, chainRegistry, sdkRegistry });
    registerBridgeHandlers(host, { approvals: { signAction } });
    const answer = await host.handle({
        type: 'bridge.signAction', request: { origin: ORIGIN, chainId: CHAIN, from: FROM, action, params },
    }).catch((error) => ({ error }));
    expect(signAction, answer.error?.message).toHaveBeenCalledOnce();
    expect(createTx).toHaveBeenCalledOnce();
    const [{ data, customOutputs = [] }] = createTx.mock.calls[0];
    return { data, customOutputs };
}

beforeEach(() => { createTx.mockClear(); });

describe('the coin output of a website request', () => {
    const coin = { TICK: 'BTC', AMOUNT: '0.5', DESTINATION: DEST };

    it('a SEND of the coin pays it', async () => {
        expect(await request('SEND', coin)).toEqual({ data: undefined, customOutputs: [{ address: DEST, value: '50000000' }] });
    });

    it('a SEND in lower-case field names pays the address and amount it names', async () => {
        expect(await request('SEND', { tick: 'BTC', amount: '0.5', destination: DEST }))
            .toEqual({ data: undefined, customOutputs: [{ address: DEST, value: '50000000' }] });
    });

    it('a token SEND carries its action string', async () => {
        expect(await request('SEND', { ...coin, TICK: 'JDOG' }))
            .toEqual({ data: `SEND|0|JDOG|0.5|${DEST}`, customOutputs: [] });
    });
});
