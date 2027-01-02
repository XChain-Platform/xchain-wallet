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
    'uploadMethod.label': 'طريقة التحميل',
    'uploadMethod.help': 'كيف يصل الملف إلى السلسلة. يكتب تحميل تابروت الملف بأكمله في مُدخل تابروت واحد، مع معاملة الالتزام ومعاملة الكشف، وبتكلفة أقل. الطريقة القياسية هي المسار الأصلي: تستخدم الملفات الصغيرة مُخرج بيانات واحدًا، وتُقسم الملفات الأكبر إلى مُخرجات برمجية تكشفها معاملة ثانية.',
    'uploadMethod.taproot': 'تحميل تابروت',
    'uploadMethod.taprootDescription': 'التزام واحد، ثم كشف يحمل الملف بأكمله.',
    'uploadMethod.standard': 'قياسي',
    'uploadMethod.standardDescription': 'المسار الأصلي: يُقسم الملف إلى مُخرجات برمجية صغيرة.',
    'uploadMethod.cheapest': 'أرخص',
    'uploadMethod.fee': 'رسوم الشبكة حوالي {amount} {ticker}',
    'uploadMethod.feeAfterFile': 'تظهر بعد اختيار ملف',
    'uploadMethod.multipartPending': 'العمل على الأجزاء والرسوم.',
    'uploadMethod.reason.hardware': 'لا تستطيع محافظ الأجهزة التوقيع على معاملة الكشف حتى الآن.',
    'uploadMethod.reason.watcher': 'غير متاح عند قيام هاتف آخر بالتوقيع: لا يمكنه التوقيع على الكشف.',
    'uploadMethod.reason.watchOnly': 'لا يمكن لعنوان مخصص للمراقبة فقط توقيع معاملة الكشف.',
    'uploadMethod.reason.signer': 'لا يمكن لعنوان المصدر هذا توقيع معاملة الكشف.',
    'uploadMethod.reason.litecoinPending': 'غير متاح على Litecoin حتى تفعّل المحفظة عناوين تابروت.',
    'uploadMethod.reason.noTaproot': 'لا تدعم Dogecoin بروتوكول تابروت.',
    'uploadMethod.reason.chain': 'لا تدعم هذه الشبكة بروتوكول تابروت.',
    'uploadMethod.reason.tooLarge': 'هذا الملف كبير جدًا بالنسبة له: قياسي يحمل ما يصل إلى {cap}.',
    'uploadMethod.reason.tooLargeFor': 'كبير جدًا بالنسبة لهذه الطريقة: فهو يحمل ما يصل إلى {cap}.',
    'uploadMethod.review.fee': 'رسوم التحميل المقدرة',
    'uploadMethod.review.multipartMethod': '{method}, {summary}',
    'uploadMethod.confirmLine': 'طريقة التحميل: {method}.',
};

export default messages;
