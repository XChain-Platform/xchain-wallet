// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.AppearanceSection.saveFailed': 'No se pudo guardar la configuración de apariencia. Inténtalo de nuevo.',
    'screen.BetFeedDetail.ownerCannotBuy': 'Administras este mercado, por lo que no puedes comprar una posición en él. Esta regla existe porque un oráculo que pudiera comprar su propio resultado decidiría el resultado.',
    'screen.BetFeedDetail.pendingOracleBody': 'El oráculo del mercado debe publicar el resultado ganador antes de que termine el plazo de reembolso. Los pagos se liquidan automáticamente cuando se registra el resultado; los participantes no presentan una reclamación.',
    'screen.BetFeedDetail.stakeHelp': 'Cuánto comprar de este resultado. El importe compra una parte del bote que cada compra posterior vuelve a repartir, y los pagos se redondean hacia abajo. Una vez confirmada, una posición no se puede cancelar ni mover a otro resultado.',
    'screen.CreateOrderForm.createError': 'No se pudo crear la orden. Comprueba los datos e inténtalo de nuevo.',
    'screen.CreateOrderForm.memoSeparatorsError': 'La nota no puede contener "|" ni ";".',
    'screen.KeyboardSection.resetAllFailed': 'No se pudieron restablecer los atajos. Inténtalo de nuevo.',
    'screen.KeyboardSection.resetFailed': 'No se pudo restablecer este atajo. Inténtalo de nuevo.',
    'screen.KeyboardSection.saveFailed': 'No se pudo guardar este atajo. Inténtalo de nuevo.',
    'screen.ThisWalletSection.passwordChangedBiometricRetireFailed': 'Se cambió la contraseña de la cartera, pero no se pudo desactivar el desbloqueo biométrico. Desactívalo en Ajustes y vuelve a activarlo con la contraseña nueva.',
    'screen.ThisWalletSection.passwordChangeFailed': 'No se pudo cambiar la contraseña de la cartera.',
    'screen.ThisWalletSection.publicKeyExportFailed': 'No se pudieron exportar las claves públicas extendidas de esta cartera.',
    'screen.receive.qrCopyFailed': 'No se pudo copiar el código QR. El acceso al portapapeles no está disponible.',
    'screen.receive.qrCopyFallback': 'No se pudo copiar el código QR, así que se copió el enlace de pago.',
};

export default messages;
