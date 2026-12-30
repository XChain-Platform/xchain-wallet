// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

/** The rows a describer gives a BATCH, one per step; none for another action. */
export function batchStepDetails(actionString) {
    const [action, , ...command] = String(actionString).split('|');
    return action === 'BATCH'
        ? command.join('|').split(';').map((step, index) => ({ label: `Step ${index + 1}`, value: step }))
        : [];
}
