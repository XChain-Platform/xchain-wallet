// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../store.js';

const messages = {
    'watch.title': 'Watch',
    // The Watch settings page group headings.
    'watch.group.onWatch': 'On your watch',
    'watch.group.background': 'Background activity',
    'watch.showWallet': 'Show wallet on watch',
    'watch.showWallet.line': 'Send balances and alerts to your watch',
    'watch.tokens': 'Tokens on watch',
    'watch.tokens.line': 'Which tokens it lists',
    'watch.tokens.followHome': 'Follow Home',
    'watch.tokens.pinnedOnly': 'Pinned only',
    'watch.startIn': 'Start in',
    'watch.startIn.line': 'What your watch shows first',
    'watch.startIn.fiat': 'Fiat',
    'watch.startIn.units': 'Units',
    'watch.showTotal': 'Show total on watch face and Tile',
    'watch.showTotal.line': 'Your wallet total on the watch face',
    'watch.backgroundActivityCheck': 'Background activity check',
    'watch.backgroundActivityCheck.line': 'Looks for new activity a few times a day',
    'watch.backgroundActivityCheck.help':
        "Checks this wallet's public addresses a few times a day and alerts you when activity changes.",
    'watch.backgroundActivityRuns': 'Last runs ({count})',
    'watch.backgroundActivityRuns.line': 'Latest check first',
    'watch.backgroundActivityNeverRun': 'No background checks have run yet.',
    'watch.value.on': 'On',
    'watch.value.off': 'Off',
    'watch.status.title': 'Status',
    'watch.status.paired': 'Paired',
    'watch.status.paired.line': 'Whether a watch is paired with this phone',
    'watch.status.installed': 'Installed',
    'watch.status.installed.line': 'Whether XChain is on your watch',
    'watch.status.reachable': 'Reachable',
    'watch.status.reachable.line': 'Whether your watch can be reached now',
    'watch.status.lastSync': 'Last sync',
    'watch.status.lastSync.line': 'When it last updated',
    'watch.status.hint.pairApple': 'Pair a watch in the Apple Watch app',
    'watch.status.hint.installApple': 'Turn on XChain in the Apple Watch app',
    'watch.status.hint.installWear': 'Install XChain from Google Play on your watch',
    'watch.status.hint.unreachable': 'Bring your watch near',
    'watch.sendTestAlert': 'Send test alert',
    'watch.sendTestAlert.line': 'Check that alerts reach your watch',
    'watch.testAlert.title': 'Test alert',
    'watch.testAlert.body': 'Your watch is getting alerts.',
    'watch.testAlert.notificationError':
        'Notifications are off for XChain Wallet. Open Settings, Preferences, Notifications and allow them to send the test alert.',
    'watch.removeData': 'Remove watch data',
    'watch.removeData.line': 'Clear balances and alerts from your watch',
    'watch.newActivity.title': 'New activity',
    'watch.newActivity.body': 'Open XChain Wallet to see what changed.',
    'watch.torUnavailable': 'Not available while Tor routing is on.',
    'watch.openOnPhone': 'Open on phone',
    'watch.checkYourPhone': 'Check your iPhone',
    'watch.dismissRequest': 'Dismiss',
    'watch.mobileAutopayNotice':
        'Auto pay runs only while XChain Wallet is open on this phone. To keep auto pay running when you are away, leave the XChain Wallet desktop app or browser extension running.',
};

addEnglish(messages);

export default messages;
