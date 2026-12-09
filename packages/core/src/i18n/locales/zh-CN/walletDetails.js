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
    'walletDetails.title': '钱包详情',
    'walletDetails.name': '名称',
    'walletDetails.type': '类型',
    'walletDetails.origin': '来源',
    'walletDetails.originLabel.created': '在此钱包中生成',
    'walletDetails.originLabel.demo': '为演示模式创建',
    'walletDetails.originLabel.importedMnemonic': '从恢复短语导入',
    'walletDetails.originLabel.importedWif': '导入单个私钥',
    'walletDetails.originLabel.importedBackup': '从备份文件恢复',
    'walletDetails.originLabel.importedFreewallet': '从 FreeWallet 导入',
    'walletDetails.originLabel.connectedHardware': '硬件钱包',
    'walletDetails.originLabel.unknown': '未记录',
    'walletDetails.passphrase': '额外密码状态',
    'walletDetails.created': '已创建',
    'walletDetails.demoWallet': '演示钱包（一次性）',
    'walletDetails.id': 'ID',
    'walletDetails.upgradeRecovery': '升级恢复短语',
    'walletDetails.continueMigration': '继续迁移',
    'walletDetails.actionsList': '钱包操作',
    'walletDetails.exportBackupAction': '导出备份',
    'walletDetails.action.setActive': '切换到此钱包查看余额并发送',
    'walletDetails.action.rename': '更改钱包名称和卡片',
    'walletDetails.action.recoveryPhrase': '查看用于恢复此钱包的短语',
    'walletDetails.action.exportBackup': '保存该钱包的加密备份文件',
    'walletDetails.action.checkAddresses': '查找每条链上已使用的地址',
    'walletDetails.action.upgradeRecovery': '将此钱包迁移到标准恢复短语',
    'walletDetails.action.exitDemo': '擦除演示钱包及其一次性数据',
    'walletDetails.action.remove': '从此设备移除此钱包',
    'walletDetails.walletMode': '钱包模式',
    'walletDetails.walletMode.full': '普通',
    'walletDetails.walletMode.watcher': '在另一部手机上签名',
    'walletDetails.walletMode.signer': '另一部手机的签名者',
    'walletDetails.walletMode.fullHint': '在此设备上签署并发送交易。',
    'walletDetails.walletMode.watcherHint': '显示余额并构建未签名交易，交给另一部手机签名。此手机绝不签名。',
    'walletDetails.walletMode.signerHint': '签署另一部手机构建的交易。此手机会隐藏“发送”和“接收”，且绝不广播。',
    'walletDetails.walletMode.help': '钱包处理交易的方式：“普通”模式在此设备签名并发送；“在另一部手机上签名”模式为配对手机构建未签名交易；“另一部手机的签名端”模式只签署配对手机构建的交易。',
    'walletDetails.walletMode.final': '此钱包的模式只能选择一次。要使用其他模式，请按该模式重新设置钱包。',
    'walletDetails.remove.title': '移除钱包',
    'walletDetails.remove.notListed': '该钱包不再列出。',
};

export default messages;

