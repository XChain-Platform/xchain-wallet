// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned08.dispenser.fiatPriced': 'tiene un precio en {fiat}, por lo que lo que recibirías solo se fija cuando llega el pago',
    'screen.pinned08.dispenser.ownershipRemainder': 'recibirías la propiedad de {tick}; los otros {kept} {priceTick} no compran nada y no se reembolsan',
    'screen.pinned08.dispenser.escrowCapped': 'recibirías {qty} {tick}, todo lo que le queda; el resto de este pago no se reembolsa',
    'screen.pinned08.dispenser.wholeFillRemainder': 'recibirías {qty} {tick}; los otros {kept} {priceTick} no compran ningún lote completo y no se reembolsan',
    'screen.pinned08.dispenser.buyerRefused': 'La dirección desde la que envías no puede comprar en este dispensador según su lista de permitidos o bloqueados. Este pago se rechazaría y la moneda no se devolvería.',
    'screen.pinned08.dispenser.oracleUnavailable': 'El oráculo de este dispensador no tiene un precio actual. Un pago realizado ahora se rechaza y la moneda no se devuelve.',
    'screen.pinned08.poll.ballotChoices': 'Acerca de las opciones de voto',
    'screen.pinned08.poll.splitShareHelp': 'La parte positiva del peso de voto de esta dirección asignada a esta opción.',
    'screen.pinned08.poll.votingAddressHelp': 'La dirección que emite esta papeleta. Su saldo de tokens de gobernanza determina el peso de este voto.',
};

export default messages;
