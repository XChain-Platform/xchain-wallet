// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.CreatePollForm.addressHelp': 'この投票を作成して支払いを行うアドレスです。ガバナンストークンを保有している必要があります。',
    'screen.CreatePollForm.contractHelp': 'エクスプローラーページに表示されるコントラクト番号です。投票が終了すると、ネットワークは結果を使ってこのコントラクトを呼び出します。投票を諮問のみにする場合は空欄にしてください。',
    'screen.CreatePollForm.escrowToFundCall': '呼び出し用エスクロー',
    'screen.CreatePollForm.extraArguments': '追加の引数',
    'screen.CreatePollForm.optionHelp': '投票者が選択できる選択肢です。選択肢のラベルにカンマは使用できません。',
    'screen.CreatePollForm.optionNumber': '選択肢 {number}',
    'screen.CreatePollForm.removeOptionNumber': '選択肢 {number} を削除',
    'screen.SignApproval.coSignActionUnreadable': 'この共同署名リクエスト内のアクションを読み取れませんでした。',
    'screen.SignApproval.coSignActionUnreadableBecause': '{reason}ため、この共同署名リクエスト内のアクションを読み取れませんでした。',
    'screen.SignApproval.coSignUnreadable': 'この共同署名リクエストを読み取れませんでした。',
    'screen.SignApproval.coinPaymentUnexplainedOutput': 'このコイン支払いには、ウォレットが安全に説明できない出力が含まれています。',
    'screen.SignApproval.noChainForTransaction': 'チェーンが指定されていません。このトランザクションをデコードできません。',
    'screen.SignApproval.signingAccountUnavailable': '要求された署名アカウントはこのウォレットで利用できません。',
    'screen.SignApproval.transactionUnreadable': 'このトランザクションを読み取れませんでした。',
    'screen.SignApproval.unreadableReason.malformed': 'アクションデータの形式が正しくない',
    'screen.SignApproval.unreadableReason.unknownType': 'アクションの種類またはバージョンをこのウォレットが認識できない',
    'screen.SignApproval.unreadableReason.unsupportedForm': 'アクションがこのウォレットではまだ読み取れない形式で記述されている',
    'screen.SignApproval.xchainActionUnreadable': 'このトランザクション内の XChain アクションを読み取れませんでした。',
    'screen.SignApproval.xchainActionUnreadableBecause': '{reason}ため、このトランザクション内の XChain アクションを読み取れませんでした。',
};

export default messages;
