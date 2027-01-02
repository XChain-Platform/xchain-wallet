// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// gatedPublishAction (PC-25): publish a token-gated encrypted file as
// ONE atomic transaction, per Token_Gated_Content.md:
//
//   BATCH|0|FILE|0|NAME|TYPE|TITLE|MEMO|GATE_TICKER|1|KEY_HASH
//          ;MESSAGE|2|COIN|<issuer-address>|<ECIES(0x01 || K)>
//
// with the AES-256-GCM ciphertext ([iv 12][tag 16][ct]) riding the
// transaction's rawData. The self-addressed MESSAGE records K on-chain
// (encrypted to the issuer's own pubkey) in the same transaction, so
// there is no window where the ciphertext exists without the key.
//
// Crypto is delegated to the SDK: sdk.gatedFile (key gen / AES / the
// 0x01-versioned handoff payload) and sdk.messaging.eciesEncryptBytes
// (ECIES envelope). ECIES needs only the recipient PUBKEY plus a fresh
// ephemeral key, and here the recipient is the issuer, whose pubkey is
// in the source address record: no private key is touched at compose
// time, which is what makes this flow HW- and watcher-safe (§5).
//
// Key custody: a generated K stays in memory through confirmation and
// reaches the vault only after its transaction broadcasts successfully.

import { submitAction } from './submitAction.js';
import { writeAfterSend } from './broadcastPermanence.js';
import { normalizeSource } from './sendToken.js';
import { buildActionPsbt } from './buildActionPsbt.js';
import { composeActionForConfirm } from './composeActionForConfirm.js';
import { createGatedKey, gatedKeyId } from '../schemas/gatedKey.js';
import { maxGatedPlaintextBytes } from './fileSizeLimits.js';
import { encoderSignerOptions } from './signerCapability.js';
import { indexerWatermark } from './balances.js';
import { resolveGateMinAmountActive } from './protocolActivations.js';
import { fileUploadStart } from './fileUploadStart.js';

const PROTOCOL_COIN_TICKER = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' };

/**
 * Whether the request picked the Taproot envelope upload method, which the
 * form sends as `encoding: 'AUTO'`. Anything else is the Standard lane, which
 * sends no encoding and keeps the legacy ceiling.
 *
 * @param {{ encoding?: string }} opts
 */
function asksEnvelope(opts) {
    return opts?.encoding === 'AUTO';
}
const pendingGeneratedKeys = new Map();

export function clearPendingGeneratedKeysForWallet(walletId) {
    for (const [id, record] of pendingGeneratedKeys) {
        if (record?.walletId === walletId) pendingGeneratedKeys.delete(id);
    }
}

function rememberGeneratedKey(record) {
    if (record) pendingGeneratedKeys.set(record.id, record);
}

async function persistGeneratedKey(vault, record) {
    if (!record) return;
    await vault.gatedKeys.put(record);
    pendingGeneratedKeys.delete(record.id);
}

/**
 * Metadata-free floor on plaintext size for this lane, kept for callers
 * that need a limit before the signing address is known. The enforced
 * ceiling is the PC-28 encoding-aware computation (fileSizeLimits.js:
 * 8192-byte compiled push minus the actual BATCH string and AES-GCM
 * envelope), which for realistic metadata lands well above this floor.
 */
export const MAX_GATED_PLAINTEXT_BYTES = 6500;

export function gatedPublishMultipartStart(upload = {}) {
    if (upload?.gate == null) {
        const error = new TypeError('gatedPublishMultipartStart: gate is required');
        error.code = 'GATED_MULTIPART_GATE_REQUIRED';
        throw error;
    }
    return fileUploadStart(upload);
}

/**
 * Validate the canonical decimal spelling accepted by FILE.GATE_MIN_AMOUNT.
 * The decimal-place bound is supplied by token state in the form and defaults
 * to the wallet's fixed comparison scale in the compose flow.
 *
 * @param {unknown} value
 * @param {number} [maxDecimals]
 * @returns {string | null}
 */
export function gateMinAmountValidationError(value, maxDecimals = 18) {
    const raw = String(value ?? '').trim();
    if (raw.length > 40) return 'Unlock threshold can have at most 40 characters.';
    if (!/^\d+(\.\d+)?$/.test(raw) || !/[1-9]/.test(raw)) {
        return 'Unlock threshold must be a positive decimal amount.';
    }
    if (/^0\d/.test(raw)) return 'Unlock threshold cannot have leading zeros.';
    const decimals = raw.split('.')[1]?.length || 0;
    if (decimals > maxDecimals) {
        return `Unlock threshold can have at most ${maxDecimals} decimal places for this token.`;
    }
    return null;
}

/**
 * @typedef {Object} GatedPublishOpts
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {string} walletId
 * @property {string} [password]
 * @property {object} [signer]
 * @property {string} [bip39Passphrase]
 * @property {import('../registry/index.js').ChainRegistry} chainRegistry
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string} chainId
 * @property {object} from            source address record (address, publicKey, derivationPath, ...)
 * @property {string} gateTicker      tick this wallet owns; indexer rejects non-owner publishes
 * @property {string} name            file name (FILE.NAME)
 * @property {string} type            MIME type (FILE.TYPE)
 * @property {string} [title]
 * @property {string} [memo]
 * @property {string} plainData       plaintext file bytes as a Latin-1 binary string
 *                                    (same transport contract as fileAction.rawData)
 * @property {string} [existingKeyHash]  reuse the stored pack key with this hash
 *                                    instead of generating a fresh K
 * @property {string} [gateMinAmount] PC-29 unlock threshold: minimum post-send
 *                                    holding of gateTicker a recipient needs to
 *                                    receive the key handoff. Only accepted
 *                                    once GATE_MIN_AMOUNT is ACTIVE on this
 * chain (flag-day train); the flow
 *                                    re-checks activation itself and refuses
 *                                    to emit the field early.
 * @property {number} [feePerKb]
 * @property {'AUTO'} [encoding]      the Taproot envelope upload method: sizes the
 *                                    ceiling to the envelope and asks the encoder
 *                                    for AUTO with the signer's capability asserted.
 *                                    Absent for the Standard lane.
 * @property {boolean} [trackPendingTx]
 * @property {import('../sdk/submitWithSigner.js').PrebuiltPsbt} [prebuiltPsbt]
 * @property {{ action: string, params: object }} [prebuiltActionData]
 * @property {string} [prebuiltKeyHash]
 * @property {number} [prebuiltCiphertextLength]
 */

/**
 * Shared front half: validate, resolve/generate K, encrypt, and build
 * the BATCH actionData + encoderOpts. Both the signing path
 * and the watcher (encode-only) path run through here so their
 * compositions cannot drift.
 *
 * @param {GatedPublishOpts} opts
 * @param {string} caller
 * @param {{ envelope?: boolean }} [lane]  true only on the confirm compose, the one
 *   path that requests the envelope, so no other path sizes for a carrier it never asks for
 */
async function prepareGatedPublish(opts, caller, { envelope = false } = {}) {
    if (!opts) throw new Error(`${caller}: opts is required`);
    if (typeof opts.gateTicker !== 'string' || opts.gateTicker.trim().length === 0) {
        throw new Error(`${caller}: gateTicker is required`);
    }
    // The chain records a file with an empty name, so only a missing one is refused.
    if (typeof opts.name !== 'string') {
        throw new Error(`${caller}: name must be text`);
    }
    if (typeof opts.type !== 'string' || opts.type.length === 0) {
        throw new Error(`${caller}: type (MIME) is required`);
    }
    if (typeof opts.plainData !== 'string' || opts.plainData.length === 0) {
        throw new Error(`${caller}: plainData (file bytes) is required`);
    }
    const gate = opts.gateTicker.trim().toUpperCase();
    for (const [field, value] of [['gateTicker', gate], ['name', opts.name], ['type', opts.type], ['title', opts.title], ['memo', opts.memo]]) {
        if (typeof value === 'string' && /[|;]/.test(value)) {
            throw new Error(`${caller}: ${field} cannot contain | or ; characters`);
        }
    }
    if (!opts.vault) throw new Error(`${caller}: vault is required`);
    if (!opts.sdkRegistry) throw new Error(`${caller}: sdkRegistry is required`);
    if (!opts.chainId) throw new Error(`${caller}: chainId is required`);

    // normalizeSource enforces from.address + from.publicKey (the handoff
    // is ECIES-encrypted to that pubkey) and rejects watch-only sources.
    const source = normalizeSource(opts.from, caller);

    const sdk = opts.sdkRegistry.get(opts.chainId);
    const descriptor = opts.chainRegistry?.get?.(opts.chainId);
    const coin = descriptor ? PROTOCOL_COIN_TICKER[descriptor.coin] : null;
    if (!coin) throw new Error(`${caller}: cannot resolve protocol coin ticker for ${opts.chainId}`);

    // PC-29 unlock threshold. Emission is hard-gated on the chain's
    // GATE_MIN_AMOUNT activation height, and this check is the ONLY
    // real protection: the wire is trailing-tolerant (pre-activation
    // SDK/encoder/indexer all silently DROP an unknown ninth field), so
    // an early emission would not be rejected - it would publish an
    // immutable FILE whose threshold is silently unenforced forever
    // while the UI claimed one. The check lives HERE, not just in the
    // form, so no caller can emit early. `_activationHeights` is a
    // test-only override; production always reads the frozen map.
    let gateMinAmount = null;
    if (opts.gateMinAmount != null && String(opts.gateMinAmount).trim() !== '') {
        const raw = String(opts.gateMinAmount).trim();
        const thresholdError = gateMinAmountValidationError(raw);
        if (thresholdError) throw new Error(`${caller}: ${thresholdError}`);
        const active = await resolveGateMinAmountActive({
            chainId: opts.chainId,
            heights: opts._activationHeights,
            getBlockHeight: async () => {
                const { watermark } = await indexerWatermark({
                    sdkRegistry: opts.sdkRegistry, chainId: opts.chainId,
                });
                return watermark;
            },
        });
        if (!active) {
            throw new Error(
                `${caller}: unlock thresholds (GATE_MIN_AMOUNT) are not active on this chain yet; `
                + 'the field ships with a coordinated flag-day activation',
            );
        }
        gateMinAmount = raw;
    }

    // Encoding-aware ceiling (PC-28): the exact plaintext budget left
    // under the compiled ceiling of the picked upload method (8192 bytes
    // for Standard, the envelope ceiling for Taproot) once THIS publish's
    // BATCH string and the AES-GCM envelope are counted. plainData is a
    // Latin-1 binary string, so .length is the byte length.
    const plainCap = maxGatedPlaintextBytes({
        name: opts.name,
        type: opts.type,
        title: opts.title,
        memo: opts.memo,
        gateTicker: gate,
        coin,
        address: source.address,
        gateMinAmount,
    }, envelope ? { encoding: 'TAPROOT' } : {});
    if (opts.plainData.length > plainCap) {
        throw new Error(
            `${caller}: file is ${opts.plainData.length} bytes; with this metadata the `
            + `on-chain ceiling is ${plainCap} bytes`,
        );
    }

    // --- Resolve the pack key -------------------------------------------
    let key;      // Buffer(32)
    let keyHash;  // hex
    if (opts.existingKeyHash) {
        const id = gatedKeyId({
            walletId: opts.walletId,
            chainId: opts.chainId,
            gateTicker: gate,
            keyHash: opts.existingKeyHash,
        });
        const record = await opts.vault.gatedKeys.get(id);
        if (!record) {
            throw new Error(
                `${caller}: no stored key for pack ${opts.existingKeyHash} on ${gate}; `
                + 'publish to an existing pack requires the pack key in this wallet\'s vault',
            );
        }
        key = Buffer.from(record.keyHex, 'hex');
        keyHash = record.keyHash;
        // The vault row binds keyHash to keyHex at write time; re-verify
        // anyway so a corrupted row can never encrypt content to a hash
        // it does not match (that would publish an unlockable file).
        if (!sdk.gatedFile.verifyKey(key, keyHash)) {
            throw new Error(`${caller}: stored key for ${keyHash} fails its hash check; refusing to publish`);
        }
    } else {
        const generated = sdk.gatedFile.generateKey();
        key = generated.key;
        keyHash = generated.keyHash;
    }

    // --- Encrypt ----------------------------------------------------------
    const plaintext = Buffer.from(opts.plainData, 'binary');
    const ciphertext = sdk.gatedFile.encryptWithKey(plaintext, key); // [iv][tag][ct]
    const handoffPayload = sdk.gatedFile.serializeKeyPayload([key]); // 0x01 || K
    const handoff = sdk.messaging.eciesEncryptBytes(handoffPayload, source.publicKey);

    const generatedKey = opts.existingKeyHash ? null : createGatedKey({
        walletId: opts.walletId, chainId: opts.chainId, gateTicker: gate,
        keyHash, keyHex: key.toString('hex'), source: 'published',
    });

    // --- Compose the atomic BATCH ----------------------------------------
    // GATE_MIN_AMOUNT rides as an optional ninth field (PC-29); absent =
    // no threshold, keeping the pre-flag-day 8-field form byte-identical.
    const fileCmd = [
        'FILE', '0',
        opts.name.trim(),
        opts.type.trim(),
        typeof opts.title === 'string' ? opts.title.trim() : '',
        typeof opts.memo === 'string' ? opts.memo : '',
        gate,
        '1', // ENCRYPTION_METHOD: AES-256-GCM (the only accepted value, indexer file.js)
        keyHash,
        ...(gateMinAmount !== null ? [gateMinAmount] : []),
    ].join('|');
    const messageCmd = ['MESSAGE', '2', coin, source.address, handoff.ciphertext].join('|');

    const actionData = {
        action: 'BATCH',
        params: { VERSION: '0', COMMAND: `${fileCmd};${messageCmd}` },
    };
    const encoderOpts = {
        pubkey: source.publicKey,
        // Select funding UTXOs BY ADDRESS and return change to the spender.
        // Without `change` the encoder refuses to build as soon as the
        // leftover clears dust, with "Transaction would burn significant
        // satoshis as fees. Please provide a change address" - it will not
        // silently burn it - so a funded address with one large UTXO fails
        // every time. The shared confirm lane also needs the pair before it
        // builds, while watcher and fallback direct-sign paths use it here.
        // Mirrors linkAction.js / advancedAction.js / composeForConfirm.js.
        sourceAddress: source.address,
        change: source.address,
        rawData: ciphertext.toString('binary'),
        ...(opts.feePerKb !== undefined && { feePerKb: opts.feePerKb }),
    };

    return { source, actionData, encoderOpts, keyHash, ciphertextLength: ciphertext.length, generatedKey };
}
/**
 * Prepare the encrypted payload once and compose the exact PSBT shown on the
 * shared confirm page. The prepared action accompanies the
 * envelope so approval can sign it without generating a second key or cipher.
 *
 * @param {GatedPublishOpts & { ownAddresses?: string[], change?: string, confirmEncoderOpts?: object, envelopeSigner?: object|null }} opts
 * @returns {Promise<import('./composeActionForConfirm.js').HostComposeEnvelope & { gatedPublish: { actionData: object, keyHash: string, ciphertextLength: number } }>}
 */
export async function composeGatedPublishForConfirm(opts) {
    // Only the confirm lane carries an envelope's commit, reveal and recovery
    // record to Approve, so only this path asks for one and sizes for it; the
    // watcher and direct-sign paths keep the Standard request and ceiling.
    const envelope = asksEnvelope(opts);
    const prepared = await prepareGatedPublish(opts, 'composeGatedPublishForConfirm', { envelope });
    const encoderOpts = {
        ...prepared.encoderOpts,
        ...(opts.confirmEncoderOpts || {}),
        ...(opts.change ? { change: opts.change } : {}),
        // The capability is asserted from the same record that gates the build:
        // the host's vault record when it supplies one, else the request's `from`.
        ...(envelope
            ? { encoding: opts.encoding, options: encoderSignerOptions('envelopeSigner' in opts ? opts.envelopeSigner : opts.from) }
            : {}),
    };
    const composed = await composeActionForConfirm({
        vault: opts.vault,
        chainRegistry: opts.chainRegistry,
        sdkRegistry: opts.sdkRegistry,
        chainId: opts.chainId,
        actionData: prepared.actionData,
        encoderOpts,
        source: prepared.source.address,
        ownAddresses: opts.ownAddresses,
        // The spending record decides whether the envelope may be built. A host
        // that resolves it from the vault (envelopeSigner) is authoritative;
        // without one, an envelope request falls back to the request's `from`.
        signer: 'envelopeSigner' in opts ? (opts.envelopeSigner ?? null) : (envelope ? opts.from : null),
    });
    rememberGeneratedKey(prepared.generatedKey);
    return {
        ...composed,
        gatedPublish: {
            actionData: prepared.actionData,
            keyHash: prepared.keyHash,
            ciphertextLength: prepared.ciphertextLength,
        },
    };
}

/**
 * Sign-and-broadcast path (software + HW signers; submitAction routes
 * on opts.signer the same way fileAction does).
 *
 * @param {GatedPublishOpts} opts
 * @returns {Promise<import('../sdk/submitWithSigner.js').SubmitResult & { keyHash: string }>}
 */
export async function gatedPublishAction(opts) {
    let prepared;
    if (opts?.prebuiltPsbt && opts.prebuiltActionData && opts.prebuiltKeyHash) {
        const source = normalizeSource(opts.from, 'gatedPublishAction');
        const keyId = gatedKeyId({ walletId: opts.walletId, chainId: opts.chainId,
            gateTicker: opts.gateTicker, keyHash: opts.prebuiltKeyHash });
        const generatedKey = opts.existingKeyHash
            ? null
            : pendingGeneratedKeys.get(keyId);
        if (!opts.existingKeyHash && !generatedKey) {
            throw new Error('gatedPublishAction: prepared pack key is unavailable; compose again');
        }
        prepared = {
            source,
            actionData: opts.prebuiltActionData,
            encoderOpts: {
                pubkey: source.publicKey,
                sourceAddress: source.address,
                change: source.address,
                ...(opts.feePerKb !== undefined && { feePerKb: opts.feePerKb }),
            },
            keyHash: opts.prebuiltKeyHash,
            ciphertextLength: Number(opts.prebuiltCiphertextLength) || 0,
            generatedKey,
        };
    } else {
        prepared = await prepareGatedPublish(opts, 'gatedPublishAction');
    }
    const { source, actionData, encoderOpts, keyHash, ciphertextLength } = prepared;

    const pendingTxMeta = opts.trackPendingTx === false ? undefined : {
        fromAddress: source.address,
        toAddress: null,
        actionSummary: `Publish gated file ${opts.name.trim() ? `${opts.name.trim()} ` : ''}(${ciphertextLength} bytes, gate ${opts.gateTicker.trim().toUpperCase()})`,
    };

    const result = await submitAction({
        vault: opts.vault,
        walletId: opts.walletId,
        password: opts.password,
        signer: opts.signer,
        bip39Passphrase: opts.bip39Passphrase,
        chainRegistry: opts.chainRegistry,
        sdkRegistry: opts.sdkRegistry,
        chainId: opts.chainId,
        actionData,
        encoderOpts,
        signingPaths: [source.derivationPath
            ? { inputIndex: 0, path: source.derivationPath }
            : { inputIndex: 0, addressId: source.addressId }],
        prebuiltPsbt: opts.prebuiltPsbt,
        pendingTxMeta,
        waitForTxid: opts.waitForTxid,
        waitOpts: opts.waitOpts,
        onProgress: opts.onProgress,
        onBroadcastFailure: opts.onBroadcastFailure,
    });
    await writeAfterSend(async () => { await persistGeneratedKey(opts.vault, prepared.generatedKey); });
    return { ...result, keyHash };
}

/**
 * Watcher-mode encode-only path: same composition, returns an unsigned
 * PSBT request instead of signing. K still lands in THIS wallet's
 * vault (the watcher is the wallet that owns the pack going forward;
 * the paired signer only signs).
 *
 * @param {GatedPublishOpts} opts
 * @returns {Promise<object & { keyHash: string }>}
 */
export async function buildGatedPublishPsbtRequest(opts) {
    const { actionData, encoderOpts, keyHash, generatedKey } =
        await prepareGatedPublish(opts, 'buildGatedPublishPsbtRequest');
    const psbt = await buildActionPsbt({
        chainRegistry: opts.chainRegistry,
        sdkRegistry: opts.sdkRegistry,
        chainId: opts.chainId,
        from: opts.from,
        actionData,
        encoderOpts,
    });
    await persistGeneratedKey(opts.vault, generatedKey);
    return { ...psbt, keyHash };
}
