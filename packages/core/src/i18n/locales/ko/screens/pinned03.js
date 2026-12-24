// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned03.cannotEditOutsideOwner': '목록 #{oldIndex}의 소유자 {owner} 주소가 이 지갑에 없습니다. 이 지갑에서는 목록을 편집할 수 없습니다.',
    'screen.pinned03.cannotShareOutsideOwner': '이 목록은 이 지갑에 없는 주소가 소유하므로 이 지갑에서 공유할 수 없습니다.',
    'screen.pinned03.editPublished': '편집 게시됨',
    'screen.pinned03.forkCopyHelp': '한 줄에 {itemKindState, select, list {원본 목록 인덱스} token {토큰} other {주소}} 하나를 입력하세요. 목록 #{oldIndex}을(를) 소유하지 않으므로 포크는 이 멤버로 구성된 새 목록이며 보내는 주소가 소유합니다. 목록 #{oldIndex} 자체는 변경되지 않습니다.{addressNotice, select, yes { 추가한 주소는 포크가 게시되면 새 목록을 만들 때와 마찬가지로 영구적인 공개 온체인 데이터가 됩니다.} other {}}',
    'screen.pinned03.items': '항목',
    'screen.pinned03.invalidMemoCharacters': '메모에는 | 또는 ; 문자를 포함할 수 없습니다.',
    'screen.pinned03.loading': '로드 중…',
    'screen.pinned03.notActiveNetwork': '활성 네트워크에 속하지 않습니다.',
    'screen.pinned03.notOnList': '목록 #{oldIndex}에 없으므로 제거할 수 없습니다: {items}.',
    'screen.pinned03.notSelectedNetwork': '선택한 네트워크에 속하지 않습니다.',
    'screen.pinned03.publishEdit': '편집 게시',
    'screen.pinned03.reconcileBlocked': '게시된 목록에 제출하지 않은 주소가 {count, plural, one {1개} other {#개}} 있습니다: {addresses}. 이 에어드롭은 {count, plural, one {해당 주소} other {해당 주소들}}에도 지급하므로 서명이 차단되었습니다. 새 에어드롭을 시작해 수정된 목록을 게시하거나 기존 목록에서 확인한 목록을 선택하세요.',
    'screen.pinned03.removalUnsupported': '이 목록은 현재 네트워크 규칙으로 제거할 수 없는 형식으로 해당 주소를 저장하고 있습니다. 지금 서명하면 목록은 바뀌지 않고 수수료만 지불하게 됩니다.',
    'screen.pinned03.repointInactiveWarning': '목록 #{oldIndex}은(는) 각 사용처를 수동으로 다시 지정할 때까지 참조되는 모든 곳에서 계속 활성 상태입니다. 지갑에서는 완료 여부를 확인할 수 없으므로 다음 작업과 관계없이 이 경고가 표시됩니다.',
    'screen.pinned03.repointUnknownWarning': '이 네트워크에서 목록 편집 확인이 활성화되어 있지 않으면 목록 #{oldIndex}은(는) 각 사용처를 수동으로 다시 지정할 때까지 참조되는 모든 곳에서 계속 활성 상태입니다.',
    'screen.pinned03.reviewListEdit': '목록 편집 검토',
    'screen.pinned03.reviewRemove': '제거 검토',
    'screen.pinned03.semicolonNotAllowed': '; 문자를 포함할 수 없습니다.',
    'screen.pinned03.shareOutsideOwner': '현재 소유자 {owner}은(는) 이 지갑의 주소가 아닙니다. 다른 주소가 서명한 공유는 네트워크에서 거부하므로 이 지갑에서는 목록을 공유할 수 없습니다.',
    'screen.pinned03.singleHyphenNotAllowed': '- 하나만 사용할 수 없습니다.',
    'screen.pinned03.transferOutsideOwner': '현재 소유자 {owner}은(는) 이 지갑의 주소가 아닙니다. 다른 주소가 서명한 이전은 네트워크에서 거부하므로 이 지갑에서는 목록을 이전할 수 없습니다.',
    'screen.pinned03.unionListCannotCount': '다른 목록을 결합하므로 이 지갑에서는 개수를 셀 수 없습니다.',
    'screen.pinned03.unionListUnsupported': '이 목록은 다른 목록을 결합하므로 이 지갑에서는 수신자 수를 셀 수 없습니다. 일반 주소 목록이나 토큰 목록을 선택하세요.',
    'screen.pinned03.waitingForFork': '포크 인덱싱 대기 중',
};

export default messages;
