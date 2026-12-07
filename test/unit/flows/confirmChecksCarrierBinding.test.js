// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The chunk-lane carrier check hands the SDK verifier the caller's ORIGINAL rawData
// and whether the encoder stored its deflated form.

import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import bitcoin from 'bitcoinjs-lib';
import { composeActionForConfirm } from '../../../packages/core/src/flows/composeActionForConfirm.js';
import {
    buildExpectedOutputs,
    checkActionByteMatch,
    checkCarrierScripts,
    assertNoTamper,
    TamperDetectedError,
} from '../../../packages/core/src/flows/confirmChecks.js';
import { compiledPayloadByteLen } from '../../../packages/core/src/flows/envelopeSelection.js';

const OK = { ok: true, reason: null, checked: 1 };

function p2wshCommitment(scriptHex) {
    const digest = createHash('sha256').update(Buffer.from(scriptHex, 'hex')).digest('hex');
    return `0020${digest}`;
}

function p2shCommitment(scriptHex) {
    const scriptHash = createHash('sha256').update(Buffer.from(scriptHex, 'hex')).digest();
    const digest = createHash('ripemd160').update(scriptHash).digest('hex');
    return `a914${digest}87`;
}

describe('inline payload binding', () => {
    const decode = (pushes) => () => ({ ok: true, actionString: 'FILE|0|a.txt|text/plain', pushes });

    it('passes decoded pushes and compression state to the SDK matcher', () => {
        const rawDataMatches = vi.fn(() => true);
        const result = checkActionByteMatch({
            psbtHex: 'p', actionString: 'FILE|0|a.txt|text/plain', encoding: 'OP_RETURN',
            decodeActionFromPsbt: decode(['action', 'payload']), rawData: 'approved',
            rawDataCompressed: true, rawDataMatches,
        });
        expect(result.ok).toBe(true);
        expect(rawDataMatches).toHaveBeenCalledWith(['action', 'payload'], 'approved', true);
    });

    it('refuses a substituted payload even when the action string matches', () => {
        const result = checkActionByteMatch({
            psbtHex: 'p', actionString: 'FILE|0|a.txt|text/plain', encoding: 'OP_RETURN',
            decodeActionFromPsbt: decode(['action', 'substituted']), rawData: 'approved',
            rawDataMatches: () => false,
        });
        expect(result).toMatchObject({ ok: false, reason: 'raw-data-mismatch' });
    });

    it('fails closed when payload verification is required but unavailable', () => {
        const result = checkActionByteMatch({
            psbtHex: 'p', actionString: 'FILE|0|a.txt|text/plain', encoding: 'OP_RETURN',
            decodeActionFromPsbt: decode(['action', 'payload']), rawData: 'approved',
        });
        expect(result).toMatchObject({ ok: false, reason: 'no-raw-data-verifier' });
    });

    it('fails closed when the decoder omits inline pushes', () => {
        const result = checkActionByteMatch({
            psbtHex: 'p', actionString: 'FILE|0|a.txt|text/plain', encoding: 'OP_RETURN',
            decodeActionFromPsbt: decode(undefined), rawData: 'approved',
            rawDataMatches: () => true,
        });
        expect(result).toMatchObject({ ok: false, reason: 'raw-data-pushes-missing' });
    });
});

describe('checkCarrierScripts payload binding', () => {
    it('forwards rawData and the compressed flag to the verifier', () => {
        const verify = vi.fn(() => OK);
        checkCarrierScripts({
            psbt: 'p', carrierScripts: ['aa'], encoding: 'P2SH', actionString: 'A',
            rawData: 'original', rawDataCompressed: true, network: 'n', callerIdentities: ['mine'],
            verifyCarrierScripts: verify,
        });
        const args = verify.mock.calls[0][0];
        expect(args.rawData).toBe('original');
        expect(args.rawDataCompressed).toBe(true);
        expect(args.callerIdentities).toEqual(['mine']);
    });

    it('treats an absent compressed flag as false and keeps null rawData as null', () => {
        const verify = vi.fn(() => OK);
        checkCarrierScripts({
            psbt: 'p', carrierScripts: ['aa'], encoding: 'P2WSH', actionString: 'A',
            rawData: null, verifyCarrierScripts: verify,
        });
        const args = verify.mock.calls[0][0];
        expect(args.rawData).toBeNull();
        expect(args.rawDataCompressed).toBe(false);
    });

    it('does not call the verifier off the chunk lanes', () => {
        const verify = vi.fn(() => OK);
        const r = checkCarrierScripts({ encoding: 'OP_RETURN', rawData: 'x', verifyCarrierScripts: verify });
        expect(r.skipped).toBe(true);
        expect(verify).not.toHaveBeenCalled();
    });

    it('a verifier payload mismatch on the rawData push blocks as tamper', () => {
        const verify = vi.fn(({ rawData }) => (rawData === 'approved'
            ? { ok: false, reason: 'PAYLOAD_MISMATCH', checked: 1 } : OK));
        const expected = { addressed: [], encoding: 'P2SH', carrierAllowance: 1 };
        expect(() => assertNoTamper({
            psbtHex: 'p', expected, ownAddresses: [],
            decomposePsbt: () => ({ outputs: [{ address: null, scriptPubKeyHex: 'a9', scriptType: 'p2sh', value: 546 }] }),
            actionString: 'A', decodeActionFromPsbt: () => ({ ok: true }),
            psbt: 'p', carrierScripts: ['aa'], rawData: 'approved', rawDataCompressed: false,
            network: 'n', verifyCarrierScripts: verify,
        })).toThrow(TamperDetectedError);
    });

    it('forwards wallet-owned identities through the blocking tamper check', () => {
        const verify = vi.fn(() => OK);
        const expected = { addressed: [], encoding: 'P2SH', carrierAllowance: 1 };
        assertNoTamper({
            psbtHex: 'p', expected, ownAddresses: ['source', 'change'],
            decomposePsbt: () => ({ outputs: [{ address: null, scriptPubKeyHex: p2shCommitment('aa'),
                scriptType: 'p2sh', value: 546 }] }),
            actionString: 'A', decodeActionFromPsbt: () => ({ ok: true }),
            psbt: 'p', carrierScripts: ['aa'], network: 'n', verifyCarrierScripts: verify,
        });
        expect(verify.mock.calls[0][0].callerIdentities).toEqual(['source', 'change']);
    });

    it('refuses a chunk lane when its exact carrier count is unavailable', () => {
        const expected = { addressed: [], encoding: 'P2WSH', reportedEncoding: 'P2WSH', carrierAllowance: 2,
            carrierExactCount: null };
        expect(() => assertNoTamper({
            psbtHex: 'p', expected, ownAddresses: [],
            decomposePsbt: () => ({ outputs: [{ address: null, scriptPubKeyHex: '0020aa',
                scriptType: 'p2wsh', value: 546 }] }),
            actionString: 'A', decodeActionFromPsbt: () => ({ ok: true }),
            psbt: 'p', carrierScripts: ['aa'], verifyCarrierScripts: () => OK,
        })).toThrow(expect.objectContaining({
            details: expect.objectContaining({ reason: 'carrier-count-unknown' }),
        }));
    });

    it('refuses a carrier-shaped output that has no verified script', () => {
        const expected = { addressed: [], encoding: 'P2WSH', reportedEncoding: 'P2WSH', carrierAllowance: 2,
            carrierExactCount: 2 };
        expect(() => assertNoTamper({
            psbtHex: 'p', expected, ownAddresses: [],
            decomposePsbt: () => ({ outputs: [
                { address: null, scriptPubKeyHex: '0020aa', scriptType: 'p2wsh', value: 546 },
                { address: null, scriptPubKeyHex: '0020bb', scriptType: 'p2wsh', value: 90000 },
            ] }),
            actionString: 'A', decodeActionFromPsbt: () => ({ ok: true }),
            psbt: 'p', carrierScripts: ['aa'], verifyCarrierScripts: () => OK,
        })).toThrow(expect.objectContaining({
            details: expect.objectContaining({ reason: 'carrier-unverified' }),
        }));
    });

    it('accepts identical carrier scripts paid by identical outputs', () => {
        const expected = { addressed: [], encoding: 'P2SH', reportedEncoding: 'P2SH', carrierAllowance: 2,
            carrierExactCount: 2 };
        expect(() => assertNoTamper({
            psbtHex: 'p', expected, ownAddresses: [],
            decomposePsbt: () => ({ outputs: [
                { address: null, scriptPubKeyHex: p2shCommitment('aa'), scriptType: 'p2sh', value: 546 },
                { address: null, scriptPubKeyHex: p2shCommitment('aa'), scriptType: 'p2sh', value: 546 },
            ] }),
            actionString: 'A', decodeActionFromPsbt: () => ({ ok: true }),
            psbt: 'p', carrierScripts: ['AA', 'aa'],
            verifyCarrierScripts: () => ({ ok: true, checked: 2 }),
        })).not.toThrow();
    });

    it('refuses identical carrier scripts that one output pays while a foreign output takes the other slot', () => {
        const expected = { addressed: [], encoding: 'P2SH', reportedEncoding: 'P2SH', carrierAllowance: 3,
            carrierExactCount: 3 };
        expect(() => assertNoTamper({
            psbtHex: 'p', expected, ownAddresses: [],
            decomposePsbt: () => ({ outputs: [
                { address: null, scriptPubKeyHex: p2shCommitment('aa'), scriptType: 'p2sh', value: 546 },
                { address: null, scriptPubKeyHex: p2shCommitment('bb'), scriptType: 'p2sh', value: 546 },
                { address: null, scriptPubKeyHex: `a914${'ff'.repeat(20)}87`, scriptType: 'p2sh', value: 90000 },
            ] }),
            actionString: 'A', decodeActionFromPsbt: () => ({ ok: true }),
            psbt: 'p', carrierScripts: ['aa', 'aa', 'bb'],
            verifyCarrierScripts: () => ({ ok: true, checked: 3 }),
        })).toThrow(expect.objectContaining({
            details: expect.objectContaining({ reason: 'carrier-output-unbound' }),
        }));
    });

    it('refuses identical carrier scripts paid by a single output', () => {
        const expected = { addressed: [], encoding: 'P2SH', reportedEncoding: 'P2SH', carrierAllowance: 2 };
        expect(() => assertNoTamper({
            psbtHex: 'p', expected, ownAddresses: [],
            decomposePsbt: () => ({ outputs: [
                { address: null, scriptPubKeyHex: p2shCommitment('aa'), scriptType: 'p2sh', value: 546 },
            ] }),
            actionString: 'A', decodeActionFromPsbt: () => ({ ok: true }),
            psbt: 'p', carrierScripts: ['aa', 'aa'],
            verifyCarrierScripts: () => ({ ok: true, checked: 1 }),
        })).toThrow(expect.objectContaining({
            details: expect.objectContaining({ reason: 'carrier-output-unbound' }),
        }));
    });

    it('refuses a non-canonical script alias that decodes to an existing script', () => {
        const script = 'aa';
        const expected = { addressed: [], encoding: 'P2WSH', reportedEncoding: 'P2WSH', carrierAllowance: 2,
            carrierExactCount: 2 };
        expect(() => assertNoTamper({
            psbtHex: 'p', expected, ownAddresses: [],
            decomposePsbt: () => ({ outputs: [
                { address: null, scriptPubKeyHex: p2wshCommitment(script), scriptType: 'p2wsh', value: 546 },
                { address: null, scriptPubKeyHex: `0020${'ff'.repeat(32)}`, scriptType: 'p2wsh', value: 90000 },
            ] }),
            actionString: 'A', decodeActionFromPsbt: () => ({ ok: true }),
            psbt: 'p', carrierScripts: [script, `${script}0`],
            verifyCarrierScripts: () => ({ ok: true, checked: 2 }),
        })).toThrow(expect.objectContaining({
            details: expect.objectContaining({ reason: 'carrier-script-invalid' }),
        }));
    });

    it('binds every carrier output to one returned script commitment', () => {
        const scripts = ['aa', 'bb'];
        const expected = { addressed: [], encoding: 'P2WSH', reportedEncoding: 'P2WSH', carrierAllowance: 2,
            carrierExactCount: 2 };
        expect(() => assertNoTamper({
            psbtHex: 'p', expected, ownAddresses: [],
            decomposePsbt: () => ({ outputs: [
                { address: null, scriptPubKeyHex: p2wshCommitment(scripts[0]), scriptType: 'p2wsh', value: 546 },
                { address: null, scriptPubKeyHex: `0020${'ff'.repeat(32)}`, scriptType: 'p2wsh', value: 90000 },
            ] }),
            actionString: 'A', decodeActionFromPsbt: () => ({ ok: true }),
            psbt: 'p', carrierScripts: scripts,
            verifyCarrierScripts: () => ({ ok: true, checked: 2 }),
        })).toThrow(expect.objectContaining({
            details: expect.objectContaining({ reason: 'carrier-output-unbound' }),
        }));
    });
});

describe('composeActionForConfirm carrier binding', () => {
    const ACTION = 'FILE|0|a.txt|text/plain';
    const WRITTEN = 'FILE|0|a.txt|text/plain|||||||1';

    function harness(compression) {
        const verifyCarrierScripts = vi.fn(() => OK);
        const sdk = {
            encoder: {
                createTx: vi.fn(async () => ({
                    psbt: 'PSBTHEX', encoding: 'P2SH', carrierScripts: ['aa11'],
                    ...(compression ? { compression } : {}),
                })),
            },
            actions: { createAction: vi.fn(() => ({ actionString: ACTION, action: 'FILE', version: 0 })) },
            wallet: {
                decomposePsbt: vi.fn(() => ({
                    outputs: [
                        { address: null, scriptPubKeyHex: p2shCommitment('aa11'), scriptType: 'p2sh', value: 546 },
                        { address: 'chg', scriptPubKeyHex: '0014', scriptType: 'p2wpkh', value: 100 },
                    ],
                })),
            },
            decoder: {
                decodeActionStringFromPsbt: vi.fn(() => ({ ok: true, actionString: ACTION })),
                describe: vi.fn(() => ({ summary: 's', details: [], warnings: [] })),
                verifyCarrierScripts,
            },
            config: { network: 'regtest' },
        };
        return {
            verifyCarrierScripts,
            args: {
                vault: { settings: { get: async () => ({ ads: { enabled: false, perChain: {} } }) } },
                chainRegistry: { get: () => ({ coin: 'BTC', networkKind: 'regtest', adsDonationAddress: 'XXXX' }) },
                sdkRegistry: { get: () => sdk },
                chainId: 'btc',
                actionData: { action: 'FILE', params: {} },
                encoderOpts: { pubkey: 'pub', rawData: 'ORIGINAL-BYTES' },
                source: 'chg',
                ownAddresses: ['chg'],
            },
        };
    }

    it('passes the caller rawData, not the stored form, when the encoder compressed', async () => {
        const h = harness({ compressed: true, data: WRITTEN, rawData: 'DEFLATED' });
        await composeActionForConfirm(h.args);
        const args = h.verifyCarrierScripts.mock.calls[0][0];
        expect(args.rawData).toBe('ORIGINAL-BYTES');
        expect(args.rawDataCompressed).toBe(true);
        expect(args.actionString).toBe(WRITTEN);
    });

    it('passes compressed false when the encoder stored the bytes as given', async () => {
        const h = harness(null);
        await composeActionForConfirm(h.args);
        const args = h.verifyCarrierScripts.mock.calls[0][0];
        expect(args.rawData).toBe('ORIGINAL-BYTES');
        expect(args.rawDataCompressed).toBe(false);
    });

    it('passes null rawData when the caller supplied none', async () => {
        const h = harness(null);
        delete h.args.encoderOpts.rawData;
        await composeActionForConfirm(h.args);
        expect(h.verifyCarrierScripts.mock.calls[0][0].rawData).toBeNull();
    });
});

describe('honest repeated carrier chunks', () => {
    const require = createRequire(import.meta.url);
    const { XChainSDK } = require('xchain-sdk');
    const NET = bitcoin.networks.regtest;
    const OWN = bitcoin.payments.p2wpkh({ hash: Buffer.alloc(20, 7), network: NET });
    const ACTION = 'FILE|0|zeros.bin|application/octet-stream';
    const RAW = Buffer.alloc(3000, 0);
    const CHUNK = 476;

    // Chunk the compiled payload the way the encoder does: plain 476-byte slices, each pushed
    // ahead of the caller's P2PKH spend gate.
    function carrierScriptsFor(compiled) {
        const scripts = [];
        for (let at = 0; at < compiled.length; at += CHUNK) {
            scripts.push(bitcoin.script.compile([compiled.subarray(at, at + CHUNK), bitcoin.opcodes.OP_DROP,
                bitcoin.opcodes.OP_DUP, bitcoin.opcodes.OP_HASH160, OWN.hash, bitcoin.opcodes.OP_EQUALVERIFY,
                bitcoin.opcodes.OP_CHECKSIG]));
        }
        return scripts;
    }

    it('accepts a P2WSH answer whose zero-filled payload repeats chunks, each paid by its own output', () => {
        const compiled = bitcoin.script.compile([Buffer.from(ACTION, 'utf8'), RAW]);
        const redeems = carrierScriptsFor(compiled);
        const hexes = redeems.map((redeem) => redeem.toString('hex'));
        expect(new Set(hexes).size).toBeLessThan(hexes.length);
        const built = new bitcoin.Psbt({ network: NET });
        built.addInput({ hash: Buffer.alloc(32, 3), index: 0, witnessUtxo: { script: OWN.output, value: 1_000_000 } });
        for (const redeem of redeems) {
            built.addOutput({ script: bitcoin.payments.p2wsh({ redeem: { output: redeem }, network: NET }).output,
                value: 546 });
        }
        built.addOutput({ script: OWN.output, value: 990_000 });
        const psbtHex = built.toHex();
        const sdk = new XChainSDK({ network: 'bitcoin-regtest', preflight: false });
        const expected = buildExpectedOutputs({ customOutputs: [], encoding: 'P2WSH',
            payloadByteLen: compiledPayloadByteLen(ACTION, RAW, null) });
        expect(expected.carrierExactCount).toBe(redeems.length);
        const result = assertNoTamper({
            psbtHex, expected, ownAddresses: [OWN.address], decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
            actionString: ACTION, decodeActionFromPsbt: () => ({ ok: true, actionString: ACTION }),
            psbt: psbtHex, carrierScripts: hexes, rawData: RAW, rawDataCompressed: false, network: NET,
            verifyCarrierScripts: (args) => sdk.decoder.verifyCarrierScripts(args),
        });
        expect(result.carrier).toMatchObject({ ok: true, checked: redeems.length });
    });
});
