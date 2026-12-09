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

    'tokenDetail.rangeChange': "{range} 변동. {change}",
    'tokenDetail.tabs.label': "코인 또는 토큰 보기",
    'tokenDetail.tabs.details': "세부 정보",
    'tokenDetail.tabs.files': "파일",
    'tokenDetail.tabs.history': "내역",
    'tokenDetail.history.label': "{tick} 내역",
    'tokenDetail.history.loading': "내역 불러오는 중",
    'tokenDetail.history.emptyTitle': "아직 {tick} 내역이 없습니다",
    'tokenDetail.history.emptyBody': "{tick}의 보내기, 받기 및 기타 작업이 여기에 표시됩니다.",
    'tokenDetail.history.failedTitle': "내역을 사용할 수 없습니다",
    'tokenDetail.history.failedBody': "지금은 읽을 수 없습니다. 잠시 후 다시 시도하세요.",
    'tokenDetail.history.noMatchTitle': "일치하는 내역이 없습니다",
    'tokenDetail.history.noMatchBody': "다른 이름, 메모, 주소 또는 상대방으로 시도해 보세요.",
    'tokenDetail.actions.label': "{tick} 작업",
    'tokenDetail.actions.send': "보내기",
    'tokenDetail.actions.receive': "받기",
    'tokenDetail.actions.exchange': "교환",
    'tokenDetail.actions.priceAlert': "가격 알림",
    'tokenDetail.actions.explorerTitle': "XChain 탐색기에서 {tick} 열기",
    'tokenDetail.actions.manage': "토큰 관리",
    'tokenDetail.actions.ownerHeading': "내가 발행한 토큰입니다",
    'tokenDetail.actions.needsNetwork': "네트워크 연결이 필요합니다.",
    'tokenDetail.actions.needsBalance': "{tick} 잔액이 필요합니다.",
    'tokenDetail.actions.needsPrice': "현재 가격이 필요합니다.",
    'tokenDetail.actions.needsSigner': "서명할 수 있는 지갑이 필요합니다. 이 지갑은 다른 휴대폰에서 서명합니다.",
    'tokenDetail.actions.empty': "이 자산에는 사용할 수 있는 작업이 없습니다.",
    'tokenDetail.actions.stopWatching': "관찰 중지",
    'tokenDetail.actions.listSaveFailed': "이 변경 사항을 저장하지 못했습니다. 다시 시도하세요.",
    'tokenDetail.actionDescriptions.stopWatching': "관찰 중인 토큰에서 {tick} 제거",
    'tokenDetail.actionDescriptions.pin': "잔액 목록에서 {tick}을(를) 맨 위에 유지",
    'tokenDetail.actionDescriptions.unpin': "잔액 목록에서 {tick}을(를) 맨 위에 두지 않기",
    'tokenDetail.actionDescriptions.hide': "숨김 보기 아래로 {tick} 접기",
    'tokenDetail.actionDescriptions.unhide': "잔액 목록에 {tick} 다시 표시",
    'tokenDetail.actionDescriptions.send': "{tick}을(를) 주소나 연락처로 보내기",
    'tokenDetail.actionDescriptions.receive': "{tick}을(를) 받을 주소 표시",
    'tokenDetail.actionDescriptions.exchange': "시장에서 {tick} 거래",
    'tokenDetail.actionDescriptions.priceAlert': "{tick} 가격이 움직이면 알림 받기",
    'tokenDetail.actionDescriptions.manage': "{tick}의 민트, 잠금, 배포 등",
    'tokenDetail.actionDescriptions.destroy': "보유한 {tick}의 일부를 영구 소각",
    'tokenDetail.actionDescriptions.sweep': "한 주소의 모든 잔액을 다른 주소로 이동",
    'tokenDetail.actionDescriptions.dispenser': "디스펜서에서 내가 정한 가격으로 {tick} 판매",
    'tokenDetail.actionDescriptions.dispenserExplorer': "{tick}을(를) 판매하는 열려 있는 디스펜서 찾기",
    'tokenDetail.actionDescriptions.airdrop': "주소 목록에 {tick} 보내기",
    'tokenDetail.actionDescriptions.swap': "한 번에 {tick}을(를) 다른 토큰으로 교환",
    'tokenDetail.actionDescriptions.crossChainSwap': "{tick}을(를) 다른 체인의 토큰으로 교환",
    'tokenDetail.actionDescriptions.bridgeMove': "{tick}을(를) 다른 체인으로 이동",
    'tokenDetail.actionDescriptions.mint': "새 {tick} 공급량 추가",
    'tokenDetail.actionDescriptions.lock': "{tick} 설정을 영구 잠금",
    'tokenDetail.actionDescriptions.description': "{tick}의 온체인 설명 변경",
    'tokenDetail.actionDescriptions.transfer': "{tick}의 소유권을 다른 주소로 넘기기",
    'tokenDetail.actionDescriptions.oracle': "{tick}의 통화별 가치 게시",
    'tokenDetail.actionDescriptions.dividend': "모든 {tick} 보유자에게 지분에 따라 지급",
    'tokenDetail.actionDescriptions.bridgeSettings': "{tick}을(를) 이동할 수 있는 체인 선택",
    'tokenDetail.chart.price': "가격 차트",
    'tokenDetail.chart.value': "가치 차트",
    'tokenDetail.chart.balance': "잔액 차트",
    'tokenDetail.hero.showBalance': "{unit} 단위로 잔액 표시",
    'tokenDetail.hero.showValue': "{unit} 단위로 가치 표시",
    'tokenDetail.chart.valueOver': "{range} 동안의 가치",
    'tokenDetail.chart.balanceOver': "{range} 동안의 잔액",
    'tokenDetail.details.supplyCap': "공급 한도",
    'tokenDetail.details.lockRow': "{name} 잠금",
    'tokenDetail.details.state': "상태",

};

export default messages;
