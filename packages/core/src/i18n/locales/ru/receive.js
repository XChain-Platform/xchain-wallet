// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    "receive.thisWalletIsInSigner": "Этот кошелек используется для подписи на другом телефоне. Он подписывает транзакции, созданные на том телефоне, но не имеет адреса для получения средств. Режим кошелька указан в разделе «Сведения о кошельке» и был выбран при настройке.",
    "receive.chooseAReceiveAddress": "Выберите адрес получения",
    "receive.generateNewAddress": "Создать новый адрес",
    "receive.newAddress": "Новый",
    "receive.copyQrCode": "Копировать QR-код",
    "receive.copyPaymentLink": "Скопировать ссылку для оплаты",
    "receive.shareQrPaymentLink": "Поделиться QR-ссылкой для оплаты",
    "receive.viewAddressInBlockExplorer": "Посмотреть адрес в обозревателе блоков",
    "receive.qrActions": "Действия с запросом платежа",
    "receive.copyQrCodeDescription": "Изображение QR-кода, готовое для вставки в сообщение",
    "receive.copyPaymentLinkDescription": "Адрес и сумма в виде одной ссылки для вставки.",
    "receive.shareQrPaymentLinkDescription": "Отправить ссылку и QR-код через другое приложение",
    "receive.viewAddressInBlockExplorerDescription": "Этот адрес и его платежи в обозревателе",
    "receive.generateNewAddressDescription": "Новый адрес в этой сети для следующего платежа",
    "receive.waitingForQr": "Будет готово после появления QR-кода",
    "receive.generateAnAddressToStart": "Создайте адрес, чтобы начать получать.",
    "receive.generateAnAddress": "Создать адрес",
    "receive.addressType": "Тип адреса",
    "receive.noAddressOfType": "Адреса {addressType} пока нет. Создайте его для получения средств с этого типа адреса.",
    "receive.qrCodeFor": "QR-код для {address}",
    "receive.renderingQr": "Создание QR-кода…",
    "receive.chooseReceiveAddress": "Выбрать адрес получения",
    "receive.addressHelp": "Адрес, на который плательщик отправляет. Выберите его, чтобы скопировать, или используйте кнопку списка, чтобы выбрать другой адрес или сеть.",
    "receive.assetHelp": "Монета или токен, в котором вы хотите получить оплату. Выбранный актив добавляется в QR-код и платежную ссылку вместе с адресом.",
    "receive.amountHelp": "Необязательно. Запрашиваемая сумма добавляется в QR-код и платежную ссылку, чтобы кошелек плательщика заполнил ее автоматически.",
    "receive.verifyThisReceiveAddressOn": "Проверьте этот адрес получения на аппаратном кошельке",
    "receive.copyReceiveAddress": "Копировать адрес получения",
    "receive.your": "Ваш",
    "receive.addressVerifiedOnDevice": "✅ Адрес проверен на {hwDeviceLabel, select, device {устройстве} other {устройстве {hwDeviceLabel}}}. Его можно безопасно передавать.",
    "receive.deviceShowedDifferentAddress": "{hwDeviceLabel, select, device {Устройство} other {Устройство {hwDeviceLabel}}} показало другой адрес. Не используйте этот адрес. Отключите устройство и подключите его заново.",
    "receive.verifyAddressOnDeviceHint": "Перед передачей проверьте этот адрес на {hwDeviceLabel, select, device {устройстве} other {устройстве {hwDeviceLabel}}}. Это защищает вас, если компьютер был взломан.",
    "receive.checkYour": "Проверьте {hwDeviceLabel, select, device {устройство} other {{hwDeviceLabel}}}…",
    "receive.verifyOnYour": "Проверить на {hwDeviceLabel, select, device {устройстве} other {устройстве {hwDeviceLabel}}}",
    "receive.multisigReceiveAddress": "Мультиподписной адрес получения",
    "receive.multisigQrCodeFor": "QR-код мультиподписи для {address}",
    "receive.renderingMultisigQr": "Создание QR-кода мультиподписи…",
    "receive.copyMultisignatureReceiveAddress": "Копировать адрес получения с мультиподписью",
    "receive.peopleWhoCanSignCosigners": "Люди, которые могут подписывать (соподписанты):",
    "receive.receivePayment": "Получить оплату",
    "receive.unlinkedDevice": "Этот адрес создан до появления привязки аппаратных устройств, поэтому он не может подписывать в этом кошельке. Чтобы перевести эти средства, используйте кошелёк производителя устройства.",
};

export default messages;
