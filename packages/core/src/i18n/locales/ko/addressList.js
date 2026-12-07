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
    'addressList.balanceCheckWarning': "잔액을 확인할 수 없습니다. 이 주소에 코인이 있을 수 있습니다.",
    'addressList.hidden.show':
        "{count, plural, one {숨겨진 주소 #개 표시} other {숨겨진 주소 #개 표시}}",
    'addressList.hidden.hide':
        "{count, plural, one {숨겨진 주소 #개 접기} other {숨겨진 주소 #개 접기}}",
    'addressList.group.imported': "가져온 키",
    'addressList.pagination':
        "전체 {total, plural, one {#개 주소} other {#개 주소}} 중 {shown, number}개 표시됨",
    'addressList.wifNetworkHelp': "이 개인키가 속한 코인 네트워크입니다. 가져온 주소는 해당 네트워크에서 이 계정에 연결됩니다.",
    'addressList.wifTypeHelp': "이 키를 가져올 주소 형식입니다. 같은 키도 형식에 따라 주소가 달라지므로 코인이 있는 형식을 선택하세요.",
    'addressList.wifKeyHelp': "다른 지갑에서 내보낸 WIF 형식의 개인 키입니다. 이 지갑에 암호화되어 보관되며 가져온 주소의 거래에 서명합니다.",
    'addressList.wifLabelHelp': "선택사항. 가져온 주소의 이름으로 주소 목록에 표시되어 구별할 수 있습니다.",
    'addressList.wifAckHelp':
        "이 주소는 이 지갑의 복구 문구가 아닌 키에서 나오므로 문구를 복원해도 주소는 복구되지 않습니다. 키를 별도로 백업해 두세요.",

    'addressList.detail.title': "주소 보기",
    'addressList.detail.card': "주소",
    'addressList.detail.unlabelled': "주소",
    'addressList.detail.qr': "이 주소에 대한 QR 코드",
    'addressList.detail.copy': "주소 복사",
    'addressList.detail.copied': "복사됨",
    'addressList.detail.view': "주소 보기",
    'addressList.detail.actions': "작업",
    'addressList.detail.details': "세부정보",
    'addressList.detail.receive': "받기",
    'addressList.detail.editLabel': "라벨 수정",
    'addressList.detail.onChainPrefs': "온체인 기본 설정",
    'addressList.detail.hide': "숨기기",
    'addressList.detail.unhide': "숨기기 해제",
    'addressList.detail.setActive': "활성으로 설정",
    'addressList.detail.switching': "전환 중…",
    'addressList.detail.secretKey': "비밀 키",
    'addressList.detail.watchOnlyLocked': "이 지갑에는 키가 없습니다",
    'addressList.detail.explorer': "탐색기",
    'addressList.detail.delete': "삭제",
    'addressList.detail.deleting': "삭제 중…",

    'addressList.detail.receiveDescription': "지급받으려면 이 주소와 QR를 제시하세요.",
    'addressList.detail.editLabelDescription': "이 주소에 당신이 알아볼 수 있는 이름을 지정하세요",
    'addressList.detail.onChainPrefsDescription': "체인에 수수료, 메모 및 디스펜서 규칙을 설정하세요.",
    'addressList.detail.hideDescription': "주소 목록에서 제외하세요",
    'addressList.detail.unhideDescription': "주소 목록에 다시 표시합니다",
    'addressList.detail.setActiveDescription': "이 주소에서 보내고 받기",
    'addressList.detail.secretKeyDescription': "이 주소 뒤에 있는 개인 키를 공개하세요",
    'addressList.detail.explorerDescription': "블록 탐색기에서 이 주소를 엽니다.",
    'addressList.detail.deleteDescription': "이 주소를 지갑에서 제거합니다",
    'addressList.detail.network': "네트워크",
    'addressList.detail.balance': "잔액",
    'addressList.detail.type': "유형",
    'addressList.detail.addressFormat': "주소 형식",
    'addressList.detail.addressFormatHelp':
        "이는 주소가 시작되는 방식과 주소로 보낼 수 있는 서비스를 제어합니다. 일부 이전 서비스는 최신 형식을 사용할 수 없습니다.",
    'addressList.detail.derivationPath': "계정 경로",
    'addressList.detail.derivationPathHelp':
        "이 계정이 복구 문구 안에 있는 위치입니다. 다른 경로는 동일한 문구에서 다른 주소를 생성합니다. 이는 변경할 필요가 거의 없는 기술적 세부 사항입니다.",
    'addressList.detail.multisig': "다중서명",
    'addressList.detail.preferences': "온체인 환경설정",
    'addressList.detail.protocolFee': "프로토콜 수수료",
    'addressList.detail.incomingSends': "수신 전송",
    'addressList.detail.dispensers': "디스펜서",
    'addressList.detail.loading': "로드 중…",
    'addressList.detail.help': "{label} 도움말",
    'addressList.detail.editTitle': "라벨 편집",
    'addressList.detail.labelSection': "라벨",
    'addressList.detail.labelField': "주소 라벨",
    'addressList.detail.labelPlaceholder': "라벨 추가",
    'addressList.detail.labelHelp': "이 주소에 대해 나만 볼 수 있는 이름입니다. 이 지갑에 보관되며 체인에 연결되지 않습니다.",
    'addressList.detail.saveLabel': "라벨 저장",
};

export default messages;
