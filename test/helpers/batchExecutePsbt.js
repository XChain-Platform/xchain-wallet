// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Build real PSBTs that carry an action string on each carrier the encoder uses.

import { createCipheriv } from 'node:crypto';
import { createRequire } from 'node:module';
import { Psbt, opcodes, payments, script as bscript } from 'bitcoinjs-lib';

const { XChainSDK } = createRequire(import.meta.url)('xchain-sdk');

const TXID = '11'.repeat(32);
const MAGIC = Buffer.from('XCHN');

/** The real SDK for a chain, with its fee quote replaced and no published fee schedule. */
export function sdkWithQuote(chainId, quoteNativeFee) {
    const sdk = new XChainSDK({ network: chainId, preflight: false });
    sdk.quoteNativeFee = quoteNativeFee;
    sdk.getFeeSchedule = async () => null;
    return sdk;
}

function payloadOf(action) {
    return bscript.compile([Buffer.from(action, 'utf8')]);
}

function chunkScript(action) {
    return bscript.compile([
        payloadOf(action), opcodes.OP_DROP, opcodes.OP_DUP, opcodes.OP_HASH160, Buffer.alloc(20, 3),
        opcodes.OP_EQUALVERIFY, opcodes.OP_CHECKSIG,
    ]);
}

function leafScript(action) {
    return bscript.compile([
        opcodes.OP_0, opcodes.OP_IF, MAGIC, Buffer.from([0]),
        payloadOf(action), opcodes.OP_ENDIF, Buffer.alloc(32, 7), opcodes.OP_CHECKSIG,
    ]);
}

/**
 * @param {{ sdk: any, action: string, payTo?: string, carrier?: 'OP_RETURN' | 'P2SH' | 'P2WSH' | 'TAPROOT' }} opts
 *   payTo adds an output to that address, as a native-coin fee does
 * @returns {{ psbtHex: string, source: string }}
 */
export function psbtCarrying({ sdk, action, payTo, carrier = 'OP_RETURN' }) {
    const network = sdk.wallet.getBitcoinNetwork();
    const own = payments.p2pkh({ hash: Buffer.alloc(20, 9), network });
    const psbt = new Psbt({ network });
    psbt.setVersion(2);
    const input = { hash: TXID, index: 0, witnessUtxo: { script: own.output, value: 50_000_000 } };
    if (carrier === 'P2SH') {
        const redeem = { output: chunkScript(action), network };
        input.witnessUtxo.script = payments.p2sh({ redeem, network }).output;
        input.redeemScript = redeem.output;
    } else if (carrier === 'P2WSH') {
        const redeem = { output: chunkScript(action), network };
        input.witnessUtxo.script = payments.p2wsh({ redeem, network }).output;
        input.witnessScript = redeem.output;
    } else if (carrier === 'TAPROOT') {
        input.witnessUtxo.script = Buffer.concat([Buffer.from([0x51, 0x20]), Buffer.alloc(32, 5)]);
        input.tapLeafScript = [{
            leafVersion: 0xc0,
            script: leafScript(action),
            controlBlock: Buffer.concat([Buffer.from([0xc0]), Buffer.alloc(32, 7)]),
        }];
    }
    psbt.addInput(input);
    if (carrier === 'OP_RETURN') {
        const cipher = createCipheriv('aes-128-ctr', TXID.slice(0, 16), TXID.slice(16, 32));
        const data = Buffer.concat([cipher.update(Buffer.concat([MAGIC, payloadOf(action)])), cipher.final()]);
        psbt.addOutput({ script: payments.embed({ data: [data] }).output, value: 0 });
    }
    if (payTo) psbt.addOutput({ address: payTo, value: 1_000_000 });
    psbt.addOutput({ address: own.address, value: 40_000_000 });
    return { psbtHex: psbt.toHex(), source: own.address };
}
