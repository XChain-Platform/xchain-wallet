// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'onboarding.carousel.getStarted': '始める',
    'onboarding.demo.walletExists': 'このデバイスにはすでにウォレットがあります。続けるにはロックを解除してください。',
    'onboarding.demo.unlock': 'ロックを解除',
    'onboarding.carousel.skip': 'スキップ',
    'onboarding.carousel.steps': '初期設定の手順',
    'onboarding.carousel.stepLabel': '{count}ステップ中{current}：{title}',
    'onboarding.carousel.next': '次へ',
    'onboarding.backToWallets': 'ウォレットに戻る',
    'onboarding.leaveTheDemo': 'デモを終了',
    'onboarding.licenseAgreement': '使用許諾契約',
    'onboarding.acceptAndContinue': '同意して続行',
    'onboarding.licenseTerms': 'ライセンス条項',
    'onboarding.iHaveReadAndAgree': 'これらの条項を読み、同意します。',
    'onboarding.scrollToTheEndTo': 'すべての条項を確認するには最後までスクロールしてください。',
    'onboarding.licenseAckHelp': 'このウォレットアプリの利用条件です。条項の最後まで進むとチェックボックスが有効になり、チェックするとウォレットの設定へ進めます。',
    'onboarding.leaveTheDemoFirst': '先にデモを終了してください',
    'onboarding.clearDemoCreateNewWallet': 'デモを消去して新しいウォレットを作成',
    'onboarding.clearDemoImportWallet': 'デモを消去してウォレットをインポート',
    'onboarding.keepExploringTheDemo': 'デモを続ける',
    'onboarding.theDemoUsesATemporary': 'デモでは、このデバイス用の一時パスワードを使用します。',
    'onboarding.clearTheDemoBeforeYou': 'ウォレットを作成またはインポートする前にデモを消去してください。その後、選択したパスワードをウォレットで使用できます。',
    'onboarding.demoBalancesAndActivityAre': 'デモの残高とアクティビティは例示用のため、デモを消去しても実際の資金には影響しません。',
    'onboarding.walletSetup': 'ウォレットの設定',
    'onboarding.welcomeTagline': 'XChainプラットフォーム対応のマルチチェーンウォレット。',
    'onboarding.createNewWallet': '新しいウォレットを作成',
    'onboarding.connectHardwareWallet': 'ハードウェアウォレットを接続',
    'onboarding.settingUpDemo': 'デモを設定中…',
    'onboarding.tryInDemoMode': 'デモを試す',
    'onboarding.OnboardingYourWallet': 'あなたのウォレット',
    'onboarding.OnboardingYourWalletBody': 'XChain Platformは自己管理型ウォレットを提供します。資産はそれぞれのブロックチェーン上にあり、各トランザクションはあなたの鍵で承認されます。XChain Platformは資金へのアクセスも凍結もできません。',
    'onboarding.OnboardingRecoveryPhraseBody': 'ウォレットを作成すると、リカバリーフレーズが作成されます。オフラインで保管し、決して他人に教えないでください。新しいデバイスでウォレットを復元するために使用できます。',
    'onboarding.OnboardingReviewFirst': '先に確認',
    'onboarding.OnboardingReviewFirstBody': '確定したブロックチェーンのトランザクションは取り消せません。送信を承認する前に、ネットワーク、アドレス、金額を確認してください。',
    'onboarding.OnboardingSupportedNetworks': '対応ネットワーク',
    'onboarding.OnboardingSupportedNetworksBody': '現在対応しているBitcoin、Litecoin、Dogecoinの各ネットワークでXChain Platformを利用できます。ここではネットワークごとに固有のアドレスがあり、操作対象が常に分かるように分けて管理されます。',
    'onboarding.OnboardingReviewTermsError': '続行するには、ライセンス条項をすべて確認してください。',
    'onboarding.OnboardingAcceptTermsError': '続行するには、「これらの条項を読み、同意します」にチェックを入れてください。',
    'onboarding.OnboardingDemoUnavailableError': 'このアプリ環境ではデモモードを利用できません。',
    'onboarding.OnboardingStartDemoError': 'デモモードを開始できませんでした。',
    'onboarding.OnboardingConfirmDemoClearedError': 'デモウォレットが消去されたことを確認できませんでした。再読み込みして、もう一度お試しください。',
    'onboarding.OnboardingClearDemoError': 'デモウォレットを消去できませんでした。',
    'onboarding.importWalletAcknowledgeBackupWarning':
        'この秘密鍵をインポートする前に、バックアップに関する警告を確認してください。',
    'onboarding.importWalletCouldntAllocateDrawingContext': '2D描画コンテキストを確保できませんでした。',
    'onboarding.importWalletCouldntImportPrivateKey':
        'その秘密鍵をインポートできませんでした。鍵とネットワークを確認してから、{tryAgain}。',
    'onboarding.importWalletTryAgainLower': 'もう一度お試しください',
    'onboarding.importWalletCouldntLoadDroppedImage': 'ドロップされた画像を読み込めませんでした。',
    'onboarding.importWalletCouldntReadFile':
        'そのファイルを読み込めませんでした。別のファイルを選択して、もう一度お試しください。',
    'onboarding.importWalletCouldntReadQrCode':
        'その画像からQRコードを読み取れませんでした。別の画像を選択するか、「QRをスキャン」を使用してください。',
    'onboarding.importWalletDroppedImageHasNoDimensions':
        'ドロップされた画像にはデコード可能なサイズ情報がありません。',
    'onboarding.importWalletEnterRecoveryPhrase': 'リカバリーフレーズを入力してください。',
    'onboarding.importWalletImageQrRequiresBarcodeDetector':
        '画像のQRコードを読み取るには、BarcodeDetectorに対応したブラウザが必要です。ChromeまたはEdgeを使用するか、代わりに「QRをスキャン」ボタンを使用してください。',
    'onboarding.importWalletImportedWallet': 'インポートしたウォレット',
    'onboarding.importWalletNoQrCodeInDroppedImage':
        'ドロップされた画像にQRコードが見つかりません。別の画像を選択するか、「QRをスキャン」を使用してください。',
    'onboarding.importWalletPasswordMinimumLength':
        'パスワードは{minimum}文字以上にしてください。',
    'onboarding.importWalletPrivateKeyImportUnavailable':
        'このアプリ環境では秘密鍵のインポートを利用できません。',
    'onboarding.importWalletRestoredPublishedLabels':
        '公開済みラベルから、{labelState, select, both {{contacts, plural, one {連絡先#件} other {連絡先#件}}と{labels, plural, one {アドレスラベル#件} other {アドレスラベル#件}}を復元しました} contacts {{contacts, plural, one {連絡先#件} other {連絡先#件}}を復元しました} other {{labels, plural, one {アドレスラベル#件} other {アドレスラベル#件}}を復元しました}}。',
    'onboarding.importWalletUnsupportedDroppedFile':
        'ここにドロップできるのは、プレーンテキストファイル（.txt / .asc）またはQR画像（.png / .jpg）のみです。',
    'onboarding.importWalletWalletImportedButCouldntContinue':
        'ウォレットはインポートされましたが、アプリを続行できませんでした。もう一度お試しください。',
    'onboarding.importWalletWalletNameMaximumLength':
        'ウォレット名は{maximum}文字以内にしてください。',
    'onboarding.importWalletWifPrivateKeyRequired': 'WIF秘密鍵を入力してください。',
};

export default messages;
