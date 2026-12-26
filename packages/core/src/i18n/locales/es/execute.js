// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'execute.review.title': 'Revisar llamada al contrato',
    'execute.loadingAddresses': 'Cargando direcciones…',
    'execute.success': 'Llamada al método transmitida.',
    'execute.contract': 'Contrato',
    'execute.contractName': 'Nombre del contrato',
    'execute.title': 'Ejecutar contrato',
    'execute.contractHelp': 'El contrato cuyo método se llama. Usa el icono de lista para elegir otro contrato.',
    'execute.pickContract': 'Elegir otro contrato',
    'execute.deposit': 'Depósito',
    'execute.tokenLabel': 'Token',
    'execute.method': 'Método',
    'execute.params': 'Argumentos',
    'execute.protocolFee': 'Comisión de protocolo',
    'execute.tokenToDeposit': 'Token que se va a depositar',
    'execute.callContract': 'Llamar al contrato',
    'execute.caller': 'Origen',
    'execute.callerHelp': 'La dirección que llama al contrato, paga las comisiones de red y de llamada y firma.',
    'execute.methodHelp': 'El método del contrato que se llamará, entre los que declara el contrato.',
    'execute.paramHelp': 'Argumento {name}, de tipo {type}, que se pasa al método.',
    'execute.methodsLoading': 'Cargando los métodos del contrato…',
    'execute.methodsLoadFailed': 'No se pudieron cargar los métodos de este contrato. Comprueba tu conexión e inténtalo de nuevo.',
    'execute.noMethods': 'Este contrato no declara ningún método que se pueda llamar.',
    'execute.chooseMethod': 'Elige un método.',
    'execute.linkUnknownMethod': 'Este enlace indica el método {method}, pero este contrato no lo declara. Elige un método de la lista.',
    'execute.linkTooManyArgs': 'Este enlace pasa más argumentos de los que acepta {method} ({count}). Elige un método de la lista.',
    'execute.noDeposit': 'Sin depósito',
    'execute.depositTokenHelp': 'Un token opcional que se envía al contrato en la misma transacción, antes de ejecutar el método. Déjalo vacío para llamar al método sin depósito.',
    'execute.depositAmount': 'Importe del depósito',
    'execute.depositHint': 'Se envía al contrato n.º {contract} en la misma transacción, antes de la llamada. Solo se pueden depositar tokens de {chain}.',
    'execute.balanceAvailable': '{amount} {tick} disponibles',
    'execute.removeDeposit': 'Quitar depósito',
    'execute.depositStaysIfCallFails': "Si la llamada falla, el depósito se realiza igualmente y queda en el contrato.",
    'execute.depositWithCallUnavailable': "En esta red no se puede enviar un depósito junto con una llamada al contrato: {coin} es la única forma de pagar la comisión de protocolo aquí, y una llamada pagada así solo recibe todo su gas cuando se envía sola. No se firmó ni se envió nada. Envía dos transacciones: quita el depósito, usa primero la acción Depósito de este contrato y luego llama al método sin depósito.",
    'execute.networkHelp': 'La red en la que se ejecuta el contrato, fijada por el contrato al que llamas.',
};

export default messages;
