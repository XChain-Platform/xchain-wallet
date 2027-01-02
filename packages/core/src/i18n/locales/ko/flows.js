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
    'flows.broadcastQueue.unavailable': "대기 중인 전송을 확인할 수 없습니다. 아무것도 서명되지 않았습니다. 다시 시도해 보세요.",
    'flows.changeWait.waiting': '마지막 거래의 거스름돈을 기다리는 중입니다. 보통 1분도 걸리지 않습니다.',
    'flows.changeWait.notReady': '마지막 거래는 전송되었지만 거스름돈을 아직 사용할 수 없습니다. 1분 정도 기다린 후 다시 시도하세요. 아무것도 서명되거나 전송되지 않았습니다.',
    'flows.coinsSetAside.all': '이 주소의 모든 코인이 완료되지 않은 대량 보내기를 위해 따로 보관되어 있습니다. 대량 보내기를 열어 완료하거나 종료한 다음 다시 시도하세요.',
    'flows.coinsSetAside.chosen': '이 거래에 필요한 코인이 완료되지 않은 대량 보내기를 위해 따로 보관되어 있습니다. 다른 코인을 선택하거나 대량 보내기를 열어 완료하거나 종료하세요.',
    'flows.coinsSetAside.rest': '이 주소에서 사용할 수 있는 코인으로는 충분하지 않습니다. 나머지 코인은 완료되지 않은 대량 보내기를 위해 따로 보관되어 있습니다. 대량 보내기를 열어 완료하거나 종료한 다음 다시 시도하세요.',
    'flows.coinsInUpload.all': '이 주소의 모든 코인이 완료되지 않은 업로드를 위해 따로 보관되어 있습니다. 파일 게시를 열어 계속 또는 폐기를 선택한 다음 다시 시도하세요.',
    'flows.coinsInUpload.chosen': '이 거래에 필요한 코인이 완료되지 않은 업로드를 위해 따로 보관되어 있습니다. 처음부터 다시 시작해 다른 코인을 사용하거나, 파일 게시를 열어 계속 또는 폐기를 선택하세요.',
    'flows.coinsInUpload.rest': '이 주소에서 사용할 수 있는 코인으로는 충분하지 않습니다. 나머지 코인은 완료되지 않은 업로드를 위해 따로 보관되어 있습니다. 파일 게시를 열어 계속 또는 폐기를 선택한 다음 다시 시도하세요.',
    'flows.nameSale.alreadyListed': "{tick}는 이미 이 지갑에서 판매 목록에 등록되어 있습니다.",
    'flows.dispenserAddress.self':
        "이는 소스 주소 자체이므로 항상 자체 디스펜서를 호스팅할 수 있습니다.",
    'flows.dispenserAddress.preference':
        "허용됨: 이 주소를 사용하면 누구나 디스펜서를 열 수 있습니다.",
    'flows.dispenserAddress.fresh':
        "허용됨: 이 주소에는 온체인 기록이 없으므로 누구든지 해당 주소에서 첫 번째 디스펜서를 열 수 있습니다.",
    'flows.dispenserAddress.origin':
        "허용됨: 보내는 주소가 이전에 이곳에서 디스펜서를 열었으므로 하나 더 열 수 있습니다.",
    'flows.dispenserAddress.ownerOnly': "이 주소에서는 소유자만 디스펜서를 열 수 있습니다.",
    'flows.dispenserAddress.unknown':
        "이 주소가 디스펜서를 허용하는지 확인할 수 없습니다. 네트워크에서 결정하며, 거부되면 네트워크 수수료를 돌려받을 수 없습니다.",

    'flows.pairPartner.unavailableHelp':
        "페어링은 다른 휴대폰과 설정된 지갑에만 적용됩니다. 먼저 이 휴대전화의 기능을 선택한 다음 다른 휴대전화와 페어링하세요.",
    'flows.pairPartner.pairSigner': "서명용 휴대전화 페어링",
    'flows.pairPartner.pairWatcher': "다른 전화와 페어링",
    'flows.pairPartner.watcherHelp':
        "이 지갑은 내 코인을 표시하고 서명되지 않은 거래를 만듭니다. 동일한 복구 문구를 보유하고 오프라인으로 서명하는 다른 휴대전화와 페어링하세요.",
    'flows.pairPartner.signerHelp':
        "이 지갑은 네트워크 연결 없이 거래에 서명합니다. 동일한 복구 문구가 있고 코인을 표시하는 다른 휴대폰과 페어링하세요.",
    'flows.pairPartner.modeMismatch':
        "두 휴대전화가 같은 역할로 설정되었습니다. 하나는 서명하고 다른 하나는 거래를 만들어야 하므로, 한쪽을 다른 역할로 다시 설정하세요.",
    'flows.pairPartner.noSharedChains':
        "두 지갑에는 공통된 네트워크가 없으므로 비교할 것이 없습니다. 두 지갑 모두에서 일치하는 네트워크를 하나 이상 켜고 다시 시도하세요.",
    'flows.pairPartner.seedMismatch':
        "이 두 지갑은 서로 다른 복구 문구({chains}가 일치하지 않음)로 만들어졌습니다. 동일한 문구에서 두 부분을 모두 복원하고 다시 쌍을 이루십시오.",
    'flows.pairPartner.paired':
        "페어링되었습니다. 두 지갑은 동일한 복구 문구에서 만들어졌으며 {count, plural, one {#개 네트워크} other {#개 네트워크}}가 일치합니다.",

    'flows.protocolFee.freeLabel': "이 작업에는 프로토콜 수수료가 없습니다.",
    'flows.protocolFee.freeHint':
        "네트워크 수수료만 적용되며 추가로 지불할 금액은 없습니다.",
    'flows.protocolFee.forfeit': "수수료는 온체인으로 전송되며 네트워크가 이 거래를 거부하는 경우 환불되지 않습니다.",
    'flows.protocolFee.conditionalForfeit':
        "이 작업에 수수료가 부과되면 온체인으로 전송되며 네트워크가 이 거래를 거부해도 환불되지 않습니다.",
    'flows.protocolFee.amount': "이 작업의 프로토콜 수수료는 {amount} XCHAIN입니다.",
    'flows.protocolFee.paidIn': "프로토콜 수수료는 {ticker}로 지불됩니다.",
    'flows.protocolFee.paidInPlural': "프로토콜 수수료는 {ticker}로 지불됩니다.",
    'flows.protocolFee.onlyWay':
        "이 네트워크에서는 {ticker}로만 프로토콜 수수료를 지불할 수 있습니다.",
    'flows.protocolFee.coinOnScreen': '이 화면은 프로토콜 수수료를 {ticker}(으)로 냅니다.',
    'flows.protocolFee.unverifiedNotice':
        "금액은 정확하지만 네트워크가 컨트랙트 작업을 미리 확인하지 않으므로 이 작업의 승인 여부는 사전에 알 수 없습니다. 거부되어도 수수료는 지출됩니다.",
    'flows.protocolFee.unverifiedNoticeInParts': '네트워크가 컨트랙트 작업을 미리 확인하지 않으므로 이 작업의 승인 여부는 사전에 알 수 없습니다. 거부되어도 수수료는 지출됩니다.',
    'flows.protocolFee.toggleLabel': "{ticker}로 프로토콜 수수료 지불",
    'flows.protocolFee.toggleHelp': "이 작업에 대한 프로토콜 수수료를 지불하는 잔액을 선택합니다. 이 거래에서 전송된 {ticker} 또는 XCHAIN 잔액입니다.",
    'flows.feesCard.calculating': "계산 중",
    'flows.feesCard.free': "무료",
    'flows.feesCard.pricedAtReview': "검토할 때 계산",
    'flows.feesCard.total': "합계",
    'flows.feesCard.title': "속도와 수수료",
    'flows.feesCard.networkFeeHelpLabel': "네트워크 수수료 도움말",
    'flows.feesCard.networkFeeHelp':
        "이 거래를 확인하는 채굴자에게 지급됩니다. 빠른 처리 옵션일수록 수수료가 높고 더 일찍 확인됩니다.",
    'flows.feesCard.protocolFeeLoading': "프로토콜 수수료 로드",
    'flows.feesCard.protocolAtReview': "검토 시 프로토콜 수수료",

    'flows.rbf.unsupportedBuild': "이 빌드에서는 수수료 교체가 지원되지 않습니다.",
    'flows.rbf.noEntry': "교체할 항목이 없습니다.",
    'flows.rbf.noHash': "이 항목에는 거래 해시가 없습니다.",
    'flows.rbf.alreadyConfirmed': "이미 확인되었습니다.",
    'flows.rbf.notAllowed': "이 거래에서는 수수료 대체가 허용되지 않습니다.",
    'flows.rbf.nothingToUndo': "실행취소할 작업이 없습니다.",
    'flows.rbf.cancelConfirmed': "이미 취소가 확인되었습니다.",

    'flows.signRisk.alwaysConfirm':
        "하드웨어 지갑으로 서명할 때 항상 화면의 정보를 직접 대조하도록 설정했습니다.",
    'flows.signRisk.multisig':
        "다중서명 기여는 명시적인 교차 확인이 필요합니다. 공동 서명자는 이 서명을 신뢰합니다.",
    'flows.signRisk.firstRecipient':
        "처음 보내는 수신자입니다. 장치의 주소가 여기에 표시된 주소와 일치하는지 확인하세요.",
    'flows.signRisk.largeAmount':
        "큰 금액({amount}사토시)입니다. 기기에서 경로와 주소를 모두 확인하세요.",

    'flows.pasteIntegrity.changed': "붙여넣기와 다시 읽기 사이에 클립보드 내용이 변경되었습니다.",

    'flows.submit.nothingSigned': "아무것도 서명되지 않았습니다.",
    'flows.coinpay.paymentInFlight':
        "이 체결 건의 결제가 이미 진행 중입니다. 아무것도 보내지 않았습니다. 다시 결제하면 코인이 중복으로 전송됩니다. 기록에서 이전 결제를 확인하세요.",
};

export default messages;
