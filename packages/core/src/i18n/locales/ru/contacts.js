// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'contacts.profile.kind.postal': 'Почтовый адрес',
    'contacts.profile.kind.birthday': 'Дата рождения',
    'contacts.profile.label.mobile': 'Мобильный',
    'contacts.profile.label.home': 'Домашний',
    'contacts.profile.label.work': 'Рабочий',
    'contacts.profile.label.shipping': 'Для доставки',
    'contacts.profile.label.billing': 'Для выставления счетов',
    'contacts.profile.label.other': 'Другой',
    'contacts.profile.postal.recipient': 'Получатель',
    'contacts.profile.postal.street': 'Улица',
    'contacts.profile.postal.extended': 'Квартира, офис или этаж',
    'contacts.profile.postal.locality': 'Город',
    'contacts.profile.postal.region': 'Штат или регион',
    'contacts.profile.postal.postalCode': 'Почтовый индекс',
    'contacts.profile.postal.country': 'Страна',
    'contacts.profile.birthday.day': 'День',
    'contacts.profile.birthday.month': 'Месяц',
    'contacts.profile.birthday.year': 'Год',
    'contacts.profile.help.website': 'Введите адрес сайта этого контакта.',
    'contacts.profile.help.birthdayDay': 'Выберите день рождения этого контакта.',
    'contacts.profile.help.birthdayMonth': 'Выберите месяц рождения этого контакта.',
    'contacts.profile.help.birthdayYear': 'Введите год рождения этого контакта или оставьте поле пустым.',
    'contacts.profile.help.postalType': 'Выберите категорию для этого почтового адреса.',
    'contacts.profile.help.postalLine': 'Введите эту часть почтового адреса контакта.',
    'contacts.profile.help.postalCountry': 'Выберите страну для этого почтового адреса.',
    'contacts.profile.help.valueType': 'Выберите категорию для этого номера телефона или адреса электронной почты.',
    'contacts.profile.help.value': 'Введите номер телефона или адрес электронной почты этого контакта.',
    'contacts.profile.addField': 'Добавить поле',
    'contacts.profile.addFieldHelp':
        'Добавляет номер телефона, адрес электронной почты, почтовый адрес, сайт или дату рождения. Каждое поле можно снова удалить.',
    'contacts.profile.remove':
        'Удалить {kind, select, phone {телефон} email {адрес электронной почты} postal {почтовый адрес} website {сайт} birthday {дату рождения} other {поле}}',
    'contacts.profile.error.phone': 'Введите номер телефона как минимум с 3 цифрами.',
    'contacts.profile.error.email': 'Введите адрес электронной почты, например name@example.com.',
    'contacts.profile.error.website': 'Введите адрес сайта, начинающийся с http:// или https://.',
    'contacts.profile.error.birthday': 'Выберите допустимые день и месяц.',
    'contacts.profile.error.postalEmpty': 'Заполните хотя бы одну строку этого почтового адреса.',
    'contacts.profile.error.tooLong': 'Используйте не более {max, number} символов.',
    'contacts.profile.error.needsDetail': 'Добавьте криптоадрес или контактные данные.',
    'contacts.profile.view.contactInfo': 'Контактные данные',
    'contacts.profile.editLine': 'Изменить имя, значок, заметки и контактные данные',
    'contacts.exportCard.action': 'Экспортировать карточку контакта',
    'contacts.exportCard.actionLine': 'Сохранить этот контакт в файле vCard',
    'contacts.exportCard.title': 'Экспорт карточки контакта',
    'contacts.exportCard.includeCrypto': 'Включить криптоадреса',
    'contacts.exportCard.includeCryptoLine': 'Другие приложения их игнорируют, а этот кошелёк считывает их при импорте',
    'contacts.exportCard.notEncrypted':
        'Этот файл не зашифрован. Любой, кто его откроет, сможет прочитать все его поля.',
    'contacts.settings.vcardFile': 'Файл vCard',
    'contacts.settings.csvAddressesOnly':
        'CSV содержит только имена и криптоадреса. Выберите vCard или JSON, чтобы сохранить номера телефонов, адреса электронной почты и почтовые адреса.',
    'contacts.settings.exportRowLine': 'В формате JSON, CSV или vCard',
    'contacts.settings.importRowLine': 'Файл JSON, CSV или vCard',
    'contacts.import.title': 'Проверка импорта',
    'contacts.import.summary':
        '{found, plural, one {Найден # контакт} few {Найдено # контакта} many {Найдено # контактов} other {Найдено # контакта}}: новых: {added, number}, для объединения: {merged, number}, уже сохранено: {saved, number}.',
    'contacts.import.fields':
        '{kept, plural, one {Оставлено # поле} few {Оставлено # поля} many {Оставлено # полей} other {Оставлено # поля}}, отброшено: {dropped, number}.',
    'contacts.import.status.new': 'Новый',
    'contacts.import.status.merge': 'Объединение',
    'contacts.import.status.duplicate': 'Дубликат',
    'contacts.import.include': 'Импортировать этот контакт',
    'contacts.import.mergeInto': 'Объединить с контактом {name}',
    'contacts.import.keepBoth': 'Сохранить оба контакта',
    'contacts.import.addsAddress': 'Добавляет криптоадрес',
    'contacts.import.addsFields':
        'Добавляет {count, plural, one {# поле} few {# поля} many {# полей} other {# поля}}',
    'contacts.import.photos': 'Фотографии контактов',
    'contacts.import.photosLine': 'Сохранить фотографию из каждого контакта',
    'contacts.import.submit': 'Импортировать контакты',
    'contacts.import.done':
        '{count, plural, one {Импортирован # контакт} few {Импортировано # контакта} many {Импортировано # контактов} other {Импортировано # контакта}}.',
    'contacts.import.couldNotSave':
        '{count, plural, one {Не удалось сохранить # контакт} few {Не удалось сохранить # контакта} many {Не удалось сохранить # контактов} other {Не удалось сохранить # контакта}}.',
    'contacts.import.tooMany':
        'В этом файле больше {max, number} контактов. Разделите его на части и импортируйте каждую из них.',
    'contacts.import.noneFound': 'В этом файле не найдено контактов.',
    'contacts.import.refused':
        '{count, plural, one {Не удалось прочитать # карточку} few {Не удалось прочитать # карточки} many {Не удалось прочитать # карточек} other {Не удалось прочитать # карточки}}.',
    'contacts.import.unreadable': 'Не удалось прочитать этот контакт.',
    'contacts.picker.open': 'Выбрать из контактов телефона',
};

export default messages;
