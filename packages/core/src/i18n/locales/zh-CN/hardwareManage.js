// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { addEnglish } from '../../store.js';

const messages = {
    'hardwareManage.actionsList': '硬件钱包操作',
    'hardwareManage.setActive': '设为当前钱包',
    'hardwareManage.reconnect': '重新连接',
    'hardwareManage.reconnectLine': '插入设备并解锁后即可再次使用',
    'hardwareManage.rename': '重命名',
    'hardwareManage.renameLine': '更改此应用中显示的名称',
    'hardwareManage.accountsLine': '查看、添加和编辑其中的账户',
    'hardwareManage.unlink': '取消关联',
    'hardwareManage.unlinkLine': '从此应用中移除，资产仍然安全',
    'hardwareManage.detail.added': '已添加到此应用',
    'hardwareManage.status.unlock': '需要解锁',
    'hardwareManage.balancesTitle': '设备访问',
    'hardwareManage.balancesNote': '无需设备即可查看余额；发送时需要插入设备。',
    'hardwareManage.addNetworkTitle': '添加网络',
    'hardwareManage.addNetworkList': '可添加的网络',
    'hardwareManage.addNetworkRow': '添加 {network}',
    'hardwareManage.addNetworkLine': '从您的 {vendor} 读取其地址',
    'hardwareManage.addNetworkReading': '正在从您的 {vendor} 读取。',
    'hardwareManage.addNetworkFailed': '无法从您的 {vendor} 读取。请确认设备已插入并解锁，然后重试。',
    'hardwareManage.waitingTitle': '等待中的网络',
    'hardwareManage.waitingList': '等待打开对应应用的网络',
    'hardwareManage.waitingNoticeTitle': '账户已添加',
    'hardwareManage.waitingLine': '{nameState, select, named {{name}} other {该账户}}已添加。请在 Ledger 上依次打开下方应用以添加相应网络，也可以稍后在账户的“地址”标签页中添加。',
    'hardwareManage.unlinkTitle': '取消关联钱包',
    'hardwareManage.unlinkNoticeTitle': '资产仍然安全',
    'hardwareManage.unlinkNoticeOne': '这会从此应用中移除 {name} 及其 1 个账户。您的资产仍保存在 {vendor} 上，可随时重新连接查看。',
    'hardwareManage.unlinkNoticeMany': '这会从此应用中移除 {name} 及其 {count} 个账户。您的资产仍保存在 {vendor} 上，可随时重新连接查看。',
    'hardwareManage.unlinkFailed': '无法取消关联此钱包。请重试。',
    'hardwareManage.unlinkUnavailable': '此应用不支持取消关联。',
};

addEnglish(messages);
export default messages;
