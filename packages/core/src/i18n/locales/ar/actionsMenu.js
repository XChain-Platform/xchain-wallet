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
    'actionsMenu.airdropDescription': 'وزّع رمزًا مميزًا على قائمة عناوين ملصقة أو محمّلة.',
    'actionsMenu.airdropLabel': 'إنزال جوي للرموز المميزة',
    'actionsMenu.batchDescription': 'اجمع عدة إجراءات على سلسلة واحدة في معاملة واحدة. ليست كلها أو لا شيء: يُؤكَّد كل إجراء أو يفشل بمفرده. أصدر رمزًا مميزًا جديدًا واحدًا وأي عدد تريده من رموزه الفرعية، ونفّذ سكّ كل رمز مميز مرة واحدة على الأكثر، وأضف نشر عقد واحدًا على الأكثر، بما يصل إلى 250 إجراءً؛ ولا تُسمح بدُفعات متداخلة.',
    'actionsMenu.betMarketsDescription': 'تصفّح أسواق التنبؤ، واشترِ المراكز وتابعها، أو شغّل سوقًا خاصًا بك بصفتك أوراكل الخاص به.',
    'actionsMenu.bridgeMoveDescription': 'انقل رمزًا مميزًا إلى سلسلة أخرى. لا يمكن التراجع عن الرصيد المضاف في السلسلة البعيدة أو إعادة توجيهه.',
    'actionsMenu.bridgeSettingsDescription': 'افتح رمزًا مميزًا أصدرته للجسر، أو ارفع عمق التأكيد الذي يتطلبه، أو جمّدهما كليهما إلى الأبد.',
    'actionsMenu.broadcastDescription': 'انشر نصًا أو قيمة أوراكل أو مرجع تغذية بيانات على السلسلة.',
    'actionsMenu.coinpayDescription': 'أكمل طلبًا مطابقًا بدفع جانب العملة.',
    'actionsMenu.coinpayLabel': 'دفع ثمن طلب مطابق',
    'actionsMenu.contactsDescription': 'دفتر عناوين محلي: سمِّ الأطراف المقابلة، وابدأ بسرعة عملية إرسال إلى المستلمين المحفوظين.',
    'actionsMenu.cosignerAccountsDescription': 'شارك عنوانًا من نوع 2 من 2 مع وكيل آلي. يشارك هذا الوكيل الآلي في توقيع كل طلب يطابق السياسة التي تحددها. يتوفر Bitcoin فقط عند الإطلاق.',
    'actionsMenu.createOrderDescription': 'ضع طلبًا للتداول بالسعر الذي تحدده أو أفضل، رمزًا مميزًا مقابل رمز مميز أو مقابل عملة (مثل BTC)، مع انتهاء صلاحية اختياري وقوائم سماح أو حظر.',
    'actionsMenu.crossChainOrderDescription': 'ضع طلبًا محدد السعر يعطي رمزًا مميزًا على سلسلة ويحصل على رمز مميز على سلسلة أخرى. ينتظر في دفتر طلبات الشبكة ويُنفّذ تلقائيًا، وربما على أجزاء.',
    'actionsMenu.crossChainSwapDescription': 'افتح مبادلة تعطي رمزًا مميزًا على سلسلة وتحصل على رمز مميز على سلسلة أخرى. يُسوّى الجانبان معًا (الكل أو لا شيء) عندما يلبّي طرف مقابل العرض.',
    'actionsMenu.descriptionDescription': 'غيّر وصف رمز مميز على السلسلة.',
    'actionsMenu.destroyDescription': 'احرق جزءًا من رصيدك. لا يمكن التراجع عن ذلك.',
    'actionsMenu.dispenserDescription': 'افتح آلة بيع تبيع رمزك المميز مقابل عملة أو عملة ورقية.',
    'actionsMenu.dispenserExplorerDescription': 'ابحث عن موزعات مفتوحة حسب الرمز المميز أو العنوان.',
    'actionsMenu.dispensersListDescription': 'أدِر الموزعات التي فتحتها: اعرضها وألغها.',
    'actionsMenu.dividendDescription': 'ادفع أرباحًا لجميع حاملي رمز مميز، مقسمة تناسبيًا حسب مقدار ما يملكونه.',
    'actionsMenu.governancePollsDescription': 'أنشئ استطلاعات مرجّحة بالرموز المميزة وصوّت فيها، وفوّض وزن تصويتك.',
    'actionsMenu.groupSharedControl': 'المجتمعات والمحافظ المشتركة',
    'actionsMenu.groupWalletTools': 'أدوات المحفظة',
    'actionsMenu.groupWorkflows': 'النشر والعمل عبر سلاسل متعددة',
    'actionsMenu.issueDescription': 'اختر قالبًا لرمز مميز جديد، بما في ذلك إعدادات مخصصة بالكامل.',
    'actionsMenu.issueLabel': 'إصدار رمز مميز',
    'actionsMenu.linkDescription': 'اربط إجراءين موجودين على سلسلتين مختلفتين كي يعرضهما السجل على أنهما مرتبطان.',
    'actionsMenu.linkLabel': 'ربط إجراءات عبر السلاسل',
    'actionsMenu.lockAddressDescription': 'تجميد أمان: احظر جميع الإجراءات من هذا العنوان حتى كتلة تختارها. لا يمكن التراجع عنه حتى يُفتح القفل.',
    'actionsMenu.lockAddressLabel': 'قفل هذا العنوان',
    'actionsMenu.lockDescription': 'اقفل نهائيًا إعدادًا واحدًا أو أكثر في رمز مميز تملكه (المعروض والسكّ والوصف والمزيد).',
    'actionsMenu.mintDescription': 'زِد معروض رمز مميز تملكه عن طريق السكّ.',
    'actionsMenu.more': 'المزيد من الإجراءات',
    'actionsMenu.multisigCreateDescription': 'أنشئ محفظة مشتركة تتطلب موافقة عدة أشخاص على كل دفعة. يتوفر Bitcoin فقط عند الإطلاق.',
    'actionsMenu.multisigSignDescription': 'اجمع الموافقات لدفعة من محفظة مشتركة. أضف توقيعك لإكمال جولة التوقيع أو متابعتها.',
    'actionsMenu.myDispensers': 'موزعاتي',
    'actionsMenu.myOrdersDescription': 'اعرض طلباتك المفتوحة وعدّلها وألغها عبر كل الأزواج.',
    'actionsMenu.mySwapsDescription': 'اعرض مبادلاتك المفتوحة وعدّلها وألغها عبر كل الأزواج.',
    'actionsMenu.oracleDescription': 'انشر قيمة رمزك المميز بعملة ما حتى تتمكن الموزعات من البيع بذلك السعر.',
    'actionsMenu.pairSignerDescription': 'أضف جهاز Trezor أو Ledger إلى هذه المحفظة.',
    'actionsMenu.pairSignerLabel': 'إقران محفظة أجهزة',
    'actionsMenu.pairSignerLedgerOnly': 'أضف جهاز Ledger إلى هذه المحفظة. يتوفر إقران Trezor في محافظ XChain على الويب وسطح المكتب.',
    'actionsMenu.publishFileDescription': 'خزّن ملفًا على السلسلة: علنيًا، أو مشفرًا بحيث لا يستطيع فتحه إلا حاملو رمزك المميز.',
    'actionsMenu.signMessageDescription': 'وقّع أي رسالة بأحد عناوينك لإثبات الملكية.',
    'actionsMenu.signPsbtDescription': 'الصق معاملة غير موقعة ووقّعها بأحد مفاتيحك.',
    'actionsMenu.swapDescription': 'مبادلة زوج من الرموز المميزة بنظام الكل أو لا شيء (يكتمل الجانبان معًا أو لا يكتمل أي منهما): بلا عملة أصلية ولا حاجة إلى دفعة لاحقة.',
    'actionsMenu.sweepDescription': 'انقل كل رصيد للرموز المميزة وكل ملكية من عنوان إلى وجهة، مع خيار فرض إغلاق عروضه المفتوحة.',
    'actionsMenu.title': 'جميع الإجراءات',
    'actionsMenu.transferDescription': 'سلّم ملكية الرمز المميز إلى عنوان آخر.',
    'actionsMenu.unavailable': 'غير متاح: {reason}',
    'actionsMenu.verifySignatureDescription': 'تحقق من توقيع صادر عن أي عنوان، سواء كان عنوانك أو عنوان شخص آخر.',
};

export default messages;
