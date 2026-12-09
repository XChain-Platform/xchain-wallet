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
    'projectRoster.listSection': 'الرموز المميزة الرسمية',
    'projectRoster.detailsSection': 'تفاصيل القائمة',
    'projectRoster.tokenCount': '{count, plural, one {# رمز مميز} other {# رموز مميزة}}',
    'projectRoster.noTokensSummary': 'لا شيء حتى الآن',
    'projectRoster.listName': 'اسم القائمة',
    'projectRoster.listNameHelp': 'يظهر اسم القائمة مع الرموز المميزة لمشروع {tick} في المحافظ والمستكشفات، مثل "عناصر لعبة {tick}". ويُخزّن على السلسلة مع القائمة.',
    'projectRoster.descriptionHelp': 'ملاحظة قصيرة حول ماهية هذه الرموز المميزة وكيفية انتمائها إلى المشروع. وتُخزّن على السلسلة مع القائمة.',
    'projectRoster.byteCount': '{used} / {max}',
    'projectRoster.metaUnsupported': 'لا تأخذ هذه الشبكة اسمًا أو وصفًا للقائمة حتى الآن، لذا يتم حفظ القائمة برموزها المميزة فقط.',
    'projectRoster.tokensHelp': 'تُظهر الرموز المميزة الموجودة في قائمة {tick} شارة "رسمية" في المستكشفين والمحافظ. ضع رمزًا مميزًا واحدًا في كل سطر، أو أضف واحدًا من منتقي الرمز المميز.',
    'projectRoster.addToken': 'إضافة رمز مميز',
    'projectRoster.pickerTitle': 'أضف رمزًا مميزًا',
    'projectRoster.loadingList': 'جارٍ تحميل قائمة الرموز المميزة للمشروع الحالي...',
    'projectRoster.notOwnerRepublish': 'هذا العنوان لا يملك القائمة الحالية، لذا يؤدي الحفظ إلى نشر القائمة مرة أخرى وربطها بـ {tick}.',
    'projectRoster.truncated': 'تحتوي هذه القائمة على {total} من الرموز المميزة، ولم تحمّل المحفظة منها سوى {loaded}، لذلك لا يمكن تغيير الرموز المميزة هنا. لا يزال من الممكن تغيير الاسم والوصف.',
    'projectRoster.duplicate': '{tick} موجود بالفعل في القائمة.',
    'projectRoster.otherNetwork': 'اختر رمزًا مميزًا على {network}. قائمة المشاريع تحسب فقط الرموز المميزة على شبكتها الخاصة.',
    'projectRoster.noChange': 'لا شيء للحفظ. قم بإضافة أو إزالة رمز مميز، أو تغيير الاسم أو الوصف.',
    'projectRoster.noTokensRefusal': 'أضف رمزًا مميزًا واحدًا على الأقل إلى القائمة.',
    'projectRoster.truncatedRefusal': 'لا يمكن تغيير الرموز هنا لأن المحفظة لم تتمكن من تحميل القائمة بأكملها.',
    'projectRoster.fixDetails': 'أصلح اسم القائمة ووصفها أولاً.',
    'projectRoster.detailsLoadError': 'تعذر تحميل اسم القائمة الحالية ووصفها. حاول مرة أخرى بعد قليل.',
    'projectRoster.metaError.pipe': 'لا يمكن أن يحتوي على الحرف |.',
    'projectRoster.metaError.semicolon': 'لا يمكن أن يحتوي على الحرف ;.',
    'projectRoster.metaError.unsafe': 'لا يمكن أن يحتوي على أحرف تحكم أو اتجاه نص أو أحرف ذات عرض صفري.',
    'projectRoster.metaError.length': 'طويل جدًا.',
    'projectRoster.metaError.format': 'لا يُسمح بشرطة - واحدة.',
    'projectRoster.create': 'إنشاء وربط',
    'projectRoster.save': 'تحديث القائمة',
    'projectRoster.steps.label': 'ما الذي يحدث عند الحفظ',
    'projectRoster.steps.saveList': 'احفظ القائمة',
    'projectRoster.steps.link': 'الربط بـ {tick}',
    'projectRoster.steps.saved': 'تم حفظ القائمة',
    'projectRoster.steps.linked': 'مرتبط بـ {tick}',
    'projectRoster.steps.updateList': 'تحديث القائمة في معاملة واحدة',
    'projectRoster.steps.updateDetails': 'تحديث الاسم والوصف في معاملة واحدة',
    'projectRoster.savedTitle': 'تم حفظ الرموز المميزة للمشروع',
    'projectRoster.metaTransaction': 'معاملة تفاصيل القائمة',
    'projectRoster.updateTransaction': 'معاملة تحديث القائمة',
    'projectRoster.savedHint': 'بمجرد التأكيد، يعرض المستكشفون والمحافظ الاسم والوصف الجديد للرموز المميزة لمشروع {tick}.',
    'projectRoster.updatedHint': 'بمجرد التأكيد، يعرض المستكشفون والمحافظ القائمة المحدثة بوصفها الرموز المميزة لمشروع {tick}.',
    'projectRoster.networkHelp': 'شبكة الرمز المميز الذي تنشر قائمته الرسمية، حيث تُدفع الرسوم.',
};

export default messages;
