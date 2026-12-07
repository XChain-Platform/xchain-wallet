// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later
import { addEnglish } from '../../store.js';
const messages = {
    'parallelComposer.title': '操作队列',
    'parallelComposer.summary': '{actions, plural, one {# 项操作} other {# 项操作}}，涉及 {networks, plural, one {# 个网络} other {# 个网络}}',
    'parallelComposer.noRollback': '不同网络上的操作不会作为一个整体结算；只有单笔兑换会同时完成。',
    'parallelComposer.confirmNotice': '队列中的每项操作都会单独签名和广播：如果后续操作失败，已经发送的操作仍然有效。',
    'parallelComposer.statusPrefix': '状态',
    'parallelComposer.rowStatusPrefix': '第 {row} 行状态',
    'parallelComposer.rowEmpty': '尚无操作',
    'parallelComposer.fileLabel': '文件内容',
    'parallelComposer.fileHelp': '选择此 FILE 操作要发布其字节内容的文件。',
    'parallelComposer.fileHint': '检查或签名前必须选择非空文件。',
    'parallelComposer.fileLoading': '正在加载 {name}…',
    'parallelComposer.fileSelected': '已选择：{name}',
    'parallelComposer.fileFallbackName': '文件',
    'parallelComposer.fileRequired': '请选择要发布的非空文件。',
    'parallelComposer.fileEmpty': '所选文件为空。请选择非空文件。',
    'parallelComposer.fileUnreadable': '钱包无法读取所选文件。请重新选择或使用其他文件。',
    'parallelComposer.fileReading': '请等待所选文件加载完成。',
};
addEnglish(messages);
export default messages;
