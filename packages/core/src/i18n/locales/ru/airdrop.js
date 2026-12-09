// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'airdrop.reviewAirdrop': 'Проверить раздачу токенов',
    'airdrop.title.reviewTokenList': 'Проверить список токенов',
    'airdrop.title.reviewAddressList': 'Проверить список адресов',
    'airdrop.title.waitingForIndex': 'Ожидание индексации списка',
    'airdrop.title.complete': 'Раздача токенов завершена',
    'airdrop.title.compose': 'Раздать токены',
    'airdrop.picker.selectToken': 'Выбрать токен',
    'airdrop.picker.addToken': 'Добавить токен',
    'airdrop.picker.chooseList': 'Выбрать список',
    'airdrop.summary.existingList': 'существующий список',
    'airdrop.summary.holders': 'держатели {count} {count, plural, one {токена} other {токенов}}',
    'airdrop.summary.addresses': '{count} {count, plural, one {адрес} other {адресов}}',
    'airdrop.summary.each': 'по {amount} {tick}',
    'airdrop.action.reviewRecipients': 'Проверить получателей',
    'airdrop.otherChain.paidNotice': 'Перед одобрением: {count, plural, one {# адрес} other {# адресов}} в этом списке {count, plural, one {относится} other {относятся}} к другой сети монеты. Сеть всё равно зачислит раздачу {count, plural, one {на него} other {на них}} и возьмёт с вас плату за {count, plural, one {него} other {них}}.',
    'airdrop.from.networkHelp': 'Сеть, в которой записывается раздача. Адрес отправителя, токен, получатели и комиссии находятся в этой сети.',
    'airdrop.from.addressHelp': 'Адрес, с которого выполняется раздача. На нём должен находиться токен, и с него уплачиваются комиссии.',
    'airdrop.section.airdrop': 'Раздача токенов',
    'airdrop.file.label': 'Файл получателей (CSV или TXT)',
    'airdrop.file.help': 'Файл CSV или текстовый файл с адресами, по одному в строке или через запятую. Адреса из него заполнят поле получателей выше, где их можно проверить перед публикацией.',
    'airdrop.file.inputLabel': 'Загрузить CSV с адресами',
    'airdrop.ticksFile.label': 'Файл токенов (CSV или TXT)',
    'airdrop.ticksFile.help': 'Файл CSV или текстовый файл с тикерами токенов, по одному в строке. Токены из него заполнят поле токенов выше, где их можно проверить перед публикацией.',
    'airdrop.ticksFile.inputLabel': 'Загрузить CSV с токенами',
    'airdrop.ticksFile.badLines': '{count} {count, plural, one {строка не является именем токена} other {строк не являются именами токенов}}:',
    'airdrop.ticksFile.badLine': 'Строка {line}:',
};

export default messages;
