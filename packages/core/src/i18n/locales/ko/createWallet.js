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

    'createWallet.backToPreviousStep': "이전 단계로 돌아가기",
    'createWallet.walletCreationStatus': "지갑 생성 상태",
    'createWallet.step3Of3': "3단계 중 3단계",
    'createWallet.createWallet': "지갑 생성",
    'createWallet.walletAlreadyCreated': "지갑이 이미 생성되었습니다.",
    'createWallet.staleWindowNotice': "다른 창에서 지갑을 생성했기 때문에 이 창에 표시된 복구 문구는 저장되지 않았습니다. 이 창의 내용은 아무것도 적어 두지 마세요.",
    'createWallet.verifyRecoveryPhrase': "복구 문구 확인",
    'createWallet.word': "단어 {p}",
    'createWallet.wordHelp': "방금 적어 둔 복구 문구의 {p}번째 단어를 적힌 그대로 정확하게 입력하세요.",
    'createWallet.step2Of3': "3단계 중 2단계",
    'createWallet.copyingIsDisabledToKeep':
        "복구 문구가 공유 클립보드에 남지 않도록 복사 기능을 껐습니다.",
    'createWallet.iHaveSavedMyRecovery': "복구 문구를 안전하게 저장했습니다.",
    'createWallet.revealPhraseFirst': "먼저 복구 문구를 표시하세요.",
    'createWallet.tickSavedFirst': "문구를 저장한 후 이 상자를 선택하세요.",
    'createWallet.savedPhraseHelp': "복구 문구를 안전한 곳에 기록했는지 확인합니다. 다음 단계에서 몇 개의 단어를 다시 입력해 확인합니다.",
    'createWallet.step1Of3': "3단계 중 1단계",
    'createWallet.walletNameHelp': "이 지갑이 이 기기에 표시되는 이름입니다. 나중에 이름을 바꿀 수 있습니다.",
    'createWallet.vaultPassword': 'Vault password',
    'createWallet.vaultPasswordHelp': 'Use your existing wallet password.',
    'createWallet.vaultPasswordRequired': 'Enter your vault password.',
    'createWallet.passwordAdvice':
        "비밀번호는 이 기기에서 지갑을 암호화합니다. 잊어버리면 다음에 표시되는 복구 문구로 지갑을 복원할 수 있습니다. {MIN_PASSWORD_LENGTH}자 이상인 고유한 비밀번호를 사용하세요. 길수록 안전합니다.",
    'createWallet.confirmPasswordHelp': "오타로 인해 차단되는 일이 없도록 동일한 비밀번호를 다시 입력하세요.",
    'createWallet.recoveryPhraseLengthHelp':
        "복구 문구에 포함된 단어 수입니다. 둘 다 안전합니다. 12 단어를 적고 확인하는 것이 더 빠릅니다.",
    'createWallet.confirmPassphraseHelp': "추가 암호를 다시 입력하세요. 대문자와 공백을 포함하여 정확하게 일치해야 합니다.",
    'createWallet.useABip39PassphraseAdvanced': "추가 암호 사용",
    'createWallet.extraPassphraseTitle': "추가 암호",
    'createWallet.extraPassphraseOn': "켜기",
    'createWallet.extraPassphraseOff': "끄기",
    'createWallet.thisExtraSecretCombinesWith':
        "이 추가 비밀은 복구 문구와 결합하여 다른 지갑을 생성하며 복원 시 정확히 일치해야 합니다. 하드웨어 지갑은 장치에서 이를 처리합니다.",
    'createWallet.saveThisPassphraseSeparatelyFrom':
        "이 암호를 복구 문구와 별도로 저장하세요. 이 지갑을 복원하려면 둘 다 필요합니다. 재설정하거나 복구할 수 없으며, 추가 암호가 누락되거나 잘못 입력되면 경고 없이 다른 지갑이 열립니다. 대문자와 공백이 중요합니다.",
    'createWallet.requiredWhenEnabled': "활성화된 경우 필수입니다.",
    'createWallet.recoveryPhraseLength': "복구 문구 길이",
    'createWallet.xchainPlatformIsEncryptingYour':
        "XChain Platform이 비밀번호로 지갑을 암호화하고 있습니다. 일부 기기에서는 1분 정도 걸릴 수 있습니다. 앱을 열어 두세요.",
    'createWallet.showRecoveryPhraseTitle': "복구 문구 표시",
    'createWallet.showRecoveryPhrasePasswordHelp':
        "이 기기에서 지갑을 잠금 해제할 때 쓰는 비밀번호를 입력한 뒤 표시를 누르세요. 확인을 마친 뒤에만 복구 문구가 나타납니다.",
    'createWallet.recoveryPhraseScreenShare':
        "화면을 공유하거나 녹화 중이라면 지금 중지하세요.",
    'createWallet.recoveryPhraseNotice':
        "이 단어들을 적어 네트워크에 연결되지 않은 곳에 보관하고 누구와도 공유하지 마세요.",
    'createWallet.enterTheExtraPassphraseOrUncheck':
        "추가 암호를 입력하거나 상자를 선택 취소하여 암호 없이 지갑을 생성하세요.",
    'createWallet.extraPassphrasesDoNotMatch': "추가 암호가 일치하지 않습니다.",
};

export default messages;
