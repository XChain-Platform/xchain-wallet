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
    'alerts.title': "알림",

    'alerts.empty.title': "알림 없음",
    'alerts.empty.body': "지갑 활동, 보안, 가격 변경 사항이 여기에 표시됩니다.",
    'alerts.markAllRead': "모두 읽은 것으로 표시",
    'alerts.unread': "읽지 않음",
    'alerts.search': "알림 검색",
    'alerts.filter': "알림 필터링",
    'alerts.filterType': "알림 유형",
    'alerts.filterTypeHelp': "읽지 않은 알림이나 결제, 보안 등 하나 이상의 종류 등 선택한 알림만 표시합니다.",
    'alerts.matches': "{count} 알림 일치",
    'alerts.paymentDue.autoPayCannotSign': "자동 결제에서는 이 주소에 서명할 수 없습니다. 결제하려면 탭하세요.",
    'alerts.type.all': "모든 유형",
    'alerts.type.payments': "결제",
    'alerts.type.messages': "메시지",
    'alerts.type.security': "보안",
};

export const alertsAutopayCannotSign = messages['alerts.paymentDue.autoPayCannotSign'];
export default messages;
