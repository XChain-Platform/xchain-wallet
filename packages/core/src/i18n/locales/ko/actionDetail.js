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

    'actionDetail.back': "기록으로 돌아가기",
    'actionDetail.title': "작업",
    'actionDetail.empty.title': "선택한 작업이 없습니다.",
    'actionDetail.empty.body': "하나를 선택하면 여기에 작업 세부정보가 표시됩니다.",
    'actionDetail.offline':
        "현재 오프라인입니다. 저장된 작업 세부정보를 표시합니다. 연결이 복구되면 네트워크 작업을 사용할 수 있습니다.",

    'actionDetail.actions.label': "이 거래에 대한 작업",
    'actionDetail.actions.speedUp': "더 빠르게 처리",
    'actionDetail.actions.speedingUp': "속도를 높이는 중…",
    'actionDetail.actions.speedUpDescription': "더 빨리 확인되도록 더 높은 수수료로 다시 보내세요.",
    'actionDetail.actions.dismissFailed': "기록에서 삭제",
    'actionDetail.actions.dismissFailedDescription': "실패한 보내기 기록을 기록에서 삭제하세요.",
    'actionDetail.actions.viewDispenser': "디스펜서 보기",
    'actionDetail.actions.viewDispenserDescription': "이 작업으로 생성된 디스펜서를 엽니다.",
    'actionDetail.actions.openNewWindow': "새 창에서 열기",
    'actionDetail.actions.openNewWindowDescription': "이 작업을 자체 창에 열어두세요",
    'actionDetail.actions.viewOnExplorer': "탐색기에서 보기",
    'actionDetail.actions.viewOn': "{explorer}에서 보기",
    'actionDetail.actions.explorerDescription': "블록 탐색기에서 이 거래를 확인하세요",
    'actionDetail.actions.shareReceipt': "영수증 공유",
    'actionDetail.actions.shareReceiptDescription': "이 거래의 공개 정보를 공유합니다",
    'actionDetail.actions.copyReceipt': "영수증 복사",
    'actionDetail.actions.copyReceiptDescription': "이 거래의 공개 정보를 복사합니다",
    'actionDetail.actions.saveContact': "연락처로 저장",
    'actionDetail.actions.saveContactDescription': "상대방의 주소를 연락처에 저장",
    'actionDetail.actions.cancelTransaction': "거래 취소",
    'actionDetail.actions.cancelling': "취소 중…",
    'actionDetail.actions.cancelDescription': "확인되기 전에 코인을 이 지갑으로 다시 보내세요.",
    'actionDetail.receipt.shareTitle': "XChain 거래 영수증",
    'actionDetail.receipt.copied': "거래 영수증이 복사되었습니다.",
    'actionDetail.receipt.shareUnavailable': "공유할 수 없습니다.",

    'actionDetail.hero.to': "받는 주소",
    'actionDetail.hero.from': "보낸 주소",
    'actionDetail.hero.source': "사용한 주소",
    'actionDetail.status.label': "거래 상태",
    'actionDetail.status.confirmed': "거래가 확인되었습니다",
    'actionDetail.step.signed': "서명됨",
    'actionDetail.step.broadcast': "브로드캐스트",
    'actionDetail.step.processed': "처리됨",
    'actionDetail.step.dropped': "처리 중단됨",
    'actionDetail.step.notSeen': "네트워크에서 찾을 수 없음",
    'actionDetail.step.notRun': '실행되지 않음',
    'actionDetail.contract.failedReason': '이 컨트랙트 작업은 실패했습니다. 이유: {reason}',
    'actionDetail.contract.failedNoReason': '이 컨트랙트 작업은 실패했습니다. 지갑에 이유 정보가 없습니다.',
    'actionDetail.contract.notRunReason': '이 컨트랙트 작업은 실행되지 않았습니다. 이유: {reason}',
    'actionDetail.contract.notRunNoReason': '이 컨트랙트 작업은 실행되지 않았습니다. 지갑에 이유 정보가 없습니다.',
    'actionDetail.stepState.done': "완료",
    'actionDetail.stepState.current': "진행 중",
    'actionDetail.stepState.todo': "시작되지 않음",
    'actionDetail.stepState.problem': "중지됨",

    'actionDetail.view.label': "작업 보기",
    'actionDetail.field.verification': "검증",
    'actionDetail.field.firstSeen': "처음 확인된 시간",
    'actionDetail.field.broadcastAt': "브로드캐스트 시간",
    'actionDetail.field.replacement': "교체 거래",
    'actionDetail.field.failureDetails': "실패 세부정보",
    'actionDetail.field.output': "출력 {number}",
    'actionDetail.output.amountTo': "{amount} {tick} 받는 주소",
    'actionDetail.help.networkFee': "이 거래를 블록에 포함시키기 위해 네트워크가 청구한 금액은 네트워크 코인으로 지불됩니다.",
    'actionDetail.help.total': "금액에 네트워크 수수료를 더한 금액: 이 거래가 지갑에서 가져간 모든 것입니다.",
    'actionDetail.contact.help': "연락처에서 이 주소를 저장할 때 사용한 이름입니다.",
    'actionDetail.contact.nameRequired': "이름은 필수입니다.",
};

export default messages;
