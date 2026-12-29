// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The unsigned PSBT behind a signedTxFor() transaction, for a fake encoder
// whose reveal must match the bytes its fake signer returns: the atomic lane
// reads the reveal's fee from the PSBT and its size from the signed bytes.

import { networks, Psbt, Transaction } from 'bitcoinjs-lib';

/** @param {{ txHex: string, prevouts: Array<{ scriptPubKeyHex: string, value: number }> }} signed */
export function psbtForSignedTx(signed) {
    const tx = Transaction.fromHex(signed.txHex);
    const psbt = new Psbt({ network: networks.regtest });
    psbt.setVersion(tx.version);
    tx.ins.forEach((input, index) => psbt.addInput({
        hash: Buffer.from(input.hash),
        index: input.index,
        sequence: input.sequence,
        witnessUtxo: {
            script: Buffer.from(signed.prevouts[index].scriptPubKeyHex, 'hex'),
            value: signed.prevouts[index].value,
        },
    }));
    tx.outs.forEach((output) => psbt.addOutput({ script: output.script, value: output.value }));
    return psbt.toHex();
}
