// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'execute.review.title': 'Проверка вызова контракта',
    'execute.loadingAddresses': 'Загрузка адресов…',
    'execute.success': 'Вызов метода передан в сеть.',
    'execute.contract': 'Контракт',
    'execute.contractName': 'Имя контракта',
    'execute.title': 'Выполнить контракт',
    'execute.contractHelp': 'Контракт, метод которого вызывается. Чтобы выбрать другой контракт, используйте значок списка.',
    'execute.pickContract': 'Выбрать другой контракт',
    'execute.deposit': 'Депозит',
    'execute.tokenLabel': 'Токен',
    'execute.method': 'Метод',
    'execute.params': 'Аргументы',
    'execute.protocolFee': 'Комиссия протокола',
    'execute.tokenToDeposit': 'Токен для депозита',
    'execute.callContract': 'Вызвать контракт',
    'execute.caller': 'Отправитель',
    'execute.callerHelp': 'Адрес, который вызывает контракт, оплачивает комиссию сети и вызова и ставит подпись.',
    'execute.methodHelp': 'Метод контракта для вызова из числа объявленных в контракте.',
    'execute.paramHelp': 'Аргумент {name} типа {type}, передаваемый методу.',
    'execute.methodsLoading': 'Загрузка методов контракта…',
    'execute.methodsLoadFailed': 'Не удалось загрузить методы этого контракта. Проверьте подключение и попробуйте снова.',
    'execute.noMethods': 'В этом контракте не объявлены доступные для вызова методы.',
    'execute.chooseMethod': 'Выберите метод.',
    'execute.linkUnknownMethod': 'В ссылке указан метод {method}, но он не объявлен в этом контракте. Выберите метод из списка.',
    'execute.linkTooManyArgs': 'В ссылке передано больше аргументов, чем принимает метод {method} ({count}). Выберите метод из списка.',
    'execute.noDeposit': 'Без депозита',
    'execute.depositTokenHelp': 'Необязательный токен, который отправляется в контракт в той же транзакции перед выполнением метода. Оставьте поле пустым, чтобы вызвать метод без депозита.',
    'execute.depositAmount': 'Сумма депозита',
    'execute.depositHint': 'Отправляется в контракт #{contract} в той же транзакции перед вызовом. Внести можно только токены из сети {chain}.',
    'execute.balanceAvailable': 'Доступно: {amount} {tick}',
    'execute.removeDeposit': 'Удалить депозит',
    'execute.networkHelp': 'Сеть, в которой работает контракт. Она определяется вызываемым контрактом.',
};

export default messages;
