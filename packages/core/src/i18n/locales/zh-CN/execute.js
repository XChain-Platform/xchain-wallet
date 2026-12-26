// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'execute.review.title': '核对合约调用',
    'execute.loadingAddresses': '正在加载地址…',
    'execute.success': '方法调用已广播。',
    'execute.contract': '合约',
    'execute.contractName': '合约名称',
    'execute.title': '执行合约',
    'execute.contractHelp': '要调用其方法的合约。使用列表图标选择其他合约。',
    'execute.pickContract': '选择其他合约',
    'execute.deposit': '存入',
    'execute.tokenLabel': '代币',
    'execute.method': '方法',
    'execute.params': '参数',
    'execute.protocolFee': '协议费用',
    'execute.tokenToDeposit': '要存入的代币',
    'execute.callContract': '调用合约',
    'execute.caller': '发送地址',
    'execute.callerHelp': '调用合约、支付网络费用和调用费用并签名的地址。',
    'execute.methodHelp': '要调用的合约方法，可从该合约声明的方法中选择。',
    'execute.paramHelp': '传给此方法的 {name} 参数，类型为 {type}。',
    'execute.methodsLoading': '正在加载合约方法…',
    'execute.methodsLoadFailed': '无法加载此合约的方法。请检查网络连接后重试。',
    'execute.noMethods': '此合约没有声明任何可调用的方法。',
    'execute.chooseMethod': '请选择一个方法。',
    'execute.linkUnknownMethod': '此链接指定了方法 {method}，但该合约没有声明此方法。请从列表中选择一个方法。',
    'execute.linkTooManyArgs': '此链接传入的参数数量超过 {method} 可接受的数量（{count}）。请从列表中选择一个方法。',
    'execute.noDeposit': '不存入',
    'execute.depositTokenHelp': '可选代币，会在同一笔交易中、方法运行前发送到合约中。留空即可在不存入代币的情况下调用方法。',
    'execute.depositAmount': '存入数量',
    'execute.depositHint': '在同一笔交易中、调用前发送到合约 #{contract}。只能存入 {chain} 上的代币。',
    'execute.balanceAvailable': '可用 {amount} {tick}',
    'execute.removeDeposit': '移除存入项',
    'execute.depositStaysIfCallFails': "如果调用失败，存入仍会完成并留在合约中。",
    'execute.depositWithCallUnavailable': "在此网络上，存入不能与合约调用一起发送：{coin} 是此处支付协议费的唯一方式，而以这种方式付费的调用只有在单独发送时才能获得全部燃料。没有签名或发送任何内容。请分两笔交易发送：移除存入项，先使用此合约的“存入”操作，然后在不存入的情况下调用该方法。",
    'execute.networkHelp': '合约运行的网络，由您调用的合约决定，无法更改。',
};

export default messages;
