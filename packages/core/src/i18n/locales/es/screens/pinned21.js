// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned21.actionText.controlCharacters': '{label} no puede contener caracteres de control.',
    'screen.pinned21.actionText.directionControls': '{label} no puede contener caracteres de control de dirección del texto.',
    'screen.pinned21.actionText.zeroWidth': '{label} no puede contener caracteres de ancho cero.',
    'screen.pinned21.linkForm.selfLink': 'No se puede vincular una acción consigo misma.',
    'screen.pinned21.linkForm.verifyAction1': 'No se pudo verificar la Acción 1. Comprueba el número e inténtalo de nuevo.',
    'screen.pinned21.migrate.secondWalletUnsupported': 'Esta versión de la aplicación no permite añadir una segunda cartera.',
    'screen.pinned21.migrate.wordMismatch': 'La palabra {position} no coincide con tu frase de recuperación.',
    'screen.pinned21.order.notOwned': 'Este pedido se creó desde una dirección que no está en esta cartera, por lo que esta cartera no puede modificarlo.',
    'screen.pinned21.submit.notOnBitcoin': 'La versión {version} de {action} no se puede enviar desde una dirección de Bitcoin. Envíala desde una dirección de otra red o elimina esa acción.',
    'screen.pinned21.submit.signedNotBroadcast': 'Tu transacción está firmada, pero no pudo llegar a la red. Está esperando en el aviso de transacciones en cola y solo se enviará cuando la difundas desde allí; la cartera te avisará cuando vuelva la red. No vuelvas a enviarla.',
    'screen.pinned21.submit.signedNotBroadcastUnsaved': 'Tu transacción firmada no se pudo guardar en la cola. Solo se conserva en esta ventana y se perderá si la cierras. Difúndela ahora desde el aviso de transacciones en cola o copia primero los bytes firmados.',
    'screen.pinned21.swap.notOwned': 'Este intercambio se creó desde una dirección que no está en esta cartera, por lo que esta cartera no puede modificarlo.',
    'screen.pinned21.wipe.appFailure': 'No se pudieron borrar los datos de la cartera que esta aplicación guarda en tu ordenador: {reason}',
    'screen.pinned21.wipe.appNoReason': 'la aplicación no indicó el motivo',
    'screen.pinned21.wipe.browser': 'No se pudieron borrar los datos de la cartera que guarda este navegador: {reason}',
    'screen.pinned21.wipe.browserNoReason': 'el navegador no indicó el motivo',
};

export default messages;
