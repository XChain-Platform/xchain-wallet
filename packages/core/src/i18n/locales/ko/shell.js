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

    'shell.markets.selectAsset': "자산 선택",
    'shell.markets.back': "시장으로 돌아가기",
    'shell.settings.back': "설정으로 돌아가기",
    'shell.privateKeyQr': "개인 키 QR",
    'shell.messageSent': "메시지를 보냈습니다",
    'shell.cannotOpenLink': "링크를 열 수 없습니다",
    'shell.waitingLinkDropped': "대기 중이던 결제 링크가 삭제되었습니다.",
    'shell.dismiss': "알림 닫기",
    'shell.unknownState': "알 수 없는 상태 \"{state}\"",
    'shell.reachabilityLine.lastChecked': "{time} 전에 마지막으로 확인했습니다.",
    'shell.reachabilityLine.seconds': "{value}초",
    'shell.reachabilityLine.minutes': "{value}분",
    'shell.reachabilityLine.hours': "{value}시간",
    'shell.reachabilityLine.unknown': "알 수 없음",
    'shell.queuedBroadcastBanner.transactionsReady': "{count, plural, one {거래 1건을 보낼 준비가 되었습니다.} other {거래 {count}건을 보낼 준비가 되었습니다.}}",
    'shell.queuedBroadcastBanner.review': "검토",
    'shell.queuedBroadcastBanner.transactionSent': "거래를 보냈습니다.",
    'shell.queuedBroadcastBanner.transactionRemoved': "거래를 대기열에서 제거했습니다.",
    'shell.queuedBroadcastBanner.removeFailed': "이 거래를 제거하지 못했습니다. 아직 보내기 대기열에 있습니다.",
    'shell.queuedBroadcastBanner.removeUnconfirmed': "이 거래가 제거되었는지 확인할 수 없습니다. 대기열을 다시 확인하세요.",
    'shell.queuedBroadcastBanner.permanentFailureRemoved': "네트워크가 이 거래를 영구적으로 거부하여 대기열에서 제거되었습니다. 이미 처리되었을 수도 있으므로 먼저 활동을 확인하세요.",
    'shell.queuedBroadcastBanner.removedWithoutSending': "이 거래는 더 이상 대기열에 없으며 이번에는 보내지지 않았습니다. 활동에서 이 거래에 무슨 일이 있었는지 확인하세요.",
    'shell.queuedBroadcastBanner.sendingElsewhere': "이 거래를 다른 창에서 보내고 있습니다. 보내기가 끝날 때까지 기다리세요.",
    'shell.queuedBroadcastBanner.retryAfter': "보내기에 실패했으며 거래가 아직 대기열에 있습니다. {seconds}{seconds, plural, one {초} other {초}} 후에 다시 시도하세요.",
    'shell.queuedBroadcastBanner.retryWhenReachable': "보내기에 실패했으며 거래가 아직 대기열에 있습니다. 네트워크에 연결할 수 있게 되면 다시 보내 보세요.",
    'shell.queuedBroadcastBanner.justNow': "방금",
    'shell.queuedBroadcastBanner.secondsAgo': "{value}초 전",
    'shell.queuedBroadcastBanner.minutesAgo': "{value}분 전",
    'shell.queuedBroadcastBanner.hoursAgo': "{value}시간 전",
    'shell.header.appHeader': "앱 헤더",
    'shell.header.notifications': "알림",
    'shell.header.notificationsUnread': "알림, 읽지 않음 {count}개",
    'shell.header.notificationsAction': "알림, 읽지 않음 {count}개, {action} 조치가 필요합니다",
    'shell.settingsButton.noWallet': "지갑 없음",
    'shell.devVariantBadge.devVariant': "개발 변형: {variant}",
    'shell.devVariantBadge.dragToMove': "드래그하여 이동",
    'shell.devVariantBadge.variant': "변형",
    'shell.devVariantBadge.thresholdPx': "임계값: {THRESHOLD_PX}px",
    'shell.devVariantBadge.pickVariant': "변형 선택",
    'shell.devVariantBadge.autoByViewport': "자동 · 뷰포트 기준",
    'shell.devVariantBadge.smallMobile': "소형 · 모바일",
    'shell.devVariantBadge.fullDesktop': "전체 · 데스크톱",
    'shell.devVariantBadge.sidebarChromePanel': "사이드바 · 크롬 패널",
    'shell.devVariantBadge.extensionChromePopup': "확장 프로그램 · 크롬 팝업",

};

export default messages;
