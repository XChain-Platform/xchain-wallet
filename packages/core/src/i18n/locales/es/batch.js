// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'batch.transactionsLabel': 'Transacciones',
    'batch.transactionNumber': 'Transacción {number}',
    'batch.changeSource': 'Cambiar la red y la dirección de origen de la transacción {number}',
    'batch.actionsOf': 'Acciones de la transacción {number}',
    'batch.actionCount': '{count, plural, one {# acción} other {# acciones}}',
    'batch.feeWord': 'comisión',
    'batch.fromOn': 'Origen, en {network}',
    'batch.addAction': 'Añadir acción',
    'batch.addActionDesc': 'Otro paso de esta misma transacción',
    'batch.removeAction': 'Quitar acción',
    'batch.removeActionDesc': 'Quitar este paso de la transacción',
    'batch.removeTransaction': 'Quitar transacción',
    'batch.removeTransactionDesc': 'Descartar la transacción {number} y sus {actions}',
    'batch.addTransaction': 'Añadir transacción',
    'batch.addTransactionDesc': 'Otra red u otra dirección de una red',
    'batch.review': '{count, plural, one {Revisar # transacción} other {Revisar # transacciones}}',
    'batch.chooseAction': 'Elegir una acción',
    'batch.rowSupply': 'suministro de {supply}',
    'batch.editRow': 'Editar acción {number}',
    'batch.pickFrom': 'Transacción {number}: elige una dirección de origen.',
    'batch.duplicate': 'La transacción {number} usa la misma red y dirección de origen que la transacción {first}. Añade allí sus acciones.',
    'batch.notAtomic': 'Estas son {count} transacciones separadas que se firman una tras otra. Cada una se confirma por separado: si falla una posterior, las anteriores ya se habrán completado.',
    'batch.networkFeeFor': 'Comisión de red: {amount} {ticker}',
    'batch.partialSent': '{sent, plural, one {# transacción se completó} other {# transacciones se completaron}} antes de que se detuviera el resto. Las demás no se enviaron.',
    'batch.allSent': '{count, plural, one {# transacción enviada} other {# transacciones enviadas}}',
};

export default messages;
