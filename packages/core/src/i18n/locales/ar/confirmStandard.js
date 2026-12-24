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
    'confirmStandard.feeNotKnown': 'غير معروف بعد',
    'confirmStandard.facts': 'تفاصيل الإجراء',
    'confirmStandard.fact.actionCode': 'رمز الإجراء',
    'confirmStandard.fact.locks': 'أقفال',
    'confirmStandard.fact.youSend': 'أنت ترسل',
    'confirmStandard.fact.assetRecipients.one': '{amount} إلى {count} مستلم',
    'confirmStandard.fact.assetRecipients.other': '{amount} إلى {count} مستلمين',
    'confirmStandard.lockChip': '{what} مقفل',
    'confirmStandard.checking': 'جارٍ التحقق من الشبكة…',
    'confirmStandard.change': 'الباقي',
    'confirmStandard.changeNone': 'لا شيء؛ ما يقل عن {amount} {ticker} يذهب إلى الرسوم',
    'confirmStandard.notRefunded': '{value}، لا تُرد في حالة الرفض',
    'confirmStandard.minerCountedSize': 'يُحتسب الحجم بالطريقة التي يحتسب بها المعدّنون هذا النوع من مخرجات البيانات.',
    'confirmStandard.sentence.sendTo': 'أرسل {amount} {tick} إلى',
    'confirmStandard.sentence.sendMany': 'أرسل {totals} إلى {count} مستلمين',
    'confirmStandard.sentence.assetCount': '{count} أصول',
    'confirmStandard.sentence.issue': 'قم بإصدار رمز مميز جديد، {tick}',
    'confirmStandard.sentence.buy': 'شراء {get} لـ {give}',
    'confirmStandard.sentence.publishFile': 'نشر كملف عام',
    'confirmStandard.sentence.publishGatedFile': 'نشر كملف مقيد',
    'confirmStandard.sentence.transferList': 'نقل القائمة إلى المالك الجديد',
    'confirmStandard.sentence.transferThisList': 'انقل هذه القائمة إلى المالك الجديد',
    'confirmStandard.sentence.shareList': 'مشاركة القائمة على كل سلسلة',
    'confirmStandard.newOwner': 'مالك جديد',
    'confirmStandard.fact.list': 'قائمة',
    'confirmStandard.fact.members': 'الأعضاء',
    'confirmStandard.sentence.signTransaction': 'التوقيع على هذه المعاملة',
    'confirmStandard.sentence.unknownAction': 'إجراء غير معروف',
    'confirmStandard.sentence.review': 'قم بمراجعة هذا الإجراء',
    'confirmStandard.status.checked': 'تم التحقق: سينجح هذا الإجراء.',
    'confirmStandard.status.unknownAction': 'إجراء غير معروف',
    'confirmStandard.status.unknownActionBody': 'لا يمكن لهذه المحفظة أن تشرح ما يفعله هذا الإجراء. لا توافق عليه إلا إذا كنت تثق في مصدره.',
    'confirmStandard.warning.fail': 'هذا سوف يفشل',
    'confirmStandard.warning.failUnexplained': 'لم يقدم فحص الشبكة أي سبب.',
    'confirmStandard.warning.signAnyway': 'حدد «التوقيع على أي حال» للموافقة عليه.',
    'confirmStandard.warning.warn': 'تحقق من ذلك قبل الموافقة',
    'confirmStandard.warning.partial': 'تم فحصه جزئيًا فقط',
    'confirmStandard.warning.partialBody': 'لم تتحقق الشبكة إلا من جزء من هذا الإجراء، لذا قد يفشل الباقي.',
    'confirmStandard.warning.partialBatch': 'أكدت الشبكة {accepted} من {total} أوامر في هذه المعاملة. أما الباقي فلا يحمل أي موافقة من الشبكة.',
    'confirmStandard.warning.restricted': 'يمكن تشغيل بعض عمليات التحقق فقط لهذا الإجراء.',
    'confirmStandard.settleChecks.title': 'يُتحقق منه عند التسوية',
    'confirmStandard.settleChecks.body': 'وافقت الشبكة على هذا الإجراء. يتم التحقق من بعض حدود هذا الرمز المميز عند تسويته.',
    'confirmStandard.warning.notCheckedLine': 'لم يتم التحقق منه مع الشبكة، لذلك قد يفشل.',
    'confirmStandard.warning.unreached': 'لم يتم التوصل إلى قرار الشبكة، لذلك تم إجراء عمليات التحقق المحلية فقط.',
    'confirmStandard.warning.oracleFeesOwed': 'على هذه الدفعة رسوم استخدام أوراكل مستحقة لا يستطيع الفحص تأكيد تغطيتها. تحقق من كل مبلغ مستحق قبل الموافقة.',
    'confirmStandard.blocked.password': 'أدخل كلمة المرور الخاصة بك للموافقة.',
    'confirmStandard.blocked.passwordField': 'أدخل كلمة المرور الخاصة بك.',
    'confirmStandard.blocked.device': 'وصّل جهازك وافتح قفله للموافقة.',
    'confirmStandard.blocked.deviceConfirm': 'ضع علامة على أنك راجعت التفاصيل الموجودة على جهازك للموافقة.',
    'confirmStandard.blocked.checking': 'انتظر حتى انتهاء فحص الشبكة، ثم قم بالموافقة.',
    'confirmStandard.blocked.fails': 'سيفشل هذا، لذا لن تقوم الموافقة بإرساله.',
    'confirmStandard.blocked.signAnyway': 'حدد «التوقيع على أي حال» في الأعلى للموافقة.',
    'confirmStandard.blocked.offline': 'أنت غير متصل بالإنترنت. أعد الاتصال للموافقة.',
    'confirmStandard.blocked.testSend': 'اختر كيفية التعامل مع الإرسال التجريبي أعلاه، ثم وافق.',
    'confirmStandard.blocked.wallet': 'اختر محفظة لاستخدامها في الموافقة.',
    'confirmStandard.blocked.signInAddress': 'اختر العنوان الذي تريد تسجيل الدخول به.',
    'confirmStandard.blocked.confirmStep': 'أكمل الخطوة أعلاه "الموافقة"، ثم "الموافقة".',
    'confirmStandard.unreadable': 'تعذرت قراءة هذا الإجراء من المعاملة المُعدّة. لا يمكن الموافقة عليه. ارجع وحاول مرة أخرى.',
};

export default messages;
