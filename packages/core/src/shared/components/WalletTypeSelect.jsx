// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The recovery-phrase wallet type: BIP39, or the legacy FreeWallet /
// Dogewallet / PartyWallet word list. Every screen that takes a recovery phrase draws this
// one control, so a phrase refused on one screen is refused the same way, with
// the same choice offered, on every other.

import { Icon, IconSelect } from '../../ui/index.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/importWallet.js';
import * as branding from '../../branding/branding.js';
import styles from './WalletTypeSelect.module.css';

/**
 * @param {object} props
 * @param {string} props.id                          unique on its screen
 * @param {'bip39' | 'freewallet'} props.value
 * @param {(next: 'bip39' | 'freewallet') => void} props.onChange
 * @param {boolean} [props.disabled]
 */
export function WalletTypeSelect({ id, value, onChange, disabled }) {
    return (
        <IconSelect
            id={id}
            label={t('importWallet.walletType')}
            help={t('importWallet.walletTypeHelp')}
            value={value}
            onChange={onChange}
            disabled={disabled}
            wrapSelectedLabel
            options={[
                {
                    value: 'bip39',
                    label: t('importWallet.walletType.bip39'),
                    sub: t('importWallet.walletType.bip39Description'),
                    icon: <Icon.DocumentIcon />,
                },
                {
                    value: 'freewallet',
                    label: t('importWallet.walletType.legacy'),
                    sub: t('importWallet.walletType.legacyDescription'),
                    icon: <img src={branding.freeWalletWallyUrl()} alt="" className={styles.walletTypeIcon} />,
                },
            ]}
        />
    );
}
