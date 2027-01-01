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

    'confirmStandard.feeNotKnown': "아직 알려지지 않음",
    'confirmStandard.feeUnavailable': '계산할 수 없음',
    'confirmStandard.warning.feeFarAboveRate': '이 네트워크 수수료는 이 지갑의 빠른 거래 요율보다 {times}배 넘게 높습니다. 승인하기 전에 확인하세요.',
    'confirmStandard.reviewChanged': '트랜잭션 세부 정보가 변경되었습니다. 업데이트된 세부 정보를 검토한 후 다시 승인하세요.',
    'confirmStandard.paidBefore': '같은 결제가 이미 전송되었거나 곧 전송됩니다. 한 번 더 결제하려면 두 번 승인하세요.',
    'confirmStandard.facts': "작업 세부정보",
    'confirmStandard.fact.actionCode': "작업 코드",
    'confirmStandard.fact.locks': "잠금",

    'confirmStandard.fact.youSend': "보내는 금액",
    'confirmStandard.fact.assetRecipients.one': "{amount}, 수신자 {count}명",
    'confirmStandard.fact.assetRecipients.other': "{amount}, 수신자 {count}명",
    'confirmStandard.lockChip': "{what} 잠김",
    'confirmStandard.checking': "네트워크를 확인하는 중…",
    'confirmStandard.change': "거스름돈",
    'confirmStandard.changeNone': "없음, {amount} {ticker} 미만의 금액은 수수료에 포함됨",
    'confirmStandard.notRefunded': "{value}, 거부 시 환불되지 않음",
    'confirmStandard.minerCountedSize': '이 유형의 데이터 출력은 채굴자가 계산하는 방식으로 크기를 계산합니다.',

    'confirmStandard.sentence.sendTo': "{amount} {tick}를 다음 주소로 보내기",
    'confirmStandard.sentence.sendMany': "{totals}를 {count} 수신자에게 보내기",
    'confirmStandard.sentence.assetCount': "{count} 자산",
    'confirmStandard.sentence.issue': "새로운 토큰 {tick}를 발행하세요",
    'confirmStandard.sentence.buy': "{give}로 {get} 구매",

    'confirmStandard.sentence.publishFile': "공개 파일로 게시",
    'confirmStandard.sentence.publishGatedFile': "접근 제한 파일로 게시",

    'confirmStandard.sentence.transferList': "새 소유자에게 목록 이전",
    'confirmStandard.sentence.transferThisList': "이 목록을 새 소유자에게 이전하세요.",
    'confirmStandard.sentence.shareList': "모든 체인에서 목록 공유",
    'confirmStandard.newOwner': "새 소유자",
    'confirmStandard.fact.list': "목록",
    'confirmStandard.fact.members': "구성원",
    'confirmStandard.sentence.signTransaction': "이 거래에 서명하세요",
    'confirmStandard.sentence.unknownAction': "알 수 없는 작업",
    'confirmStandard.sentence.review': "이 작업을 검토하세요",

    'confirmStandard.status.checked': "확인 완료: 이 작업은 처리됩니다.",
    'confirmStandard.status.unknownAction': "알 수 없는 작업",
    'confirmStandard.status.unknownActionBody': "이 지갑은 이 작업이 무엇을 하는지 설명할 수 없습니다. 출처를 신뢰할 수 있는 경우에만 승인하세요.",
    'confirmStandard.warning.fail': "이 작업은 실패합니다",
    'confirmStandard.warning.failUnexplained': "네트워크 검사에서 이유를 알려 주지 않았습니다.",
    'confirmStandard.warning.signAnyway': "승인하려면 그래도 서명을 선택하세요.",
    'confirmStandard.warning.warn': "승인하기 전에 이것을 확인하세요",
    'confirmStandard.warning.partial': "부분적으로만 확인함",
    'confirmStandard.warning.partialBody': "네트워크는 이 작업의 일부만 확인했으므로 나머지는 여전히 실패할 수 있습니다.",
    'confirmStandard.warning.partialBatch': "네트워크는 이 거래에서 {total} 명령 중 {accepted}를 확인했습니다. 나머지는 네트워크 승인을 받지 않습니다.",
    'confirmStandard.warning.restricted': "이 작업에 대해서는 일부 검사만 실행할 수 있습니다.",

    'confirmStandard.settleChecks.title': "정산 시 확인되는 항목",
    'confirmStandard.settleChecks.body': "네트워크에서 이 작업을 승인했습니다. 이 토큰의 한도 중 일부는 확정되면 확인됩니다.",

    'confirmStandard.warning.notCheckedLine': "네트워크로 확인하지 않았으므로 여전히 실패할 수 있습니다.",

    'confirmStandard.warning.unreached': "네트워크 판정에 도달하지 못하여 로컬 검사만 실행되었습니다.",
    'confirmStandard.warning.oracleFeesOwed': "이 배치에는 네트워크 검사로 지불 여부를 확인할 수 없는 오라클 사용 수수료가 있습니다. 승인하기 전에 지불할 각 금액을 확인하세요.",

    'confirmStandard.blocked.password': "승인하려면 비밀번호를 입력하세요.",
    'confirmStandard.blocked.passwordField': "비밀번호를 입력하세요.",
    'confirmStandard.blocked.device': "승인하려면 장치를 연결하고 잠금 해제하세요.",
    'confirmStandard.blocked.deviceConfirm': "승인하려면 기기에서 세부정보를 확인했음을 선택하세요.",
    'confirmStandard.blocked.checking': "네트워크 확인이 완료될 때까지 기다린 후 승인하세요.",
    'confirmStandard.blocked.fails': "실패할 것이므로 승인을 눌러도 전송되지 않습니다.",
    'confirmStandard.blocked.signAnyway': "승인하려면 상단의 그래도 서명을 선택하세요.",
    'confirmStandard.blocked.offline': "오프라인 상태입니다. 승인하려면 다시 연결하세요.",
    'confirmStandard.blocked.testSend': "위에서 테스트 전송 처리 방법을 선택한 후 승인하세요.",
    'confirmStandard.blocked.wallet': "승인할 지갑을 선택하세요.",
    'confirmStandard.blocked.signInAddress': "로그인할 주소를 선택하세요.",
    'confirmStandard.blocked.confirmStep': "승인 위의 단계를 완료한 후 승인하세요.",
    'confirmStandard.unreadable': '작성된 트랜잭션에서 이 작업을 읽을 수 없습니다. 승인할 수 없습니다. 뒤로 돌아가 다시 시도하세요.',
};

export default messages;
