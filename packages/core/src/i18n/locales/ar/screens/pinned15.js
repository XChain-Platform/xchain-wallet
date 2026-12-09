// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.PreflightPanel.partialBatchApproval': 'قبلت الشبكة هذه المعاملة، لكنها لم تؤكد كل الأوامر فيها (أكدت {accepted} من أصل {total}). أما الباقي فلا يحمل أي موافقة من الشبكة.',
    'screen.PreflightPanel.networkVerdictUnavailable': 'تعذر الحصول على قرار من الشبكة، لذلك أُجريت الفحوص المحلية فقط. لا يُعد هذا موافقة من الشبكة.',
    'screen.PreflightPanel.commandUnjudged': 'لم تحكم الشبكة على هذا الأمر، لذلك لا تغطيه إلا الفحوص المحلية. لا يُعد هذا موافقة من الشبكة عليه.',
    'screen.PreflightPanel.oracleFeesUnverified': 'على هذه الدفعة رسوم استخدام أوراكل مستحقة لا يستطيع الفحص المسبق تأكيد تغطيتها. أكد المبالغ أدناه قبل التوقيع.',
    'screen.issueTokenForm.initialMintExceedsSupply': 'لا يمكن أن تتجاوز كمية السكّ الأولي الحد الأقصى للمعروض.',
    'screen.issueTokenForm.maxMintAddressBelowTransaction': 'لا يمكن أن يكون الحد الأقصى للسكّ لكل عنوان أقل من الحد الأقصى للسكّ لكل معاملة.',
    'screen.issueTokenForm.invalidOwnershipAddress': 'عنوان نقل الملكية غير صالح للشبكة النشطة.',
    'screen.issueTokenForm.invalidInitialMintDestination': 'وجهة السكّ الأولي غير صالحة للشبكة النشطة.',
    'screen.issueTokenForm.parentOwnershipUnconfirmed': 'تعذر تأكيد أن {parent} رمز مميز تملكه هذه المحفظة. تحقق من رمز التداول والاتصال، ثم حاول مرة أخرى.',
    'screen.issueTokenForm.parentNotOwned': 'لا تملك هذه المحفظة {parent}. لا يمكن إنشاء رمز فرعي إلا بواسطة مالك الرمز المميز الأصل.',
    'screen.BridgeMoveForm.loadAddressesError': 'تعذر تحميل عناوينك. حاول مرة أخرى.',
    'screen.BridgeMoveForm.destinationUnsupported': 'لا يمكن نقل هذا الرمز المميز إلى شبكة الوجهة المحددة.',
    'screen.BridgeMoveForm.sourceBalanceError': 'لديك {balance} {token} في عنوان المصدر. لا يمكن تمويل النقل عبر الجسر جزئيًا: قلل المبلغ أو انقل رمزًا مميزًا آخر.',
    'screen.BridgeMoveForm.noRequiredDestinationAddress': 'لا تحتوي هذه المحفظة بعد على عنوان في شبكة الوجهة المطلوبة. استخدم استلام لإنشاء عنوان أولًا: لا يمكن نقل هذه النسخة المنقولة عبر الجسر إلا إلى شبكتها الأصلية، ولا يمكن إعادة توجيه الإصدار بعد تطبيقه.',
    'screen.BridgeMoveForm.noOtherNetworkAddress': 'ليس لديك عنوان على شبكة أخرى بعد. استخدم استلام لإنشاء عنوان أولًا: يضيف التحويل عبر الجسر الرصيد إلى عنوان تتحكم فيه، ولا يمكن إعادة توجيه الرصيد بعد إضافته.',
    'screen.BridgeMoveForm.destinationNetworkHelp': 'الشبكة التي تستلم الرمز المميز. يضاف إلى عنوان الاستلام أدناه، وهو عنوان تتحكم فيه، ولا يمكن إعادة توجيه الرصيد بعد إضافته.',
    'screen.MessagingInbox.partialLoadWarningOne': 'تعذر تحميل الرسائل من {count} عنوان لأن خدمة الشبكة لم تستجب. حاول مرة أخرى.',
    'screen.MessagingInbox.partialLoadWarningMany': 'تعذر تحميل الرسائل من {count} عناوين لأن خدمة الشبكة لم تستجب. حاول مرة أخرى.',
    'screen.MessagingInbox.searchMessages': 'البحث في الرسائل',
    'screen.MessagingInbox.replyInputLabel': 'الرد، ثم اضغط مفتاح الإدخال للإرسال',
    'screen.MessagingInbox.decryptionFailed': '🔒 تعذر فك تشفير هذه الرسالة المشفرة. قد تكون تالفة أو موجهة إلى مفتاح آخر.',
};

export default messages;
