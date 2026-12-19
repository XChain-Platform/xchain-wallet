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
    'composeMessage.newTitle': 'رسالة جديدة',
    'composeMessage.reviewTitle': 'مراجعة الرسالة',
    'composeMessage.loadingWallet': 'جارٍ تحميل المحفظة…',
    'composeMessage.recipientPlaceholder': 'عنوان المستلم',
    'composeMessage.messagePlaceholder': 'اكتب رسالتك...',
    'composeMessage.encryptionLabel': 'التشفير',
    'composeMessage.fromHelp': 'العنوان الذي يرسل هذه الرسالة ويدفع رسوم الشبكة الخاصة به. تعود الردود إليه. Dogecoin هي أسرع وأرخص شبكة للإرسال، وBitcoin هي الأبطأ والأقوى.',
    'composeMessage.recipientHelp': 'العنوان الذي يستقبل الرسالة. اختر عنوانًا من جهات اتصالك باستخدام الأيقونة، أو الصق أي عنوان على هذه الشبكة.',
    'composeMessage.recipientNetworkLabel': 'شبكة المستلم',
    'composeMessage.recipientNetworkHelp': 'يستخدم Bitcoin وLitecoin تنسيق العنوان هذا. اختر الشبكة التي يستخدم فيها المستلم هذا العنوان.',
    'composeMessage.recipientNetworkPlaceholder': 'اختر Bitcoin أو Litecoin',
    'composeMessage.messageHelp': 'النص المراد إرساله. يبقى على سلسلة الكتل إلى الأبد، ويتم تشفيره ما لم تختر نصًا عاديًا.',
    'composeMessage.sendMessage': 'إرسال رسالة',
    'composeMessage.preparingReview': 'جارٍ إعداد المراجعة…',
    'composeMessage.encryptionHelp': 'اختر من يمكنه قراءة هذه الرسالة: المستلم فقط، أنت والمستلم، أو أي شخص.',
    'composeMessage.eciesLabel': 'قياسي (ECIES)',
    'composeMessage.eciesNote': 'يمكن للمستلم فقط قراءتها',
    'composeMessage.ecdhLabel': 'المفتاح المشترك (ECDH)',
    'composeMessage.ecdhNote': 'يمكنك أنت والمستلم قراءتها',
    'composeMessage.plainLabel': 'نص عادي',
    'composeMessage.plainNote': 'يمكن لأي شخص قراءتها',
    'composeMessage.plainConfirm': 'هل تريد إرسال هذه الرسالة كنص عادي؟ يمكن لأي شخص قراءتها على سلسلة الكتل.',
    'composeMessage.sendAsPlain': 'إرسال كنص عادي',
    'composeMessage.keepEncrypted': 'احتفظ بالتشفير',
    'composeMessage.keyMissing': 'لا يمكننا التشفير لهذا العنوان بعد، لأن مفتاحه لا يصبح معروفاً إلا بعد أن يرسل معاملة XChain. اختر "نص عادي" أدناه، أو اطلب مفتاحه.',
    'composeMessage.requestSession': 'طلب جلسة مشفرة (انشر مفتاحك)',
    'composeMessage.keyRequestSent': 'تم إرسال طلب المفتاح. بمجرد الرد أو إرسال أي معاملة، يمكنك مراسلتهم بشكل مشفر.',
    'composeMessage.keyRequestRefused': 'تم بث طلب المفتاح، ولكن من المتوقع أن ترفضه الشبكة. راجع السجل لمعرفة النتيجة.',
    'composeMessage.keyLookingUp': 'جارٍ البحث عن المفتاح العام للمستلم...',
    'composeMessage.keyFound': '✓ تم العثور على المفتاح العام للمستلم.',
    'composeMessage.keyUnavailable': 'لم يعد مفتاح التشفير الخاص بالمستلم متاحًا. قم بالتحديث وحاول مرة أخرى.',
    'composeMessage.keyCheckFailed': 'تعذر التحقق من مفتاح التشفير الخاص بالمستلم. تحقق من اتصالك وحاول مرة أخرى.',
    'composeMessage.keyRequestFailed': 'تعذر إرسال طلب المفتاح. تحقق من اتصالك وحاول مرة أخرى.',
    'composeMessage.unstoredPassphrase': 'تستخدم هذه المحفظة عبارة مرور للكلمة الخامسة والعشرين لم تُخزّن بعد، لذا لا يمكن توقيع طلب المفتاح. اقفل المحفظة؛ ستلتقطها شاشة إلغاء القفل، أو اختر "نص عادي" أدناه لمراسلتهم دون تشفير.',
    'composeMessage.noAddresses': 'لا توجد عناوين بعد. استخدم "استلام" لإنشاء عنوان قبل الإرسال.',
    'composeMessage.loadFailed': 'فشل تحميل العناوين.',
    'composeMessage.noSigningAddress': 'لا يتوفر عنوان توقيع على شبكة التسليم هذه.',
    'composeMessage.enterRecipient': 'أدخل عنوان المستلم.',
    'composeMessage.chooseRecipientNetwork': 'اختر شبكة المستلم.',
    'composeMessage.enterMessage': 'اكتب رسالة لإرسالها.',
    'composeMessage.invalidAddress': 'أدخل عنوانا صالحا',
    'composeMessage.incorrectPassword': 'كلمة مرور غير صحيحة.',
    'composeMessage.sendFailed': 'فشل الإرسال.',
    'composeMessage.subjectPlain': 'الرسالة هي',
    'composeMessage.subjectEncrypted': 'الرسالة المشفرة هي',
    'composeMessage.tooLong': '{subject} {bytes} بايت؛ تقبل الشبكة بحد أقصى {max} بايت.',
    'composeMessage.byteCountPlain': '{bytes} من {max}',
    'composeMessage.byteCountEncrypted': '{bytes} من {max}',
    'composeMessage.whatKeyRequest': 'طلب المفتاح',
    'composeMessage.whatMessage': 'رسالة',
    'composeMessage.feeSummary': 'رسوم الشبكة: {amount}',
    'composeMessage.networkHelp': 'الشبكة التي تسجل الرسالة وتدفع رسومها. يمكن للمستلم استخدام شبكة أخرى مدعومة.',
};

export default messages;
