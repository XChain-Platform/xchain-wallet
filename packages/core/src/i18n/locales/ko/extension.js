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

    'extension.approval.loading': "승인 요청 로드 중…",
    'extension.approval.interrupted':
        "이 승인이 중단되었습니다. 사이트로 돌아가서 다시 시도해 보세요.",
    'extension.approval.loadFailed':
        "이 요청을 로드할 수 없습니다. 이 창을 닫고 사이트에서 다시 시도하세요.",
    'extension.approval.unsupported': "지원되지 않는 승인 요청 유형입니다.",
    'extension.popup.checkingPage': "페이지 사용 가능 여부 확인 중…",
    'extension.popup.unsupportedPage': "XChain Wallet은 이 페이지에 연결할 수 없습니다.",
    'extension.popup.unsupportedPageHint': "지갑을 사용하려면 일반 웹사이트를 열어보세요.",
    'extension.approval.reject': "거부",
    'extension.approval.requestingSite': "요청 사이트",
    'extension.approval.linkAnswer': "링크에서 열었습니다. 응답은 {origin}(으)로 전송됩니다.",
    'extension.approval.invalidLinkTargets':
        "이 요청은 다른 사이트의 이름을 지정하므로 승인될 수 없습니다.",

    'extension.approval.title': "승인 요청",
    'extension.connect.title': "지갑 연결",
    'extension.connect.approve': "승인",
    'extension.connect.aboutField': "{label} 소개",
    'extension.connect.allowCoin': "{coin} 허용",
    'extension.connect.chains': "네트워크",
    'extension.connect.accounts.share': "{name} 공유",

    'extension.sign.declaredName': "사이트 제공 이름: {name}",
    'extension.sign.loginTitle': "XChain으로 로그인",
    'extension.sign.signInAs': "다음으로 로그인",
    'extension.sign.signInAsHint': "이 사이트에서 로그인하는 데 사용할 승인된 주소를 선택하세요.",
    'extension.sign.noSignInAddress': "이 사이트에는 로그인할 수 있는 주소가 없습니다.",
    'extension.sign.providerSignInAs': "다음 계정으로 로그인",
    'extension.sign.providerNoSignInAddress': "이 사이트에는 로그인할 수 있는 주소가 없습니다.",
    'extension.sign.passwordHint': "서명하려면 비밀번호가 필요합니다. 비밀번호는 이 창 안에서만 사용됩니다.",
    'extension.sign.feeSetBySite': "사이트에서 설정{rate}",
    'extension.sign.protocolFeeUnavailable': '프로토콜 수수료를 확인할 수 없습니다. 다시 시도하세요.',
    'extension.sign.protocolFeeChecking': '지갑에서 아직 프로토콜 수수료를 확인하고 있습니다. 확인이 끝나면 다시 시도하세요.',
    'extension.sign.retry': '다시 확인',
    'extension.sign.alwaysAllow':
        "이 사이트를 항상 허용하세요. 연결된 사이트에서 이를 취소할 수 있습니다.",
    'extension.sign.warningNoun.message': "메시지",
    'extension.sign.signingPaths': "서명 경로",
    'extension.sign.psbtMissing': "이 요청에는 서명할 거래가 없습니다.",
    'extension.sign.signInTo': "로그인 대상:",
    'extension.sign.warningNoun.signIn': "로그인",
    'extension.sign.anotherDevice': "{origin}에서 다른 장치에 로그인 중입니다.",
    'extension.sign.oneTimeCode': "일회용 코드",
    'extension.sign.controlCharacters':
        "제어 문자가 안전하게 표시됩니다. 원본 {noun} 텍스트에 서명하게 됩니다.",
    'extension.sign.trustSource': "출처를 신뢰할 수 있는 경우에만 승인하세요.",
    'extension.sign.agentAccount': "에이전트 계정",
    'extension.sign.coSignerAccount': "공동 서명자 계정",
    'extension.sign.policyRefusal': "승인하더라도 공동 서명자는 이를 거부합니다.",
    'extension.sign.confirmThreshold':
        "정책 확인 임계값 초과: 승인하기 전에 신중하게 검토하세요.",
    'extension.sign.clockWarning':
        "이 기기의 시계가 예기치 않게 변경되어 지출 시간 범위가 어긋날 수 있습니다. 승인하기 전에 날짜와 시간을 확인하세요.",

    'extension.connection.unableToReconnect': "다시 연결할 수 없습니다.",
    'extension.connection.reconnectingToWallet': "지갑에 다시 연결하는 중…",
    'extension.connection.theWalletBackgroundIsNot':
        "지갑의 백그라운드 프로세스가 응답하지 않습니다. 다시 시도하려면 팝업을 새로고침하세요.",
    'extension.connection.theWalletBackgroundIsRestarting':
        "지갑의 백그라운드 프로세스를 다시 시작하는 중입니다. 잠시만 기다려 주세요.",
    'extension.connection.reload': "새로고침",
};

export default messages;
