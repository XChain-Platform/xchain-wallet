// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Finds an XChain action in the Taproot leaves of a transaction's inputs.

import { Psbt } from 'bitcoinjs-lib';
import { envelopeLeafFromPsbtInput } from 'xchain-sdk/src/cosigner/envelope.js';

/**
 * True when any leaf of any input of the transaction carries an action.
 *
 * @param {string} psbtHex
 * @returns {boolean}
 */
export function psbtInputCarriesAction(psbtHex) {
    return Psbt.fromHex(psbtHex).data.inputs.some((input) => (input.tapLeafScript || [])
        .some((leaf) => Boolean(envelopeLeafFromPsbtInput({ tapLeafScript: [leaf] }))));
}
