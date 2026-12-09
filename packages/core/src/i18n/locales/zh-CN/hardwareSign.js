// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../store.js';

const messages = {
    'hardwareSign.title': '在 {vendor} 上签名',
    'hardwareSign.backToConfirm': '返回确认页',
    'hardwareSign.heading': '在您的 {vendor} 上确认',
    'hardwareSign.checkSend': '核对设备屏幕上的金额和地址',
    'hardwareSign.checkMessage': '核对设备屏幕上的消息',
    'hardwareSign.ledgerRegtestPrefix': '您的 Ledger 显示的此地址以 tb1 开头。',
    'hardwareSign.statusLabel': '签名进度',
    'hardwareSign.step.device': '设备',
    'hardwareSign.failed.unplugged': '您的 {vendor} 未连接。请插入设备并解锁。',
    'hardwareSign.failed.rejected': '您在 {vendor} 上拒绝了签名。没有签署任何内容。',
    'hardwareSign.failed.timeout': '您的 {vendor} 未及时响应。没有签署任何内容。',
    'hardwareSign.failed.other': '您的 {vendor} 无法签名。没有签署任何内容。',
    'hardwareSign.failed.wrongApp': '请在 Ledger 上打开 {app} 应用，然后重试。',
    'hardwareSign.failed.wrongAppAny': '请在 Ledger 上打开此网络对应的应用，然后重试。',
    'hardwareSign.notConnected': '您的 {vendor} 尚未连接。请插入设备并解锁，然后选择“批准”进行连接。',
};

addEnglish(messages);
export default messages;
