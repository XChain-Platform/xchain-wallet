// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned08.dispenser.fiatPriced': 'o preço é definido em {fiat}, então o que você receberá só será determinado quando o pagamento chegar',
    'screen.pinned08.dispenser.ownershipRemainder': 'você receberá a propriedade de {tick}; os outros {kept} {priceTick} não compram nada e não são reembolsados',
    'screen.pinned08.dispenser.escrowCapped': 'você receberá {qty} {tick}, tudo o que resta; o restante deste pagamento não será reembolsado',
    'screen.pinned08.dispenser.wholeFillRemainder': 'você receberá {qty} {tick}; os outros {kept} {priceTick} não compram um lote completo e não são reembolsados',
    'screen.pinned08.dispenser.buyerRefused': 'O endereço de envio não tem permissão para comprar deste dispensador conforme a lista de permissões ou bloqueios. Este pagamento seria recusado e a moeda não seria devolvida.',
    'screen.pinned08.dispenser.oracleUnavailable': 'O oráculo deste dispensador não tem um preço atual. Um pagamento feito agora é recusado e a moeda não é devolvida.',
    'screen.pinned08.poll.ballotChoices': 'Sobre as opções da cédula',
    'screen.pinned08.poll.splitShareHelp': 'A parcela positiva do peso de voto deste endereço atribuída a esta opção.',
    'screen.pinned08.poll.votingAddressHelp': 'O endereço que envia esta cédula. O saldo do token de governança determina o peso deste voto.',
};

export default messages;
