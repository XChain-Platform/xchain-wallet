// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The coins that sent transactions spend, read from the stored transaction
// records, so a restarted wallet knows them too. Nothing extra is stored: a record
// that is confirmed, replaced or failed leaves the 'broadcast' status and holds
// nothing. Until then it holds its coins for OWN_SPEND_HOLD_MS, and after that until
// the network says it does not have the transaction, for SENT_MAX_AGE_MS at most.

import { LANDED_LOOKUP_MS, mayBeOnNetwork } from '@xchain-wallet/core/flows/landedLookup.js';
import { OWN_SPEND_HOLD_MS, psbtOutpoints, rawTxOutpoints } from './ownSpends.js';

export const SENT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
/** The newest records read, and how many older ones the network is asked about. */
export const SENT_MAX_RECORDS = 500;
export const SENT_MAX_LOOKUPS = 20;
/** How long one answer from the network counts, and how long a silent one may take. */
export const SENT_ANSWER_MS = 60 * 1000;
export const SENT_LOOKUP_MS = Math.min(4000, LANDED_LOOKUP_MS);

const lower = (value) => String(value ?? '').toLowerCase();

/**
 * @param {object} args
 * @param {(chainId: string) => Promise<object[]>} args.sentRecords  the chain's 'broadcast' records
 * @param {(chainId: string) => any} args.sdkFor
 * @param {(txHex: unknown) => string} args.txidOfRaw
 * @param {() => number} [args.now]
 */
export function createSentCoins({ sentRecords, sdkFor, txidOfRaw, now = () => Date.now() }) {
    const answers = new Map();

    // A lookup that fails or stays silent counts as still there.
    function onNetwork(chainId, txid) {
        const key = `${chainId}|${txid}`;
        const at = now();
        for (const [known, answer] of answers) {
            if (Math.abs(at - answer.at) >= SENT_ANSWER_MS) answers.delete(known);
        }
        if (!answers.has(key)) {
            answers.set(key, { at, found: mayBeOnNetwork({ sdk: sdkFor(chainId), txid, limitMs: SENT_LOOKUP_MS }) });
        }
        return answers.get(key).found;
    }

    // The wallet's coins a record's transaction spends. A two-step send stores the
    // second step's bytes last, so its first step is read from the stored plan; the
    // coin that step makes for the second one is not the wallet's to spend.
    function coinsOf(chainId, record) {
        const sdk = sdkFor(chainId);
        const commit = lower(record.commitTxid);
        const coins = [
            ...rawTxOutpoints(record.txHex),
            ...psbtOutpoints(sdk, record.psbtHex),
            ...psbtOutpoints(sdk, record.commitPsbtHex),
        ].map((coin) => ({ txid: lower(coin.txid), vout: Number(coin.vout), sent: true }));
        return [...new Map(coins
            .filter((coin) => !commit || coin.txid !== commit)
            .map((coin) => [`${coin.txid}:${coin.vout}`, coin])).values()];
    }

    /**
     * The coins sent transactions hold on a chain. `exceptTxid` names signed bytes
     * that are being sent: their own record holds nothing against them, and neither
     * does a record older than the hold, so a replacement signed elsewhere can go out.
     *
     * @param {string} chainId
     * @param {string} [exceptTxid]
     * @returns {Promise<Array<{ txid: string, vout: number, sent: true }>>}
     */
    return async function sentOutpoints(chainId, exceptTxid = '') {
        const except = lower(exceptTxid);
        const at = now();
        const sent = (await sentRecords(chainId))
            .filter((record) => record.chainConfirmed !== true)
            .map((record) => ({
                record,
                // Measured both ways, so a clock that was wrong cannot hold a coin for longer.
                age: Math.abs(at - Date.parse(record.broadcastAt ?? record.createdAt)),
                txids: [...new Set([txidOfRaw(record.txHex), record.txid, record.commitTxid].map(lower))].filter(Boolean),
            }))
            .filter(({ age, txids }) => age <= SENT_MAX_AGE_MS && !(except && txids.includes(except)))
            .sort((a, b) => a.age - b.age)
            .slice(0, SENT_MAX_RECORDS);
        const recent = sent.filter(({ age }) => age <= OWN_SPEND_HOLD_MS);
        const older = except ? [] : sent.slice(recent.length, recent.length + SENT_MAX_LOOKUPS);
        const known = await Promise.all(older.map(async ({ txids }) => (
            (await Promise.all(txids.map((txid) => onNetwork(chainId, txid)))).includes(true)
        )));
        return [...recent, ...older.filter((_, i) => known[i])].flatMap(({ record }) => coinsOf(chainId, record));
    };
}
