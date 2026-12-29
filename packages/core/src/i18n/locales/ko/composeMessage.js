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

    'composeMessage.newTitle': "새 메시지",
    'composeMessage.reviewTitle': "메시지 검토",
    'composeMessage.loadingWallet': "지갑 로드 중…",
    'composeMessage.recipientPlaceholder': "수취인 주소",
    'composeMessage.messagePlaceholder': "메시지를 작성하세요…",
    'composeMessage.encryptionLabel': "암호화",
    'composeMessage.fromHelp': "메시지를 보내고 네트워크 수수료를 지불하는 주소입니다. 답장도 이 주소로 옵니다. Dogecoin은 가장 빠르고 저렴하며, Bitcoin은 가장 느리지만 보안이 가장 강합니다.",
    'composeMessage.recipientHelp': "메시지를 받는 주소입니다. 아이콘이 있는 연락처 중 하나를 선택하거나 이 네트워크의 주소를 붙여넣으세요.",
    'composeMessage.recipientNetworkLabel': "수신자 네트워크",
    'composeMessage.recipientNetworkHelp': "Bitcoin과 Litecoin은 이 주소 형식을 함께 사용합니다. 수신자가 이 주소를 사용하는 네트워크를 선택하세요.",
    'composeMessage.recipientNetworkPlaceholder': "Bitcoin 또는 Litecoin 선택",
    'composeMessage.messageHelp': "보낼 텍스트입니다. 일반 텍스트를 선택하지 않는 한 암호화되어 블록체인에 영원히 남습니다.",
    'composeMessage.sendMessage': "메시지 보내기",
    'composeMessage.preparingReview': "리뷰 준비 중…",

    'composeMessage.encryptionHelp': "이 메시지를 읽을 수 있는 사람을 선택하세요. 수신자만, 나와 수신자 또는 누구나 읽도록 설정할 수 있습니다.",
    'composeMessage.eciesLabel': "표준 ECIES 암호화",
    'composeMessage.eciesNote': "수신자만 읽을 수 있습니다.",
    'composeMessage.ecdhLabel': "공유 키 ECDH 암호화",
    'composeMessage.ecdhNote': "나와 수신자가 읽을 수 있습니다.",
    'composeMessage.plainLabel': "일반 텍스트",
    'composeMessage.plainNote': "누구나 읽을 수 있어요",

    'composeMessage.plainConfirm': "이 메시지를 일반 텍스트로 보내시겠습니까? 블록체인에서는 누구나 읽을 수 있습니다.",
    'composeMessage.sendAsPlain': "일반 텍스트로 보내기",
    'composeMessage.keepEncrypted': "암호화된 상태로 유지",
    'composeMessage.keyMissing': "이 주소로는 아직 암호화할 수 없습니다. 키는 이 주소가 XChain 거래를 보낸 후에야 알려지기 때문입니다. 아래에서 '일반 텍스트'를 선택하거나 상대방의 키를 요청하세요.",
    'composeMessage.requestSession': "암호화된 세션 요청(키 게시)",
    'composeMessage.keyRequestSent': "키 요청이 전송되었습니다. 수신자가 응답하거나 거래를 보내면 암호화된 메시지를 보낼 수 있습니다.",
    'composeMessage.keyRequestRefused': '키 요청이 브로드캐스트되었지만 네트워크에서 거부될 것으로 예상됩니다. 기록에서 결과를 확인하세요.',
    'composeMessage.keyLookingUp': "수신자의 공개 키를 찾는 중…",
    'composeMessage.keyFound': "✓ 수신자 공개 키를 찾았습니다.",
    'composeMessage.keyUnavailable': "수신자의 암호화 키를 더 이상 사용할 수 없습니다. 새로고침하고 다시 시도하세요.",
    'composeMessage.keyCheckFailed': "수신자의 암호화 키를 확인할 수 없습니다. 연결을 확인하고 다시 시도하세요.",
    'composeMessage.keyRequestFailed': "키 요청을 보낼 수 없습니다. 연결을 확인하고 다시 시도하세요.",
    'composeMessage.unstoredPassphrase': "이 지갑은 아직 저장되지 않은 25번째 단어의 암호를 사용하므로 키 요청에 서명할 수 없습니다. 지갑을 잠그세요. 잠금 해제 화면에서 이를 캡처하거나 아래의 \"일반 텍스트\"를 선택하여 암호화 없이 메시지를 보낼 수 있습니다.",

    'composeMessage.noAddresses': "아직 주소가 없습니다. 보내기 전에 받기에서 주소를 만드세요.",
    'composeMessage.loadFailed': "주소를 로드하지 못했습니다.",
    'composeMessage.noSigningAddress': "이 메시지 전달 네트워크에는 서명 주소가 없습니다.",
    'composeMessage.enterRecipient': "수신자 주소를 입력하세요.",
    'composeMessage.chooseRecipientNetwork': "수신자 네트워크를 선택하세요.",
    'composeMessage.enterMessage': "보낼 메시지를 작성하세요.",
    'composeMessage.invalidAddress': "유효한 주소를 입력하세요.",
    'composeMessage.incorrectPassword': "비밀번호가 잘못되었습니다.",
    'composeMessage.sendFailed': "보내기에 실패했습니다.",

    'composeMessage.subjectPlain': "메시지는 다음과 같습니다",
    'composeMessage.subjectEncrypted': "암호화된 메시지는",
    'composeMessage.tooLong': "{subject} {bytes} 바이트; 네트워크는 최대 {max}바이트를 허용합니다.",
    'composeMessage.byteCountPlain': "{max} 중 {bytes}",
    'composeMessage.byteCountEncrypted': "{max} 중 {bytes}",
    'composeMessage.whatKeyRequest': "키 요청",
    'composeMessage.whatMessage': "메시지",

    'composeMessage.feeSummary': "네트워크 수수료: {amount}",
    'composeMessage.networkHelp': "메시지를 기록하고 수수료를 지불하는 네트워크입니다. 수신자는 지원되는 다른 네트워크를 사용할 수 있습니다.",
};

export default messages;
