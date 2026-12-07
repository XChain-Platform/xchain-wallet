// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// English copy for the `shell.*` keys, loaded at startup by i18n/index.js.

import { addEnglish } from '../../store.js';

const messages = {
    // --- shell ---------------------------------------------------
    'shell.markets.selectAsset': 'Choose Asset',
    'shell.markets.back': 'Back to markets',
    'shell.settings.back': 'Back to settings',
    'shell.privateKeyQr': 'Private key QR',
    'shell.messageSent': 'Message sent',
    'shell.cannotOpenLink': "Can't open link",
    'shell.waitingLinkDropped': 'The waiting payment link was dropped.',
    'shell.dismiss': 'Dismiss Notice',
    'shell.unknownState': 'unknown state "{state}"',
    'shell.reachabilityLine.lastChecked': 'Last checked {time} ago.',
    'shell.reachabilityLine.seconds': '{value}s',
    'shell.reachabilityLine.minutes': '{value}m',
    'shell.reachabilityLine.hours': '{value}h',
    'shell.reachabilityLine.unknown': 'Unknown',
    'shell.queuedBroadcastBanner.transactionsReady': '{count, plural, one {1 transaction is ready to send.} other {{count} transactions are ready to send.}}',
    'shell.queuedBroadcastBanner.review': 'Review',
    'shell.queuedBroadcastBanner.transactionSent': 'Transaction sent.',
    'shell.queuedBroadcastBanner.transactionRemoved': 'Transaction removed from the queue.',
    'shell.queuedBroadcastBanner.removeFailed': "Couldn't remove this transaction. It's still waiting to send.",
    'shell.queuedBroadcastBanner.removeUnconfirmed': "Couldn't confirm whether this transaction was removed. Check the queue again.",
    'shell.queuedBroadcastBanner.permanentFailureRemoved': 'The network refused this transaction for good, so it was removed from the queue. Check your activity first: it may already have gone through.',
    'shell.queuedBroadcastBanner.removedWithoutSending': "This transaction is no longer in the queue and wasn't sent this time. Check your activity to see what happened to it.",
    'shell.queuedBroadcastBanner.sendingElsewhere': 'This transaction is being sent from another window. Wait for that send to finish.',
    'shell.queuedBroadcastBanner.retryAfter': 'Sending failed, and the transaction is still queued. Try again in {seconds} {seconds, plural, one {second} other {seconds}}.',
    'shell.queuedBroadcastBanner.retryWhenReachable': 'Sending failed, and the transaction is still queued. You can try sending it again once the network is reachable.',
    'shell.queuedBroadcastBanner.justNow': 'just now',
    'shell.queuedBroadcastBanner.secondsAgo': '{value}s ago',
    'shell.queuedBroadcastBanner.minutesAgo': '{value}m ago',
    'shell.queuedBroadcastBanner.hoursAgo': '{value}h ago',

    // Copy moved out of JSX literals by the i18n sweep.
    'shell.header.appHeader': 'App header',
    'shell.header.notifications': 'Notifications',
    'shell.header.notificationsUnread': 'Notifications, {count} unread',
    'shell.header.notificationsAction': 'Notifications, {count} unread, {action} needs your action',
    'shell.settingsButton.noWallet': 'No wallet',
    'shell.devVariantBadge.devVariant': 'Dev variant: {variant}',
    'shell.devVariantBadge.dragToMove': 'Drag to move',
    'shell.devVariantBadge.variant': 'variant',
    'shell.devVariantBadge.thresholdPx': 'Threshold: {THRESHOLD_PX}px',
    'shell.devVariantBadge.pickVariant': 'Pick variant',
    'shell.devVariantBadge.autoByViewport': 'auto · by viewport',
    'shell.devVariantBadge.smallMobile': 'small · mobile',
    'shell.devVariantBadge.fullDesktop': 'full · desktop',
    'shell.devVariantBadge.sidebarChromePanel': 'sidebar · chrome panel',
    'shell.devVariantBadge.extensionChromePopup': 'extension · chrome popup',
};

addEnglish(messages);

export default messages;
