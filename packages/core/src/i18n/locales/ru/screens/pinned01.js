// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.ParallelComposer.actionUnavailableOnChain': 'Строка {row}: действие {action} недоступно в сети {chain}.',
    'screen.ParallelComposer.actionUnavailableInBuild': 'Строка {row}: действие {action} недоступно в этой сборке.',
    'screen.ParallelComposer.backToComposer': 'Вернуться к редактору',
    'screen.ParallelComposer.batchStepUnavailableInBuild': 'Строка {row}: шаг BATCH недоступен в этой сборке.',
    'screen.ParallelComposer.noRollbackLabel': 'Без отката:',
    'screen.ParallelComposer.rawActionHelp': 'Необработанное действие, отправляемое этой строкой. Каждая строка является отдельной транзакцией; они подписываются и транслируются по очереди. Очередь не атомарна, поэтому последующая ошибка не отменяет предыдущую транзакцию.',
    'screen.ParallelComposer.resumePartWay': 'Предыдущий запуск остановился на полпути. {sent} {sent, plural, one {строка уже транслирована} other {строк уже транслировано}} и не будет отправлено повторно. {unsent} {unsent, plural, one {строка ещё не отправлена} other {строк ещё не отправлено}}.',
    'screen.ParallelComposer.rowTitle': 'Строка {row}',
    'screen.SweepForm.invalidAddress': 'Это недопустимый адрес {chainName}. Проверьте, нет ли опечаток.',
    'screen.SweepForm.memoInvalidCharacters': 'Примечание не может содержать «|» или «;».',
    'screen.SweepForm.recoverKeysFailed': 'Не удалось восстановить ключи разблокировки. Проверьте подключение и повторите попытку.',
    'screen.SweepForm.sweepDetails': 'Сведения о сборе',
    'screen.AdvancedActionsForm.signerModeUnavailable': 'Этот кошелёк работает в режиме подписывающего устройства, поэтому расширенное действие недоступно. Используйте «Подписать транзакцию», чтобы подписать неподписанную транзакцию из кошелька только для просмотра. Режим кошелька указан в разделе «Сведения о кошельке».',
};

export default messages;
