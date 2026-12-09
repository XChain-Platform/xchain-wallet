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
    'publishFile.title': 'نشر الملف',
    'publishFile.publishing': 'جارٍ نشر الملف...',
    'publishFile.titleReview': 'مراجعة النشر',
    'publishFile.formLabel': 'نشر الملف',
    'publishFile.reviewLabel': 'مراجعة النشر',
    'publishFile.queuedWhat': 'نشر الملف',
    'publishFile.loadNoAddress': 'لا يوجد عنوان على أي شبكة حتى الآن. استخدم "تلقي" لإنشاء واحد أولاً.',
    'publishFile.fileEmpty': 'هذا الملف فارغ.',
    'publishFile.fileUnreadable': 'لا يمكن قراءة هذا الملف.',
    'publishFile.fileTooLarge': 'هذا الملف هو {size}; مع هذه البيانات التعريفية، يكون السقف الموجود على السلسلة هو {cap}.',
    'publishFile.metadataTooLarge': 'مع هذا العنوان/المذكرة، يكون السقف على السلسلة هو {cap} والملف هو {size}. قم بتقصير العنوان أو المذكرة.',
    'publishFile.pickFile': 'اختر ملفًا أولاً.',
    'publishFile.quote.wait': 'انتظر حتى تقوم المحفظة بحساب الأجزاء والرسوم.',
    'publishFile.quote.failed': 'لم تتمكن المحفظة من حساب الأجزاء والرسوم. اختر الملف مرة أخرى.',
    'publishFile.noSigner': 'لا يوجد عنوان توقيع متاح على هذه الشبكة.',
    'publishFile.fileNameBadCharacters': 'لا يمكن أن يحتوي اسم الملف على | أو ;',
    'publishFile.titleBadCharacters': 'لا يمكن أن يحتوي العنوان على | أو ;',
    'publishFile.memoBadCharacters': 'لا يمكن أن تحتوي المذكرة على | أو ;',
    'publishFile.signOnConfirm': 'يتم التوقيع على النشر على شاشة التأكيد. ارجع وحدد نشر الملف مرة أخرى.',
    'publishFile.failed': 'فشل النشر.',
    'publishFile.publishAs.legend': 'نشر باسم',
    'publishFile.publishAs.help': 'اختر ما إذا كان هذا الملف قابلاً للقراءة من قبل الجميع أو مشفرًا لحاملي الرمز المميز الذي تمتلكه.',
    'publishFile.publishAs.public': 'عام',
    'publishFile.publishAs.publicDescription': 'يمكن لأي شخص قراءة الملف مباشرة من السلسلة.',
    'publishFile.publishAs.gated': 'مشفر ومقيّد بالرمز المميز',
    'publishFile.publishAs.gatedDescription': 'يمكن فقط لحاملي الرمز المميز الذي تملكه فتح الملف المشفر.',
    'publishFile.confirm.notice': 'يبقى الملف على سلسلة الكتل إلى الأبد ولا يمكن حذفه.',
    'publishFile.done.title': 'تم نشر الملف',
    'publishFile.done.transaction': 'المعاملة',
    'publishFile.done.actionIndex': 'فهرس الإجراء',
    'publishFile.done.hint': 'بمجرد التأكيد، يظل الملف موجودًا في السلسلة بشكل دائم ويمكن لأي شخص قراءته. لجعله عملًا فنيًا رسميًا للرمز المميز، استخدم إرفاق عمل فني في صفحة إدارة هذا الرمز المميز.',
    'publishFile.review.createUnsigned': 'إنشاء معاملة غير موقعة',
    'publishFile.review.signAndPublish': 'التوقيع والنشر',
    'publishFile.review.from': 'النشر من',
    'publishFile.review.permanent': 'دائم: تبقى وحدات البايت المنشورة على السلسلة إلى الأبد ولا يمكن حذفها أو تحريرها لاحقًا.',
    'publishFile.previewAlt': 'معاينة {name}',
    'publishFile.previewAltFile': 'معاينة الملف',
    'publishFile.from.networkHelp': 'السلسلة التي تم نشر الملف عليها. عنوان "من" الخاص بك والرسوم موجودان على هذه الشبكة، ويتم تخزين بايتات الملف في المعاملات عليها.',
    'publishFile.from.addressHelp': 'عنوان المحفظة الذي يدفع رسوم الشبكة ويتم تسجيله كناشر الملف.',
    'publishFile.titleField.help': 'تسمية قصيرة مخزنة على السلسلة مع الملف المنشور.',
    'publishFile.fileField.label': 'ملف (حتى {cap})',
    'publishFile.fileField.help': 'حتى حوالي {cap} مع العنوان والمذكرة الحاليين. الحد الأقصى محدد لكل عملية تحميل: الأسماء والعناوين الأقصر تترك مساحة أكبر للملف نفسه.',
    'publishFile.fileField.helpEnvelope': 'تدعم هذه الشبكة والحساب ترميز تابروت المدمج، وهو ما يجعل السقف الأكبر ممكنًا. يتم ضغط الملفات تلقائيًا عندما يجعلها ذلك أصغر حجمًا، لذا فإن ما يصل إلى السلسلة غالبًا ما يكون أقل بكثير من الحجم الموضح هنا.',
    'publishFile.fileField.helpLegacy': 'يتم ضغط الملفات تلقائيًا عندما يجعلها ذلك أصغر حجمًا، لذا فإن ما يصل إلى السلسلة غالبًا ما يكون أقل من حجم الملف.',
    'publishFile.details.type': 'النوع',
    'publishFile.details.size': 'الحجم',
    'publishFile.details.bytes': '{bytes}',
    'publishFile.multipartFallback': 'تعذر متابعة التحميل متعدد الأجزاء. حاول مرة أخرى أو استخدم التحميلات غير المكتملة.',
    'publishFile.multipartStopped': 'تعذر متابعة التحميل متعدد الأجزاء.',
};

export default messages;
