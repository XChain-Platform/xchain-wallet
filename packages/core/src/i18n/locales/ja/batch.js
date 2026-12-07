// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'batch.transactionsLabel': 'トランザクション',
    'batch.transactionNumber': 'トランザクション {number}',
    'batch.changeSource': 'トランザクション {number} のネットワークと送信元アドレスを変更',
    'batch.actionsOf': 'トランザクション {number} 内のアクション',
    'batch.actionCount': '{count, plural, one {# 件のアクション} other {# 件のアクション}}',
    'batch.feeWord': '手数料',
    'batch.fromOn': '送信元、{network} 上',
    'batch.addAction': 'アクションを追加',
    'batch.addActionDesc': '同じトランザクションに別の手順を追加します',
    'batch.removeAction': 'アクションを削除',
    'batch.removeActionDesc': 'この手順をトランザクションから取り除きます',
    'batch.removeTransaction': 'トランザクションを削除',
    'batch.removeTransactionDesc': 'トランザクション {number} とその {actions} を取り除きます',
    'batch.addTransaction': 'トランザクションを追加',
    'batch.addTransactionDesc': '別のネットワーク、または同じネットワーク上の別のアドレスを使います',
    'batch.review': '{count, plural, one {# 件のトランザクションを確認} other {# 件のトランザクションを確認}}',
    'batch.chooseAction': 'アクションを選択',
    'batch.rowSupply': '供給量 {supply}',
    'batch.editRow': 'アクション {number} を編集',
    'batch.pickFrom': 'トランザクション {number}: 送信元アドレスを選択してください。',
    'batch.duplicate': 'トランザクション {number} はトランザクション {first} と同じネットワークと送信元アドレスを使用しています。代わりに、そちらへアクションを追加してください。',
    'batch.notAtomic': 'これは {count} 件の別々のトランザクションで、順番に署名されます。それぞれ個別に確定するため、後のトランザクションが失敗しても、それより前のものはすでに完了しています。',
    'batch.networkFeeFor': 'ネットワーク手数料: {amount} {ticker}',
    'batch.partialSent': '残りが停止する前に {sent, plural, one {# 件のトランザクションが完了しました} other {# 件のトランザクションが完了しました}}。ほかは送信されていません。',
    'batch.allSent': '{count, plural, one {# 件のトランザクションを送信しました} other {# 件のトランザクションを送信しました}}',
};

export default messages;
