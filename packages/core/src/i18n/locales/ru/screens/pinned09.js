// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.CreatePollForm.addressHelp': 'Адрес, который создаёт и оплачивает этот опрос. На нём должно быть некоторое количество токена управления.',
    'screen.CreatePollForm.contractHelp': 'Номер контракта, указанный на его странице в обозревателе. После завершения опроса сеть вызовет этот контракт с результатом. Оставьте поле пустым, чтобы опрос оставался консультативным.',
    'screen.CreatePollForm.escrowToFundCall': 'Эскроу для оплаты вызова',
    'screen.CreatePollForm.extraArguments': 'Дополнительные аргументы',
    'screen.CreatePollForm.optionHelp': 'Вариант, который могут выбрать участники. Метки вариантов не могут содержать запятые.',
    'screen.CreatePollForm.optionNumber': 'Вариант {number}',
    'screen.CreatePollForm.removeOptionNumber': 'Удалить вариант {number}',
    'screen.SignApproval.coSignActionUnreadable': 'Не удалось прочитать действие в этом запросе совместной подписи.',
    'screen.SignApproval.coSignActionUnreadableBecause': 'Не удалось прочитать действие в этом запросе совместной подписи, потому что {reason}.',
    'screen.SignApproval.coSignUnreadable': 'Не удалось прочитать этот запрос совместной подписи.',
    'screen.SignApproval.coinPaymentUnexplainedOutput': 'Этот платёж монетой содержит выход, который кошелёк не может безопасно объяснить.',
    'screen.SignApproval.noChainForTransaction': 'Цепочка не указана. Невозможно декодировать эту транзакцию.',
    'screen.SignApproval.signingAccountUnavailable': 'Запрошенная учётная запись для подписи недоступна в этом кошельке.',
    'screen.SignApproval.transactionUnreadable': 'Не удалось прочитать эту транзакцию.',
    'screen.SignApproval.unreadableReason.malformed': 'данные действия имеют неверный формат',
    'screen.SignApproval.unreadableReason.unknownType': 'кошелёк не распознаёт тип или версию действия',
    'screen.SignApproval.unreadableReason.unsupportedForm': 'действие записано в формате, который кошелёк пока не умеет читать',
    'screen.SignApproval.xchainActionUnreadable': 'Не удалось прочитать действие XChain в этой транзакции.',
    'screen.SignApproval.xchainActionUnreadableBecause': 'Не удалось прочитать действие XChain в этой транзакции, потому что {reason}.',
};

export default messages;
