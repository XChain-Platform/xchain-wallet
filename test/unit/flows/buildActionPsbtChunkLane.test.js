// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The watcher / air-gapped lane handed out a HALF transaction for any
// action the encoder chunked, with no warning.
//
// `buildActionPsbt` is the whole watcher lane - all three of its callers are
// encode-only (`action.psbt`, buildCoinpayPsbtRequest, buildGatedPublishPsbtRequest)
// - and it produces exactly ONE psbt. A P2SH/P2WSH encoding needs two: the
// commit, which carries no action at all, and the REVEAL that spends its script
// output and is the transaction the indexer reads. `spendP2sh` has exactly one
// call site in the wallet (`submitWithSigner`), which this lane never reaches,
// so the hex it exported could not be completed by anything.
//
// AND IT COSTS COIN TO FIND OUT. The encoder folds the payload's value and
// EVERY custom output's value - the native protocol fee, a Mode B dispenser's
// oracle usage fee, an ADS donation - into the script output, so
// broadcasting the commit alone spends real money into a script only the
// missing reveal can open, and records no action. Measured on Litecoin regtest
// 2026-07-31: a Mode B dispenser is 90 action bytes, past the 80-byte OP_RETURN
// limit, so it takes this lane every time, and its commit carried 0.05005464
// LTC. A gated FILE publish - which has its own watcher entry point - is the
// case most likely to chunk of all.
//
// `DeployContractForm` already reaches this verdict for the chunked-deploy lane
// and says so in words; the refusal now lives in the one place every
// watcher-composed action passes through, so no form has to know.

import { describe, it, expect, vi } from 'vitest';
import { Psbt, Transaction } from 'bitcoinjs-lib';
import { buildActionPsbt, WatcherChunkLaneError } from '../../../packages/core/src/flows/buildActionPsbt.js';
import { humanizeError } from '../../../packages/core/src/shared/utils/humanizeError.js';
import { submitFailureMessage, isWatcherChunkLane } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';
import {
    HardwareChunkLaneError,
    EnvelopeConfirmLaneError,
    assertCompleteEnvelope,
} from '../../../packages/core/src/sdk/submitWithSigner.js';

const SOURCE = {
    address: 'rltc1qexampleexampleexampleexampleexampleex',
    publicKey: '03c015d1857ef0227b38b31b0e33157382222da9a45e6e3f558994d7ea7250450f',
    derivationPath: "m/84'/2'/0'/0/0",
};

function commitPsbt() {
    const psbt = new Psbt();
    psbt.addInput({
        hash: '11'.repeat(32),
        index: 0,
        witnessUtxo: { script: Buffer.from(`0014${'22'.repeat(20)}`, 'hex'), value: 100_000 },
    });
    psbt.addOutput({ script: Buffer.from(`0014${'33'.repeat(20)}`, 'hex'), value: 90_000 });
    return psbt.toHex();
}

function commitIdentity(psbtHex) {
    const psbt = Psbt.fromHex(psbtHex);
    const tx = Transaction.fromBuffer(psbt.data.globalMap.unsignedTx.toBuffer());
    return { txid: tx.getId(), txHex: tx.toHex() };
}

function harness(encoding) {
    const psbt = commitPsbt();
    const identity = commitIdentity(psbt);
    const legType = encoding.toUpperCase() === 'P2WSH' ? 'p2wsh' : 'p2sh';
    const revealPsbt = '70736274ff0101';
    const sdk = {
        actions: {
            createAction: vi.fn(() => ({
                actionString: 'DISPENSER|0|LTC|XCHAIN|5||100|LTC||0||USD||rltc1qoracle|||',
                action: 'DISPENSER',
                version: 0,
            })),
        },
        encoder: {
            createTx: vi.fn(async () => ({
                psbt,
                encoding,
                ...(encoding.toUpperCase() === 'TAPROOT'
                    ? { revealPsbt, envelope: { commitTxid: identity.txid } }
                    : {}),
            })),
            spendP2sh: vi.fn(async () => ({ psbt: revealPsbt, encoding })),
        },
        wallet: {
            decomposePsbt: vi.fn((hex) => hex === psbt
                ? {
                    inputs: [{ value: 10_010_000 }],
                    outputs: [{ scriptType: legType, value: 10_000_000 }],
                }
                : {
                    inputs: [{
                        prevTxHash: identity.txid,
                        prevTxIndex: 0,
                        scriptType: legType,
                        ...(legType === 'p2sh' ? { redeemScriptHex: '51' } : { witnessScriptHex: '51' }),
                        value: 10_000_000,
                    }],
                    outputs: [
                        { address: SOURCE.address, value: 1, scriptPubKeyHex: `0014${'33'.repeat(20)}` },
                        { address: 'rltc1qoracle', value: 5_000_000, scriptPubKeyHex: `0014${'44'.repeat(20)}` },
                    ],
                }),
        },
        explorer: {
            getOracleFeeQuote: vi.fn(async () => ({
                valid: true, oracleAddress: 'rltc1qoracle', requiredFeeSats: 5000000, belowDust: false,
            })),
        },
    };
    return sdk;
}

function build(encoding, prepare = () => {}) {
    const sdk = harness(encoding);
    prepare(sdk);
    return buildActionPsbt({
        sdkRegistry: { get: () => sdk },
        chainRegistry: { get: () => ({ coin: 'LTC', networkKind: 'regtest' }) },
        chainId: 'litecoin-regtest',
        from: SOURCE,
        actionData: {
            action: 'DISPENSER',
            params: {
                VERSION: '0', GIVE_COIN: 'LTC', GIVE_TICK: 'XCHAIN', GIVE_AMOUNT: '5',
                GIVE_ESCROW: '100', GET_COIN: 'LTC', GET_AMOUNT: '0',
                FIAT_CODE: 'USD', ORACLE_ADDRESS: 'rltc1qoracle',
            },
        },
    });
}

describe('the watcher lane exports both transactions', () => {

    it('returns a versioned P2SH bundle', async () => {
        const result = await build('P2SH');
        expect(result.bundle).toMatchObject({ version: 1, carrier: 'P2SH' });
        expect(result.bundle).toMatchObject({
            commitFeeSats: 10_000,
            revealFeeSats: 4_999_999,
            carrierOutputSats: '10000000',
        });
        expect(result.commitPsbtHex).toBe(result.psbtHex);
        expect(result.revealPsbtHex).toBe('70736274ff0101');
    });

    it('returns a versioned P2WSH bundle', async () => {
        const result = await build('P2WSH');
        expect(result.bundle).toMatchObject({ version: 1, carrier: 'P2WSH' });
    });

    it('returns the encoder-built TAPROOT pair', async () => {
        const result = await build('TAPROOT');
        expect(result.bundle).toMatchObject({ version: 1, carrier: 'TAPROOT' });
        expect(result.revealPsbtHex).toBe('70736274ff0101');
    });

    it('leaves the single-transaction lane alone', async () => {
        // The control, and the reason this is a refusal rather than a blanket
        // block on the lane: an OP_RETURN action is complete in one transaction,
        // which is exactly what a watcher wallet can export and a signer can
        // sign. Most watcher-composed actions are this.
        const out = await build('OP_RETURN');
        expect(out.psbtHex).toBe(commitPsbt());
        expect(out.encoding).toBe('OP_RETURN');
        expect(out.bundle).toBeUndefined();
    });

    it('normalizes the encoder\'s carrier spelling', async () => {
        const result = await build('p2sh');
        expect(result.bundle.carrier).toBe('P2SH');
    });

    it.each(['P2SH', 'P2WSH'])('refuses a %s commit whose encoder cannot build the reveal', async (encoding) => {
        const built = build(encoding, (sdk) => { delete sdk.encoder.spendP2sh; });
        await expect(built).rejects.toBeInstanceOf(WatcherChunkLaneError);
        await expect(built).rejects.toThrow(/wallet holding the key/);
    });
});

// A refusal is only as good as the sentence that reaches the screen, and this
// one had to be rescued from the layer above it. `submitFailureMessage`'s tail
// prefers each form's `fallback` over the raw message, so without a branch of
// its own this error arrives as "Dispenser creation failed." - which reads as a
// transient failure and invites the retry that spends the coin again. Same
// shape as D-121, one layer further out.
describe('the refusal survives the trip to the form', () => {

    it('reaches the user whole, instead of being replaced by the form\'s fallback', () => {
        const err = new WatcherChunkLaneError({ action: 'DISPENSER', encoding: 'P2SH' });
        const copy = submitFailureMessage(err, {
            coinTicker: 'LTC', mandatory: true, fallback: 'Dispenser creation failed.',
        });
        expect(copy).not.toBe('Dispenser creation failed.');
        expect(copy).toMatch(/wallet holding the key/i);
    });

    it('is recognised across the messaging boundary, where the class is gone', () => {
        // The popup receives `{ name, message }` only (MessageHost.serializeError),
        // so an `instanceof` check would match in the tests and never in the
        // extension. This is the shape that actually arrives there.
        const wire = {
            name: 'WatcherChunkLaneError',
            message: new WatcherChunkLaneError({ action: 'FILE', encoding: 'P2WSH' }).message,
        };
        expect(submitFailureMessage(wire, { fallback: 'Publish failed.' }))
            .toMatch(/wallet holding the key/i);
    });

    it('is recognised from the message alone, if even the name is lost', () => {
        const wire = {
            message: new WatcherChunkLaneError({ action: 'FILE', encoding: 'P2SH' }).message,
        };
        expect(submitFailureMessage(wire, { fallback: 'Publish failed.' }))
            .toMatch(/wallet holding the key/i);
    });

    // Found while driving the refusal in a browser (Session 37), and it makes
    // this branch load-bearing on a whole family of forms rather than merely
    // tidier. The six forms behind `useActionForm` (Mint, Destroy, Sweep,
    // CreateOrder, Callback, Sleep) do not pass a plain fallback string: they
    // pass `humanizeError(err, <verb>).message`, which classifies by KEYWORD -
    // and this error's wording once said "the network carries it as a P2SH
    // pair". So it matched `network` and came out as a CONNECTIVITY failure,
    // telling the user to check their connection and try again: the one
    // instruction that spends the coin a second time. Without the branch above,
    // the more carefully this sentence was written the worse it read.
    it('is not reclassified as a connection failure by the forms that humanize', () => {
        // THE TRAP, pinned on a bare copy of the same sentence: with the marker
        // lost, the keyword chain must still not read a connectivity failure
        // out of the explanation itself.
        const bare = new Error(new WatcherChunkLaneError({ action: 'MINT', encoding: 'P2SH' }).message);
        expect(humanizeError(bare, 'mint').cause).not.toBe('network');
        expect(humanizeError(bare, 'mint').message).not.toMatch(/check your connection/i);

        // The real error carries D-160's `userFacing` marker, so it is exempt
        // from that chain, and `submitFailureMessage` returns it whole either
        // way. Both belts are asserted because the six forms behind
        // `useActionForm` build their `fallback` by calling humanizeError FIRST.
        const err = new WatcherChunkLaneError({ action: 'MINT', encoding: 'P2SH' });
        const humanized = humanizeError(err, 'mint');
        expect(humanized.cause).toBe('unknown');
        expect(humanized.message).not.toMatch(/check your connection/i);

        const copy = submitFailureMessage(err, { fallback: humanized.message });
        expect(copy).not.toMatch(/check your connection/i);
        expect(copy).toMatch(/wallet holding the key/i);
    });

    it('does not claim unrelated failures', () => {
        // The classifier keys on a distinctive phrase; a generic build failure
        // must still get its form's fallback.
        expect(submitFailureMessage(new Error('boom'), { fallback: 'Dispenser creation failed.' }))
            .toBe('Dispenser creation failed.');
    });
});

// The refusal is shown word for word, so it has to read as plain language:
// the action by its display label, no script-type token, and a device name
// spelled the way the device is sold.
describe('the refusal names things the way the wallet does', () => {
    const TOKENS = /DISPENSER|DEPLOY|P2SH|P2WSH|TAPROOT/;

    it('names the action by its display label and the encoding not at all', () => {
        const dispenser = new WatcherChunkLaneError({ action: 'DISPENSER', encoding: 'P2SH' });
        expect(dispenser.message).toMatch(/^This Dispenser action is too large for one transaction/);
        expect(dispenser.message).not.toMatch(TOKENS);
        const deploy = new WatcherChunkLaneError({ action: 'DEPLOY', encoding: 'P2WSH' });
        expect(deploy.message).toMatch(/^This Publish contract action is too large/);
        expect(deploy.message).not.toMatch(TOKENS);
        expect(deploy.action).toBe('DEPLOY');
        expect(deploy.encoding).toBe('P2WSH');
    });

    it('reads "This action" when the action name is missing', () => {
        let thrown = null;
        try { assertCompleteEnvelope({ encoding: 'TAPROOT' }, undefined); } catch (e) { thrown = e; }
        expect(thrown).toBeInstanceOf(EnvelopeConfirmLaneError);
        expect(thrown.message).toMatch(/^This action is too large for one transaction/);
        expect(thrown.message).not.toMatch(TOKENS);
    });

    it('is recognised from the message alone for every chunk-lane refusal', () => {
        const errs = [
            new HardwareChunkLaneError({ action: 'FILE', encoding: 'P2SH', signerKind: 'ledger' }),
            new EnvelopeConfirmLaneError({ action: 'FILE', encoding: 'TAPROOT', commitMismatch: true }),
        ];
        for (const err of errs) {
            expect(err.message).not.toMatch(TOKENS);
            expect(isWatcherChunkLane({ message: err.message })).toBe(true);
        }
    });

    it('keeps a bare copy out of the connection-failure class', () => {
        const bare = new Error(new HardwareChunkLaneError({ action: 'FILE', encoding: 'P2SH' }).message);
        expect(humanizeError(bare, 'publish').cause).not.toBe('network');
    });
});
