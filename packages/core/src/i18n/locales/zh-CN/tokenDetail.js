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
    'tokenDetail.rangeChange': '{range}变化：{change}',
    'tokenDetail.tabs.label': '币种或代币视图',
    'tokenDetail.tabs.details': '详情',
    'tokenDetail.tabs.files': '文件',
    'tokenDetail.tabs.history': '历史',
    'tokenDetail.history.label': '{tick}历史',
    'tokenDetail.history.loading': '加载历史记录',
    'tokenDetail.history.emptyTitle': '还没有{tick}历史记录',
    'tokenDetail.history.emptyBody': '涉及{tick}的发送、接收和其他操作会显示在这里。',
    'tokenDetail.history.failedTitle': '历史记录不可用',
    'tokenDetail.history.failedBody': '目前无法读取。请稍后重试。',
    'tokenDetail.history.noMatchTitle': '没有匹配的历史记录',
    'tokenDetail.history.noMatchBody': '尝试使用其他名称、注释、地址或交易对手。',
    'tokenDetail.actions.label': '{tick}的操作',
    'tokenDetail.actions.send': '发送',
    'tokenDetail.actions.receive': '接收',
    'tokenDetail.actions.exchange': '交易',
    'tokenDetail.actions.priceAlert': '价格提醒',
    'tokenDetail.actions.explorerTitle': '在XChain浏览器上打开{tick}',
    'tokenDetail.actions.manage': '管理代币',
    'tokenDetail.actions.ownerHeading': '此代币由您发行',
    'tokenDetail.actions.needsNetwork': '需要网络连接。',
    'tokenDetail.actions.needsBalance': '需要持有{tick}余额。',
    'tokenDetail.actions.needsPrice': '需要当前价格。',
    'tokenDetail.actions.needsSigner': '需要可签名的钱包；此钱包由另一部手机签名。',
    'tokenDetail.actions.empty': '无法对该资产执行任何操作。',
    'tokenDetail.actions.stopWatching': '停止关注',
    'tokenDetail.actions.listSaveFailed': '无法保存此更改。再试一次。',
    'tokenDetail.actionDescriptions.stopWatching': '从关注的代币中移除{tick}',
    'tokenDetail.actionDescriptions.pin': '将{tick}固定在余额列表顶部',
    'tokenDetail.actionDescriptions.unpin': '取消将{tick}固定在余额列表顶部',
    'tokenDetail.actionDescriptions.hide': '将{tick}收起到“显示隐藏项”下',
    'tokenDetail.actionDescriptions.unhide': '再次在余额列表中显示{tick}',
    'tokenDetail.actionDescriptions.send': '将{tick}发送至地址或联系人',
    'tokenDetail.actionDescriptions.receive': '显示获取{tick}的地址',
    'tokenDetail.actionDescriptions.exchange': '在市场上交易{tick}',
    'tokenDetail.actionDescriptions.priceAlert': '当{tick}价格变动时收到提醒',
    'tokenDetail.actionDescriptions.manage': '铸造、锁定、分发{tick}等操作',
    'tokenDetail.actionDescriptions.destroy': '永久销毁您的一部分{tick}',
    'tokenDetail.actionDescriptions.sweep': '将全部余额从一个地址归集到另一个地址',
    'tokenDetail.actionDescriptions.dispenser': '通过自动售卖器按您的价格出售{tick}',
    'tokenDetail.actionDescriptions.dispenserExplorer': '查找出售{tick}的开放自动售卖器',
    'tokenDetail.actionDescriptions.airdrop': '发送{tick}到地址列表',
    'tokenDetail.actionDescriptions.swap': '一步将{tick}兑换为另一种代币',
    'tokenDetail.actionDescriptions.crossChainSwap': '将{tick}兑换为另一条链上的代币',
    'tokenDetail.actionDescriptions.bridgeMove': '将{tick}移动到另一条链',
    'tokenDetail.actionDescriptions.mint': '铸造新的{tick}供应量',
    'tokenDetail.actionDescriptions.lock': '永久锁定{tick}设置',
    'tokenDetail.actionDescriptions.description': '修改{tick}的链上描述',
    'tokenDetail.actionDescriptions.transfer': '将{tick}的所有权移交给另一个地址',
    'tokenDetail.actionDescriptions.oracle': '发布{tick}以某种货币计价的价值',
    'tokenDetail.actionDescriptions.dividend': '按份额向每位{tick}持有者付款',
    'tokenDetail.actionDescriptions.bridgeSettings': '选择{tick}可以移动到的链',
    'tokenDetail.chart.price': '价格走势图',
    'tokenDetail.chart.value': '价值图表',
    'tokenDetail.chart.balance': '余额图',
    'tokenDetail.hero.showBalance': '以{unit}显示余额',
    'tokenDetail.hero.showValue': '以{unit}显示价值',
    'tokenDetail.chart.valueOver': '{range}内的价值',
    'tokenDetail.chart.balanceOver': '{range}内的余额',
    'tokenDetail.details.supplyCap': '供应上限',
    'tokenDetail.details.lockRow': '{name}锁',
    'tokenDetail.details.state': '状态',
};

export default messages;

