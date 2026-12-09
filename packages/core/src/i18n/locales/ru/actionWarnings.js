// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'actionWarnings.title': 'Перед одобрением',
    'actionWarnings.noUndo.title': 'Это нельзя отменить',
    'actionWarnings.listTransfer.newOwnerOnly': 'Начиная с этого блока управлять списком сможет только новый владелец.',
    'actionWarnings.listShare.title': 'Общий доступ останется навсегда',
    'actionWarnings.listShare.permanent': 'Отменить общий доступ невозможно.',
    'actionWarnings.tokenTransfer.newOwnerOnly': 'После подтверждения управлять этим токеном сможет только новый владелец.',
    'actionWarnings.tokenLock.permanent': 'Заблокированный параметр больше нельзя будет изменить.',
    'actionWarnings.destroy.permanent': 'Уничтоженные токены сжигаются безвозвратно.',
    'actionWarnings.addressLock.title': 'Этот адрес будет заблокирован',
    'actionWarnings.addressLock.noEarlyWake': 'Блокировку нельзя снять до блока возобновления.',
    'actionWarnings.tokenPause.title': 'Операции с токеном будут приостановлены',
    'actionWarnings.tokenPause.transfersRejected': 'Новые действия XChain с этим токеном будут отклоняться до блока возобновления.',
    'actionWarnings.sweep.everythingMoves': 'Переместится всё из выбранных категорий, включая объекты, не показанные в предварительном просмотре.',
    'actionWarnings.controllerBind.title': 'Действия этого адреса будет контролировать контракт',
    'actionWarnings.controllerBind.gates': 'Контракт сможет запрещать или ограничивать действия этого адреса для привязанного класса.',
    'actionWarnings.controllerUnbind.title': 'Правила пока продолжат действовать',
    'actionWarnings.controllerUnbind.cooldown': 'Правила контроллера останутся в силе до окончания периода ожидания.',
    'actionWarnings.dispenserClose.title': 'Закрытие занимает час',
    'actionWarnings.dispenserClose.escrowReturns': 'Остаток на условном депозите вернётся владельцу по окончании часового периода закрытия.',
    'actionWarnings.delegationClear.title': 'Ваш представитель перестанет голосовать',
    'actionWarnings.delegationClear.stops': 'После подтверждения представитель больше не сможет голосовать с учётом веса ваших токенов.',
    'actionWarnings.callback.recallsAll': 'Все единицы будут отозваны у всех держателей на условиях возврата.',
    'actionWarnings.marketCreate.title': 'Условия рынка окончательны',
    'actionWarnings.marketCreate.oracleDuty': 'Вы выступаете оракулом: определите исход рынка или отмените его, иначе по вашей записи участникам вернут средства.',
    'actionWarnings.marketResolve.paysOut': 'Участники, выбравшие этот исход, разделят фонд, а остальные потеряют внесённые средства.',
    'actionWarnings.marketCancel.refundsAll': 'Средства по каждой открытой позиции будут полностью возвращены, после чего рынок закроется.',
    'actionWarnings.bridgeMove.noUndo': 'После выполнения перенаправить перевод нельзя, поэтому проверьте адрес и сеть.',
    'actionWarnings.orderCancel.title': 'Отмена закрывает ордер',
    'actionWarnings.orderCancel.closes': 'Средства на условном депозите вернутся вам.',
    'actionWarnings.swapCancel.title': 'Отмена закрывает предложение обмена',
    'actionWarnings.swapCancel.closes': 'Средства на условном депозите вернутся вам.',
};

export default messages;
