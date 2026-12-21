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
    'adsNotice.continue': "계속",
    'settings.saveFailed': "이 설정을 저장할 수 없습니다. 다시 시도해 보세요.",
    'settings.network.label': "네트워크",
    'settings.network.switchTitle': "{network}로 전환하시겠습니까?",
    'settings.network.switchMessage':
        "지갑이 다시 로드되고 {nextNetwork} 네트워크가 표시됩니다. {currentNetwork} 잔액과 네트워크 설정은 변경되지 않습니다. 다시 로드한 후 지갑을 다시 잠금 해제하세요.",
    'settings.network.switching': "네트워크 전환. 잠시 시간이 걸릴 수 있습니다.",
    'alerts.notificationsTitle': "알림",
    'walletDetails.exitDemo': "데모 종료 및 삭제",

    'walletDetails.exitDemoAction': "데모 종료 및 삭제",
    'walletPicker.add': "지갑 추가",
    'importWallet.title': "지갑 가져오기",

    'send.title': "보내기",
    'send.recipient.remove': "제거",

    'extensionBanner.activeTitle': "확장 지갑을 사용 중입니다.",
    'extensionBanner.activeBody':
        "이 사이트에서는 서명과 계정 액세스가 XChain Wallet 확장 프로그램을 통해 이루어집니다.",
    'extensionBanner.switchBack': "뒤로 전환",
    'extensionBanner.detectedTitle': "XChain Wallet 확장이 감지되었습니다.",
    'extensionBanner.detectedBody':
        "웹 앱 대신 이 사이트의 확장 지갑을 사용하세요.",
    'extensionBanner.connecting': "연결 중…",
    'extensionBanner.useExtension': "확장 지갑 사용",
    'extensionBanner.dismissLabel': "확장 프로그램 알림 닫기",
    'extensionBanner.notNow': "지금은 아님",

    'uri.intent.send': "보내기",
    'uri.intent.sendTo': "{address}로 보내기",
    'uri.intent.sendToken': "{tick} 보내기",
    'uri.intent.sendAssetTo': "{tick}를 {address}로 보내기",
    'uri.intent.sendAmount': "{amount} {tick} 보내기",
    'uri.intent.sendAmountTo': "{amount} {tick}를 {address}로 보내기",
    'uri.intent.receive': "받기",
    'uri.intent.receiveAt': "{address}에서 받기",
    'uri.intent.receiveAsset': "{tick} 받기",
    'uri.intent.receiveAssetAt': "{address}에서 {tick} 받기",
    'uri.intent.receiveAmount': "{amount} {tick} 받기",
    'uri.intent.receiveAmountAt': "{address}에서 {amount} {tick} 받기",
    'uri.intent.execute': "컨트랙트 #{contract} 호출",
    'uri.intent.executeMethod': "컨트랙트 #{contract}의 {method} 호출",
    'uri.intent.unknown': "인식할 수 없는 링크",

    'scan.title': "스캔",

    'history.title': "기록",
    'history.detail.openNewWindow': "새 창에서 열기",
    'pending.detail.technicalDetails': "기술적인 세부사항",

    'flows.biometric.browserUnsupported': "이 브라우저는 생체 인식 잠금 해제에 필요한 로그인 기술을 지원하지 않습니다.",
    'flows.biometric.deviceUnavailable':
        "이 기기에는 브라우저에서 사용할 수 있는 지문, 얼굴 또는 PIN 잠금 해제 기능이 없습니다. 시스템 설정에서 하나를 설정한 다음 다시 돌아오세요.",
    'flows.biometric.probeFailed': "이 브라우저는 내장된 잠금 해제 방법을 사용할 수 있는지 확인할 수 없습니다.",
    'flows.biometric.genericUnavailable': "이 기기에서는 생체 인식 잠금 해제를 사용할 수 없습니다.",

    'settings.developer.sending': "보내는 중…",
    'settings.thisWallet.wallet': "지갑",
    'settings.thisWallet.removing': "삭제 중…",
    'routes.addressList.search': "검색",
    'components.leftNav.primaryNavigation': "기본 탐색",
    'components.leftNav.xchainWallet': "XChain Wallet",
    'components.leftNav.groupWallet': "지갑",
    'components.leftNav.groupTrade': "거래",
    'components.leftNav.groupNetwork': "네트워크",
    'components.leftNav.groupBuild': "빌드",
    'components.leftNav.groupSocial': "소셜",
    'components.leftNav.exchangeDex': "탈중앙화 거래소(DEX)",
    'components.leftNav.myTokens': "내 토큰",
    'components.leftNav.governance': "거버넌스",
    'components.leftNav.bettingMarkets': "예측 시장",
    'components.leftNav.footerActions': "지갑 관리",
    'components.leftNav.openCommandPalette': "지갑 메뉴 열기",
    'components.leftNav.skipToMainContent': "주요 콘텐츠로 건너뛰기",

    'components.leftNav.hideSideMenu': "사이드 메뉴 숨기기",
    'components.leftNav.showSideMenu': "사이드 메뉴 표시",
    'components.leftNav.resizeSideMenu': "사이드 메뉴 크기 조정",
    'components.leftNav.resizeSideMenuHint': "드래그하여 크기를 조정하거나 홈을 눌러 재설정하세요.",
    'components.leftNav.unreadRow': "{label}, 읽지 않은 대화 {count, plural, one {#개} other {#개}}",
    'components.bottomTabBar.bottomNavigation': "하단 탐색",
    'components.bottomTabBar.switchWallet': "지갑 전환",
    'components.contactsPickerScreen.contacts': "연락처",
    'components.queuedBroadcastBanner.waitingToSend': "전송 대기 중(",
    'components.queuedBroadcastBanner.signed': "서명됨",
    'components.queuedBroadcastBanner.sendingWasInterruptedSoThis':
        "전송이 중단되었으므로 이미 전송되었을 수 있습니다. 다시 보내는 것은 안전하며 두 번 지불할 수 없습니다.",
    'components.queuedBroadcastBanner.sending': "송신: {summary}",
    'components.queuedBroadcastBanner.sendNow': "지금 보내기: {summary}",
    'components.queuedBroadcastBanner.trySendingAgain': "재시도",
    'components.queuedBroadcastBanner.sendNow2': "지금 보내기",
    'components.queuedBroadcastBanner.removingFromQueue': "대기열에서 제거 중: {summary}",
    'components.queuedBroadcastBanner.removeFromQueue': "대기열에서 제거: {summary}",
    'components.routeErrorBoundary.couldNotLoadThisSection': "이 섹션을 로드할 수 없습니다.",
    'components.routeErrorBoundary.goToHome': "홈으로 이동",
    'components.reachabilityLine.details': "세부정보",
    'components.reachabilityLine.affectedCoins': "영향을 받은 코인",
    'components.routeErrorBoundary.thisScreenCouldNotBe': "이 화면을 표시할 수 없습니다.",
    'components.routeErrorBoundary.somethingWentWrongWhileShowing':
        "이 화면을 표시하는 중에 문제가 발생했습니다. 다시 시도하거나 홈으로 이동하세요.",
    'components.routeErrorBoundary.thisScreenCouldNotBeLoaded': '이 화면을 불러올 수 없습니다',
    'components.routeErrorBoundary.partOfTheWalletDidNotLoad': '지갑의 일부가 제대로 로드되지 않았습니다. 다시 시도하거나 홈으로 이동하세요.',
    'components.toastHost.more': "+{hiddenCount} 더보기",
    'components.toastHost.dismissNotification': "알림 닫기",
    'components.demoExitConfirm.exitDemoAndDeleteIts': "데모를 종료하고 데이터를 삭제하시겠습니까?",
    'components.watchOnlyBadge.watchOnlyWallet': "다른 휴대전화가 이 지갑의 거래에 서명함",
    'components.watchOnlyBadge.watchOnly': "다른 휴대전화에서 서명",
    'tokenDetail.tabs.actions': "작업",
    'ui.input.capsLockIsOn': "대문자 잠금이 켜져 있습니다.",
    'ui.pageHeader.backToPreviousScreen': "이전 화면으로 돌아가기",
    'multisig.signingLink.invalid': "유효한 다중 서명용 링크가 아닙니다.",
    'multisig.signingLink.missingRequest': "이 다중 서명용 링크에 서명 요청이 없습니다.",
    'multisig.signingLink.tooLarge': "이 다중 서명용 링크는 너무 커서 안전하게 열 수 없습니다.",
    'multisig.signingLink.badEncoding': "이 다중 서명용 링크에 잘못 인코딩된 데이터가 있습니다.",
    'multisig.signingLink.badRequest': "이 다중 서명용 링크에 유효하지 않은 서명 요청이 있습니다.",
    'multisig.signingLink.requestOnly': "다중 서명 요청 링크가 아닙니다.",
};

export default messages;
