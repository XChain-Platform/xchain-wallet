// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'airdrop.reviewAirdrop': 'Revisar distribución',
    'airdrop.title.reviewTokenList': 'Revisar lista de tokens',
    'airdrop.title.reviewAddressList': 'Revisar lista de direcciones',
    'airdrop.title.waitingForIndex': 'Esperando a que se indexe la lista',
    'airdrop.title.complete': 'Distribución completada',
    'airdrop.title.compose': 'Distribuir tokens',
    'airdrop.picker.selectToken': 'Seleccionar token',
    'airdrop.picker.addToken': 'Añadir un token',
    'airdrop.picker.chooseList': 'Elegir una lista',
    'airdrop.summary.existingList': 'lista existente',
    'airdrop.summary.holders': 'titulares de {count} {count, plural, one {token} other {tokens}}',
    'airdrop.summary.addresses': '{count} {count, plural, one {dirección} other {direcciones}}',
    'airdrop.summary.each': '{amount} {tick} para cada uno',
    'airdrop.action.reviewRecipients': 'Revisar destinatarios',
    'airdrop.otherChain.paidNotice': 'Antes de aprobar: {count, plural, one {# dirección} other {# direcciones}} de esta lista {count, plural, one {pertenece} other {pertenecen}} a otra red de monedas. La red igualmente {count, plural, one {le acredita} other {les acredita}} esta distribución y te cobra por {count, plural, one {ella} other {ellas}}.',
    'airdrop.from.networkHelp': 'La cadena donde se registra la distribución. Tu dirección de origen, el token, los destinatarios y las comisiones están en esta red.',
    'airdrop.from.addressHelp': 'La dirección que envía la distribución. Debe contener el token y paga las comisiones.',
    'airdrop.section.airdrop': 'Distribución',
    'airdrop.file.label': 'Archivo de destinatarios (CSV o TXT)',
    'airdrop.file.help': 'Un archivo CSV o de texto con direcciones, una por línea o separadas por comas. Sus direcciones rellenan el cuadro Destinatarios de arriba, donde puedes comprobarlas antes de publicar.',
    'airdrop.file.inputLabel': 'Subir CSV de direcciones',
    'airdrop.ticksFile.label': 'Archivo de tokens (CSV o TXT)',
    'airdrop.ticksFile.help': 'Un archivo CSV o de texto con identificadores de tokens, uno por línea. Sus tokens rellenan el cuadro Tokens de arriba, donde puedes comprobarlos antes de publicar.',
    'airdrop.ticksFile.inputLabel': 'Subir CSV de tokens',
    'airdrop.ticksFile.badLines': '{count} {count, plural, one {línea no contiene} other {líneas no contienen}} un nombre de token:',
    'airdrop.ticksFile.badLine': 'Línea {line}:',
};

export default messages;
