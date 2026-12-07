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
    'screen.NativeFeeToggle.paymentChoice': '켜면 프로토콜 수수료에 해당하는 {ticker} 금액을 온체인 출력으로 보내고, 끄면 XCHAIN 잔액에서 수수료를 차감합니다. {hint}',

    'screen.NetworkStatusIndicator.unreachable': '연결할 수 없음',
    'screen.NetworkStatusIndicator.someServicesUnavailable': '일부 서비스를 사용할 수 없음',
    'screen.NetworkStatusIndicator.servicesUnavailable': '{services} 사용 불가',
    'screen.NetworkStatusIndicator.networkConnected': '네트워크 연결됨',
    'screen.NetworkStatusIndicator.networkDegraded': '네트워크 상태 저하',
    'screen.NetworkStatusIndicator.networkOffline': '네트워크 오프라인',
    'screen.NetworkStatusIndicator.checkingNetwork': '네트워크 확인 중',
    'screen.NetworkStatusIndicator.affectedNetworks': '{label}: {networks}',
    'screen.NetworkStatusIndicator.noSelectedNetworkReachable': '{label}: 선택한 네트워크에 연결할 수 없음',
    'screen.NetworkStatusIndicator.triggerLabel': '{networkName}. {explanation}',

    'screen.OpenOrdersPanel.loadOpenOrders': '내 미결 주문 불러오기',
    'screen.OpenOrdersPanel.changeAutoPay': '이 주문의 자동 결제 변경하기',
    'screen.OpenOrdersPanel.loadOrders': '내 주문 불러오기',
    'screen.OpenOrdersPanel.yourOrders': '내 주문',
    'screen.OpenOrdersPanel.getAddressesMalformed': '체인별 주소 가져오기: 잘못된 응답',
    'screen.OpenOrdersPanel.getMarketOrdersMalformed': '시장 주문 가져오기: 잘못된 응답',

    'screen.PlaceOrderPanel.defaultWindow': '기본 기간',
    'screen.PlaceOrderPanel.priceAndSizeTotal': '가격과 수량의 총액',
    'screen.PlaceOrderPanel.placeOrderFailed': '이 주문을 등록하지 못했습니다. 문제가 발생했습니다. 다시 시도하세요.',
    'screen.PlaceOrderPanel.placeThisOrder': '이 주문 등록하기',
    'screen.PlaceOrderPanel.priceAndSizeRequired': '가격과 수량을 입력해야 합니다.',
    'screen.PlaceOrderPanel.priceAndSizePositive': '가격과 수량은 양수여야 합니다.',
    'screen.PlaceOrderPanel.pricePrecision': '가격은 소수점 이하 최대 18자리까지 입력할 수 있습니다.',
    'screen.PlaceOrderPanel.enterPriceFirst': '먼저 가격을 입력하세요.',
    'screen.PlaceOrderPanel.shareTooSmall': '이 가격에서는 수량이 {step} {tick} 단위로 증가하며, 이 비율로 충당할 수 있는 금액보다 큽니다.',
    'screen.PlaceOrderPanel.orderCounterparty': '주문 상대방',
    'screen.PlaceOrderPanel.fillsBestAsk': '현재 최저 매도가로 체결',
    'screen.PlaceOrderPanel.fillsBestBid': '현재 최고 매수가로 체결',
    'screen.PlaceOrderPanel.waitsAsBid': '주문서에 매수 주문으로 대기',
    'screen.PlaceOrderPanel.waitsAsAsk': '주문서에 매도 주문으로 대기',
    'screen.PlaceOrderPanel.atPrice': '{price} {tick}에',

    'screen.PortfolioChart.twentyFourHours': '24시간',
    'screen.PortfolioChart.sixMonths': '6M',
    'screen.PortfolioChart.oneYear': '1Y',
    'screen.PortfolioChart.yearToDate': 'YTD',
    'screen.PortfolioChart.priceHistoryUnavailable': '가격 기록을 사용할 수 없습니다.',
    'screen.PortfolioChart.loadPriceHistory': '포트폴리오 가격 기록 불러오기',

    'screen.PreflightPanel.networkExpectsSuccess': '네트워크가 이 작업을 검사했으며 성공할 것으로 예상합니다.',
    'screen.PreflightPanel.expirationNotChecked': '네트워크는 트랜잭션이 확인될 때 이 거래의 만료 여부를 검사합니다. 여기서는 검사하지 않았습니다.',
    'screen.PreflightPanel.noBalanceCheck': '이 거래에서 제공하는 자산은 토큰 잔액에서 차감되지 않으므로 잔액 검사가 적용되지 않습니다.',
    'screen.PreflightPanel.noticeFallback': '사전 검사에서 이 작업에 대한 참고 사항을 추가했습니다.',
    'screen.PreflightPanel.willLikelyFail': '실패할 가능성이 높음',
    'screen.PreflightPanel.reviewWarnings': '경고 검토',
    'screen.PreflightPanel.localChecksOnly': '로컬 검사만 수행됨',
    'screen.PreflightPanel.partlyChecked': '일부만 검사됨',
    'screen.PreflightPanel.looksGood': '문제없음',

    'screen.RawPsbtViewer.copyFailed': '복사 실패: 클립보드를 사용할 수 없습니다.',
    'screen.RawPsbtViewer.actionFields': '작업 필드',
};

export default messages;
