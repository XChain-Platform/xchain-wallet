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
    'verifySignature.title': '验证签名',
    'verifySignature.valid': '有效签名。签名与此消息和地址相符。',
    'verifySignature.invalid': '签名无效。签名与此消息和地址不匹配。',
    'verifySignature.malformed': '签名格式错误。请输入 BASE64 编码的签名。',
    'verifySignature.address': '地址',
    'verifySignature.addressPlaceholder': '产生签名的地址',
    'verifySignature.networkHelp': '签名地址所属的网络。使用该网络的消息规则检查签名。',
    'verifySignature.message': '消息',
    'verifySignature.messagePlaceholder': '签署的确切文本',
    'verifySignature.signature': '签名',
    'verifySignature.signaturePlaceholder': 'BASE64 签名数据块',
    'verifySignature.addressHelp': '生成签名的地址。',
    'verifySignature.messageHelp': '签名时使用的原始文本，必须逐字一致。',
    'verifySignature.signatureHelp': '发送者与您共享的 BASE64 签名。',
    'verifySignature.verifying': '正在验证…',
};

export default messages;

