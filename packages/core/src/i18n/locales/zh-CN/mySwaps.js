// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { addEnglish } from '../../store.js';
const messages = {
    'mySwaps.row.open': '打开兑换 #{index}：付出 {give}，获得 {get}，{status}',
    'mySwaps.row.index': '#{index}',
    'mySwaps.row.title': '兑换 {amount}',
    'mySwaps.row.for': '换取 {amount}',
    'mySwaps.ring.filled': '已成交 {percent}%',
    'mySwaps.detail.swapping': '正在兑换',
    'mySwaps.detail.matches': '匹配记录',
    'mySwaps.detail.placed': '已下单',
    'mySwaps.actions.label': '兑换操作',
    'mySwaps.actions.edit': '编辑兑换',
    'mySwaps.actions.editDetail': '更改到期时间或允许列表和阻止列表',
    'mySwaps.actions.explorerDetail': '此兑换的交易',
    'mySwaps.actions.copyFailed': '复制失败：剪贴板不可用',
    'mySwaps.actions.cancel': '取消兑换',
    'mySwaps.actions.cancelDetail': '退回仍在托管中的 {amount}',
    'mySwaps.status.settled': '已结算',
    'mySwaps.status.closed': '已关闭',
    'mySwaps.status.cancelling': '正在关闭',
    'mySwaps.status.expired': '已过期',
    'mySwaps.status.invalid': '无效',
    'mySwaps.detail.title': '兑换详情',
    'mySwaps.detail.loading': '正在加载兑换',
    'mySwaps.detail.notFoundTitle': '未找到兑换',
    'mySwaps.detail.notFoundBody': '该兑换可能尚未建立索引。请返回并稍后再次打开。',
    'mySwaps.detail.copyTransaction': '复制交易 ID',
    'mySwaps.detail.listIndex': '列表 #{index}',
};
addEnglish(messages);
export default messages;
