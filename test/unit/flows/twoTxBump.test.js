// @vitest-environment node

// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import bitcoin from 'bitcoinjs-lib';
import { ctr } from '@noble/ciphers/aes';
import { describe, expect, it, vi } from 'vitest';
import * as cpfpPlan from '../../../packages/core/src/flows/cpfpPlan.js';
import * as rbfPlan from '../../../packages/core/src/flows/rbfPlan.js';
import * as replacementBuild from '../../../packages/core/src/flows/replacementBuild.js';

const { planCpfpChild } = cpfpPlan;
const { planRbfReplacement, planSpeedUp } = rbfPlan;
const { assertStoredRevealReplacement } = replacementBuild;

const NETWORK = bitcoin.networks.regtest;
const BTC = { dustThreshold: 546, supportsSegwit: true };
const SOURCE = 'bcrt1qwallet';
const SPK = `0014${'33'.repeat(20)}`;
const COMMIT = 'cc'.repeat(32);
const REVEAL = 'dd'.repeat(32);
const SPENT = '55'.repeat(32);
const FREE = '77'.repeat(32);

const reveal = ({ change = 546 } = {}) => ({
    inputs: [{
        prevTxHash: COMMIT, prevTxIndex: 0, sequence: 0xfffffffd, value: change + 546,
        scriptPubKeyHex: `a914${'66'.repeat(20)}87`,
    }],
    outputs: [
        { address: null, scriptType: 'nulldata', value: 0, scriptPubKeyHex: '6a0450325348' },
        { address: SOURCE, scriptType: 'p2wpkh', value: change, scriptPubKeyHex: SPK },
    ],
});

const funding = (txid, vout, value = 50_000) => ({
    txid, vout, value, scriptPubKey: SPK, confirmations: 3,
});

describe('CPFP funding never reuses a coin a pending wallet transaction spends', () => {
    it('skips a listed outpoint named in excludeOutpoints', () => {
        const plan = planCpfpChild({
            parentTxid: REVEAL, parent: reveal(), sourceAddress: SOURCE, feeRate: 5, parentVbytes: 298,
            network: BTC,
            fundingUtxos: [funding(SPENT, 1), funding(FREE, 0)],
            excludeOutpoints: [`${SPENT}:1`],
        });
        expect(plan.encoderOpts.utxos.map((u) => `${u.txid}:${u.vout}`)).toEqual([`${REVEAL}:1`, `${FREE}:0`]);
    });

    it('skips an outpoint the parent itself spends', () => {
        const plan = planCpfpChild({
            parentTxid: REVEAL, parent: reveal(), sourceAddress: SOURCE, feeRate: 5, parentVbytes: 298,
            network: BTC,
            fundingUtxos: [funding(COMMIT, 0), funding(FREE, 0)],
        });
        expect(plan.encoderOpts.utxos.map((u) => u.txid)).toEqual([REVEAL, FREE]);
    });

    it('collects the inputs of every pending transaction, signed bytes and plans alike', () => {
        const tx = new bitcoin.Transaction();
        tx.addInput(Buffer.from(SPENT, 'hex').reverse(), 1, 0xfffffffd);
        tx.addOutput(Buffer.from(SPK, 'hex'), 1000);
        const spent = cpfpPlan.pendingSpentOutpoints({
            txHexes: [tx.toHex(), 'not-hex'],
            decomposed: [reveal(), null],
        });
        expect(spent).toEqual(expect.arrayContaining([`${SPENT}:1`, `${COMMIT}:0`]));
        expect(spent).toHaveLength(2);
    });

    it('planSpeedUp forwards the exclusions to its CPFP branch', () => {
        const planned = planSpeedUp({
            conflict: reveal(), parentTxid: REVEAL, sourceAddress: SOURCE, feeRate: 5, transactionBytes: 298,
            network: BTC,
            fundingUtxos: [funding(SPENT, 1), funding(FREE, 0)],
            excludeOutpoints: [`${SPENT}:1`],
        });
        expect(planned.method).toBe('cpfp');
        expect(planned.plan.encoderOpts.utxos.map((u) => u.txid)).toEqual([REVEAL, FREE]);
    });
});

describe('Speed up of a reveal whose change cannot fund a replacement', () => {
    it('names the replacement refusal on the CPFP plan', () => {
        const planned = planSpeedUp({
            conflict: reveal(), parentTxid: REVEAL, sourceAddress: SOURCE, feeRate: 5, transactionBytes: 298,
            network: BTC, fundingUtxos: [funding(FREE, 0)],
        });
        expect(planned.method).toBe('cpfp');
        expect(planned.rbfRefusal).toMatch(/^planRbfReplacement: replacement fee consumes every input$/);
    });

    it('names the replacement refusal on an unfunded CPFP refusal too', () => {
        let caught;
        try {
            planSpeedUp({
                conflict: reveal(), parentTxid: REVEAL, sourceAddress: SOURCE, feeRate: 5, transactionBytes: 298,
                network: BTC,
            });
        } catch (err) { caught = err; }
        expect(caught).toBeInstanceOf(cpfpPlan.CpfpPlanError);
        expect(caught.rbfRefusal).toMatch(/^planRbfReplacement: replacement fee consumes every input$/);
    });
});

describe('CPFP package rate counts an unconfirmed commit', () => {
    it('pays for a low-fee commit the reveal spends so the whole package reaches the rate', () => {
        const ancestor = { txid: COMMIT, vbytes: 142, feeSats: '546' };
        const plan = planCpfpChild({
            parentTxid: REVEAL, parent: reveal({ change: 20_000 }), sourceAddress: SOURCE, feeRate: 5,
            parentVbytes: 298, network: BTC, ancestors: [ancestor],
        });
        const child = plan.childVbytes;
        const packageFee = BigInt(plan.parentFeeSats) + BigInt(plan.childFeeSats) + 546n;
        expect(Number(packageFee)).toBeGreaterThanOrEqual(5 * (142 + 298 + child));
        expect(plan.ancestorVbytes).toBe(142);
        expect(plan.ancestorFeeSats).toBe('546');
    });

    it('ignores an ancestor the parent does not spend or one already above the rate', () => {
        const base = planCpfpChild({
            parentTxid: REVEAL, parent: reveal({ change: 20_000 }), sourceAddress: SOURCE, feeRate: 5,
            parentVbytes: 298, network: BTC,
        });
        const plan = planCpfpChild({
            parentTxid: REVEAL, parent: reveal({ change: 20_000 }), sourceAddress: SOURCE, feeRate: 5,
            parentVbytes: 298, network: BTC,
            ancestors: [{ txid: FREE, vbytes: 100, feeSats: '10' }, { txid: COMMIT, vbytes: 142, feeSats: '5000' }],
        });
        expect(plan.childFeeSats).toBe(base.childFeeSats);
    });

    it('sizes an ancestor from its transaction and decomposed plan', () => {
        const tx = new bitcoin.Transaction();
        tx.version = 2;
        tx.addInput(Buffer.from(SPENT, 'hex').reverse(), 1, 0xfffffffd);
        tx.ins[0].witness = [Buffer.alloc(72), Buffer.alloc(33)];
        tx.addOutput(Buffer.from(SPK, 'hex'), 9_000);
        const decomposed = {
            inputs: [{ prevTxHash: SPENT, prevTxIndex: 1, value: 9_600, scriptPubKeyHex: SPK }],
            outputs: [{ address: SOURCE, value: 9_000, scriptPubKeyHex: SPK }],
        };
        const ancestor = cpfpPlan.cpfpAncestor({ txid: COMMIT, decomposed, transaction: tx });
        expect(ancestor).toEqual({ txid: COMMIT, vbytes: tx.virtualSize(), feeSats: '600' });
    });
});

describe('commit replacement pays for the reveal it evicts', () => {
    const commit = () => ({
        inputs: [{
            prevTxHash: SPENT, prevTxIndex: 0, sequence: 0xfffffffd, value: 100_000,
            scriptPubKeyHex: SPK,
        }],
        outputs: [
            { address: null, scriptType: 'p2sh', value: 1_092, scriptPubKeyHex: `a914${'66'.repeat(20)}87` },
            { address: SOURCE, scriptType: 'p2wpkh', value: 98_362, scriptPubKeyHex: SPK },
        ],
    });

    it('adds the evicted descendant fee to the BIP-125 minimum', () => {
        const base = planRbfReplacement({
            strategy: 'speedup', conflict: commit(), sourceAddress: SOURCE, transactionBytes: 142,
        });
        const plan = planRbfReplacement({
            strategy: 'speedup', conflict: commit(), sourceAddress: SOURCE, transactionBytes: 142,
            descendantFeeSats: '546',
        });
        expect(BigInt(plan.replacementFeeSats) - BigInt(base.replacementFeeSats)).toBe(546n);
    });
});

describe('replacement action recovery by carrier', () => {
    const outputs = [{ address: null, scriptType: 'nulldata', scriptPubKeyHex: '6a0100', value: 0 }];

    it('decodes an OP_RETURN or MULTISIGN template even when a carrier is stored', () => {
        for (const carrier of ['OP_RETURN', 'MULTISIGN', null]) {
            const decode = vi.fn(() => ({ ok: true, actionString: 'SEND|0|XCHAIN|1|x' }));
            expect(replacementBuild.recoverReplacementActionString({
                carrier, template: { outputs }, templatePsbtHex: 'psbt', decodeActionStringFromPsbt: decode,
            })).toBe('SEND|0|XCHAIN|1|x');
            expect(decode).toHaveBeenCalledWith('psbt');
        }
    });

    it('never decodes a two-transaction reveal, which is checked by structure instead', () => {
        for (const carrier of ['P2SH', 'P2WSH', 'TAPROOT']) {
            const decode = vi.fn(() => ({ ok: false, reason: 'UNSUPPORTED' }));
            expect(replacementBuild.recoverReplacementActionString({
                carrier, template: { outputs }, templatePsbtHex: 'psbt', decodeActionStringFromPsbt: decode,
            })).toBeNull();
            expect(decode).not.toHaveBeenCalled();
        }
    });

    it('refuses an inline template whose action cannot be recovered', () => {
        expect(() => replacementBuild.recoverReplacementActionString({
            carrier: 'OP_RETURN', template: { outputs }, templatePsbtHex: 'psbt',
            decodeActionStringFromPsbt: () => ({ ok: false, reason: 'BAD' }),
        })).toThrow(/original action could not be recovered/);
    });
});

describe('stored P2SH reveal replacement keeps its data scripts', () => {
    const REDEEM = `21${'02'.repeat(33)}ad${'4c20'}${'ab'.repeat(32)}75`;
    const commit = {
        inputs: [],
        outputs: [{ address: '2Ncommitleg', scriptType: 'p2sh', value: 1_092, scriptPubKeyHex: `a914${'66'.repeat(20)}87` }],
    };
    const revealShape = (redeemScriptHex) => ({
        inputs: [{
            prevTxHash: COMMIT, prevTxIndex: 0, sequence: 0xfffffffd, value: 1_092,
            scriptType: 'p2sh', redeemScriptHex, scriptPubKeyHex: `a914${'66'.repeat(20)}87`,
        }],
        outputs: [
            { address: null, scriptType: 'nulldata', value: 0, scriptPubKeyHex: '6a0450325348' },
            { address: SOURCE, scriptType: 'p2wpkh', value: 300, scriptPubKeyHex: SPK },
        ],
    });
    const sdkFor = (shapes) => ({ wallet: { decomposePsbt: (hex) => shapes[hex] } });
    const args = (shapes) => ({
        carrier: 'P2SH', sdk: sdkFor(shapes), commitPsbtHex: 'commit', commitTxid: COMMIT,
        originalRevealPsbtHex: 'original', replacementRevealPsbtHex: 'replacement',
        ownAddresses: [SOURCE], chainId: 'bitcoin-regtest', network: NETWORK, networkName: 'regtest',
    });

    it('accepts a replacement that spends the same legs with the same redeem scripts', () => {
        expect(() => assertStoredRevealReplacement(args({
            commit, original: revealShape(REDEEM), replacement: revealShape(REDEEM),
        }))).not.toThrow();
    });

    it('refuses a replacement whose redeem script differs from the stored reveal', () => {
        expect(() => assertStoredRevealReplacement(args({
            commit, original: revealShape(REDEEM), replacement: revealShape(`${REDEEM.slice(0, -4)}cd75`),
        }))).toThrow(/data script/);
    });

    it('refuses a stored reveal that has lost its data scripts', () => {
        expect(() => assertStoredRevealReplacement(args({
            commit, original: revealShape(null), replacement: revealShape(REDEEM),
        }))).toThrow(/data script/);
    });
});

describe('stored TAPROOT reveal replacement checks the stored action', () => {
    const OWN = bitcoin.payments.p2wpkh({ hash: Buffer.alloc(20, 0x44), network: NETWORK }).address;
    const COMMIT_SPK = `5120${'77'.repeat(32)}`;
    const leaf = (byte) => ({
        leafVersion: 0xc0,
        script: Buffer.concat([Buffer.from([0x20]), Buffer.alloc(32, 0x11), Buffer.from([0xac, 0x00, 0x63, 0x01, byte, 0x68])]),
        controlBlock: Buffer.concat([Buffer.from([0xc0]), Buffer.alloc(32, 0x22)]),
    });
    const psbtHex = ({ withLeaf = true, leafByte = 0x01, outValue = 9_000 } = {}) => {
        const psbt = new bitcoin.Psbt({ network: NETWORK });
        psbt.addInput({
            hash: Buffer.from(COMMIT, 'hex').reverse(), index: 0, sequence: 0xfffffffd,
            witnessUtxo: { script: Buffer.from(COMMIT_SPK, 'hex'), value: 10_000 },
            ...(withLeaf ? { tapInternalKey: Buffer.alloc(32, 0x22), tapLeafScript: [leaf(leafByte)] } : {}),
        });
        psbt.addOutput({ address: OWN, value: outValue });
        return psbt.toHex();
    };
    const shape = (outValue) => ({
        inputs: [{ prevTxHash: COMMIT, prevTxIndex: 0, value: 10_000, scriptPubKeyHex: COMMIT_SPK }],
        outputs: [{ address: OWN, value: outValue, scriptPubKeyHex: SPK }],
    });
    const commit = { inputs: [], outputs: [{ address: 'bcrt1pcommit', value: 10_000, scriptPubKeyHex: COMMIT_SPK }] };
    const run = ({ original, replacement, decode, actionString }) => assertStoredRevealReplacement({
        carrier: 'TAPROOT',
        sdk: {
            wallet: {
                decomposePsbt: (hex) => (hex === 'commit' ? commit : shape(hex === original ? 9_000 : 8_800)),
            },
            decoder: { decodeActionFromPsbt: decode },
        },
        commitPsbtHex: 'commit', commitTxid: COMMIT,
        originalRevealPsbtHex: original, replacementRevealPsbtHex: replacement,
        ownAddresses: [OWN], chainId: 'bitcoin-regtest', network: NETWORK, networkName: 'regtest',
        ...(actionString ? { actionString } : {}),
    });

    it('takes the expected action from the stored reveal, not from the replacement', () => {
        const original = psbtHex();
        const replacement = psbtHex({ outValue: 8_800 });
        const decode = (hex) => ({ ok: true, actionString: hex === original ? 'SEND|0|XCHAIN|1|a' : 'SEND|0|XCHAIN|9|b' });
        expect(() => run({ original, replacement, decode })).toThrow(/REVEAL_ACTION_MISMATCH/);
    });

    it('passes a byte-identical leaf whose stored action decodes the same', () => {
        const original = psbtHex();
        const replacement = psbtHex({ outValue: 8_800 });
        const decode = () => ({ ok: true, actionString: 'SEND|0|XCHAIN|1|a' });
        expect(() => run({ original, replacement, decode })).not.toThrow();
    });

    it('passes a self-composed multi-leg SEND the decoder refuses when the stored action is given', () => {
        const original = psbtHex();
        const replacement = psbtHex({ outValue: 8_800 });
        const decode = () => ({ ok: false, reason: 'MULTI_LEG_UNSUPPORTED' });
        expect(() => run({ original, replacement, decode, actionString: 'SEND|1|XCHAIN|1|a|XCHAIN|2|b' })).not.toThrow();
    });

    it('passes a byte-identical multi-leg SEND leaf with no stored action string, as the host calls it', () => {
        const original = psbtHex();
        const replacement = psbtHex({ outValue: 8_800 });
        const decode = () => ({ ok: false, reason: 'MULTI_LEG_UNSUPPORTED' });
        expect(() => run({ original, replacement, decode })).not.toThrow();
    });

    it('refuses a refusal the stored reveal does not share', () => {
        const original = psbtHex();
        const replacement = psbtHex({ outValue: 8_800 });
        const decode = (hex) => ({ ok: false, reason: hex === original ? 'MULTI_LEG_UNSUPPORTED' : 'BATCH_UNSUPPORTED' });
        expect(() => run({ original, replacement, decode })).toThrow(/REVEAL_ACTION_MISMATCH/);
    });

    it('refuses a stored reveal with no Taproot leaf to compare', () => {
        const original = psbtHex({ withLeaf: false });
        const replacement = psbtHex({ withLeaf: false, outValue: 8_800 });
        const decode = () => ({ ok: true, actionString: 'SEND|0|XCHAIN|1|a' });
        expect(() => run({ original, replacement, decode })).toThrow(/Taproot leaf/);
    });

    it('refuses a replacement whose leaf differs from the stored reveal', () => {
        const original = psbtHex();
        const replacement = psbtHex({ leafByte: 0x02, outValue: 8_800 });
        const decode = () => ({ ok: true, actionString: 'SEND|0|XCHAIN|1|a' });
        expect(() => run({ original, replacement, decode })).toThrow(/Taproot carrier/);
    });
});

describe('reveal rebuilt on a replaced commit re-keys its marker', () => {
    const NEW_COMMIT = 'ee'.repeat(32);
    const keystream = (txid) => ctr(new TextEncoder().encode(txid.slice(0, 16)), new TextEncoder().encode(txid.slice(16, 32)));
    const marker = (txid, text = 'XCHNp2wsh') => Buffer.concat([
        Buffer.from([0x6a, text.length]), Buffer.from(keystream(txid).encrypt(new TextEncoder().encode(text))),
    ]);
    const WITNESS_SCRIPT = Buffer.from(`4c20${'ab'.repeat(32)}75${'51'}`, 'hex');
    const LEG_SPK = Buffer.concat([Buffer.from([0x00, 0x20]), bitcoin.crypto.sha256(WITNESS_SCRIPT)]);
    const storedReveal = (markerScript) => {
        const psbt = new bitcoin.Psbt({ network: NETWORK });
        psbt.addInput({
            hash: COMMIT, index: 0, sequence: 0xfffffffd,
            witnessUtxo: { script: LEG_SPK, value: 1_092 }, witnessScript: WITNESS_SCRIPT,
        });
        psbt.addOutput({ script: markerScript, value: 0 });
        psbt.addOutput({ script: Buffer.from(SPK, 'hex'), value: 546 });
        return psbt.toHex();
    };
    const plaintext = (psbtHex, txid) => {
        const out = bitcoin.Psbt.fromHex(psbtHex, { network: NETWORK }).txOutputs[0].script;
        return new TextDecoder().decode(keystream(txid).decrypt(out.subarray(2)));
    };

    it('re-encrypts the marker under the replacement commit txid', () => {
        const rebuilt = replacementBuild.rebuildRevealPsbt({
            revealPsbtHex: storedReveal(marker(COMMIT)), replacementCommitTxid: NEW_COMMIT, network: NETWORK,
        });
        expect(plaintext(rebuilt, NEW_COMMIT)).toBe('XCHNp2wsh');
        expect(bitcoin.Psbt.fromHex(rebuilt, { network: NETWORK }).data.inputs[0].witnessScript).toEqual(WITNESS_SCRIPT);
    });

    it('keeps the marker bytes when the commit is unchanged', () => {
        const stored = storedReveal(marker(COMMIT));
        const rebuilt = replacementBuild.rebuildRevealPsbt({
            revealPsbtHex: stored, replacementCommitTxid: COMMIT, network: NETWORK,
        });
        expect(plaintext(rebuilt, COMMIT)).toBe('XCHNp2wsh');
    });

    it('refuses a reveal whose marker is still keyed to the replaced commit', () => {
        const commitShape = {
            inputs: [],
            outputs: [{ address: null, scriptType: 'p2wsh', value: 1_092, scriptPubKeyHex: LEG_SPK.toString('hex') }],
        };
        const revealShape = (txid, markerScript) => ({
            inputs: [{
                prevTxHash: txid, prevTxIndex: 0, sequence: 0xfffffffd, value: 1_092, scriptType: 'p2wsh',
                witnessScriptHex: WITNESS_SCRIPT.toString('hex'), scriptPubKeyHex: LEG_SPK.toString('hex'),
            }],
            outputs: [
                { address: null, scriptType: 'nulldata', value: 0, scriptPubKeyHex: markerScript.toString('hex') },
                { address: SOURCE, scriptType: 'p2wpkh', value: 546, scriptPubKeyHex: SPK },
            ],
        });
        const shapes = {
            commit: commitShape,
            original: revealShape(COMMIT, marker(COMMIT)),
            stale: revealShape(NEW_COMMIT, marker(COMMIT)),
            rekeyed: revealShape(NEW_COMMIT, marker(NEW_COMMIT)),
        };
        const check = (replacementRevealPsbtHex) => assertStoredRevealReplacement({
            carrier: 'P2WSH', sdk: { wallet: { decomposePsbt: (hex) => shapes[hex] } },
            commitPsbtHex: 'commit', commitTxid: NEW_COMMIT, originalRevealPsbtHex: 'original',
            replacementRevealPsbtHex, ownAddresses: [SOURCE], chainId: 'bitcoin-regtest',
            network: NETWORK, networkName: 'regtest',
        });
        expect(() => check('stale')).toThrow(/marker/);
        expect(() => check('rekeyed')).not.toThrow();
    });
});
