// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned08.dispenser.fiatPriced': '其价格以 {fiat} 计价，因此只有付款到账时才能确定你会收到什么',
    'screen.pinned08.dispenser.ownershipRemainder': '你将获得 {tick} 的所有权；其余 {kept} {priceTick} 无法购买任何内容且不予退还',
    'screen.pinned08.dispenser.escrowCapped': '你将收到 {qty} {tick}，这是剩余的全部；此付款的其余部分不予退还',
    'screen.pinned08.dispenser.wholeFillRemainder': '你将收到 {qty} {tick}；其余 {kept} {priceTick} 无法购买完整份额且不予退还',
    'screen.pinned08.dispenser.buyerRefused': '根据此分发器的允许或阻止列表，你的发送地址无权从中购买。此付款将被拒绝，代币也不会退还。',
    'screen.pinned08.dispenser.oracleUnavailable': '此分发器的预言机没有当前价格。现在付款会被拒绝，代币也不会退还。',
    'screen.pinned08.poll.ballotChoices': '关于投票选项',
    'screen.pinned08.poll.splitShareHelp': '此地址分配给该选项的正投票权重份额。',
    'screen.pinned08.poll.votingAddressHelp': '投出此选票的地址。其治理代币余额决定此投票的权重。',
};

export default messages;
