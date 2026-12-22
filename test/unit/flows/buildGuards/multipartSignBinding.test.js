// @vitest-environment node
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// The multi-part FILE flow decodes every encoder answer before the signer sees
// it: a funding split, piece commit or piece reveal the encoder padded with its
// own output or with another of the wallet's coins is refused unsigned.

import bitcoin from 'bitcoinjs-lib';
import { describe, expect, it, vi } from 'vitest';
import { publishMultipartFile } from '../../../../packages/core/src/flows/publishMultipartFile.js';

const SOURCE = {
    address: 'bcrt1qsource',
    publicKey: `02${'ab'.repeat(32)}`,
    derivationPath: "m/86'/1'/0'/0/0",
};
const HASH = 'cd'.repeat(32);
const ATTACKER = { address: 'bcrt1qattacker', value: 900000, scriptType: 'p2wpkh' };
const FOREIGN_TXID = 'ee'.repeat(32);
const SCRIPT = bitcoin.script.compile([Buffer.from([0x80, 0xfe, 0x01]), bitcoin.opcodes.OP_DROP, bitcoin.opcodes.OP_TRUE]);
const LEG = {
    address: null, scriptType: 'p2sh', value: 600,
    scriptPubKeyHex: bitcoin.payments.p2sh({ redeem: { output: SCRIPT } }).output.toString('hex'),
};
const CHANGE = { address: SOURCE.address, value: 100, scriptType: 'p2wpkh' };
const TAPROOT = { address: 'bcrt1ptaprootcommitment', value: 4000, scriptType: 'p2tr' };

function fakePlan() {
    const parts = [Uint8Array.of(1, 2), Uint8Array.of(3, 4)];
    return {
        parts: parts.map((rawData, partIndex) => ({
            partIndex, rawData, digest: (partIndex === 0 ? '11' : '22').repeat(32),
        })),
        fileHash: HASH,
        totalParts: 2,
        totalBytes: 4,
        compression: '',
        manifestParams: {
            fileHash: HASH, totalParts: 2, totalBytes: 4,
            name: 'art.bin', type: 'application/octet-stream', title: '', memo: '',
            gateTicker: '', encryptionMethod: '', keyHash: '', gateMinAmount: '', compression: '',
        },
    };
}

// What the SDK would decode each encoder answer to; `last` is the txid of the
// most recent signature, which a reveal spends.
function decodings(t, funding, last) {
    const fundingInput = { prevTxHash: funding?.txid, prevTxIndex: funding?.vout };
    const commitInputs = [fundingInput, ...(t.commitExtraInput ? [{ prevTxHash: FOREIGN_TXID, prevTxIndex: 1 }] : [])];
    const extra = (on) => (on ? [ATTACKER] : []);
    return {
        'standard-commit': { inputs: commitInputs, outputs: [LEG, CHANGE, ...extra(t.commitExtra)] },
        'standard-reveal': {
            inputs: [{ prevTxHash: last, prevTxIndex: 0, scriptType: 'p2sh', redeemScriptHex: SCRIPT.toString('hex') }],
            outputs: [{ address: SOURCE.address, value: 400 }, ...extra(t.revealExtra)],
        },
        'envelope-commit': { inputs: commitInputs, outputs: [TAPROOT, CHANGE, ...extra(t.commitExtra)] },
        'envelope-reveal': {
            inputs: [{ prevTxHash: last, prevTxIndex: 0 }],
            outputs: [{ address: SOURCE.address, value: 3500 }, ...extra(t.revealExtra)],
        },
    };
}

function harness(t = {}) {
    const decoded = new Map();
    let last = null;
    const encoder = {
        createTx: vi.fn(async (opts) => {
            if (opts.customOutputs) {
                const outputs = opts.customOutputs.map((output, vout) => ({
                    vout, ...output, scriptPubKey: `script-${vout}`,
                }));
                const requestedTotal = outputs.reduce((sum, output) => sum + Number(output.value), 0);
                decoded.set('funding-psbt', {
                    inputs: [{
                        prevTxHash: 'aa'.repeat(32),
                        prevTxIndex: 0,
                        value: t.fundingInputValue ?? requestedTotal + 100,
                    }],
                    outputs: t.fundingExtra ? [...outputs, ATTACKER] : outputs,
                });
                return { psbt: 'funding-psbt', outputs };
            }
            const all = decodings(t, opts.utxos[0], last);
            const lane = opts.encoding === 'TAPROOT' ? 'envelope' : 'standard';
            decoded.set(`${lane}-commit`, all[`${lane}-commit`]);
            if (lane === 'envelope') return { psbt: 'envelope-commit', revealPsbt: 'envelope-reveal', encoding: 'TAPROOT' };
            return { psbt: 'standard-commit', encoding: 'P2SH', carrierScripts: [SCRIPT.toString('hex')] };
        }),
        spendP2sh: vi.fn(async () => ({ psbt: 'standard-reveal' })),
        broadcastTx: vi.fn(async () => {}),
        getTxBlock: vi.fn(async () => ({ block_height: 12 })),
        getUTXOs: vi.fn(async () => ({ utxos: [] })),
    };
    const sdk = {
        encoder,
        actions: { createAction: vi.fn(({ params }) => ({ actionString: JSON.stringify(params) })) },
        wallet: { decomposePsbt: vi.fn((psbt) => decoded.get(psbt) ?? decodings(t, null, last)[psbt]) },
        decoder: {},
        config: { network: 'regtest' },
    };
    let signedNumber = 0;
    const signer = {
        kind: 'software',
        signPsbt: vi.fn(async ({ psbtHex }) => {
            signedNumber += 1;
            const id = signedNumber.toString(16).padStart(2, '0');
            last = id.repeat(32);
            return { psbtHex, txid: last, txHex: `${id}aa` };
        }),
    };
    return { encoder, sdk, signer, vault: memoryVault() };
}

function memoryVault() {
    const rows = new Map();
    return {
        pendingFileUploads: {
            put: vi.fn(async (record) => { rows.set(record.id, structuredClone(record)); }),
            get: vi.fn(async (id) => (rows.has(id) ? structuredClone(rows.get(id)) : null)),
        },
    };
}

function options(h, lane = 'standard') {
    return {
        vault: h.vault,
        walletId: 'wallet-1',
        chainId: 'bitcoin-regtest',
        from: SOURCE,
        bytes: Uint8Array.of(7, 8, 9),
        meta: { name: 'art.bin', type: 'application/octet-stream' },
        signer: h.signer,
        sdkRegistry: { get: () => h.sdk },
        lane,
        buildMode: 'one_call',
        rate: 1,
        outputFloor: 100,
        sizes: { envelopePairVbytes: () => 8, standardPairBytes: () => 8 },
        planMultipartFile: vi.fn(async () => fakePlan()),
        sleep: vi.fn(async () => {}),
    };
}

function signedPsbts(h) {
    return h.signer.signPsbt.mock.calls.map(([args]) => args.psbtHex);
}

async function failure(h, lane) {
    return publishMultipartFile(options(h, lane)).then(() => null, (error) => error);
}

describe('multipart FILE funding and standard pieces are bound before signing', () => {
    it('refuses a funding split that also pays an output the upload never asked for', async () => {
        const h = harness({ fundingExtra: true });
        const outcome = await failure(h);
        expect(outcome).toMatchObject({ name: 'TamperDetectedError' });
        expect(outcome.details.reason).toBe('pays-unrequested-output');
        expect(signedPsbts(h)).not.toContain('funding-psbt');
        expect(h.encoder.broadcastTx).not.toHaveBeenCalled();
    });

    it('refuses a no-change funding split whose input surplus would become miner fee', async () => {
        const h = harness({ fundingInputValue: 100_000 });
        const outcome = await failure(h);

        expect(outcome).toMatchObject({
            name: 'TamperDetectedError',
            details: { reason: 'fee-over-ceiling' },
        });
        expect(signedPsbts(h)).not.toContain('funding-psbt');
        expect(h.encoder.broadcastTx).not.toHaveBeenCalled();
    });

    it('signs an honest funding split, piece commit and piece reveal', async () => {
        const h = harness();
        await publishMultipartFile(options(h)).catch(() => null);
        expect(signedPsbts(h).slice(0, 3)).toEqual(['funding-psbt', 'standard-commit', 'standard-reveal']);
    });

    it('refuses a piece commit that spends another wallet coin beside its funding output', async () => {
        const h = harness({ commitExtraInput: true });
        const outcome = await failure(h);
        expect(outcome.details.reason).toBe('spends-unplanned-input');
        expect(signedPsbts(h)).toEqual(['funding-psbt']);
        expect(h.encoder.spendP2sh).not.toHaveBeenCalled();
    });

    it('refuses a piece reveal that pays an output beside wallet change', async () => {
        const h = harness({ revealExtra: true });
        const outcome = await failure(h);
        expect(outcome).toMatchObject({ name: 'RevealOutputsRefusedError' });
        expect(signedPsbts(h)).toEqual(['funding-psbt', 'standard-commit']);
        expect(h.encoder.broadcastTx).not.toHaveBeenCalledWith(expect.stringMatching(/^03/));
    });
});

describe('multipart FILE envelope pieces are bound before signing', () => {
    it('signs an honest envelope commit and its reveal', async () => {
        const h = harness();
        await publishMultipartFile(options(h, 'envelope')).catch(() => null);
        expect(signedPsbts(h).slice(0, 3)).toEqual(['funding-psbt', 'envelope-commit', 'envelope-reveal']);
    });

    it('refuses an envelope commit that pays an output beside change and the commitment', async () => {
        const h = harness({ commitExtra: true });
        const outcome = await failure(h, 'envelope');
        expect(outcome.details.reason).toBe('pays-unrequested-output');
        expect(signedPsbts(h)).toEqual(['funding-psbt']);
    });

    it('refuses an envelope reveal that pays an output beside wallet change', async () => {
        const h = harness({ revealExtra: true });
        const outcome = await failure(h, 'envelope');
        expect(outcome.details.reason).toBe('pays-unrequested-output');
        expect(signedPsbts(h)).toEqual(['funding-psbt', 'envelope-commit']);
    });
});
