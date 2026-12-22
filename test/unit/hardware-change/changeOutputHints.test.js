// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { describe, expect, it } from 'vitest';
import {
    accountPrefix, changeOutputsForPsbt,
} from '../../../packages/core/src/signers/changeOutputs.js';
import { signerOwnsSource } from '../../../packages/core/src/flows/changeAddress.js';
import {
    synthesizeMinimalPrevTx, toLedgerCreatePayment,
} from '../../../packages/signers-ledger/src/ledgerFormat.js';
import {
    pathToAddressN, toTrezorSignTransaction,
} from '../../../packages/signers-trezor/src/trezorFormat.js';

const INPUT_PATH = "m/84'/0'/0'/0/0";
const EXTERNAL_PATH = "m/84'/0'/0'/0/7";
const INTERNAL_PATH = "m/84'/0'/0'/1/3";
const OTHER_ACCOUNT_PATH = "m/84'/0'/1'/1/0";
const KEY_SCRIPT = '0014' + 'ab'.repeat(20);
const PREV_TX = synthesizeMinimalPrevTx(0, 1000, KEY_SCRIPT);
const SIGNING_PATHS = [{ inputIndex: 0, path: INPUT_PATH }];

function output(address, scriptType = 'p2wpkh', value = 400) {
    const scriptByType = {
        p2wpkh: '0014' + 'cd'.repeat(20),
        'p2sh-p2wpkh': 'a914' + 'cd'.repeat(20) + '87',
        p2pkh: '76a914' + 'cd'.repeat(20) + '88ac',
    };
    return { address, scriptType, value, scriptPubKeyHex: scriptByType[scriptType] };
}

function decomposed(outputs) {
    return {
        inputs: [{
            scriptType: 'p2wpkh',
            prevTxHash: 'aa'.repeat(32),
            prevTxIndex: 0,
            value: 1000,
            sequence: 0xffffffff,
            nonWitnessUtxoHex: PREV_TX,
        }],
        outputs,
        locktime: 0,
        txVersion: 2,
    };
}

describe('transaction-scoped hardware change hints', () => {
    it('never marks an approved self-payment and keeps only same-account records', () => {
        const transaction = decomposed([
            output('self-recipient', 'p2wpkh', 250),
            output('internal-change', 'p2wpkh', 700),
            output('other-account', 'p2wpkh', 40),
        ]);
        const hints = changeOutputsForPsbt({
            psbtHex: 'psbt',
            ownOutputPaths: [
                { address: 'self-recipient', path: EXTERNAL_PATH },
                { address: 'internal-change', path: INTERNAL_PATH },
                { address: 'other-account', path: OTHER_ACCOUNT_PATH },
            ],
            signingPaths: SIGNING_PATHS,
            expectedOutputs: { addressed: [{ address: 'self-recipient', value: 250 }] },
            decomposePsbt: () => transaction,
        });

        expect(hints).toEqual([{
            outputIndex: 1, address: 'internal-change', path: INTERNAL_PATH,
        }]);
    });

    it('marks nothing when the approved recipient set is unavailable or ownership is ambiguous', () => {
        const transaction = decomposed([output('change')]);
        const common = {
            psbtHex: 'psbt',
            signingPaths: SIGNING_PATHS,
            decomposePsbt: () => transaction,
        };
        expect(changeOutputsForPsbt({
            ...common,
            ownOutputPaths: [{ address: 'change', path: INTERNAL_PATH }],
            expectedOutputs: null,
        })).toEqual([]);
        expect(changeOutputsForPsbt({
            ...common,
            ownOutputPaths: [
                { address: 'change', path: INTERNAL_PATH },
                { address: 'change', path: EXTERNAL_PATH },
            ],
            expectedOutputs: { addressed: [] },
        })).toEqual([]);
    });

    it('reads the same account prefix from BIP44 and legacy paths', () => {
        expect(accountPrefix(INPUT_PATH)).toBe("m/84'/0'/0'");
        expect(accountPrefix("m/0'/9/4")).toBe("m/0'");
        expect(accountPrefix('m/0')).toBeNull();
    });

    it('accepts only records tied to the device in hand', () => {
        const signer = { kind: 'ledger', id: 'ledger-a' };
        expect(signerOwnsSource(signer, { source: 'ledger', signerId: 'ledger-a' })).toBe(true);
        expect(signerOwnsSource(signer, { source: 'ledger', signerId: 'ledger-b' })).toBe(false);
        expect(signerOwnsSource(signer, { source: 'trezor', signerId: 'ledger-a' })).toBe(false);
        expect(signerOwnsSource(signer, { source: 'ledger' })).toBe(false);
    });
});

describe('Trezor change output envelope', () => {
    it.each([
        ['p2wpkh', 'PAYTOWITNESS'],
        ['p2sh-p2wpkh', 'PAYTOP2SHWITNESS'],
        ['p2pkh', 'PAYTOADDRESS'],
    ])('marks verified %s change by path without an address field', (scriptType, expectedType) => {
        const transaction = decomposed([output('change', scriptType)]);
        const payload = toTrezorSignTransaction({
            decomposed: transaction,
            coin: 'btc',
            signingPaths: SIGNING_PATHS,
            changeOutputs: [{ outputIndex: 0, address: 'change', path: INTERNAL_PATH }],
        });

        expect(payload.outputs[0]).toEqual({
            address_n: pathToAddressN(INTERNAL_PATH),
            amount: '400',
            script_type: expectedType,
        });
        expect(payload.outputs[0]).not.toHaveProperty('address');
    });

    it('marks verified external-branch change while leaving cross-account hints as payments', () => {
        const transaction = decomposed([output('rotation-off'), output('foreign-account')]);
        const payload = toTrezorSignTransaction({
            decomposed: transaction,
            coin: 'btc',
            signingPaths: SIGNING_PATHS,
            changeOutputs: [
                { outputIndex: 0, address: 'rotation-off', path: EXTERNAL_PATH },
                { outputIndex: 1, address: 'foreign-account', path: OTHER_ACCOUNT_PATH },
            ],
        });

        expect(payload.outputs[0]).toMatchObject({
            address_n: pathToAddressN(EXTERNAL_PATH), script_type: 'PAYTOWITNESS',
        });
        expect(payload.outputs[1]).toMatchObject({
            address: 'foreign-account', script_type: 'PAYTOADDRESS',
        });
    });

    it.each([
        [[{ outputIndex: 2, address: 'change', path: INTERNAL_PATH }], /out of range/],
        [[{ outputIndex: 0, address: 'wrong', path: INTERNAL_PATH }], /address does not match/],
        [[{ outputIndex: 0, address: 'change', path: 'bad-path' }], /invalid BIP32 path/],
        [[
            { outputIndex: 0, address: 'change', path: INTERNAL_PATH },
            { outputIndex: 0, address: 'change', path: INTERNAL_PATH },
        ], /duplicate change output index/],
    ])('refuses malformed change metadata', (changeOutputs, error) => {
        expect(() => toTrezorSignTransaction({
            decomposed: decomposed([output('change')]),
            coin: 'btc',
            signingPaths: SIGNING_PATHS,
            changeOutputs,
        })).toThrow(error);
    });
});

describe('Ledger change output envelope', () => {
    it('uses one internal-branch path and leaves rotation-off change unmarked', () => {
        const transaction = decomposed([output('rotation-off'), output('change-a'), output('change-b')]);
        const payload = toLedgerCreatePayment({
            decomposed: transaction,
            chainId: 'bitcoin-mainnet',
            signingPaths: SIGNING_PATHS,
            changeOutputs: [
                { outputIndex: 0, address: 'rotation-off', path: EXTERNAL_PATH },
                { outputIndex: 1, address: 'change-a', path: INTERNAL_PATH },
                { outputIndex: 2, address: 'change-b', path: "m/84'/0'/0'/1/4" },
            ],
        });

        expect(payload.changePath).toBe(INTERNAL_PATH);
        expect(toLedgerCreatePayment({
            decomposed: decomposed([output('rotation-off')]),
            chainId: 'bitcoin-mainnet',
            signingPaths: SIGNING_PATHS,
            changeOutputs: [{ outputIndex: 0, address: 'rotation-off', path: EXTERNAL_PATH }],
        })).not.toHaveProperty('changePath');
    });

    it('refuses a mismatched or duplicate output hint', () => {
        const transaction = decomposed([output('change')]);
        const call = (changeOutputs) => toLedgerCreatePayment({
            decomposed: transaction,
            chainId: 'bitcoin-mainnet',
            signingPaths: SIGNING_PATHS,
            changeOutputs,
        });
        expect(() => call([{
            outputIndex: 0, address: 'wrong', path: INTERNAL_PATH,
        }])).toThrow(/address does not match/);
        expect(() => call([
            { outputIndex: 0, address: 'change', path: INTERNAL_PATH },
            { outputIndex: 0, address: 'change', path: INTERNAL_PATH },
        ])).toThrow(/duplicate change output index/);
    });
});
