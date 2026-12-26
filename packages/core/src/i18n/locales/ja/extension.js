// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'extension.approval.loading': '承認リクエストを読み込んでいます…',
    'extension.approval.interrupted':
        'この承認処理は中断されました。サイトに戻って、もう一度お試しください。',
    'extension.approval.loadFailed':
        'このリクエストを読み込めませんでした。このウィンドウを閉じ、サイトからもう一度お試しください。',
    'extension.approval.unsupported': '対応していない種類の承認リクエストです。',
    'extension.popup.checkingPage': 'ページが利用可能か確認しています…',
    'extension.popup.unsupportedPage': 'XChain Wallet はこのページに接続できません。',
    'extension.popup.unsupportedPageHint': 'ウォレットを使用するには、通常のウェブサイトを開いてください。',
    'extension.approval.reject': '拒否',
    'extension.approval.requestingSite': 'リクエスト元のサイト',
    'extension.approval.linkAnswer': 'リンクから開かれました。応答は{origin}へ送られます',
    'extension.approval.invalidLinkTargets':
        'このリクエストには異なるサイトが指定されているため、承認できません。',

    'extension.approval.title': '承認リクエスト',
    'extension.connect.title': 'ウォレットを接続',
    'extension.connect.approve': '承認',
    'extension.connect.aboutField': '{label}について',
    'extension.connect.allowCoin': '{coin}を許可',
    'extension.connect.chains': 'ネットワーク',
    'extension.connect.accounts.share': '{name}を共有',

    'extension.sign.declaredName': 'サイトが提示した名前: {name}',
    'extension.sign.loginTitle': 'XChain でログイン',
    'extension.sign.signInAs': 'ログインするアドレス',
    'extension.sign.signInAsHint': 'このサイトがログインに使用する、承認済みのアドレスを選択してください。',
    'extension.sign.noSignInAddress': 'このサイトがログインに使用できるアドレスはありません。',
    'extension.sign.providerSignInAs': 'ログインするアドレス',
    'extension.sign.providerNoSignInAddress': 'このサイトがログインに使用できるアドレスはありません。',
    'extension.sign.passwordHint': '署名に必要です。パスワードがこのウィンドウの外へ送られることはありません。',
    'extension.sign.feeSetBySite': 'サイトが設定{rate}',
    'extension.sign.protocolFeeUnavailable': 'プロトコル手数料を確認できませんでした。もう一度お試しください。',
    'extension.sign.protocolFeeChecking': 'ウォレットはまだプロトコル手数料を確認中です。確認が完了してからもう一度お試しください。',
    'extension.sign.retry': 'もう一度確認',
    'extension.sign.alwaysAllow':
        'このサイトを常に許可します。「接続済みサイト」から取り消せます。',
    'extension.sign.warningNoun.message': 'メッセージ',
    'extension.sign.signingPaths': '署名パス',
    'extension.sign.psbtMissing': 'このリクエストには署名するトランザクションが含まれていません',
    'extension.sign.signInTo': 'ログイン先',
    'extension.sign.warningNoun.signIn': 'ログイン情報',
    'extension.sign.anotherDevice': '別の端末で{origin}にログインしようとしています',
    'extension.sign.oneTimeCode': 'ワンタイムコード',
    'extension.sign.controlCharacters':
        '制御文字は安全な形で表示されています。署名されるのは元の{noun}テキストです。',
    'extension.sign.trustSource': '発信元を信頼できる場合にだけ承認してください。',
    'extension.sign.agentAccount': 'エージェントアカウント',
    'extension.sign.coSignerAccount': '共同署名者アカウント',
    'extension.sign.policyRefusal': '承認しても、共同署名者によって拒否されます。',
    'extension.sign.confirmThreshold':
        'ポリシーの確認基準額を超えています。承認前に慎重に確認してください。',
    'extension.sign.clockWarning':
        'この端末の時計が予期せず変化したため、支出制限の対象期間にずれが生じる可能性があります。承認前に日付と時刻を確認してください。',

    'extension.connection.unableToReconnect': '再接続できません',
    'extension.connection.reconnectingToWallet': 'ウォレットに再接続しています…',
    'extension.connection.theWalletBackgroundIsNot':
        'ウォレットのバックグラウンド処理が応答していません。ポップアップを再読み込みして、もう一度お試しください。',
    'extension.connection.theWalletBackgroundIsRestarting':
        'ウォレットのバックグラウンド処理を再起動しています。まもなく完了します。',
    'extension.connection.reload': '再読み込み',
};

export default messages;
