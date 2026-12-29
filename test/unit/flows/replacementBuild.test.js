// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Psbt, networks } from 'bitcoinjs-lib';
import { describe, expect, it, vi } from 'vitest';
import { planRbfReplacement } from '../../../packages/core/src/flows/rbfPlan.js';
import {
    buildReplacementPsbt,
    replacementPsbtFromPlan,
} from '../../../packages/core/src/flows/replacementBuild.js';

const SOURCE = 'bcrt1qsource';
const INPUT = '11'.repeat(32);
const INPUT_SCRIPT = `0014${'22'.repeat(20)}`;
const PAYMENT_SCRIPT = `0014${'33'.repeat(20)}`;
const CHANGE_SCRIPT = `0014${'44'.repeat(20)}`;

function fixture() {
    const psbt = new Psbt({ network: networks.regtest });
    psbt.addInput({
        hash: INPUT,
        index: 1,
        sequence: 0xfffffffd,
        witnessUtxo: { script: Buffer.from(INPUT_SCRIPT, 'hex'), value: 20_000 },
    });
    psbt.addOutput({ script: Buffer.from(PAYMENT_SCRIPT, 'hex'), value: 12_000 });
    psbt.addOutput({ script: Buffer.from(CHANGE_SCRIPT, 'hex'), value: 7_000 });
    const conflict = {
        inputs: [{
            prevTxHash: INPUT,
            prevTxIndex: 1,
            sequence: 0xfffffffd,
            value: 20_000,
            scriptPubKeyHex: INPUT_SCRIPT,
        }],
        outputs: [
            { address: 'bcrt1qrecipient', value: 12_000, scriptPubKeyHex: PAYMENT_SCRIPT },
            { address: SOURCE, value: 7_000, scriptPubKeyHex: CHANGE_SCRIPT },
        ],
    };
    return { psbtHex: psbt.toHex(), conflict };
}

describe('replacement PSBT build boundary', () => {
    it('builds a speed-up from the stored PSBT without calling the encoder', async () => {
        const { psbtHex, conflict } = fixture();
        const plan = planRbfReplacement({
            strategy: 'speedup', conflict, sourceAddress: SOURCE, feeRate: 8, transactionBytes: 150,
        });
        const encoder = { createTx: vi.fn(), rpc: vi.fn() };

        const built = await buildReplacementPsbt({
            strategy: 'speedup',
            conflictPsbtHex: psbtHex,
            templatePsbtHex: psbtHex,
            plan,
            network: { ...networks.regtest, dustThreshold: 546 },
            encoder,
        });

        expect(built.psbt).toBe(replacementPsbtFromPlan({
            conflictPsbtHex: psbtHex,
            templatePsbtHex: psbtHex,
            plan,
            network: { ...networks.regtest, dustThreshold: 546 },
        }));
        expect(encoder.createTx).not.toHaveBeenCalled();
        expect(encoder.rpc).not.toHaveBeenCalled();
    });

    it('releases the original outpoints before an exact-input encoder fallback', async () => {
        const { psbtHex, conflict } = fixture();
        const plan = planRbfReplacement({
            strategy: 'cancel', conflict, sourceAddress: SOURCE, feeRate: 8, transactionBytes: 150,
        });
        const calls = [];
        const encoder = {
            rpc: vi.fn(async (...args) => { calls.push(['release', ...args]); }),
            createTx: vi.fn(async (request) => { calls.push(['create', request]); return { psbt: 'encoded-psbt' }; }),
        };

        await expect(buildReplacementPsbt({
            strategy: 'cancel',
            conflictPsbtHex: psbtHex,
            templatePsbtHex: psbtHex,
            plan,
            network: networks.regtest,
            encoder,
            encoderRequest: { pubkey: '02'.padEnd(66, '1'), sourceAddress: SOURCE },
        })).resolves.toEqual({ psbt: 'encoded-psbt' });

        expect(calls).toEqual([
            ['release', 'release_inputs', { outpoints: [{ txid: INPUT, vout: 1 }] }],
            // Named inputs: the encoder does not ask the balance service for them.
            ['create', expect.objectContaining({
                options: { exactInputs: true },
                utxos: [expect.objectContaining({ txid: INPUT, vout: 1 })],
            })],
        ]);
    });

    it('refuses a stored-plan commit replacement with sub-dust wallet change', () => {
        const commitScript = `0020${'55'.repeat(32)}`;
        const commit = new Psbt({ network: networks.regtest });
        commit.addInput({
            hash: INPUT,
            index: 1,
            sequence: 0xfffffffd,
            witnessUtxo: { script: Buffer.from(INPUT_SCRIPT, 'hex'), value: 20_000 },
        });
        commit.addOutput({ script: Buffer.from(commitScript, 'hex'), value: 12_000 });
        commit.addOutput({ script: Buffer.from(CHANGE_SCRIPT, 'hex'), value: 7_000 });
        const conflict = {
            inputs: [{
                prevTxHash: INPUT,
                prevTxIndex: 1,
                sequence: 0xfffffffd,
                value: 20_000,
                scriptPubKeyHex: INPUT_SCRIPT,
            }],
            outputs: [
                { address: null, scriptType: 'p2wsh', value: 12_000, scriptPubKeyHex: commitScript },
                { address: SOURCE, scriptType: 'p2wpkh', value: 7_000, scriptPubKeyHex: CHANGE_SCRIPT },
            ],
        };
        const plan = planRbfReplacement({
            strategy: 'speedup', conflict, sourceAddress: SOURCE, feeRate: 8, transactionBytes: 150,
        });
        plan.replacementOutputs[1].value = 293;

        let refusal;
        try {
            replacementPsbtFromPlan({
                conflictPsbtHex: commit.toHex(),
                templatePsbtHex: commit.toHex(),
                plan,
                network: { ...networks.regtest, dustThreshold: 546 },
            });
        } catch (err) {
            refusal = err;
        }

        expect(refusal).toMatchObject({
            code: 'RBF_UNAVAILABLE',
            message: expect.stringMatching(/replacement change would be below the dust floor/),
        });
    });
});
