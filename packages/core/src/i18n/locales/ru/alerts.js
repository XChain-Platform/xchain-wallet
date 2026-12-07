// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'alerts.title': 'Уведомления',
    'alerts.empty.title': 'Уведомлений нет',
    'alerts.empty.body': 'Здесь появятся сведения об операциях кошелька, безопасности и изменениях цен.',
    'alerts.markAllRead': 'Отметить все как прочитанные',
    'alerts.unread': 'Непрочитанные',
    'alerts.search': 'Поиск уведомлений',
    'alerts.filter': 'Фильтр уведомлений',
    'alerts.filterType': 'Тип уведомления',
    'alerts.filterTypeHelp': 'Показывает только отмеченные вами уведомления: непрочитанные или уведомления одного либо нескольких типов, например о платежах или безопасности.',
    'alerts.matches': 'Подходящих уведомлений: {count}',
    'alerts.paymentDue.autoPayCannotSign': 'Автооплата не может подписать транзакцию с этого адреса. Нажмите, чтобы оплатить.',
    'alerts.type.all': 'Все типы',
    'alerts.type.payments': 'Платежи',
    'alerts.type.messages': 'Сообщения',
    'alerts.type.security': 'Безопасность',
};

export const alertsAutopayCannotSign = messages['alerts.paymentDue.autoPayCannotSign'];
export default messages;
