// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

// The real background host over an address with a single coin and a coin list
// the test moves on by hand. The test file mocks `flows.sendToken`.

import { vi } from 'vitest';
import { Transaction } from 'bitcoinjs-lib';
import { createBackgroundHost } from '../../packages/extension/src/background/createBackgroundHost.js';
import { hydrateEnvelopeError } from '../../packages/extension/src/background/MessageHost.js';
import { submitFailureMessage } from '../../packages/core/src/shared/utils/submitFailureMessage.js';

export const OLD = { txid: 'aa'.repeat(32), vout: 0, value: 120000000, confirmations: 9 };
export const OTHER = { ...OLD, txid: 'bb'.repeat(32) };
export const CHANGE = { txid: 'cc'.repeat(32), vout: 2, value: 119154061, confirmations: 0 };
// The coin each already reviewed transaction spends.
const SPENDS = { FIRST: OLD, SECOND: OTHER };
const SOURCE = 'source-one';

const collection = (rows = []) => {
    const records = new Map(rows.map((row) => [row.id, structuredClone(row)]));
    return {
        get: async (id) => structuredClone(records.get(id) ?? null),
        find: async (id) => structuredClone(records.get(id) ?? null),
        put: async (row) => { records.set(row.id, structuredClone(row)); },
        delete: async (id) => { records.delete(id); },
        list: async () => [...records.values()].map((row) => structuredClone(row)),
        findBy: async (field, value) => [...records.values()].filter((row) => row[field] === value).map((row) => structuredClone(row)),
    };
};

// What the queue keeps for a send that was signed and never left.
export function queuedSpendOf(coin) {
    const tx = new Transaction();
    tx.addInput(Buffer.from(coin.txid, 'hex').reverse(), coin.vout);
    tx.addOutput(Buffer.from(`0014${'11'.repeat(20)}`, 'hex'), 10000);
    return tx.toHex();
}

export function chainedSends(coin, { uploads = [] } = {}) {
    const chainId = `${coin}-regtest`;
    const nativeTicker = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' }[coin];
    const descriptor = {
        id: chainId, coin, networkKind: 'regtest', defaultAddressType: 'p2wpkh', addressTypes: ['p2wpkh'], nativeTicker,
    };
    const from = {
        address: SOURCE, publicKey: '02ab', derivationPath: "m/84'/1'/0'/0/0", addressId: 'a1', source: 'hd', signerId: 's1',
    };
    const tracker = { rows: [OLD] };
    const createTx = vi.fn(async () => ({ psbt: `BUILT:${tracker.rows[0].txid}:${tracker.rows[0].vout}`, encoding: 'OP_RETURN' }));
    const sdk = {
        encoder: { createTx, getUTXOs: async () => tracker.rows.map((row) => ({ ...row })) },
        getAddress: async () => ({ balances: { confirmed: '1.2' } }),
        getBalances: async () => ({ data: [] }),
        actions: { createAction: () => ({ actionString: 'ACT|0|x', action: 'ACT', version: 0 }) },
        voting: { castBallotParams: (params) => params },
        wallet: {
            decomposePsbt: (hex) => (SPENDS[hex]
                ? { inputs: [{ prevTxHash: SPENDS[hex].txid, prevTxIndex: SPENDS[hex].vout }], outputs: [] }
                : {
                    inputs: [{ value: 5000, prevTxHash: hex.split(':')[1], prevTxIndex: Number(hex.split(':')[2]) }],
                    outputs: [
                        { address: null, scriptPubKeyHex: '6a20deadbeef', scriptType: 'unknown', value: 0 },
                        { address: SOURCE, scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 4000 },
                    ],
                }),
        },
        decoder: {
            decodeActionStringFromPsbt: () => ({ ok: true, actionString: 'ACT|0|x', pushes: ['action'] }),
            rawDataMatches: () => true,
            describe: () => ({ summary: 'a', details: [], warnings: [] }),
        },
    };
    const settings = {
        schemaVersion: 2, activeNetwork: 'regtest', fees: {}, ads: { enabled: false, perChain: {} }, privacy: { changeAddressRotation: false },
    };
    const created = '2026-01-01T00:00:00.000Z';
    const deps = {
        vault: {
            wallets: collection([{ id: 'w1', schemaVersion: 1, name: 'W', format: 'bip39', importedKeys: [] }]),
            accounts: collection([{ schemaVersion: 2, id: 'c1', walletId: 'w1', index: 0, name: 'M', activeAddressByChainId: {}, createdAt: created }]),
            addresses: collection([{
                schemaVersion: 4, id: 'a1', accountId: 'c1', chain: coin, network: 'regtest', source: 'hd', addressType: 'p2wpkh', derivationPath: from.derivationPath, address: SOURCE, publicKey: '02ab', label: 'x', pinned: false, hidden: false, signerId: 's1', role: 'receive', createdAt: created,
            }]),
            signers: collection(),
            pendingTxs: collection(),
            pendingFileUploads: collection(uploads),
            settings: { get: async () => settings, put: async () => {} },
        },
        chainRegistry: {
            has: (id) => id === chainId,
            get: (id) => (id === chainId ? descriptor : undefined),
            descriptorFor: (id) => (id === chainId ? descriptor : null),
            byNetworkKind: () => [descriptor],
            chainIdFor: () => chainId,
            supportedChains: () => [descriptor],
        },
        sdkRegistry: { get: () => sdk },
        signerPool: { get: () => null, has: () => false },
        broadcastQueueStorage: null,
        signThrottleStorage: null,
        logConsoleStorage: null,
    };
    let host = createBackgroundHost(deps);
    const ask = (type, request) => host.handle({ type, request: { walletId: 'w1', chainId, from, ...request } });
    return {
        chainId,
        /** The background stops and starts again over the same vault. */
        restart: () => { host = createBackgroundHost(deps); },
        ask,
        createTx,
        tracker,
        first: () => ask('action.send', { prebuiltPsbt: { psbtHex: 'FIRST' } }),
        second: () => ask('action.send', { to: 'other', prebuiltPsbt: { psbtHex: 'SECOND' } }),
        compose: (actionData) => ask('action.composeForConfirm', actionData.action ? { actionData } : actionData),
        vote: () => ask('action.vote.composeForConfirm', { builder: 'castBallotParams', params: { POLL: '1', CHOICE: '1' } }),
        max: () => ask('action.quoteMaxSendable', { to: 'recipient' }),
        available: async () => (await host.handle({
            type: 'balances.address', request: { walletId: 'w1', chainId, address: SOURCE },
        })).result?.native?.quantity,
        said: (reply) => submitFailureMessage(hydrateEnvelopeError(reply.error), { chainId, fallback: reply.error.message }),
    };
}
