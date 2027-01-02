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

    'uploadMethod.label': "업로드 방식",
    'uploadMethod.help': "파일이 체인에 도달하는 방식입니다. Taproot 업로드는 커밋 거래와 공개 거래를 사용해 파일 전체를 하나의 Taproot 입력에 기록하며 비용이 가장 적게 듭니다. 표준은 기존 방식으로, 작은 파일은 데이터 출력 하나에 담고 큰 파일은 스크립트 출력으로 나누어 두 번째 거래에서 공개합니다.",
    'uploadMethod.taproot': "Taproot 업로드",
    'uploadMethod.taprootDescription': "커밋 한 번 뒤, 파일 전체를 담은 공개 거래를 보냅니다.",
    'uploadMethod.standard': "표준",
    'uploadMethod.standardDescription': "기존 방식: 파일을 작은 스크립트 출력으로 나눕니다.",
    'uploadMethod.cheapest': "최저 비용",
    'uploadMethod.fee': "네트워크 수수료 약 {amount} {ticker}",
    'uploadMethod.feeAfterFile': '파일을 선택하면 표시됩니다',
    'uploadMethod.multipartPending': "분할 조각과 수수료를 계산하는 중입니다.",
    'uploadMethod.reason.hardware': "하드웨어 지갑은 아직 공개 거래에 서명할 수 없습니다.",
    'uploadMethod.reason.watcher': "다른 휴대폰에서 서명하는 경우에는 사용할 수 없습니다. 공개 거래에 서명할 수 없기 때문입니다.",
    'uploadMethod.reason.watchOnly': "관찰 전용 주소는 공개 거래에 서명할 수 없습니다.",
    'uploadMethod.reason.signer': "이 보내는 주소는 공개 거래에 서명할 수 없습니다.",
    'uploadMethod.reason.litecoinPending': "지갑이 Taproot 주소를 켤 때까지 Litecoin에서는 사용할 수 없습니다.",
    'uploadMethod.reason.noTaproot': "Dogecoin에는 Taproot가 없습니다.",
    'uploadMethod.reason.chain': "이 네트워크에는 Taproot가 없습니다.",
    'uploadMethod.reason.tooLarge': "이 파일은 너무 커서 사용할 수 없습니다. 표준은 최대 {cap}까지 담을 수 있습니다.",
    'uploadMethod.reason.tooLargeFor': "이 방식에는 너무 큽니다. 최대 {cap}까지 담을 수 있습니다.",
    'uploadMethod.review.fee': "예상 업로드 수수료",
    'uploadMethod.review.multipartMethod': "{method}, {summary}",
    'uploadMethod.confirmLine': "업로드 방식: {method}.",

};

export default messages;
