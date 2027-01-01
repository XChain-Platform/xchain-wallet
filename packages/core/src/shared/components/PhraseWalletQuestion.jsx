// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

// The question an import asks when a recovery phrase opens more than one
// wallet and its used addresses do not settle which one the person had.

import { Icon, ListPage, Notice } from '../../ui/index.js';
import { truncateAddress } from '../../ui/AddressText.jsx';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/importWallet.js';
import * as branding from '../../branding/branding.js';
import { ActionList, ActionListItem } from './ActionList.jsx';
import styles from './WalletTypeSelect.module.css';

/** The question itself: the heading of the step that asks it. */
export function phraseWalletQuestionTitle() {
    return t('importWallet.which.title');
}

/** @param {import('../utils/phraseWallets.js').PhraseWallet[]} wallets */
function finding(wallets) {
    const used = wallets.filter((wallet) => wallet.used === true).length;
    if (used > 1) return t('importWallet.which.bothUsed');
    if (used === 1) return t('importWallet.which.oneUsed');
    return wallets.some((wallet) => wallet.used === null)
        ? t('importWallet.which.notChecked')
        : t('importWallet.which.noneUsed');
}

function walletTitle(format) {
    if (format === 'freewallet-bip39') return t('importWallet.which.freewallet');
    if (format === 'counterwallet-legacy') return t('importWallet.which.freewalletOld');
    return t('importWallet.which.standard');
}

function walletUse({ used, ticker, address }) {
    const shown = truncateAddress(address);
    if (used === true) return t('importWallet.which.used', { coin: ticker, address: shown });
    return used === false
        ? t('importWallet.which.unused', { coin: ticker, address: shown })
        : t('importWallet.which.unknown', { coin: ticker, address: shown });
}

/**
 * @param {object} props
 * @param {import('../utils/phraseWallets.js').PhraseWallet[]} props.wallets
 * @param {(format: import('../utils/phraseWallets.js').PhraseFormat) => void} props.onChoose
 * @param {boolean} [props.busy]
 */
export function PhraseWalletQuestion({ wallets, onChoose, busy = false }) {
    return (
        <ListPage>
            <Notice tone="info" role="note">{finding(wallets)}</Notice>
            <ActionList label={phraseWalletQuestionTitle()}>
                {wallets.map((wallet) => (
                    <ActionListItem
                        key={wallet.format}
                        icon={wallet.format === 'bip39'
                            ? <Icon.WalletIcon />
                            : <img src={branding.freeWalletWallyUrl()} alt="" className={styles.walletTypeIcon} />}
                        title={walletTitle(wallet.format)}
                        description={walletUse(wallet)}
                        onClick={() => onChoose(wallet.format)}
                        disabled={busy}
                    />
                ))}
            </ActionList>
        </ListPage>
    );
}
