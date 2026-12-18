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

// Exercise Taproot rest-field actions that the pinned SDK decoder refuses.
// Accept matching bytes and keep refusing any substituted action.

import { createRequire } from 'node:module';
import zlib from 'node:zlib';
import { describe, it, expect, vi } from 'vitest';
import bitcoin from 'bitcoinjs-lib';
import {
    checkEnvelopeReveal,
    envelopeRevealRefusalMessage,
} from '../../../packages/core/src/flows/envelopeRevealCheck.js';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import { assertBuiltActionMatchesIntent } from '../../../packages/core/src/flows/verifyBuiltAction.js';
import { TamperDetectedError } from '../../../packages/core/src/flows/confirmChecks.js';
import { submitFailureMessage } from '../../../packages/core/src/shared/utils/submitFailureMessage.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const sdk = new XChainSDK({ network: 'bitcoin-regtest', preflight: false });

const NETWORK = 'bitcoin-regtest';
const regtest = bitcoin.networks.regtest;
const recipient = (i) => bitcoin.payments.p2wpkh({
    hash: Buffer.from(String(i + 1).padStart(40, '0'), 'hex'), network: regtest,
}).address;
const ITEMS = Array.from({ length: 200 }, (_, i) => recipient(i));
const listAction = (items) => sdk.actions.createAction({
    action: 'LIST', params: { VERSION: '0', TYPE: '2', ITEM: items },
}).actionString;
const ACTION = listAction(ITEMS);

const HONEST = 'This wallet cannot yet verify actions of this size. Split it into smaller actions.';
const MISMATCH = 'The action encoded in the transaction does not match what you approved.';

const SOURCE = recipient(9999);
const COMMIT_SCRIPT = `5120${'ee'.repeat(32)}`;
const ENVELOPE = Object.freeze({
    commitTxid: 'aa'.repeat(32), commitVout: 0, commitValue: 60000, commitAddress: 'bcrt1pcommit',
    internalPubkey: 'bb'.repeat(32), tapleafHash: 'cc'.repeat(32),
});
const COMMIT = Object.freeze({
    inputs: [{ prevTxHash: 'ff'.repeat(32), prevTxIndex: 1, value: 100000, scriptPubKeyHex: '0014', address: SOURCE }],
    outputs: [
        { address: ENVELOPE.commitAddress, scriptPubKeyHex: COMMIT_SCRIPT, scriptType: 'p2tr', value: 60000 },
        { address: SOURCE, scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 39000 },
    ],
});
const REVEAL = Object.freeze({
    inputs: [{ prevTxHash: ENVELOPE.commitTxid, prevTxIndex: 0, value: 60000, scriptPubKeyHex: COMMIT_SCRIPT }],
    outputs: [{ address: SOURCE, scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 546 }],
});

// A reveal PSBT whose envelope leaf carries `action`, in the leaf grammar the
// SDK parses: OP_FALSE OP_IF "XCHN" 0x00 <payload pushes> OP_ENDIF <key> OP_CHECKSIG.
function revealPsbtCarrying(action, rawBytes = null) {
    const payload = bitcoin.script.compile(
        [Buffer.from(action, 'utf8'), ...(rawBytes === null ? [] : [Buffer.from(rawBytes)])]);
    const pushes = [];
    for (let at = 0; at < payload.length; at += 520) pushes.push(payload.subarray(at, at + 520));
    const script = bitcoin.script.compile([
        bitcoin.opcodes.OP_0, bitcoin.opcodes.OP_IF, Buffer.from('XCHN'), Buffer.from([0]),
        ...pushes, bitcoin.opcodes.OP_ENDIF, Buffer.alloc(32, 7), bitcoin.opcodes.OP_CHECKSIG,
    ]);
    const psbt = new bitcoin.Psbt({ network: regtest });
    psbt.addInput({
        hash: ENVELOPE.commitTxid, index: 0,
        witnessUtxo: { script: Buffer.from(COMMIT_SCRIPT, 'hex'), value: 60000 },
        tapLeafScript: [{ leafVersion: 0xc0, script, controlBlock: Buffer.concat([Buffer.from([0xc0]), Buffer.alloc(32, 7)]) }],
    });
    psbt.addOutput({ address: SOURCE, value: 546 });
    return psbt.toHex();
}

const realArgs = (revealPsbt) => ({
    commit: COMMIT, reveal: REVEAL, envelope: ENVELOPE, ownAddresses: [SOURCE], actionString: ACTION,
    decodeRevealAction: () => sdk.decoder.decodeActionFromPsbt(revealPsbt),
    revealPsbt, network: NETWORK, rawData: null,
    assertEnvelopeCarrierBinding: sdk.decoder.assertEnvelopeCarrierBinding,
});

describe('checkEnvelopeReveal on a LIST the decoder cannot read', () => {
    it('is the SDK decoder refusing LIST v0 ITEM on a byte-equal reveal', () => {
        const hex = revealPsbtCarrying(ACTION);
        expect(sdk.decoder.decodeActionFromPsbt(hex)).toMatchObject({ ok: false, reason: 'REST_FIELD_UNSUPPORTED' });
        expect(() => sdk.decoder.assertEnvelopeCarrierBinding({ revealPsbt: hex, actionString: ACTION, network: NETWORK }))
            .not.toThrow();
    });

    it('decodes the matching LIST with the wallet fallback', () => {
        expect(checkEnvelopeReveal(realArgs(revealPsbtCarrying(ACTION)))).toEqual({ ok: true });
    });

    it('keeps the tamper verdict when the reveal carries a different list', () => {
        const swapped = listAction([recipient(5000), ...ITEMS.slice(1)]);
        expect(checkEnvelopeReveal(realArgs(revealPsbtCarrying(swapped))))
            .toEqual({ ok: false, reason: 'REVEAL_ACTION_MISMATCH' });
    });

    it('keeps the tamper verdict when no binding rule can prove the bytes', () => {
        const args = { ...realArgs(revealPsbtCarrying(ACTION)), assertEnvelopeCarrierBinding: undefined };
        expect(checkEnvelopeReveal(args)).toEqual({ ok: false, reason: 'REVEAL_CARRIER_BINDING' });
    });

    it('keeps the mismatch verdict for any other decoder refusal', () => {
        const args = {
            ...realArgs(revealPsbtCarrying(ACTION)),
            decodeRevealAction: () => ({ ok: false, reason: 'NOT_UTF8' }),
        };
        expect(checkEnvelopeReveal(args)).toEqual({ ok: false, reason: 'REVEAL_ACTION_MISMATCH' });
    });
});

describe('every supported rest-field format decodes in an envelope', () => {
    const HASH = 'a'.repeat(64);
    const make = (action, params) => sdk.actions.createAction({ action, params }).actionString;
    const matching = [
        ['LIST v0', ACTION],
        ['LIST v1', make('LIST', { VERSION: '1', EDIT: '1', LIST_ACTION_INDEX: '12', ITEM: ITEMS })],
        ['LIST v4', make('LIST', { VERSION: '4', TYPE: '2', NAME: 'N', DESCRIPTION: 'D', ITEM: ITEMS })],
        ['DEPLOY v0', make('DEPLOY', { VERSION: '0', CODE: 'x', GAS_LIMIT: '9', CONSTRUCTOR_PARAMS: ITEMS })],
        ['DEPLOY v2', make('DEPLOY', { VERSION: '2', CODE_HASH: HASH, GAS_LIMIT: '9', CONSTRUCTOR_PARAMS: ITEMS })],
        ['EXECUTE v0', make('EXECUTE', {
            VERSION: '0', CONTRACT_ACTION_INDEX: '12', METHOD: 'run', PARAMS: ITEMS,
        })],
    ];

    it.each(matching)('%s passes after the wallet fallback decodes it', (_name, action) => {
        const verdict = checkEnvelopeReveal({ ...realArgs(revealPsbtCarrying(action)), actionString: action });
        expect(verdict).toEqual({ ok: true });
    });

    it.each([
        ['LIST', matching[0][1], listAction([recipient(5000), ...ITEMS.slice(1)])],
        ['DEPLOY', matching[3][1], make('DEPLOY', {
            VERSION: '0', CODE: 'x', GAS_LIMIT: '9', CONSTRUCTOR_PARAMS: [recipient(5000), ...ITEMS.slice(1)],
        })],
        ['EXECUTE', matching[5][1], make('EXECUTE', {
            VERSION: '0', CONTRACT_ACTION_INDEX: '12', METHOD: 'run',
            PARAMS: [recipient(5000), ...ITEMS.slice(1)],
        })],
    ])('%s refuses when decoded bytes differ from the composed action', (_name, approved, carried) => {
        const verdict = checkEnvelopeReveal({
            ...realArgs(revealPsbtCarrying(carried)),
            actionString: approved,
            assertEnvelopeCarrierBinding: () => {},
        });
        expect(verdict).toEqual({ ok: false, reason: 'REVEAL_ACTION_MISMATCH' });
    });
});

describe('the refusal the user reads', () => {
    it('names the size limit for an undecodable reveal and tampering for everything else', () => {
        expect(envelopeRevealRefusalMessage('REVEAL_ACTION_UNDECODABLE')).toBe(HONEST);
        for (const reason of ['REVEAL_ACTION_MISMATCH', 'REVEAL_CARRIER_BINDING', 'REVEAL_PAYS_FOREIGN_ADDRESS']) {
            expect(envelopeRevealRefusalMessage(reason)).toBe(MISMATCH);
        }
    });

    it('reads as nothing signed, without the tamper wording', () => {
        const wire = { name: 'TamperDetectedError', message: HONEST };
        const copy = submitFailureMessage(wire, { fallback: wire.message });
        expect(copy).toBe(`${HONEST} Nothing was signed.`);
        expect(copy).not.toMatch(/does not match/);
    });
});

function sdkFor(revealPsbt) {
    const decomposed = { COMMIT, [revealPsbt]: REVEAL };
    return {
        config: { network: NETWORK },
        encoder: {
            createTx: vi.fn(async () => ({
                psbt: 'COMMIT', encoding: 'TAPROOT', revealPsbt, envelope: { ...ENVELOPE },
            })),
        },
        actions: { createAction: vi.fn(() => ({ actionString: ACTION, action: 'LIST', version: 0 })) },
        wallet: { decomposePsbt: vi.fn((hex) => decomposed[hex]) },
        decoder: {
            decodeActionStringFromPsbt: vi.fn(() => ({ ok: false, reason: 'NO_OP_RETURN' })),
            decodeActionFromPsbt: (hex) => sdk.decoder.decodeActionFromPsbt(hex),
            parse: sdk.decoder.parse,
            describe: vi.fn(() => ({ summary: 'described', details: [], warnings: [] })),
            assertEnvelopeCarrierBinding: sdk.decoder.assertEnvelopeCarrierBinding,
        },
    };
}

describe('both signing paths accept a decoded rest-field reveal', () => {
    it('composeActionForConfirm returns the reviewed LIST', async () => {
        const revealSdk = sdkFor(revealPsbtCarrying(ACTION));
        const composed = await composeActionForConfirm({
            vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
            chainRegistry: { get: () => ({ coin: 'BTC', networkKind: 'regtest', addressTypes: ['p2tr'] }) },
            sdkRegistry: { get: () => revealSdk },
            chainId: NETWORK,
            actionData: { action: 'LIST', params: { VERSION: '0', TYPE: '2', ITEM: ITEMS } },
            encoderOpts: { pubkey: `02${'11'.repeat(32)}`, encoding: 'AUTO' },
            source: SOURCE,
            ownAddresses: [SOURCE],
            signer: { source: 'hd' },
        });
        expect(composed).toMatchObject({ actionString: ACTION, decoded: { summary: 'described' }, tamperVerified: true });
    });

    it('assertBuiltActionMatchesIntent accepts matching bytes and refuses other bytes', () => {
        const run = (revealPsbt) => () => assertBuiltActionMatchesIntent({
            sdk: sdkFor(revealPsbt),
            encoded: { psbt: 'COMMIT', encoding: 'TAPROOT', revealPsbt, envelope: { ...ENVELOPE } },
            actionString: ACTION,
            bareNativePayment: false,
            ownAddresses: [SOURCE],
        });
        expect(run(revealPsbtCarrying(ACTION))).not.toThrow();
        expect(run(revealPsbtCarrying(listAction(ITEMS.slice(1))))).toThrow(MISMATCH);
    });
});

// The same reveal check holds the leaf's payload push to the bytes the user
// handed the encoder, with the real SDK rule, compressed and uncompressed.
describe('checkEnvelopeReveal binds the payload push to the approved bytes', () => {
    const FILE = 'FILE|0|big.bin|application/octet-stream|Taproot test||';
    const FILE_BYTES = Buffer.from('the file the user chose to publish. '.repeat(12), 'latin1');
    const SWAPPED_BYTES = Buffer.from('the file the user chose to publish. '.repeat(12).toUpperCase(), 'latin1');
    const withDeflateField = (action) => {
        const parts = action.split('|');
        while (parts.length <= 10) parts.push('');
        parts[10] = '1';
        return parts.join('|');
    };
    const verdictFor = (revealPsbt, extra = {}) => checkEnvelopeReveal({
        ...realArgs(revealPsbt), actionString: FILE, rawData: FILE_BYTES.toString('latin1'),
        decodeRevealAction: () => ({ ok: true, actionString: FILE }), ...extra,
    });

    it('accepts the approved action carrying the approved bytes', () => {
        expect(verdictFor(revealPsbtCarrying(FILE, FILE_BYTES))).toEqual({ ok: true });
    });

    it('refuses the approved action carrying substituted bytes of the same length', () => {
        expect(SWAPPED_BYTES.length).toBe(FILE_BYTES.length);
        expect(verdictFor(revealPsbtCarrying(FILE, SWAPPED_BYTES)))
            .toEqual({ ok: false, reason: 'REVEAL_CARRIER_BINDING' });
    });

    it('refuses a payload push on an action that was approved with no payload', () => {
        expect(verdictFor(revealPsbtCarrying(FILE, FILE_BYTES), { rawData: null }))
            .toEqual({ ok: false, reason: 'REVEAL_CARRIER_BINDING' });
    });

    it('refuses when the caller states no rawData, even on a reveal that carries the right bytes', () => {
        expect(verdictFor(revealPsbtCarrying(FILE, FILE_BYTES), { rawData: undefined }))
            .toEqual({ ok: false, reason: 'REVEAL_CARRIER_BINDING' });
    });

    describe('after the encoder compressed the payload', () => {
        const carried = withDeflateField(FILE);
        const deflated = (bytes) => zlib.deflateRawSync(bytes);
        const compressedVerdict = (leafBytes, extra = {}) => verdictFor(
            revealPsbtCarrying(carried, leafBytes),
            {
                actionString: carried, approvedActionString: FILE,
                decodeRevealAction: () => ({ ok: true, actionString: carried }), ...extra,
            });

        it('accepts the rewritten string with the deflated original bytes', () => {
            expect(compressedVerdict(deflated(FILE_BYTES))).toEqual({ ok: true });
        });

        it('refuses the rewritten string with deflated substituted bytes', () => {
            expect(compressedVerdict(deflated(SWAPPED_BYTES)))
                .toEqual({ ok: false, reason: 'REVEAL_CARRIER_BINDING' });
        });

        it('refuses when the rewritten string is handed over as the approved one', () => {
            expect(compressedVerdict(deflated(FILE_BYTES), { approvedActionString: carried }))
                .toEqual({ ok: false, reason: 'REVEAL_CARRIER_BINDING' });
        });
    });
});

describe('both signing paths carry rawData to the envelope binding', () => {
    const FILE = 'FILE|0|big.bin|application/octet-stream|Taproot test||';
    const BYTES = 'file bytes the user chose to publish, repeated: '.repeat(8);
    const CARRIED = FILE.split('|').concat(Array(5).fill('')).slice(0, 10).concat('1').join('|');
    const fileSdk = (revealPsbt, carriedAction) => {
        const stub = sdkFor(revealPsbt);
        stub.actions.createAction = vi.fn(() => ({ actionString: FILE, action: 'FILE', version: 0 }));
        stub.decoder.decodeActionFromPsbt = vi.fn(() => ({ ok: true, actionString: carriedAction }));
        return stub;
    };
    const composeWith = (revealPsbt, compression, carriedAction = FILE) => {
        const stub = fileSdk(revealPsbt, carriedAction);
        stub.encoder.createTx = vi.fn(async () => ({
            psbt: 'COMMIT', encoding: 'TAPROOT', revealPsbt, envelope: { ...ENVELOPE }, compression,
        }));
        return composeActionForConfirm({
            vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
            chainRegistry: { get: () => ({ coin: 'BTC', networkKind: 'regtest', addressTypes: ['p2tr'] }) },
            sdkRegistry: { get: () => stub },
            chainId: NETWORK,
            actionData: { action: 'FILE', params: {} },
            encoderOpts: { pubkey: `02${'11'.repeat(32)}`, rawData: BYTES, encoding: 'AUTO' },
            source: SOURCE,
            ownAddresses: [SOURCE],
            signer: { source: 'hd' },
        }).catch((e) => e);
    };
    const intent = (revealPsbt, rawData) => () => assertBuiltActionMatchesIntent({
        sdk: fileSdk(revealPsbt, FILE),
        encoded: { psbt: 'COMMIT', encoding: 'TAPROOT', revealPsbt, envelope: { ...ENVELOPE } },
        actionString: FILE, bareNativePayment: false, ownAddresses: [SOURCE], rawData,
    });

    it('assertBuiltActionMatchesIntent signs the approved bytes and refuses swapped ones', () => {
        expect(intent(revealPsbtCarrying(FILE, Buffer.from(BYTES, 'latin1')), BYTES)).not.toThrow();
        expect(intent(revealPsbtCarrying(FILE, Buffer.from(BYTES.toUpperCase(), 'latin1')), BYTES)).toThrow(MISMATCH);
    });

    it('composeActionForConfirm refuses an uncompressed reveal whose bytes were swapped', async () => {
        const ok = await composeWith(revealPsbtCarrying(FILE, Buffer.from(BYTES, 'latin1')), null);
        expect(ok.tamperVerified).toBe(true);
        const err = await composeWith(revealPsbtCarrying(FILE, Buffer.from(BYTES.toUpperCase(), 'latin1')), null);
        expect(err).toBeInstanceOf(TamperDetectedError);
        expect(err.details.reason).toBe('REVEAL_CARRIER_BINDING');
    });

    it('composeActionForConfirm checks a compressed reveal against the original bytes', async () => {
        const report = (bytes) => ({
            compressed: true, data: CARRIED, rawData: zlib.deflateRawSync(bytes).toString('latin1'),
        });
        const honest = zlib.deflateRawSync(Buffer.from(BYTES, 'latin1'));
        const ok = await composeWith(revealPsbtCarrying(CARRIED, honest), report(Buffer.from(BYTES, 'latin1')), CARRIED);
        expect(ok.tamperVerified).toBe(true);
        expect(ok).not.toHaveProperty('approvedActionString');
        const swapped = zlib.deflateRawSync(Buffer.from(BYTES.toUpperCase(), 'latin1'));
        const err = await composeWith(revealPsbtCarrying(CARRIED, swapped), report(Buffer.from(BYTES.toUpperCase(), 'latin1')), CARRIED);
        expect(err).toBeInstanceOf(TamperDetectedError);
        expect(err.details.reason).toBe('REVEAL_CARRIER_BINDING');
    });
});
