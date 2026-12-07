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
    'screen.LargeMultiSend.stoppedMessage': 'توقفت الدفعة {batch}: {reason}',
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
