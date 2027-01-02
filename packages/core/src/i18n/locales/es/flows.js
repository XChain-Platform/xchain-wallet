// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'flows.broadcastQueue.unavailable': 'No se pudieron comprobar los envíos pendientes. No se firmó nada. Inténtalo de nuevo.',
    'flows.changeWait.waiting': 'Esperando el cambio de tu última transacción. Suele tardar menos de un minuto.',
    'flows.changeWait.notReady': 'Tu última transacción se envió, pero su cambio aún no se puede gastar. Espera un minuto e inténtalo de nuevo. No se firmó ni se envió nada.',
    'flows.coinsSetAside.all': 'Todas las monedas de esta dirección están reservadas para un envío masivo sin terminar. Abre Envío masivo para terminarlo o finalizarlo y vuelve a intentarlo.',
    'flows.coinsSetAside.chosen': 'Una moneda que necesita esta transacción está reservada para un envío masivo sin terminar. Elige otras monedas o abre Envío masivo para terminarlo o finalizarlo.',
    'flows.coinsSetAside.rest': 'Las monedas libres de esta dirección no alcanzan para esto. Las demás están reservadas para un envío masivo sin terminar. Abre Envío masivo para terminarlo o finalizarlo y vuelve a intentarlo.',
    'flows.coinsInUpload.all': 'Todas las monedas de esta dirección están reservadas para una subida sin terminar. Abre Publicar archivo, elige Continuar o Descartar y vuelve a intentarlo.',
    'flows.coinsInUpload.chosen': 'Una moneda que necesita esta transacción está reservada para una subida sin terminar. Empieza de nuevo para usar otras monedas, o abre Publicar archivo y elige Continuar o Descartar.',
    'flows.coinsInUpload.rest': 'Las monedas libres de esta dirección no alcanzan para esto. Las demás están reservadas para una subida sin terminar. Abre Publicar archivo, elige Continuar o Descartar y vuelve a intentarlo.',
    'flows.nameSale.alreadyListed': '{tick} ya está a la venta desde esta cartera.',
    'flows.dispenserAddress.self':
        'Esta es la propia dirección de origen, así que siempre puede alojar su propio dispensador.',
    'flows.dispenserAddress.preference':
        'Permitido: esta dirección deja que cualquiera abra un dispensador en ella.',
    'flows.dispenserAddress.fresh':
        'Permitido: esta dirección no tiene historial en la cadena, así que cualquiera puede abrir el primer dispensador en ella.',
    'flows.dispenserAddress.origin':
        'Permitido: tu dirección de origen ya abrió un dispensador aquí, así que puede abrir otro.',
    'flows.dispenserAddress.ownerOnly': 'Esta dirección solo permite a su propietario abrir dispensadores.',
    'flows.dispenserAddress.unknown':
        'No se pudo confirmar que esta dirección acepte tu dispensador; lo decidirá la red. Si lo rechaza, se pierde la comisión de red.',

    'flows.pairPartner.unavailableHelp':
        'El emparejamiento solo se aplica a una cartera configurada con otro teléfono. Elige primero qué hace este teléfono y luego empárejalo con el otro.',
    'flows.pairPartner.pairSigner': 'Emparejar el teléfono firmante',
    'flows.pairPartner.pairWatcher': 'Emparejar el otro teléfono',
    'flows.pairPartner.watcherHelp':
        'Esta cartera muestra tus monedas y prepara transacciones sin firmar. Empárejala con el otro teléfono, que guarda la misma frase de recuperación y las firma sin conexión.',
    'flows.pairPartner.signerHelp':
        'Esta cartera firma transacciones sin conexión. Empárejala con el otro teléfono, que guarda la misma frase de recuperación y muestra tus monedas.',
    'flows.pairPartner.modeMismatch':
        'Los dos teléfonos se configuraron para la misma tarea. Uno firma y el otro prepara las transacciones, así que vuelve a configurar uno de ellos con la otra tarea.',
    'flows.pairPartner.noSharedChains':
        'Las dos carteras no tienen ninguna red en común, así que no hay nada que comparar. Activa al menos una red coincidente en ambas carteras e inténtalo de nuevo.',
    'flows.pairPartner.seedMismatch':
        'Estas dos carteras se crearon con frases de recuperación distintas ({chains} no coincide). Restaura ambas mitades con la misma frase y vuelve a emparejarlas.',
    'flows.pairPartner.paired':
        'Emparejadas. Ambas carteras provienen de la misma frase de recuperación y coinciden en {count, plural, one {# red} other {# redes}}.',

    'flows.protocolFee.freeLabel': 'Esta acción no tiene comisión de protocolo',
    'flows.protocolFee.freeHint':
        'Solo se aplica la comisión de red, así que no hay nada más que pagar.',
    'flows.protocolFee.forfeit': 'La comisión se envía a la cadena y no se reembolsa si la red rechaza esta transacción.',
    'flows.protocolFee.conditionalForfeit':
        'Si esta acción cobra una, se envía a la cadena y no se reembolsa si la red rechaza esta transacción.',
    'flows.protocolFee.amount': 'La comisión de protocolo de esta acción es {amount} XCHAIN.',
    'flows.protocolFee.paidIn': 'La comisión de protocolo se paga en {ticker}',
    'flows.protocolFee.paidInPlural': 'Las comisiones de protocolo se pagan en {ticker}',
    'flows.protocolFee.onlyWay':
        '{ticker} es la única forma de pagar una comisión de protocolo en esta red.',
    'flows.protocolFee.coinOnScreen': 'Esta pantalla paga la comisión de protocolo en {ticker}.',
    'flows.protocolFee.unverifiedNotice':
        'El importe es exacto, pero la red no comprueba de antemano las acciones de contrato, así que no puede decirte si esta será aceptada. Si se rechaza, la comisión se gasta igualmente.',
    'flows.protocolFee.unverifiedNoticeInParts': 'La red no comprueba de antemano las acciones de contrato, así que no puede decirte si esta será aceptada. Si se rechaza, la comisión se gasta igualmente.',
    'flows.protocolFee.toggleLabel': 'Pagar la comisión de protocolo en {ticker}',
    'flows.protocolFee.toggleHelp': 'Elige qué saldo paga la comisión de protocolo de esta acción: {ticker}, enviado en esta transacción, o tu saldo de XCHAIN.',
    'flows.feesCard.calculating': 'Calculando',
    'flows.feesCard.free': 'Gratis',
    'flows.feesCard.pricedAtReview': 'Se calcula al revisar',
    'flows.feesCard.total': 'Total',
    'flows.feesCard.title': 'Velocidad y comisiones',
    'flows.feesCard.networkFeeHelpLabel': 'Ayuda sobre la comisión de red',
    'flows.feesCard.networkFeeHelp':
        'Se paga a los mineros que confirman esta transacción. Una velocidad mayor paga más y confirma antes.',
    'flows.feesCard.protocolFeeLoading': 'Cargando la comisión de protocolo',
    'flows.feesCard.protocolAtReview': 'comisión de protocolo al revisar',

    'flows.rbf.unsupportedBuild': 'Esta versión no admite el reemplazo de comisión.',
    'flows.rbf.noEntry': 'No hay ninguna entrada que reemplazar.',
    'flows.rbf.noHash': 'Esta entrada no tiene hash de transacción.',
    'flows.rbf.alreadyConfirmed': 'Ya está confirmada.',
    'flows.rbf.notAllowed': 'Esta transacción no permitía reemplazar la comisión.',
    'flows.rbf.nothingToUndo': 'No hay nada que deshacer.',
    'flows.rbf.cancelConfirmed': 'La cancelación ya se confirmó.',

    'flows.signRisk.alwaysConfirm':
        'Has configurado la cartera para exigir siempre una confirmación explícita de comprobación cruzada al firmar con hardware.',
    'flows.signRisk.multisig':
        'Las contribuciones multifirma merecen una comprobación cruzada explícita. Tus cofirmantes confían en esta firma.',
    'flows.signRisk.firstRecipient':
        'Primer envío a este destinatario. Confirma que la dirección en tu dispositivo coincide con la que se muestra aquí.',
    'flows.signRisk.largeAmount':
        'Importe elevado ({amount} sats). Confirma en tu dispositivo tanto la ruta como la dirección.',

    'flows.pasteIntegrity.changed': 'El contenido del portapapeles cambió entre el pegado y la nueva lectura.',

    'flows.submit.nothingSigned': 'No se firmó nada.',
    'flows.coinpay.paymentInFlight':
        'Ya hay un pago en camino para esta coincidencia. No se envió nada: pagar de nuevo enviaría la moneda por segunda vez. Revisa el Historial para ver el pago anterior.',
};

export default messages;
