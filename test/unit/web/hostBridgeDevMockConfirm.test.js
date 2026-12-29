// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The confirm page refuses an action the host cannot read back, so the dev
// shell has to read its mock actions with the SDK's own reader or no review in
// the browser suite can be approved.

import { describe, expect, it } from 'vitest';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import { __createDevMockSdkForTests } from '../../../packages/web/src/hostBridge.js';

const DESTINATION = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

async function compose(actionData, { chainId = 'bitcoin-mainnet' } = {}) {
    const sdk = __createDevMockSdkForTests({ network: chainId });
    return composeActionForConfirm({
        sdkRegistry: { get: () => sdk },
        chainRegistry: defaultRegistry(),
        vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
        chainId,
        actionData,
        encoderOpts: { pubkey: '02aabb', change: 'own' },
        source: 'own',
        ownAddresses: ['own'],
    });
}

describe('the dev shell reads back the actions it composes', () => {
    it.each([
        ['bitcoin-mainnet', 'BTC'],
        ['litecoin-mainnet', 'LTC'],
        ['dogecoin-mainnet', 'DOGE'],
    ])('a coin send on %s', async (chainId, tick) => {
        const { decoded } = await compose({
            action: 'SEND', params: { TICK: tick, AMOUNT: '0.001', DESTINATION },
        }, { chainId });

        expect(decoded.summary).toContain(`Send 0.001 ${tick}`);
        expect(decoded.summary).toContain(DESTINATION);
    });

    it('a token send, described from the composed string', async () => {
        const { actionString, decoded } = await compose({
            action: 'SEND', params: { TICK: 'XCP', AMOUNT: '2', DESTINATION },
        });

        expect(actionString).toBe(`SEND|0|XCP|2|${DESTINATION}`);
        expect(decoded.summary).toContain('Send 2 XCP');
    });

    it('an order', async () => {
        const { decoded } = await compose({ action: 'ORDER', params: { GIVE_TICK: 'XCP', GET_TICK: 'PEPECASH' } });

        expect(decoded.summary).toContain('Create order');
    });

    it('still reports nothing for an action the reader does not know', async () => {
        const { decoded } = await compose({ action: 'NOT_AN_ACTION', params: {} });

        expect(decoded).toBeNull();
    });
});
