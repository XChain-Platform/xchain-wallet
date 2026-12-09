// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'gatedPublish.title': 'Contenido restringido · {tick}',
    'gatedPublish.watcherSavedKey':
        'La clave del paquete está guardada en esta cartera. Firma la transacción en el teléfono que firma por esta cartera y luego transmítela desde una cartera que pueda enviarla a la red.',
    'gatedPublish.queuedWhat': 'publicación de archivo restringido',
    'gatedPublish.success': 'Archivo cifrado publicado',
    'gatedPublish.transaction': 'Transacción:',
    'gatedPublish.packKeyHash': 'Hash de la clave del paquete:',
    'gatedPublish.successHint.beforeToken':
        'La clave de descifrado se guarda en esta cartera y se registra en la cadena cifrada para tu propia dirección. Quien reciba',
    'gatedPublish.successHint.afterToken':
        'mediante un envío normal obtiene la clave automáticamente. Para añadir más archivos que se desbloqueen juntos, vuelve a publicar y elige este paquete.',
    'gatedPublish.pack.new': 'Paquete nuevo (clave nueva)',
    'gatedPublish.previewAlt': 'Vista previa de {file}',
    'gatedPublish.fileMetadata': '{name} · {bytes} · {type}',
    'gatedPublish.pack': 'Paquete',
    'gatedPublish.unlockThreshold': 'Umbral de desbloqueo',
    'gatedPublish.permanentHint':
        'Permanente: los bytes cifrados quedan en la cadena para siempre y la restricción no se puede quitar después, solo volver a compartir la clave. Una sola transacción publica el archivo y registra tu copia de recuperación de la clave; no hay ningún momento sin clave.',
    'gatedPublish.watcherHint':
        'Otro teléfono firma por esta cartera: esto le prepara la transacción. La clave del paquete se queda en esta cartera de todos modos.',
    'gatedPublish.gatedContent': 'Contenido restringido',
    'gatedPublish.fromHelp':
        'Solo el propietario actual de este token puede publicar archivos restringidos para él.',
    'gatedPublish.tokens.noneTitle': 'No tienes tokens propios',
    'gatedPublish.tokens.noneBody':
        'Solo los tokens que posees pueden publicar archivos restringidos para sus titulares.',
    'gatedPublish.tokens.lookupFailed':
        'No se pudieron consultar todos los tokens que posees. El token de acceso actual sigue disponible.',
    'gatedPublish.tokens.lookupPartial':
        'Fallaron algunas comprobaciones de titularidad de tokens. Puede que la lista de tokens esté incompleta.',
    'gatedPublish.formHint.beforeToken': 'Publica un archivo que solo puede leer quien tenga',
    'gatedPublish.formHint.afterToken':
        'en su cartera. El archivo se cifra antes de llegar a la red; la clave viaja automáticamente con cada envío normal del token.',
    'gatedPublish.fileLimit': 'Archivo (hasta {bytes})',
    'gatedPublish.fileToPublish': 'Archivo que publicar',
    'gatedPublish.titleField': 'Título',
    'gatedPublish.titleHelp':
        'Añade un título opcional que verán los titulares del token junto con el archivo cifrado.',
    'gatedPublish.noThreshold': 'Sin umbral',
    'gatedPublish.thresholdHint':
        'Los titulares necesitan al menos esta cantidad de {tick} tras un envío para recibir la clave de desbloqueo. Es un bloqueo de primer acceso, no una protección contra copias: quien alguna vez obtuvo la clave la conserva, aunque después tenga menos.',
    'gatedPublish.pack.add': 'Añadir a un paquete',
    'gatedPublish.pack.unlockTogether': '(los archivos de este paquete se desbloquean juntos)',
    'gatedPublish.pack.loading': 'Cargando paquetes reutilizables…',
    'gatedPublish.pack.empty':
        'Los archivos publicados en un mismo paquete comparten una única clave y se desbloquean juntos.',
    'gatedPublish.noAddress': 'Ninguna dirección de esta cartera puede publicar para {tick} en esta red.',
    'gatedPublish.sectionFile': 'Archivo',
    'gatedPublish.sectionAccess': 'Acceso',
    'gatedPublish.confirmNotice':
        'El archivo cifrado queda en la cadena de bloques para siempre, y solo los titulares de {tick} pueden desbloquearlo.',
    'gatedPublish.tokenHelp':
        'El token cuyos titulares pueden desbloquear este archivo. Solo se muestran los tokens que posees.',
    'gatedPublish.tokens.pickToken': 'Elige el token cuyos titulares pueden desbloquear este archivo.',
    'gatedPublish.tokens.noneSummary': 'Restringido',
    'gatedPublish.tokens.lookingUp': 'Buscando los tokens que posees…',
    'gatedPublish.tokens.lookupUnavailable': 'Esta cartera no puede consultar tokens para publicar contenido restringido.',
    'gatedPublish.tokens.lookupFailedNoToken':
        'No se pudieron consultar los tokens para publicar contenido restringido. Comprueba tu conexión y vuelve a abrir esta pantalla.',
    'gatedPublish.tokens.noneToGate':
        'Solo el propietario de un token puede publicar archivos restringidos para él, así que crea primero un token y luego publica contenido restringido para sus titulares.',
    'gatedPublish.formHint.noToken':
        'Publica un archivo que solo puedan leer los titulares del token que elijas. El archivo se cifra antes de llegar a la red; la clave viaja automáticamente con cada envío normal del token.',
    'gatedPublish.carriedTooLarge':
        'Este archivo pesa {bytes}; con este título y esta nota, un archivo cifrado puede pesar como máximo {max}. Elige un archivo más pequeño o publícalo como Público.',
    'gatedPublish.networkHelp': 'La red en la que se publica el archivo; un archivo restringido por token se publica en la red del token de acceso.',
    'gatedPublish.multipartFallback': 'No se pudo continuar la subida por partes.',
    'gatedPublish.multipartFailure.fileBytesAmbiguous':
        'La subida recibió el archivo en dos formatos. Vuelve a elegir el archivo.',
    'gatedPublish.multipartFailure.fileRawDataTooLarge':
        'Este archivo es demasiado grande para enviarlo en una sola transacción.',
    'gatedPublish.multipartFailure.fileSourceAmbiguous':
        'La subida recibió dos orígenes de archivo. Vuelve a elegir el archivo.',
    'gatedPublish.multipartFailure.fileRefResolverMissing':
        'Esta cartera no puede abrir el archivo elegido para una subida por partes.',
    'gatedPublish.multipartFailure.fileRefMissing':
        'El archivo elegido ya no está disponible. Vuelve a elegirlo.',
    'gatedPublish.multipartFailure.fileMultipartSizesInvalid':
        'Esta red no puede estimar la subida por partes.',
    'gatedPublish.multipartFailure.fileUploadNotFound':
        'Esta subida ya no está guardada.',
    'gatedPublish.multipartFailure.fileUploadWalletMismatch':
        'Cambia a la cartera que inició esta subida.',
    'gatedPublish.multipartFailure.gateIvInvalid':
        'No se pudo preparar el archivo cifrado. Vuelve a elegir el archivo.',
    'gatedPublish.multipartFailure.gatedBytesTooLarge':
        'Este archivo cifrado es demasiado grande para una subida por partes.',
    'gatedPublish.multipartFailure.originalBytesTooLarge':
        'Este archivo es demasiado grande para una subida por partes.',
    'gatedPublish.multipartFailure.tooManyParts':
        'Este archivo necesitaría demasiadas partes de subida.',
    'gatedPublish.multipartFailure.emptyFile':
        'Elige un archivo que no esté vacío.',
    'gatedPublish.multipartFailure.storedBytesTooLarge':
        'El archivo preparado es demasiado grande para una subida por partes.',
    'gatedPublish.multipartFailure.partSourceReadInvalid':
        'No se pudo leer el archivo elegido. Vuelve a elegirlo.',
    'gatedPublish.multipartFailure.streamGatedUnsupported':
        'Este archivo cifrado no puede usar el método de subida elegido.',
    'gatedPublish.multipartFailure.deflateFailed':
        'No se pudo comprimir el archivo para subirlo.',
    'gatedPublish.multipartFailure.partDigestChanged':
        'El archivo elegido cambió durante la subida. Vuelve a elegirlo.',
};

export default messages;
