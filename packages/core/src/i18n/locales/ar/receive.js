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
    'receive.thisWalletIsInSigner': 'هذه المحفظة هي جهاز التوقيع لهاتف آخر. توقّع المعاملات التي ينشئها ذلك الهاتف، لكنها لا تحتوي على عنوان لاستلام الأموال. يظهر وضعها في تفاصيل المحفظة وقد اختير عند إعدادها.',
    'receive.chooseAReceiveAddress': 'اختر عنوان الاستلام',
    'receive.generateNewAddress': 'إنشاء عنوان جديد',
    'receive.newAddress': 'جديد',
    'receive.copyQrCode': 'نسخ رمز QR',
    'receive.copyPaymentLink': 'انسخ رابط الدفع',
    'receive.shareQrPaymentLink': 'مشاركة رابط الدفع ورمز QR',
    'receive.viewAddressInBlockExplorer': 'عرض العنوان في مستكشف الكتل',
    'receive.qrActions': 'إجراءات طلب الدفع',
    'receive.copyQrCodeDescription': 'صورة QR جاهزة للصقها في رسالة',
    'receive.copyPaymentLinkDescription': 'العنوان والمبلغ في رابط واحد للصقه',
    'receive.shareQrPaymentLinkDescription': 'أرسل الرابط ورمز QR عبر تطبيق آخر',
    'receive.viewAddressInBlockExplorerDescription': 'هذا العنوان ومدفوعاته على المستكشف',
    'receive.generateNewAddressDescription': 'عنوان جديد على هذه الشبكة للدفعة القادمة',
    'receive.waitingForQr': 'جاهز بمجرد ظهور رمز QR',
    'receive.generateAnAddressToStart': 'قم بإنشاء عنوان لبدء الاستلام.',
    'receive.generateAnAddress': 'إنشاء عنوان',
    'receive.addressType': 'نوع العنوان',
    'receive.noAddressOfType': 'لا يوجد عنوان {addressType} حتى الآن. قم بإنشاء واحد لتلقي الأموال باستخدام نوع العنوان هذا.',
    'receive.qrCodeFor': 'رمز QR لـ {address}',
    'receive.renderingQr': 'جارٍ إنشاء رمز QR…',
    'receive.chooseReceiveAddress': 'اختر عنوان الاستلام',
    'receive.addressHelp': 'العنوان الذي يرسل إليه الدافع. حدده لنسخه، أو استخدم زر القائمة لاختيار عنوان آخر من عناوينك أو شبكة أخرى.',
    'receive.assetHelp': 'العملة أو الرمز المميز الذي تريد تلقي المدفوعات به. يُضاف إلى رمز QR ورابط الدفع مع العنوان.',
    'receive.amountHelp': 'اختياري. المبلغ الذي تطلبه: يُضاف إلى رمز QR ورابط الدفع، فتملؤه محفظة الدافع.',
    'receive.verifyThisReceiveAddressOn': 'تحقق من عنوان الاستلام هذا على محفظة الأجهزة',
    'receive.copyReceiveAddress': 'نسخ عنوان الاستلام',
    'receive.your': 'الخاص بك',
    'receive.addressVerifiedOnDevice': '✅ تم التحقق من العنوان على {hwDeviceLabel, select, device{جهاز} other{{hwDeviceLabel}}} الخاص بك. يمكن مشاركته بأمان.',
    'receive.deviceShowedDifferentAddress': 'أظهر {hwDeviceLabel, select, device{جهاز} other{{hwDeviceLabel}}} عنوانًا مختلفًا. لا تستخدم هذا العنوان. افصل الجهاز وأعد إقرانه.',
    'receive.verifyAddressOnDeviceHint': 'تحقق من هذا العنوان على جهازك {hwDeviceLabel, select, device{جهاز} other{{hwDeviceLabel}}} قبل مشاركته. وهذا يحميك إذا تم اختراق جهاز الكمبيوتر الخاص بك.',
    'receive.checkYour': 'تحقق من {hwDeviceLabel, select, device{الجهاز} other{{hwDeviceLabel}}}…',
    'receive.verifyOnYour': 'التحقق على {hwDeviceLabel, select, device{الجهاز} other{{hwDeviceLabel}}} الخاص بك',
    'receive.multisigReceiveAddress': 'عنوان استلام بتوقيع متعدد',
    'receive.multisigQrCodeFor': 'رمز QR للتوقيع المتعدد للعنوان {address}',
    'receive.renderingMultisigQr': 'جارٍ إنشاء رمز QR للتوقيع المتعدد...',
    'receive.copyMultisignatureReceiveAddress': 'انسخ عنوان استلام التوقيع المتعدد',
    'receive.peopleWhoCanSignCosigners': 'الأشخاص الذين يمكنهم التوقيع (المشاركون في التوقيع):',
    'receive.receivePayment': 'استلام دفعة',
    'receive.unlinkedDevice': 'أُنشئ هذا العنوان قبل ميزة ربط الأجهزة، لذلك لا يمكنه التوقيع في هذه المحفظة. استخدم محفظة الشركة المصنّعة للجهاز لنقل هذه الأموال.',
};

export default messages;
