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
    'migration.defaultWalletName': 'محفظة استرداد XChain',
    'migration.backupRestore': 'هذه الكلمات الـ 12 هي عبارة الاسترداد الجديدة الخاصة بك. اكتبها على الورق وقم بتخزينها بأمان. يمكنك استخدام العبارة لاستعادة محفظتك الجديدة على جهاز آخر.',
    'migration.encryptingWallet': 'تقوم منصة XChain بتشفير المحفظة الجديدة بكلمة المرور الخاصة بك. قد يستغرق هذا دقيقة واحدة على بعض الأجهزة. أبقِ التطبيق مفتوحًا. تظل محفظتك القديمة دون تغيير.',
    'migration.setupWallet': 'قم بإعداد محفظة جديدة',
    'migration.walletNameHelp': 'الاسم الذي ستظهر به المحفظة الجديدة في قوائم المحافظ على هذا الجهاز.',
    'migration.title': 'ترقية المحفظة',
    'migration.backupPageLabel': 'عمل نسخة احتياطية من عبارة الاسترداد الجديدة',
    'migration.backupConfirmLabel': 'لقد قمت بتدوين عبارة الاسترداد الجديدة وقمت بتخزينها بأمان.',
    'migration.backupConfirmHelp': 'يؤكد أن العبارة الجديدة محفوظة في مكان آمن. بعد ذلك، تقوم بإعادة كتابة بعض الكلمات لإثبات ذلك، قبل إنشاء المحفظة الجديدة.',
    'migration.verifyPageLabel': 'التحقق من عبارة الاسترداد الجديدة',
    'migration.verifyNote': 'أدخل الكلمات المطلوبة من عبارة الاسترداد التي كتبتها للتو. يتم إنشاء المحفظة الجديدة فقط بعد تطابق كل كلمة.',
    'migration.wordLabel': 'كلمة {position}',
    'migration.wordHelp': 'اكتب الكلمة {position} من عبارة الاسترداد الجديدة التي كتبتها للتو.',
    'migration.doneNote': 'تم التحقق من عبارة الاسترداد الجديدة وحفظ المحفظة. لم تتغير محفظتك القديمة، ولن ينتقل أي شيء حتى تراجع عملية مسح وترسلها. يمكن لكل عملية مسح نقل أرصدة الرموز المميزة وملكياتها، وتتحقق أولاً من تخزين مفاتيح إلغاء قفل المحتوى المقيّد بأمان.',
    'migration.sendCoinsSeparately': 'أرسل أرصدة العملة الأصلية بشكل منفصل.',
    'migration.loadFailed': 'فشل تحميل بعض عناوين الترحيل.',
    'migration.loading': 'جارٍ تحميل عناوين الترحيل…',
    'migration.noneToSweep': 'لا توجد عناوين قديمة متاحة لإجراء عملية مسح عليها.',
    'migration.noLegacyAddress': 'لا يوجد عنوان قديم على هذه الشبكة.',
    'migration.legacyAddress': 'العنوان القديم',
    'migration.newAddress': 'عنوان جديد',
    'migration.swept': 'تم مسحها',
    'migration.reviewSweep': 'مراجعة عملية المسح',
    'migration.dismissList': 'إغلاق القائمة',
    'migration.finish': 'إنهاء',
    'migration.whyUpgrade': 'هذه الترقية اختيارية. المحفظة التي استوردتها تستمر في العمل بدونها. يؤدي هذا إلى إنشاء محفظة جديدة تحتوي على عبارة استرداد قياسية وعناوين جديدة. تكتب العبارة الجديدة، ثم تنقل رموزك المميزة من المحفظة القديمة إلى المحفظة الجديدة. العملات (BTC، LTC، DOGE) لا تتحرك إلا عندما ترسلها بنفسك، لذا احتفظ ببعضها لرسوم الشبكة. تبقى المحفظة القديمة على هذا الجهاز دون تغيير. تستخدم المحفظة الجديدة كلمة مرور المحفظة التي تستخدمها بالفعل على هذا الجهاز.',
    'migration.generatePhrase': 'إنشاء عبارة الاسترداد',
    'migration.walletNameLabel': 'اسم المحفظة الجديد',
    'migration.passwordHelp': 'استخدم كلمة مرور محفظتك الحالية، التي تستخدمها بالفعل على هذا الجهاز.',
};

export default messages;
