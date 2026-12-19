// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'composeMessage.newTitle': '新しいメッセージ',
    'composeMessage.reviewTitle': 'メッセージを確認',
    'composeMessage.loadingWallet': 'ウォレットを読み込んでいます…',
    'composeMessage.recipientPlaceholder': '受取人のアドレス',
    'composeMessage.messagePlaceholder': 'メッセージを入力…',
    'composeMessage.encryptionLabel': '暗号化',
    'composeMessage.fromHelp': 'このメッセージを送信し、ネットワーク手数料を支払うアドレスです。返信もこのアドレスに届きます。送信速度と手数料は Dogecoin が最も速く安く、Bitcoin が最も遅く堅牢です。',
    'composeMessage.recipientHelp': 'メッセージを受け取るアドレスです。アイコンから連絡先を選ぶか、このネットワーク上の任意のアドレスを貼り付けてください。',
    'composeMessage.recipientNetworkLabel': '受取人のネットワーク',
    'composeMessage.recipientNetworkHelp': 'このアドレス形式は Bitcoin と Litecoin で共通です。受取人がこのアドレスを使うネットワークを選んでください。',
    'composeMessage.recipientNetworkPlaceholder': 'Bitcoin か Litecoin を選択',
    'composeMessage.messageHelp': '送信する本文です。プレーンテキストを選ばない限り暗号化され、ブロックチェーン上に永久に残ります。',
    'composeMessage.sendMessage': 'メッセージを送信',
    'composeMessage.preparingReview': '確認の準備をしています…',

    'composeMessage.encryptionHelp': 'このメッセージを読める人を、受取人だけ、あなたと受取人、または全員から選びます。',
    'composeMessage.eciesLabel': '標準（ECIES）',
    'composeMessage.eciesNote': '受取人だけが読めます',
    'composeMessage.ecdhLabel': '共有鍵（ECDH）',
    'composeMessage.ecdhNote': 'あなたと受取人が読めます',
    'composeMessage.plainLabel': 'プレーンテキスト',
    'composeMessage.plainNote': '誰でも読めます',

    'composeMessage.plainConfirm': 'このメッセージをプレーンテキストで送信しますか？ブロックチェーン上で誰でも読めるようになります。',
    'composeMessage.sendAsPlain': 'プレーンテキストで送信',
    'composeMessage.keepEncrypted': '暗号化したままにする',
    'composeMessage.keyMissing': 'このアドレスにはまだ暗号化できません。キーは、このアドレスが XChain トランザクションを送信した後にはじめて判明します。下の「プレーンテキスト」を選択するか、相手のキーをリクエストしてください。',
    'composeMessage.requestSession': '暗号化セッションをリクエスト（自分の鍵を公開）',
    'composeMessage.keyRequestSent': '鍵のリクエストを送信しました。相手が応答するか、いずれかのトランザクションを送信すると、暗号化したメッセージを送れるようになります。',
    'composeMessage.keyRequestRefused': '鍵のリクエストはブロードキャストされましたが、ネットワークに拒否される見込みです。結果は履歴で確認してください。',
    'composeMessage.keyLookingUp': '受取人の公開鍵を検索しています…',
    'composeMessage.keyFound': '✓ 受取人の公開鍵が見つかりました。',
    'composeMessage.keyUnavailable': '受取人の暗号鍵は利用できなくなりました。更新して、もう一度お試しください。',
    'composeMessage.keyCheckFailed': '受取人の暗号鍵を確認できませんでした。接続を確認して、もう一度お試しください。',
    'composeMessage.keyRequestFailed': '鍵のリクエストを送信できませんでした。接続を確認して、もう一度お試しください。',
    'composeMessage.unstoredPassphrase': 'このウォレットでは、まだ保存されていない25番目の単語となるパスフレーズを使用しているため、鍵のリクエストに署名できません。ウォレットをロックしてください。ロック解除画面でパスフレーズを保存できます。または、下の「プレーンテキスト」を選び、暗号化せずにメッセージを送信してください。',

    'composeMessage.noAddresses': 'アドレスがまだありません。送信前に「受取」でアドレスを生成してください。',
    'composeMessage.loadFailed': 'アドレスを読み込めませんでした。',
    'composeMessage.noSigningAddress': 'この配信ネットワークでは、署名に使用できるアドレスがありません。',
    'composeMessage.enterRecipient': '受取人のアドレスを入力してください。',
    'composeMessage.chooseRecipientNetwork': '受取人のネットワークを選んでください。',
    'composeMessage.enterMessage': '送信するメッセージを入力してください。',
    'composeMessage.invalidAddress': '有効なアドレスを入力してください',
    'composeMessage.incorrectPassword': 'パスワードが正しくありません。',
    'composeMessage.sendFailed': '送信できませんでした。',

    'composeMessage.subjectPlain': 'メッセージのサイズ:',
    'composeMessage.subjectEncrypted': '暗号化後のメッセージのサイズ:',
    'composeMessage.tooLong': '{subject} {bytes}バイト。ネットワークで許可される上限は{max}バイトです。',
    'composeMessage.byteCountPlain': '{bytes}/{max}',
    'composeMessage.byteCountEncrypted': '{bytes}/{max}',
    'composeMessage.whatKeyRequest': '鍵のリクエスト',
    'composeMessage.whatMessage': 'メッセージ',

    'composeMessage.feeSummary': 'ネットワーク手数料: {amount}',
    'composeMessage.networkHelp': 'メッセージを記録し、手数料を支払うネットワークです。受取人は別の対応ネットワークを使用できます。',
};

export default messages;
