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

    'txTimeline.transactionConfirmed': "거래가 확인되었습니다.",
    'txTimeline.transactionStatus': "거래 상태",
    'txTimeline.fullyProcessedAtBlock': "처리 완료 · 서비스가 블록 {block, number}에 도달했습니다",
    'txTimeline.confirmedAtBlock': "블록 {block, number}에서 확인됨",
    'txTimeline.mempool.seenLabel': "네트워크가 보관 중",
    'txTimeline.mempool.seenSub': "노드가 이 거래를 보관하고 있으며, 채굴자가 블록에 포함하기를 기다리는 중입니다",
    'txTimeline.mempool.awaitingNetworkSub': "전송했습니다. 아직 이 거래를 보관 중이라고 보고한 노드가 없으며, 1분 정도 걸릴 수 있습니다",
    'txTimeline.mempool.notSeenSub': "이 거래를 보관 중이라고 보고한 노드가 없습니다. 네트워크에 도달하지 못했을 수 있습니다",
    'txTimeline.mempool.failedLabel': "실패",
    'txTimeline.mempool.droppedSub': "네트워크가 이 거래를 더 이상 보고하지 않으며 확인되지 않았습니다",
    'txTimeline.mempool.replacedLabel': "대체됨",
    'txTimeline.mempool.replacedSub': "이 거래를 수수료가 더 높은 버전으로 대체했습니다",
    'txTimeline.mempool.localFailureSub': "이 보내기는 네트워크에 도달하지 못했습니다. 이 거래의 세부 정보에서 실패 사유를 확인하고, 문제를 해결한 다음 다시 시도하세요",
    'txTimeline.mempool.acceptedLabel': "수락됨",
    'txTimeline.mempool.acceptedSub': "블록이 채굴될 때 포함되었습니다",
    'txTimeline.mempool.pendingBroadcastLabel': "브로드캐스트 대기 중",
    'txTimeline.signed.label': "서명됨",
    'txTimeline.signed.approved': "승인 및 서명됨",
    'txTimeline.signed.notReached': "도달하지 못함: 보내기가 먼저 실패했습니다",
    'txTimeline.signed.waiting': "승인 및 서명을 기다리는 중",
    'txTimeline.broadcast.label': "브로드캐스트",
    'txTimeline.broadcast.neverSent': "전송되지 않음",
    'txTimeline.broadcast.notSentYet': "아직 전송되지 않음",
    'txTimeline.confirmed.label': "확인됨",
    'txTimeline.processed.label': "처리됨",
    'txTimeline.processed.noAction': "서비스에 이 거래의 작업 기록이 없습니다",
    'txTimeline.processed.catchingUp': "서비스가 아직 이 블록을 따라잡는 중입니다",
    'txTimeline.processed.searchable': "처리 완료, 검색 가능",
    'txTimeline.processed.waitingToConfirm': "처리하려면 먼저 확인되어야 합니다",
    'txTimeline.state.complete': "완료",
    'txTimeline.state.currentFailed': "현재 단계: 실패",
    'txTimeline.state.current': "현재 단계",
    'txTimeline.state.notStarted': "시작 전",

};

export default messages;
