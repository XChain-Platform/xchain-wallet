// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The coins that multisig signing sessions use. The stored sessions are the
// record, so nothing else has to be kept: an open session uses its coin until it
// is cancelled, sent or left alone for SESSION_HOLD_MS, and a sent one uses it
// for SENT_HOLD_MS and then until the network says it does not have the payment.

import { parseRawTx } from '../signers/verifySignedTx.js';
import { mayBeOnNetwork } from './landedLookup.js';
import { decodeMultisigSpend } from './multisigSpend.js';

export const SENT_HOLD_MS = 30 * 60 * 1000;
export const SESSION_HOLD_MS = 14 * 24 * 60 * 60 * 1000;

export const coinKey = (coin) => `${String(coin?.txid ?? '').toLowerCase()}:${Number(coin?.vout)}`;

/** The coins one session spends; none for a session whose transaction cannot be read. */
function sessionCoins(session) {
    try {
        if (session.finalizedTxHex) {
            return parseRawTx(session.finalizedTxHex).inputs
                .map((input) => ({ txid: input.prevTxHash, vout: input.prevTxIndex }));
        }
        const { txid, vout } = decodeMultisigSpend(session.psbtHex).input;
        return [{ txid, vout }];
    } catch {
        return [];
    }
}

/**
 * The coins among `coins` that a session of any wallet in the vault uses.
 *
 * @param {object} args
 * @param {any} args.vault
 * @param {any} args.sdk
 * @param {string} args.chainId
 * @param {Array<{ txid: string, vout: number }>} args.coins
 * @param {number} [args.now]
 * @returns {Promise<Array<{ txid: string, vout: number, sessionId: string, sent: boolean, sentTxid: string }>>}
 */
export async function coinsInMultisigSessions({ vault, sdk, chainId, coins, now = Date.now() }) {
    const wanted = new Set(coins.map(coinKey));
    const sessions = (await vault.multisigSigningSessions.list())
        .filter((session) => session.chainId === chainId && session.status !== 'cancelled');
    const used = await Promise.all(sessions.map(async (session) => {
        // Measured both ways, so a clock that was wrong cannot hold a coin for longer.
        const age = Math.abs(now - Date.parse(session.updatedAt));
        const mine = age <= SESSION_HOLD_MS
            ? sessionCoins(session).filter((coin) => wanted.has(coinKey(coin)))
            : [];
        if (mine.length === 0) return [];
        const sent = session.status === 'broadcast';
        if (sent && age > SENT_HOLD_MS && !await mayBeOnNetwork({ sdk, txid: session.txid })) return [];
        return mine.map((coin) => ({
            ...coin, sessionId: session.id, sent, sentTxid: sent ? String(session.txid).toLowerCase() : '',
        }));
    }));
    return used.flat();
}
