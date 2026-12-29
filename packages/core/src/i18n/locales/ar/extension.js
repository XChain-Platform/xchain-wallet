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
    'extension.approval.loading': 'جارٍ تحميل طلب الموافقة…',
    'extension.approval.interrupted': 'تمت مقاطعة هذه الموافقة. ارجع إلى الموقع وحاول مرة أخرى.',
    'extension.approval.loadFailed': 'لم نتمكن من تحميل هذا الطلب. أغلق هذه النافذة وحاول مرة أخرى من الموقع.',
    'extension.approval.unsupported': 'نوع طلب الموافقة غير مدعوم.',
    'extension.popup.checkingPage': 'جارٍ التحقق من توفر الصفحة...',
    'extension.popup.unsupportedPage': 'لا تستطيع XChain Wallet الاتصال بهذه الصفحة.',
    'extension.popup.unsupportedPageHint': 'افتح موقعًا إلكترونيًا عاديًا لاستخدام المحفظة.',
    'extension.approval.reject': 'رفض',
    'extension.approval.requestingSite': 'الموقع الطالب',
    'extension.approval.linkAnswer': 'فُتح من رابط. تُرسل الاستجابة إلى {origin}',
    'extension.approval.invalidLinkTargets': 'يسمي هذا الطلب مواقع مختلفة ولا يمكن الموافقة عليه.',
    'extension.approval.title': 'طلب الموافقة',
    'extension.connect.title': 'ربط المحفظة',
    'extension.connect.approve': 'موافقة',
    'extension.connect.aboutField': 'حول {label}',
    'extension.connect.allowCoin': 'السماح بـ {coin}',
    'extension.connect.chains': 'الشبكات',
    'extension.connect.accounts.share': 'شارك {name}',
    'extension.sign.declaredName': 'الاسم المقدم من الموقع: {name}',
    'extension.sign.loginTitle': 'تسجيل الدخول باستخدام XChain',
    'extension.sign.signInAs': 'تسجيل الدخول باسم',
    'extension.sign.signInAsHint': 'حدد العنوان المعتمد الذي سيستخدمه هذا الموقع لتسجيل الدخول.',
    'extension.sign.noSignInAddress': 'هذا الموقع ليس له عنوان يمكن تسجيل الدخول به.',
    'extension.sign.providerSignInAs': 'تسجيل الدخول باسم',
    'extension.sign.providerNoSignInAddress': 'هذا الموقع ليس له عنوان يمكن تسجيل الدخول به.',
    'extension.sign.passwordHint': 'مطلوب للتوقيع. تبقى كلمة المرور الخاصة بك في هذه النافذة.',
    'extension.sign.feeSetBySite': 'تم تعيينه بواسطة الموقع{rate}',
    'extension.sign.protocolFeeUnavailable': 'تعذر التحقق من رسوم البروتوكول. حاول مرة أخرى.',
    'extension.sign.protocolFeeChecking': 'لا تزال المحفظة تتحقق من رسوم البروتوكول. حاول مرة أخرى عند انتهاء التحقق.',
    'extension.sign.retry': 'التحقق مرة أخرى',
    'extension.sign.alwaysAllow': 'السماح دائمًا لهذا الموقع. يمكنك إلغاء هذا الإذن في المواقع المتصلة.',
    'extension.sign.warningNoun.message': 'رسالة',
    'extension.sign.signingPaths': 'مسارات التوقيع',
    'extension.sign.psbtMissing': 'هذا الطلب يفتقد المعاملة للتوقيع',
    'extension.sign.signInTo': 'تسجيل الدخول إلى',
    'extension.sign.warningNoun.signIn': 'تسجيل الدخول',
    'extension.sign.anotherDevice': 'أنت تقوم بتسجيل الدخول على جهاز آخر على {origin}',
    'extension.sign.oneTimeCode': 'رمز لمرة واحدة',
    'extension.sign.controlCharacters': 'يتم عرض أحرف التحكم بأمان. النص الأصلي {noun} هو ما ستقوم بالتوقيع عليه.',
    'extension.sign.trustSource': 'لا توافق عليه إلا إذا كنت تثق بالمصدر.',
    'extension.sign.agentAccount': 'حساب الوكيل',
    'extension.sign.coSignerAccount': 'حساب الموقّع المشارك',
    'extension.sign.policyRefusal': 'سيرفض الموقّع المشارك ذلك حتى لو وافقت عليه.',
    'extension.sign.confirmThreshold': 'فوق عتبة تأكيد السياسة: قم بمراجعتها بعناية قبل الموافقة عليها.',
    'extension.sign.clockWarning': 'تغيرت ساعة هذا الجهاز بطريقة غير متوقعة، مما قد يؤدي إلى انحراف نافذة الإنفاق. تحقق من التاريخ والوقت قبل الموافقة.',
    'extension.connection.unableToReconnect': 'غير قادر على إعادة الاتصال',
    'extension.connection.reconnectingToWallet': 'جارٍ إعادة الاتصال بالمحفظة…',
    'extension.connection.theWalletBackgroundIsNot': 'خلفية المحفظة لا تستجيب. أعد تحميل النافذة المنبثقة للمحاولة مرة أخرى.',
    'extension.connection.theWalletBackgroundIsRestarting': 'يتم إعادة تشغيل خلفية المحفظة. هذا يجب أن يستغرق لحظة واحدة فقط.',
    'extension.connection.reload': 'إعادة تحميل',
};

export default messages;
