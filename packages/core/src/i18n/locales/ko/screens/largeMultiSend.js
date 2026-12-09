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
    'screen.LargeMultiSend.availableAmount': '사용 가능: {amount} {tick}',
    'screen.LargeMultiSend.batchNumber': '배치 {batch}',
    'screen.LargeMultiSend.chooseCsv': 'CSV 파일 선택',
    'screen.LargeMultiSend.chooseCsvHelp': '행마다 수신자 한 명을 적은 주소,금액 형식의 2열 CSV를 사용하세요.',
    'screen.LargeMultiSend.confirmMessage': '{rows}개 행을 약 {transactions}건의 거래로 {recipients}명의 수신자에게 보내시겠습니까?',
    'screen.LargeMultiSend.confirmSend': '보내기 확인',
    'screen.LargeMultiSend.confirmTitle': '대량 보내기 확인',
    'screen.LargeMultiSend.doneMessage': '모든 배치가 완료되었습니다.',
    'screen.LargeMultiSend.duplicateGroups': '중복 그룹',
    'screen.LargeMultiSend.error.load': '보내는 주소와 잔액을 불러오지 못했습니다. 다시 시도하세요.',
    'screen.LargeMultiSend.error.request': '이 대량 보내기를 완료하지 못했습니다. 다시 시도하세요.',
    'screen.LargeMultiSend.feeRate': '수수료율',
    'screen.LargeMultiSend.feeRateHelp': '이 수수료율은 가상 바이트당 사토시 단위로 모든 배치에 적용됩니다.',
    'screen.LargeMultiSend.fileHint': '선택한 토큰은 주소,금액 형식을 사용하고 여러 토큰은 주소,토큰,금액 형식을 사용하세요.',
    'screen.LargeMultiSend.fileInput': '대량 보내기 CSV 파일',
    'screen.LargeMultiSend.invalidRows': '잘못된 행',
    'screen.LargeMultiSend.line': '행',
    'screen.LargeMultiSend.mergeDuplicates': '중복 항목 병합',
    'screen.LargeMultiSend.networkFee': '예상 네트워크 수수료',
    'screen.LargeMultiSend.noStoppedReason': '지갑이 사유를 받지 못했습니다.',
    'screen.LargeMultiSend.openJob': '작업 열기',
    'screen.LargeMultiSend.paletteSubtitle': '재개할 수 있는 배치로 CSV 목록 보내기',
    'screen.LargeMultiSend.pageCount': '총 {count}페이지 중 {page}페이지',
    'screen.LargeMultiSend.pages': '수신자 페이지',
    'screen.LargeMultiSend.previous': '이전',
    'screen.LargeMultiSend.problem': '문제',
    'screen.LargeMultiSend.progressMessage': '총 {count}개 중 {batch}번째 배치를 보내는 중입니다.',
    'screen.LargeMultiSend.resumeMessage': '완료되지 않은 대량 보내기가 총 {count}개 중 {batch}번째 배치에서 대기 중입니다.',
    'screen.LargeMultiSend.resumeTitle': '대량 보내기 대기 중',
    'screen.LargeMultiSend.reviewTable': '이 파일의 수신자',
    'screen.LargeMultiSend.reviewTitle': '대량 보내기 검토',
    'screen.LargeMultiSend.stoppedMessage': '배치 {batch} 중단됨: {reason}',
    'screen.LargeMultiSend.stoppedTitle': '대량 보내기 중단됨',
    'screen.LargeMultiSend.title': '대량 보내기',
    'screen.LargeMultiSend.tokenForFile': '2열 파일에 사용할 토큰',
    'screen.LargeMultiSend.tokenForFileHelp': '이 토큰은 파일의 모든 행에 전송됩니다.',
    'screen.LargeMultiSend.totalAgainstBalance': '사용 가능한 {balance} 중 {total}',
    'screen.LargeMultiSend.transactionCount': '예상 거래 수',
    'screen.LargeMultiSend.uploadIntro': '2열 파일에 사용할 토큰을 선택한 다음 CSV를 선택하거나 끌어다 놓으세요.',
    'screen.LargeMultiSend.validRows': '유효한 행',
};

export default messages;
