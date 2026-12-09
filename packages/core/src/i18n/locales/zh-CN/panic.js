// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { addEnglish } from '../../store.js';
const messages = {
    'panic.send.title': '紧急模式已开启。无法签署此次发送。',
    'panic.send.detail': '签名还将冻结 {remaining}。您可以填写表单，但批准操作会被拒绝。要立即发送，请在“设置”>“安全”中关闭紧急模式。',
    'panic.rejectOnly.detail': '剩余 {remaining}。在钱包中关闭紧急模式前，这里无法签名或发送任何内容。选择“{reject}”可关闭此请求。',
    'panic.rejectOnly.detailBack': '剩余 {remaining}。在钱包中关闭紧急模式前，这里无法签名或发送任何内容。请返回以离开此屏幕。',
    'panic.frozen.title': '紧急模式已开启。签名已冻结。',
    'panic.sign.detail': '剩余 {remaining}。在“设置”>“安全”中关闭紧急模式前，批准操作会被拒绝。',
    'panic.home.detail': '接下来的 {remaining} 内无法发送或签名。余额和历史记录仍可使用。请在“设置”>“安全”中关闭紧急模式。',
    'panic.refusal': '紧急模式已开启，因此未发送任何内容。签名还将冻结 {remaining}。请在“设置”>“安全”中关闭紧急模式以继续。',
};
addEnglish(messages);
export default messages;
