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
    'screen.LargeMultiSend.balanceRetrying': '未能加载您的余额。钱包正在重试。',
    'screen.LargeMultiSend.tokensPartlyUnavailable': '部分代币未能加载，因此在此只能发送 {nativeTick} 和已显示的代币。请返回并打开批量发送以重试。',
    'screen.LargeMultiSend.tokensUnavailable': '您的代币未能加载，因此在此只能发送 {nativeTick}。请返回并打开批量发送以重试。',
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
    'screen.LargeMultiSend.stopNext.mayArrive': '该批次之后仍可能完成。请在区块浏览器中查看其交易，除非您确定这些收款人不会收到付款，否则不要再次向他们发送。',
    'screen.LargeMultiSend.stopNext.mayBePaid': '收款人可能已经收到付款。请在区块浏览器中查看该批次的交易，除非显示付款已被拒绝，否则不要再次向他们发送。',
    'screen.LargeMultiSend.stopNext.payOthers': '请在区块浏览器中查看谁已收到付款，然后仅向其他收款人付款，可使用“发送”或新列表。使用相同的列表会再次打开这项已停止的发送。',
    'screen.LargeMultiSend.stopReason.coinsSpent': '另一笔交易使用了为该批次预留的币。',
    'screen.LargeMultiSend.stopReason.delayed': '其交易已进入区块，但确认付款的服务四小时没有更新。',
    'screen.LargeMultiSend.stopReason.dropped': '即使钱包重新发送，网络仍不断丢弃其交易。',
    'screen.LargeMultiSend.stopReason.fundingMissing': '网络中已没有为该批次预留币的交易。',
    'screen.LargeMultiSend.stopReason.notSigned': '其交易未通过钱包的安全检查，因此收款人没有收到付款。',
    'screen.LargeMultiSend.stopReason.partlyRefused': '网络拒绝了其中部分付款，因此只有部分收款人收到付款。原因见技术详情。',
    'screen.LargeMultiSend.stopReason.refused': '网络拒绝了该批次，因此收款人没有收到付款。原因见技术详情。',
    'screen.LargeMultiSend.stopReason.unchecked': '网络丢弃了其交易，钱包无法确定重新发送是否安全。',
    'screen.LargeMultiSend.stopReason.unconfirmed': '其交易已进入区块，但钱包无法确认收款人是否已收到付款。',
    'screen.LargeMultiSend.stopReason.unknown': '发生了钱包无法解释的问题。',
    'screen.LargeMultiSend.stoppedMessage': '第 {batch} 批已停止。{reason}',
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
