// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'createWallet.backToPreviousStep': 'Volver al paso anterior',
    'createWallet.walletCreationStatus': 'Estado de creación de la cartera',
    'createWallet.step3Of3': 'Paso 3 de 3',
    'createWallet.createWallet': 'Crear cartera',
    'createWallet.walletAlreadyCreated': 'La cartera ya está creada',
    'createWallet.staleWindowNotice': 'La frase semilla mostrada en esta ventana no se guardó porque otra ventana creó una cartera. No anotes nada de esta ventana.',
    'createWallet.verifyRecoveryPhrase': 'Verificar frase semilla',
    'createWallet.word': 'Palabra {p}',
    'createWallet.wordHelp': 'La palabra número {p} de la frase semilla que acabas de anotar, escrita exactamente igual.',
    'createWallet.step2Of3': 'Paso 2 de 3',
    'createWallet.copyingIsDisabledToKeep': 'La copia está desactivada para que tu frase semilla no llegue a portapapeles compartidos.',
    'createWallet.iHaveSavedMyRecovery': 'He guardado mi frase semilla de forma segura.',
    'createWallet.revealPhraseFirst': 'Muestra primero tu frase.',
    'createWallet.tickSavedFirst': 'Marca esta casilla cuando hayas guardado tu frase.',
    'createWallet.savedPhraseHelp': 'Confirma que anotaste la frase semilla en un lugar seguro. A continuación, escribirás algunas palabras para demostrarlo.',
    'createWallet.step1Of3': 'Paso 1 de 3',
    'createWallet.walletNameHelp': 'El nombre con el que se muestra esta cartera en este dispositivo. Puedes cambiarlo más adelante.',
    'createWallet.passwordAdvice': 'Tu contraseña cifra esta cartera en este dispositivo. Si la olvidas, puedes restaurar la cartera con la frase semilla que se muestra a continuación. Debe tener al menos {MIN_PASSWORD_LENGTH} caracteres; usa una contraseña exclusiva y recuerda que una más larga es más segura.',
    'createWallet.confirmPasswordHelp': 'Vuelve a escribir la misma contraseña para que un error tipográfico nunca te deje fuera.',
    'createWallet.recoveryPhraseLengthHelp': 'El número de palabras de tu frase semilla. Ambas opciones son seguras; 12 palabras se anotan y comprueban más rápido.',
    'createWallet.confirmPassphraseHelp': 'Vuelve a escribir la frase de contraseña adicional. Debe coincidir exactamente, incluidas mayúsculas y espacios.',
    'createWallet.useABip39PassphraseAdvanced': 'Usar una frase de contraseña adicional',
    'createWallet.extraPassphraseTitle': 'Frase de contraseña adicional',
    'createWallet.extraPassphraseOn': 'Activada',
    'createWallet.extraPassphraseOff': 'Desactivada',
    'createWallet.thisExtraSecretCombinesWith': 'Este secreto adicional se combina con tu frase semilla para crear una cartera distinta y debe coincidir exactamente al restaurarla. Las carteras físicas lo gestionan en el dispositivo.',
    'createWallet.saveThisPassphraseSeparatelyFrom': 'Guarda esta frase de contraseña separada de tu frase semilla. Necesitas ambas para restaurar esta cartera. No se puede restablecer ni recuperar; si falta o se escribe mal, se abrirá otra cartera sin avisar. Las mayúsculas y los espacios importan.',
    'createWallet.requiredWhenEnabled': 'Obligatoria cuando está activada.',
    'createWallet.recoveryPhraseLength': 'Longitud de la frase semilla',
    'createWallet.xchainPlatformIsEncryptingYour': 'XChain Platform está cifrando tu cartera con tu contraseña. En algunos dispositivos puede tardar un minuto. Mantén la aplicación abierta.',
    'createWallet.showRecoveryPhraseTitle': 'Mostrar frase semilla',
    'createWallet.showRecoveryPhrasePasswordHelp': 'La contraseña que desbloquea esta cartera en este dispositivo. Introdúcela y pulsa Mostrar; la frase semilla solo aparecerá cuando se verifique.',
    'createWallet.recoveryPhraseScreenShare': 'Si estás compartiendo o grabando la pantalla, detente ahora.',
    'createWallet.recoveryPhraseNotice': 'Anota estas palabras, guárdalas sin conexión y no las compartas nunca con nadie.',
    'createWallet.enterTheExtraPassphraseOrUncheck': 'Introduce la frase de contraseña adicional o desmarca la casilla para crear una cartera sin ella.',
    'createWallet.extraPassphrasesDoNotMatch': 'Las frases de contraseña adicionales no coinciden.',
};

export default messages;
