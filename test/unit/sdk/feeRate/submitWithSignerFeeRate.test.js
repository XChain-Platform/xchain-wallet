// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import bitcoin from 'bitcoinjs-lib';
import { describe, expect, it, vi } from 'vitest';
import { submitWithSigner } from '../../../../packages/core/src/sdk/submitWithSigner.js';
import { faithfulAtomicBuilds } from '../../../helpers/atomicBuild/faithfulBuild.js';
import {
    WALLET_POLICY_ACTIVATION_CASES,
    walletPolicyTicker,
} from '../../../helpers/walletPolicyActivations.js';

const MULTISIGN_PSBT = readFileSync(
    join(process.cwd(), 'test', 'fixtures', 'multisign-send.psbt.txt'), 'utf8').trim();

function multisignPsbtWithFee(feeSats) {
    const psbt = bitcoin.Psbt.fromBase64(MULTISIGN_PSBT);
    const tx = psbt.data.globalMap.unsignedTx.tx;
    const inputValue = bitcoin.Transaction.fromBuffer(psbt.data.inputs[0].nonWitnessUtxo)
        .outs[tx.ins[0].index].value;
    const fixedOutputs = tx.outs.slice(0, -1).reduce((sum, output) => sum + output.value, 0);
    tx.outs[tx.outs.length - 1].value = inputValue - fixedOutputs - feeSats;
    return psbt.toBase64();
}

function harness({
    network = 'regtest', chainId = `bitcoin-${network}`, blockHeight,
    fees, feePerKb = 4_300, customOutputs = [], tamperedBuilds = [],
}) {
    const responses = fees.map((fee, index) => ({
        psbt: multisignPsbtWithFee(fee),
        encoding: 'MULTISIGN',
        reservation: { id: `reservation-${index + 1}` },
    }));
    const createTx = vi.fn(async () => responses[Math.min(createTx.mock.calls.length - 1, responses.length - 1)]);
    const releaseInputs = vi.fn(async () => {});
    const broadcastTx = vi.fn(async () => ({}));
    const sdk = {
        encoder: { createTx, releaseInputs, broadcastTx },
        actions: { createAction: () => ({ actionString: 'DEPLOY|0|x|1', action: 'DEPLOY', version: 0 }) },
        wallet: { decomposePsbt: () => ({ inputs: [{}], outputs: [] }) },
        explorer: { coin: walletPolicyTicker(chainId) },
        getStatus: vi.fn(async () => ({
            last_block: { [walletPolicyTicker(chainId)]: blockHeight },
        })),
    };
    faithfulAtomicBuilds(sdk);
    const honestDecompose = sdk.wallet.decomposePsbt;
    sdk.wallet.decomposePsbt = (hex) => {
        const honest = honestDecompose(hex);
        if (!tamperedBuilds.includes(responses.findIndex((response) => response.psbt === hex))) return honest;
        return { ...honest, outputs: [...honest.outputs, {
            address: 'bcrt1qattacker', scriptPubKeyHex: `0014${'aa'.repeat(20)}`, scriptType: 'p2wpkh', value: 1_000,
        }] };
    };
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => ({ txHex: `TX(${psbtHex})`, txid: 'signed-txid' })),
    };
    const run = () => submitWithSigner({
        sdkRegistry: { get: () => sdk },
        chainRegistry: { get: () => ({
            id: chainId, coin: chainId.split('-')[0], networkKind: network, feeStrategy: { rbfSupported: true },
        }) },
        chainId,
        actionData: { action: 'DEPLOY', params: { VERSION: '0', CODE: 'x', GAS_LIMIT: '1' } },
        encoderOpts: { pubkey: 'pub', feePerKb, customOutputs },
        signer,
        signingPaths: [{ inputIndex: 0, path: 'm/0' }],
    });
    return { run, sdk, createTx, releaseInputs, broadcastTx, signer, responses, customOutputs };
}

describe('submitWithSigner atomic sigop-adjusted fee policy', () => {
    it('rebuilds and signs the funded retry above the gate', async () => {
        const h = harness({ fees: [2_300, 5_246] });
        await h.run();

        const rawVsize = bitcoin.Psbt.fromBase64(MULTISIGN_PSBT)
            .data.globalMap.unsignedTx.tx.virtualSize();
        expect(h.createTx).toHaveBeenCalledTimes(2);
        expect(h.createTx.mock.calls[1][0].feePerKb)
            .toBe(Math.ceil(4_300 * 1_220 / rawVsize));
        expect(h.releaseInputs).toHaveBeenCalledWith('reservation-1');
        expect(h.signer.signPsbt.mock.calls[0][0].psbtHex).toBe(h.responses[1].psbt);
    });

    it('keeps the first build byte-identical below the gate', async () => {
        const h = harness({ network: 'mainnet', fees: [2_300, 5_246] });
        await h.run();

        expect(h.createTx).toHaveBeenCalledOnce();
        expect(h.releaseInputs).not.toHaveBeenCalled();
        expect(h.signer.signPsbt.mock.calls[0][0].psbtHex).toBe(h.responses[0].psbt);
    });

    it.each(WALLET_POLICY_ACTIVATION_CASES)(
        'keeps the first %s build at height - 1 and rebuilds at the activation height',
        async (chainId, activation) => {
            const before = harness({ chainId, network: chainId.split('-')[1], blockHeight: activation - 1, fees: [2_300, 5_246] });
            await before.run();
            expect(before.createTx).toHaveBeenCalledOnce();
            expect(before.signer.signPsbt.mock.calls[0][0].psbtHex).toBe(before.responses[0].psbt);

            const active = harness({ chainId, network: chainId.split('-')[1], blockHeight: activation, fees: [2_300, 5_246] });
            await active.run();
            expect(active.createTx).toHaveBeenCalledTimes(2);
            expect(active.signer.signPsbt.mock.calls[0][0].psbtHex).toBe(active.responses[1].psbt);
        },
    );

    it('reads the height again for the second policy after a failed first read', async () => {
        const activation = WALLET_POLICY_ACTIVATION_CASES[0][1];
        const h = harness({
            chainId: 'bitcoin-mainnet',
            network: 'mainnet',
            blockHeight: activation,
            fees: [2_300, 5_246],
        });
        h.sdk.getStatus
            .mockRejectedValueOnce(new Error('temporary status failure'))
            .mockResolvedValueOnce({ last_block: { BTC: activation } });

        await h.run();

        expect(h.sdk.getStatus).toHaveBeenCalledTimes(2);
        expect(h.createTx).toHaveBeenCalledTimes(2);
        expect(h.signer.signPsbt.mock.calls[0][0].psbtHex).toBe(h.responses[1].psbt);
    });

    it('refuses a retry that still misses the selected rate before signing', async () => {
        const h = harness({ fees: [2_300, 2_301] });

        await expect(h.run()).rejects.toMatchObject({
            name: 'ComposedFeeRateError', chosenRate: 4.3, bestRate: 1.88,
        });
        expect(h.releaseInputs).toHaveBeenCalledWith('reservation-1');
        expect(h.releaseInputs).toHaveBeenCalledWith('reservation-2');
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    it('names an added output as tampering when it also lowers the fee rate', async () => {
        const h = harness({ fees: [2_300, 2_301], tamperedBuilds: [0, 1] });

        await expect(h.run()).rejects.toMatchObject({
            name: 'TamperDetectedError', message: expect.stringMatching(/1 output\(s\) you did not approve/),
        });
        expect(h.createTx).toHaveBeenCalledOnce();
        expect(h.releaseInputs.mock.calls).toEqual([['reservation-1']]);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    it.each([
        ['misses', 2_301],
        ['meets', 5_246],
    ])('names an output added only to a rebuild that %s the rate as tampering', async (_label, retryFee) => {
        const h = harness({ fees: [2_300, retryFee], tamperedBuilds: [1] });

        await expect(h.run()).rejects.toMatchObject({ name: 'TamperDetectedError' });
        expect(h.createTx).toHaveBeenCalledTimes(2);
        expect(h.releaseInputs.mock.calls).toEqual([['reservation-1'], ['reservation-2']]);
        expect(h.signer.signPsbt).not.toHaveBeenCalled();
        expect(h.broadcastTx).not.toHaveBeenCalled();
    });

    it('keeps caller-owned output arrays shared across the retry', async () => {
        const customOutputs = [{ address: 'bcrt1qdonation', value: 100 }];
        const h = harness({ fees: [2_300, 5_246], customOutputs });
        await h.run();

        expect(h.createTx.mock.calls[0][0].customOutputs).toBe(customOutputs);
        expect(h.createTx.mock.calls[1][0].customOutputs).toBe(customOutputs);
    });
});
