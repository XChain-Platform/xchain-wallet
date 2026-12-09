// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.PreflightPanel.partialBatchApproval': 'La red aceptó esta transacción, pero NO confirmó todos sus comandos ({accepted} de {total} confirmados). El resto no tiene aprobación de la red.',
    'screen.PreflightPanel.networkVerdictUnavailable': 'No se obtuvo un veredicto de la red, por lo que solo se realizaron comprobaciones locales. Esto no es una aprobación de la red.',
    'screen.PreflightPanel.commandUnjudged': 'La red no evaluó este comando, por lo que solo lo cubren las comprobaciones locales. Esto no constituye una aprobación de la red.',
    'screen.PreflightPanel.oracleFeesUnverified': 'Este lote debe comisiones de uso del oráculo cuya cobertura no puede comprobar la verificación previa. Confirma los importes siguientes antes de firmar.',
    'screen.issueTokenForm.initialMintExceedsSupply': 'La acuñación inicial no puede superar el suministro máximo.',
    'screen.issueTokenForm.maxMintAddressBelowTransaction': 'La acuñación máxima por dirección no puede ser inferior a la acuñación máxima por transacción.',
    'screen.issueTokenForm.invalidOwnershipAddress': 'La dirección de transferencia de propiedad no es válida para la red activa.',
    'screen.issueTokenForm.invalidInitialMintDestination': 'El destino de la acuñación inicial no es válido para la red activa.',
    'screen.issueTokenForm.parentOwnershipUnconfirmed': 'No se pudo confirmar que {parent} sea un token propiedad de esta cartera. Comprueba el ticker y tu conexión, e inténtalo de nuevo.',
    'screen.issueTokenForm.parentNotOwned': 'Esta cartera no posee {parent}. Solo el propietario del token principal puede crear un subtoken.',
    'screen.BridgeMoveForm.loadAddressesError': 'No se pudieron cargar tus direcciones. Inténtalo de nuevo.',
    'screen.BridgeMoveForm.destinationUnsupported': 'Este token no se puede mover a la red de destino seleccionada.',
    'screen.BridgeMoveForm.sourceBalanceError': 'Tienes {balance} {token} en la dirección de origen. Un movimiento por puente no se puede financiar parcialmente: reduce el importe o mueve otro token.',
    'screen.BridgeMoveForm.noRequiredDestinationAddress': 'Aún no tienes en esta cartera una dirección en la red de destino requerida. Usa Recibir para crear una primero: esta copia transferida por puente solo puede volver a su red de origen y la entrega no se puede redirigir una vez aplicada.',
    'screen.BridgeMoveForm.noOtherNetworkAddress': 'Aún no tienes una dirección en otra red. Usa Recibir para crear una primero: una transferencia por puente acredita una dirección que controlas y el abono no se puede redirigir una vez aplicado.',
    'screen.BridgeMoveForm.destinationNetworkHelp': 'La red que recibe el token. Se acredita en la dirección de recepción que aparece debajo, que controlas, y el abono no se puede redirigir una vez aplicado.',
    'screen.MessagingInbox.partialLoadWarningOne': 'No se pudieron cargar los mensajes de {count} dirección porque el servicio de red no respondió. Inténtalo de nuevo.',
    'screen.MessagingInbox.partialLoadWarningMany': 'No se pudieron cargar los mensajes de {count} direcciones porque el servicio de red no respondió. Inténtalo de nuevo.',
    'screen.MessagingInbox.searchMessages': 'Buscar mensajes',
    'screen.MessagingInbox.replyInputLabel': 'Responde y pulsa Intro para enviar',
    'screen.MessagingInbox.decryptionFailed': '🔒 No se pudo descifrar este mensaje cifrado. Puede estar dañado o dirigido a otra clave.',
};

export default messages;
