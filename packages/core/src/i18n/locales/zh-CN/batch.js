// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'batch.transactionsLabel': '交易',
    'batch.transactionNumber': '交易 {number}',
    'batch.changeSource': '更改交易 {number} 的网络和发送地址',
    'batch.actionsOf': '交易 {number} 中的操作',
    'batch.actionCount': '{count, plural, one {# 个操作} other {# 个操作}}',
    'batch.feeWord': '费用',
    'batch.fromOn': '发送地址，位于 {network}',
    'batch.addAction': '添加操作',
    'batch.addActionDesc': '在同一交易中再添加一个步骤',
    'batch.removeAction': '移除操作',
    'batch.removeActionDesc': '从交易中移除此步骤',
    'batch.removeTransaction': '移除交易',
    'batch.removeTransactionDesc': '移除交易 {number} 及其中的 {actions}',
    'batch.addTransaction': '添加交易',
    'batch.addTransactionDesc': '使用另一个网络，或同一网络上的另一个地址',
    'batch.review': '{count, plural, one {检查 # 笔交易} other {检查 # 笔交易}}',
    'batch.chooseAction': '选择操作',
    'batch.rowSupply': '{supply} 供应量',
    'batch.editRow': '编辑操作 {number}',
    'batch.pickFrom': '交易 {number}：选择发送地址。',
    'batch.duplicate': '交易 {number} 与交易 {first} 使用相同的网络和发送地址。请改为将操作添加到前一笔交易。',
    'batch.notAtomic': '这是 {count} 笔相互独立的交易，会依次签名。每笔交易单独确认：如果后面的交易失败，前面的交易已经完成。',
    'batch.networkFeeFor': '网络费用：{amount} {ticker}',
    'batch.partialSent': '其余交易停止前，已有{sent, plural, one { # 笔交易完成} other { # 笔交易完成}}。其他交易未发送。',
    'batch.allSent': '{count, plural, one {已发送 # 笔交易} other {已发送 # 笔交易}}',
};

export default messages;
