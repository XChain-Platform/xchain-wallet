import '../i18n/locales/en/screens/g16Boot.js';
import { t } from '../i18n/index.js';
// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The single source of the wallet-level alerts the Alerts panel lists.
// Keep every alert and its wording here, so no shell carries a copy that drifts.
//
// A shell surfaces an alert by passing its handler and hides it by passing
// nothing, the same contract as the Actions menu (actionEntries.js).

import { pendingMigrationSweeps } from '../flows/migrationSweeps.js';
import { defaultRegistry } from '../registry/index.js';
import { tickerForCoin } from '../registry/coinTicker.js';
import { airdropCopy, fitAlertCopy, paymentDueCopy } from './alertCopy.js';

/** The coin ticker for a chain id, or '' when the chain is unknown. */
function tickerForChainId(chainId) {
    try {
        const descriptor = defaultRegistry().get(chainId);
        return descriptor ? tickerForCoin(descriptor.coin) : '';
    } catch {
        return '';
    }
}

/**
 * The Home notices that announce something to act on (a payment due on a
 * matched order, a pending airdrop to resume), as notification items with the
 * same wording and the same destination as the Home notice. Pure: the caller
 * passes the rows Home reads and the handlers that open each destination.
 *
 * `coinpaysIncomplete` marks a payments-due scan that was capped: the rows
 * passed may omit the oldest pending payment, so one extra item says the list
 * is partial and opens the pay form with no payment named, which runs its own
 * scan and says when that scan is partial too, even when no row was returned.
 *
 * @param {{ pendingCoinpays?: any[], coinpaysIncomplete?: boolean, pendingAirdrops?: any[], isWatcherMode?: boolean, at?: number }} state
 * @param {{ onResumeCoinpay?: (ref: object) => void, onResumeAirdrop?: (id: string) => void }} [handlers]
 * @returns {WalletAlert[]}
 */
export function buildPendingNoticeAlerts({ pendingCoinpays = [], coinpaysIncomplete = false, pendingAirdrops = [], isWatcherMode = false, at = Date.now() } = {}, handlers = {}) {
    const { onResumeCoinpay, onResumeAirdrop } = handlers || {};
    const alerts = [];
    if (typeof onResumeCoinpay === 'function' && coinpaysIncomplete === true) {
        alerts.push({
            id: 'payment-due:incomplete',
            type: 'payments',
            severity: 'info',
            ...fitAlertCopy({ label: t("screen.alertCopy.paymentDue", {}, "Payment due"), title: t("screen.walletAlerts.somePaymentsDidNotLoad", {}, "Some payments did not load"), message: t("screen.walletAlerts.olderPaymentsMayBeMissing", {}, "Older payments may be missing") }),
            at,
            read: false,
            action: { label: t("screen.walletAlerts.reviewPayments", {}, "Review payments"), onSelect: () => onResumeCoinpay({}) },
        });
    }
    if (typeof onResumeCoinpay === 'function') {
        for (const rec of Array.isArray(pendingCoinpays) ? pendingCoinpays : []) {
            if (!rec) continue;
            const ticker = tickerForChainId(rec.chainId);
            alerts.push({
                id: `payment-due:${rec.chainId}:${rec.orderMatchActionIndex}`,
                type: 'payments',
                severity: 'info',
                ...(rec.attention ? { attention: rec.attention } : {}),
                ...paymentDueCopy({ amount: rec.coinAmount, ticker, order: rec.orderMatchActionIndex, watcher: isWatcherMode }),
                at,
                read: false,
                action: {
                    label: t("screen.walletAlerts.payNow", {}, "Pay now"),
                    onSelect: () => onResumeCoinpay({
                        chainId: rec.chainId,
                        address: rec.address,
                        orderMatchActionIndex: rec.orderMatchActionIndex,
                    }),
                },
            });
        }
    }
    if (!isWatcherMode && typeof onResumeAirdrop === 'function') {
        for (const rec of Array.isArray(pendingAirdrops) ? pendingAirdrops : []) {
            if (!rec?.id) continue;
            alerts.push({
                id: `airdrop-pending:${rec.id}`,
                type: 'activity',
                severity: 'info',
                ...airdropCopy({ amount: rec.amountPer, token: rec.token, count: rec.recipients?.length ?? 0, stage: rec.stage }),
                at,
                read: false,
                action: { label: t("screen.walletAlerts.resumeAirdrop", {}, "Resume airdrop"), onSelect: () => onResumeAirdrop(rec.id) },
            });
        }
    }
    return alerts;
}

const NOTICE_ID_PREFIXES = ['payment-due:', 'airdrop-pending:'];

// Items buildWalletAlerts works out from the wallet each time. Reading one
// stores a copy that holds only its read state.
const DERIVED_IDS = new Set(['unread-messages', 'migration-sweeps', 'legacy-format']);

// Alert ids that need the user to act, not just read, and that stay live only
// while the thing is pending: a payment due on a matched order, an airdrop
// waiting to be signed or resumed, an unfinished migration sweep. Everything
// else (a confirmed transaction, a price move, unread messages, the stored
// history rows, the older-phrase-format offer) is ordinary.
const ACTION_REQUIRED_ID_PREFIXES = ['payment-due:', 'airdrop-pending:', 'migration-sweeps'];

/** True for an alert that needs the user to act (drives the red bell). */
export function isActionRequiredAlert(alert) {
    const id = alert?.id;
    return typeof id === 'string' && ACTION_REQUIRED_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/** True for an id of a notice-backed item (payment due, pending airdrop). */
export function isNoticeAlertId(id) {
    return typeof id === 'string' && NOTICE_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/**
 * Drops the stored copy of a notice-backed or wallet-derived item that is no
 * longer live. These items are live, not history: they list only while they
 * apply, whether or not they were read. Every list and counter filters stored
 * rows through this, so no shell shows a dead copy.
 *
 * The unread-messages item keeps one id for every count, so its stored copy
 * applies only while the count it was read at still stands. Otherwise reading
 * it once would hide every later message from the bell.
 *
 * @param {any[]} rows       stored inbox rows
 * @param {any[]} liveAlerts items buildPendingNoticeAlerts and buildWalletAlerts returned now
 * @returns {any[]}
 */
export function withoutDeadNoticeAlerts(rows, liveAlerts = []) {
    const live = new Map((Array.isArray(liveAlerts) ? liveAlerts : []).filter(Boolean).map((alert) => [alert.id, alert]));
    return (Array.isArray(rows) ? rows : []).filter((row) => {
        if (!isNoticeAlertId(row?.id) && !DERIVED_IDS.has(row?.id)) return true;
        if (!live.has(row.id)) return false;
        return row.id !== 'unread-messages' || live.get(row.id).message === row.message;
    });
}

/**
 * @typedef {Object} WalletAlert
 * @property {string} id              stable alert id, also the list key
 * @property {'price'|'activity'|'payments'|'messages'|'security'|'wallet'} type
 * @property {string} title
 * @property {string} message
 * @property {{ label: string, onSelect: () => void }} action
 */

/**
 * Build the alerts for the active wallet, in the order the panel lists them.
 *
 * @param {{ activeWallet?: { format?: string }|null, messagingUnread?: number, inboxAlerts?: WalletAlert[], at?: number }} state
 * @param {{ onMessaging?: () => void, onMigrateToBip39?: () => void }} [handlers]
 * @returns {WalletAlert[]}
 */
export function buildWalletAlerts({ activeWallet = null, messagingUnread = 0, inboxAlerts = [], at = Date.now() } = {}, handlers = {}) {
    const { onMessaging, onMigrateToBip39 } = handlers || {};
    const alerts = [];
    // Show unread messages only when the shell can open Messaging.
    if (messagingUnread > 0 && typeof onMessaging === 'function') {
        alerts.push({
            id: 'unread-messages',
            type: 'messages',
            severity: 'info',
            label: t("screen.walletAlerts.messages", {}, "Messages"),
            title: t("screen.walletAlerts.unreadMessages", {}, "Unread messages"),
            message: t(
                'screen.walletAlerts.conversationsUnread',
                { count: messagingUnread, countLabel: messagingUnread > 99 ? '99+' : String(messagingUnread) },
                '{count, plural, one {{countLabel} conversation has unread messages} other {{countLabel} conversations have unread messages}}',
            ),
            at,
            read: false,
            action: { label: t("screen.walletAlerts.openMessaging", {}, "Open Messaging"), onSelect: onMessaging },
        });
    }
    // Offer the BIP39 upgrade only for a legacy-format wallet the shell can migrate.
    // An upgrade with legacy addresses still to sweep offers its list instead,
    // since a second upgrade would make another phrase and another wallet.
    const migrationOpen = activeWallet?.format === 'counterwallet-legacy'
        && typeof onMigrateToBip39 === 'function'
        && pendingMigrationSweeps(activeWallet?.id) !== null;
    if (migrationOpen) {
        alerts.push({
            id: 'migration-sweeps',
            type: 'wallet',
            severity: 'info',
            label: t("settings.thisWallet.wallet", {}, "Wallet"),
            title: t("screen.walletAlerts.migrationInProgress", {}, "Migration in progress"),
            message: t("screen.walletAlerts.someAddressesAreNotSweptYet", {}, "Some addresses aren't swept yet"),
            at,
            read: false,
            action: { label: t("screen.walletAlerts.continueMigration", {}, "Continue migration"), onSelect: onMigrateToBip39 },
        });
    } else if (activeWallet?.format === 'counterwallet-legacy' && typeof onMigrateToBip39 === 'function') {
        alerts.push({
            id: 'legacy-format',
            type: 'wallet',
            severity: 'info',
            label: t("settings.thisWallet.wallet", {}, "Wallet"),
            title: t("screen.walletAlerts.olderRecoveryPhraseFormat", {}, "Older recovery phrase format"),
            message: t("screen.walletAlerts.walletWorksUpgradingIsOptional", {}, "Wallet works. Upgrading is optional."),
            at,
            // The upgrade is optional, so it lists as read and never counts for the bell.
            read: true,
            action: { label: t("screen.walletAlerts.upgradeRecoveryPhrase", {}, "Upgrade recovery phrase"), onSelect: onMigrateToBip39 },
        });
    }
    const persistedById = new Map((Array.isArray(inboxAlerts) ? inboxAlerts : [])
        .filter(Boolean).map((alert) => [alert.id, alert]));
    for (let index = 0; index < alerts.length; index += 1) {
        const stored = persistedById.get(alerts[index].id);
        if (stored) alerts[index] = { ...stored, ...alerts[index], at: stored.at, read: stored.read === true || alerts[index].read };
    }
    const derivedIds = new Set(alerts.map((alert) => alert.id));
    const persisted = (Array.isArray(inboxAlerts) ? inboxAlerts : [])
        .filter((alert) => alert && !derivedIds.has(alert.id));
    return [...alerts, ...persisted].sort((a, b) => Number(b.at || 0) - Number(a.at || 0));
}
