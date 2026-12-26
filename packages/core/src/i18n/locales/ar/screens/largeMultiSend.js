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
    'screen.LargeMultiSend.availableAmount': 'المتاح: {amount} {tick}',
    'screen.LargeMultiSend.balanceRetrying': 'لم يتم تحميل رصيدك. تحاول المحفظة مرة أخرى.',
    'screen.LargeMultiSend.tokensPartlyUnavailable': 'لم يتم تحميل بعض الرموز، لذلك لا يمكن إرسال سوى {nativeTick} والرموز المعروضة من هنا. ارجع وافتح الإرسال الكبير للمحاولة مرة أخرى.',
    'screen.LargeMultiSend.tokensUnavailable': 'لم يتم تحميل رموزك، لذلك لا يمكن إرسال سوى {nativeTick} من هنا. ارجع وافتح الإرسال الكبير للمحاولة مرة أخرى.',
    'screen.LargeMultiSend.batchNumber': 'الدفعة {batch}',
    'screen.LargeMultiSend.chooseCsv': 'اختر ملف CSV',
    'screen.LargeMultiSend.chooseCsvHelp': 'استخدم ملف CSV بعمودين، العنوان والمبلغ، مع مستلم واحد في كل صف.',
    'screen.LargeMultiSend.confirmMessage': 'إرسال {rows} صفوف إلى {recipients} مستلمين ضمن نحو {transactions} معاملات؟',
    'screen.LargeMultiSend.confirmSend': 'تأكيد الإرسال',
    'screen.LargeMultiSend.confirmTitle': 'تأكيد الإرسال الجماعي',
    'screen.LargeMultiSend.doneMessage': 'اكتملت كل الدفعات.',
    'screen.LargeMultiSend.duplicateGroups': 'مجموعات مكررة',
    'screen.LargeMultiSend.error.load': 'تعذر تحميل عنوان الإرسال والأرصدة. حاول مرة أخرى.',
    'screen.LargeMultiSend.error.request': 'تعذر إكمال هذا الإرسال الجماعي. حاول مرة أخرى.',
    'screen.LargeMultiSend.feeRate': 'معدل الرسوم',
    'screen.LargeMultiSend.feeRateHelp': 'يُطبَّق معدل الرسوم هذا، بوحدة ساتوشي لكل بايت افتراضي، على كل دفعة.',
    'screen.LargeMultiSend.fileHint': 'استخدم عمودَي العنوان والمبلغ للرمز المميز المحدد، أو أعمدة العنوان والرمز المميز والمبلغ للرموز المميزة المختلطة.',
    'screen.LargeMultiSend.fileInput': 'ملف CSV للإرسال الجماعي',
    'screen.LargeMultiSend.invalidRows': 'صفوف غير صالحة',
    'screen.LargeMultiSend.line': 'السطر',
    'screen.LargeMultiSend.mergeDuplicates': 'دمج التكرارات',
    'screen.LargeMultiSend.networkFee': 'رسوم الشبكة المقدرة',
    'screen.LargeMultiSend.noStoppedReason': 'لم تتلق المحفظة سببًا.',
    'screen.LargeMultiSend.openJob': 'فتح المهمة',
    'screen.LargeMultiSend.paletteSubtitle': 'إرسال قائمة CSV على دفعات قابلة للاستئناف',
    'screen.LargeMultiSend.pageCount': 'الصفحة {page} من {count}',
    'screen.LargeMultiSend.pages': 'صفحات المستلمين',
    'screen.LargeMultiSend.previous': 'السابق',
    'screen.LargeMultiSend.problem': 'المشكلة',
    'screen.LargeMultiSend.progressMessage': 'جارٍ إرسال الدفعة {batch} من {count}.',
    'screen.LargeMultiSend.resumeMessage': 'توجد عملية إرسال جماعي غير مكتملة عند الدفعة {batch} من {count}.',
    'screen.LargeMultiSend.resumeTitle': 'إرسال جماعي بانتظار الاستئناف',
    'screen.LargeMultiSend.reviewTable': 'المستلمون في هذا الملف',
    'screen.LargeMultiSend.reviewTitle': 'مراجعة الإرسال الجماعي',
    'screen.LargeMultiSend.stopNext.mayArrive': 'قد تكتمل هذه الدفعة لاحقًا. تحقق من معاملاتها في مستكشف الكتل، ولا ترسل إلى هؤلاء المستلمين مرة أخرى ما لم تكن متأكدًا من أنهم لن يستلموا المبلغ.',
    'screen.LargeMultiSend.stopNext.mayBePaid': 'ربما استلم مستلموها المبلغ بالفعل. تحقق من معاملاتها في مستكشف الكتل، ولا ترسل إليهم مرة أخرى ما لم يُظهر أن مدفوعاتهم رُفضت.',
    'screen.LargeMultiSend.stopNext.payOthers': 'تحقق في مستكشف الكتل ممن استلم المبلغ، ثم ادفع للآخرين فقط من «أرسل» أو بقائمة جديدة. استخدام القائمة نفسها يفتح هذا الإرسال المتوقف مرة أخرى.',
    'screen.LargeMultiSend.stopReason.coinsSpent': 'استخدمت معاملة أخرى العملات المخصصة لهذه الدفعة.',
    'screen.LargeMultiSend.stopReason.delayed': 'معاملتها موجودة في كتلة، لكن الخدمة التي تؤكد المدفوعات لم تُحدَّث لمدة أربع ساعات.',
    'screen.LargeMultiSend.stopReason.dropped': 'استمرت الشبكة في إسقاط معاملتها، حتى بعد أن أعادت المحفظة إرسالها.',
    'screen.LargeMultiSend.stopReason.fundingMissing': 'لم تعد لدى الشبكة المعاملة التي خصصت العملات لهذه الدفعة.',
    'screen.LargeMultiSend.stopReason.notSigned': 'لم تجتز معاملتها فحص الأمان في المحفظة، لذلك لم يستلم مستلموها المبلغ.',
    'screen.LargeMultiSend.stopReason.partlyRefused': 'رفضت الشبكة بعض مدفوعاتها، لذلك استلم بعض المستلمين فقط المبلغ. توضح التفاصيل الفنية السبب.',
    'screen.LargeMultiSend.stopReason.refused': 'رفضتها الشبكة، لذلك لم يستلم مستلموها المبلغ. توضح التفاصيل الفنية السبب.',
    'screen.LargeMultiSend.stopReason.unchecked': 'أسقطت الشبكة معاملتها، ولم تتمكن المحفظة من معرفة ما إذا كانت إعادة إرسالها آمنة.',
    'screen.LargeMultiSend.stopReason.unconfirmed': 'معاملتها موجودة في كتلة، لكن المحفظة لم تتمكن من تأكيد استلام المستلمين للمبلغ.',
    'screen.LargeMultiSend.stopReason.unknown': 'حدثت مشكلة لا تستطيع المحفظة تفسيرها.',
    'screen.LargeMultiSend.stoppedMessage': 'توقفت الدفعة {batch}. {reason}',
    'screen.LargeMultiSend.stoppedTitle': 'توقف الإرسال الجماعي',
    'screen.LargeMultiSend.title': 'الإرسال الجماعي',
    'screen.LargeMultiSend.tokenForFile': 'الرمز المميز لملف من عمودين',
    'screen.LargeMultiSend.tokenForFileHelp': 'يُرسَل هذا الرمز المميز إلى كل صف في الملف.',
    'screen.LargeMultiSend.totalAgainstBalance': '{total} من أصل {balance} متاح',
    'screen.LargeMultiSend.transactionCount': 'عدد المعاملات المقدّر',
    'screen.LargeMultiSend.uploadIntro': 'اختر الرمز المميز المستخدم في ملف من عمودين، ثم اختر ملف CSV أو أفلته.',
    'screen.LargeMultiSend.validRows': 'صفوف صالحة',
};

export default messages;
