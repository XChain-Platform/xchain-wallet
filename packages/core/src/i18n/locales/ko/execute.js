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

    'execute.review.title': "계약 호출 검토",
    'execute.loadingAddresses': "주소 로드 중…",
    'execute.success': "메서드 호출을 브로드캐스트했습니다.",
    'execute.contract': "계약",
    'execute.contractName': "계약명",

    'execute.title': "계약 실행",
    'execute.contractHelp': "이 메서드가 호출되는 계약입니다. 다른 계약을 선택하려면 목록 아이콘을 사용하세요.",
    'execute.pickContract': "다른 계약을 선택하세요",
    'execute.deposit': "입금",
    'execute.tokenLabel': "토큰",
    'execute.method': "메서드",
    'execute.params': "인수",
    'execute.protocolFee': "프로토콜 수수료",
    'execute.tokenToDeposit': "입금할 토큰",
    'execute.callContract': "계약 호출",
    'execute.caller': "호출 주소",
    'execute.callerHelp': "계약 호출에 서명하고 네트워크 수수료와 호출 수수료를 지불하는 주소입니다.",
    'execute.methodHelp': "계약이 선언한 메서드에서 호출할 계약 메서드입니다.",
    'execute.paramHelp': "{type} 유형의 인수 {name}가 메서드에 전달되었습니다.",
    'execute.methodsLoading': "계약 메서드 로드 중…",
    'execute.methodsLoadFailed': "이 계약의 메서드를 로드할 수 없습니다. 연결을 확인하고 다시 시도하세요.",
    'execute.noMethods': "이 계약은 호출할 메서드를 선언하지 않습니다.",
    'execute.chooseMethod': "메서드를 선택하세요.",
    'execute.linkUnknownMethod': "이 링크는 {method} 메서드를 지정하지만 이 계약에는 해당 메서드가 없습니다. 목록에서 메서드를 선택하세요.",
    'execute.linkTooManyArgs': "이 링크에는 {method} 메서드가 사용하는 {count}개보다 많은 인수가 있습니다. 목록에서 메서드를 선택하세요.",
    'execute.noDeposit': "입금 없음",
    'execute.depositTokenHelp':
        "메서드가 실행되기 전에 같은 거래에서 계약으로 보내는 선택적 토큰입니다. 입금 없이 메서드를 호출하려면 비워 두세요.",
    'execute.depositAmount': "입금액",
    'execute.depositHint':
        "호출 전에 같은 거래에서 계약 #{contract}로 전송됩니다. {chain}의 토큰만 입금할 수 있습니다.",
    'execute.balanceAvailable': "{amount} {tick} 사용 가능",
    'execute.removeDeposit': "입금 제거",
    'execute.depositStaysIfCallFails': "호출이 실패해도 입금은 그대로 처리되어 컨트랙트에 남습니다.",
    'execute.depositWithCallUnavailable': "이 네트워크에서는 컨트랙트 호출과 함께 입금을 보낼 수 없습니다. 여기서는 프로토콜 수수료를 {coin}(으)로만 낼 수 있고, 그렇게 지불한 호출은 단독으로 보낼 때만 전체 가스를 받기 때문입니다. 아무것도 서명하거나 보내지 않았습니다. 트랜잭션 두 개로 나누어 보내세요. 입금을 제거하고, 먼저 이 컨트랙트의 '입금' 작업을 사용한 다음 입금 없이 메서드를 호출하세요.",
    'execute.networkHelp': "계약이 실행되는 네트워크는 호출하는 계약에 의해 고정됩니다.",
};

export default messages;
