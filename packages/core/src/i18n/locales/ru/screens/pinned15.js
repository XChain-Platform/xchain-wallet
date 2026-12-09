// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.PreflightPanel.partialBatchApproval': 'Сеть приняла эту транзакцию, но подтвердила не все команды (подтверждено {accepted} из {total}). Остальные команды не получили подтверждения сети.',
    'screen.PreflightPanel.networkVerdictUnavailable': 'Вердикт сети не был получен, поэтому выполнены только локальные проверки. Это не является подтверждением сети.',
    'screen.PreflightPanel.commandUnjudged': 'Сеть не проверила эту команду, поэтому она покрыта только локальными проверками. Это не является подтверждением команды сетью.',
    'screen.PreflightPanel.oracleFeesUnverified': 'Для этого пакета требуется оплата услуг оракула, но предварительная проверка не может подтвердить её покрытие. Перед подписанием проверьте суммы ниже.',
    'screen.issueTokenForm.initialMintExceedsSupply': 'Первоначально создаваемое количество не может превышать максимальный объём предложения.',
    'screen.issueTokenForm.maxMintAddressBelowTransaction': 'Максимальное создаваемое количество на адрес не может быть меньше максимального количества на транзакцию.',
    'screen.issueTokenForm.invalidOwnershipAddress': 'Адрес передачи права собственности недопустим в активной сети.',
    'screen.issueTokenForm.invalidInitialMintDestination': 'Адрес назначения первоначально создаваемых токенов недопустим в активной сети.',
    'screen.issueTokenForm.parentOwnershipUnconfirmed': 'Не удалось подтвердить, что токен {parent} принадлежит этому кошельку. Проверьте тикер и подключение, затем повторите попытку.',
    'screen.issueTokenForm.parentNotOwned': 'Этот кошелёк не владеет токеном {parent}. Создать подтокен может только владелец родительского токена.',
    'screen.BridgeMoveForm.loadAddressesError': 'Не удалось загрузить ваши адреса. Повторите попытку.',
    'screen.BridgeMoveForm.destinationUnsupported': 'Этот токен нельзя переместить в выбранную сеть назначения.',
    'screen.BridgeMoveForm.sourceBalanceError': 'На исходном адресе у вас {balance} {token}. Перемещение через мост нельзя оплатить частично: уменьшите сумму или переместите другой токен.',
    'screen.BridgeMoveForm.noRequiredDestinationAddress': 'В этом кошельке пока нет адреса в нужной сети назначения. Сначала создайте его в разделе «Получить»: эту мостовую копию можно вернуть только в исходную сеть, а после выпуска его нельзя перенаправить.',
    'screen.BridgeMoveForm.noOtherNetworkAddress': 'У вас пока нет адреса в другой сети. Сначала создайте его в разделе «Получить»: перевод через мост зачисляется на подконтрольный вам адрес, и после зачисления его нельзя перенаправить.',
    'screen.BridgeMoveForm.destinationNetworkHelp': 'Сеть, которая получает токен. Он зачисляется на указанный ниже подконтрольный вам адрес получения, и после зачисления его нельзя перенаправить.',
    'screen.MessagingInbox.partialLoadWarningOne': 'Не удалось загрузить сообщения с {count} адреса, потому что сетевая служба не ответила. Повторите попытку.',
    'screen.MessagingInbox.partialLoadWarningMany': 'Не удалось загрузить сообщения с {count} адресов, потому что сетевая служба не ответила. Повторите попытку.',
    'screen.MessagingInbox.searchMessages': 'Поиск сообщений',
    'screen.MessagingInbox.replyInputLabel': 'Ответьте и нажмите клавишу ввода для отправки',
    'screen.MessagingInbox.decryptionFailed': '🔒 Не удалось расшифровать это зашифрованное сообщение. Возможно, оно повреждено или адресовано другому ключу.',
};

export default messages;
