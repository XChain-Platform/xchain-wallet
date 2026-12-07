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
    'batch.transactionsLabel': 'المعاملات',
    'batch.transactionNumber': 'المعاملة {number}',
    'batch.changeSource': 'غيّر الشبكة وعنوان المرسل للمعاملة {number}',
    'batch.actionsOf': 'الإجراءات في المعاملة {number}',
    'batch.actionCount': '{count, plural, one{# إجراء} other{# إجراءات}}',
    'batch.feeWord': 'رسوم',
    'batch.fromOn': 'من، على {network}',
    'batch.addAction': 'أضف الإجراء',
    'batch.addActionDesc': 'خطوة أخرى في هذه المعاملة نفسها',
    'batch.removeAction': 'إزالة الإجراء',
    'batch.removeActionDesc': 'أخرج هذه الخطوة من المعاملة',
    'batch.removeTransaction': 'إزالة المعاملة',
    'batch.removeTransactionDesc': 'احذف المعاملة {number} و{actions} الخاصة بها',
    'batch.addTransaction': 'إضافة المعاملة',
    'batch.addTransactionDesc': 'شبكة أخرى، أو عنوان آخر على إحداها',
    'batch.review': '{count, plural, one{مراجعة # المعاملة} other{مراجعة # المعاملات}}',
    'batch.chooseAction': 'اختر إجراءً',
    'batch.rowSupply': '{supply} العرض',
    'batch.editRow': 'تحرير الإجراء {number}',
    'batch.pickFrom': 'المعاملة {number}: اختر عنوان من.',
    'batch.duplicate': 'تستخدم المعاملة {number} نفس الشبكة وعنوان "من" مثل المعاملة {first}. أضف إجراءاتها هناك بدلاً من ذلك.',
    'batch.notAtomic': 'هذه {count} معاملات منفصلة، يتم توقيعها واحدة تلو الأخرى. تُؤكد كل معاملة بشكل مستقل: إذا فشلت معاملة لاحقة، تكون المعاملات السابقة قد تمت بالفعل.',
    'batch.networkFeeFor': 'رسوم الشبكة: {amount} {ticker}',
    'batch.partialSent': '{sent, plural, one{تم تنفيذ # معاملة} other{تم تنفيذ # معاملات}} قبل أن يتوقف الباقي. ولم تُرسل المعاملات الأخرى.',
    'batch.allSent': '{count, plural, one{تم إرسال # معاملة} other{تم إرسال # معاملات}}',
};

export default messages;
