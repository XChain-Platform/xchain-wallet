// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { ConfirmModal } from './ConfirmModal.jsx';
import { TrashIcon } from '../../ui/icons/index.jsx';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/g01a.js';

export const DEMO_EXIT_MESSAGE = t('screen.DemoExitConfirm.message', {}, "This permanently deletes the demo wallet and all of its sample accounts, addresses, balances, and history from this device. Real wallets and their data aren't affected. If another wallet is available, the app opens it. Otherwise, the app clears the local demo wallet data and returns you to wallet setup. This can't be undone.");

/**
 * Shared destructive confirmation for every user-triggered demo exit.
 *
 * @param {object} props
 * @param {boolean} props.busy
 * @param {string | null} props.error
 * @param {() => void} props.onConfirm
 * @param {() => void} props.onCancel
 * @param {string} [props.message]
 */
export function DemoExitConfirm({ busy, error, onConfirm, onCancel, message = DEMO_EXIT_MESSAGE }) {
    return (
        <ConfirmModal
            title={t('components.demoExitConfirm.exitDemoAndDeleteIts')}
            message={message}
            confirmLabel={t('walletDetails.exitDemoAction')}
            confirmIcon={<TrashIcon />}
            danger
            busy={busy}
            error={error}
            onConfirm={onConfirm}
            onCancel={onCancel}
        />
    );
}
