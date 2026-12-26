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
    'screen.LargeMultiSend.balanceRetrying': '잔액을 불러오지 못했습니다. 지갑에서 다시 시도하고 있습니다.',
    'screen.LargeMultiSend.tokensPartlyUnavailable': '일부 토큰을 불러오지 못해 여기에서는 {nativeTick} 및 표시된 토큰만 보낼 수 있습니다. 뒤로 돌아가 대량 보내기를 열어 다시 시도하세요.',
    'screen.LargeMultiSend.tokensUnavailable': '토큰을 불러오지 못해 여기에서는 {nativeTick}만 보낼 수 있습니다. 뒤로 돌아가 대량 보내기를 열어 다시 시도하세요.',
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
    'screen.LargeMultiSend.stopNext.mayArrive': '나중에 처리될 수도 있습니다. 블록 탐색기에서 이 배치의 거래를 확인하고, 지급되지 않을 것이 확실하지 않다면 이 수신자들에게 다시 보내지 마세요.',
    'screen.LargeMultiSend.stopNext.mayBePaid': '수신자에게 이미 지급되었을 수 있습니다. 블록 탐색기에서 이 배치의 거래를 확인하고, 지급이 거부된 것으로 표시되지 않는 한 다시 보내지 마세요.',
    'screen.LargeMultiSend.stopNext.payOthers': '블록 탐색기에서 이미 지급받은 수신자를 확인한 다음, 나머지 수신자에게만 ‘보내기’ 또는 새 목록으로 지급하세요. 같은 목록을 사용하면 중단된 이 보내기가 다시 열립니다.',
    'screen.LargeMultiSend.stopReason.coinsSpent': '다른 거래가 이 배치를 위해 따로 둔 코인을 사용했습니다.',
    'screen.LargeMultiSend.stopReason.delayed': '거래가 블록에 포함되었지만 지급을 확인하는 서비스가 4시간 동안 업데이트되지 않았습니다.',
    'screen.LargeMultiSend.stopReason.dropped': '지갑이 다시 보낸 후에도 네트워크가 거래를 계속 제외했습니다.',
    'screen.LargeMultiSend.stopReason.fundingMissing': '이 배치를 위해 코인을 따로 둔 거래가 네트워크에 더 이상 없습니다.',
    'screen.LargeMultiSend.stopReason.notSigned': '거래가 지갑의 안전 확인을 통과하지 못해 수신자에게 지급되지 않았습니다.',
    'screen.LargeMultiSend.stopReason.partlyRefused': '네트워크가 일부 지급을 거부하여 일부 수신자에게만 지급되었습니다. 이유는 기술적인 세부사항에 표시됩니다.',
    'screen.LargeMultiSend.stopReason.refused': '네트워크가 이 배치를 거부하여 수신자에게 지급되지 않았습니다. 이유는 기술적인 세부사항에 표시됩니다.',
    'screen.LargeMultiSend.stopReason.unchecked': '네트워크가 거래를 제외했으며, 지갑이 다시 보내도 안전한지 확인할 수 없었습니다.',
    'screen.LargeMultiSend.stopReason.unconfirmed': '거래가 블록에 포함되었지만 수신자에게 지급되었는지 지갑이 확인할 수 없었습니다.',
    'screen.LargeMultiSend.stopReason.unknown': '지갑이 설명할 수 없는 문제가 발생했습니다.',
    'screen.LargeMultiSend.stoppedMessage': '배치 {batch} 중단됨. {reason}',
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
