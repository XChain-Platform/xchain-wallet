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
    'onboarding.carousel.getStarted': "시작하기",
    'onboarding.demo.walletExists': "이 기기에 이미 지갑이 있습니다. 계속하려면 잠금을 해제하세요.",
    'onboarding.demo.unlock': "잠금 해제",
    'onboarding.carousel.skip': "건너뛰기",
    'onboarding.carousel.steps': "온보딩 단계",
    'onboarding.carousel.stepLabel': "{count}단계 중 {current}단계: {title}",
    'onboarding.carousel.next': "다음",
    'onboarding.backToWallets': "지갑으로 돌아가기",
    'onboarding.leaveTheDemo': "데모 나가기",
    'onboarding.licenseAgreement': "라이선스 계약",
    'onboarding.acceptAndContinue': "동의하고 계속",
    'onboarding.licenseTerms': "라이선스 약관",
    'onboarding.iHaveReadAndAgree': "이 약관을 읽었으며 동의합니다.",
    'onboarding.scrollToTheEndTo': "모든 약관을 검토하려면 끝까지 스크롤하세요.",
    'onboarding.licenseAckHelp': "이 지갑 앱 사용 약관입니다. 약관 끝에 도달하면 확인란이 활성화되며, 선택하면 지갑 설정을 계속할 수 있습니다.",
    'onboarding.leaveTheDemoFirst': "먼저 데모 나가기",
    'onboarding.clearDemoCreateNewWallet': "데모 지우고 새 지갑 만들기",
    'onboarding.clearDemoImportWallet': "데모 지우고 지갑 가져오기",
    'onboarding.keepExploringTheDemo': "데모 계속 살펴보기",
    'onboarding.theDemoUsesATemporary': "데모는 이 기기에서 임시 비밀번호를 사용합니다.",
    'onboarding.clearTheDemoBeforeYou': "지갑을 만들거나 가져오기 전에 데모를 지우세요. 그러면 선택한 비밀번호를 지갑에서 사용할 수 있습니다.",
    'onboarding.demoBalancesAndActivityAre': "데모 잔액과 활동은 예시이므로 데모를 지워도 실제 자금에는 영향이 없습니다.",
    'onboarding.walletSetup': "지갑 설정",
    'onboarding.welcomeTagline': "XChain 플랫폼용 멀티체인 지갑.",
    'onboarding.createNewWallet': "새 지갑 만들기",
    'onboarding.connectHardwareWallet': "하드웨어 지갑 연결",
    'onboarding.settingUpDemo': "데모 설정 중…",
    'onboarding.tryInDemoMode': "데모 체험",
    'onboarding.OnboardingYourWallet': "내 지갑",
    'onboarding.OnboardingYourWalletBody': "XChain Platform은 사용자가 직접 관리하는 지갑을 제공합니다. 자산은 각 블록체인에 그대로 있으며, 각 거래는 사용자의 키로 승인됩니다. XChain Platform은 사용자의 자금에 접근하거나 자금을 동결할 수 없습니다.",
    'onboarding.OnboardingRecoveryPhraseBody': "지갑을 만들면 복구 문구를 받게 됩니다. 인터넷에 연결되지 않은 곳에 보관하고 절대 다른 사람과 공유하지 마세요. 새 기기에서 지갑을 복원할 때 사용할 수 있습니다.",
    'onboarding.OnboardingReviewFirst': "먼저 검토하기",
    'onboarding.OnboardingReviewFirstBody': "확정된 블록체인 거래는 되돌릴 수 없습니다. 보내기를 승인하기 전에 네트워크, 주소, 금액을 확인하세요.",
    'onboarding.OnboardingSupportedNetworks': "지원되는 네트워크",
    'onboarding.OnboardingSupportedNetworksBody': "현재 지원되는 Bitcoin, Litecoin, Dogecoin 네트워크에서 XChain Platform을 사용할 수 있습니다. 이 지갑에서는 각 네트워크의 주소가 서로 분리되어 있어 어느 네트워크를 사용 중인지 언제나 알 수 있습니다.",
    'onboarding.OnboardingReviewTermsError': "계속하려면 라이선스 약관을 모두 검토하세요.",
    'onboarding.OnboardingAcceptTermsError': "계속하려면 \"이 약관을 읽었으며 동의합니다\" 확인란을 선택하세요.",
    'onboarding.OnboardingDemoUnavailableError': "이 앱 실행 환경에서는 데모 모드를 사용할 수 없습니다.",
    'onboarding.OnboardingStartDemoError': "데모 모드를 시작할 수 없습니다.",
    'onboarding.OnboardingConfirmDemoClearedError': "데모 지갑이 지워졌는지 확인할 수 없습니다. 새로고침한 후 다시 시도하세요.",
    'onboarding.OnboardingClearDemoError': "데모 지갑을 지울 수 없습니다.",
    'onboarding.importWalletAcknowledgeBackupWarning': "이 개인 키를 가져오기 전에 백업 경고를 확인하세요.",
    'onboarding.importWalletCouldntAllocateDrawingContext': "2D 그리기 컨텍스트를 할당할 수 없습니다.",
    'onboarding.importWalletCouldntImportPrivateKey': "해당 개인 키를 가져올 수 없습니다. 키와 네트워크를 확인한 후 {tryAgain}.",
    'onboarding.importWalletTryAgainLower': "다시 시도하세요",
    'onboarding.importWalletCouldntLoadDroppedImage': "끌어다 놓은 이미지를 불러올 수 없습니다.",
    'onboarding.importWalletCouldntReadFile': "해당 파일을 읽을 수 없습니다. 다른 파일을 선택하고 다시 시도하세요.",
    'onboarding.importWalletCouldntReadQrCode': "해당 이미지에서 QR 코드를 읽을 수 없습니다. 다른 이미지를 선택하거나 QR 스캔을 사용하세요.",
    'onboarding.importWalletDroppedImageHasNoDimensions': "끌어다 놓은 이미지에 디코딩 가능한 크기 정보가 없습니다.",
    'onboarding.importWalletEnterRecoveryPhrase': "복구 문구를 입력하세요.",
    'onboarding.importWalletImageQrRequiresBarcodeDetector': "이미지 QR 디코딩에는 BarcodeDetector를 지원하는 브라우저가 필요합니다. Chrome 또는 Edge를 사용해 보거나 QR 스캔 버튼을 대신 사용하세요.",
    'onboarding.importWalletImportedWallet': "가져온 지갑",
    'onboarding.importWalletNoQrCodeInDroppedImage': "끌어다 놓은 이미지에서 QR 코드를 찾을 수 없습니다. 다른 이미지를 선택하거나 QR 스캔을 사용하세요.",
    'onboarding.importWalletPasswordMinimumLength': "비밀번호는 {minimum}자 이상이어야 합니다.",
    'onboarding.importWalletPrivateKeyImportUnavailable': "이 앱 실행 환경에서는 개인 키 가져오기를 사용할 수 없습니다.",
    'onboarding.importWalletRestoredPublishedLabels': "{labelState, select, both {게시한 라벨에서 {contacts, plural, one {연락처 #개} other {연락처 #개}}와 {labels, plural, one {주소 라벨 #개} other {주소 라벨 #개}}를 복원했습니다.} contacts {게시한 라벨에서 {contacts, plural, one {연락처 #개} other {연락처 #개}}를 복원했습니다.} other {게시한 라벨에서 {labels, plural, one {주소 라벨 #개} other {주소 라벨 #개}}를 복원했습니다.}}",
    'onboarding.importWalletUnsupportedDroppedFile': "여기에는 일반 텍스트 파일(예: file.txt / file.asc) 또는 QR 이미지(예: image.png / image.jpg)만 끌어다 놓을 수 있습니다.",
    'onboarding.importWalletWalletImportedButCouldntContinue': "지갑을 가져왔지만 앱에서 계속 진행할 수 없습니다. 다시 시도하세요.",
    'onboarding.importWalletWalletNameMaximumLength': "지갑 이름은 {maximum}자 이하여야 합니다.",
    'onboarding.importWalletWifPrivateKeyRequired': "WIF 개인 키가 필요합니다.",
};

export default messages;
