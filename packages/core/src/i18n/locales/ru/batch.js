// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'batch.transactionsLabel': 'Транзакции',
    'batch.transactionNumber': 'Транзакция {number}',
    'batch.changeSource': 'Изменить сеть и адрес отправителя транзакции {number}',
    'batch.actionsOf': 'Действия в транзакции {number}',
    'batch.actionCount': '{count, plural, one {# действие} other {# действий}}',
    'batch.feeWord': 'комиссия',
    'batch.fromOn': 'Адрес отправителя в сети {network}',
    'batch.addAction': 'Добавить действие',
    'batch.addActionDesc': 'Ещё один шаг в этой же транзакции',
    'batch.removeAction': 'Удалить действие',
    'batch.removeActionDesc': 'Убрать этот шаг из транзакции',
    'batch.removeTransaction': 'Удалить транзакцию',
    'batch.removeTransactionDesc': 'Убрать транзакцию {number} и её действия ({actions})',
    'batch.addTransaction': 'Добавить транзакцию',
    'batch.addTransactionDesc': 'Другая сеть или другой адрес в той же сети',
    'batch.review': '{count, plural, one {Проверить # транзакцию} other {Проверить # транзакций}}',
    'batch.chooseAction': 'Выберите действие',
    'batch.rowSupply': 'Объём выпуска: {supply}',
    'batch.editRow': 'Изменить действие {number}',
    'batch.pickFrom': 'Транзакция {number}: выберите адрес отправителя.',
    'batch.duplicate': 'В транзакции {number} используются та же сеть и тот же адрес отправителя, что и в транзакции {first}. Добавьте действия в неё.',
    'batch.notAtomic': 'Это {count} отдельных транзакций, которые подписываются одна за другой. Каждая подтверждается отдельно: если одна из последующих завершится ошибкой, предыдущие уже будут выполнены.',
    'batch.networkFeeFor': 'Комиссия сети: {amount} {ticker}',
    'batch.partialSent': 'До остановки остальных {sent, plural, one {была выполнена # транзакция} other {были выполнены # транзакций}}. Другие транзакции не отправлены.',
    'batch.allSent': '{count, plural, one {Отправлена # транзакция} other {Отправлено # транзакций}}',
};

export default messages;
