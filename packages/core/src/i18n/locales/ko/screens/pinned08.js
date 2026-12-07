// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned08.dispenser.fiatPriced': '{fiat}로 가격이 책정되므로 받을 수량은 결제가 도착할 때만 확정됩니다',
    'screen.pinned08.dispenser.ownershipRemainder': '{tick}의 소유권을 받습니다. 나머지 {kept} {priceTick}로는 아무것도 구매할 수 없으며 환불되지 않습니다',
    'screen.pinned08.dispenser.escrowCapped': '남아 있는 전부인 {qty} {tick}를 받습니다. 이 결제의 나머지는 환불되지 않습니다',
    'screen.pinned08.dispenser.wholeFillRemainder': '{qty} {tick}를 받습니다. 나머지 {kept} {priceTick}로는 완전한 1회분을 구매할 수 없으며 환불되지 않습니다',
    'screen.pinned08.dispenser.buyerRefused': '송금 주소는 이 디스펜서의 허용 또는 차단 목록에 따라 구매할 수 없습니다. 이 결제는 거부되며 코인은 반환되지 않습니다.',
    'screen.pinned08.dispenser.oracleUnavailable': '이 디스펜서의 오라클에 현재 가격이 없습니다. 지금 결제하면 거부되며 코인은 반환되지 않습니다.',
    'screen.pinned08.poll.ballotChoices': '투표 선택지 정보',
    'screen.pinned08.poll.splitShareHelp': '이 선택지에 할당된 이 주소의 양수 투표 가중치 비율입니다.',
    'screen.pinned08.poll.votingAddressHelp': '이 투표를 하는 주소입니다. 거버넌스 토큰 잔액에 따라 이 표의 가중치가 결정됩니다.',
};

export default messages;
