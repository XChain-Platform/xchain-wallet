// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { addEnglish } from '../../store.js';
const messages = {
    'migration.defaultWalletName': 'XChain 恢复钱包',
    'migration.backupRestore': '这 12 个单词是您的新助记词。请抄写在纸上并妥善保管。您可使用此助记词在其他设备上恢复新钱包。',
    'migration.encryptingWallet': 'XChain Platform 正在使用您的密码加密新钱包。在某些设备上可能需要一分钟。请保持应用打开。您的旧版钱包不会改变。',
    'migration.setupWallet': '设置新钱包',
    'migration.walletNameHelp': '此名称用于在本设备的钱包列表中标识新钱包。',
    'migration.title': '升级钱包',
    'migration.backupPageLabel': '备份新助记词',
    'migration.backupConfirmLabel': '我已抄写新助记词并妥善保存。',
    'migration.backupConfirmHelp': '确认新助记词已安全保存。接下来，您需要重新输入其中几个单词以证明已保存，然后才会创建新钱包。',
    'migration.verifyPageLabel': '验证新助记词',
    'migration.verifyNote': '请输入刚才抄写的助记词中指定位置的单词。所有单词均匹配后，才会创建新钱包。',
    'migration.wordLabel': '第 {position} 个单词',
    'migration.wordHelp': '输入刚才抄写的新助记词中的第 {position} 个单词。',
    'migration.doneNote': '新助记词已验证，钱包已保存。旧版钱包保持不变；在您检查并提交归集前，不会移动任何资产。每次归集可移动代币余额和代币所有权，并会先检查受限内容的解锁密钥是否已安全存储。',
    'migration.sendCoinsSeparately': '请单独发送原生币余额。',
    'migration.loadFailed': '部分迁移地址加载失败。',
    'migration.loading': '正在加载迁移地址…',
    'migration.noneToSweep': '没有可归集的旧版地址。',
    'migration.noLegacyAddress': '此网络上没有旧版地址。',
    'migration.legacyAddress': '旧版地址',
    'migration.newAddress': '新地址',
    'migration.swept': '已归集',
    'migration.reviewSweep': '检查归集信息',
    'migration.dismissList': '关闭列表',
    'migration.finish': '完成',
    'migration.whyUpgrade': '这会创建一个使用标准助记词和新地址的新钱包。请抄写新助记词，然后将代币从旧钱包移入新钱包。币（BTC、LTC、DOGE）只有在您自行发送时才会移动，因此请保留一些用于支付网络费用。旧钱包会原样保留在此设备上。',
    'migration.generatePhrase': '生成助记词',
    'migration.walletNameLabel': '新钱包名称',
    'migration.passwordHelp': '在此设备上加密新钱包。请使用至少 {min} 个字符。',
    'migration.confirmPasswordHelp': '再次输入相同密码以确认新钱包密码。',
};
addEnglish(messages);
export default messages;
