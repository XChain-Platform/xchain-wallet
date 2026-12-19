// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import bitcoin from 'bitcoinjs-lib';
import { decodeWatcherBundle } from '../../../packages/core/src/flows/watcherPsbtBundle.js';

function unsignedTransaction(psbtHex) {
    const psbt = bitcoin.Psbt.fromHex(psbtHex);
    return bitcoin.Transaction.fromBuffer(psbt.data.globalMap.unsignedTx.toBuffer());
}

function spentTxid(input) {
    return Buffer.from(input.hash).reverse().toString('hex');
}

/**
 * Decodes an exported watcher bundle and reads both unsigned transactions out
 * of their PSBTs, so a spec can check the reveal spends the commit it ships with.
 *
 * @param {string} text  the exported bundle file or copied bundle text
 */
export function readWatcherBundle(text) {
    const bundle = decodeWatcherBundle(text);
    const commit = unsignedTransaction(bundle.commitPsbtHex);
    const reveal = unsignedTransaction(bundle.revealPsbtHex);
    return {
        bundle,
        commitHex: commit.toBuffer().toString('hex'),
        commitTxid: commit.getId(),
        revealHex: reveal.toBuffer().toString('hex'),
        revealTxid: reveal.getId(),
        revealSpends: reveal.ins.map(spentTxid),
    };
}

/** Formats satoshis the way the bundle fee rows print them, without the ticker. */
export function satsAsCoin(sats, decimals = 8) {
    const units = BigInt(sats);
    const scale = 10n ** BigInt(decimals);
    return `${units / scale}.${String(units % scale).padStart(decimals, '0')}`;
}
