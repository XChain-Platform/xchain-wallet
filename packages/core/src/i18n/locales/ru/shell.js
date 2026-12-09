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
    'shell.markets.selectAsset': 'Выберите актив',
    'shell.markets.back': 'Назад к рынкам',
    'shell.settings.back': 'Назад к настройкам',
    'shell.privateKeyQr': 'QR-код закрытого ключа',
    'shell.messageSent': 'Сообщение отправлено',
    'shell.cannotOpenLink': 'Не удается открыть ссылку',
    'shell.waitingLinkDropped': 'Ожидавшая ссылка на платеж была отброшена.',
    'shell.dismiss': 'Закрыть уведомление',
    'shell.unknownState': 'неизвестное состояние «{state}»',
    'shell.reachabilityLine.lastChecked': 'Последняя проверка: {time} назад.',
    'shell.reachabilityLine.seconds': '{value} с',
    'shell.reachabilityLine.minutes': '{value} мин',
    'shell.reachabilityLine.hours': '{value} ч',
    'shell.reachabilityLine.unknown': 'Неизвестно',
    'shell.queuedBroadcastBanner.transactionsReady': '{count, plural, one {# транзакция готова к отправке.} few {# транзакции готовы к отправке.} many {# транзакций готовы к отправке.} other {{count} транзакции готовы к отправке.}}',
    'shell.queuedBroadcastBanner.review': 'Просмотреть',
    'shell.queuedBroadcastBanner.transactionSent': 'Транзакция отправлена.',
    'shell.queuedBroadcastBanner.transactionRemoved': 'Транзакция удалена из очереди.',
    'shell.queuedBroadcastBanner.removeFailed': 'Не удалось удалить эту транзакцию. Она всё ещё ожидает отправки.',
    'shell.queuedBroadcastBanner.removeUnconfirmed': 'Не удалось подтвердить удаление этой транзакции. Проверьте очередь ещё раз.',
    'shell.queuedBroadcastBanner.permanentFailureRemoved': 'Сеть окончательно отклонила эту транзакцию, поэтому она была удалена из очереди. Сначала проверьте активность: возможно, транзакция уже прошла.',
    'shell.queuedBroadcastBanner.removedWithoutSending': 'Этой транзакции больше нет в очереди, и на этот раз она не была отправлена. Проверьте активность, чтобы узнать, что с ней произошло.',
    'shell.queuedBroadcastBanner.sendingElsewhere': 'Эта транзакция отправляется из другого окна приложения. Дождитесь завершения отправки.',
    'shell.queuedBroadcastBanner.retryAfter': 'Отправить транзакцию не удалось, и она всё ещё находится в очереди. Повторите попытку через {seconds} {seconds, plural, one {секунду} few {секунды} many {секунд} other {секунды}}.',
    'shell.queuedBroadcastBanner.retryWhenReachable': 'Отправить транзакцию не удалось, и она всё ещё находится в очереди. Можно повторить попытку отправки, когда сеть снова станет доступна.',
    'shell.queuedBroadcastBanner.justNow': 'только что',
    'shell.queuedBroadcastBanner.secondsAgo': '{value} с назад',
    'shell.queuedBroadcastBanner.minutesAgo': '{value} мин назад',
    'shell.queuedBroadcastBanner.hoursAgo': '{value} ч назад',
    'shell.header.appHeader': 'Заголовок приложения',
    'shell.header.notifications': 'Уведомления',
    'shell.header.notificationsUnread': 'Уведомления, непрочитанных: {count}',
    'shell.header.notificationsAction': 'Уведомления, непрочитанных: {count}, требует вашего действия: {action}',
    'shell.settingsButton.noWallet': 'Нет кошелька',
    'shell.devVariantBadge.devVariant': 'Вариант для разработки: {variant}',
    'shell.devVariantBadge.dragToMove': 'Перетащите, чтобы переместить',
    'shell.devVariantBadge.variant': 'вариант',
    'shell.devVariantBadge.thresholdPx': 'Порог: {THRESHOLD_PX} px',
    'shell.devVariantBadge.pickVariant': 'Выберите вариант',
    'shell.devVariantBadge.autoByViewport': 'авто · по размеру окна',
    'shell.devVariantBadge.smallMobile': 'малый · мобильный',
    'shell.devVariantBadge.fullDesktop': 'полный · настольный',
    'shell.devVariantBadge.sidebarChromePanel': 'боковая панель · панель Chrome',
    'shell.devVariantBadge.extensionChromePopup': 'расширение · всплывающее окно Chrome',
};

export default messages;
