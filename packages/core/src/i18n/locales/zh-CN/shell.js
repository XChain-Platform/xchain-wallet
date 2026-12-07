// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const messages = {
    'shell.markets.selectAsset': '选择资产',
    'shell.markets.back': '回到市场',
    'shell.settings.back': '返回设置',
    'shell.privateKeyQr': '私钥 QR 码',
    'shell.messageSent': '消息已发送',
    'shell.cannotOpenLink': '无法打开链接',
    'shell.waitingLinkDropped': '已取消等待中的付款链接。',
    'shell.dismiss': '关闭通知',
    'shell.unknownState': '未知状态“{state}”',
    'shell.reachabilityLine.lastChecked': '上次检查：{time}前。',
    'shell.reachabilityLine.seconds': '{value}秒',
    'shell.reachabilityLine.minutes': '{value}分钟',
    'shell.reachabilityLine.hours': '{value}小时',
    'shell.reachabilityLine.unknown': '未知',
    'shell.queuedBroadcastBanner.transactionsReady': '{count, plural, one {1 笔交易已可发送。} other {{count} 笔交易已可发送。}}',
    'shell.queuedBroadcastBanner.review': '查看',
    'shell.queuedBroadcastBanner.transactionSent': '交易已发送。',
    'shell.queuedBroadcastBanner.transactionRemoved': '交易已从队列中移除。',
    'shell.queuedBroadcastBanner.removeFailed': '无法移除此交易。它仍在等待发送。',
    'shell.queuedBroadcastBanner.removeUnconfirmed': '无法确认是否已移除此交易。请再次检查队列。',
    'shell.queuedBroadcastBanner.permanentFailureRemoved': '网络已永久拒绝此交易，因此已将其从队列中移除。请先查看活动记录：它可能已经成功发送。',
    'shell.queuedBroadcastBanner.removedWithoutSending': '此交易已不在队列中，且本次未发送。请查看活动记录，了解它的处理情况。',
    'shell.queuedBroadcastBanner.sendingElsewhere': '正在从另一个窗口发送此交易。请等待该发送操作完成。',
    'shell.queuedBroadcastBanner.retryAfter': '发送失败，交易仍在队列中。请在 {seconds}{seconds, plural, one {秒} other {秒}}后重试。',
    'shell.queuedBroadcastBanner.retryWhenReachable': '发送失败，交易仍在队列中。网络恢复连接后，您可以再次尝试发送。',
    'shell.queuedBroadcastBanner.justNow': '刚刚',
    'shell.queuedBroadcastBanner.secondsAgo': '{value}秒前',
    'shell.queuedBroadcastBanner.minutesAgo': '{value}分钟前',
    'shell.queuedBroadcastBanner.hoursAgo': '{value}小时前',
    'shell.header.appHeader': '应用标题栏',
    'shell.header.notifications': '通知',
    'shell.header.notificationsUnread': '通知，{count}未读',
    'shell.header.notificationsAction': '通知，{count}条未读，{action}需要您处理',
    'shell.settingsButton.noWallet': '没有钱包',
    'shell.devVariantBadge.devVariant': '开发版本：{variant}',
    'shell.devVariantBadge.dragToMove': '拖动以移动',
    'shell.devVariantBadge.variant': '变体',
    'shell.devVariantBadge.thresholdPx': '阈值：{THRESHOLD_PX}像素',
    'shell.devVariantBadge.pickVariant': '选择变体',
    'shell.devVariantBadge.autoByViewport': '自动 · 按视口',
    'shell.devVariantBadge.smallMobile': '小型 · 移动端',
    'shell.devVariantBadge.fullDesktop': '完整 · 桌面端',
    'shell.devVariantBadge.sidebarChromePanel': '侧边栏 · Chrome 面板',
    'shell.devVariantBadge.extensionChromePopup': '扩展程序 · Chrome 弹出窗口',
};

export default messages;

