// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'alerts.title': '通知',
    'alerts.empty.title': '没有通知',
    'alerts.empty.body': '钱包活动、安全提醒和价格变化会显示在这里。',
    'alerts.markAllRead': '全部标为已读',
    'alerts.unread': '未读',
    'alerts.search': '搜索通知',
    'alerts.filter': '筛选通知',
    'alerts.filterType': '通知类型',
    'alerts.filterTypeHelp': '仅显示您勾选的通知：未读通知，或付款、安全等一种或多种类型。',
    'alerts.matches': '有 {count} 条通知匹配',
    'alerts.paymentDue.autoPayCannotSign': '自动付款无法为此地址签名。点按以付款。',
    'alerts.type.all': '全部类型',
    'alerts.type.payments': '付款',
    'alerts.type.messages': '消息',
    'alerts.type.security': '安全',
};

export const alertsAutopayCannotSign = messages['alerts.paymentDue.autoPayCannotSign'];
export default messages;
