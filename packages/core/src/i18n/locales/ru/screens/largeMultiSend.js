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
    'screen.LargeMultiSend.availableAmount': 'Доступно: {amount} {tick}',
    'screen.LargeMultiSend.batchNumber': 'Пакет {batch}',
    'screen.LargeMultiSend.chooseCsv': 'Выберите CSV-файл',
    'screen.LargeMultiSend.chooseCsvHelp': 'Используйте CSV-файл с двумя столбцами «адрес,сумма» и одним получателем в каждой строке.',
    'screen.LargeMultiSend.confirmMessage': 'Отправить {rows} строк {recipients} получателям примерно за {transactions} транзакций?',
    'screen.LargeMultiSend.confirmSend': 'Подтвердить отправку',
    'screen.LargeMultiSend.confirmTitle': 'Подтвердите массовую отправку',
    'screen.LargeMultiSend.doneMessage': 'Обработка всех пакетов завершена.',
    'screen.LargeMultiSend.duplicateGroups': 'Группы дубликатов',
    'screen.LargeMultiSend.error.load': 'Не удалось загрузить адрес отправителя и балансы. Повторите попытку.',
    'screen.LargeMultiSend.error.request': 'Не удалось завершить массовую отправку. Повторите попытку.',
    'screen.LargeMultiSend.feeRate': 'Ставка комиссии',
    'screen.LargeMultiSend.feeRateHelp': 'Эта ставка комиссии, указанная в сатоши за виртуальный байт, применяется к каждому пакету.',
    'screen.LargeMultiSend.fileHint': 'Используйте формат «адрес,сумма» для выбранного токена или «адрес,токен,сумма» для разных токенов.',
    'screen.LargeMultiSend.fileInput': 'CSV-файл массовой отправки',
    'screen.LargeMultiSend.invalidRows': 'Недопустимые строки',
    'screen.LargeMultiSend.line': 'Строка',
    'screen.LargeMultiSend.mergeDuplicates': 'Объединить дубликаты',
    'screen.LargeMultiSend.networkFee': 'Расчётная комиссия сети',
    'screen.LargeMultiSend.noStoppedReason': 'Кошелёк не получил причину.',
    'screen.LargeMultiSend.openJob': 'Открыть задание',
    'screen.LargeMultiSend.paletteSubtitle': 'Отправка списка CSV возобновляемыми пакетами',
    'screen.LargeMultiSend.pageCount': 'Страница {page} из {count}',
    'screen.LargeMultiSend.pages': 'Страницы получателей',
    'screen.LargeMultiSend.previous': 'Назад',
    'screen.LargeMultiSend.problem': 'Проблема',
    'screen.LargeMultiSend.progressMessage': 'Отправка пакета {batch} из {count}.',
    'screen.LargeMultiSend.resumeMessage': 'Незавершённая массовая отправка находится на пакете {batch} из {count}.',
    'screen.LargeMultiSend.resumeTitle': 'Массовая отправка ожидает продолжения',
    'screen.LargeMultiSend.reviewTable': 'Получатели из этого файла',
    'screen.LargeMultiSend.reviewTitle': 'Проверка массовой отправки',
    'screen.LargeMultiSend.stoppedMessage': 'Пакет {batch} остановлен: {reason}',
    'screen.LargeMultiSend.stoppedTitle': 'Массовая отправка остановлена',
    'screen.LargeMultiSend.title': 'Массовая отправка',
    'screen.LargeMultiSend.tokenForFile': 'Токен для файла с двумя столбцами',
    'screen.LargeMultiSend.tokenForFileHelp': 'Этот токен отправляется получателю в каждой строке файла.',
    'screen.LargeMultiSend.totalAgainstBalance': '{total} из доступных {balance}',
    'screen.LargeMultiSend.transactionCount': 'Расчётное количество транзакций',
    'screen.LargeMultiSend.uploadIntro': 'Выберите токен для файла с двумя столбцами, затем выберите или перетащите CSV-файл.',
    'screen.LargeMultiSend.validRows': 'Допустимые строки',
};

export default messages;
