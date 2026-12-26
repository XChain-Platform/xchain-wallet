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
    'execute.review.title': 'مراجعة استدعاء العقد',
    'execute.loadingAddresses': 'جارٍ تحميل العناوين…',
    'execute.success': 'تم بث استدعاء الطريقة.',
    'execute.contract': 'العقد',
    'execute.contractName': 'اسم العقد',
    'execute.title': 'تنفيذ العقد',
    'execute.contractHelp': 'العقد الذي يستدعي هذا الأسلوب. استخدم أيقونة القائمة لاختيار عقد آخر.',
    'execute.pickContract': 'اختر عقدًا آخر',
    'execute.deposit': 'إيداع',
    'execute.tokenLabel': 'رمز مميز',
    'execute.method': 'الطريقة',
    'execute.params': 'الوسائط',
    'execute.protocolFee': 'رسوم البروتوكول',
    'execute.tokenToDeposit': 'رمز مميز للإيداع',
    'execute.callContract': 'استدعاء العقد',
    'execute.caller': 'من',
    'execute.callerHelp': 'العنوان الذي يستدعي العقد ويدفع رسوم الشبكة ورسوم الاستدعاء ويوقّع.',
    'execute.methodHelp': 'طريقة العقد للاستدعاء، من الطرق المصرح بها في العقد.',
    'execute.paramHelp': 'الوسيطة {name}، من النوع {type}، تم تمريرها إلى الطريقة.',
    'execute.methodsLoading': 'جارٍ تحميل طرق العقد…',
    'execute.methodsLoadFailed': 'تعذر تحميل طرق هذا العقد. تحقق من اتصالك وحاول مرة أخرى.',
    'execute.noMethods': 'لا يعلن هذا العقد عن أي طرق لاستدعائها.',
    'execute.chooseMethod': 'اختر طريقة.',
    'execute.linkUnknownMethod': 'يسمي هذا الرابط الطريقة {method}، لكن هذا العقد لا يعلن عنها. اختر طريقة من القائمة.',
    'execute.linkTooManyArgs': 'يمرر هذا الرابط وسائط أكثر مما تقبله {method} ({count}). اختر طريقة من القائمة.',
    'execute.noDeposit': 'لا إيداع',
    'execute.depositTokenHelp': 'رمز مميز اختياري يُرسل إلى العقد في المعاملة نفسها قبل تشغيل الطريقة. اتركه فارغًا لاستدعاء الطريقة من دون إيداع.',
    'execute.depositAmount': 'مبلغ الإيداع',
    'execute.depositHint': 'يُرسل إلى العقد رقم {contract} في المعاملة نفسها قبل الاستدعاء. لا يمكن إيداع سوى الرموز المميزة الموجودة على {chain}.',
    'execute.balanceAvailable': '{amount} {tick} متاح',
    'execute.removeDeposit': 'إزالة الإيداع',
    'execute.depositStaysIfCallFails': "إذا فشل الاستدعاء، يُنفَّذ الإيداع رغم ذلك ويبقى في العقد.",
    'execute.depositWithCallUnavailable': "لا يمكن إرسال إيداع مع استدعاء عقد على هذه الشبكة: {coin} هي الطريقة الوحيدة لدفع رسوم البروتوكول هنا، والاستدعاء المدفوع بهذه الطريقة لا يحصل على كامل الغاز إلا عند إرساله وحده. لم يتم توقيع أو إرسال أي شيء. أرسل معاملتين: أزل الإيداع، واستخدم إجراء «إيداع» الخاص بهذا العقد أولاً، ثم استدعِ الطريقة دون إيداع.",
    'execute.networkHelp': 'الشبكة التي يعمل عليها العقد، ويحددها العقد الذي تستدعيه.',
};

export default messages;
