// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.CreatePollForm.addressHelp': '用于创建此投票并支付费用的地址。该地址必须持有一定数量的治理代币。',
    'screen.CreatePollForm.contractHelp': '合约编号，可在其区块浏览器页面上查看。投票结束后，网络会使用结果调用此合约；留空则投票仅供参考。',
    'screen.CreatePollForm.escrowToFundCall': '用于调用的托管资金',
    'screen.CreatePollForm.extraArguments': '额外参数',
    'screen.CreatePollForm.optionHelp': '供投票者选择的选项。选项标签不能包含逗号。',
    'screen.CreatePollForm.optionNumber': '选项 {number}',
    'screen.CreatePollForm.removeOptionNumber': '移除选项 {number}',
    'screen.SignApproval.coSignActionUnreadable': '无法读取此联合签名请求中的操作。',
    'screen.SignApproval.coSignActionUnreadableBecause': '无法读取此联合签名请求中的操作，因为{reason}。',
    'screen.SignApproval.coSignUnreadable': '无法读取此联合签名请求。',
    'screen.SignApproval.coinPaymentUnexplainedOutput': '此币种付款包含钱包无法安全解释的输出。',
    'screen.SignApproval.noChainForTransaction': '未指定链。无法解码此交易。',
    'screen.SignApproval.signingAccountUnavailable': '此钱包中没有请求的签名账户。',
    'screen.SignApproval.transactionUnreadable': '无法读取此交易。',
    'screen.SignApproval.unreadableReason.malformed': '操作数据格式错误',
    'screen.SignApproval.unreadableReason.unknownType': '此钱包无法识别该操作的类型或版本',
    'screen.SignApproval.unreadableReason.unsupportedForm': '该操作采用了此钱包暂时无法读取的格式',
    'screen.SignApproval.xchainActionUnreadable': '无法读取此交易中的 XChain 操作。',
    'screen.SignApproval.xchainActionUnreadableBecause': '无法读取此交易中的 XChain 操作，因为{reason}。',
};

export default messages;
