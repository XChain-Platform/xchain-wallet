// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'actionWarnings.title': '批准前请确认',
    'actionWarnings.noUndo.title': '此操作无法撤销',
    'actionWarnings.listTransfer.newOwnerOnly': '从此区块开始，只有新所有者能控制此列表。',
    'actionWarnings.listShare.title': '分享后无法撤销',
    'actionWarnings.listShare.permanent': '分享后无法取消分享。',
    'actionWarnings.tokenTransfer.newOwnerOnly': '确认后，只有新所有者能管理此代币。',
    'actionWarnings.tokenLock.permanent': '设置一旦锁定，就再也无法更改。',
    'actionWarnings.destroy.permanent': '已销毁的代币将永久作废。',
    'actionWarnings.addressLock.title': '此地址将被锁定',
    'actionWarnings.addressLock.noEarlyWake': '在恢复区块到达前，无法提前解除锁定。',
    'actionWarnings.tokenPause.title': '此操作将暂停代币',
    'actionWarnings.tokenPause.transfersRejected': '在恢复区块到达前，使用此代币的新 XChain 操作都会被拒绝。',
    'actionWarnings.sweep.everythingMoves': '所选类别中的所有内容都会被转移，包括预览中未列出的项目。',
    'actionWarnings.controllerBind.title': '合约将限制此地址',
    'actionWarnings.controllerBind.gates': '对于已绑定的类别，合约可以否决或限制此地址的操作。',
    'actionWarnings.controllerUnbind.title': '策略暂时仍然有效',
    'actionWarnings.controllerUnbind.cooldown': '控制器策略会一直生效，直到冷却期结束。',
    'actionWarnings.dispenserClose.title': '关闭需要一小时',
    'actionWarnings.dispenserClose.escrowReturns': '一小时的关闭等待期结束后，剩余托管资产会退还给所有者。',
    'actionWarnings.delegationClear.title': '您的受托人将停止投票',
    'actionWarnings.delegationClear.stops': '确认后，您的受托人将不再使用您的代币权重投票。',
    'actionWarnings.callback.recallsAll': '此操作会按召回条款，从所有持有者处召回全部代币。',
    'actionWarnings.marketCreate.title': '市场条款无法更改',
    'actionWarnings.marketCreate.oracleDuty': '您是预言机：必须结算或取消市场，否则参与者获得退款一事将记在您的记录中。',
    'actionWarnings.marketResolve.paysOut': '支持此结果的人将瓜分资金池，其他人将失去投入的资金。',
    'actionWarnings.marketCancel.refundsAll': '所有未结头寸都会获得全额退款，市场随即结束。',
    'actionWarnings.bridgeMove.noUndo': '生效后无法改向，请检查地址和链。',
    'actionWarnings.orderCancel.title': '取消后订单将关闭',
    'actionWarnings.orderCancel.closes': '托管中的资产会退还给您。',
    'actionWarnings.swapCancel.title': '取消后兑换报价将关闭',
    'actionWarnings.swapCancel.closes': '托管中的资产会退还给您。',
};

export default messages;
