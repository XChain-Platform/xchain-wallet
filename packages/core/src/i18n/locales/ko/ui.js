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

    'ui.field.optional': "선택 사항",
    'ui.field.about': "{label} 정보",
    'ui.field.clear': "{label} 지우기",
    'ui.qrScanner.scanWithCamera': "카메라로 스캔",
    'ui.qrScanner.scanningPointTheCameraAt': "스캔 중… 카메라를 QR 코드에 향하세요.",
    'ui.qrScanner.opensTheCameraToRead': "카메라를 열어 QR 코드를 읽습니다.",
    'ui.qrScanner.qrScanner': "QR 스캐너",
    'ui.qrScanner.cameraScanningRequiresA': "카메라 스캔에는",
    'ui.qrScanner.secureContext': "보안 컨텍스트",
    'ui.qrScanner.httpsOr': "(HTTPS 또는",
    'ui.qrScanner.localhost': "로컬호스트",
    'ui.qrScanner.thisPageIsLoadedFrom': ")가 필요합니다. 이 페이지는 다음 주소에서 로드되었습니다:",
    'ui.qrScanner.whichBrowsersTreatAsInsecure': "브라우저는 이를 안전하지 않은 것으로 취급하므로",
    'ui.qrScanner.getusermedia': "사용자 미디어 기능",
    'ui.qrScanner.and': "및",
    'ui.qrScanner.barcodedetector': "바코드 감지 기능",
    'ui.qrScanner.areBlockedEitherOpenThe': "이(가) 차단됩니다. 다음 주소로 지갑을 열거나",
    'ui.qrScanner.https': "https://",
    'ui.qrScanner.or': "또는",
    'ui.qrScanner.httpLocalhost': "http://localhost",
    'ui.qrScanner.orAddThisOriginTo': "로 여세요. 또는 이 출처를 Chrome의",
    'ui.qrScanner.chromeFlagsUnsafelyTreatInsecure': "chrome://flags/#unsafely-treat-insecure-origin-as-secure",
    'ui.qrScanner.scanningWithTheCameraIs': "이 기기에서는 아직 카메라 스캔을 사용할 수 없습니다. 대신 아래에 코드를 붙여넣으세요.",
    'ui.qrScanner.thisBrowserCannotScanQr': "이 브라우저는 카메라로 QR 코드를 스캔할 수 없습니다. Chrome, Edge 및 기타 크로미움 기반 브라우저는 가능하며, 여기서는 대신 아래에 코드를 붙여넣으세요.",
    'ui.qrScanner.cameraAccessIsNotAvailable': "이 브라우저에서는 카메라에 접근할 수 없습니다. 대신 아래에 코드를 붙여넣으세요.",
    'ui.qrScanner.xchainWalletUsesTheCamera': "XChain Wallet은 이 스캐너가 열려 있는 동안 QR 코드를 스캔하는 용도로만 카메라를 사용합니다. 코드를 대신 붙여넣을 수도 있습니다.",
    'ui.qrScanner.continueToCamera': "카메라로 계속",
    'ui.qrScanner.startingCamera': "카메라 시작 중…",
    'ui.feeSelector.feePriorityHelpLabel': "수수료 우선순위 도움말",
    'ui.feeSelector.pickHowFastThisTransaction': "이 거래가 얼마나 빨리 확인될지 선택하세요. 빠를수록 수수료가 더 많이 듭니다. 사용자 지정에서는 정확한 요율을 설정합니다.",
    'ui.feeSelector.min': "분",
    'ui.feeSelector.slow': "느림",
    'ui.feeSelector.normal': "보통",
    'ui.feeSelector.fast': "빠름",
    'ui.feeSelector.custom': "사용자 지정",
    'ui.feeSelector.customFeeRate': "사용자 지정 수수료율({unit})",
    'ui.feeSelector.feeRate': "수수료율",
    'ui.feeSelector.editFeeRate': "수수료율 수정({unit})",
    'ui.feeSelector.selectToEditTheFee': "선택하여 수수료율 수정",
    'ui.animatedQrFrames.animatedQr': "애니메이션 QR",
    'ui.animatedQrFrames.preparing': "{qrAlt} 준비 중",
    'ui.animatedQrFrames.frame': "프레임",
    'ui.animatedQrFrames.resumeAnimation': "애니메이션 재개",
    'ui.animatedQrFrames.pauseAnimation': "애니메이션 일시정지",
    'ui.animatedQrFrames.resume': "재개",
    'ui.animatedQrFrames.pause': "일시정지",
    'ui.animatedQrFrames.previousFrame': "이전 프레임",
    'ui.animatedQrFrames.prev': "이전",
    'ui.animatedQrFrames.nextFrame': "다음 프레임",
    'ui.chainPicker.selectANetwork': "네트워크 선택",
    'ui.networkPicker.selectNetwork': "{network} 선택",
    'ui.networkPicker.rowDescription': "{ticker} · {network}",
    'ui.addressCombobox.contact': "연락처",
    'ui.addressCombobox.recent': "최근",
    'ui.formErrorSummary.formErrors': "양식 오류",
    'ui.formErrorSummary.fixThisField': "계속하려면 1개 항목을 수정하세요",
    'ui.formErrorSummary.fixTheseFields': "계속하려면 {length}개 항목을 수정하세요",
    'ui.iconSelect.select': "선택…",
    'ui.iconSelect.options': "옵션",
    'ui.copyButton.copyValue': "값 복사",
    'ui.infoTip.moreInfo': "자세히 보기",
    'ui.multisigBadge.of': "/",
    'ui.verifiedBadge.details': "{label} 세부 정보",
    'ui.feeSelector.customValueText': "사용자 지정: {rate} {unit}",
    'ui.feeSelector.speedValueText': "{speed}: {amount}",
    'ui.feeSelector.speedValueTextEta': "{speed}: {amount} · 약 {eta}분",
    'ui.targetField.pickLabel': "다른 대상 선택",

};

export default messages;
