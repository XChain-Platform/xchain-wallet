// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned21.actionText.controlCharacters': 'Поле «{label}» не может содержать управляющие символы.',
    'screen.pinned21.actionText.directionControls': 'Поле «{label}» не может содержать символы управления направлением текста.',
    'screen.pinned21.actionText.zeroWidth': 'Поле «{label}» не может содержать символы нулевой ширины.',
    'screen.pinned21.linkForm.selfLink': 'Нельзя связать действие с самим собой.',
    'screen.pinned21.linkForm.verifyAction1': 'Не удалось проверить действие 1. Проверьте номер и повторите попытку.',
    'screen.pinned21.migrate.secondWalletUnsupported': 'Эта версия приложения не поддерживает добавление второго кошелька.',
    'screen.pinned21.migrate.wordMismatch': 'Слово {position} не совпадает с вашей фразой восстановления.',
    'screen.pinned21.order.notOwned': 'Этот ордер размещен с адреса, которого нет в этом кошельке, поэтому кошелек не может изменить его.',
    'screen.pinned21.submit.notOnBitcoin': 'Версию {version} действия «{action}» нельзя отправить с адреса Bitcoin. Отправьте ее с адреса в другой сети или удалите это действие.',
    'screen.pinned21.submit.signedNotBroadcast': 'Транзакция подписана, но не смогла попасть в сеть. Она ожидает на баннере транзакций в очереди и будет отправлена, только когда вы запустите ее трансляцию оттуда. Кошелек напомнит вам, когда сеть восстановится. Не отправляйте транзакцию повторно.',
    'screen.pinned21.submit.signedNotBroadcastUnsaved': 'Не удалось сохранить подписанную транзакцию в очереди. Она хранится только в этом окне и будет потеряна, если закрыть окно. Запустите ее трансляцию сейчас с баннера транзакций в очереди или сначала скопируйте подписанные байты.',
    'screen.pinned21.swap.notOwned': 'Этот обмен создан с адреса, которого нет в этом кошельке, поэтому кошелек не может изменить его.',
    'screen.pinned21.wipe.appFailure': 'Не удалось удалить данные кошелька, которые приложение хранит на компьютере: {reason}',
    'screen.pinned21.wipe.appNoReason': 'приложение не сообщило причину',
    'screen.pinned21.wipe.browser': 'Не удалось удалить данные кошелька, которые хранит браузер: {reason}',
    'screen.pinned21.wipe.browserNoReason': 'браузер не сообщил причину',
};

export default messages;
