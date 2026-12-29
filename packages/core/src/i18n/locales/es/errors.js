// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'offline.empty.title': 'No tienes conexión',
    'reachability.notice.offline': 'No tienes conexión. Parte de la información puede estar desactualizada.',
    'loading.opening': 'Abriendo tu cartera',
    'loading.failure.title': 'Cartera no disponible',
    'loading.error.body': 'Los datos de tu cartera están seguros y no han cambiado. Inténtalo de nuevo o reinicia la aplicación.',
    'routeNotFound.title': 'Página no encontrada',
    'routeNotFound.emptyTitle': 'Esa página no está aquí',
    'routeNotFound.body': 'Esta página no existe o ya no está disponible.',
    'vaultUnavailable.title': 'No se pudo abrir tu cartera',
    'vaultUnavailable.locked.body': 'Tu cartera sigue almacenada en este dispositivo, pero no se pudo leer porque el almacenamiento seguro permanece bloqueado hasta que desbloquees el propio dispositivo.',
    'vaultUnavailable.corrupt.body': 'Tu cartera sigue almacenada en este dispositivo, pero no se pudo leer porque el archivo guardado está dañado. Volver a intentarlo no lo reparará.',
    'vaultUnavailable.unavailable.body': 'Tu cartera sigue almacenada en este dispositivo, pero no se pudo leer porque no se pudo acceder al almacenamiento seguro. Normalmente es algo temporal.',
    'vaultUnavailable.evicted.body': 'Los datos cifrados de tu cartera ya no están almacenados en este navegador porque este los eliminó. La cartera no los eliminó: los navegadores pueden borrar los datos de sitios cuando queda poco espacio, cuando está activado un ajuste de borrado al salir o de privacidad, cuando se ejecuta una herramienta de limpieza y, en Safari, tras siete días sin visitar el sitio. Instala la aplicación de cartera o añade este sitio a la pantalla de inicio para evitar que vuelva a ocurrir.',
    'vaultUnavailable.recoverySafe': 'Tu frase semilla sigue conservándolo todo.',
    'vaultUnavailable.blockchainSafe': 'Tus monedas viven en la cadena de bloques, no en esta aplicación. Lo almacenado aquí es solo una copia, y tu frase semilla la restaura en este dispositivo o en cualquier otro.',
    'vaultUnavailable.actions.label': 'Acciones de recuperación',
    'vaultUnavailable.actions.retry.title': 'Intentar de nuevo',
    'vaultUnavailable.actions.retry.description': 'Volver a abrir la cartera en este dispositivo',
    'vaultUnavailable.actions.restore.title': 'Restaurar desde una frase semilla o copia de seguridad',
    'vaultUnavailable.actions.restore.description': 'Borrar los datos ilegibles e importar de nuevo tu cartera',
    'vaultUnavailable.actions.reset.title': 'Restablecer esta cartera',
    'vaultUnavailable.actions.reset.description': 'Terminar el restablecimiento e importar de nuevo tu cartera',
    'vaultUnavailable.wipeWarning': 'No hagas esto a menos que tengas a mano tu frase semilla o un archivo de copia de seguridad cifrado.',
    'vaultUnavailable.wipeConfirm': 'Escribe WIPE para confirmar',
    'vaultUnavailable.removeDamagedDataRegion': 'Eliminar los datos dañados de la cartera',
    'vaultUnavailable.removeDamagedDataBody': 'Esto elimina de este dispositivo los datos dañados de la cartera para que puedas volver a importarla. No cambia nada en la cadena de bloques. Sin tu frase semilla, no se puede deshacer.',
    'vaultUnavailable.removeDamagedDataAction': 'Eliminar datos dañados',
    'vaultUnavailable.removeDamagedDataFailed': 'No se pudieron eliminar los datos dañados de la cartera. Inténtalo de nuevo o reinicia la aplicación y vuelve a intentarlo.',
    'vaultUnavailable.clearOldWalletRegion': 'Borrar lo que queda de la cartera antigua',
    'vaultUnavailable.clearOldWalletBody': 'Esto borra de este dispositivo el registro restante de la cartera antigua para que puedas volver a importarla desde su frase semilla. No cambia nada en la cadena de bloques. Si prefieres comprobar primero si los datos reaparecen, usa Intentar de nuevo.',
    'vaultUnavailable.clearOldWalletAction': 'Borrar y empezar de nuevo',
    'vaultUnavailable.clearOldWalletFailed': 'No se pudieron borrar los datos de la cartera antigua. Inténtalo de nuevo o reinicia la aplicación y vuelve a intentarlo.',
    'vaultUnavailable.incomplete.title': 'Los datos de esta cartera están incompletos',
    'vaultUnavailable.incomplete.body': 'Falta una parte de la cartera almacenada en este dispositivo, así que no se puede abrir ni se puede configurar una cartera nueva sobre lo que queda. Un restablecimiento interrumpido puede dejarla así.',
    'vaultUnavailable.incomplete.nextStep': 'Restablece esta cartera y luego restáurala desde tu frase semilla o una copia de seguridad cifrada.',
    'vaultUnavailable.incomplete.reset': 'Restablecer esta cartera',
    'vaultUnavailable.incomplete.region': 'Borrar lo que queda de esta cartera',
    'vaultUnavailable.incomplete.note': 'Esto borra lo que queda de la cartera en este dispositivo para que puedas restaurarla desde su frase semilla o una copia de seguridad cifrada. No cambia nada en la cadena de bloques.',
    'vaultUnavailable.incomplete.failed': 'No se pudo restablecer esta cartera. Inténtalo de nuevo o reinicia la aplicación y vuelve a intentarlo.',
    'encoder.trackerNotReady':
        'El servicio que registra tu saldo disponible aún se está poniendo al día; este retraso es nuestro, no un problema de tu cartera ni de tu dirección. No se firmó, envió ni gastó nada. Espera un momento e inténtalo de nuevo.',
    'encoder.trackerCatchingUp':
        'El servicio que registra tu saldo disponible aún se está poniendo al día. Este retraso es nuestro, no un problema de tu cartera ni de tu dirección. Espera un momento e inténtalo de nuevo.',
};

export default messages;
