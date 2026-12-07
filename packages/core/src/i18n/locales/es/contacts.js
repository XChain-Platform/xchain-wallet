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
    'contacts.profile.kind.postal': 'Dirección postal',
    'contacts.profile.kind.birthday': 'Cumpleaños',
    'contacts.profile.label.mobile': 'Móvil',
    'contacts.profile.label.home': 'Casa',
    'contacts.profile.label.work': 'Trabajo',
    'contacts.profile.label.shipping': 'Envío',
    'contacts.profile.label.billing': 'Facturación',
    'contacts.profile.label.other': 'Otro',
    'contacts.profile.postal.recipient': 'Destinatario',
    'contacts.profile.postal.street': 'Calle',
    'contacts.profile.postal.extended': 'Apartamento, unidad o planta',
    'contacts.profile.postal.locality': 'Ciudad',
    'contacts.profile.postal.region': 'Estado o región',
    'contacts.profile.postal.postalCode': 'Código postal',
    'contacts.profile.postal.country': 'País',
    'contacts.profile.birthday.day': 'Día',
    'contacts.profile.birthday.month': 'Mes',
    'contacts.profile.birthday.year': 'Año',
    'contacts.profile.help.website': 'Introduce la dirección del sitio web de este contacto.',
    'contacts.profile.help.birthdayDay': 'Elige el día del cumpleaños de este contacto.',
    'contacts.profile.help.birthdayMonth': 'Elige el mes del cumpleaños de este contacto.',
    'contacts.profile.help.birthdayYear': 'Introduce el año de nacimiento de este contacto o déjalo vacío.',
    'contacts.profile.help.postalType': 'Elige cómo se clasifica esta dirección postal.',
    'contacts.profile.help.postalLine': 'Introduce esta parte de la dirección postal de este contacto.',
    'contacts.profile.help.postalCountry': 'Elige el país de esta dirección postal.',
    'contacts.profile.help.valueType': 'Elige cómo se clasifica este número de teléfono o dirección de correo electrónico.',
    'contacts.profile.help.value': 'Introduce el número de teléfono o la dirección de correo electrónico de este contacto.',
    'contacts.profile.addField': 'Añadir campo',
    'contacts.profile.addFieldHelp':
        'Añade un teléfono, correo electrónico, dirección postal, sitio web o cumpleaños. Todos pueden eliminarse después.',
    'contacts.profile.remove':
        'Eliminar {kind, select, phone {teléfono} email {correo electrónico} postal {dirección postal} website {sitio web} birthday {cumpleaños} other {campo}}',
    'contacts.profile.error.phone': 'Introduce un número de teléfono con al menos 3 dígitos.',
    'contacts.profile.error.email': 'Introduce una dirección de correo electrónico como name@example.com.',
    'contacts.profile.error.website': 'Introduce una dirección web que empiece por http:// o https://.',
    'contacts.profile.error.birthday': 'Elige un día y un mes válidos.',
    'contacts.profile.error.postalEmpty': 'Completa al menos una línea de esta dirección postal.',
    'contacts.profile.error.tooLong': 'Limita este campo a {max, number} caracteres.',
    'contacts.profile.error.needsDetail': 'Añade una dirección o un dato de contacto.',
    'contacts.profile.view.contactInfo': 'Información de contacto',
    'contacts.profile.editLine': 'Cambia el nombre, el icono, las notas y la información de contacto',
    'contacts.exportCard.action': 'Exportar tarjeta de contacto',
    'contacts.exportCard.actionLine': 'Guarda este contacto como archivo vCard',
    'contacts.exportCard.title': 'Exportar tarjeta de contacto',
    'contacts.exportCard.includeCrypto': 'Incluir direcciones de criptomonedas',
    'contacts.exportCard.includeCryptoLine': 'Otras aplicaciones las ignoran; esta cartera vuelve a leerlas',
    'contacts.exportCard.notEncrypted':
        'Este archivo no está cifrado. Cualquiera que lo abra puede leer todos sus campos.',
    'contacts.settings.vcardFile': 'Archivo vCard',
    'contacts.settings.csvAddressesOnly':
        'CSV solo guarda nombres y direcciones de criptomonedas. Elige vCard o JSON para conservar teléfonos, correos electrónicos y direcciones postales.',
    'contacts.settings.exportRowLine': 'Como JSON, CSV o vCard',
    'contacts.settings.importRowLine': 'Archivo JSON, CSV o vCard',
    'contacts.import.title': 'Revisar importación',
    'contacts.import.summary':
        '{found, plural, one {Se ha encontrado # contacto} other {Se han encontrado # contactos}}: nuevos: {added, number}, por combinar: {merged, number} y ya guardados: {saved, number}.',
    'contacts.import.fields':
        '{kept, plural, one {# campo conservado} other {# campos conservados}}; descartados: {dropped, number}.',
    'contacts.import.status.new': 'Nuevo',
    'contacts.import.status.merge': 'Se combinará',
    'contacts.import.status.duplicate': 'Duplicado',
    'contacts.import.include': 'Importar este contacto',
    'contacts.import.mergeInto': 'Combinar con {name}',
    'contacts.import.keepBoth': 'Conservar ambos',
    'contacts.import.addsAddress': 'Añade una dirección de criptomonedas',
    'contacts.import.addsFields': 'Añade {count, plural, one {# campo} other {# campos}}',
    'contacts.import.photos': 'Fotos de contactos',
    'contacts.import.photosLine': 'Conservar la foto que incluye cada contacto',
    'contacts.import.submit': 'Importar contactos',
    'contacts.import.done':
        '{count, plural, one {# contacto importado} other {# contactos importados}}.',
    'contacts.import.couldNotSave':
        '{count, plural, one {No se pudo guardar # contacto} other {No se pudieron guardar # contactos}}.',
    'contacts.import.tooMany':
        'Este archivo contiene más de {max, number} contactos. Divídelo e importa cada parte.',
    'contacts.import.noneFound': 'No se encontraron contactos en este archivo.',
    'contacts.import.refused':
        '{count, plural, one {No se pudo leer # tarjeta} other {No se pudieron leer # tarjetas}}.',
    'contacts.import.unreadable': 'No se pudo leer este contacto.',
    'contacts.picker.open': 'Elegir entre los contactos del teléfono',
};

export default messages;
