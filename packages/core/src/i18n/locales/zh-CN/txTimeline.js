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
    'txTimeline.transactionConfirmed': '交易已确认。',
    'txTimeline.transactionStatus': '交易状态',
    'txTimeline.fullyProcessedAtBlock': '已完全处理 · 服务已同步到区块 {block, number}',
    'txTimeline.confirmedAtBlock': '已在区块 {block, number} 确认',
    'txTimeline.mempool.seenLabel': '网络已接收',
    'txTimeline.mempool.seenSub': '节点已接收，正等待矿工将其打包进区块',
    'txTimeline.mempool.awaitingNetworkSub': '已发送。尚无节点报告接收，可能需要一分钟',
    'txTimeline.mempool.notSeenSub': '尚无节点报告接收此交易。交易可能未到达网络',
    'txTimeline.mempool.failedLabel': '失败',
    'txTimeline.mempool.droppedSub': '网络不再报告此交易，且交易未确认',
    'txTimeline.mempool.replacedLabel': '已替换',
    'txTimeline.mempool.replacedSub': '您已用费用更高的版本替换此交易',
    'txTimeline.mempool.localFailureSub': '此次发送未到达网络。请查看交易详情中的失败原因，解决问题后重试',
    'txTimeline.mempool.acceptedLabel': '已接受',
    'txTimeline.mempool.acceptedSub': '区块开采时已收录',
    'txTimeline.mempool.pendingBroadcastLabel': '等待广播',
    'txTimeline.signed.label': '已签名',
    'txTimeline.signed.approved': '批准并签署',
    'txTimeline.signed.notReached': '未执行到此阶段：发送已先失败',
    'txTimeline.signed.waiting': '等待您批准并签名',
    'txTimeline.broadcast.label': '广播',
    'txTimeline.broadcast.neverSent': '从未发送过',
    'txTimeline.broadcast.notSentYet': '尚未发送',
    'txTimeline.confirmed.label': '已确认',
    'txTimeline.processed.label': '已处理',
    'txTimeline.processed.noAction': '服务未记录此交易的任何操作',
    'txTimeline.processed.catchingUp': '服务仍在同步此区块',
    'txTimeline.processed.searchable': '已完全处理，可供搜索',
    'txTimeline.processed.waitingToConfirm': '等待确认后处理',
    'txTimeline.state.complete': '已完成',
    'txTimeline.state.currentFailed': '当前阶段：失败',
    'txTimeline.state.current': '当前阶段',
    'txTimeline.state.notStarted': '未开始',
};

export default messages;

