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
    'actionWarnings.title': "승인하기 전에",

    'actionWarnings.noUndo.title': "이 작업은 실행취소할 수 없습니다.",
    'actionWarnings.listTransfer.newOwnerOnly': "새 소유자는 이 블록부터 이 목록을 제어합니다.",
    'actionWarnings.listShare.title': "공유는 영구적입니다",
    'actionWarnings.listShare.permanent': "공유 취소가 없습니다.",
    'actionWarnings.tokenTransfer.newOwnerOnly': "확인 후에는 새 소유자만 이 토큰을 관리할 수 있습니다.",
    'actionWarnings.tokenLock.permanent': "잠긴 설정은 다시 변경할 수 없습니다.",
    'actionWarnings.destroy.permanent': "파괴된 토큰은 영원히 소각됩니다.",
    'actionWarnings.addressLock.title': "이 주소는 잠깁니다.",
    'actionWarnings.addressLock.noEarlyWake': "재개 블록 이전에는 잠금을 해제할 수 있는 것이 없습니다.",
    'actionWarnings.tokenPause.title': "그러면 토큰이 일시중지됩니다.",
    'actionWarnings.tokenPause.transfersRejected': "이 토큰을 사용한 새로운 XChain 작업은 재개 블록까지 거부됩니다.",
    'actionWarnings.sweep.everythingMoves': "선택한 카테고리의 모든 항목이 이동하며, 미리보기에 나열되지 않은 항목도 포함됩니다.",
    'actionWarnings.controllerBind.title': "컨트랙트가 이 주소의 작업을 제한합니다",
    'actionWarnings.controllerBind.gates': "바인딩된 클래스에 대한 이 주소의 작업을 거부하거나 제한할 수 있습니다.",
    'actionWarnings.controllerUnbind.title': "현재로서는 정책이 유지됩니다.",
    'actionWarnings.controllerUnbind.cooldown': "컨트롤러 정책은 휴지 기간이 끝날 때까지 계속 적용됩니다.",
    'actionWarnings.dispenserClose.title': "닫는 데 1시간이 걸립니다",
    'actionWarnings.dispenserClose.escrowReturns': "1시간의 종료 대기 시간이 지나면 판매되지 않은 토큰이 소유자에게 반환됩니다.",
    'actionWarnings.delegationClear.title': "내 대리인의 투표가 중단됩니다",
    'actionWarnings.delegationClear.stops': "이것이 확인되면 대리인은 더 이상 토큰 가중치로 투표하지 않습니다.",
    'actionWarnings.callback.recallsAll': "이는 콜백 조건에 따라 모든 보유자의 모든 단위를 회수합니다.",
    'actionWarnings.marketCreate.title': "시장 조건은 최종적입니다",
    'actionWarnings.marketCreate.oracleDuty': "사용자가 오라클입니다. 결과를 확정하거나 취소해야 하며, 그렇지 않으면 참가자 환불이 사용자 기록에 남습니다.",
    'actionWarnings.marketResolve.paysOut': "이 결과에 베팅한 참가자들이 판돈을 나누며, 나머지 참가자는 베팅 금액을 잃습니다.",
    'actionWarnings.marketCancel.refundsAll': "모든 오픈 포지션은 전액 환불되고 시장은 종료됩니다.",
    'actionWarnings.bridgeMove.noUndo': "한번 적용되면 리디렉션이 불가능하니 주소와 체인을 꼭 확인해주세요.",

    'actionWarnings.orderCancel.title': "취소하면 주문이 종료됩니다.",
    'actionWarnings.orderCancel.closes': "에스크로에 보관된 자산은 내 지갑으로 반환됩니다.",
    'actionWarnings.swapCancel.title': "취소하면 스왑 제안이 종료됩니다.",
    'actionWarnings.swapCancel.closes': "에스크로에 보관된 자산은 내 지갑으로 반환됩니다.",

};

export default messages;
