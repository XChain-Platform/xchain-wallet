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
    'screen.TokenPicker.selectAsset': 'اختر {asset}{chain}',
    'screen.TokenPicker.onChain': ' على {chain}',
    'screen.TokenPicker.loadBalancesFailed': 'تعذر تحميل الأرصدة.',
    'screen.TokenPicker.filter': 'تصفية العملات والرموز المميزة',
    'screen.TokenPicker.noTokensTitle': 'لا توجد رموز مميزة للاختيار منها',
    'screen.TokenPicker.incompleteBalanceTitle': 'بيانات الرصيد غير مكتملة',
    'screen.TokenPicker.noMatchesTitle': 'لا توجد أرصدة مطابقة',
    'screen.TokenPicker.noReceiveBalancesTitle': 'لا توجد أرصدة للاستلام عليها بعد',
    'screen.TokenPicker.noNetworkBalancesTitle': 'لا توجد أرصدة على هذه الشبكة',
    'screen.TokenPicker.explicitEmptyBody': 'ستظهر هنا الرموز المميزة التي يمكن لهذا النموذج استخدامها.',
    'screen.TokenPicker.incompleteBalanceBody': 'تعذرت قراءة بعض أرصدة الرموز المميزة، لذا قد تكون هذه القائمة غير مكتملة.',
    'screen.TokenPicker.noMatchesBody': 'لا توجد أرصدة تطابق "{query}".',
    'screen.TokenPicker.receiveEmptyBody': 'اختر شبكة لعرض عنوان استلام جديد لها.',
    'screen.TokenPicker.sendEmptyBody': 'ستظهر هنا أرصدة العملات والرموز المميزة القابلة للإرسال بعد استلام الأموال.',
    'screen.TokenPicker.networkEmptyBody': 'ستظهر أرصدة هذه الشبكة هنا بعد أن تستلم هذه المحفظة أموالًا.',
    'screen.TokenPicker.heldElsewhereFrom': 'يحتوي عنوان آخر في هذه المحفظة على {tokens}. اختر ذلك العنوان في حقل عنوان المصدر.',
    'screen.TokenPicker.heldElsewhereActive': 'يحتوي عنوان آخر في هذه المحفظة على {tokens}. عيّن ذلك العنوان نشطًا لاستخدامه هنا.',
    'screen.TokenPicker.onPlatform': 'على المنصة',
    'screen.TokenPicker.searchingPlatform': 'جارٍ البحث في المنصة',

    'screen.TradeOwnerActionForm.editLower': 'تعديل',
    'screen.TradeOwnerActionForm.actionTitle': '{action} {noun}',
    'screen.TradeOwnerActionForm.queuedAction': 'تم وضع {action} {noun} في قائمة الانتظار',
    'screen.TradeOwnerActionForm.unsignedAction': 'عملية {action} {noun} غير موقعة',
    'screen.TradeOwnerActionForm.actionResult': 'نتيجة {action} {noun}',
    'screen.TradeOwnerActionForm.cancelBroadcast': 'بث الإلغاء',
    'screen.TradeOwnerActionForm.editBroadcast': 'بث التعديل',
    'screen.TradeOwnerActionForm.viewOnExplorer': 'عرض في المستكشف ↗',
    'screen.TradeOwnerActionForm.watcherModeBody': 'وضع المراقب: يؤدي هذا إلى تجهيز المعاملة لجهاز التوقيع غير المتصل بالشبكة. وقّعها هناك، ثم انقل المعاملة الموقعة إلى محفظة يمكنها بثها.',
    'screen.TradeOwnerActionForm.ownerOnly': 'لا يمكن تغيير {noun} هذا إلا بواسطة العنوان الذي أنشأه.',
    'screen.TradeOwnerActionForm.changesTitle': 'تغييرات {noun}',
    'screen.TradeOwnerActionForm.noChanges': 'لا توجد تغييرات',
    'screen.TradeOwnerActionForm.changeCount': '{count} {unit}',
    'screen.TradeOwnerActionForm.change': 'تغيير',
    'screen.TradeOwnerActionForm.changes': 'تغييرات',
    'screen.TradeOwnerActionForm.give': 'تقديم',
    'screen.TradeOwnerActionForm.get': 'استلام',
    'screen.TradeOwnerActionForm.keepAllowList': 'الإبقاء على قائمة السماح الحالية',
    'screen.TradeOwnerActionForm.keepBlockList': 'الإبقاء على قائمة الحظر الحالية',

    'screen.VerifySignatureForm.verifyFailed': 'تعذر التحقق من هذا التوقيع. تحقق من الشبكة والعنوان والرسالة والتوقيع.',
    'screen.VerifySignatureForm.signerAddressRequired': 'أدخل عنوان الموقّع.',
    'screen.VerifySignatureForm.messageRequired': 'أدخل الرسالة الأصلية.',
    'screen.VerifySignatureForm.signatureRequired': 'أدخل التوقيع.',

    'screen.ViewPrivateKey.noExportableKeyError': 'لا يوجد لهذا العنوان مفتاح خاص قابل للتصدير.',
    'screen.ViewPrivateKey.loadKeyFailed': 'تعذر تأكيد كلمة المرور أو تحميل هذا المفتاح الخاص.',
    'screen.ViewPrivateKey.hardwareTitle': 'المفتاح الخاص موجود على جهاز التوقيع الخاص بك',
    'screen.ViewPrivateKey.hardwareBody': 'المفتاح الخاص لهذا العنوان موجود على جهاز {device}. لا تطّلع عليه المحفظة ولا تخزّنه مطلقًا.',
    'screen.ViewPrivateKey.hardwareRecoveryBody': 'لاستعادة هذا المفتاح، استخدم أدوات الاسترداد الخاصة بجهاز {device} نفسه (عبارة الاسترداد أو بطاقة الاسترداد أو تطبيق الاسترداد الخاص بالشركة المصنّعة).',
    'screen.ViewPrivateKey.watchOnlyTitle': 'لا يوجد مفتاح خاص لهذا العنوان',
    'screen.ViewPrivateKey.watchOnlyBody': 'هذا عنوان للمراقبة فقط. تراقبه المحفظة فحسب، ولا يُخزّن هنا أي مفتاح خاص ولا يمكن توقيع أي شيء من خلاله.',
    'screen.ViewPrivateKey.beforeContinue': 'قبل المتابعة',
    'screen.ViewPrivateKey.understandAction': 'أفهم ذلك',
    'screen.ViewPrivateKey.qrCodeAlt': 'رمز QR للمفتاح الخاص',
    'screen.ViewPrivateKey.addressHelp': 'العنوان الذي يتحكم فيه هذا المفتاح. يمكن لأي شخص يحمل المفتاح إنفاق ما يحتفظ به هذا العنوان.',
    'screen.ViewPrivateKey.copyPrivateKey': 'نسخ المفتاح الخاص',
    'screen.ViewPrivateKey.clipboardNoExpiry': 'تظل النُسخ الحساسة في الحافظة حتى تُستبدل.',
    'screen.ViewPrivateKey.clipboardExpiry': 'تنتهي صلاحية النُسخ الحساسة في الحافظة بعد {seconds} ثانية.',
    'screen.ViewPrivateKey.passwordHelp': 'كلمة المرور التي تفتح هذه المحفظة على هذا الجهاز. لا يظهر المفتاح الخاص إلا بعد تأكيدها.',

    'screen.ViewRecoveryPhrase.noRecoveryPhraseError': 'استُوردت هذه المحفظة من مفتاح خاص فقط. لا توجد عبارة استرداد لعرضها.',
    'screen.ViewRecoveryPhrase.revealFailed': 'تعذر عرض عبارة الاسترداد. حاول مرة أخرى.',

    'screen.WalletDetails.exitDemoFailed': 'تعذر الخروج من الوضع التجريبي.',
    'screen.WalletDetails.walletListUnavailable': 'الدالة messaging.listWallets غير متاحة في بيئة التشغيل هذه.',
    'screen.WalletDetails.walletNotFound': 'لم يتم العثور على المحفظة.',
    'screen.WalletDetails.freewalletLegacy': 'FreeWallet (Counterwallet القديمة)',
    'screen.WalletDetails.showRecoveryPhrase': 'عرض عبارة الاسترداد',
    'screen.WalletDetails.passphraseDisabled': 'معطلة',
    'screen.WalletDetails.passphraseStored': 'مخزنة',
    'screen.WalletDetails.passphraseNeeded': 'تحتاج إلى عبارة المرور الخاصة بها مرة واحدة. اقفل المحفظة، وستطلبها شاشة إلغاء القفل.',
    'screen.WalletDetails.autoWipeImminent': 'المحو التلقائي وشيك',
    'screen.WalletDetails.autoWipeHoursMinutes': 'سيتم محوها تلقائيًا خلال {hours} ساعة و{minutes} دقيقة',
    'screen.WalletDetails.autoWipeHours': 'سيتم محوها تلقائيًا خلال {hours} ساعة',
    'screen.WalletDetails.autoWipeMinutes': 'سيتم محوها تلقائيًا خلال {minutes} دقيقة',
    'screen.WalletDetails.autoWipeUnderMinute': 'سيتم محوها تلقائيًا خلال أقل من دقيقة',

    'screen.WalletPicker.switchFailed': 'تعذر تبديل المحفظة. حاول مرة أخرى.',
};

export default messages;
