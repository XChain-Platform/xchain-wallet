// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.PreflightPanel.partialBatchApproval': 'ネットワークはこのトランザクションを受け入れましたが、すべてのコマンドを確認したわけではありません（{total}件中{accepted}件を確認）。残りはネットワークによる承認を受けていません。',
    'screen.PreflightPanel.networkVerdictUnavailable': 'ネットワークの判定を取得できなかったため、ローカル確認のみが実行されました。これはネットワークによる承認ではありません。',
    'screen.PreflightPanel.commandUnjudged': 'ネットワークはこのコマンドを判定していないため、ローカル確認のみが対象としています。これはこのコマンドに対するネットワークの承認ではありません。',
    'screen.PreflightPanel.oracleFeesUnverified': 'このバッチにはオラクル利用手数料の支払いがあり、事前確認ではその支払いを確認できません。署名前に以下の金額を確認してください。',
    'screen.issueTokenForm.initialMintExceedsSupply': '初回追加発行量は最大供給量を超えることができません。',
    'screen.issueTokenForm.maxMintAddressBelowTransaction': 'アドレスごとの最大追加発行量を取引ごとの最大追加発行量より小さくすることはできません。',
    'screen.issueTokenForm.invalidOwnershipAddress': '所有権の移転先アドレスは現在のネットワークでは無効です。',
    'screen.issueTokenForm.invalidInitialMintDestination': '初回追加発行分の送信先は現在のネットワークでは無効です。',
    'screen.issueTokenForm.parentOwnershipUnconfirmed': '{parent}がこのウォレットの所有するトークンであることを確認できませんでした。ティッカーと接続を確認して、もう一度お試しください。',
    'screen.issueTokenForm.parentNotOwned': 'このウォレットは{parent}を所有していません。サブトークンを作成できるのは親トークンの所有者だけです。',
    'screen.BridgeMoveForm.loadAddressesError': 'アドレスを読み込めませんでした。もう一度お試しください。',
    'screen.BridgeMoveForm.destinationUnsupported': 'このトークンは選択した送信先ネットワークに移動できません。',
    'screen.BridgeMoveForm.sourceBalanceError': '送信元アドレスに {balance} {token} があります。ブリッジ移動は一部だけを資金にできません。金額を減らすか、別のトークンを移動してください。',
    'screen.BridgeMoveForm.noRequiredDestinationAddress': 'このウォレットには、必要な送信先ネットワークのアドレスがまだありません。先に受信から作成してください。このブリッジコピーは元のネットワークにのみ戻すことができ、適用後に解放先を変更できません。',
    'screen.BridgeMoveForm.noOtherNetworkAddress': '別のネットワークのアドレスがまだありません。先に受信から作成してください。ブリッジ転送は自分が管理するアドレスに入金され、適用後に入金先を変更できません。',
    'screen.BridgeMoveForm.destinationNetworkHelp': 'トークンを受け取るネットワークです。自分が管理する下の受信先アドレスに入金され、適用後に入金先を変更できません。',
    'screen.MessagingInbox.partialLoadWarningOne': 'ネットワークサービスが応答しなかったため、{count}件のアドレスからメッセージを読み込めませんでした。もう一度お試しください。',
    'screen.MessagingInbox.partialLoadWarningMany': 'ネットワークサービスが応答しなかったため、{count}件のアドレスからメッセージを読み込めませんでした。もう一度お試しください。',
    'screen.MessagingInbox.searchMessages': 'メッセージを検索',
    'screen.MessagingInbox.replyInputLabel': '返信を入力し、改行キーで送信',
    'screen.MessagingInbox.decryptionFailed': '🔒 この暗号化メッセージを復号できませんでした。メッセージが破損しているか、別の鍵宛ての可能性があります。',
};

export default messages;
