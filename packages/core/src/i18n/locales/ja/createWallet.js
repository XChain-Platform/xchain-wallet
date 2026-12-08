// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'createWallet.backToPreviousStep': '前の手順に戻る',
    'createWallet.walletCreationStatus': 'ウォレット作成状況',
    'createWallet.step3Of3': '手順3/3',
    'createWallet.createWallet': 'ウォレットを作成',
    'createWallet.walletAlreadyCreated': 'ウォレットはすでに作成されています',
    'createWallet.staleWindowNotice': '別のウィンドウでウォレットが作成されたため、このウィンドウに表示されたリカバリーフレーズは保存されていません。このウィンドウの内容は書き留めないでください。',
    'createWallet.verifyRecoveryPhrase': 'リカバリーフレーズを確認',
    'createWallet.word': '{p}番目の単語',
    'createWallet.wordHelp': '先ほど書き留めたリカバリーフレーズの{p}番目の単語を、書かれていたとおり正確に入力してください。',
    'createWallet.step2Of3': '手順2/3',
    'createWallet.copyingIsDisabledToKeep':
        '共有クリップボードにリカバリーフレーズが残らないよう、コピーは無効になっています。',
    'createWallet.iHaveSavedMyRecovery': 'リカバリーフレーズを安全に保存しました。',
    'createWallet.revealPhraseFirst': '先にフレーズを表示してください。',
    'createWallet.tickSavedFirst': 'フレーズを保存したら、このチェックボックスをオンにしてください。',
    'createWallet.savedPhraseHelp': 'リカバリーフレーズを安全な場所に書き留めたことを確認します。次に、そのうちのいくつかの単語を入力して確認します。',
    'createWallet.step1Of3': '手順1/3',
    'createWallet.walletNameHelp': 'この端末のウォレット一覧に表示する名前です。後で変更できます。',
    'createWallet.vaultPassword': 'Vault password',
    'createWallet.vaultPasswordHelp': 'Use your existing wallet password.',
    'createWallet.vaultPasswordRequired': 'Enter your vault password.',
    'createWallet.passwordAdvice':
        'パスワードは、この端末上のウォレットを暗号化します。忘れた場合は、次に表示されるリカバリーフレーズでウォレットを復元できます。{MIN_PASSWORD_LENGTH}文字以上で、他では使っていないパスワードを設定してください。長いほど安全です。',
    'createWallet.confirmPasswordHelp': '入力間違いでウォレットを開けなくならないよう、同じパスワードをもう一度入力してください。',
    'createWallet.recoveryPhraseLengthHelp':
        'リカバリーフレーズの単語数です。どちらも安全ですが、12単語の方が書き留めや確認が短時間で済みます。',
    'createWallet.confirmPassphraseHelp': '追加のパスフレーズをもう一度入力してください。大文字と小文字、空白も含めて完全に一致する必要があります。',
    'createWallet.useABip39PassphraseAdvanced': '追加のパスフレーズを使用',
    'createWallet.extraPassphraseTitle': '追加のパスフレーズ',
    'createWallet.extraPassphraseOn': 'オン',
    'createWallet.extraPassphraseOff': 'オフ',
    'createWallet.thisExtraSecretCombinesWith':
        'この追加の秘密情報はリカバリーフレーズと組み合わされ、別のウォレットを作成します。復元時にも完全に同じ内容が必要です。ハードウェアウォレットでは端末上で処理されます。',
    'createWallet.saveThisPassphraseSeparatelyFrom':
        'このパスフレーズはリカバリーフレーズとは別に保存してください。このウォレットの復元には両方が必要です。リセットも復旧もできず、未入力または入力間違いがあると、警告なしに別のウォレットが開きます。大文字と小文字、空白も区別されます。',
    'createWallet.requiredWhenEnabled': '有効にした場合は必須です。',
    'createWallet.recoveryPhraseLength': 'リカバリーフレーズの長さ',
    'createWallet.xchainPlatformIsEncryptingYour':
        'XChain Platform がパスワードでウォレットを暗号化しています。端末によっては1分ほどかかる場合があります。アプリを開いたままにしてください。',
    'createWallet.showRecoveryPhraseTitle': 'リカバリーフレーズを表示',
    'createWallet.showRecoveryPhrasePasswordHelp':
        'この端末でウォレットのロックを解除するパスワードです。入力してから「表示」を押してください。確認に成功した後にだけリカバリーフレーズが表示されます。',
    'createWallet.recoveryPhraseScreenShare':
        '画面共有または録画中の場合は、今すぐ停止してください。',
    'createWallet.recoveryPhraseNotice':
        'これらの単語を書き留め、オフラインで保管し、誰にも教えないでください。',
    'createWallet.enterTheExtraPassphraseOrUncheck':
        '追加のパスフレーズを入力するか、チェックを外してパスフレーズなしのウォレットを作成してください。',
    'createWallet.extraPassphrasesDoNotMatch': '追加のパスフレーズが一致しません。',
};

export default messages;
