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
    'scan.scannerAlt': "QR 코드 스캔",
    'scan.routing': "스캔됨, 이동 중…",
    'scan.pasteLabel': "또는 여기에 붙여 넣기",
    'scan.pastePlaceholder': "xchain:… / bitcoin:… / 주소 / 거래 코드",
    'scan.classifyPaste': "붙여 넣은 텍스트 사용",
    'scan.error.pasteEmpty': "먼저 내용을 붙여 넣으세요.",
    'scan.error.unknownXchainIntent': "이 XChain 링크는 지원되지 않습니다. 링크를 확인하고 다시 시도하세요.",
    'scan.error.paymentRequest': "이 결제 요청은 지원되는 네트워크나 유효한 주소와 일치하지 않습니다. 요청을 확인하고 다시 스캔하거나 주소를 대신 붙여 넣으세요.",
    'scan.error.wif': "개인 키입니다. 지갑 가져오기를 열고 개인 키를 선택한 다음 그 화면에서 스캔하세요.",
    'scan.error.mnemonic': "복구 문구입니다. 지갑 가져오기를 열고 복구 문구를 선택한 다음 그 화면에서 스캔하세요.",
    'scan.error.xcwChunk': "다중 프레임 QR 코드의 {total}개 중 {n}번째 부분이 스캔되었습니다. 이 코드를 요청한 화면을 열고 그곳에서 모든 프레임을 캡처하세요.",
    'scan.error.transactionHex': "서명된 거래입니다. 거래 브로드캐스트를 열고 그 화면에서 스캔하거나 붙여 넣으세요.",
    'scan.error.backupPointer': "암호화된 백업 코드입니다. 코드가 가리키는 백업 파일을 저장한 다음 지갑 가져오기를 열고 백업을 선택하여 해당 파일을 고르세요.",
    'scan.error.pairingCode': "지갑 페어링 코드입니다. 설정에서 고급, 다른 휴대전화를 서명 기기로 사용을 차례로 연 다음 그 화면에서 스캔하세요.",
    'scan.error.unknown': "이 QR 코드에는 지갑에서 사용할 수 없는 텍스트가 들어 있습니다. 지원되는 결제 또는 거래 코드를 스캔하거나 아래에 붙여 넣으세요.",
};

export default messages;
