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
    'screen.LargeMultiSend.availableAmount': '可用：{amount} {tick}',
    'screen.LargeMultiSend.batchNumber': '第 {batch} 批',
    'screen.LargeMultiSend.chooseCsv': '选择 CSV 文件',
    'screen.LargeMultiSend.chooseCsvHelp': '使用两列的“地址,金额”CSV 文件，每行一个接收方。',
    'screen.LargeMultiSend.confirmMessage': '是否要将 {rows} 行数据发送给 {recipients} 个接收方，预计分为 {transactions} 笔交易？',
    'screen.LargeMultiSend.confirmSend': '确认发送',
    'screen.LargeMultiSend.confirmTitle': '确认批量发送',
    'screen.LargeMultiSend.doneMessage': '所有批次均已完成。',
    'screen.LargeMultiSend.duplicateGroups': '重复项组',
    'screen.LargeMultiSend.error.load': '无法加载发送地址和余额。请重试。',
    'screen.LargeMultiSend.error.request': '无法完成此次批量发送。请重试。',
    'screen.LargeMultiSend.feeRate': '费用率',
    'screen.LargeMultiSend.feeRateHelp': '此费用率以聪/虚拟字节为单位，适用于每个批次。',
    'screen.LargeMultiSend.fileHint': '对于所选代币，请使用“地址,金额”格式；对于混合代币，请使用“地址,代币,金额”格式。',
    'screen.LargeMultiSend.fileInput': '批量发送 CSV 文件',
    'screen.LargeMultiSend.invalidRows': '无效行',
    'screen.LargeMultiSend.line': '行号',
    'screen.LargeMultiSend.mergeDuplicates': '合并重复项',
    'screen.LargeMultiSend.networkFee': '预计网络费用',
    'screen.LargeMultiSend.noStoppedReason': '钱包未收到原因。',
    'screen.LargeMultiSend.openJob': '打开任务',
    'screen.LargeMultiSend.paletteSubtitle': '分成可恢复的批次发送 CSV 列表',
    'screen.LargeMultiSend.pageCount': '第 {page} 页，共 {count} 页',
    'screen.LargeMultiSend.pages': '接收方分页',
    'screen.LargeMultiSend.previous': '上一页',
    'screen.LargeMultiSend.problem': '问题',
    'screen.LargeMultiSend.progressMessage': '正在发送第 {batch} 批，共 {count} 批。',
    'screen.LargeMultiSend.resumeMessage': '一项未完成的批量发送当前进行到第 {batch} 批，共 {count} 批。',
    'screen.LargeMultiSend.resumeTitle': '批量发送等待继续',
    'screen.LargeMultiSend.reviewTable': '此文件中的接收方',
    'screen.LargeMultiSend.reviewTitle': '核对批量发送',
    'screen.LargeMultiSend.stoppedMessage': '第 {batch} 批已停止：{reason}',
    'screen.LargeMultiSend.stoppedTitle': '批量发送已停止',
    'screen.LargeMultiSend.title': '批量发送',
    'screen.LargeMultiSend.tokenForFile': '两列文件使用的代币',
    'screen.LargeMultiSend.tokenForFileHelp': '此代币将发送到文件中的每一行。',
    'screen.LargeMultiSend.totalAgainstBalance': '合计 {total}，可用余额 {balance}',
    'screen.LargeMultiSend.transactionCount': '预计交易数',
    'screen.LargeMultiSend.uploadIntro': '选择两列文件使用的代币，然后选择或拖放 CSV 文件。',
    'screen.LargeMultiSend.validRows': '有效行',
};

export default messages;
