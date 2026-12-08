// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// A KEY_PROOF the staking form signed on the device travels in params, so the
// flows keep it only when it verifies for the exact source, chain and action,
// and drop it from actions that carry no proof slot.

import { describe, expect, it } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

import {
    keyProofMessage,
    keyProofRequired,
    parseSigningKeySecret,
    signKeyProof,
    withKeyProof,
} from '../../../packages/core/src/flows/signingKeyCheck.js';
import { defaultRegistry } from '../../../packages/core/src/registry/index.js';

const SEED = new Uint8Array(32).fill(1);
const SEED_HEX = bytesToHex(SEED);
const PUBKEY = bytesToHex(ed25519.getPublicKey(SEED));
const SOURCE = 'bcrt1qtestsource0000000000000000000000000';
const VECTOR_SIGNATURE = '2ba151b683ee137e1cc6add5ee8f621862fb7eafa5fc5f74226c3c244093e1dfc25991f6dc666d8c7093dd452c176236f2e5fb59717e9df3d0cd9a9be94b7d08';

const stakeContext = (overrides = {}) => ({
    chainRegistry: defaultRegistry(),
    chainId: 'bitcoin-regtest',
    source: SOURCE,
    action: 'STAKE',
    version: '1',
    pubkeyField: 'SIGNING_PUBKEY',
    ...overrides,
});

describe('key proof signed before the flow runs', () => {
    it('signs the shared STAKE v1 vector from the message fields alone', () => {
        const context = { networkKind: 'regtest', coin: 'BTC', source: SOURCE, action: 'STAKE', version: '1' };
        expect(keyProofMessage(context)).toBe(`XCHAIN-KEY-PROOF|1|regtest|BTC|${SOURCE}|STAKE|1`);
        expect(signKeyProof(SEED_HEX, PUBKEY.toUpperCase(), context)).toBe(VECTOR_SIGNATURE);
    });

    it('refuses to sign for a public key the seed does not control', () => {
        const context = { networkKind: 'regtest', coin: 'BTC', source: SOURCE, action: 'STAKE', version: '1' };
        expect(() => signKeyProof(SEED_HEX, 'ab'.repeat(32), context)).toThrow(/does not match/);
    });

    it('keeps a supplied proof that verifies for this source and action', () => {
        const params = { VERSION: '1', AMOUNT: '1', SIGNING_PUBKEY: PUBKEY, KEY_PROOF: VECTOR_SIGNATURE.toUpperCase() };
        expect(withKeyProof(params, stakeContext())).toEqual({ ...params, KEY_PROOF: VECTOR_SIGNATURE });
    });

    it('refuses a supplied proof signed for another source', () => {
        const params = { VERSION: '1', AMOUNT: '1', SIGNING_PUBKEY: PUBKEY, KEY_PROOF: VECTOR_SIGNATURE };
        expect(() => withKeyProof(params, stakeContext({ source: 'bcrt1qsomeoneelse' })))
            .toThrow(/key proof does not verify for SIGNING_PUBKEY/);
    });

    it('refuses a supplied proof that is not a signature', () => {
        const params = { VERSION: '1', AMOUNT: '1', SIGNING_PUBKEY: PUBKEY, KEY_PROOF: 'zz' };
        expect(() => withKeyProof(params, stakeContext())).toThrow(/does not verify/);
    });

    it('drops a supplied proof from an action that has no proof slot', () => {
        const params = { VERSION: '2', AMOUNT: '1', SIGNING_PUBKEY: PUBKEY, KEY_PROOF: VECTOR_SIGNATURE };
        expect(withKeyProof(params, stakeContext({ applies: false, version: '2' })))
            .toEqual({ VERSION: '2', AMOUNT: '1', SIGNING_PUBKEY: PUBKEY });
    });

    it('verifies a contract proof over the target contract and tick', () => {
        const message = `XCHAIN-KEY-PROOF|1|regtest|BTC|${SOURCE}|STAKE|3|7|GOLD`;
        const proof = bytesToHex(ed25519.sign(utf8ToBytes(message), SEED));
        const params = { VERSION: '3', AMOUNT: '1', SIGNING_PUBKEY: PUBKEY, TARGET_CONTRACT_INDEX: '7', TICK: 'GOLD', KEY_PROOF: proof };
        const context = stakeContext({ version: '3', targetContractIndex: '7', tick: 'GOLD' });
        expect(withKeyProof(params, context).KEY_PROOF).toBe(proof);
        expect(() => withKeyProof(params, { ...context, tick: 'SILVER' })).toThrow(/does not verify/);
    });
});

describe('signing key secret entry and the activation table', () => {
    it('reads a bare seed or the SIGNING_PRIVKEY_SECRET line of a key file', () => {
        expect(parseSigningKeySecret(`  ${SEED_HEX.toUpperCase()}\n`)).toBe(SEED_HEX);
        expect(parseSigningKeySecret(`SIGNING_PUBKEY=${PUBKEY}\nSIGNING_PRIVKEY_SECRET=${SEED_HEX}\n`)).toBe(SEED_HEX);
        expect(parseSigningKeySecret(PUBKEY.slice(2))).toBeNull();
        expect(parseSigningKeySecret(undefined)).toBeNull();
    });

    it('requires the proof on every chain the indexer schedules it for', () => {
        for (const coin of ['bitcoin', 'litecoin', 'dogecoin']) {
            for (const network of ['mainnet', 'testnet', 'regtest']) {
                expect(keyProofRequired(`${coin}-${network}`)).toBe(true);
            }
        }
        expect(keyProofRequired('unknown-chain')).toBe(false);
        expect(keyProofRequired('bitcoin-mainnet', {})).toBe(false);
    });
});
