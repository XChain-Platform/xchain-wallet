// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.PreflightPanel.partialBatchApproval': '网络接受了此交易，但未确认其中的每条命令（已确认 {accepted}/{total} 条）。其余命令未获得网络批准。',
    'screen.PreflightPanel.networkVerdictUnavailable': '未能获得网络判定，因此仅运行了本地检查。这并不代表网络批准。',
    'screen.PreflightPanel.commandUnjudged': '网络未判定此命令，因此仅有本地检查覆盖该命令。这并不代表网络批准此命令。',
    'screen.PreflightPanel.oracleFeesUnverified': '此批量操作欠有预言机使用费，预检无法确认这些费用是否已覆盖。签名前请确认下方金额。',
    'screen.issueTokenForm.initialMintExceedsSupply': '初始铸造量不能超过最大供应量。',
    'screen.issueTokenForm.maxMintAddressBelowTransaction': '每个地址的最大铸造量不能低于每笔交易的最大铸造量。',
    'screen.issueTokenForm.invalidOwnershipAddress': '所有权转移地址对当前网络无效。',
    'screen.issueTokenForm.invalidInitialMintDestination': '初始铸造量的目标地址对当前网络无效。',
    'screen.issueTokenForm.parentOwnershipUnconfirmed': '无法确认 {parent} 是此钱包拥有的代币。请检查代码和网络连接，然后重试。',
    'screen.issueTokenForm.parentNotOwned': '此钱包不拥有 {parent}。只有父代币的所有者才能创建子代币。',
    'screen.BridgeMoveForm.loadAddressesError': '无法加载您的地址。请重试。',
    'screen.BridgeMoveForm.destinationUnsupported': '此代币无法移动到所选目标网络。',
    'screen.BridgeMoveForm.sourceBalanceError': '源地址持有 {balance} {token}。跨链移动不能部分注资：请减少数量或移动其他代币。',
    'screen.BridgeMoveForm.noRequiredDestinationAddress': '此钱包中尚无所需目标网络的地址。请先使用“接收”创建地址：此跨链副本只能移回其原始网络，且执行后无法重定向释放。',
    'screen.BridgeMoveForm.noOtherNetworkAddress': '尚无其他网络的地址。请先使用“接收”创建地址：跨链转账会存入您控制的地址，且执行后无法重定向该入账。',
    'screen.BridgeMoveForm.destinationNetworkHelp': '接收代币的网络。代币将存入下方由您控制的“接收至”地址，且执行后无法重定向该入账。',
    'screen.MessagingInbox.partialLoadWarningOne': '网络服务未响应，无法从 {count} 个地址加载消息。请重试。',
    'screen.MessagingInbox.partialLoadWarningMany': '网络服务未响应，无法从 {count} 个地址加载消息。请重试。',
    'screen.MessagingInbox.searchMessages': '搜索消息',
    'screen.MessagingInbox.replyInputLabel': '回复，按回车键发送',
    'screen.MessagingInbox.decryptionFailed': '🔒 无法解密此加密消息。它可能已损坏或发送到其他密钥。',
};

export default messages;
