// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'actionWarnings.title': 'Antes de aprobar',
    'actionWarnings.noUndo.title': 'No puedes deshacer esta acción',
    'actionWarnings.listTransfer.newOwnerOnly': 'A partir de este bloque, el nuevo propietario controla esta lista.',
    'actionWarnings.listShare.title': 'Compartir es permanente',
    'actionWarnings.listShare.permanent': 'No se puede dejar de compartir.',
    'actionWarnings.tokenTransfer.newOwnerOnly': 'Cuando se confirme, solo el nuevo propietario podrá administrar este token.',
    'actionWarnings.tokenLock.permanent': 'Un ajuste bloqueado no se puede volver a cambiar.',
    'actionWarnings.destroy.permanent': 'Los tokens destruidos se queman para siempre.',
    'actionWarnings.addressLock.title': 'Esta dirección quedará bloqueada',
    'actionWarnings.addressLock.noEarlyWake': 'Nada puede levantar el bloqueo antes del bloque de reanudación.',
    'actionWarnings.tokenPause.title': 'Esto pausa el token',
    'actionWarnings.tokenPause.transfersRejected': 'Las nuevas acciones de XChain con este token se rechazarán hasta el bloque de reanudación.',
    'actionWarnings.sweep.everythingMoves': 'Se traslada todo lo incluido en las categorías seleccionadas, incluso lo que no aparecía en la vista previa.',
    'actionWarnings.controllerBind.title': 'Un contrato controlará esta dirección',
    'actionWarnings.controllerBind.gates': 'Puede vetar o condicionar las acciones de esta dirección para la clase vinculada.',
    'actionWarnings.controllerUnbind.title': 'La política sigue vigente por ahora',
    'actionWarnings.controllerUnbind.cooldown': 'La política del controlador sigue vigente hasta que termine el periodo de espera.',
    'actionWarnings.dispenserClose.title': 'El cierre tarda una hora',
    'actionWarnings.dispenserClose.escrowReturns': 'Lo que quede en venta vuelve al propietario después del plazo de cierre de 1 hora.',
    'actionWarnings.delegationClear.title': 'Tu delegado deja de votar',
    'actionWarnings.delegationClear.stops': 'Cuando se confirme, tu delegado dejará de votar con el peso de tus tokens.',
    'actionWarnings.callback.recallsAll': 'Esto recupera todas las unidades de todos los titulares según las condiciones de recuperación.',
    'actionWarnings.marketCreate.title': 'Las condiciones del mercado son definitivas',
    'actionWarnings.marketCreate.oracleDuty': 'Eres el oráculo: resuélvelo o cancélalo; de lo contrario, el reembolso de los participantes quedará en tu historial.',
    'actionWarnings.marketResolve.paysOut': 'Quienes respaldan este resultado se reparten el fondo y los demás pierden su posición.',
    'actionWarnings.marketCancel.refundsAll': 'Se reembolsa por completo cada posición abierta y el mercado termina.',
    'actionWarnings.bridgeMove.noUndo': 'No se puede redirigir una vez aplicado, así que comprueba la dirección y la cadena.',
    'actionWarnings.orderCancel.title': 'Cancelar cierra la orden',
    'actionWarnings.orderCancel.closes': 'Todo lo depositado vuelve a ti.',
    'actionWarnings.swapCancel.title': 'Cancelar cierra la oferta de intercambio',
    'actionWarnings.swapCancel.closes': 'Lo depositado vuelve a ti.',
};

export default messages;
