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
    'unbindForm.title': 'Отвязать контроллер',
    'unbindForm.label': 'Отвязать контроллер',
    'unbindForm.action': 'Отвязать',
    'unbindForm.loadingAddresses': 'Загрузка адресов…',
    'unbindForm.loadingTokens': 'Загрузка токенов…',
    'unbindForm.noAddresses': 'Адресов пока нет ни в одной сети. Сначала создайте адрес через «Получить».',
    'unbindForm.loadFailed': 'Не удалось загрузить адреса.',
    'unbindForm.noSource': 'В этой сети нет адреса для подписи. Сначала создайте адрес через «Получить».',
    'unbindForm.noSourceSelected': 'Нет доступного адреса отправителя.',
    'unbindForm.sourceInvalid': 'Выбранный адрес отправителя недействителен для этой сети.',
    'unbindForm.ownerPending': 'Подождите, пока кошелек проверит текущего владельца {tick}.',
    'unbindForm.classesRefreshing': 'Классы действий для этой сети еще обновляются. Повторите попытку через несколько секунд.',
    'unbindForm.failed': 'Не удалось отвязать.',
    'unbindForm.networkHelp': 'Сеть, в которой находятся токен или адрес и его контроллер. Ваш адрес отправителя и комиссия относятся к этой сети.',
    'unbindForm.from': 'Отправитель',
    'unbindForm.fromHelp': 'Адрес владельца, подписывающий эту отвязку. Для отвязки токена нужен владелец токена; для отвязки адреса используется сам этот адрес.',
    'unbindForm.choosePicker': 'Выбрать адрес отправителя',
    'unbindForm.pickerLocked': 'Эту отвязку подписывает адрес владельца токена',
    'unbindForm.fromPickerTitle': 'Адрес отправителя',
    'unbindForm.section': 'Контроллер',
    'unbindForm.target': 'Что отвязать',
    'unbindForm.targetHelp': 'Выберите «Токен», чтобы убрать контроллер у токена, которым владеет этот кошелек. Выберите «Адрес», чтобы убрать контроллер у адреса отправителя.',
    'unbindForm.targetAddress': 'Адрес',
    'unbindForm.token': 'Токен',
    'unbindForm.tokenHelp': 'Токен, которым владеет этот кошелек и у которого убирается контроллер.',
    'unbindForm.selectToken': 'Выберите токен',
    'unbindForm.tokenRequired': 'Выберите токен, у которого нужно убрать контроллер.',
    'unbindForm.thisAddress': 'Этот адрес',
    'unbindForm.actionClass': 'Класс действий',
    'unbindForm.actionClassHelp': 'Класс, у которого убирается контроллер. Одна отвязка убирает один класс.',
    'unbindForm.allNote': 'Убирает общую привязку. Привязки для отдельных классов остаются на месте.',
    'unbindForm.ownershipNote': 'владение: передача самого токена (в том числе при переводе всех активов с адреса), а не передача его балансов.',
    'unbindForm.watcherNote': 'Для этого кошелька подписывает другой телефон, поэтому здесь создается неподписанная транзакция, и подписать ее здесь нельзя.',
    'unbindForm.memo': 'Заметка',
    'unbindForm.none': 'Нет',
    'unbindForm.summaryToken': 'Отвязать контроллер у {tick} ({actionClass})',
    'unbindForm.summaryAddress': 'Отвязать контроллер адреса ({actionClass})',
    'unbindForm.doneTitle': 'Отвязка отправлена в сеть.',
    'unbindForm.doneMessage': 'Вскоре сеть уберет контроллер.',
    'unbindForm.transactionId': 'ID транзакции',
    'unbindForm.noTokensTitle': 'Нет принадлежащих токенов',
    'unbindForm.noTokensBody': 'Токены, которыми владеет этот кошелек в этой сети, появятся здесь.',
    'unbindForm.networkFee': 'Комиссия сети: {amount} {coin}',
};

export default messages;
