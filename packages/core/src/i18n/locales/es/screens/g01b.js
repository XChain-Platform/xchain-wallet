// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

const messages = {
    'screen.AdvancedSection.unknownTransaction': 'Transacción desconocida',
    'screen.GiveGetQuick.amountWithTicker': '{label} ({tick})',
    'screen.GiveGetQuick.asset': '{label}: {tick}',
    'screen.GiveGetQuick.assetOnChain': '{label}: {tick} en {chain}',
    'screen.GiveGetQuick.assetPlaceholder': '{label}: {placeholder}',
    'screen.GiveGetQuick.edit': 'Editar',
    'screen.GiveGetQuick.editSummary': '{editLabel} {title}: {summary}',
    'screen.GiveGetQuick.editTitle': '{editLabel} {title}:',
    'screen.HardwareFirstRun.createWalletFailed': 'No se pudo crear la cartera. Inténtalo de nuevo.',
    'screen.HardwareFirstRun.hardwareWalletUnavailable': 'Esta aplicación no puede crear una cartera de hardware aquí.',
    'screen.HardwareFirstRun.passwordHelp': 'Tu contraseña abre esta aplicación en este dispositivo. Tus claves permanecen en tu cartera de hardware, así que, si olvidas la contraseña, puedes volver a conectarla. Al menos {minLength} caracteres.',
    'screen.HardwareFirstRun.setPassword': 'Establecer contraseña',
    'screen.HwFirmwareBanner.checkInstalledVersion': 'Comprueba la versión instalada en la aplicación del fabricante antes de firmar. Después de cualquier actualización, vuelve a conectar y desbloquea el dispositivo.',
    'screen.HwFirmwareBanner.doNotSignLatestFirmware': 'No firmes todavía. Instala el firmware más reciente con la herramienta de actualización del fabricante; después, vuelve a conectar y desbloquea el dispositivo.',
    'screen.HwFirmwareBanner.firmwareStatusUnknown': 'Estado del firmware desconocido',
    'screen.HwFirmwareBanner.firmwareUpdateRecommended': 'Se recomienda actualizar el firmware',
    'screen.HwFirmwareBanner.installLatestFirmware': 'Instala el firmware más reciente con la herramienta de actualización del fabricante; después, vuelve a conectar y desbloquea el dispositivo.',
    'screen.HwFirmwareBanner.installRecommendedVersion': 'Instala la versión {recommended} o una posterior con la herramienta de actualización del fabricante; después, vuelve a conectar y desbloquea el dispositivo.',
    'screen.HwFirmwareBanner.unsupportedFirmware': 'Firmware no compatible',
    'screen.HwFirmwareBanner.updateFirmwareBeforeSigning': 'Actualiza el firmware antes de firmar',
    'screen.HwSignBlock.connectionAdvice': 'Comprueba la conexión, desbloquea el dispositivo e inténtalo de nuevo.',
    'screen.HwSignBlock.deviceLocked': 'El dispositivo está bloqueado. Desbloquéalo e inténtalo de nuevo.',
    'screen.HwSignBlock.deviceNotDetected': 'No se detectó el dispositivo. Comprueba la conexión, desbloquea el dispositivo e inténtalo de nuevo.',
    'screen.HwSignBlock.deviceNotDetectedDetail': 'No se detectó el dispositivo. {detail}',
    'screen.HwSignBlock.openCorrectLedgerApp': 'Abre la aplicación correcta en tu Ledger e inténtalo de nuevo.',
    'screen.HwSignBlock.openLedgerApp': 'Abre la aplicación {app} en tu Ledger e inténtalo de nuevo.',
    'screen.HwSignBlock.reachDevice': 'No se pudo establecer comunicación con el dispositivo.',
    'screen.HwSignBlock.reachDeviceAdvice': 'Comprueba la conexión e inténtalo de nuevo.',
    'screen.HwSignBlock.reachDeviceDetail': 'No se pudo establecer comunicación con el dispositivo. {detail}',
    'screen.HwSignBlock.ready': 'Todo listo. 1. Selecciona el botón para firmar que aparece abajo. 2. Revisa todos los detalles en tu dispositivo. 3. Aprueba en el dispositivo solo si todo coincide. Para cancelar, rechaza la operación en el dispositivo; no se firmará nada.',
    'screen.HwSignBlock.signingCancelled': 'La firma se canceló en tu dispositivo. No se firmó nada. Revisa los detalles e inténtalo de nuevo cuando estés listo.',
    'screen.HwSignBlock.trezorLocked': 'El dispositivo está bloqueado. Introduce tu PIN en el Trezor.',
    'screen.HwSignBlock.unsupportedNetwork': 'Este dispositivo no puede firmar en {network}. Usa en su lugar una dirección de una cartera de software.',
    'screen.HwSignBlock.unsupportedUnknownNetwork': 'Este dispositivo no puede firmar en esta red. Usa en su lugar una dirección de una cartera de software.',
    'screen.LearnNote.actionBody': 'Comprueba las cantidades y las direcciones antes de aprobar en la red, porque una transacción transmitida no se puede anular.',
    'screen.LearnNote.actionNetworkBody': 'Comprueba las cantidades y las direcciones antes de aprobar en la red {chainLabel}, porque una transacción transmitida no se puede anular.',
    'screen.LearnNote.dismissLearnNote': 'Descartar nota de aprendizaje',
    'screen.LearnNote.learnMore': 'Más información',
    'screen.LearnNote.messageBody': 'Firma solo texto que comprendas, porque la firma demuestra tu aprobación sin mover monedas ni pagar una comisión.',
    'screen.LearnNote.psbtBody': 'Comprueba cada entrada y salida antes de aprobar, porque esta transacción la creó otra aplicación, no tu cartera.',
    'screen.MarketLifecycleTimeline.edited': 'Editado',
    'screen.MarketLifecycleTimeline.filledMatched': 'Ejecutado / emparejado',
    'screen.MarketLifecycleTimeline.loadTimelineFailed': 'No se pudo cargar la cronología.',
    'screen.MarketLifecycleTimeline.timelineUnavailable': 'La cronología no está disponible.',
    'screen.MultipartUploadPanel.allPartsUploaded': 'Se han subido las {totalParts} partes. Esperando a que termine el ensamblaje del archivo.',
    'screen.MultipartUploadPanel.paidTransactions': '{count} {count, plural, one {transacción ya pagada} other {transacciones ya pagadas}}',
    'screen.MultipartUploadPanel.uploadingPart': 'Subiendo la parte {currentPart} de {totalParts}',
    'screen.MultipartUploadPanel.waitingForFileAssembly': 'Esperando el ensamblaje del archivo',
};

export default messages;
