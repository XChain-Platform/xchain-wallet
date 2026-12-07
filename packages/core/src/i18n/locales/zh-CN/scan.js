// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { addEnglish } from '../../store.js';
const messages = {
    'scan.scannerAlt': '扫描 QR 码',
    'scan.routing': '已扫描，正在跳转…',
    'scan.pasteLabel': '或粘贴到这里',
    'scan.pastePlaceholder': 'xchain:… / bitcoin:… / 地址 / 交易代码',
    'scan.classifyPaste': '使用粘贴的文本',
    'scan.error.pasteEmpty': '请先粘贴内容。',
    'scan.error.unknownXchainIntent': '不支持此 XChain 链接。请检查链接并重试。',
    'scan.error.paymentRequest': '此付款请求与受支持的网络或有效地址不匹配。请检查请求并重新扫描，或改为粘贴地址。',
    'scan.error.wif': '这是私钥。请打开“导入钱包”，选择“私钥”，然后在那里扫描。',
    'scan.error.mnemonic': '这是助记词。请打开“导入钱包”，选择“助记词”，然后在那里扫描。',
    'scan.error.xcwChunk': '已扫描多帧 QR 码的第 {n} 部分，共 {total} 部分。请打开要求此代码的屏幕，并在那里捕获所有帧。',
    'scan.error.transactionHex': '这是已签名交易。请打开“广播交易”，然后在那里扫描或粘贴。',
    'scan.error.backupPointer': '这是加密备份代码。请保存它所指向的备份文件，然后打开“导入钱包”，选择“备份”并选取该文件。',
    'scan.error.pairingCode': '这是钱包配对代码。请依次打开“设置”、“高级”、“使用另一部手机提供签名”，然后在那里扫描。',
    'scan.error.unknown': '此 QR 码包含钱包无法使用的文本。请扫描受支持的付款或交易代码，或改为粘贴到下方。',
};
addEnglish(messages);
export default messages;
