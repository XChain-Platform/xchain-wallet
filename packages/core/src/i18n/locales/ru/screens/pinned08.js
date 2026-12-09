// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned08.dispenser.fiatPriced': 'цена указана в {fiat}, поэтому количество к получению определяется только при поступлении платежа',
    'screen.pinned08.dispenser.ownershipRemainder': 'вы получите право собственности на {tick}; оставшиеся {kept} {priceTick} ничего не покупают и не возвращаются',
    'screen.pinned08.dispenser.escrowCapped': 'вы получите {qty} {tick}, весь оставшийся запас; остаток этого платежа не возвращается',
    'screen.pinned08.dispenser.wholeFillRemainder': 'вы получите {qty} {tick}; оставшиеся {kept} {priceTick} не покупают полную порцию и не возвращаются',
    'screen.pinned08.dispenser.buyerRefused': 'Адрес отправки не может покупать у этого раздатчика согласно его списку разрешений или блокировки. Платёж будет отклонён, а монета не возвращена.',
    'screen.pinned08.dispenser.oracleUnavailable': 'У оракула этого раздатчика нет актуальной цены. Платёж сейчас будет отклонён, а монета не возвращена.',
    'screen.pinned08.poll.ballotChoices': 'О вариантах голосования',
    'screen.pinned08.poll.splitShareHelp': 'Положительная доля веса голоса этого адреса, назначенная этому варианту.',
    'screen.pinned08.poll.votingAddressHelp': 'Адрес, подающий этот бюллетень. Баланс токена управления определяет вес этого голоса.',
};

export default messages;
