// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { siblingCheckout, skipOrFail } from '../../helpers/siblingCheckout.js';
import registry from '../../fixtures/indexer-protocol-gates.json' with { type: 'json' };
import { FILE_MULTIPART_ACTIVATION_TIME } from '../../../packages/core/src/flows/fileSizeLimits.js';
import {
    ATOMIC_FEE_RATE_POLICY_ACTIVATION_HEIGHTS,
    CHUNK_REVEAL_POLICY_ACTIVATION_HEIGHTS,
    CPFP_DESCRIPTOR_PARITY_ACTIVATION_HEIGHTS,
    CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS,
    LIST_EDIT_REMOVE_ACTIVATION_TIMES,
    LIST_REMOVE_BY_ADDRESS_ID_ACTIVATION_HEIGHTS,
    VOTE_BINDING_MINIMUMS_TIMES,
    VOTE_CALLBACK_TIMELOCK_TIMES,
    WALLET_SIGNED_POLICY_UNARMED_HEIGHT,
    walletSignedPolicyScheduledHeight,
} from '../../../packages/core/src/flows/protocolActivations.js';
import { KEY_PROOF_ACTIVATION_HEIGHTS } from '../../../packages/core/src/flows/signingKeyCheck.js';

const COINS = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' };

function indexerProtocolChangesRoot() {
    return process.env.XCHAIN_INDEXER_ROOT
        ? resolve(process.env.XCHAIN_INDEXER_ROOT, 'src', 'protocol_changes')
        : resolve('..', 'xchain-indexer', 'src', 'protocol_changes');
}

function readAllGateFiles(root) {
    return readdirSync(root).filter((name) => /^(?:gates|shared_rows)\w*\.js$/.test(name)).sort()
        .map((name) => readFileSync(join(root, name), 'utf8')).join('\n');
}

function gateValues(source, gateName) {
    const escaped = gateName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`addGate\\('${escaped}',\\s*'[^']+',\\s*\\{([\\s\\S]*?)\\}\\);`).exec(source);
    expect(match, `${gateName} is absent from the indexer registry`).toBeTruthy();
    const values = new Map();
    const entry = /(?:'([^']+)'|([A-Za-z]+)):\s*(UNARMED|UNPINNED|[\d_]+)/g;
    for (const item of match[1].matchAll(entry)) {
        values.set(item[1] || item[2], /^\d/.test(item[3]) ? Number(item[3].replaceAll('_', '')) : null);
    }
    return values;
}

function expandedGate(source, gateName) {
    const values = gateValues(source, gateName);
    return Object.fromEntries(Object.entries(COINS).flatMap(([coin, ticker]) => (
        ['mainnet', 'testnet', 'regtest'].map((network) => [
            `${coin}-${network}`,
            values.has(`${ticker}:${network}`) ? values.get(`${ticker}:${network}`) : values.get(network),
        ])
    )));
}

const REMOVE_BY_ID_GATE = 'list_remove_by_address_id_activation.LIST_REMOVE_BY_ADDRESS_ID_ACTIVATION';
const CROSS_CHAIN_CLOSURE_GATE = 'cross_chain_offers_closed_activation.CROSS_CHAIN_OFFERS_CLOSED_ACTIVATION';
const CONTRACT_WORK_LIMIT_GATE = 'contract_work_limit_activation.CONTRACT_WORK_LIMIT_ACTIVATION';
const SIGNED_POLICY_GATES = [
    ['wallet_cpfp_descriptor_parity.CPFP_DESCRIPTOR_PARITY_ACTIVATION', CPFP_DESCRIPTOR_PARITY_ACTIVATION_HEIGHTS],
    ['wallet_chunk_reveal_policy.CHUNK_REVEAL_POLICY_ACTIVATION', CHUNK_REVEAL_POLICY_ACTIVATION_HEIGHTS],
    ['wallet_atomic_fee_rate_policy.ATOMIC_FEE_RATE_POLICY_ACTIVATION', ATOMIC_FEE_RATE_POLICY_ACTIVATION_HEIGHTS],
];

// The wallet's per-chain reading of a signed-policy table, with the house
// UNARMED sentinel shown as null the way the registry parser shows it.
function walletSignedPolicyByChain(heights) {
    return Object.fromEntries(Object.keys(COINS).flatMap((coin) => (
        ['mainnet', 'testnet', 'regtest'].map((network) => {
            const value = walletSignedPolicyScheduledHeight(`${coin}-${network}`, heights);
            return [`${coin}-${network}`, value >= WALLET_SIGNED_POLICY_UNARMED_HEIGHT ? null : value];
        })
    )));
}

function legacyTimes(source, name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`\\['${escaped}',\\s*'[^']+',\\s*([\\d_]+),\\s*([\\d_]+),\\s*([\\d_]+),`).exec(source);
    expect(match, `${name} is absent from the indexer registry`).toBeTruthy();
    const times = match.slice(1, 4).map((value) => Number(value.replaceAll('_', '')));
    return Object.fromEntries(Object.keys(COINS).flatMap((coin) => (
        ['mainnet', 'testnet', 'regtest'].map((network, index) => [`${coin}-${network}`, times[index]])
    )));
}

describe('wallet protocol gates conform to the indexer registry', () => {
    it('matches the pinned per-chain KEY_PROOF heights', () => {
        expect(KEY_PROOF_ACTIVATION_HEIGHTS).toEqual(
            registry['stake_key_proof_activation.STAKE_KEY_PROOF_ACTIVATION'],
        );
    });

    it('matches the pinned per-chain list edit removal times', () => {
        expect(LIST_EDIT_REMOVE_ACTIVATION_TIMES).toEqual(
            registry['list_edit_remove_activation.LIST_EDIT_REMOVE_ACTIVATION'],
        );
    });

    it('matches the pinned per-chain heights for removing list members by address id', () => {
        expect(walletSignedPolicyByChain(LIST_REMOVE_BY_ADDRESS_ID_ACTIVATION_HEIGHTS)).toEqual(registry[REMOVE_BY_ID_GATE]);
    });

    it('keeps the pinned address id removal heights aligned with a sibling that has them', (ctx) => {
        const root = indexerProtocolChangesRoot();
        const sibling = siblingCheckout(process.cwd(), root);
        if (!skipOrFail(ctx, sibling, 'the pinned address id removal gate guard')) return;
        const source = readAllGateFiles(sibling.path);
        ctx.skip(!source.includes(REMOVE_BY_ID_GATE), 'the indexer sibling predates this gate');
        expect(registry[REMOVE_BY_ID_GATE]).toEqual(expandedGate(source, REMOVE_BY_ID_GATE));
    });

    it.each([
        ['VOTE_BINDING_MINIMUMS', VOTE_BINDING_MINIMUMS_TIMES],
        ['VOTE_CALLBACK_TIMELOCK', VOTE_CALLBACK_TIMELOCK_TIMES],
    ])('matches the pinned %s times', (name, walletTimes) => {
        expect(walletTimes).toEqual(registry[name]);
    });

    it('matches the pinned FILE_MULTIPART network times', () => {
        expect(FILE_MULTIPART_ACTIVATION_TIME).toEqual(registry.FILE_MULTIPART);
    });

    it.each(SIGNED_POLICY_GATES)('matches the pinned per-chain %s heights', (key, heights) => {
        expect(walletSignedPolicyByChain(heights)).toEqual(registry[key]);
    });

    it('matches the pinned cross-chain closure heights on every network', () => {
        expect(walletSignedPolicyByChain(CROSS_CHAIN_OFFER_CLOSURE_HEIGHTS))
            .toEqual(registry[CROSS_CHAIN_CLOSURE_GATE]);
    });

    // it.for passes the test context, which the skip below needs; it.each does not.
    it.for(SIGNED_POLICY_GATES)(
        'keeps the pinned %s copy aligned with an available indexer sibling',
        ([key], ctx) => {
        const root = indexerProtocolChangesRoot();
        const sibling = siblingCheckout(process.cwd(), root);
        if (!skipOrFail(ctx, sibling, 'the pinned wallet signed-policy gate guard')) return;
        expect(registry[key]).toEqual(expandedGate(readAllGateFiles(sibling.path), key));
        },
    );

    it('keeps the pinned copy aligned with an available indexer sibling', (ctx) => {
        const root = indexerProtocolChangesRoot();
        const sibling = siblingCheckout(process.cwd(), root);
        if (!skipOrFail(ctx, sibling, 'the pinned protocol gate registry guard')) return;
        const source = (name) => readFileSync(join(sibling.path, name), 'utf8');
        const gateSource = readAllGateFiles(sibling.path);
        expect(registry['stake_key_proof_activation.STAKE_KEY_PROOF_ACTIVATION']).toEqual(expandedGate(
            gateSource, 'stake_key_proof_activation.STAKE_KEY_PROOF_ACTIVATION',
        ));
        expect(registry['list_edit_remove_activation.LIST_EDIT_REMOVE_ACTIVATION']).toEqual(expandedGate(
            gateSource, 'list_edit_remove_activation.LIST_EDIT_REMOVE_ACTIVATION',
        ));
        expect(registry[CROSS_CHAIN_CLOSURE_GATE]).toEqual(expandedGate(
            gateSource, CROSS_CHAIN_CLOSURE_GATE,
        ));
        expect(registry[CONTRACT_WORK_LIMIT_GATE]).toEqual(expandedGate(
            gateSource, CONTRACT_WORK_LIMIT_GATE,
        ));
        expect(registry.VOTE_BINDING_MINIMUMS).toEqual(legacyTimes(source('changes_1.js'), 'VOTE_BINDING_MINIMUMS'));
        expect(registry.VOTE_CALLBACK_TIMELOCK).toEqual(legacyTimes(source('changes_1.js'), 'VOTE_CALLBACK_TIMELOCK'));
        const multipart = /const FILE_MULTIPART_TESTNET_TIME\s*=\s*([\d_]+);/.exec(source('flag_times.js'));
        expect(multipart, 'FILE_MULTIPART_TESTNET_TIME is absent from the indexer registry').toBeTruthy();
        expect(registry.FILE_MULTIPART.testnet).toBe(Number(multipart[1].replaceAll('_', '')));
    });
});
