// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const messages = {
    'screen.TokenPicker.selectAsset': '选择{asset}{chain}',
    'screen.TokenPicker.onChain': ' （位于{chain}）',
    'screen.TokenPicker.loadBalancesFailed': '无法加载余额。',
    'screen.TokenPicker.filter': '筛选币和代币',
    'screen.TokenPicker.noTokensTitle': '没有可选择的代币',
    'screen.TokenPicker.incompleteBalanceTitle': '余额数据不完整',
    'screen.TokenPicker.noMatchesTitle': '没有匹配的余额',
    'screen.TokenPicker.noReceiveBalancesTitle': '尚无可用于接收的余额',
    'screen.TokenPicker.noNetworkBalancesTitle': '此网络上没有余额',
    'screen.TokenPicker.explicitEmptyBody': '此表单可使用的代币会显示在这里。',
    'screen.TokenPicker.incompleteBalanceBody': '无法读取部分代币余额，因此此列表可能不完整。',
    'screen.TokenPicker.noMatchesBody': '没有余额与“{query}”匹配。',
    'screen.TokenPicker.receiveEmptyBody': '选择一个网络，以显示该网络的新接收地址。',
    'screen.TokenPicker.sendEmptyBody': '收到资金后，可发送的币和代币余额会显示在这里。',
    'screen.TokenPicker.networkEmptyBody': '此钱包收到资金后，该网络上的余额会显示在这里。',
    'screen.TokenPicker.heldElsewhereFrom': '此钱包中的另一个地址持有{tokens}。请在“发送方”中选择该地址。',
    'screen.TokenPicker.heldElsewhereActive': '此钱包中的另一个地址持有{tokens}。请将该地址设为当前地址，以便在此使用。',
    'screen.TokenPicker.onPlatform': '平台上',
    'screen.TokenPicker.searchingPlatform': '正在搜索平台',

    'screen.TradeOwnerActionForm.editLower': '编辑',
    'screen.TradeOwnerActionForm.actionTitle': '{action}{noun}',
    'screen.TradeOwnerActionForm.queuedAction': '已将{noun}{action}排入队列',
    'screen.TradeOwnerActionForm.unsignedAction': '未签名的{noun}{action}',
    'screen.TradeOwnerActionForm.actionResult': '{noun}{action}结果',
    'screen.TradeOwnerActionForm.cancelBroadcast': '取消操作已广播',
    'screen.TradeOwnerActionForm.editBroadcast': '编辑操作已广播',
    'screen.TradeOwnerActionForm.viewOnExplorer': '在区块浏览器中查看 ↗',
    'screen.TradeOwnerActionForm.watcherModeBody': '观察模式：此操作会为离线签名端准备交易。请在那里签名，然后将已签名交易带到能够广播该交易的钱包中。',
    'screen.TradeOwnerActionForm.ownerOnly': '只有创建此{noun}的地址才能更改它。',
    'screen.TradeOwnerActionForm.changesTitle': '{noun}更改',
    'screen.TradeOwnerActionForm.noChanges': '没有更改',
    'screen.TradeOwnerActionForm.changeCount': '{count}项{unit}',
    'screen.TradeOwnerActionForm.change': '更改',
    'screen.TradeOwnerActionForm.changes': '更改',
    'screen.TradeOwnerActionForm.give': '付出',
    'screen.TradeOwnerActionForm.get': '获得',
    'screen.TradeOwnerActionForm.keepAllowList': '保留当前允许列表',
    'screen.TradeOwnerActionForm.keepBlockList': '保留当前阻止列表',

    'screen.VerifySignatureForm.verifyFailed': '无法验证此签名。请检查网络、地址、消息和签名。',
    'screen.VerifySignatureForm.signerAddressRequired': '请输入签名者地址。',
    'screen.VerifySignatureForm.messageRequired': '请输入原始消息。',
    'screen.VerifySignatureForm.signatureRequired': '请输入签名。',

    'screen.ViewPrivateKey.noExportableKeyError': '此地址没有可导出的私钥。',
    'screen.ViewPrivateKey.loadKeyFailed': '无法确认密码或加载此私钥。',
    'screen.ViewPrivateKey.hardwareTitle': '私钥位于您的硬件设备上',
    'screen.ViewPrivateKey.hardwareBody': '此地址的私钥存放在您的 {device} 上。钱包从不接触或存储它。',
    'screen.ViewPrivateKey.hardwareRecoveryBody': '要恢复此密钥，请使用 {device} 自带的恢复工具（助记词、恢复卡或厂商恢复应用）。',
    'screen.ViewPrivateKey.watchOnlyTitle': '此地址没有私钥',
    'screen.ViewPrivateKey.watchOnlyBody': '这是一个仅观察地址。钱包只会监视它；此处未存储私钥，也无法用它签名。',
    'screen.ViewPrivateKey.beforeContinue': '继续之前',
    'screen.ViewPrivateKey.understandAction': '我已了解',
    'screen.ViewPrivateKey.qrCodeAlt': '私钥 QR 码',
    'screen.ViewPrivateKey.addressHelp': '此密钥控制的地址。任何持有此密钥的人都可以花费此地址中的资产。',
    'screen.ViewPrivateKey.copyPrivateKey': '复制私钥',
    'screen.ViewPrivateKey.clipboardNoExpiry': '复制到剪贴板的敏感内容会一直保留，直到被替换。',
    'screen.ViewPrivateKey.clipboardExpiry': '复制到剪贴板的敏感内容会在 {seconds} 秒后过期。',
    'screen.ViewPrivateKey.passwordHelp': '用于在此设备上解锁此钱包的密码。只有确认密码后才会显示私钥。',

    'screen.ViewRecoveryPhrase.noRecoveryPhraseError': '此钱包仅从私钥导入，没有可显示的助记词。',
    'screen.ViewRecoveryPhrase.revealFailed': '无法显示助记词。请重试。',

    'screen.WalletDetails.exitDemoFailed': '无法退出演示模式。',
    'screen.WalletDetails.walletListUnavailable': '此运行环境不提供 messaging.listWallets。',
    'screen.WalletDetails.walletNotFound': '找不到钱包。',
    'screen.WalletDetails.freewalletLegacy': 'FreeWallet（Counterwallet 旧版）',
    'screen.WalletDetails.showRecoveryPhrase': '显示助记词',
    'screen.WalletDetails.passphraseDisabled': '已禁用',
    'screen.WalletDetails.passphraseStored': '已存储',
    'screen.WalletDetails.passphraseNeeded': '需要输入一次额外密码。请锁定钱包；解锁屏幕会要求输入。',
    'screen.WalletDetails.autoWipeImminent': '即将自动清除',
    'screen.WalletDetails.autoWipeHoursMinutes': '{hours}小时{minutes}分钟后自动清除',
    'screen.WalletDetails.autoWipeHours': '{hours}小时后自动清除',
    'screen.WalletDetails.autoWipeMinutes': '{minutes}分钟后自动清除',
    'screen.WalletDetails.autoWipeUnderMinute': '不到一分钟后自动清除',

    'screen.WalletPicker.switchFailed': '无法切换钱包。请重试。',
};

export default messages;
