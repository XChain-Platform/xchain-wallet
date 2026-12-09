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
    'unbindForm.title': '解绑控制器',
    'unbindForm.label': '解绑控制器',
    'unbindForm.action': '解绑',
    'unbindForm.loadingAddresses': '正在加载地址…',
    'unbindForm.loadingTokens': '正在加载代币…',
    'unbindForm.noAddresses': '所有网络均暂无地址。请先使用“接收”生成一个地址。',
    'unbindForm.loadFailed': '加载地址失败。',
    'unbindForm.noSource': '该网络上没有可用于签名的地址。请先使用“接收”生成一个地址。',
    'unbindForm.noSourceSelected': '没有可用的源地址。',
    'unbindForm.sourceInvalid': '所选源地址对此网络无效。',
    'unbindForm.ownerPending': '等待钱包验证{tick}的当前所有者。',
    'unbindForm.classesRefreshing': '此网络的操作类别仍在刷新。请稍后重试。',
    'unbindForm.failed': '解绑失败。',
    'unbindForm.networkHelp': '代币或地址及其控制器所在的链。来源地址和费用均在此网络上。',
    'unbindForm.from': '来源',
    'unbindForm.fromHelp': '签署此解绑操作的所有者地址。解绑代币需要代币所有者；解绑地址则使用该地址。',
    'unbindForm.choosePicker': '选择源地址',
    'unbindForm.pickerLocked': '代币所有者地址签署此解绑操作',
    'unbindForm.fromPickerTitle': '来源地址',
    'unbindForm.section': '控制器',
    'unbindForm.target': '解绑什么',
    'unbindForm.targetHelp': '选择“代币”可移除此钱包所拥有代币的控制器。选择“地址”可移除来源地址的控制器。',
    'unbindForm.targetAddress': '地址',
    'unbindForm.token': '代币',
    'unbindForm.tokenHelp': '选择此钱包拥有且要移除控制器的代币。',
    'unbindForm.selectToken': '选择一个代币',
    'unbindForm.tokenRequired': '选择要移除控制器的代币。',
    'unbindForm.thisAddress': '这个地址',
    'unbindForm.actionClass': '操作类别',
    'unbindForm.actionClassHelp': '要移除控制器的类别。每次解绑移除一个类别。',
    'unbindForm.allNote': '移除涵盖所有类别的绑定。特定类别的绑定保持不变。',
    'unbindForm.ownershipNote': '所有权：指代币本身的转移（包括归集），不包括代币余额的转移。',
    'unbindForm.watcherNote': '此钱包由另一部手机签名，因此这里只会创建未签名交易，无法在此签名。',
    'unbindForm.memo': '备忘录',
    'unbindForm.none': '无',
    'unbindForm.summaryToken': '解绑{tick}的控制器（{actionClass}）',
    'unbindForm.summaryAddress': '解绑地址的控制器（{actionClass}）',
    'unbindForm.doneTitle': '解绑交易已广播。',
    'unbindForm.doneMessage': '网络将很快移除控制器。',
    'unbindForm.transactionId': '交易 ID',
    'unbindForm.noTokensTitle': '没有自有代币',
    'unbindForm.noTokensBody': '该钱包在该网络上拥有的代币出现在此处。',
    'unbindForm.networkFee': '网络费用：{amount} {coin}',
};

export default messages;

