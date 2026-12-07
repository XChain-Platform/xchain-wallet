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
    'actionDetail.back': 'العودة إلى السجل',
    'actionDetail.title': 'الإجراء',
    'actionDetail.empty.title': 'لم يتم تحديد أي إجراء',
    'actionDetail.empty.body': 'تظهر تفاصيل الإجراء هنا بعد تحديد الإجراء.',
    'actionDetail.offline': 'أنت غير متصل بالإنترنت. يتم عرض تفاصيل الإجراء المحفوظة. ستتوفر إجراءات الشبكة عند عودة اتصالك.',
    'actionDetail.actions.label': 'إجراءات هذه المعاملة',
    'actionDetail.actions.speedUp': 'تسريع',
    'actionDetail.actions.speedingUp': 'تسريع…',
    'actionDetail.actions.speedUpDescription': 'أرسله مرة أخرى برسوم أعلى حتى يتم التأكيد عاجلاً',
    'actionDetail.actions.dismissFailed': 'إزالة من السجل',
    'actionDetail.actions.dismissFailedDescription': 'قم بمسح هذا الإرسال الفاشل من السجل الخاص بك',
    'actionDetail.actions.viewDispenser': 'عرض الموزع',
    'actionDetail.actions.viewDispenserDescription': 'افتح الموزع الذي أنشأه هذا الإجراء',
    'actionDetail.actions.openNewWindow': 'فتح في نافذة جديدة',
    'actionDetail.actions.openNewWindowDescription': 'أبقِ هذا الإجراء مفتوحًا في نافذته الخاصة',
    'actionDetail.actions.viewOnExplorer': 'عرض على المستكشف',
    'actionDetail.actions.viewOn': 'عرض على {explorer}',
    'actionDetail.actions.explorerDescription': 'شاهد هذه المعاملة على مستكشف الكتل',
    'actionDetail.actions.shareReceipt': 'مشاركة الإيصال',
    'actionDetail.actions.shareReceiptDescription': 'شارك التفاصيل العامة لهذه المعاملة',
    'actionDetail.actions.copyReceipt': 'نسخ الإيصال',
    'actionDetail.actions.copyReceiptDescription': 'انسخ التفاصيل العامة لهذه المعاملة',
    'actionDetail.actions.saveContact': 'حفظ كجهة اتصال',
    'actionDetail.actions.saveContactDescription': 'احفظ عنوان الطرف الآخر في جهات الاتصال الخاصة بك',
    'actionDetail.actions.cancelTransaction': 'إلغاء المعاملة',
    'actionDetail.actions.cancelling': 'جارٍ الإلغاء…',
    'actionDetail.actions.cancelDescription': 'أرسل العملات مرة أخرى إلى هذه المحفظة قبل أن يتم تأكيدها',
    'actionDetail.receipt.shareTitle': 'إيصال معاملة XChain',
    'actionDetail.receipt.copied': 'تم نسخ إيصال المعاملة.',
    'actionDetail.receipt.shareUnavailable': 'المشاركة غير متاحة.',
    'actionDetail.hero.to': 'تم الإرسال إلى',
    'actionDetail.hero.from': 'تم الاستلام من',
    'actionDetail.hero.source': 'أُنشئت من',
    'actionDetail.status.label': 'حالة المعاملة',
    'actionDetail.status.confirmed': 'تم تأكيد المعاملة',
    'actionDetail.step.signed': 'تم التوقيع',
    'actionDetail.step.broadcast': 'بث',
    'actionDetail.step.processed': 'تمت المعالجة',
    'actionDetail.step.dropped': 'أُسقطت',
    'actionDetail.step.notSeen': 'لم تُرَ',
    'actionDetail.stepState.done': 'مكتمل',
    'actionDetail.stepState.current': 'قيد التقدم',
    'actionDetail.stepState.todo': 'لم يبدأ',
    'actionDetail.stepState.problem': 'متوقف',
    'actionDetail.view.label': 'عرض الإجراء',
    'actionDetail.field.verification': 'التحقق',
    'actionDetail.field.firstSeen': 'شوهد لأول مرة',
    'actionDetail.field.broadcastAt': 'وقت البث',
    'actionDetail.field.replacement': 'معاملة الاستبدال',
    'actionDetail.field.failureDetails': 'تفاصيل الفشل',
    'actionDetail.field.output': 'الإخراج {number}',
    'actionDetail.output.amountTo': '{amount} {tick} إلى',
    'actionDetail.help.networkFee': 'الرسوم التي فرضتها الشبكة لتضمين هذه المعاملة في كتلة، والمدفوعة بعملة الشبكة.',
    'actionDetail.help.total': 'المبلغ بالإضافة إلى رسوم الشبكة: كل ما أخذته هذه المعاملة من المحفظة.',
    'actionDetail.contact.help': 'الاسم الذي يتم حفظ هذا العنوان به في جهات الاتصال الخاصة بك.',
    'actionDetail.contact.nameRequired': 'الاسم مطلوب.',
};

export default messages;
