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
    'screen.NativeFeeToggle.paymentChoice': 'При включении эквивалент комиссии протокола в {ticker} отправляется как выход транзакции в блокчейне; при выключении комиссия списывается с вашего баланса XCHAIN. {hint}',

    'screen.NetworkStatusIndicator.unreachable': 'недоступна',
    'screen.NetworkStatusIndicator.someServicesUnavailable': 'некоторые сервисы недоступны',
    'screen.NetworkStatusIndicator.servicesUnavailable': 'Недоступные сервисы: {services}',
    'screen.NetworkStatusIndicator.networkConnected': 'Сеть подключена',
    'screen.NetworkStatusIndicator.networkDegraded': 'Сеть работает с перебоями',
    'screen.NetworkStatusIndicator.networkOffline': 'Сеть не подключена',
    'screen.NetworkStatusIndicator.checkingNetwork': 'Проверка сети',
    'screen.NetworkStatusIndicator.affectedNetworks': '{label}: {networks}',
    'screen.NetworkStatusIndicator.noSelectedNetworkReachable': '{label}: ни одна из выбранных сетей недоступна',
    'screen.NetworkStatusIndicator.triggerLabel': '{networkName}. {explanation}',

    'screen.OpenOrdersPanel.loadOpenOrders': 'загрузить ваши открытые ордера',
    'screen.OpenOrdersPanel.changeAutoPay': 'изменить автооплату для этого ордера',
    'screen.OpenOrdersPanel.loadOrders': 'загрузить ваши ордера',
    'screen.OpenOrdersPanel.yourOrders': 'ваши ордера',
    'screen.OpenOrdersPanel.getAddressesMalformed': 'Получен некорректный ответ со списком адресов сети',
    'screen.OpenOrdersPanel.getMarketOrdersMalformed': 'Получен некорректный ответ со списком рыночных ордеров',

    'screen.PlaceOrderPanel.defaultWindow': 'Окно по умолчанию',
    'screen.PlaceOrderPanel.priceAndSizeTotal': 'Итоговая сумма по цене и объёму',
    'screen.PlaceOrderPanel.placeOrderFailed': 'Не удалось разместить этот ордер. Произошла ошибка. Повторите попытку.',
    'screen.PlaceOrderPanel.placeThisOrder': 'разместить этот ордер',
    'screen.PlaceOrderPanel.priceAndSizeRequired': 'Укажите цену и объём.',
    'screen.PlaceOrderPanel.priceAndSizePositive': 'Цена и объём должны быть положительными числами.',
    'screen.PlaceOrderPanel.pricePrecision': 'Цена может содержать не более 18 десятичных знаков.',
    'screen.PlaceOrderPanel.enterPriceFirst': 'Сначала укажите цену.',
    'screen.PlaceOrderPanel.shareTooSmall': 'При этой цене количество изменяется с шагом {step} {tick}, а выбранной доли не хватает на один шаг.',
    'screen.PlaceOrderPanel.orderCounterparty': 'контрагент по ордеру',
    'screen.PlaceOrderPanel.fillsBestAsk': 'Исполняется сейчас по лучшей цене продажи',
    'screen.PlaceOrderPanel.fillsBestBid': 'Исполняется сейчас по лучшей цене покупки',
    'screen.PlaceOrderPanel.waitsAsBid': 'Ожидает исполнения в книге как ордер на покупку',
    'screen.PlaceOrderPanel.waitsAsAsk': 'Ожидает исполнения в книге как ордер на продажу',
    'screen.PlaceOrderPanel.atPrice': 'по цене {price} {tick}',

    'screen.PortfolioChart.twentyFourHours': '24 ч',
    'screen.PortfolioChart.sixMonths': '6 мес.',
    'screen.PortfolioChart.oneYear': '1 год',
    'screen.PortfolioChart.yearToDate': 'YTD',
    'screen.PortfolioChart.priceHistoryUnavailable': 'История цен недоступна.',
    'screen.PortfolioChart.loadPriceHistory': 'загрузить историю цен портфеля',

    'screen.PreflightPanel.networkExpectsSuccess': 'Сеть проверила это действие и ожидает, что оно выполнится успешно.',
    'screen.PreflightPanel.expirationNotChecked': 'Сеть проверяет срок действия этой сделки при подтверждении транзакции. Здесь он не проверялся.',
    'screen.PreflightPanel.noBalanceCheck': 'То, что отдаётся в этой сделке, не списывается с баланса токенов, поэтому проверка баланса к нему не применяется.',
    'screen.PreflightPanel.noticeFallback': 'Предварительные проверки добавили примечание об этом действии.',
    'screen.PreflightPanel.willLikelyFail': 'Скорее всего, завершится ошибкой',
    'screen.PreflightPanel.reviewWarnings': 'Проверьте предупреждения',
    'screen.PreflightPanel.localChecksOnly': 'Только локальные проверки',
    'screen.PreflightPanel.partlyChecked': 'Проверено частично',
    'screen.PreflightPanel.looksGood': 'Всё в порядке',

    'screen.RawPsbtViewer.copyFailed': 'Не удалось скопировать: буфер обмена недоступен',
    'screen.RawPsbtViewer.actionFields': 'Поля действия',
};

export default messages;
