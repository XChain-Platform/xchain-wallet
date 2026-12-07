// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.AddressList.deleteFailed': 'No se pudo eliminar esa dirección. Inténtalo de nuevo.',
    'screen.AddressList.labelSaveFailed': 'No se pudo guardar esa etiqueta. Inténtalo de nuevo.',
    'screen.AddressList.loadFailed': 'No se pudieron cargar las direcciones de esta cartera. Inténtalo de nuevo.',
    'screen.AddressList.recoveryPhraseKeySafe': 'Su clave procede de tu frase de recuperación, por lo que no se pierde: Añadir dirección > Generar vuelve a derivar la dirección ausente con el índice más bajo antes que cualquier dirección nueva.',
    'screen.AddressList.switchFailed': 'No se pudo cambiar a esa dirección. Inténtalo de nuevo.',
    'screen.CallbackForm.blockPending': 'La recuperación no está permitida hasta el bloque {block}. La red está en el bloque {height}.',
    'screen.CallbackForm.incompleteConfiguration': 'Este token no tiene una configuración de recuperación completa.',
    'screen.CallbackForm.invalidSourceAddress': 'La dirección de origen seleccionada no es válida para esta red.',
    'screen.CallbackForm.partialPayoutUnverifiable': 'El pago de la recuperación es de al menos {payout} {ticker}, y esta cartera no puede leer a todos los titulares, por lo que no puede confirmar que esta dirección tenga suficientes {ticker} para cubrirlo.',
    'screen.CallbackForm.refreshFailed': 'No se pudieron actualizar las condiciones de recuperación, la altura de bloque y el pago. Inténtalo de nuevo.',
    'screen.DisplaySection.resetMessage': 'Esto restaura todas las opciones de visualización de saldos y borra los tokens fijados, los tokens ocultos y las preferencias de listas guardadas. Esta acción no se puede deshacer.',
    'screen.DisplaySection.saveFailed': 'No se pudo guardar esta preferencia de visualización. Inténtalo de nuevo.',
    'screen.FeesSection.saveFailed': 'No se pudo guardar esta configuración de comisión. Inténtalo de nuevo.',
    'screen.HardwareFirstRun.passwordMismatch': 'Las contraseñas no coinciden.',
    'screen.PairPartnerWallet.addRecoveryWalletFailed': 'No se pudo añadir la frase de recuperación como cartera.',
    'screen.PairPartnerWallet.addWalletUnavailable': 'No se puede añadir una cartera en este entorno.',
    'screen.PairPartnerWallet.codeBuildFailed': 'No se pudo crear el código de emparejamiento de esta cartera.',
    'screen.PairPartnerWallet.pairingFailed': 'No se pudieron emparejar las dos carteras.',
    'screen.PairPartnerWallet.pairingUnavailable': 'El emparejamiento de carteras no está disponible en este entorno.',
};

export default messages;
