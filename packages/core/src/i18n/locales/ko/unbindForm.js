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

    'unbindForm.title': "컨트롤러 바인딩 해제",
    'unbindForm.label': "컨트롤러 바인딩 해제",
    'unbindForm.action': "바인딩 해제",
    'unbindForm.loadingAddresses': "주소 불러오는 중…",
    'unbindForm.loadingTokens': "토큰 불러오는 중…",
    'unbindForm.noAddresses': "아직 어떤 네트워크에도 주소가 없습니다. 받기를 사용해 먼저 하나 생성하세요.",
    'unbindForm.loadFailed': "주소를 불러오지 못했습니다.",
    'unbindForm.noSource': "이 네트워크에는 서명에 사용할 주소가 없습니다. 받기를 사용해 먼저 하나 생성하세요.",
    'unbindForm.noSourceSelected': "사용할 수 있는 출발 주소가 없습니다.",
    'unbindForm.sourceInvalid': "선택한 출발 주소는 이 네트워크에서 유효하지 않습니다.",
    'unbindForm.ownerPending': "지갑이 {tick}의 현재 소유자를 확인할 때까지 기다리세요.",
    'unbindForm.classesRefreshing': "이 네트워크의 작업 클래스를 아직 새로 고치는 중입니다. 잠시 후 다시 시도하세요.",
    'unbindForm.failed': "바인딩 해제에 실패했습니다.",
    'unbindForm.networkHelp': "토큰 또는 주소와 그 컨트롤러가 있는 체인입니다. 보내는 주소와 수수료도 이 네트워크에 속합니다.",
    'unbindForm.from': "보내는 주소",
    'unbindForm.fromHelp': "이 바인딩 해제에 서명하는 소유자 주소입니다. 토큰의 바인딩을 해제하려면 토큰 소유자가 필요하며, 주소의 바인딩 해제에는 해당 주소를 사용합니다.",
    'unbindForm.choosePicker': "출발 주소 선택",
    'unbindForm.pickerLocked': "토큰의 소유자 주소가 이 바인딩 해제에 서명합니다",
    'unbindForm.fromPickerTitle': "보내는 주소",
    'unbindForm.section': "컨트롤러",
    'unbindForm.target': "바인딩 해제 대상",
    'unbindForm.targetHelp': "이 지갑이 소유한 토큰에서 컨트롤러를 제거하려면 토큰을 선택하세요. 보내는 주소에서 컨트롤러를 제거하려면 주소를 선택하세요.",
    'unbindForm.targetAddress': "주소",
    'unbindForm.token': "토큰",
    'unbindForm.tokenHelp': "컨트롤러를 제거할, 이 지갑이 소유한 토큰입니다.",
    'unbindForm.selectToken': "토큰 선택",
    'unbindForm.tokenRequired': "컨트롤러를 제거할 토큰을 선택하세요.",
    'unbindForm.thisAddress': "이 주소",
    'unbindForm.actionClass': "작업 클래스",
    'unbindForm.actionClassHelp': "컨트롤러를 제거할 클래스입니다. 한 번의 바인딩 해제로 클래스 하나가 제거됩니다.",
    'unbindForm.allNote': "전체 포괄 바인딩을 제거합니다. 클래스별 바인딩은 그대로 유지됩니다.",
    'unbindForm.ownershipNote': "소유권: 토큰 자체의 이전(스윕 포함)이며, 토큰 잔액의 이전은 해당하지 않습니다.",
    'unbindForm.watcherNote': "이 지갑은 다른 휴대폰에서 서명하므로, 서명되지 않은 거래만 만들어지며 여기서 서명할 수는 없습니다.",
    'unbindForm.memo': "메모",
    'unbindForm.none': "없음",
    'unbindForm.summaryToken': "{tick}의 컨트롤러 바인딩 해제({actionClass})",
    'unbindForm.summaryAddress': "주소 컨트롤러 바인딩 해제({actionClass})",
    'unbindForm.doneTitle': "바인딩 해제를 브로드캐스트했습니다.",
    'unbindForm.doneMessage': "네트워크가 곧 컨트롤러를 제거합니다.",
    'unbindForm.transactionId': "거래 ID",
    'unbindForm.noTokensTitle': "소유한 토큰 없음",
    'unbindForm.noTokensBody': "이 네트워크에서 이 지갑이 소유한 토큰이 여기에 표시됩니다.",
    'unbindForm.networkFee': "네트워크 수수료: {amount} {coin}",

};

export default messages;
