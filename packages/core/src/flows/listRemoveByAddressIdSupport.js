// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import {
    LIST_REMOVE_BY_ADDRESS_ID_ACTIVATION_HEIGHTS,
    resolveWalletSignedPolicyActive,
    walletPolicyBlockHeight,
} from './protocolActivations.js';

/**
 * Whether the chain matches address-list removals by address id, so a member
 * stored in a form the chain no longer accepts can still be removed. Answers
 * false before the activation height and when the chain height is unreadable.
 *
 * @param {{ sdkRegistry: any, chainId: string, heights?: Record<string, number> }} params
 * @returns {Promise<boolean>}
 */
export async function listRemoveByAddressIdSupport({
    sdkRegistry, chainId, heights = LIST_REMOVE_BY_ADDRESS_ID_ACTIVATION_HEIGHTS,
}) {
    return resolveWalletSignedPolicyActive({
        chainId,
        heights,
        getBlockHeight: async () => walletPolicyBlockHeight(await sdkRegistry?.get(chainId)),
    });
}
