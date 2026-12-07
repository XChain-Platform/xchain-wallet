// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import * as branding from '../../branding/branding.js';
import { NetworkFilter } from './NetworkFilter.jsx';
import styles from './NetworkFilterDropdown.module.css';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/screens/g11.js';

// Each entry carries the icon URL at module load time so the dropdown renders
// without any async work. Uses mainnet icons because callers store coin
// families ('bitcoin' / 'litecoin' / 'dogecoin'), not per-network chainIds.
export const NETWORK_OPTIONS = [
    { value: 'bitcoin',  get label() { return t('screen.send.bitcoin', undefined, 'Bitcoin'); },  iconUrl: branding.chainIconSmallUrl('bitcoin-mainnet') },
    { value: 'litecoin', get label() { return t('screen.send.litecoin', undefined, 'Litecoin'); }, iconUrl: branding.chainIconSmallUrl('litecoin-mainnet') },
    { value: 'dogecoin', get label() { return t('screen.send.dogecoin', undefined, 'Dogecoin'); }, iconUrl: branding.chainIconSmallUrl('dogecoin-mainnet') },
];

const chainRegistry = {
    byCoin(coin) {
        const option = NETWORK_OPTIONS.find((entry) => entry.value === coin);
        return option ? [{ id: `${coin}-mainnet`, displayName: option.label }] : [];
    },
};

/**
 * Network filter dropdown shared by the contacts list and the Send address
 * book. A native <select> can't render images inside options, so this is a
 * small trigger + popover pattern: the filter icon for "All Networks" and the
 * coin icon for each chain. Designed to sit as a flex item (it sizes to its
 * container, e.g. 50% of a search/filter toolbar).
 *
 * @param {object} props
 * @param {'all' | string} props.value      currently selected network
 * @param {(value: string) => void} props.onChange
 * @param {'sm' | 'md' | 'lg'} [props.size]
 * @param {boolean} [props.announceNetworkCount]
 * @param {boolean} [props.iconOnly]  draw only the trigger icon; the name stays
 *   in the title and the accessible name. On by default so toolbar filters do
 *   not draw network names
 * @param {boolean} [props.fieldTrigger]  draw the trigger like the standard
 *   network field (name text, list icon, no accent fill), as the own-address
 *   picker does
 */
export function NetworkFilterDropdown({
    value,
    onChange,
    size = 'md',
    announceNetworkCount = false,
    iconOnly = true,
    fieldTrigger = false,
}) {
    const selectedValue = value || 'all';
    const selectedName = selectedValue === 'all'
        ? t('common.allNetworks')
        : (NETWORK_OPTIONS.find((entry) => entry.value === selectedValue)?.label || selectedValue);
    const ariaLabel = announceNetworkCount && selectedValue === 'all'
        ? t('components.networkFilterDropdown.filterByNetworkAll', { count: NETWORK_OPTIONS.length })
        : t('components.networkFilterDropdown.filterByNetworkNamed', { name: selectedName });

    return (
        <div className={`${styles.networkWrap} ${styles[size] || ''}`.trim()}>
            <NetworkFilter
                chainRegistry={chainRegistry}
                coinFamilies={NETWORK_OPTIONS.map((entry) => entry.value)}
                value={selectedValue}
                onChange={onChange}
                ariaLabel={ariaLabel}
                size={size}
                iconOnly={iconOnly}
                fieldTrigger={fieldTrigger}
            />
        </div>
    );
}
