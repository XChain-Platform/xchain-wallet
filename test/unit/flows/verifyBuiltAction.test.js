// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// The lanes the OP_RETURN cases in submitWithSignerVerifyBuiltTx.test.js do
// not reach: the P2SH chunk lane, whose commit carries no custom output and
// whose carrier scripts must be verified, and the refusals that fail closed.

import { describe, it, expect, vi } from 'vitest';
import { assertBuiltActionMatchesIntent } from '../../../packages/core/src/flows/verifyBuiltAction.js';

const SOURCE = 'bcrt1qsource';
const DEST = 'bcrt1qdest';
const ACTION = `SEND|0|JDOG|1|${DEST}|a long memo`;
// The P2SH commitment of the returned carrier script 51 (OP_HASH160 hash160(51) OP_EQUAL).
const P2SH_CARRIER = {
    address: '2Ncarrier', scriptPubKeyHex: 'a914da1745e9b549bd0bfa1a569971c77eba30cd5a4b87', scriptType: 'p2sh', value: 6000,
};
const CHANGE = { address: SOURCE, scriptPubKeyHex: '0014aa', scriptType: 'p2wpkh', value: 90000 };

function sdkWith(outputs, { carrierOk = true } = {}) {
    return {
        config: { network: 'regtest' },
        wallet: { decomposePsbt: () => ({ inputs: [{}], outputs }) },
        decoder: {
            decodeActionStringFromPsbt: vi.fn(),
            verifyCarrierScripts: vi.fn(() => (carrierOk ? { ok: true, checked: 1 } : { ok: false, reason: 'PAYLOAD_MISMATCH' })),
        },
    };
}

const base = (sdk, encoded) => ({
    sdk,
    encoded: { psbt: 'BUILT', encoding: 'P2SH', carrierScripts: ['51'], ...encoded },
    actionString: ACTION,
    bareNativePayment: false,
    customOutputs: [{ address: 'bcrt1qdonate', value: '1000' }],
    ownAddresses: [SOURCE],
});

describe('assertBuiltActionMatchesIntent on the P2SH chunk lane', () => {
    it('accepts a commit that carries the carrier and change, with the custom outputs deferred to the reveal', () => {
        const sdk = sdkWith([P2SH_CARRIER, CHANGE]);
        expect(() => assertBuiltActionMatchesIntent(base(sdk))).not.toThrow();
        expect(sdk.decoder.verifyCarrierScripts).toHaveBeenCalledWith(expect.objectContaining({
            actionString: ACTION, encoding: 'P2SH', carrierScripts: ['51'],
        }));
        // Inline byte match is for OP_RETURN only.
        expect(sdk.decoder.decodeActionStringFromPsbt).not.toHaveBeenCalled();
    });

    it('refuses carrier scripts that do not spell the approved action', () => {
        const sdk = sdkWith([P2SH_CARRIER, CHANGE], { carrierOk: false });
        expect(() => assertBuiltActionMatchesIntent(base(sdk))).toThrow(/does not match what you approved/);
    });

    it('refuses a chunk lane with no verifier rather than reading "cannot check" as "checked"', () => {
        const sdk = sdkWith([P2SH_CARRIER, CHANGE]);
        delete sdk.decoder.verifyCarrierScripts;
        expect(() => assertBuiltActionMatchesIntent(base(sdk))).toThrow(/does not match what you approved/);
    });

    it('refuses a foreign output on the commit', () => {
        const sdk = sdkWith([P2SH_CARRIER, { ...CHANGE, address: 'bcrt1qattacker' }]);
        expect(() => assertBuiltActionMatchesIntent(base(sdk))).toThrow(/did not approve/);
    });
});

describe('assertBuiltActionMatchesIntent fails closed', () => {
    it('on a payload the encoder reports it compressed, which this lane never asks for', () => {
        const sdk = sdkWith([P2SH_CARRIER, CHANGE]);
        expect(() => assertBuiltActionMatchesIntent(base(sdk, { compression: { compressed: true } })))
            .toThrow(/does not match what you approved/);
    });

    it('on an envelope missing its reveal or its recovery record', () => {
        const sdk = sdkWith([CHANGE]);
        expect(() => assertBuiltActionMatchesIntent(base(sdk, { encoding: 'TAPROOT', revealPsbt: 'REVEAL' })))
            .toThrow(/does not match what you approved/);
    });

    it('on an answer with no PSBT', () => {
        expect(() => assertBuiltActionMatchesIntent(base(sdkWith([]), { psbt: '' })))
            .toThrow(/does not match what you approved/);
    });
});

// The encoder deflates a FILE payload by default and reports the string it wrote.
const FILE_ACTION = 'FILE|0|a.txt|text/plain';
const FILE_WRITTEN = 'FILE|0|a.txt|text/plain|||||||1';
const FILE_PAYLOAD = 'row\n'.repeat(64);
const fileIntent = (sdk, compression) => ({
    sdk,
    encoded: { psbt: 'BUILT', encoding: 'P2SH', carrierScripts: ['51'], compression },
    actionString: FILE_ACTION,
    bareNativePayment: false,
    customOutputs: [],
    ownAddresses: [SOURCE],
    rawData: FILE_PAYLOAD,
});

describe('assertBuiltActionMatchesIntent on a payload the encoder compressed', () => {
    it('accepts a verified report and checks the carriers against the written string', () => {
        const sdk = sdkWith([P2SH_CARRIER, CHANGE]);
        const report = { compressed: true, data: FILE_WRITTEN, rawData: 'deflated' };
        expect(() => assertBuiltActionMatchesIntent(fileIntent(sdk, report))).not.toThrow();
        expect(sdk.decoder.verifyCarrierScripts).toHaveBeenCalledWith(expect.objectContaining({
            actionString: FILE_WRITTEN, rawData: FILE_PAYLOAD, rawDataCompressed: true,
        }));
    });

    it('refuses a report that rewrote any field but COMPRESSION', () => {
        const sdk = sdkWith([P2SH_CARRIER, CHANGE]);
        const report = { compressed: true, data: 'FILE|0|b.txt|text/plain|||||||1', rawData: 'deflated' };
        expect(() => assertBuiltActionMatchesIntent(fileIntent(sdk, report)))
            .toThrow(/does not match what you approved/);
        expect(sdk.decoder.verifyCarrierScripts).not.toHaveBeenCalled();
    });

    it('refuses a stored payload larger than the one the wallet handed over', () => {
        const sdk = sdkWith([P2SH_CARRIER, CHANGE]);
        const report = { compressed: true, data: FILE_WRITTEN, rawData: 'x'.repeat(FILE_PAYLOAD.length + 1) };
        expect(() => assertBuiltActionMatchesIntent(fileIntent(sdk, report)))
            .toThrow(/does not match what you approved/);
    });

    it('refuses a compressed chunk build that withheld the stored bytes', () => {
        const sdk = sdkWith([P2SH_CARRIER, CHANGE]);
        const report = { compressed: true, data: FILE_WRITTEN };
        expect(() => assertBuiltActionMatchesIntent(fileIntent(sdk, report)))
            .toThrow(/does not match what you approved/);
    });

    it('refuses a compression report on a bare payment', () => {
        const sdk = sdkWith([{ ...CHANGE, address: DEST, value: 5000 }, CHANGE]);
        expect(() => assertBuiltActionMatchesIntent({
            sdk,
            encoded: { psbt: 'BUILT', encoding: 'OP_RETURN', compression: { compressed: true, data: FILE_WRITTEN } },
            actionString: null,
            bareNativePayment: true,
            customOutputs: [{ address: DEST, value: 5000 }],
            ownAddresses: [SOURCE],
        })).toThrow(/does not match what you approved/);
    });
});
