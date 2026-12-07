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
    'txTimeline.transactionConfirmed': 'Транзакция подтверждена.',
    'txTimeline.transactionStatus': 'Состояние транзакции',
    'txTimeline.fullyProcessedAtBlock': 'Полностью обработана · служба достигла блока {block, number}',
    'txTimeline.confirmedAtBlock': 'Подтверждена в блоке {block, number}',
    'txTimeline.mempool.seenLabel': 'Удерживается сетью',
    'txTimeline.mempool.seenSub': 'Узел удерживает ее и ждет, пока майнер включит ее в блок',
    'txTimeline.mempool.awaitingNetworkSub': 'Отправлено. Ни один узел пока не сообщил, что удерживает ее, это может занять минуту',
    'txTimeline.mempool.notSeenSub': 'Ни один узел не сообщил, что удерживает эту транзакцию. Возможно, она не дошла до сети',
    'txTimeline.mempool.failedLabel': 'Не удалась',
    'txTimeline.mempool.droppedSub': 'Сеть перестала сообщать об этой транзакции, и она не подтвердилась',
    'txTimeline.mempool.replacedLabel': 'Заменена',
    'txTimeline.mempool.replacedSub': 'Вы заменили эту транзакцию версией с более высокой комиссией',
    'txTimeline.mempool.localFailureSub': 'Эта отправка не дошла до сети. Посмотрите причину сбоя в сведениях об этой транзакции, исправьте проблему и повторите попытку',
    'txTimeline.mempool.acceptedLabel': 'Принята',
    'txTimeline.mempool.acceptedSub': 'Подхвачена, когда был добыт блок',
    'txTimeline.mempool.pendingBroadcastLabel': 'Ожидает отправки в сеть',
    'txTimeline.signed.label': 'Подписана',
    'txTimeline.signed.approved': 'Одобрена и подписана',
    'txTimeline.signed.notReached': 'Не достигнуто: сначала произошел сбой отправки',
    'txTimeline.signed.waiting': 'Ожидает вашего одобрения и подписи',
    'txTimeline.broadcast.label': 'Отправлена в сеть',
    'txTimeline.broadcast.neverSent': 'Никогда не отправлялась',
    'txTimeline.broadcast.notSentYet': 'Еще не отправлена',
    'txTimeline.confirmed.label': 'Подтверждена',
    'txTimeline.processed.label': 'Обработана',
    'txTimeline.processed.noAction': 'В записях службы нет действия для этой транзакции',
    'txTimeline.processed.catchingUp': 'Служба ещё обрабатывает данные до этого блока',
    'txTimeline.processed.searchable': 'Полностью обработана, доступна для поиска',
    'txTimeline.processed.waitingToConfirm': 'Ждет подтверждения, после чего ее можно обработать',
    'txTimeline.state.complete': 'Завершено',
    'txTimeline.state.currentFailed': 'Текущий этап: сбой',
    'txTimeline.state.current': 'Текущий этап',
    'txTimeline.state.notStarted': 'Не начато',
};

export default messages;
