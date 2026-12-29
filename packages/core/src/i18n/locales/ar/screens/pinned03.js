// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

const messages = {
    'screen.pinned03.cannotEditOutsideOwner': 'القائمة رقم {oldIndex} مملوكة للعنوان {owner} غير الموجود في هذه المحفظة. لا يمكن لهذه المحفظة تعديلها.',
    'screen.pinned03.cannotShareOutsideOwner': 'هذه القائمة مملوكة لعنوان غير موجود في هذه المحفظة، لذلك لا يمكن للمحفظة مشاركتها.',
    'screen.pinned03.editPublished': 'تم نشر التعديل',
    'screen.pinned03.forkCopyHelp': 'أدخل {itemKindState, select, list {فهرس قائمة مصدر واحدًا} token {رمزًا واحدًا} other {عنوانًا واحدًا}} في كل سطر. أنت لا تملك القائمة رقم {oldIndex}، لذلك سيكون التفرع قائمة جديدة بهؤلاء الأعضاء يملكها عنوان المصدر، ولن تتغير القائمة رقم {oldIndex} نفسها.{addressNotice, select, yes { تصبح العناوين المضافة بيانات عامة دائمة على السلسلة بعد نشر التفرع، مثل إنشاء قائمة جديدة.} other {}}',
    'screen.pinned03.items': 'العناصر',
    'screen.pinned03.invalidMemoCharacters': 'لا يمكن أن تحتوي المذكرة على الحرفين | أو ;.',
    'screen.pinned03.loading': 'جارٍ التحميل…',
    'screen.pinned03.notActiveNetwork': 'لا ينتمي إلى الشبكة النشطة.',
    'screen.pinned03.notOnList': 'ليس في القائمة رقم {oldIndex}، لذلك لا يمكن حذفه: {items}.',
    'screen.pinned03.notSelectedNetwork': 'لا ينتمي إلى الشبكة المحددة.',
    'screen.pinned03.publishEdit': 'نشر التعديل',
    'screen.pinned03.reconcileBlocked': 'تحتوي القائمة المنشورة على {count, plural, one {عنوان واحد} other {# عناوين}} لم ترسلها: {addresses}. سيدفع هذا الإيردروب {count, plural, one {له} other {لها}}، لذلك تم منع التوقيع. ابدأ إيردروب جديدًا لنشر قائمة مصححة، أو اختر قائمة تحققت منها ضمن القائمة الموجودة.',
    'screen.pinned03.removalUnsupported': 'تخزّن هذه القائمة ذلك العنوان بصيغة لا تسمح قواعد الشبكة الحالية بحذفها. التوقيع الآن سيكلفك رسومًا دون تغيير القائمة.',
    'screen.pinned03.repointInactiveWarning': 'ستظل القائمة رقم {oldIndex} نشطة في كل موضع يشير إليها إلى أن تعيد توجيه كل مستهلك يدويًا. لا تستطيع المحفظة التأكد من حدوث ذلك، لذلك يظهر هذا التحذير بصرف النظر عما تفعله بعد ذلك.',
    'screen.pinned03.repointUnknownWarning': 'ما لم يكن تحليل تعديلات القوائم نشطًا على هذه الشبكة، ستظل القائمة رقم {oldIndex} نشطة في كل موضع يشير إليها إلى أن تعيد توجيه كل مستهلك يدويًا.',
    'screen.pinned03.reviewListEdit': 'مراجعة تعديل القائمة',
    'screen.pinned03.reviewRemove': 'مراجعة الحذف',
    'screen.pinned03.semicolonNotAllowed': 'لا يمكن أن يحتوي على الحرف ;.',
    'screen.pinned03.shareOutsideOwner': 'المالك الحالي {owner} ليس عنوانًا في هذه المحفظة. سترفض الشبكة مشاركة موقعة بعنوان آخر، لذلك لا يمكن لهذه المحفظة مشاركة القائمة.',
    'screen.pinned03.singleHyphenNotAllowed': 'لا يُسمح باستخدام شرطة واحدة -.',
    'screen.pinned03.transferOutsideOwner': 'المالك الحالي {owner} ليس عنوانًا في هذه المحفظة. سترفض الشبكة نقلًا موقعًا بعنوان آخر، لذلك لا يمكن لهذه المحفظة نقل القائمة.',
    'screen.pinned03.unionListCannotCount': 'إنها تجمع قوائم أخرى لا تستطيع هذه المحفظة عدها.',
    'screen.pinned03.unionListUnsupported': 'تجمع هذه القائمة قوائم أخرى، لذلك لا تستطيع المحفظة عد مستلميها. اختر قائمة عناوين أو رموز عادية.',
    'screen.pinned03.waitingForFork': 'في انتظار فهرسة التفرع',
};

export default messages;
