// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Pre-signing checks for the transactions of one multi-part FILE piece.
//
// A piece commit spends exactly the funding output planned for it and pays
// only wallet change plus its carrier: on the standard lane every P2SH output
// is the commitment of one returned carrier script, one-to-one; on the
// envelope lane there is exactly one Taproot commitment. A reveal spends only
// the commit's carrier and pays only the wallet (plus the P2SH reveal marker).

import { hexToBytes } from '@noble/hashes/utils';
import { assertPhaseFundingBound } from 'xchain-sdk/src/carrier/bind_action_carrier.js';
import { TamperDetectedError } from '../confirmChecks.js';
import { assertRevealSpendsCommitLegs } from '../../sdk/p2shRevealInputs.js';
import { assertRevealPaysApprovedOutputs } from '../../sdk/p2shRevealOutputs.js';
import { assertOutputsAccounted, assertSpendsOnlyOutpoint, decodeBuild } from './ownSpend.js';

const MISMATCH = 'The transaction the encoder built does not match what this wallet asked for.';
const CANONICAL_HEX = /^(?:[0-9a-f]{2})+$/;

function refuse(reason, label) {
    return new TamperDetectedError(MISMATCH, { reason, label });
}

function labelOf(input) {
    return `file ${input?.kind === 'manifest' ? 'manifest' : 'part'} commit`;
}

function decomposerOf(ctx) {
    return (hex) => ctx.sdk.wallet.decomposePsbt(hex);
}

function isCarrierLeg(ctx, out) {
    return out?.scriptType === 'p2sh' && out?.address !== ctx.source.address;
}

function assertCarrierLegsBound(ctx, decoded, carrierScripts, label) {
    const scripts = Array.isArray(carrierScripts) ? carrierScripts : [];
    const legs = decoded.outputs.filter((out) => isCarrierLeg(ctx, out));
    if (legs.length === 0 || scripts.length !== legs.length
        || !scripts.every((hex) => typeof hex === 'string' && CANONICAL_HEX.test(hex))) {
        throw refuse('carrier-scripts-mismatch', label);
    }
    try {
        assertPhaseFundingBound({
            phaseFunding: legs.map((out) => ({
                script: hexToBytes(String(out.scriptPubKeyHex || '')),
                value: out.value,
            })),
            carrierScripts: scripts,
            encoding: 'P2SH',
            label,
        });
    } catch {
        throw refuse('carrier-unbound', label);
    }
}

/**
 * Refuse a piece commit unless it spends only the piece's funding output, beside
 * the coins added to it, and pays only wallet change plus this lane's carrier.
 *
 * @param {{ sdk: any, lane: 'envelope'|'standard', source: { address: string },
 *   fundingOutput: { txid: string, vout: number }, addedCoins?: Array<{ txid: string, vout: number }> }} ctx
 * @param {{ kind: string }} input
 * @param {{ psbt: string, carrierScripts?: string[] }} encoded
 */
export function assertPieceCommitBuild(ctx, input, encoded) {
    const label = labelOf(input);
    const decoded = decodeBuild(decomposerOf(ctx), encoded?.psbt, label);
    assertSpendsOnlyOutpoint(decoded, ctx.fundingOutput, label, ctx.addedCoins);
    if (ctx.lane === 'envelope') {
        assertOutputsAccounted(decoded, {
            ownAddresses: [ctx.source.address],
            label,
            bound: (out) => out?.scriptType === 'p2tr',
            boundCount: 1,
        });
        return;
    }
    assertOutputsAccounted(decoded, {
        ownAddresses: [ctx.source.address], label, bound: (out) => isCarrierLeg(ctx, out),
    });
    assertCarrierLegsBound(ctx, decoded, encoded.carrierScripts, label);
}

/**
 * Refuse an envelope reveal unless its one input is the signed commit's
 * Taproot output and every output pays the wallet.
 *
 * @param {object} ctx
 * @param {string} commitPsbt   the unsigned commit as the encoder built it
 * @param {{ txid: string }} commit   the signed commit
 * @param {string} revealPsbt
 */
export function assertEnvelopeRevealBuild(ctx, commitPsbt, commit, revealPsbt) {
    const label = 'file piece envelope reveal';
    const decompose = decomposerOf(ctx);
    const commitVout = decodeBuild(decompose, commitPsbt, label).outputs
        .findIndex((out) => out?.scriptType === 'p2tr');
    const decoded = decodeBuild(decompose, revealPsbt, label);
    assertSpendsOnlyOutpoint(decoded, { txid: commit?.txid, vout: commitVout }, label);
    assertOutputsAccounted(decoded, { ownAddresses: [ctx.source.address], label, boundCount: 0 });
    if (decoded.outputs.some((out) => !out?.address)) throw refuse('pays-unrequested-output', label);
}

/**
 * Refuse a P2SH piece reveal that spends anything but the commit's data legs
 * or pays anything but wallet change and the reveal marker.
 *
 * @param {{ sdk: any, chainId: string, source: { address: string } }} ctx
 * @param {string} commitPsbt   the unsigned commit as the encoder built it
 * @param {{ txid: string, txHex: string }} commit   the signed commit
 * @param {string} revealPsbt
 */
export function assertStandardRevealBuild(ctx, commitPsbt, commit, revealPsbt) {
    const decomposePsbt = decomposerOf(ctx);
    const phase1Outputs = decodeBuild(decomposePsbt, commitPsbt, 'file piece commit').outputs;
    const common = {
        decomposePsbt,
        revealPsbtHex: revealPsbt,
        phase1Txid: commit.txid,
        phase1TxHex: commit.txHex,
        chainId: ctx.chainId,
        encoding: 'P2SH',
    };
    assertRevealSpendsCommitLegs({ ...common, phase1Outputs });
    assertRevealPaysApprovedOutputs({
        ...common, deferredOutputs: [], ownAddresses: [ctx.source.address],
    });
}
