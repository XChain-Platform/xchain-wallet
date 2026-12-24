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
    'receive.thisWalletIsInSigner': "이 지갑은 다른 휴대폰의 서명 지갑입니다. 해당 휴대폰에서 만든 거래에 서명하지만 자금을 받을 주소는 없습니다. 지갑 모드는 지갑 세부정보에 표시되며 지갑을 설정할 때 선택되었습니다.",
    'receive.chooseAReceiveAddress': "받기 주소 선택",
    'receive.generateNewAddress': "새 주소 생성",
    'receive.newAddress': "새 주소",
    'receive.copyQrCode': "QR 코드 복사",
    'receive.copyPaymentLink': "결제 링크 복사",
    'receive.shareQrPaymentLink': "QR 결제 링크 공유",
    'receive.viewAddressInBlockExplorer': "블록 탐색기에서 주소 보기",
    'receive.qrActions': "결제 요청 작업",
    'receive.copyQrCodeDescription': "메시지에 붙여 넣을 수 있는 QR 이미지",
    'receive.copyPaymentLinkDescription': "붙여 넣을 주소와 금액을 하나의 링크로 제공",
    'receive.shareQrPaymentLinkDescription': "다른 앱을 통해 링크와 QR 보내기",
    'receive.viewAddressInBlockExplorerDescription': "탐색기에서 이 주소와 결제 보기",
    'receive.generateNewAddressDescription': "다음 결제를 위한 이 네트워크의 새 주소",
    'receive.waitingForQr': "QR 코드가 표시되면 준비됩니다",
    'receive.generateAnAddressToStart': "받기를 시작하려면 주소를 생성하세요.",
    'receive.generateAnAddress': "주소 생성",
    'receive.addressType': "주소 유형",
    'receive.noAddressOfType': "아직 {addressType} 주소가 없습니다. 이 주소 유형으로 자금을 받으려면 주소를 만드세요.",
    'receive.qrCodeFor': "{address}의 QR 코드",
    'receive.renderingQr': "QR 렌더링 중…",
    'receive.chooseReceiveAddress': "받기 주소 선택",
    'receive.addressHelp': "지불자가 자금을 보내는 대상 주소입니다. 선택하여 복사하거나 목록 버튼으로 내 다른 주소 또는 네트워크를 선택하세요.",
    'receive.assetHelp': "지급받을 코인 또는 토큰입니다. 주소와 함께 QR 코드와 결제 링크에 들어갑니다.",
    'receive.amountHelp': "선택 사항입니다. 요청할 금액이며 QR 코드와 결제 링크에 들어가 지불자의 지갑에 자동 입력됩니다.",
    'receive.verifyThisReceiveAddressOn': "하드웨어 지갑에서 이 받기 주소 확인",
    'receive.copyReceiveAddress': "받기 주소 복사",
    'receive.your': "내",
    'receive.addressVerifiedOnDevice': "✅ {hwDeviceLabel, select, device {기기} other {{hwDeviceLabel}}}에서 주소가 확인되었습니다. 안전하게 공유할 수 있습니다.",
    'receive.deviceShowedDifferentAddress': "{hwDeviceLabel, select, device {기기} other {{hwDeviceLabel}}}에 다른 주소가 표시되었습니다. 이 주소를 사용하지 마세요. 기기 연결을 해제하고 다시 페어링하세요.",
    'receive.verifyAddressOnDeviceHint': "공유하기 전에 {hwDeviceLabel, select, device {기기} other {{hwDeviceLabel}}}에서 이 주소를 확인하세요. 컴퓨터가 침해된 경우에도 사용자를 보호합니다.",
    'receive.checkYour': "{hwDeviceLabel, select, device {기기} other {{hwDeviceLabel}}} 확인 중…",
    'receive.verifyOnYour': "{hwDeviceLabel, select, device {기기} other {{hwDeviceLabel}}}에서 확인",
    'receive.multisigReceiveAddress': "다중 서명 받기 주소",
    'receive.multisigQrCodeFor': "{address}의 다중 서명 QR 코드",
    'receive.renderingMultisigQr': "다중 서명 QR 렌더링 중…",
    'receive.copyMultisignatureReceiveAddress': "다중 서명 받기 주소 복사",
    'receive.peopleWhoCanSignCosigners': "서명할 수 있는 사람(공동 서명자):",
    'receive.receivePayment': "결제 받기",
    'receive.unlinkedDevice': '이 주소는 하드웨어 기기 연결 기능 이전에 만들어져 이 지갑에서 서명할 수 없습니다. 자금을 옮기려면 기기 제조사의 지갑을 사용하세요.',
};

export default messages;
