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
    'screen.NativeFeeToggle.paymentChoice': '开启后，协议费用对应的 {ticker} 金额将作为链上输出发送；关闭后，该费用将从您的 XCHAIN 余额中扣除。{hint}',

    'screen.NetworkStatusIndicator.unreachable': '无法连接',
    'screen.NetworkStatusIndicator.someServicesUnavailable': '部分服务不可用',
    'screen.NetworkStatusIndicator.servicesUnavailable': '{services} 不可用',
    'screen.NetworkStatusIndicator.networkConnected': '网络已连接',
    'screen.NetworkStatusIndicator.networkDegraded': '网络性能下降',
    'screen.NetworkStatusIndicator.networkOffline': '网络离线',
    'screen.NetworkStatusIndicator.checkingNetwork': '正在检查网络',
    'screen.NetworkStatusIndicator.affectedNetworks': '{label}：{networks}',
    'screen.NetworkStatusIndicator.noSelectedNetworkReachable': '{label}：所选网络均无法连接',
    'screen.NetworkStatusIndicator.triggerLabel': '{networkName}。{explanation}',

    'screen.OpenOrdersPanel.loadOpenOrders': '加载您的未结订单',
    'screen.OpenOrdersPanel.changeAutoPay': '更改此订单的自动付款设置',
    'screen.OpenOrdersPanel.loadOrders': '加载您的订单',
    'screen.OpenOrdersPanel.yourOrders': '您的订单',
    'screen.OpenOrdersPanel.getAddressesMalformed': '获取各链地址：响应格式错误',
    'screen.OpenOrdersPanel.getMarketOrdersMalformed': '获取市场订单：响应格式错误',

    'screen.PlaceOrderPanel.defaultWindow': '默认时间范围',
    'screen.PlaceOrderPanel.priceAndSizeTotal': '价格与数量总计',
    'screen.PlaceOrderPanel.placeOrderFailed': '未能提交此订单。出现问题，请重试。',
    'screen.PlaceOrderPanel.placeThisOrder': '提交此订单',
    'screen.PlaceOrderPanel.priceAndSizeRequired': '价格和数量为必填项。',
    'screen.PlaceOrderPanel.priceAndSizePositive': '价格和数量必须为正数。',
    'screen.PlaceOrderPanel.pricePrecision': '价格最多可有 18 位小数。',
    'screen.PlaceOrderPanel.enterPriceFirst': '请先输入价格。',
    'screen.PlaceOrderPanel.shareTooSmall': '按此价格，数量以每 {step} {tick} 为一个步长递增，该份额不足以覆盖一个步长。',
    'screen.PlaceOrderPanel.orderCounterparty': '订单交易对手',
    'screen.PlaceOrderPanel.fillsBestAsk': '立即以最低卖价成交',
    'screen.PlaceOrderPanel.fillsBestBid': '立即以最高买价成交',
    'screen.PlaceOrderPanel.waitsAsBid': '作为买单挂在订单簿中',
    'screen.PlaceOrderPanel.waitsAsAsk': '作为卖单挂在订单簿中',
    'screen.PlaceOrderPanel.atPrice': '价格为 {price} {tick}',

    'screen.PortfolioChart.twentyFourHours': '24 小时',
    'screen.PortfolioChart.sixMonths': '6 个月',
    'screen.PortfolioChart.oneYear': '1 年',
    'screen.PortfolioChart.yearToDate': '年初至今 YTD',
    'screen.PortfolioChart.priceHistoryUnavailable': '无法获取价格历史记录。',
    'screen.PortfolioChart.loadPriceHistory': '加载投资组合价格历史记录',

    'screen.PreflightPanel.networkExpectsSuccess': '网络已检查此操作，预计该操作会成功。',
    'screen.PreflightPanel.expirationNotChecked': '交易确认时，网络会检查此交易是否已过期；此处未执行该检查。',
    'screen.PreflightPanel.noBalanceCheck': '此交易交付的内容并非取自代币余额，因此不需要对其进行余额检查。',
    'screen.PreflightPanel.noticeFallback': '预检为此操作添加了一条说明。',
    'screen.PreflightPanel.willLikelyFail': '很可能失败',
    'screen.PreflightPanel.reviewWarnings': '查看警告',
    'screen.PreflightPanel.localChecksOnly': '仅本地检查',
    'screen.PreflightPanel.partlyChecked': '部分已检查',
    'screen.PreflightPanel.looksGood': '一切正常',

    'screen.RawPsbtViewer.copyFailed': '复制失败：剪贴板不可用',
    'screen.RawPsbtViewer.actionFields': '操作字段',
};

export default messages;
