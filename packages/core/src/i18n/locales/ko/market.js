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
    'market.reversePair': "{pair}(으)로 페어 반전",
    'market.reverseTitle': "{pair}(으)로 반전",
    'market.stats.high24h': "24시간 최고가",
    'market.stats.low24h': "24시간 최저가",
    'market.stats.volume24h': "24시간 거래량",
    'market.notFound.title': "시장을 찾을 수 없음",
    'market.notFound.body': "시장이 종료되었거나 아직 색인되지 않았을 수 있습니다.",
    'market.summary': "시장 요약",
    'market.refreshPrices': "가격 새로 고침",
    'market.stalePrice': "최근 거래가 24시간보다 오래되었습니다. 주문하기 전에 가격을 확인하세요.",
    'market.loading': "시장 불러오는 중",
    'market.panels': "시장 패널",
    'market.change24hLabel': "24시간 변동. {change}",
    'market.loadFailed': "{list}을(를) 불러올 수 없습니다.",
    'market.removeFromWatchlist': "관심 목록에서 제거",
    'market.addToWatchlist': "관심 목록에 추가",
    'market.rangeChangeLabel': "{range} 변동: {change}",
    'market.change24hShort': "24시간 {change}",
    'market.priceChartLabel': "{pair} 가격 차트",
    'market.priceLabel': "{pair} 가격",
    'market.myOrders': "내 주문",
    'market.filter.label': "시장 필터",
    'market.filter.searchBook': "가격 또는 수량으로 호가창 검색",
    'market.filter.searchTrades': "가격, 금액 또는 거래로 체결 내역 검색",
    'market.filter.searchOrders': "가격, 금액 또는 거래로 내 주문 검색",
    'market.filter.orderStatus': "주문 상태",
    'market.filter.allOrders': "모든 주문",
    'market.filter.noMatches': "검색과 일치하는 행이 없습니다.",
    'market.filter.noOrders': "아직 이 시장에 주문이 없습니다.",
    'market.openOnExplorer': "탐색기에서 이 시장 열기",
    'market.listRegion': "시장",
    'market.resizeList': "시장 목록 크기 조절",
    'market.resizeListHint': "드래그하여 시장 목록의 크기를 조절하거나 엔터 키를 눌러 초기화하세요.",
    'market.trade.title': "{pair} 거래",
    'market.trade.loadFailed': "{list}을(를) 불러올 수 없습니다.",
    'market.trade.orThe': " 또는 ",
    'market.trade.buying': "구매",
    'market.trade.selling': "판매",
    'market.trade.payAsset': "지불 자산",
    'market.trade.getAsset': "받을 자산",
    'market.trade.placeOrder': "주문하기",
    'market.trade.pillBuy': "구매",
    'market.trade.pillSell': "판매",
    'market.trade.summarySwapBuy': "최대 {value}에 {amount} 구매",
    'market.trade.summarySwapSell': "{value}에 최대 {amount} 판매",
    'market.trade.summaryLimitBuy': "개당 최대 {price}, 총 최대 {value}에 {amount} 구매",
    'market.trade.summaryLimitSell': "개당 {price} 이상, {value}에 최대 {amount} 판매",
    'market.trade.summaryMarketBuy': "현재 최저 매도가로 약 {value}에 {amount} 구매",
    'market.trade.summaryMarketSell': "현재 최고 매수가로 약 {value}에 {amount} 판매",
    'market.trade.bestAskFillsNow': "최저 매도가, 즉시 체결",
    'market.trade.bestBidFillsNow': "최고 매수가, 즉시 체결",
    'market.trade.youPay': "지불 금액",
    'market.trade.flipToSell': "판매로 전환",
    'market.trade.flipToBuy': "구매로 전환",
    'market.trade.balance': "잔액 {amount}",
    'market.trade.priceEach': "개당 {price}",
};

export default messages;
