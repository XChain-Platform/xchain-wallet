// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// fileAction: convenience wrapper for the FILE action (protocol docs:
// xchain-documentation/protocol/actions/FILE.md). Mirrors linkAction:
// takes vault + registries + chain + source + the file's metadata and
// raw bytes, and forwards to submitAction.
//
// On-chain shape per `xchain-sdk` formats v0:
// `VERSION|NAME|TYPE|TITLE|MEMO|GATE_TICKER|ENCRYPTION_METHOD|KEY_HASH`.
// This flow submits PUBLIC files only. The gating fields stay empty
// and the encoder strips them (token-gated publishing is its own flow;
// the read side lives in gatedContent.js).
//
// The file bytes travel as `rawData`, a Latin-1 binary string the
// encoder compiles into the transaction's data push verbatim
// (Buffer.from(rawData, 'binary')). The decoder enforces a compiled
// push ceiling of 8192 bytes (MAX_ACTION_DATA_LENGTH), so the encoder
// rejects oversized payloads at encode time; callers should cap the
// raw file around ~7.5 KB to leave headroom for the action string.

import { submitAction } from './submitAction.js';
import { normalizeSource } from './sendToken.js';
import { fundingEncoderOpts } from '../util/funding_encoder_opts.js';
import { actionTextSafetyError } from '../shared/utils/actionTextSafety.js';

/**
 * @typedef {Object} FileActionOpts
 * @property {import('../storage/Vault.js').Vault} vault
 * @property {string} walletId
 * @property {string} password
 * @property {string} [bip39Passphrase]
 * @property {import('../registry/index.js').ChainRegistry} chainRegistry
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string} chainId
 * @property {import('./sendToken.js').SourceRef | import('../schemas/address.js').Address} from
 * @property {string} name                     filename (NAME)
 * @property {string} type                     MIME type (TYPE)
 * @property {string} [title]                  human title (TITLE)
 * @property {string} [memo]
 * @property {string} rawData                  file bytes as a Latin-1 binary string
 * @property {number} [fee]
 * @property {number} [feePerKb]
 * @property {boolean} [rbf]
 * @property {import('../sdk/submitWithSigner.js').PrebuiltPsbt} [prebuiltPsbt] single-encode pipeline: sign this exact composed PSBT byte-identically (the one the confirm page previewed + tamper-checked) instead of rebuilding.
 * @property {(txid: string, opts?: object) => Promise<unknown>} [waitForTxid]
 * @property {object} [waitOpts]
 * @property {(phase: string, data: object) => void} [onProgress]
 * @property {boolean} [trackPendingTx]
 */

/**
 * The FILE v0 params object for a public upload. Shared by fileAction
 * and the PublishFileForm watcher (encode-only) branch so the signed
 * and unsigned compositions cannot drift (PC-28).
 *
 * @param {{ name: string, type: string, title?: string, memo?: string }} meta
 * @returns {{ VERSION: string, NAME: string, TYPE: string, TITLE: string, MEMO: string }}
 */
export function fileActionParams({ name, type, title, memo }) {
    return {
        VERSION: '0',
        NAME: String(name ?? '').trim(),
        TYPE: String(type ?? '').trim(),
        TITLE: typeof title === 'string' ? title.trim() : '',
        MEMO: typeof memo === 'string' ? memo : '',
    };
}

/**
 * @param {FileActionOpts} opts
 * @returns {Promise<import('../sdk/submitWithSigner.js').SubmitResult>}
 */
export async function fileAction(opts) {
    if (!opts) throw new Error('fileAction: opts is required');
    // The chain records a file with an empty name, so only a missing one is refused.
    if (typeof opts.name !== 'string') {
        throw new Error('fileAction: name must be text');
    }
    if (typeof opts.type !== 'string' || opts.type.trim().length === 0) {
        throw new Error('fileAction: type (MIME) is required');
    }
    if (typeof opts.rawData !== 'string' || opts.rawData.length === 0) {
        throw new Error('fileAction: rawData (file bytes) is required');
    }
    if (opts.title !== undefined && typeof opts.title !== 'string') {
        throw new Error('fileAction: title must be text');
    }
    if (opts.memo !== undefined && typeof opts.memo !== 'string') {
        throw new Error('fileAction: memo must be text');
    }
    for (const [field, value] of [['name', opts.name], ['type', opts.type], ['title', opts.title], ['memo', opts.memo]]) {
        if (typeof value === 'string' && /[|;]/.test(value)) {
            throw new Error(`fileAction: ${field} cannot contain | or ; characters`);
        }
        if (typeof value === 'string') {
            const label = field[0].toUpperCase() + field.slice(1);
            const safetyError = actionTextSafetyError(value, label);
            if (safetyError) throw new Error(`fileAction: ${safetyError}`);
        }
    }

    const source = normalizeSource(opts.from, 'fileAction');

    const params = fileActionParams(opts);

    const pendingTxMeta = opts.trackPendingTx === false ? undefined : {
        fromAddress: source.address,
        toAddress: null,
        actionSummary: `Upload file ${params.NAME ? `${params.NAME} ` : ''}(${opts.rawData.length} bytes)`,
    };

    return submitAction({
        vault: opts.vault,
        walletId: opts.walletId,
        password: opts.password,
        signer: opts.signer,
        bip39Passphrase: opts.bip39Passphrase,
        chainRegistry: opts.chainRegistry,
        sdkRegistry: opts.sdkRegistry,
        chainId: opts.chainId,
        actionData: { action: 'FILE', params },
        encoderOpts: {
            pubkey: source.publicKey,
            ...fundingEncoderOpts(source),
            rawData: opts.rawData,
            ...(opts.fee !== undefined && { fee: opts.fee }),
            ...(opts.feePerKb !== undefined && { feePerKb: opts.feePerKb }),
            ...(opts.rbf !== undefined && { rbf: opts.rbf }),
            // PC-51: opt-in native-coin protocol fee (quotable action); submitAction's
            // preflight refuses at sign time (NativeFeeForfeitError) if unpriceable.
            ...(opts.payFeeInNativeCoin !== undefined && { payFeeInNativeCoin: opts.payFeeInNativeCoin }),
        },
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
}
