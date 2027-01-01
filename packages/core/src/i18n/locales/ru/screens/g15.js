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
    'screen.TokenPicker.selectAsset': 'Выбрать {asset}{chain}',
    'screen.TokenPicker.onChain': ' в сети {chain}',
    'screen.TokenPicker.loadBalancesFailed': 'Не удалось загрузить балансы.',
    'screen.TokenPicker.filter': 'Фильтр монет и токенов',
    'screen.TokenPicker.noTokensTitle': 'Нет токенов для выбора',
    'screen.TokenPicker.incompleteBalanceTitle': 'Неполные данные о балансах',
    'screen.TokenPicker.noMatchesTitle': 'Нет подходящих балансов',
    'screen.TokenPicker.noReceiveBalancesTitle': 'Пока нет балансов для получения средств',
    'screen.TokenPicker.noNetworkBalancesTitle': 'В этой сети нет балансов',
    'screen.TokenPicker.explicitEmptyBody': 'Здесь появятся токены, доступные в этой форме.',
    'screen.TokenPicker.incompleteBalanceBody': 'Некоторые балансы токенов не удалось прочитать, поэтому список может быть неполным.',
    'screen.TokenPicker.noMatchesBody': 'Ни один баланс не соответствует запросу «{query}».',
    'screen.TokenPicker.receiveEmptyBody': 'Выберите сеть, чтобы показать новый адрес для получения средств в ней.',
    'screen.TokenPicker.sendEmptyBody': 'Доступные для отправки балансы монет и токенов появятся здесь после получения средств.',
    'screen.TokenPicker.networkEmptyBody': 'Балансы в этой сети появятся здесь после того, как кошелёк получит средства.',
    'screen.TokenPicker.heldElsewhereFrom': 'На другом адресе в этом кошельке есть {tokens}. Выберите этот адрес в поле «От».',
    'screen.TokenPicker.heldElsewhereActive': 'На другом адресе в этом кошельке есть {tokens}. Сделайте этот адрес активным, чтобы использовать его здесь.',
    'screen.TokenPicker.onPlatform': 'На платформе',
    'screen.TokenPicker.searchingPlatform': 'Поиск на платформе',

    'screen.TradeOwnerActionForm.editLower': 'изменение',
    'screen.TradeOwnerActionForm.actionTitle': '{action}: {noun}',
    'screen.TradeOwnerActionForm.queuedAction': 'Поставлено в очередь: {noun}, {action}',
    'screen.TradeOwnerActionForm.unsignedAction': 'Не подписано: {noun}, {action}',
    'screen.TradeOwnerActionForm.actionResult': 'Результат: {noun}, {action}',
    'screen.TradeOwnerActionForm.cancelBroadcast': 'Отмена передана в сеть',
    'screen.TradeOwnerActionForm.editBroadcast': 'Изменение передано в сеть',
    'screen.TradeOwnerActionForm.viewOnExplorer': 'Открыть в обозревателе ↗',
    'screen.TradeOwnerActionForm.watcherModeBody': 'Режим наблюдения: транзакция будет подготовлена для средства подписи без подключения к сети. Подпишите её там, затем перенесите подписанную транзакцию в кошелёк, который может передать её в сеть.',
    'screen.TradeOwnerActionForm.ownerOnly': 'Изменить этот объект ({noun}) может только адрес, с которого он был размещён.',
    'screen.TradeOwnerActionForm.changesTitle': '{noun}: изменения',
    'screen.TradeOwnerActionForm.noChanges': 'Нет изменений',
    'screen.TradeOwnerActionForm.changeCount': '{count} {unit}',
    'screen.TradeOwnerActionForm.change': 'изменение',
    'screen.TradeOwnerActionForm.changes': 'изменения',
    'screen.TradeOwnerActionForm.give': 'Отдаёте',
    'screen.TradeOwnerActionForm.get': 'Получаете',
    'screen.TradeOwnerActionForm.keepAllowList': 'Сохранить текущий список разрешённых',
    'screen.TradeOwnerActionForm.keepBlockList': 'Сохранить текущий список блокировки',

    'screen.VerifySignatureForm.verifyFailed': 'Не удалось проверить эту подпись. Проверьте сеть, адрес, сообщение и подпись.',
    'screen.VerifySignatureForm.signerAddressRequired': 'Введите адрес подписанта.',
    'screen.VerifySignatureForm.messageRequired': 'Введите исходное сообщение.',
    'screen.VerifySignatureForm.signatureRequired': 'Введите подпись.',

    'screen.ViewPrivateKey.noExportableKeyError': 'У этого адреса нет закрытого ключа, доступного для экспорта.',
    'screen.ViewPrivateKey.loadKeyFailed': 'Не удалось подтвердить пароль или загрузить этот закрытый ключ.',
    'screen.ViewPrivateKey.hardwareTitle': 'Закрытый ключ находится на аппаратном кошельке',
    'screen.ViewPrivateKey.hardwareBody': 'Закрытый ключ этого адреса хранится на аппаратном кошельке {device}. Кошелёк никогда не получает и не хранит его.',
    'screen.ViewPrivateKey.hardwareRecoveryBody': 'Для восстановления этого ключа используйте средства восстановления аппаратного кошелька {device} (фразу восстановления, карту восстановления или приложение производителя).',
    'screen.ViewPrivateKey.watchOnlyTitle': 'У этого адреса нет закрытого ключа',
    'screen.ViewPrivateKey.watchOnlyBody': 'Это адрес только для наблюдения. Кошелёк лишь отслеживает его: закрытый ключ здесь не хранится, поэтому с этого адреса нельзя ничего подписать.',
    'screen.ViewPrivateKey.beforeContinue': 'Прежде чем продолжить',
    'screen.ViewPrivateKey.understandAction': 'Понимаю',
    'screen.ViewPrivateKey.qrCodeAlt': 'QR-код закрытого ключа',
    'screen.ViewPrivateKey.addressHelp': 'Адрес, которым управляет этот ключ. Любой владелец ключа может потратить средства с этого адреса.',
    'screen.ViewPrivateKey.copyPrivateKey': 'Копировать закрытый ключ',
    'screen.ViewPrivateKey.clipboardNoExpiry': 'Конфиденциальные данные остаются в буфере обмена, пока их не заменят.',
    'screen.ViewPrivateKey.clipboardExpiry': 'Конфиденциальные данные удаляются из буфера обмена через {seconds} секунд.',
    'screen.ViewPrivateKey.passwordHelp': 'Пароль, который разблокирует этот кошелёк на данном устройстве. Закрытый ключ появится только после проверки пароля.',

    'screen.ViewRecoveryPhrase.noRecoveryPhraseError': 'Этот кошелёк был импортирован только из закрытого ключа. У него нет фразы восстановления.',
    'screen.ViewRecoveryPhrase.revealFailed': 'Не удалось показать фразу восстановления. Повторите попытку.',

    'screen.WalletDetails.exitDemoFailed': 'Не удалось выйти из демонстрационного режима.',
    'screen.WalletDetails.walletListUnavailable': 'В этой оболочке недоступен список кошельков.',
    'screen.WalletDetails.walletNotFound': 'Кошелёк не найден.',
    'screen.WalletDetails.freewalletLegacy': 'FreeWallet (устаревший Counterwallet)',
    'screen.WalletDetails.showRecoveryPhrase': 'Показать фразу восстановления',
    'screen.WalletDetails.passphraseDisabled': 'Отключена',
    'screen.WalletDetails.passphraseStored': 'Сохранена',
    'screen.WalletDetails.passphraseNeeded': 'Нужно один раз ввести парольную фразу. Заблокируйте кошелёк: она будет запрошена на экране разблокировки.',
    'screen.WalletDetails.autoWipeImminent': 'автоудаление уже скоро',
    'screen.WalletDetails.autoWipeHoursMinutes': 'автоудаление через {hours} ч {minutes} мин',
    'screen.WalletDetails.autoWipeHours': 'автоудаление через {hours} ч',
    'screen.WalletDetails.autoWipeMinutes': 'автоудаление через {minutes} мин',
    'screen.WalletDetails.autoWipeUnderMinute': 'автоудаление менее чем через минуту',

    'screen.WalletPicker.switchFailed': 'Не удалось сменить кошелёк. Повторите попытку.',
};

export default messages;
