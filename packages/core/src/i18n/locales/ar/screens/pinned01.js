// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.ParallelComposer.actionUnavailableOnChain': 'الصف {row}: الإجراء {action} غير متاح على {chain}.',
    'screen.ParallelComposer.actionUnavailableInBuild': 'الصف {row}: الإجراء {action} غير متاح في هذا الإصدار.',
    'screen.ParallelComposer.backToComposer': 'العودة إلى أداة الإنشاء',
    'screen.ParallelComposer.batchStepUnavailableInBuild': 'الصف {row}: خطوة BATCH غير متاحة في هذا الإصدار.',
    'screen.ParallelComposer.noRollbackLabel': 'لا يمكن التراجع:',
    'screen.ParallelComposer.rawActionHelp': 'الإجراء الأولي الذي يرسله هذا الصف. كل صف معاملة مستقلة تُوقّع وتُبث بالتتابع؛ قائمة الانتظار ليست ذرية، ولذلك لا يؤدي فشل لاحق إلى التراجع عن معاملة سابقة.',
    'screen.ParallelComposer.resumePartWay': 'توقف التشغيل السابق في منتصفه. بُثّ {sent} {sent, plural, one {صف بالفعل} other {صفوف بالفعل}} ولن تُرسل مرة أخرى. لم يُرسل {unsent} {unsent, plural, one {صف بعد} other {صفوف بعد}}.',
    'screen.ParallelComposer.rowTitle': 'الصف {row}',
    'screen.SweepForm.invalidAddress': 'هذا ليس عنوان {chainName} صالحًا. تحقق من عدم وجود أخطاء إملائية.',
    'screen.SweepForm.memoInvalidCharacters': 'لا يمكن للمذكرة أن تحتوي على "|" أو ";".',
    'screen.SweepForm.recoverKeysFailed': 'تعذر استرداد مفاتيح إلغاء القفل. تحقق من اتصالك وحاول مرة أخرى.',
    'screen.SweepForm.sweepDetails': 'تفاصيل الجمع',
    'screen.AdvancedActionsForm.signerModeUnavailable': 'هذه المحفظة في وضع الموقّع، لذلك لا يتوفر الإجراء المتقدم. استخدم «توقيع معاملة» لتوقيع معاملة غير موقعة من محفظة للمشاهدة فقط. يظهر وضع المحفظة في «تفاصيل المحفظة».',
};

export default messages;
