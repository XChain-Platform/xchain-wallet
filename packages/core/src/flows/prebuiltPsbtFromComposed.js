// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

/**
 * Turn a composed confirm result into the PrebuiltPsbt the submit path signs.
 *
 * The one place this mapping is written: every form that confirms directly,
 * the shared confirm hook and the chunked deploy call it, so a field compose
 * adds reaches them all.
 *
 * @param {any} composed  the HostComposeWireEnvelope the confirm page previewed (see ./composeActionForConfirm.js)
 * @returns {import('../sdk/submitWithSigner.js').PrebuiltPsbt}
 */
export function prebuiltPsbtFromComposed(composed) {
    return {
        psbtHex: composed.psbt,
        encoding: composed.encoding,
        actionString: composed.actionString,
        version: composed.version,
        // Recipient slots from the output-set check. The signer consumes this
        // exact set before considering any wallet-owned output as change, so a
        // payment to a wallet-owned address remains a payment on the device.
        expectedOutputs: composed.expectedOutputs || null,
        // On the two-phase lane the protocol fee rides the reveal, not the
        // previewed PSBT; carry it so the submit path attaches it there.
        deferredFeeOutput: composed.deferredFeeOutput || null,
        // ...and the rest of the deferred set, which the fee alone omitted.
        deferredOutputs: composed.deferredOutputs || [],
        // ...and the change the reveal must be built with, or its surplus
        // sweep lands on the un-rotated spending address.
        revealOpts: composed.revealOpts || null,
        // A TAPROOT envelope's reveal and recovery record. The submit path
        // refuses the commit unsigned if either did not arrive.
        revealPsbt: composed.revealPsbt || null,
        envelope: composed.envelope || null,
        // The donation verdict these bytes actually carry, with the fiat amount
        // and currency it settles, so the submit path books from compose time
        // rather than a fresh settings snapshot. `reservationId` is the review
        // claim the compose took on the queue, which the submit takes over.
        adsDonation: composed.adsPlan?.canSubmit
            ? {
                included: true,
                fiat: composed.adsPlan.donationFiat ?? null,
                currency: composed.adsPlan.currency ?? null,
                ...(typeof composed.adsPlan.reservationId === 'string' && composed.adsPlan.reservationId
                    ? { reservationId: composed.adsPlan.reservationId }
                    : {}),
            }
            : { included: false, fiat: null, currency: null },
        // The encoder's compression report for these exact bytes, so the
        // success screen can state the size actually stored on chain.
        compression: composed.compression || null,
    };
}
