// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'offline.empty.title': '您已离线',
    'reachability.notice.offline': '您已离线。部分信息可能不是最新的。',
    'loading.opening': '正在打开钱包',
    'loading.failure.title': '钱包不可用',
    'loading.error.body': '您的钱包数据安全且未被更改。请重试，或重启应用。',
    'routeNotFound.title': '找不到页面',
    'routeNotFound.emptyTitle': '此页面不存在',
    'routeNotFound.body': '此页面不存在或已不可用。',
    'vaultUnavailable.title': '无法打开您的钱包',
    'vaultUnavailable.locked.body': '您的钱包仍存储在此设备上，但无法读取，因为设备的安全存储会保持锁定，直到您解锁设备本身。',
    'vaultUnavailable.corrupt.body': '您的钱包仍存储在此设备上，但无法读取，因为存储的钱包文件已损坏，重试无法修复。',
    'vaultUnavailable.unavailable.body': '您的钱包仍存储在此设备上，但无法读取，因为无法访问设备的安全存储。这通常只是暂时问题。',
    'vaultUnavailable.evicted.body': '此浏览器已移除您钱包的加密数据，因此数据不再保存在浏览器中。这不是钱包自行移除的：存储空间不足、启用退出时清除或隐私设置、清理工具运行时，浏览器都可能清除网站数据；Safari 还会在七天未访问后清除数据。请安装钱包应用，或将此网站添加到主屏幕，以帮助防止再次发生。',
    'vaultUnavailable.recoverySafe': '您的助记词仍能恢复所有内容。',
    'vaultUnavailable.blockchainSafe': '您的币存储在区块链上，而不是此应用中。这里存储的内容只是一份副本，助记词可以在本设备或其他任何设备上恢复钱包。',
    'vaultUnavailable.actions.label': '恢复操作',
    'vaultUnavailable.actions.retry.title': '重试',
    'vaultUnavailable.actions.retry.description': '再次在此设备上打开钱包',
    'vaultUnavailable.actions.restore.title': '从助记词或备份恢复',
    'vaultUnavailable.actions.restore.description': '清除无法读取的数据，然后重新导入钱包',
    'vaultUnavailable.actions.reset.title': '重置此钱包',
    'vaultUnavailable.actions.reset.description': '完成重置，然后重新导入钱包',
    'vaultUnavailable.wipeWarning': '除非助记词或加密备份文件就在手边，否则不要这样做。',
    'vaultUnavailable.wipeConfirm': '输入 WIPE 以确认',
    'vaultUnavailable.removeDamagedDataRegion': '移除损坏的钱包数据',
    'vaultUnavailable.removeDamagedDataBody': '这会从此设备中移除损坏的钱包数据，以便您重新导入钱包。此操作不会更改区块链上的任何内容。没有助记词，此操作将无法撤销。',
    'vaultUnavailable.removeDamagedDataAction': '移除损坏的数据',
    'vaultUnavailable.removeDamagedDataFailed': '无法移除损坏的钱包数据。请重试，或重启应用后再试一次。',
    'vaultUnavailable.clearOldWalletRegion': '清除旧钱包的剩余数据',
    'vaultUnavailable.clearOldWalletBody': '这会清除此设备上旧钱包的剩余记录，以便您使用其助记词重新导入钱包。此操作不会更改区块链上的任何内容。如果您想先检查数据是否会恢复，请使用“重试”。',
    'vaultUnavailable.clearOldWalletAction': '清除并重新开始',
    'vaultUnavailable.clearOldWalletFailed': '无法清除旧钱包数据。请重试，或重启应用后再试一次。',
    'vaultUnavailable.incomplete.title': '此钱包的数据不完整',
    'vaultUnavailable.incomplete.body': '此设备上存储的钱包缺少一部分，因此无法打开，也无法在剩余数据上设置新钱包。重置过程半途停止会导致这种情况。',
    'vaultUnavailable.incomplete.nextStep': '重置此钱包，然后使用助记词或加密备份恢复。',
    'vaultUnavailable.incomplete.reset': '重置此钱包',
    'vaultUnavailable.incomplete.region': '清除此钱包的剩余数据',
    'vaultUnavailable.incomplete.note': '这会清除此设备上的钱包剩余数据，以便您通过助记词或加密备份恢复。此操作不会更改区块链上的任何内容。',
    'vaultUnavailable.incomplete.failed': '无法重置此钱包。请重试，或重启应用后再试一次。',
    'encoder.trackerNotReady':
        '跟踪您可用余额的服务仍在更新到最新状态；此延迟由我们这边造成，与您的钱包或地址无关。未签名或发送任何内容，也未花费任何资金。请稍等片刻后重试。',
    'encoder.trackerCatchingUp':
        '跟踪您可用余额的服务仍在更新到最新状态。此延迟由我们这边造成，与您的钱包或地址无关。请稍等片刻后重试。',
};

export default messages;
