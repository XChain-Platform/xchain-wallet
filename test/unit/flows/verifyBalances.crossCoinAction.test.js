// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Unit: a MESSAGE broadcast on Bitcoin testnet whose COIN field names the
// recipient's coin (DOGE) verifies against the broadcast chain's checkpoint,
// through the real light client over a captured public proof. Tampering with
// the served proof still yields a failed verdict.

import { describe, it, expect } from 'vitest';
import lightClient from 'xchain-sdk/src/protocol/light_client.js';
import merkle from 'xchain-sdk/src/merkle.js';
import { verifyAddressAction } from '../../../packages/core/src/flows/verifyBalances.js';
import FIXTURE from '../../fixtures/spv/tbtc-action-662-proof.json';

// Serve one proof body from the TBTC proof route and nothing else.
function registryServing(body) {
    const urls = [];
    const fetchImpl = async (url) => {
        urls.push(String(url));
        if (!String(url).endsWith('/TBTC/api/proof/action/662')) {
            return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
        }
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
    };
    const sdk = {
        light: {
            verifyAction: (opts) => lightClient.verifyAction({ ...opts, fetchImpl }),
            getPinnedCheckpoint: lightClient.getPinnedCheckpoint,
        },
        explorer: { baseUrl: 'https://explorer.xchain.io', coin: 'TBTC' },
    };
    return { urls, registry: { get: () => sdk } };
}

function tampered(edit) {
    const copy = JSON.parse(JSON.stringify(FIXTURE));
    edit(copy.proof);
    return copy;
}

describe('verifyAddressAction on a cross-coin key-share MESSAGE', () => {
    it('verifies on the pinned tier against the broadcast chain, never the COIN field', async () => {
        const { urls, registry } = registryServing(FIXTURE);
        const res = await verifyAddressAction({ sdkRegistry: registry, chainId: 'bitcoin-testnet', actionIndex: '662' });
        expect(res).toMatchObject({ status: 'verified', reason: null, height: 167228, trust: 'pinned' });
        expect(urls.every((u) => u.includes('/TBTC/'))).toBe(true);
    });

    it('fails a served proof whose leaf does not describe the action', async () => {
        const { registry } = registryServing(tampered((p) => { p.tx_index = 514; }));
        const res = await verifyAddressAction({ sdkRegistry: registry, chainId: 'bitcoin-testnet', actionIndex: '662' });
        expect(res).toMatchObject({ status: 'failed', reason: 'LEAF_MISMATCH' });
    });

    it('fails a re-described action that does not bind to the signed root', async () => {
        const forged = tampered((p) => {
            p.action = 'SEND';
            p.leaf = merkle.toHex(merkle.actionsLeaf({ action_index: 662, tx_index: 513, action: 'SEND' }));
        });
        const { registry } = registryServing(forged);
        const res = await verifyAddressAction({ sdkRegistry: registry, chainId: 'bitcoin-testnet', actionIndex: '662' });
        expect(res).toMatchObject({ status: 'failed', reason: 'MERKLE_PROOF_INVALID' });
    });
});
