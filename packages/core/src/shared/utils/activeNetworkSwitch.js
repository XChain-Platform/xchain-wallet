import '../../i18n/locales/en/screens/g16.js';
import '../../i18n/locales/en/screens/pinned23.js';
// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { NETWORKS, NETWORK_DEFAULT } from '../../schemas/settings.js';
import { writeLastView } from './lastViewMemory.js';
import { t } from '../../i18n/index.js';

export const ACTIVE_NETWORK_OPTIONS = /** @type {const} */ ([
    { value: 'mainnet', label: t('screen.activeNetworkSwitch.mainnet', {}, 'Mainnet') },
    { value: 'testnet', label: t('screen.activeNetworkSwitch.testnet', {}, 'Testnet') },
    { value: 'regtest', label: t('screen.activeNetworkSwitch.regtest', {}, 'Regtest') },
]);

/**
 * Return a valid active network, preserving the schema's Mainnet default.
 *
 * @param {unknown} value
 * @returns {'mainnet'|'testnet'|'regtest'}
 */
export function normalizeActiveNetwork(value) {
    return NETWORKS.includes(value) ? value : NETWORK_DEFAULT;
}

/**
 * Return the user-facing label for an active network value.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function activeNetworkLabel(value) {
    const network = normalizeActiveNetwork(value);
    return ACTIVE_NETWORK_OPTIONS.find((option) => option.value === network)?.label
        || t('screen.activeNetworkSwitch.mainnet', {}, 'Mainnet');
}

/**
 * Mainnet and Testnet are always offered. Regtest is a local developer
 * network, so it is listed only with Developer Mode on, or while it is the
 * persisted selection so a wallet left on it always has a way back off it.
 *
 * @param {{ developerMode?: boolean, current?: unknown }} opts
 */
export function activeNetworkOptions({ developerMode = false, current } = {}) {
    if (developerMode || normalizeActiveNetwork(current) === 'regtest') {
        return ACTIVE_NETWORK_OPTIONS;
    }
    return ACTIVE_NETWORK_OPTIONS.filter((option) => option.value !== 'regtest');
}

/**
 * Describe the reload, data boundary, and required unlock consistently.
 *
 * @param {unknown} current
 * @param {unknown} next
 */
export function activeNetworkSwitchCopy(current, next) {
    const from = activeNetworkLabel(current);
    const to = activeNetworkLabel(next);
    return {
        title: t('settings.network.switchTitle', { network: to }, 'Switch to {network}?'),
        message: t(
            'settings.network.switchMessage',
            { nextNetwork: to, currentNetwork: from },
            'The wallet will reload and show {nextNetwork} networks. Your {currentNetwork} balances and network settings stay unchanged. Unlock the wallet again after it reloads.',
        ),
    };
}

/**
 * Confirm the reload and the visible data boundary before switching networks.
 *
 * @param {unknown} current
 * @param {unknown} next
 * @param {(message: string) => boolean} [confirm]
 */
export function confirmActiveNetworkSwitch(current, next, confirm = globalThis.confirm) {
    if (!NETWORKS.includes(next)) return false;
    const from = activeNetworkLabel(current);
    const to = activeNetworkLabel(next);
    if (from === to) return false;
    if (typeof confirm !== 'function') return false;
    return confirm(
        t(
            'screen.activeNetworkSwitch.confirmSwitch',
            { from, to },
            'Switch from {from} to {to}? The wallet will reload and refresh balances and history for {to}. {from} data stays saved and hidden until you switch back.',
        ),
    );
}

/**
 * Persist through the host route that also prepares the destination network.
 *
 * @param {object} opts
 * @param {object} [opts.messaging]
 * @param {(patch: Record<string, unknown>) => Promise<any>} [opts.update]
 * @param {string} [opts.walletId]
 * @param {unknown} opts.network
 */
export async function persistActiveNetwork({ messaging, update, walletId, network }) {
    if (!NETWORKS.includes(network)) throw new Error(t("screen.activeNetworkSwitch.aValidActiveNetworkIsRequired", {}, "A valid active network is required."));
    if (typeof messaging?.setActiveNetwork === 'function' && walletId) {
        const result = await messaging.setActiveNetwork({ walletId, network });
        // Start network reloads from Home instead of restoring a route whose
        // content belongs to the network the user just left.
        writeLastView(walletId, 'home');
        if (result?.addresses?.skipped === 'no-signer') {
            if (typeof messaging.lockWallet !== 'function') {
                throw new Error(t("screen.activeNetworkSwitch.unlockYourWalletToFinishSwitchingNetworks", {}, "Unlock your wallet to finish switching networks."));
            }
            await messaging.lockWallet();
            return { ...result, requiresUnlock: true };
        }
        return result;
    }
    if (typeof update === 'function') {
        const settings = await update({ activeNetwork: network });
        if (walletId) writeLastView(walletId, 'home');
        return { settings };
    }
    throw new Error(t('screen.pinned23.activeNetworkSwitchUnavailable', undefined, "Active network switching isn't available in this shell."));
}
