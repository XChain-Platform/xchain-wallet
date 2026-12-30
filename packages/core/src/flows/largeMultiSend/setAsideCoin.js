// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { checkInputLiveness } from '../inputLiveness.js';

/**
 * Read whether the coin set aside for an unsent batch is still there.
 *
 * The coin list leaves out a coin that any transaction spends, so an unlisted coin
 * is `taken` only when the transaction that set it aside is in a block and the
 * batch's own transaction is not on the network. While that transaction waits for
 * a block the list may simply be behind, which reads `unlisted`. Anything that
 * could not be read is `unknown`, never taken.
 *
 * @param {object} args
 * @param {object} args.batch
 * @param {string} args.address  the job's source address
 * @param {(address: string) => Promise<object[]|null>} args.utxos
 * @param {(txid: string) => Promise<'mempool'|'chain'|'absent'|null>} args.presence
 * @returns {Promise<'free'|'taken'|'unlisted'|'unknown'>}
 */
export async function setAsideCoinState({ batch, address, utxos, presence }) {
    const point = batch?.fundingOutpoint;
    if (!point || typeof point.txid !== 'string' || !Number.isInteger(point.vout)) return 'unknown';
    const owner = point.address ?? address;
    const listed = await utxos(owner);
    if (!listed) return 'unknown';
    const { verdict } = checkInputLiveness({
        inputs: [{ prevTxHash: point.txid, prevTxIndex: point.vout, address: owner }],
        utxosByAddress: { [owner]: listed },
    });
    if (verdict !== 'spent') return verdict === 'live' ? 'free' : 'unknown';
    // The first transaction of a batch is the one that spends its coin.
    const own = batch.commitTxid ?? batch.txids?.[0] ?? batch.txid;
    if (own && await presence(own) !== 'absent') return 'unknown';
    const funding = await presence(point.txid);
    if (funding === 'chain') return 'taken';
    return funding === 'mempool' ? 'unlisted' : 'unknown';
}
