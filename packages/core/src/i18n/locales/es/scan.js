const messages = {
    'scan.scannerAlt': 'Escanear un código QR',
    'scan.routing': 'Escaneado, abriendo…',
    'scan.pasteLabel': 'O pégalo aquí',
    'scan.pastePlaceholder': 'xchain:… / bitcoin:… / dirección / código de transacción',
    'scan.classifyPaste': 'Usar texto pegado',
    'scan.error.pasteEmpty': 'Pega algo primero.',
    'scan.error.unknownXchainIntent': 'Este enlace de XChain no es compatible. Comprueba el enlace e inténtalo de nuevo.',
    'scan.error.paymentRequest': 'Esta solicitud de pago no corresponde a una red compatible ni a una dirección válida. Comprueba la solicitud y vuelve a escanearla, o pega la dirección.',
    'scan.error.wif': 'Esto es una clave privada. Abre Importar cartera, elige Clave privada y escanéala allí.',
    'scan.error.mnemonic': 'Esto es una frase de recuperación. Abre Importar cartera, elige Frase de recuperación y escanéala allí.',
    'scan.error.xcwChunk': 'Se escaneó la parte {n} de {total} de un código QR de varios fotogramas. Abre la pantalla que solicitó este código y captura allí todos los fotogramas.',
    'scan.error.transactionHex': 'Esto es una transacción firmada. Abre Transmitir transacción y escanéala o pégala allí.',
    'scan.error.backupPointer': 'Esto es un código de copia de seguridad cifrada. Guarda el archivo de copia al que apunta, abre Importar cartera, elige Copia y selecciona ese archivo.',
    'scan.error.pairingCode': 'Esto es un código de vinculación de cartera. Abre Ajustes, Avanzado, Usar otro teléfono como firmante y escanéalo allí.',
    'scan.error.unknown': 'Este código QR contiene texto que la cartera no sabe usar. Escanea un código de pago o de transacción compatible, o pégalo abajo.',
};

export default messages;
