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
    'walletDetails.title': 'Сведения о кошельке',
    'walletDetails.name': 'Название',
    'walletDetails.type': 'Тип',
    'walletDetails.origin': 'Происхождение',
    'walletDetails.originLabel.created': 'Создан в этом кошельке',
    'walletDetails.originLabel.demo': 'Создан для демонстрационного режима',
    'walletDetails.originLabel.importedMnemonic': 'Импортирован из фразы восстановления',
    'walletDetails.originLabel.importedWif': 'Импортирован один закрытый ключ',
    'walletDetails.originLabel.importedBackup': 'Восстановлен из файла резервной копии',
    'walletDetails.originLabel.importedFreewallet': 'Импортирован из FreeWallet',
    'walletDetails.originLabel.connectedHardware': 'Аппаратный кошелек',
    'walletDetails.originLabel.unknown': 'Не записано',
    'walletDetails.passphrase': 'Состояние дополнительной парольной фразы',
    'walletDetails.created': 'Создан',
    'walletDetails.demoWallet': 'Демо-кошелек (одноразовый)',
    'walletDetails.id': 'ID',
    'walletDetails.upgradeRecovery': 'Обновить фразу восстановления',
    'walletDetails.continueMigration': 'Продолжить миграцию',
    'walletDetails.actionsList': 'Действия с кошельком',
    'walletDetails.exportBackupAction': 'Экспортировать резервную копию',
    'walletDetails.action.setActive': 'Переключиться на этот кошелек для балансов и отправок',
    'walletDetails.action.rename': 'Изменить название и плитку кошелька',
    'walletDetails.action.recoveryPhrase': 'Показать слова, которые восстанавливают этот кошелек',
    'walletDetails.action.exportBackup': 'Сохранить зашифрованный файл резервной копии этого кошелька',
    'walletDetails.action.checkAddresses': 'Поискать использованные адреса в каждой сети',
    'walletDetails.action.upgradeRecovery': 'Перевести этот кошелек на стандартную фразу восстановления',
    'walletDetails.action.exitDemo': 'Стереть демо-кошелек и его одноразовые данные',
    'walletDetails.action.remove': 'Убрать этот кошелек с этого устройства',
    'walletDetails.walletMode': 'Режим кошелька',
    'walletDetails.walletMode.full': 'Обычный',
    'walletDetails.walletMode.watcher': 'Подписывается на другом телефоне',
    'walletDetails.walletMode.signer': 'Средство подписи для другого телефона',
    'walletDetails.walletMode.fullHint': 'Подписывайте и отправляйте транзакции на этом устройстве.',
    'walletDetails.walletMode.watcherHint': 'Показывает балансы и составляет неподписанные транзакции, которые подписывает другой телефон. Этот телефон никогда не подписывает.',
    'walletDetails.walletMode.signerHint': 'Подписывает транзакции, составленные на другом телефоне. На этом телефоне скрыты «Отправить» и «Получить», и он никогда не отправляет транзакции в сеть.',
    'walletDetails.walletMode.help': 'Как этот кошелек обрабатывает транзакции: «Обычный» подписывает и отправляет здесь, «Подписывается на другом телефоне» составляет неподписанные транзакции для сопряженного телефона, а «Средство подписи для другого телефона» только подписывает транзакции, которые составляет сопряженный телефон.',
    'walletDetails.walletMode.final': 'Выбирается один раз для этого кошелька. Чтобы использовать другой режим, настройте кошелек заново с этим режимом.',
    'walletDetails.remove.title': 'Удалить кошелек',
    'walletDetails.remove.notListed': 'Этого кошелька больше нет в списке.',
};

export default messages;
