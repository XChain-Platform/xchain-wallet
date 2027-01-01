// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'migration.defaultWalletName': 'XChainリカバリーウォレット',
    'migration.backupRestore': 'この12語が新しいリカバリーフレーズです。紙に書き留め、安全に保管してください。このフレーズを使って、別のデバイスで新しいウォレットを復元できます。',
    'migration.encryptingWallet': 'XChain Platformが新しいウォレットをパスワードで暗号化しています。一部のデバイスでは1分ほどかかる場合があります。アプリを開いたままにしてください。従来のウォレットは変更されません。',
    'migration.setupWallet': '新しいウォレットを設定',
    'migration.walletNameHelp': 'このデバイスのウォレット一覧で使用する新しいウォレットの名前です。',
    'migration.title': 'ウォレットをアップグレード',
    'migration.backupPageLabel': '新しいリカバリーフレーズをバックアップ',
    'migration.backupConfirmLabel': '新しいリカバリーフレーズを書き留め、安全に保管しました。',
    'migration.backupConfirmHelp': '新しいフレーズを安全な場所に保存したことを確認します。新しいウォレットが作成される前に、次の画面でいくつかの単語を再入力して確認します。',
    'migration.verifyPageLabel': '新しいリカバリーフレーズを確認',
    'migration.verifyNote': '先ほど書き留めたリカバリーフレーズから、指定された単語を入力してください。すべての単語が一致した後にのみ、新しいウォレットが作成されます。',
    'migration.wordLabel': '{position}番目の単語',
    'migration.wordHelp': '先ほど書き留めた新しいリカバリーフレーズの{position}番目の単語を入力してください。',
    'migration.doneNote': '新しいリカバリーフレーズが確認され、ウォレットが保存されました。従来のウォレットは変更されず、スイープを確認して送信するまで何も移動しません。各スイープではトークン残高とトークン所有権を移動でき、先に限定コンテンツの解除鍵が安全に保存されていることを確認します。',
    'migration.sendCoinsSeparately': 'ネイティブコインの残高は別に送信してください。',
    'migration.loadFailed': '一部の移行アドレスを読み込めませんでした。',
    'migration.loading': '移行アドレスを読み込み中…',
    'migration.noneToSweep': 'スイープできる従来のアドレスはありません。',
    'migration.noLegacyAddress': 'このネットワークに従来のアドレスはありません。',
    'migration.legacyAddress': '従来のアドレス',
    'migration.newAddress': '新しいアドレス',
    'migration.swept': 'スイープ済み',
    'migration.reviewSweep': 'スイープを確認',
    'migration.dismissList': 'リストを閉じる',
    'migration.finish': '完了',
    'migration.whyUpgrade': 'このアップグレードは任意です。インポートしたウォレットは、アップグレードしなくても引き続き使えます。標準リカバリーフレーズと新しいアドレスを使う新しいウォレットを作成します。新しいフレーズを書き留めた後、古いウォレットから新しいウォレットへトークンを移動します。コイン（BTC、LTC、DOGE）は自分で送信した場合にのみ移動するため、ネットワーク手数料用に一部を残してください。古いウォレットは変更されず、このデバイスに残ります。新しいウォレットには、このデバイスですでに使用しているウォレットのパスワードを使います。',
    'migration.generatePhrase': 'リカバリーフレーズを生成',
    'migration.walletNameLabel': '新しいウォレット名',
    'migration.passwordHelp': '現在のウォレットのパスワード（このデバイスですでに使用しているもの）を入力してください。',
};

export default messages;
