// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// buildActionPsbt: §20 / Cluster W FOLLOWUP 5. Generalized watcher-mode
// helper that builds an UNSIGNED PSBT for any XChain action without
// unlocking the wallet, calling a signer, or broadcasting. The user
// transports the resulting hex to a separate Signer-mode wallet, gets
// it signed, and brings the signed PSBT back to a Full-mode wallet to
// broadcast.
//
// This is the encode-only path through `submitWithSigner`: Steps 1 + 2
// (createAction + encoder.createTx) and nothing else. SEND has its own
// dedicated `buildSendPsbt` because the Send form layers fee tiering,
// recent-destinations, and ADS donations on top; the rest of the action
// surface (ISSUE / MINT / DESTROY / DISPENSER / ORDER / SWAP / etc.)
// shares this single flow.
//
// Differences from submitAction:
//   - No password / no signer: a watcher-mode wallet has pubkeys but
//     no keys to sign with. We stop after encoding.
//   - No PendingTx record: no in-flight submission to track until the
//     signed PSBT is broadcast elsewhere.
//   - No ADS commit: the broadcast happens on a different wallet, so
//     the donation cannot atomically tie to "this user's broadcast".

import { normalizeSource } from './sendToken.js';
import { logConsole } from '../shared/utils/logConsole.js';
import { applyNativeFeePreflight, quoteContractActionInXchain } from '../sdk/nativeFeePreflight.js';
import { contractActionKind } from './feeQuoteRetry.js';
import { annotateEncoderFeeRequirement } from '../sdk/encoderErrors.js';
import { applyOracleFeePreflight } from '../sdk/oracleFeePreflight.js';
import { isChunkEncoding } from './nativeFeeLane.js';
import { capRbfToDescriptor } from './rbfCap.js';
import { chunkLaneOpener } from '../shared/utils/chunkLaneCopy.js';
import { assertSafeActionText } from '../shared/utils/actionTextSafety.js';
import { withDefaultFeePerKb } from './feeEstimate.js';
import { assertActionDataAllowedOnChain } from '../registry/actions.js';
import { Psbt, Transaction } from 'bitcoinjs-lib';
import { assertRevealSpendsCommitLegs } from '../sdk/p2shRevealInputs.js';
import { assertRevealPaysApprovedOutputs } from '../sdk/p2shRevealOutputs.js';
import { watcherBundleFromParts } from './watcherPsbtBundle.js';
import { exactNetworkFeeSats, sumExactSats } from './psbtNetworkFee.js';
import { applyWalletPreflightPolicy } from './walletPreflightPolicy.js';

/**
 * Thrown when a watcher-composed action needs a second, revealing transaction
 * that this lane cannot produce.
 *
 * A typed error rather than a bare string so a form can recognise it: the
 * remedy is "compose this from the wallet holding the key", not "try again".
 */
export class WatcherChunkLaneError extends Error {
    /** @param {{ action: string, encoding: string }} fields */
    constructor({ action, encoding }) {
        super(`${chunkLaneOpener(action)}, and the second can only be built and signed after `
            + 'the first is confirmed. A wallet that signs on another phone cannot complete that sequence, and '
            + 'broadcasting only the first would spend coin into a script that nothing can open '
            + 'and record no action at all. Compose it from the wallet holding the key.');
        this.name = 'WatcherChunkLaneError';
        // D-160: `submitFailureMessage` already has a branch for this, but the
        // six forms behind `useActionForm` build their `fallback` by calling
        // `humanizeError` FIRST, whose keyword chain once read this sentence
        // as a connection failure. The marker makes the sentence safe on any
        // path, not only the one that happens to classify it first.
        this.userFacing = true;
        this.action = action;
        this.encoding = encoding;
    }
}

/**
 * @typedef {Object} BuildActionPsbtOpts
 * @property {import('../registry/index.js').ChainRegistry} chainRegistry
 * @property {import('../sdk/SDKRegistry.js').SDKRegistry} sdkRegistry
 * @property {string} chainId
 * @property {import('./sendToken.js').SourceRef | import('../schemas/address.js').Address} from
 * @property {{ action: string, params: object }} actionData
 * @property {import('../sdk/submitWithSigner.js').SubmitEncoderOpts} [encoderOpts]
 */

/**
 * @typedef {Object} BuildActionPsbtResult
 * @property {string} psbtHex            unsigned PSBT, hex-encoded
 * @property {string} encoding           encoding chosen by the encoder (OP_RETURN / P2SH / etc.)
 * @property {string} actionString       full XChain action string
 * @property {string} action             mirrored from input
 * @property {number | string} [version] action version when known
 * @property {string} chainId            mirrored from input for downstream routing
 * @property {string} fromAddress        mirrored from input for downstream routing
 * @property {{ address: string, amount: number }} [nativeFeeQuote]  native-coin fee quote used during pre-flight, if native-fee mode was active
 */

/**
 * @param {BuildActionPsbtOpts} opts
 * @returns {Promise<BuildActionPsbtResult>}
 */
export async function buildActionPsbt(opts) {
    if (!opts) throw new Error('buildActionPsbt: opts is required');
    if (!opts.chainRegistry) throw new Error('buildActionPsbt: chainRegistry is required');
    if (!opts.sdkRegistry) throw new Error('buildActionPsbt: sdkRegistry is required');
    if (typeof opts.chainId !== 'string' || !opts.chainId) {
        throw new Error('buildActionPsbt: chainId is required');
    }
    if (!opts.actionData || typeof opts.actionData !== 'object') {
        throw new Error('buildActionPsbt: actionData is required');
    }
    if (typeof opts.actionData.action !== 'string' || !opts.actionData.action) {
        throw new Error('buildActionPsbt: actionData.action is required');
    }
    if (!opts.actionData.params || typeof opts.actionData.params !== 'object') {
        throw new Error('buildActionPsbt: actionData.params is required');
    }
    assertSafeActionText(opts.actionData);
    const source = normalizeSource(opts.from, 'buildActionPsbt');

    const descriptor = opts.chainRegistry.get(opts.chainId);
    if (!descriptor) throw new Error(`buildActionPsbt: unknown chain "${opts.chainId}"`);
    const requestedEncoderOpts = withDefaultFeePerKb({
        chainId: opts.chainId,
        chainRegistry: opts.chainRegistry,
        encoderOpts: opts.encoderOpts,
    });

    const sdk = opts.sdkRegistry.get(opts.chainId);
    const encoder = sdk?.encoder;
    if (!encoder) {
        throw new Error(
            `buildActionPsbt: SDK encoder not initialized for "${opts.chainId}"; call sdkRegistry.initActive([chainId]) first`,
        );
    }

    // The air-gapped lane refuses what the signing lane refuses, so no unsigned
    // PSBT exists for an action the indexer rejects on this chain.
    assertActionDataAllowedOnChain({
        chainRegistry: opts.chainRegistry,
        sdkRegistry: opts.sdkRegistry,
        chainId: opts.chainId,
        actionData: opts.actionData,
        who: 'buildActionPsbt',
    });

    const createResult = sdk.actions.createAction(opts.actionData);

    // A watch-only export is signed somewhere else, so its last wallet screen
    // still needs the same local findings as an in-wallet confirm page. Stay in
    // local mode here: exporting must not override the user's pre-flight privacy
    // setting by making a new network request behind a different UI path.
    let preflightReport = null;
    if (typeof sdk.preflight === 'function') {
        try {
            preflightReport = await sdk.preflight(createResult.actionString, {
                source: source.address,
                chain: opts.chainId,
                preflight: 'local',
            });
        } catch { /* wallet-owned findings below still run */ }
    }
    preflightReport = await applyWalletPreflightPolicy({
        sdk,
        chainId: opts.chainId,
        actionString: createResult.actionString,
        report: preflightReport,
        allowHeightRequest: false,
    });

    // A contract action paid in XCHAIN gets the same final-refusal check as the
    // confirm page. Paid in coin, the fee pre-flight below asks the same question.
    if (!requestedEncoderOpts.payFeeInNativeCoin && contractActionKind(opts.actionData)) {
        await quoteContractActionInXchain({
            sdk,
            actionData: opts.actionData,
            source: source.address,
            feeMode: requestedEncoderOpts.payFeeInNativeCoin === false ? 'xchain' : undefined,
        });
    }

    // Native-coin fee pre-flight: size the FEE_DESTINATION output and refuse a doomed
    // (unpriceable) native-fee tx. No-op unless encoderOpts.payFeeInNativeCoin is set.
    const preflight = await applyNativeFeePreflight({
        sdk,
        actionData: opts.actionData,
        encoderOpts: requestedEncoderOpts,
        source: source.address,
    });
    // Oracle usage fee: the watcher/unsigned path composes the same output the
    // signing path does, so an air-gapped Mode B dispenser is not silently unpayable.
    const oraclePreflight = await applyOracleFeePreflight({
        sdk,
        actionData: opts.actionData,
        encoderOpts: preflight.encoderOpts,
    });
    // Cap RBF to the chain's descriptor; the encoder signals it on any chain it is asked to.
    const encoderOpts = capRbfToDescriptor(descriptor, oraclePreflight.encoderOpts);

    logConsole.record({
        source: 'encoder',
        level: 'info',
        message: `createTx action=${opts.actionData.action} chain=${opts.chainId}`,
    });
    // Carry the quoted protocol fee out with a failed build, so the
    // "this address has nothing to spend" sentence can name the amount.
    let encoded;
    try {
        encoded = await encoder.createTx({
            data: createResult.actionString,
            pubkey: source.publicKey,
            // D-120: the same D-7 pair every signing path passes, and the one
            // this lane was missing. `sourceAddress` makes the SDK select the
            // funding UTXOs BY ADDRESS; without it the encoder selects by
            // `pubkey`, which the utxo-tracker cannot resolve to a script, so
            // every watcher-mode build from a bech32 address died on "Error
            // getting utxos: <pubkey> has no matching Script" - the whole
            // air-gapped lane, unusable on the wallet's DEFAULT address type.
            // `change` is the leftover sink, for the same reason
            // composeForConfirm passes it: without one the encoder refuses
            // rather than burn the change as fee. An explicit value in
            // encoderOpts still wins, since it is spread last.
            ...(source.address
                ? { sourceAddress: source.address, change: source.address }
                : {}),
            ...encoderOpts,
        });
    } catch (err) {
        throw annotateEncoderFeeRequirement(err, preflight.quote);
    }
    logConsole.record({
        source: 'encoder',
        level: 'info',
        message: `createTx ok action=${opts.actionData.action} encoding=${encoded.encoding}`,
    });

    if (isChunkEncoding(encoded.encoding)
        || String(encoded.encoding).toUpperCase() === 'TAPROOT'
        || typeof encoded.revealPsbt === 'string') {
        const carrier = String(encoded.encoding).toUpperCase();
        const commit = Psbt.fromHex(encoded.psbt);
        const unsignedCommit = Transaction.fromBuffer(commit.data.globalMap.unsignedTx.toBuffer());
        const commitTxHex = unsignedCommit.toBuffer().toString('hex');
        const commitTxid = unsignedCommit.getId();
        const deferredOutputs = Array.isArray(oraclePreflight.encoderOpts.customOutputs)
            ? oraclePreflight.encoderOpts.customOutputs
            : [];
        let revealPsbtHex = encoded.revealPsbt || null;
        if (!revealPsbtHex) {
            if (typeof encoder.spendP2sh !== 'function') {
                throw new WatcherChunkLaneError({
                    action: opts.actionData.action,
                    encoding: encoded.encoding,
                });
            }
            const reveal = await encoder.spendP2sh({
                pubkey: source.publicKey,
                p2shHash: commitTxid,
                p2shHex: commitTxHex,
                data: createResult.actionString,
                encoding: carrier,
                rawData: encoderOpts.rawData,
                compress: encoderOpts.compress,
                change: encoderOpts.change,
                fee: encoderOpts.fee,
                feePerKb: encoderOpts.feePerKb,
                rbf: encoderOpts.rbf,
                ...(deferredOutputs.length ? { customOutputs: deferredOutputs } : {}),
            });
            revealPsbtHex = reveal.psbt;
        }

        const commitDecomposed = sdk.wallet.decomposePsbt(encoded.psbt);
        const revealDecomposed = sdk.wallet.decomposePsbt(revealPsbtHex);
        if (carrier !== 'TAPROOT') {
            const phase1Outputs = commitDecomposed.outputs;
            assertRevealSpendsCommitLegs({
                decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
                revealPsbtHex,
                phase1Outputs,
                phase1Txid: commitTxid,
                phase1TxHex: commitTxHex,
                chainId: opts.chainId,
                encoding: carrier,
            });
            assertRevealPaysApprovedOutputs({
                decomposePsbt: (hex) => sdk.wallet.decomposePsbt(hex),
                revealPsbtHex,
                deferredOutputs,
                ownAddresses: [source.address, encoderOpts.change],
                phase1Txid: commitTxid,
                phase1TxHex: commitTxHex,
                chainId: opts.chainId,
                encoding: carrier,
            });
        }

        const recovery = carrier === 'TAPROOT'
            ? { envelope: encoded.envelope }
            : { change: encoderOpts.change, rawData: encoderOpts.rawData ?? null, deferredOutputs };
        const commitFeeSats = exactNetworkFeeSats(commitDecomposed);
        const revealFeeSats = exactNetworkFeeSats(revealDecomposed);
        const carrierOutputSats = sumExactSats((revealDecomposed.inputs || []).map((input) => input.value));
        if (commitFeeSats === null || revealFeeSats === null || carrierOutputSats === null) {
            throw new Error('Watcher bundle fee details are unavailable.');
        }
        const bundle = watcherBundleFromParts({
            carrier,
            chainId: opts.chainId,
            commitPsbtHex: encoded.psbt,
            commitTxid,
            revealPsbtHex,
            commitFeeSats,
            revealFeeSats,
            carrierOutputSats: carrierOutputSats.toString(),
            carrierScripts: encoded.carrierScripts || [],
            recovery,
        });
        return {
            psbtHex: encoded.psbt,
            encoding: carrier,
            actionString: createResult.actionString,
            action: createResult.action,
            version: createResult.version,
            chainId: opts.chainId,
            fromAddress: source.address,
            nativeFeeQuote: preflight.quote,
            preflightReport,
            bundle,
            commitPsbtHex: encoded.psbt,
            commitTxid,
            revealPsbtHex,
            carrierScripts: encoded.carrierScripts || [],
            recovery,
        };
    }

    return {
        psbtHex: encoded.psbt,
        encoding: encoded.encoding,
        actionString: createResult.actionString,
        action: createResult.action,
        version: createResult.version,
        chainId: opts.chainId,
        fromAddress: source.address,
        nativeFeeQuote: preflight.quote,
        preflightReport,
    };
}
