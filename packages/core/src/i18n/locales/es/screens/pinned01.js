// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.ParallelComposer.actionUnavailableOnChain': 'Fila {row}: {action} no está disponible en {chain}.',
    'screen.ParallelComposer.actionUnavailableInBuild': 'Fila {row}: {action} no está disponible en esta compilación.',
    'screen.ParallelComposer.backToComposer': 'Volver al compositor',
    'screen.ParallelComposer.batchStepUnavailableInBuild': 'Fila {row}: un paso BATCH no está disponible en esta compilación.',
    'screen.ParallelComposer.noRollbackLabel': 'Sin reversión:',
    'screen.ParallelComposer.rawActionHelp': 'La acción sin procesar que envía esta fila. Cada fila es una transacción independiente, que se firma y transmite una tras otra; la cola no es atómica, por lo que un fallo posterior no deshace una transacción anterior.',
    'screen.ParallelComposer.resumePartWay': 'La ejecución anterior se detuvo a mitad. {sent} {sent, plural, one {fila ya se transmitió y no se volverá a enviar} other {filas ya se transmitieron y no se volverán a enviar}}. {unsent} {unsent, plural, one {fila aún no se ha enviado} other {filas aún no se han enviado}}.',
    'screen.ParallelComposer.rowTitle': 'Fila {row}',
    'screen.SweepForm.invalidAddress': 'Esta no es una dirección válida de {chainName}. Comprueba si contiene errores.',
    'screen.SweepForm.memoInvalidCharacters': 'La nota no puede contener "|" ni ";".',
    'screen.SweepForm.recoverKeysFailed': 'No se pudieron recuperar las claves de desbloqueo. Comprueba tu conexión e inténtalo de nuevo.',
    'screen.SweepForm.sweepDetails': 'Detalles del barrido',
    'screen.AdvancedActionsForm.signerModeUnavailable': 'Esta cartera está en modo firmante, por lo que la acción avanzada no está disponible. Usa Firmar transacción para firmar una transacción sin firmar de una cartera de solo lectura. El modo de la cartera se muestra en Detalles de la cartera.',
};

export default messages;
