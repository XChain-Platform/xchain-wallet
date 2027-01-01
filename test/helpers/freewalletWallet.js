// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// Real vaults, signers and SDK over a stand-in explorer, for the tests that
// compare this wallet with FreeWallet's own addresses.

import { createRequire } from 'node:module';
import { Psbt, Transaction, crypto as bcrypto, payments, script as bscript } from 'bitcoinjs-lib';
import { defaultRegistry } from '../../packages/core/src/registry/index.js';
import { adaptXChainSDK } from '../../packages/core/src/sdk/defaultFactory.js';
import { SDKRegistry } from '../../packages/core/src/sdk/SDKRegistry.js';
import { Vault } from '../../packages/core/src/storage/Vault.js';
import { InMemoryBackend } from '../../packages/core/src/storage/backend.js';
import { resolveSdkDeep } from './sdkDeepPaths.js';

const require = createRequire(import.meta.url);
const { XChainSDK } = require('xchain-sdk');
const ecc = createRequire(resolveSdkDeep('wallet').filename)('@bitcoinerlab/secp256k1');

export const freewallet = require('../fixtures/freewallet/addresses.json');
export const wallet103 = require('../fixtures/freewallet/wallet-1.0.3.json');

export const PASSWORD = 'example-wallet-password';
export const BACKUP_PASSWORD = 'example-backup-password';
export const KDF = {
    algorithm: 'argon2id', salt: Buffer.alloc(16, 7).toString('base64'), iterations: 1, memory: 8192, parallelism: 1,
};
export const chainRegistry = defaultRegistry();
const realSdks = new SDKRegistry({
    chainRegistry, sdkFactory: adaptXChainSDK(XChainSDK), rateLimiter: null,
});

const NETWORKS = {
    'bitcoin-mainnet': {
        messagePrefix: '\x18Bitcoin Signed Message:\n', bech32: 'bc', bip32: { public: 0x0488b21e, private: 0x0488ade4 },
        pubKeyHash: 0x00, scriptHash: 0x05, wif: 0x80,
    },
    'litecoin-mainnet': {
        messagePrefix: '\x19Litecoin Signed Message:\n', bech32: 'ltc', bip32: { public: 0x019da462, private: 0x019d9cfe },
        pubKeyHash: 0x30, scriptHash: 0x32, wif: 0xb0,
    },
    'dogecoin-mainnet': {
        messagePrefix: '\x19Dogecoin Signed Message:\n', bech32: 'doge', bip32: { public: 0x02facafd, private: 0x02fac398 },
        pubKeyHash: 0x1e, scriptHash: 0x16, wif: 0x9e,
    },
};

/** The four phrases of one kind: 'old word list' or 'BIP39'. */
export function vectorsOfKind(phraseKind) {
    return freewallet.vectors.filter((vector) => vector.phraseKind === phraseKind);
}

/**
 * SDKs whose keys and signing are real and whose explorer is this stand-in.
 * `history(address)` answers the single read and `used(address)` the batch read.
 */
export function standInSdks({ history = async () => [], used = () => false } = {}) {
    const batchReads = [];
    return {
        batchReads,
        get(chainId) {
            const real = realSdks.get(chainId);
            return {
                wallet: real.wallet,
                auth: real.auth,
                explorer: { getHistory: history },
                async getBalancesBatch(addresses) {
                    batchReads.push({ chainId, addresses: addresses.slice() });
                    return Object.fromEntries(addresses.map((address) => [address, batchBody(address, used(address))]));
                },
            };
        },
    };
}

function batchBody(address, isUsed) {
    const amount = isUsed ? '0.5' : '0';
    return {
        balances: { data: [], total: 0 },
        address: {
            address,
            balances: { confirmed: amount, pending: '0', received: amount },
            utxos: { confirmed: isUsed ? 1 : 0, pending: 0 },
            tracker_available: true,
        },
    };
}

export async function emptyVault() {
    const vault = new Vault({
        backend: new InMemoryBackend(), masterKey: new Uint8Array(32).fill(9), autoSave: false,
    });
    await vault.open();
    return vault;
}

/** A vault holding the records the 1.0.3 release wrote. */
export async function vaultFrom103() {
    const vault = await emptyVault();
    const records = structuredClone(wallet103.records);
    for (const name of ['wallets', 'accounts', 'addresses']) {
        for (const record of records[name]) {
            // eslint-disable-next-line no-await-in-loop -- keeps the stored order
            await vault[name].put(record);
        }
    }
    await vault.settings.put(records.settings);
    return vault;
}

/**
 * Spend a made-up coin held by `record` and sign a message with it, then check
 * both signatures against the address alone.
 */
export async function proveCanSign({ signer, record, chainId }) {
    const network = NETWORKS[chainId];
    const publicKey = Buffer.from(record.publicKey, 'hex');
    const { output, redeem } = paymentFor(record.addressType, publicKey, network);
    const value = 100000000;
    const funding = new Transaction();
    funding.addInput(Buffer.alloc(32, 1), 0);
    funding.addOutput(output, value);
    const psbt = new Psbt({ network });
    psbt.addInput({
        hash: funding.getId(),
        index: 0,
        ...(record.addressType === 'p2pkh'
            ? { nonWitnessUtxo: funding.toBuffer() }
            : { witnessUtxo: { script: output, value } }),
        ...(redeem ? { redeemScript: redeem.output } : {}),
    });
    psbt.addOutput({ script: output, value: value - 1000 });
    const signed = await signer.signPsbt({
        psbtHex: psbt.toHex(), chainId, signingPaths: [{ inputIndex: 0, path: record.derivationPath }],
    });
    const message = `Address ${record.address}`;
    const { signature } = await signer.signMessage({
        message, chainId, path: record.derivationPath, addressType: record.addressType,
    });
    return {
        address: addressOf(record.addressType, publicKey, network),
        spends: spendIsValid(Transaction.fromHex(signed.txHex), record.addressType, output, value),
        message: realSdks.get(chainId).auth.verifyMessage(record.address, message, signature).valid,
    };
}

function paymentFor(addressType, pubkey, network) {
    if (addressType === 'p2pkh') return payments.p2pkh({ pubkey, network });
    if (addressType === 'p2wpkh') return payments.p2wpkh({ pubkey, network });
    return payments.p2sh({ redeem: payments.p2wpkh({ pubkey, network }), network });
}

function addressOf(addressType, pubkey, network) {
    return paymentFor(addressType, pubkey, network).address;
}

function spendIsValid(tx, addressType, prevout, value) {
    const input = tx.ins[0];
    const [encoded, pubkey] = addressType === 'p2pkh' ? bscript.decompile(input.script) : input.witness;
    const { signature, hashType } = bscript.signature.decode(encoded);
    const keyScript = payments.p2pkh({ hash: bcrypto.hash160(pubkey) }).output;
    if (addressType === 'p2pkh') {
        return prevout.equals(keyScript)
            && ecc.verify(tx.hashForSignature(0, prevout, hashType), pubkey, signature);
    }
    const program = payments.p2wpkh({ hash: bcrypto.hash160(pubkey) }).output;
    const paysKey = addressType === 'p2wpkh'
        ? prevout.equals(program)
        : prevout.equals(payments.p2sh({ redeem: { output: program } }).output);
    return paysKey && ecc.verify(tx.hashForWitnessV0(0, keyScript, value, hashType), pubkey, signature);
}
