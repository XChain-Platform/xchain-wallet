// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.CreatePollForm.addressHelp': 'العنوان الذي ينشئ هذا الاستطلاع ويدفع تكلفته. يجب أن يمتلك بعض رموز الحوكمة.',
    'screen.CreatePollForm.contractHelp': 'رقم العقد الظاهر في صفحته على المستكشف. عند انتهاء الاستطلاع، تستدعي الشبكة هذا العقد بالنتيجة؛ اتركه فارغًا ليظل الاستطلاع استشاريًا.',
    'screen.CreatePollForm.escrowToFundCall': 'ضمان لتمويل الاستدعاء',
    'screen.CreatePollForm.extraArguments': 'وسائط إضافية',
    'screen.CreatePollForm.optionHelp': 'خيار يمكن للناخبين تحديده. لا يمكن أن تحتوي تسميات الخيارات على فواصل.',
    'screen.CreatePollForm.optionNumber': 'الخيار {number}',
    'screen.CreatePollForm.removeOptionNumber': 'إزالة الخيار {number}',
    'screen.SignApproval.coSignActionUnreadable': 'تعذرت قراءة الإجراء في طلب التوقيع المشترك هذا.',
    'screen.SignApproval.coSignActionUnreadableBecause': 'تعذرت قراءة الإجراء في طلب التوقيع المشترك هذا لأن {reason}.',
    'screen.SignApproval.coSignUnreadable': 'تعذرت قراءة طلب التوقيع المشترك هذا.',
    'screen.SignApproval.coinPaymentUnexplainedOutput': 'تحتوي دفعة العملة هذه على مخرج لا تستطيع المحفظة تفسيره بأمان.',
    'screen.SignApproval.noChainForTransaction': 'لم تُحدَّد سلسلة. لا يمكن فك ترميز هذه المعاملة.',
    'screen.SignApproval.signingAccountUnavailable': 'حساب التوقيع المطلوب غير متاح في هذه المحفظة.',
    'screen.SignApproval.transactionUnreadable': 'تعذرت قراءة هذه المعاملة.',
    'screen.SignApproval.unreadableReason.malformed': 'بيانات الإجراء غير صحيحة البنية',
    'screen.SignApproval.unreadableReason.unknownType': 'للإجراء نوع أو إصدار لا تتعرف عليه هذه المحفظة',
    'screen.SignApproval.unreadableReason.unsupportedForm': 'الإجراء مكتوب بصيغة لا تستطيع هذه المحفظة قراءتها بعد',
    'screen.SignApproval.xchainActionUnreadable': 'تعذرت قراءة إجراء XChain داخل هذه المعاملة.',
    'screen.SignApproval.xchainActionUnreadableBecause': 'تعذرت قراءة إجراء XChain داخل هذه المعاملة لأن {reason}.',
};

export default messages;
