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
    'uploadMethod.label': 'Способ загрузки',
    'uploadMethod.help': 'Как файл попадает в блокчейн. Загрузка через Taproot записывает весь файл в один вход Taproot с помощью фиксирующей и раскрывающей транзакций и стоит меньше всего. Стандартный способ является исходным: небольшие файлы помещаются в один выход данных, а более крупные делятся на скриптовые выходы, которые раскрывает вторая транзакция.',
    'uploadMethod.taproot': 'Загрузка через Taproot',
    'uploadMethod.taprootDescription': 'Одна фиксирующая транзакция, затем раскрывающая со всем файлом.',
    'uploadMethod.standard': 'Стандартный',
    'uploadMethod.standardDescription': 'Исходный способ: файл делится на небольшие скриптовые выходы.',
    'uploadMethod.cheapest': 'Самый дешевый',
    'uploadMethod.fee': 'Комиссия сети около {amount} {ticker}',
    'uploadMethod.feeAfterFile': 'Появится после выбора файла',
    'uploadMethod.multipartPending': 'Рассчитываются части и комиссия.',
    'uploadMethod.reason.hardware': 'Аппаратные кошельки пока не могут подписывать раскрывающую транзакцию.',
    'uploadMethod.reason.watcher': 'Недоступно, когда подписывает другой телефон: он не может подписать раскрывающую транзакцию.',
    'uploadMethod.reason.watchOnly': 'Адрес только для просмотра не может подписать раскрывающую транзакцию.',
    'uploadMethod.reason.signer': 'Этот адрес отправителя не может подписать раскрывающую транзакцию.',
    'uploadMethod.reason.litecoinPending': 'Недоступно в Litecoin, пока кошелек не включит адреса Taproot.',
    'uploadMethod.reason.noTaproot': 'В Dogecoin нет Taproot.',
    'uploadMethod.reason.chain': 'В этой сети нет Taproot.',
    'uploadMethod.reason.tooLarge': 'Этот файл слишком велик для этого способа: стандартный способ вмещает до {cap}.',
    'uploadMethod.reason.tooLargeFor': 'Слишком велик для этого способа: он вмещает до {cap}.',
    'uploadMethod.review.fee': 'Расчётная комиссия за загрузку',
    'uploadMethod.review.multipartMethod': '{method}, {summary}',
    'uploadMethod.confirmLine': 'Способ загрузки: {method}.',
};

export default messages;
