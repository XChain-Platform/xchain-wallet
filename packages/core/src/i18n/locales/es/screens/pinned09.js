// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.CreatePollForm.addressHelp': 'La dirección que crea y paga esta encuesta. Debe tener parte del token de gobernanza.',
    'screen.CreatePollForm.contractHelp': 'El número del contrato, que aparece en su página del explorador. Cuando finalice la encuesta, la red llamará a este contrato con el resultado; déjalo vacío para que la encuesta siga siendo consultiva.',
    'screen.CreatePollForm.escrowToFundCall': 'Depósito para financiar la llamada',
    'screen.CreatePollForm.extraArguments': 'Argumentos adicionales',
    'screen.CreatePollForm.optionHelp': 'Una opción que los votantes pueden seleccionar. Las etiquetas de las opciones no pueden contener comas.',
    'screen.CreatePollForm.optionNumber': 'Opción {number}',
    'screen.CreatePollForm.removeOptionNumber': 'Eliminar opción {number}',
    'screen.SignApproval.coSignActionUnreadable': 'No se pudo leer la acción de esta solicitud de firma conjunta.',
    'screen.SignApproval.coSignActionUnreadableBecause': 'No se pudo leer la acción de esta solicitud de firma conjunta porque {reason}.',
    'screen.SignApproval.coSignUnreadable': 'No se pudo leer esta solicitud de firma conjunta.',
    'screen.SignApproval.coinPaymentUnexplainedOutput': 'Este pago con monedas contiene una salida que la cartera no puede explicar de forma segura.',
    'screen.SignApproval.noChainForTransaction': 'No se especificó ninguna cadena. No se puede decodificar esta transacción.',
    'screen.SignApproval.signingAccountUnavailable': 'La cuenta de firma solicitada no está disponible en esta cartera.',
    'screen.SignApproval.transactionUnreadable': 'No se pudo leer esta transacción.',
    'screen.SignApproval.unreadableReason.malformed': 'los datos de la acción tienen un formato incorrecto',
    'screen.SignApproval.unreadableReason.unknownType': 'la acción tiene un tipo o una versión que esta cartera no reconoce',
    'screen.SignApproval.unreadableReason.unsupportedForm': 'la acción está escrita en un formato que esta cartera aún no puede leer',
    'screen.SignApproval.xchainActionUnreadable': 'No se pudo leer la acción de XChain incluida en esta transacción.',
    'screen.SignApproval.xchainActionUnreadableBecause': 'No se pudo leer la acción de XChain incluida en esta transacción porque {reason}.',
};

export default messages;
