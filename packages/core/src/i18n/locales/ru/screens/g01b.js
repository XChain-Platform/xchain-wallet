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
    'screen.AdvancedSection.unknownTransaction': 'Неизвестная транзакция',
    'screen.GiveGetQuick.amountWithTicker': '{label} ({tick})',
    'screen.GiveGetQuick.asset': '{label}: {tick}',
    'screen.GiveGetQuick.assetOnChain': '{label}: {tick} в сети {chain}',
    'screen.GiveGetQuick.assetPlaceholder': '{label}: {placeholder}',
    'screen.GiveGetQuick.edit': 'Изменить',
    'screen.GiveGetQuick.editSummary': '{editLabel} {title}: {summary}',
    'screen.GiveGetQuick.editTitle': '{editLabel} {title}:',
    'screen.HardwareFirstRun.createWalletFailed': 'Не удалось создать кошелёк. Повторите попытку.',
    'screen.HardwareFirstRun.hardwareWalletUnavailable': 'Это приложение не может создать здесь аппаратный кошелёк.',
    'screen.HardwareFirstRun.passwordHelp': 'Ваш пароль открывает это приложение на этом устройстве. Ваши ключи остаются на аппаратном кошельке, поэтому, если вы забудете пароль, вы сможете снова подключить аппаратный кошелёк. Не менее {minLength} символов.',
    'screen.HardwareFirstRun.setPassword': 'Задать пароль',
    'screen.HwFirmwareBanner.checkInstalledVersion': 'Перед подписанием проверьте установленную версию в приложении производителя. После любого обновления снова подключите и разблокируйте устройство.',
    'screen.HwFirmwareBanner.doNotSignLatestFirmware': 'Пока не подписывайте. Установите последнюю версию прошивки с помощью средства обновления производителя, затем снова подключите и разблокируйте устройство.',
    'screen.HwFirmwareBanner.firmwareStatusUnknown': 'Состояние прошивки неизвестно',
    'screen.HwFirmwareBanner.firmwareUpdateRecommended': 'Рекомендуется обновить прошивку',
    'screen.HwFirmwareBanner.installLatestFirmware': 'Установите последнюю версию прошивки с помощью средства обновления производителя, затем снова подключите и разблокируйте устройство.',
    'screen.HwFirmwareBanner.installRecommendedVersion': 'Установите прошивку версии {recommended} или новее с помощью средства обновления производителя, затем снова подключите и разблокируйте устройство.',
    'screen.HwFirmwareBanner.unsupportedFirmware': 'Неподдерживаемая прошивка',
    'screen.HwFirmwareBanner.updateFirmwareBeforeSigning': 'Обновите прошивку перед подписанием',
    'screen.HwSignBlock.connectionAdvice': 'Проверьте подключение устройства, разблокируйте его и повторите попытку.',
    'screen.HwSignBlock.deviceLocked': 'Устройство заблокировано. Разблокируйте его и повторите попытку.',
    'screen.HwSignBlock.deviceNotDetected': 'Устройство не обнаружено. Проверьте его подключение, разблокируйте его и повторите попытку.',
    'screen.HwSignBlock.deviceNotDetectedDetail': 'Устройство не обнаружено. {detail}',
    'screen.HwSignBlock.openCorrectLedgerApp': 'Откройте нужное приложение на устройстве Ledger и повторите попытку.',
    'screen.HwSignBlock.openLedgerApp': 'Откройте приложение {app} на устройстве Ledger и повторите попытку.',
    'screen.HwSignBlock.reachDevice': 'Не удалось связаться с устройством.',
    'screen.HwSignBlock.reachDeviceAdvice': 'Проверьте подключение и повторите попытку.',
    'screen.HwSignBlock.reachDeviceDetail': 'Не удалось связаться с устройством. {detail}',
    'screen.HwSignBlock.ready': 'Готово. 1. Нажмите кнопку подписания ниже. 2. Проверьте все сведения на устройстве. 3. Одобрите операцию на устройстве, только если всё совпадает. Чтобы отменить, отклоните операцию на устройстве; ничего не будет подписано.',
    'screen.HwSignBlock.signingCancelled': 'Подписание было отменено на вашем устройстве. Ничего не было подписано. Проверьте сведения и повторите попытку, когда будете готовы.',
    'screen.HwSignBlock.trezorLocked': 'Устройство заблокировано. Введите PIN-код на устройстве Trezor.',
    'screen.HwSignBlock.unsupportedNetwork': 'Это устройство не поддерживает подписание в сети {network}. Вместо этого используйте адрес программного кошелька.',
    'screen.HwSignBlock.unsupportedUnknownNetwork': 'Это устройство не поддерживает подписание в этой сети. Вместо этого используйте адрес программного кошелька.',
    'screen.LearnNote.actionBody': 'Проверьте суммы и адреса перед одобрением операции в сети, поскольку переданную в сеть транзакцию нельзя отозвать.',
    'screen.LearnNote.actionNetworkBody': 'Проверьте суммы и адреса перед одобрением операции в сети {chainLabel}, поскольку переданную в сеть транзакцию нельзя отозвать.',
    'screen.LearnNote.dismissLearnNote': 'Закрыть обучающую заметку',
    'screen.LearnNote.learnMore': 'Подробнее',
    'screen.LearnNote.messageBody': 'Подписывайте только понятный вам текст, поскольку подпись подтверждает ваше одобрение, не перемещая монеты и не взимая комиссию.',
    'screen.LearnNote.psbtBody': 'Перед одобрением проверьте каждый вход и выход, поскольку эту транзакцию создало другое приложение, а не ваш кошелёк.',
    'screen.MarketLifecycleTimeline.edited': 'Изменено',
    'screen.MarketLifecycleTimeline.filledMatched': 'Исполнено / найдено совпадение',
    'screen.MarketLifecycleTimeline.loadTimelineFailed': 'Не удалось загрузить хронологию.',
    'screen.MarketLifecycleTimeline.timelineUnavailable': 'Хронология недоступна.',
    'screen.MultipartUploadPanel.allPartsUploaded': 'Загружены все части ({totalParts}). Ожидание завершения сборки файла.',
    'screen.MultipartUploadPanel.paidTransactions': '{count}: {count, plural, one {столько транзакций уже оплачено} other {столько транзакций уже оплачено}}',
    'screen.MultipartUploadPanel.uploadingPart': 'Загрузка части {currentPart} из {totalParts}',
    'screen.MultipartUploadPanel.waitingForFileAssembly': 'Ожидание сборки файла',
};

export default messages;
