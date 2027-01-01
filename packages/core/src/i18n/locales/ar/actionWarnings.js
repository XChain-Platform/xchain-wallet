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
    'actionWarnings.title': 'قبل أن توافق',
    'actionWarnings.noUndo.title': 'لا يمكنك التراجع عن هذا',
    'actionWarnings.listTransfer.newOwnerOnly': 'يتحكم المالك الجديد في هذه القائمة بدءًا من هذه الكتلة فصاعدًا.',
    'actionWarnings.listShare.title': 'المشاركة دائمة',
    'actionWarnings.listShare.permanent': 'لا يوجد إلغاء المشاركة.',
    'actionWarnings.tokenTransfer.newOwnerOnly': 'وبعد التأكيد، يمكن للمالك الجديد فقط إدارة هذا الرمز المميز.',
    'actionWarnings.tokenLock.permanent': 'لا يمكن أبدًا تغيير الإعداد المقفل مرة أخرى.',
    'actionWarnings.destroy.permanent': 'يتم حرق الرموز المدمرة للأبد.',
    'actionWarnings.addressLock.title': 'سيتم تأمين هذا العنوان',
    'actionWarnings.addressLock.noEarlyWake': 'لا شيء يمكنه رفع القفل قبل كتلة الاستئناف الخاصة به.',
    'actionWarnings.tokenPause.title': 'يؤدي هذا إلى إيقاف الرمز المميز مؤقتًا',
    'actionWarnings.tokenPause.transfersRejected': 'تُرفض إجراءات XChain الجديدة التي تستخدم هذا الرمز المميز حتى كتلة الاستئناف.',
    'actionWarnings.sweep.everythingMoves': 'يتم نقل كل شيء في الفئات المحددة، حتى العناصر التي لم تدرجها المعاينة.',
    'actionWarnings.controllerBind.title': 'سيقيّد عقد هذا العنوان',
    'actionWarnings.controllerBind.gates': 'يمكنه استخدام حق النقض أو حظر إجراءات هذا العنوان للفئة المرتبطة.',
    'actionWarnings.controllerUnbind.title': 'السياسة تبقى في الوقت الراهن',
    'actionWarnings.controllerUnbind.cooldown': 'تظل سياسة وحدة التحكم سارية حتى تنتهي فترة التهدئة.',
    'actionWarnings.dispenserClose.title': 'الإغلاق يستغرق ساعة',
    'actionWarnings.dispenserClose.escrowReturns': 'تعود الرموز غير المباعة إلى المالك بعد نافذة إغلاق مدتها 1 ساعة.',
    'actionWarnings.delegationClear.title': 'يتوقف مندوبك عن التصويت',
    'actionWarnings.delegationClear.stops': 'بمجرد تأكيد ذلك، لن يصوّت مندوبك بوزن رموزك المميزة.',
    'actionWarnings.callback.recallsAll': 'يؤدي هذا إلى استدعاء كل وحدة من جميع حامليها وفق شروط الاستدعاء.',
    'actionWarnings.marketCreate.title': 'شروط السوق نهائية',
    'actionWarnings.marketCreate.oracleDuty': 'أنت المصدر الموثوق: احسم السوق أو ألغِه، وإلا ستُرد أموال المشاركين ويُسجّل ذلك في سجلك.',
    'actionWarnings.marketResolve.paysOut': 'يتقاسم مؤيدو هذه النتيجة مجموع الرهان، ويخسر الآخرون حصصهم.',
    'actionWarnings.marketCancel.refundsAll': 'يتم استرداد كل مركز مفتوح بالكامل وينتهي السوق.',
    'actionWarnings.bridgeMove.noUndo': 'لا يمكن إعادة توجيهه بمجرد تطبيقه، لذا تحقق من العنوان والسلسلة.',
    'actionWarnings.orderCancel.title': 'الإلغاء يغلق الطلب',
    'actionWarnings.orderCancel.closes': 'يعود إليك أي جانب محجوز في الضمان.',
    'actionWarnings.swapCancel.title': 'يؤدي الإلغاء إلى إغلاق عرض المبادلة',
    'actionWarnings.swapCancel.closes': 'يعود إليك الجانب المحجوز في الضمان.',
};

export default messages;
