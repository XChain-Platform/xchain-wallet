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
    'screen.AdvancedSection.unknownTransaction': '未知交易',
    'screen.GiveGetQuick.amountWithTicker': '{label}（{tick}）',
    'screen.GiveGetQuick.asset': '{label}：{tick}',
    'screen.GiveGetQuick.assetOnChain': '{label}：{chain}上的{tick}',
    'screen.GiveGetQuick.assetPlaceholder': '{label}：{placeholder}',
    'screen.GiveGetQuick.edit': '编辑',
    'screen.GiveGetQuick.editSummary': '{editLabel}{title}：{summary}',
    'screen.GiveGetQuick.editTitle': '{editLabel}{title}：',
    'screen.HardwareFirstRun.createWalletFailed': '无法创建钱包。请重试。',
    'screen.HardwareFirstRun.hardwareWalletUnavailable': '此应用无法在此处创建硬件钱包。',
    'screen.HardwareFirstRun.passwordHelp': '您的密码用于在此设备上解锁此应用。密钥仍保存在硬件钱包中，因此即使忘记密码，也可以重新连接硬件钱包。密码至少需要 {minLength} 个字符。',
    'screen.HardwareFirstRun.setPassword': '设置密码',
    'screen.HwFirmwareBanner.checkInstalledVersion': '签名前，请在厂商应用中检查已安装的版本。完成任何更新后，请重新连接并解锁设备。',
    'screen.HwFirmwareBanner.doNotSignLatestFirmware': '暂时不要签名。请使用厂商更新工具将固件更新到最新版本，然后重新连接并解锁设备。',
    'screen.HwFirmwareBanner.firmwareStatusUnknown': '固件状态未知',
    'screen.HwFirmwareBanner.firmwareUpdateRecommended': '建议更新固件',
    'screen.HwFirmwareBanner.installLatestFirmware': '请使用厂商更新工具将固件更新到最新版本，然后重新连接并解锁设备。',
    'screen.HwFirmwareBanner.installRecommendedVersion': '请使用厂商更新工具将固件更新到 {recommended} 或更高版本，然后重新连接并解锁设备。',
    'screen.HwFirmwareBanner.unsupportedFirmware': '不受支持的固件',
    'screen.HwFirmwareBanner.updateFirmwareBeforeSigning': '签名前请更新固件',
    'screen.HwSignBlock.connectionAdvice': '请检查设备连接，解锁设备，然后重试。',
    'screen.HwSignBlock.deviceLocked': '设备已锁定。请解锁并重试。',
    'screen.HwSignBlock.deviceNotDetected': '未检测到设备。请检查设备连接，解锁设备，然后重试。',
    'screen.HwSignBlock.deviceNotDetectedDetail': '未检测到设备。{detail}',
    'screen.HwSignBlock.openCorrectLedgerApp': '请在您的 Ledger 上打开正确的应用，然后重试。',
    'screen.HwSignBlock.openLedgerApp': '请在您的 Ledger 上打开 {app} 应用，然后重试。',
    'screen.HwSignBlock.reachDevice': '无法连接设备。',
    'screen.HwSignBlock.reachDeviceAdvice': '请检查连接，然后重试。',
    'screen.HwSignBlock.reachDeviceDetail': '无法连接设备。{detail}',
    'screen.HwSignBlock.ready': '已就绪。1. 选择下方的签名按钮。2. 在设备上核对每项详细信息。3. 只有在所有信息一致时，才在设备上批准。若要取消，请在设备上拒绝；不会签名任何内容。',
    'screen.HwSignBlock.signingCancelled': '已在设备上取消签名。未签名任何内容。请核对详细信息，准备好后再试一次。',
    'screen.HwSignBlock.trezorLocked': '设备已锁定。请在 Trezor 上输入 PIN。',
    'screen.HwSignBlock.unsupportedNetwork': '此设备无法在 {network} 上签名。请改用软件钱包中的地址。',
    'screen.HwSignBlock.unsupportedUnknownNetwork': '此设备无法在此网络上签名。请改用软件钱包中的地址。',
    'screen.LearnNote.actionBody': '在网络上批准前，请核对金额和地址，因为交易一旦广播便无法撤回。',
    'screen.LearnNote.actionNetworkBody': '在 {chainLabel} 网络上批准前，请核对金额和地址，因为交易一旦广播便无法撤回。',
    'screen.LearnNote.dismissLearnNote': '关闭学习提示',
    'screen.LearnNote.learnMore': '了解更多',
    'screen.LearnNote.messageBody': '只对您理解的文本签名，因为生成的签名会证明您已批准，但不会转移币或支付费用。',
    'screen.LearnNote.psbtBody': '批准前，请检查每个输入和输出，因为这笔交易由另一个应用构建，而不是您的钱包。',
    'screen.MarketLifecycleTimeline.edited': '已编辑',
    'screen.MarketLifecycleTimeline.filledMatched': '已成交 / 已匹配',
    'screen.MarketLifecycleTimeline.loadTimelineFailed': '无法加载时间线。',
    'screen.MarketLifecycleTimeline.timelineUnavailable': '时间线不可用。',
    'screen.MultipartUploadPanel.allPartsUploaded': '所有 {totalParts} 个分片均已上传。正在等待文件完成组装。',
    'screen.MultipartUploadPanel.paidTransactions': '{count} {count, plural, one {笔交易已支付} other {笔交易已支付}}',
    'screen.MultipartUploadPanel.uploadingPart': '正在上传第 {currentPart} 个分片，共 {totalParts} 个',
    'screen.MultipartUploadPanel.waitingForFileAssembly': '正在等待文件组装',
};

export default messages;
