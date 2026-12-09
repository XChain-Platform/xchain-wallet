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
    'batch.transactionsLabel': "거래",
    'batch.transactionNumber': "거래 {number}",
    'batch.changeSource': "거래 {number}의 네트워크와 보내는 주소를 변경하세요.",
    'batch.actionsOf': "거래 {number}의 작업",
    'batch.actionCount': "{count, plural, one {작업 #개} other {작업 #개}}",
    'batch.feeWord': "수수료",
    'batch.fromOn': "보내는 주소, {network}",
    'batch.addAction': "작업 추가",

    'batch.addActionDesc': "동일한 거래의 또 다른 단계",
    'batch.removeAction': "작업 제거",
    'batch.removeActionDesc': "거래에서 이 단계를 제외합니다",
    'batch.removeTransaction': "거래 삭제",
    'batch.removeTransactionDesc': "거래 {number}와 거래에 포함된 {actions} 삭제",
    'batch.addTransaction': "거래 추가",
    'batch.addTransactionDesc': "다른 네트워크 또는 같은 네트워크의 다른 주소 추가",
    'batch.review': "{count, plural, one {거래 #건 검토} other {거래 #건 검토}}",
    'batch.chooseAction': "작업을 선택하세요",
    'batch.rowSupply': "공급량 {supply}",
    'batch.editRow': "작업 {number} 수정",
    'batch.pickFrom': "거래 {number}: 보낸 사람 주소를 선택하세요.",
    'batch.duplicate':
        "거래 {number}는 거래 {first}와 같은 네트워크와 보내는 주소를 사용합니다. 작업을 해당 거래에 추가하세요.",
    'batch.notAtomic':
        "이는 차례로 하나씩 서명되는 서로 별개의 거래 {count}건입니다. 각 거래는 개별적으로 확인됩니다. 나중 거래가 실패해도 이전 거래는 이미 처리된 상태입니다.",
    'batch.networkFeeFor': "네트워크 수수료: {amount} {ticker}",
    'batch.partialSent':
        "{sent, plural, one {거래 #개가 전송된 뒤} other {거래 #개가 전송된 뒤}} 나머지 전송이 중단되었습니다. 다른 거래는 보내지지 않았습니다.",
    'batch.allSent': "{count, plural, one {거래 #건 전송됨} other {거래 #건 전송됨}}",
};

export default messages;
