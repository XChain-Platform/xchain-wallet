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
    'projectRoster.listSection': "공식 토큰",
    'projectRoster.detailsSection': "목록 세부정보",
    'projectRoster.tokenCount': "{count, plural, one {토큰 #개} other {토큰 #개}}",
    'projectRoster.noTokensSummary': "아직 없음",
    'projectRoster.listName': "목록 이름",
    'projectRoster.listNameHelp': "지갑과 탐색기에서 {tick} 프로젝트 토큰과 함께 표시됩니다. 예: \"{tick} 게임 아이템\". 목록과 함께 체인에 저장됩니다.",
    'projectRoster.descriptionHelp': "이 토큰의 용도와 프로젝트에 속하는 방식을 설명하는 짧은 메모입니다. 목록과 함께 체인에 저장됩니다.",
    'projectRoster.byteCount': "{used} / {max}",
    'projectRoster.metaUnsupported': "이 네트워크는 아직 목록 이름이나 설명을 받지 않으므로 토큰만 포함하여 목록을 저장합니다.",
    'projectRoster.tokensHelp': "{tick} 목록의 토큰은 탐색기와 지갑에 \"공식\" 배지가 표시됩니다. 한 줄에 토큰 하나씩 입력하거나 토큰 선택기에서 추가하세요.",
    'projectRoster.addToken': "토큰 추가",
    'projectRoster.pickerTitle': "토큰 추가",
    'projectRoster.loadingList': "현재 프로젝트 토큰 목록 불러오는 중…",
    'projectRoster.notOwnerRepublish': "이 주소는 현재 목록을 소유하지 않으므로 저장하면 목록을 다시 게시하고 {tick}에 연결합니다.",
    'projectRoster.truncated': "이 목록에는 토큰 {total}개가 있고 지갑에서 {loaded}개를 불러왔으므로 여기서 토큰을 변경할 수 없습니다. 이름과 설명은 변경할 수 있습니다.",
    'projectRoster.duplicate': "{tick}은(는) 이미 목록에 있습니다.",
    'projectRoster.otherNetwork': "{network}에서 토큰을 선택하세요. 프로젝트 목록은 자체 네트워크의 토큰만 계산합니다.",
    'projectRoster.noChange': "저장할 변경 사항이 없습니다. 토큰을 추가 또는 제거하거나 이름이나 설명을 변경하세요.",
    'projectRoster.noTokensRefusal': "목록에 토큰을 하나 이상 추가하세요.",
    'projectRoster.truncatedRefusal': "지갑에서 전체 목록을 불러오지 못했으므로 여기서 토큰을 변경할 수 없습니다.",
    'projectRoster.fixDetails': "먼저 목록 이름과 설명을 수정하세요.",
    'projectRoster.detailsLoadError': "현재 목록 이름과 설명을 불러올 수 없습니다. 잠시 후 다시 시도하세요.",
    'projectRoster.metaError.pipe': "| 문자를 포함할 수 없습니다.",
    'projectRoster.metaError.semicolon': "; 문자를 포함할 수 없습니다.",
    'projectRoster.metaError.unsafe': "제어 문자, 텍스트 방향 문자 또는 폭이 0인 문자를 포함할 수 없습니다.",
    'projectRoster.metaError.length': "너무 깁니다.",
    'projectRoster.metaError.format': "- 하나만 사용할 수 없습니다.",
    'projectRoster.create': "만들고 연결",
    'projectRoster.save': "목록 업데이트",
    'projectRoster.steps.label': "저장 작업",
    'projectRoster.steps.saveList': "목록 저장",
    'projectRoster.steps.link': "{tick}에 연결",
    'projectRoster.steps.saved': "목록 저장됨",
    'projectRoster.steps.linked': "{tick}에 연결됨",
    'projectRoster.steps.updateList': "한 거래로 목록 업데이트",
    'projectRoster.steps.updateDetails': "한 거래로 이름과 설명 업데이트",
    'projectRoster.savedTitle': "프로젝트 토큰 저장됨",
    'projectRoster.metaTransaction': "목록 세부정보 거래",
    'projectRoster.updateTransaction': "목록 업데이트 거래",
    'projectRoster.savedHint': "확인되면 탐색기와 지갑에서 {tick} 프로젝트 토큰의 새 이름과 설명이 표시됩니다.",
    'projectRoster.updatedHint': "확인되면 탐색기와 지갑에서 업데이트된 목록이 {tick} 프로젝트 토큰으로 표시됩니다.",
    'projectRoster.networkHelp': "공식 목록을 게시하는 토큰의 네트워크이며 수수료가 지불되는 곳입니다.",
};

export default messages;
