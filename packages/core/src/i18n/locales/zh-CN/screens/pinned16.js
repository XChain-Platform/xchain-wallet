// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.AddressList.deleteFailed': '无法删除该地址。请重试。',
    'screen.AddressList.labelSaveFailed': '无法保存该标签。请重试。',
    'screen.AddressList.loadFailed': '无法加载此钱包的地址。请重试。',
    'screen.AddressList.recoveryPhraseKeySafe': '其密钥来自您的助记词，因此不会丢失：“添加地址”>“生成”会先重新派生索引最小的缺失地址，再派生任何新地址。',
    'screen.AddressList.switchFailed': '无法切换到该地址。请重试。',
    'screen.CallbackForm.blockPending': '回调在区块 {block} 之前不可执行。网络当前位于区块 {height}。',
    'screen.CallbackForm.incompleteConfiguration': '此代币的回调配置不完整。',
    'screen.CallbackForm.invalidSourceAddress': '所选来源地址不适用于此网络。',
    'screen.CallbackForm.partialPayoutUnverifiable': '回调付款额至少为 {payout} {ticker}，但此钱包无法读取所有持有者，因此无法确认此地址持有足够的 {ticker} 来支付该金额。',
    'screen.CallbackForm.refreshFailed': '无法刷新回调条款、区块高度和付款额。请重试。',
    'screen.DisplaySection.resetMessage': '这会恢复所有余额显示选项，并清除置顶代币、隐藏代币和已保存的列表偏好设置。此操作无法撤销。',
    'screen.DisplaySection.saveFailed': '无法保存此显示偏好设置。请重试。',
    'screen.FeesSection.saveFailed': '无法保存此费用设置。请重试。',
    'screen.HardwareFirstRun.passwordMismatch': '两次输入的密码不一致。',
    'screen.PairPartnerWallet.addRecoveryWalletFailed': '无法将助记词添加为钱包。',
    'screen.PairPartnerWallet.addWalletUnavailable': '此运行环境无法添加钱包。',
    'screen.PairPartnerWallet.codeBuildFailed': '无法创建此钱包的配对码。',
    'screen.PairPartnerWallet.pairingFailed': '无法配对这两个钱包。',
    'screen.PairPartnerWallet.pairingUnavailable': '此运行环境不支持钱包配对。',
};

export default messages;
