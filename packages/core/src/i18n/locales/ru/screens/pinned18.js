// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.AppearanceSection.saveFailed': 'Не удалось сохранить настройки внешнего вида. Повторите попытку.',
    'screen.BetFeedDetail.ownerCannotBuy': 'Вы управляете этим рынком, поэтому не можете купить в нём позицию. Это правило нужно потому, что оракул, который может купить собственный исход, мог бы определить результат.',
    'screen.BetFeedDetail.pendingOracleBody': 'Оракул рынка должен опубликовать выигрышный исход до окончания периода возврата. Выплаты рассчитываются автоматически после записи результата; участникам не нужно подавать заявку.',
    'screen.BetFeedDetail.stakeHelp': 'Сумма покупки этого исхода. На эту сумму приобретается доля банка, которая перераспределяется при каждой следующей покупке, а выплаты округляются вниз. После подтверждения позицию нельзя отменить или перенести на другой исход.',
    'screen.CreateOrderForm.createError': 'Не удалось создать ордер. Проверьте данные и повторите попытку.',
    'screen.CreateOrderForm.memoSeparatorsError': 'Примечание не может содержать «|» или «;».',
    'screen.KeyboardSection.resetAllFailed': 'Не удалось сбросить сочетания клавиш. Повторите попытку.',
    'screen.KeyboardSection.resetFailed': 'Не удалось сбросить это сочетание клавиш. Повторите попытку.',
    'screen.KeyboardSection.saveFailed': 'Не удалось сохранить это сочетание клавиш. Повторите попытку.',
    'screen.ThisWalletSection.passwordChangedBiometricRetireFailed': 'Пароль кошелька изменён, но не удалось отключить биометрическую разблокировку. Отключите её в настройках, затем снова включите с новым паролем.',
    'screen.ThisWalletSection.passwordChangeFailed': 'Не удалось изменить пароль кошелька.',
    'screen.ThisWalletSection.publicKeyExportFailed': 'Не удалось экспортировать расширенные открытые ключи этого кошелька.',
    'screen.receive.qrCopyFailed': 'Не удалось скопировать QR-код. Доступ к буферу обмена недоступен.',
    'screen.receive.qrCopyFallback': 'Не удалось скопировать QR-код, поэтому вместо него скопирована ссылка для оплаты.',
};

export default messages;
