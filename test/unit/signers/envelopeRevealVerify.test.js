// @vitest-environment node

// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The queued broadcast check on a Taproot envelope reveal signed by the SDK's
// own signer: it verifies the real `<signature> <leaf> <control block>` spend,
// and refuses every spend that is not exactly that, and every such spend for a
// caller that does not ask for it.

import { describe, it, expect } from 'vitest';
import { opcodes, script as bscript, Transaction } from 'bitcoinjs-lib';
import {
    assertBroadcastSignaturesVerify,
    assertTxSignaturesVerify,
    prevoutsFromTracker,
} from '../../../packages/core/src/signers/verifyTxSignatures.js';
import { readEnvelopeSpend } from '../../../packages/core/src/signers/verifyEnvelopeReveal.js';
import { SIGNATURE_MISMATCH_MESSAGE } from '../../../packages/core/src/signers/verifyInputSignatures.js';
import { TEST_KEYS } from '../../helpers/hwSignedReply.js';
import {
    coinsOf, envelopeScriptFor, keyOf, networkOf, signedEnvelopePair, taprootOutput, withWitness,
} from '../../helpers/envelopeReveal.js';

const PAYLOAD = Buffer.from('SEND|0|PEPE|1|bcrt1qdestination', 'utf8');

/** Verify through the tracker, the route a queued entry takes. */
async function verifyQueued(txHex, prevouts, network, flag = { envelopeReveal: true }) {
    const coins = coinsOf(prevouts, network);
    const sdk = { wallet: { getBitcoinNetwork: () => network }, encoder: { getUTXOs: coins.getUTXOs } };
    await assertBroadcastSignaturesVerify({ sdk, txHex, signerId: 'queue', ...flag });
    return coins;
}

const refused = (txHex, prevouts, network) => expect(verifyQueued(txHex, prevouts, network)).rejects.toThrow(SIGNATURE_MISMATCH_MESSAGE);
const explicit = (txHex, prevouts) => () => assertTxSignaturesVerify({ txHex, prevouts, signerId: 't', envelopeReveal: true });

/** `hex` with one bit flipped in the byte at `at`, counted from the end when negative. */
function flip(hex, at) {
    const bytes = Buffer.from(hex, 'hex');
    bytes[at < 0 ? bytes.length + at : at] ^= 1;
    return bytes.toString('hex');
}

describe.each(['bitcoin', 'litecoin'])('a %s Taproot envelope reveal signed by the SDK', (coin) => {
    it.each([
        ['one direct push', PAYLOAD],
        ['one OP_PUSHDATA1 push', Buffer.alloc(200, 7)],
        ['one full push', Buffer.alloc(520, 7)],
        ['many pushes', Buffer.alloc(70_000, 7)],
    ])('verifies against the coin the tracker reports: %s', async (_name, payload) => {
        const { reveal, network } = signedEnvelopePair({ coin, payload });
        const coins = await verifyQueued(reveal.txHex, reveal.prevouts, network);
        expect(coins.reads).toHaveLength(1);
        expect(coins.reads[0]).toMatch(coin === 'bitcoin' ? /^bcrt1p/ : /^rltc1p/);
        expect(explicit(reveal.txHex, reveal.prevouts)).not.toThrow();
    });

    it('verifies for either parity of the output key', async () => {
        const parities = new Set();
        for (let n = 1; n <= 12; n += 1) {
            const { reveal, network } = signedEnvelopePair({ coin, payload: Buffer.alloc(100, n) });
            await verifyQueued(reveal.txHex, reveal.prevouts, network);
            parities.add(Transaction.fromHex(reveal.txHex).ins[0].witness[2][0]);
        }
        expect(parities).toEqual(new Set([0xc0, 0xc1]));
    });

    it.each([
        ['the first signature byte', 0, 0],
        ['the last signature byte', 0, -1],
        ['the envelope marker', 1, 4],
        ['the format byte', 1, 8],
        ['a payload byte', 1, 20],
        ['the leaf key', 1, -10],
        ['the last opcode', 1, -1],
        ['the control block parity', 2, 0],
        ['the control block key', 2, 5],
    ])('refuses a changed byte in %s', async (_name, item, at) => {
        const { reveal, network } = signedEnvelopePair({ coin, payload: PAYLOAD });
        const bad = withWitness(reveal.txHex, (w) => w.map((hex, i) => (i === item ? flip(hex, at) : hex)));
        await refused(bad, reveal.prevouts, network);
        expect(explicit(bad, reveal.prevouts)).toThrow(SIGNATURE_MISMATCH_MESSAGE);
    });

    it.each([
        ['output amount', (tx) => { tx.outs[0].value += 1; }],
        ['output script', (tx) => { tx.outs[0].script = Buffer.from(flip(tx.outs[0].script.toString('hex'), 5), 'hex'); }],
        ['output count', (tx) => { tx.addOutput(tx.outs[0].script, 1); }],
        ['sequence', (tx) => { tx.ins[0].sequence -= 1; }],
        ['locktime', (tx) => { tx.locktime = 1; }],
        ['version', (tx) => { tx.version = 1; }],
    ])('refuses a changed %s', async (_name, change) => {
        const { reveal, network } = signedEnvelopePair({ coin });
        const tx = Transaction.fromHex(reveal.txHex);
        change(tx);
        await refused(tx.toHex(), reveal.prevouts, network);
        expect(explicit(tx.toHex(), reveal.prevouts)).toThrow(SIGNATURE_MISMATCH_MESSAGE);
    });

    it('refuses a coin of another amount, script or outpoint', async () => {
        const { reveal, network } = signedEnvelopePair({ coin });
        const other = signedEnvelopePair({ coin, payload: PAYLOAD }).reveal.prevouts[0];
        const [spent] = reveal.prevouts;
        await refused(reveal.txHex, [{ ...spent, value: spent.value + 1 }], network);
        expect(explicit(reveal.txHex, [{ ...spent, scriptPubKeyHex: other.scriptPubKeyHex }])).toThrow(SIGNATURE_MISMATCH_MESSAGE);
        await refused(reveal.txHex, [other], network);
        await expect(verifyQueued(reveal.txHex, [], network)).rejects.toMatchObject({ reason: 'PREVOUT_NOT_UNSPENT' });
    });
});

describe('a Taproot spend that is not exactly an envelope reveal', () => {
    const { reveal, network } = signedEnvelopePair({ payload: PAYLOAD });

    it.each([
        ['an annex', (w) => [...w, '50']],
        ['an extra item', (w) => [w[0], w[0], w[1], w[2]]],
        ['no signature', (w) => ['', w[1], w[2]]],
        ['a signature with a sighash byte', (w) => [`${w[0]}01`, w[1], w[2]]],
        ['a control block with a merkle path', (w) => [w[0], w[1], `${w[2]}${'11'.repeat(32)}`]],
        ['a signature alone', (w) => [w[0]]],
    ])('is refused with %s', async (_name, mutate) => {
        const bad = withWitness(reveal.txHex, mutate);
        await refused(bad, reveal.prevouts, network);
        expect(explicit(bad, reveal.prevouts)).toThrow(SIGNATURE_MISMATCH_MESSAGE);
    });

    const { OP_0, OP_IF, OP_ENDIF, OP_CHECKSIG, OP_NOP } = opcodes;
    const own = keyOf();
    const envelope = envelopeScriptFor(PAYLOAD);
    const HEAD = [OP_0, OP_IF, Buffer.from('XCHN'), Buffer.from([0])];
    const keyLeaf = bscript.compile([own, OP_CHECKSIG]);
    it.each([
        ['a bare key leaf', { script: keyLeaf }],
        ['an envelope with no payload', { script: bscript.compile([...HEAD, OP_ENDIF, own, OP_CHECKSIG]) }],
        ['another marker', { script: bscript.compile([OP_0, OP_IF, Buffer.from('XCHM'), Buffer.from([0]), PAYLOAD, OP_ENDIF, own, OP_CHECKSIG]) }],
        ['an opcode among its payload', { script: bscript.compile([...HEAD, PAYLOAD, OP_NOP, OP_ENDIF, own, OP_CHECKSIG]) }],
        ['an opcode before its key', { script: bscript.compile([...HEAD, PAYLOAD, OP_ENDIF, OP_NOP, own, OP_CHECKSIG]) }],
        ['an internal key that is not the leaf key', { script: envelope, internal: keyOf(TEST_KEYS[1]) }],
        ['a second leaf in its tree', { script: envelope, scriptTree: [{ output: envelope }, { output: keyLeaf }] }],
    ])('is refused though validly signed: %s', async (_name, { script, ...rest }) => {
        const pair = signedEnvelopePair({ leaf: (net) => taprootOutput(script, { ...rest, network: net }) });
        await refused(pair.reveal.txHex, pair.reveal.prevouts, pair.network);
        expect(explicit(pair.reveal.txHex, pair.reveal.prevouts)).toThrow(SIGNATURE_MISMATCH_MESSAGE);
    });

    it('is refused though validly signed: a leaf that is not the one the spent output holds', async () => {
        const pair = signedEnvelopePair({ leaf: (net) => ({
            ...taprootOutput(envelope, { network: net }),
            output: taprootOutput(envelopeScriptFor(Buffer.from('another payload')), { network: net }).output,
        }) });
        await expect(verifyQueued(pair.reveal.txHex, pair.reveal.prevouts, pair.network)).rejects.toMatchObject({ reason: 'PREVOUT_NOT_UNSPENT' });
        expect(explicit(pair.reveal.txHex, pair.reveal.prevouts)).toThrow(SIGNATURE_MISMATCH_MESSAGE);
    });

    it('is refused on a network with no segwit addresses', async () => {
        await expect(prevoutsFromTracker({
            txHex: reveal.txHex, getUtxos: async () => ({ utxos: [] }), network: { ...networkOf('dogecoin'), bech32: undefined }, signerId: 'q', envelopeReveal: true,
        })).rejects.toMatchObject({ message: SIGNATURE_MISMATCH_MESSAGE, detail: expect.stringContaining('names no address') });
    });
});

describe('a caller that does not ask for envelope reveals', () => {
    it('has them refused by each of the three checks', async () => {
        const { reveal, network } = signedEnvelopePair();
        const getUtxos = coinsOf(reveal.prevouts, network).getUTXOs;
        await expect(verifyQueued(reveal.txHex, reveal.prevouts, network, {})).rejects.toThrow(SIGNATURE_MISMATCH_MESSAGE);
        await expect(prevoutsFromTracker({ txHex: reveal.txHex, getUtxos, network, signerId: 't' })).rejects.toThrow(SIGNATURE_MISMATCH_MESSAGE);
        expect(() => assertTxSignaturesVerify({ txHex: reveal.txHex, prevouts: reveal.prevouts, signerId: 't' })).toThrow(SIGNATURE_MISMATCH_MESSAGE);
    });
});

describe('readEnvelopeSpend', () => {
    const witness = Transaction.fromHex(signedEnvelopePair({ payload: PAYLOAD }).reveal.txHex).ins[0].witness.map((w) => w.toString('hex'));
    const leaf = (payloadHex) => `0063045843484e0100${payloadHex}6820${keyOf().toString('hex')}ac`;

    it('reads no spend beside a scriptSig', () => {
        expect(readEnvelopeSpend('', witness)).toMatchObject({ leafKey: keyOf().toString('hex') });
        expect(readEnvelopeSpend('00', witness)).toBeNull();
    });

    it.each([
        ['an empty push', '00'],
        ['an empty OP_PUSHDATA1 push', '4c00'],
        ['a push over 520 bytes', `4d0902${'11'.repeat(521)}`],
        ['a push past its end', '4c05aa'],
        ['a small-number opcode', '51'],
    ])('reads no spend from a payload with %s', (_name, payloadHex) => {
        expect(readEnvelopeSpend('', [witness[0], leaf(payloadHex), witness[2]])).toBeNull();
    });
});
