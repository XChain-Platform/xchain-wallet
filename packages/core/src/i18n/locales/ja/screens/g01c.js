// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.NativeFeeToggle.paymentChoice': 'オンにすると、プロトコル手数料に相当する{ticker}をオンチェーン出力として送信します。オフにすると、手数料をXCHAIN残高から差し引きます。{hint}',

    'screen.NetworkStatusIndicator.unreachable': '到達不能',
    'screen.NetworkStatusIndicator.someServicesUnavailable': '一部のサービスを利用できません',
    'screen.NetworkStatusIndicator.servicesUnavailable': '{services}を利用できません',
    'screen.NetworkStatusIndicator.networkConnected': 'ネットワーク接続済み',
    'screen.NetworkStatusIndicator.networkDegraded': 'ネットワークの機能が低下しています',
    'screen.NetworkStatusIndicator.networkOffline': 'ネットワークはオフラインです',
    'screen.NetworkStatusIndicator.checkingNetwork': 'ネットワークを確認中',
    'screen.NetworkStatusIndicator.affectedNetworks': '{label}: {networks}',
    'screen.NetworkStatusIndicator.noSelectedNetworkReachable': '{label}: 選択したネットワークには到達できません',
    'screen.NetworkStatusIndicator.triggerLabel': '{networkName}。{explanation}',

    'screen.OpenOrdersPanel.loadOpenOrders': '未約定の注文を読み込む',
    'screen.OpenOrdersPanel.changeAutoPay': 'この注文の自動支払いを変更する',
    'screen.OpenOrdersPanel.loadOrders': '注文を読み込む',
    'screen.OpenOrdersPanel.yourOrders': 'あなたの注文',
    'screen.OpenOrdersPanel.getAddressesMalformed': 'getAddressesByChain: 応答の形式が不正です',
    'screen.OpenOrdersPanel.getMarketOrdersMalformed': 'getMarketOrders: 応答の形式が不正です',

    'screen.PlaceOrderPanel.defaultWindow': '既定の期間',
    'screen.PlaceOrderPanel.priceAndSizeTotal': '価格と数量の合計額',
    'screen.PlaceOrderPanel.placeOrderFailed': 'この注文を出せませんでした。問題が発生しました。もう一度お試しください。',
    'screen.PlaceOrderPanel.placeThisOrder': 'この注文を出す',
    'screen.PlaceOrderPanel.priceAndSizeRequired': '価格と数量は必須です。',
    'screen.PlaceOrderPanel.priceAndSizePositive': '価格と数量には正の数を指定してください。',
    'screen.PlaceOrderPanel.pricePrecision': '価格の小数点以下は18桁までです。',
    'screen.PlaceOrderPanel.enterPriceFirst': '先に価格を入力してください。',
    'screen.PlaceOrderPanel.shareTooSmall': 'この価格では数量が{step} {tick}刻みとなり、この割合で賄える量を超えます。',
    'screen.PlaceOrderPanel.orderCounterparty': '注文の取引相手',
    'screen.PlaceOrderPanel.fillsBestAsk': '最良売り気配値ですぐに約定します',
    'screen.PlaceOrderPanel.fillsBestBid': '最良買い気配値ですぐに約定します',
    'screen.PlaceOrderPanel.waitsAsBid': '買い注文として板に残ります',
    'screen.PlaceOrderPanel.waitsAsAsk': '売り注文として板に残ります',
    'screen.PlaceOrderPanel.atPrice': '{price} {tick}で',

    'screen.PortfolioChart.twentyFourHours': '24時間',
    'screen.PortfolioChart.sixMonths': '6か月',
    'screen.PortfolioChart.oneYear': '1年',
    'screen.PortfolioChart.yearToDate': '年初来（YTD）',
    'screen.PortfolioChart.priceHistoryUnavailable': '価格履歴を利用できません。',
    'screen.PortfolioChart.loadPriceHistory': 'ポートフォリオの価格履歴を読み込む',

    'screen.PreflightPanel.networkExpectsSuccess': 'ネットワークがこのアクションを確認し、成功する見込みと判断しました。',
    'screen.PreflightPanel.expirationNotChecked': 'この取引の有効期限は、トランザクションが確定するときにネットワークが確認します。ここでは確認されていません。',
    'screen.PreflightPanel.noBalanceCheck': 'この取引で渡すものはトークン残高から引き出されないため、残高確認の対象外です。',
    'screen.PreflightPanel.noticeFallback': '事前確認により、このアクションに関する注記が追加されました。',
    'screen.PreflightPanel.willLikelyFail': '失敗する可能性が高いです',
    'screen.PreflightPanel.reviewWarnings': '警告を確認',
    'screen.PreflightPanel.localChecksOnly': 'ローカル確認のみ',
    'screen.PreflightPanel.partlyChecked': '一部のみ確認済み',
    'screen.PreflightPanel.looksGood': '問題ありません',

    'screen.RawPsbtViewer.copyFailed': 'コピー失敗: クリップボードを利用できません',
    'screen.RawPsbtViewer.actionFields': 'アクションのフィールド',
};

export default messages;
