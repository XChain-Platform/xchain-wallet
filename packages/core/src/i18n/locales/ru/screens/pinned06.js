// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.TokenAdminForm.bridgeSettingUnavailable': 'Этот сервис не сообщает текущие настройки моста токена, поэтому поля ниже не заполнены. После применения будут установлены именно выбранные здесь значения.',
    'screen.TokenAdminForm.callbackTokenFallback': 'токен обратного выкупа',
    'screen.TokenAdminForm.callbackWholeNumberUntilConfirmed': 'Сумма обратного выкупа должна быть целым числом, пока кошелёк не подтвердит, поддерживает ли {token} дробные значения.',
    'screen.TokenAdminForm.descriptionPermanentlyLocked': 'Описание {tick} заблокировано навсегда и не может быть обновлено.',
    'screen.TokenAdminForm.enterNewDescription': 'Введите новое описание.',
    'screen.TokenAdminForm.enterNewOwnerAddress': 'Введите адрес нового владельца.',
    'screen.TokenAdminForm.invalidBridgeSetting': 'В текущих настройках указано {chains}. Сеть не принимает такое написание, поэтому ни одна сеть не открывается. {remedy}',
    'screen.TokenAdminForm.invalidBridgeSettingCorrect': 'Выберите нужные сети и примените изменения, чтобы исправить настройки.',
    'screen.TokenAdminForm.invalidBridgeSettingFrozen': 'Настройки заморожены, поэтому исправить их нельзя.',
    'screen.TokenAdminForm.invalidNewSupplyDestination': 'Адрес назначения нового выпуска недействителен для {network}.',
    'screen.TokenAdminForm.invalidOwnerAddress': 'Это недействительный адрес {chainName}. Проверьте его на опечатки.',
    'screen.TokenAdminForm.typeLockPermanent': 'Введите LOCK, чтобы подтвердить постоянную блокировку.',
};

export default messages;
