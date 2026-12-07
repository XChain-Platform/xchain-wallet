// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.AddressList.deleteFailed': 'Не удалось удалить этот адрес. Повторите попытку.',
    'screen.AddressList.labelSaveFailed': 'Не удалось сохранить эту метку. Повторите попытку.',
    'screen.AddressList.loadFailed': 'Не удалось загрузить адреса этого кошелька. Повторите попытку.',
    'screen.AddressList.recoveryPhraseKeySafe': 'Его ключ создаётся из фразы восстановления, поэтому он не потерян: команда «Добавить адрес» > «Создать» сначала повторно создаст отсутствующий адрес с наименьшим индексом, а затем новые адреса.',
    'screen.AddressList.switchFailed': 'Не удалось переключиться на этот адрес. Повторите попытку.',
    'screen.CallbackForm.blockPending': 'Обратный выкуп недоступен до блока {block}. Сейчас сеть находится на блоке {height}.',
    'screen.CallbackForm.incompleteConfiguration': 'Конфигурация обратного выкупа этого токена заполнена не полностью.',
    'screen.CallbackForm.invalidSourceAddress': 'Выбранный адрес отправителя недействителен для этой сети.',
    'screen.CallbackForm.partialPayoutUnverifiable': 'Выплата при обратном выкупе составляет не менее {payout} {ticker}, но кошелёк не может прочитать данные всех держателей и поэтому не может подтвердить, что на этом адресе достаточно {ticker} для выплаты.',
    'screen.CallbackForm.refreshFailed': 'Не удалось обновить условия обратного выкупа, высоту блока и сумму выплаты. Повторите попытку.',
    'screen.DisplaySection.resetMessage': 'Будут восстановлены все настройки отображения балансов и очищены закреплённые и скрытые токены, а также сохранённые настройки списков. Это действие нельзя отменить.',
    'screen.DisplaySection.saveFailed': 'Не удалось сохранить эту настройку отображения. Повторите попытку.',
    'screen.FeesSection.saveFailed': 'Не удалось сохранить эту настройку комиссии. Повторите попытку.',
    'screen.HardwareFirstRun.passwordMismatch': 'Пароли не совпадают.',
    'screen.PairPartnerWallet.addRecoveryWalletFailed': 'Не удалось добавить фразу восстановления как кошелёк.',
    'screen.PairPartnerWallet.addWalletUnavailable': 'В этой среде нельзя добавить кошелёк.',
    'screen.PairPartnerWallet.codeBuildFailed': 'Не удалось создать код сопряжения этого кошелька.',
    'screen.PairPartnerWallet.pairingFailed': 'Не удалось выполнить сопряжение двух кошельков.',
    'screen.PairPartnerWallet.pairingUnavailable': 'В этой среде сопряжение кошельков недоступно.',
};

export default messages;
