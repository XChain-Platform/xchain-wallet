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
    'pending.row.awaitingNetwork': "네트워크 대기 중",
    'pending.row.seen': "대기 중",
    'pending.row.notSeen': "네트워크에서 확인되지 않음",
    'pending.row.dropped': "더 이상 네트워크에서 확인되지 않음",
    'pending.row.replaced': "대체됨",
    'pending.row.confirmed': "확인됨",
    'pending.row.failed': "실패, 전송되지 않음",
    'pending.detail.sectionLabel': "대기 중인 거래",
    'pending.detail.failedSectionLabel': "실패한 거래",
    'pending.detail.failed': "네트워크에 도달하기 전에 실패했습니다",
    'pending.detail.failedHelp': "이 지갑에서 보내기를 완료할 수 없었습니다. 아무것도 브로드캐스트되지 않아 코인이 이동하지 않았고 수수료도 지불되지 않았습니다. 다시 보낼 수 있습니다.",
    'pending.detail.dismissFailed': "내역에서 제거",
    'pending.detail.confirmedSectionLabel': "확인된 거래",
    'pending.detail.confirmed': "네트워크에서 확인됨",
    'pending.detail.confirmedHelp': "이 거래는 영구적인 네트워크 기록에 있습니다. 코인만 이동했으므로 표시할 다른 작업이 없습니다.",
    'pending.detail.confirmedNoEffect': "확인됨, 효과 없음",
    'pending.detail.confirmedNoEffectHelp': "이 거래는 영구적인 네트워크 기록에 있지만 작업을 완료하지 않았습니다. 코인 이동은 그대로 적용되었습니다.",
    'pending.detail.confirmedBlock': "블록 {block}에 포함됨",
    'pending.detail.awaitingNetwork': "브로드캐스트됨, 네트워크 대기 중",
    'pending.detail.seen': "네트워크에서 보관 중, 블록 대기 중",
    'pending.detail.notSeen': "네트워크에서 확인되지 않음",
    'pending.detail.dropped': "더 이상 네트워크에서 확인되지 않음",
    'pending.detail.replaced': "더 새로운 거래로 대체됨",
    'pending.detail.replacedElsewhere': "대체됨",
    'pending.detail.awaitingNetworkHelp': "거래가 전송되었습니다. 네트워크에서 보고하기까지 1분 정도 걸릴 수 있습니다.",
    'pending.detail.seenHelp': "네트워크에 이 거래가 있지만 영구 기록에 추가되기를 기다리고 있습니다.",
    'pending.detail.notSeenHelp': "전송된 후 네트워크에서 이 거래를 보고하지 않았으므로 도착하지 않았을 수 있습니다.",
    'pending.detail.droppedHelp': "네트워크에서 이전에 이 거래를 보고했지만 더 이상 보고하지 않으며 영구 기록에도 없습니다.",
    'pending.detail.replacedHelp': "이 지갑에서 이 거래를 더 새로운 거래로 대체했습니다. 대신 대체 거래를 확인하세요.",
    'pending.detail.replacedElsewhereHelp': "다른 거래에서 같은 코인을 사용했습니다. 이 거래는 확인되지 않습니다.",
    'pending.detail.notValidated': "대기 중이며 서비스에서 아직 검증되지 않았습니다.",
    'pending.detail.firstSeen': "네트워크에서 처음 확인된 시간: {when}",
    'pending.detail.broadcastAt': "이 지갑에서 브로드캐스트한 시간: {when}",
    'pending.detail.replacementTx': "대체 거래: {txHash}",
    'pending.detail.decodedHeading': "이 거래의 작업",
    'pending.detail.sendOutput': "{destination}에 {amount} {tick}",
    'pending.detail.memo': "메모: {memo}",
    'pending.detail.undecodable': "이 지갑은 {action} 데이터를 읽지 못합니다. 아래 필드는 네트워크에 기록된 그대로 표시됩니다.",
    'pending.detail.localRecordNote': "이 지갑 자체의 보내기 기록에서 가져왔습니다. 네트워크에서 아직 거래 데이터를 보고하지 않았습니다.",
    'pending.detail.localRecordNoteIn': "이 지갑 자체의 수신 전송 기록에서 가져왔습니다. 네트워크에서 아직 거래 데이터를 보고하지 않았습니다.",
    'pending.detail.localRecordNoteSelf': "이 지갑 자체의 전송 기록에서 가져왔습니다. 네트워크에서 아직 거래 데이터를 보고하지 않았습니다.",
    'pending.detail.noData': "이 거래에 대해 아직 보고된 작업 데이터가 없습니다.",
    'pending.amount.entry': "{amount} {tick}",
    'pending.amount.separator': ", ",
    'pending.amount.sending': "{amounts} 보내는 중",
    'pending.amount.receiving': "{amounts} 받는 중",
    'pending.amount.moving': "{amounts} 이동 중",
    'pending.amount.caveat': "대기 중이며 서비스에서 아직 검증되지 않음: {summary}",
    'pending.lockedOutcome.sentLead': "지갑이 잠긴 동안 전송되었습니다.",
    'pending.lockedOutcome.sent': "{summary}. 거래 ID {transactionId}.",
    'pending.lockedOutcome.queuedLead': "아직 전송되지 않았습니다.",
    'pending.lockedOutcome.queued': "{summary}. 지갑이 잠긴 동안 네트워크에 연결할 수 없어 서명된 보내기가 보내기 대기열에서 기다립니다.",
    'pending.lockedOutcome.failedLead': "전송되지 않았습니다.",
    'pending.lockedOutcome.failed': "{summary}. 지갑이 잠긴 동안 네트워크에서 거부했습니다. 지갑에서 아무것도 나가지 않았습니다.",
    'pending.lockedOutcome.unsent': "{summary}. 전송되기 전에 지갑이 잠겼습니다. 지갑에서 아무것도 나가지 않았습니다.",
    'pending.lockedOutcome.amountSummary': "{amount} {tick} 보내기",
    'pending.lockedOutcome.plainSummary': "내 보내기",
};

export default messages;
