// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'alerts.title': '通知',
    'alerts.empty.title': '通知はありません',
    'alerts.empty.body': 'ウォレットの動き、セキュリティ、価格変動がここに表示されます。',
    'alerts.markAllRead': 'すべて既読にする',
    'alerts.unread': '未読',
    'alerts.search': '通知を検索',
    'alerts.filter': '通知を絞り込む',
    'alerts.filterType': '通知の種類',
    'alerts.filterTypeHelp': '選択した通知だけを表示します。未読、または支払いやセキュリティなど一つ以上の種類を選べます。',
    'alerts.matches': '{count} 件の通知が一致',
    'alerts.paymentDue.autoPayCannotSign': '自動支払いではこのアドレスのトランザクションに署名できません。タップして支払ってください。',
    'alerts.type.all': 'すべての種類',
    'alerts.type.payments': '支払い',
    'alerts.type.messages': 'メッセージ',
    'alerts.type.security': 'セキュリティ',
};

export const alertsAutopayCannotSign = messages['alerts.paymentDue.autoPayCannotSign'];
export default messages;
