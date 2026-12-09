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
    'walletDetails.title': 'تفاصيل المحفظة',
    'walletDetails.name': 'الاسم',
    'walletDetails.type': 'النوع',
    'walletDetails.origin': 'الأصل',
    'walletDetails.originLabel.created': 'تم إنشاؤها في هذه المحفظة',
    'walletDetails.originLabel.demo': 'تم إنشاؤها للوضع التجريبي',
    'walletDetails.originLabel.importedMnemonic': 'مستورد من عبارة الاسترداد',
    'walletDetails.originLabel.importedWif': 'مفتاح خاص واحد مستورد',
    'walletDetails.originLabel.importedBackup': 'تمت الاستعادة من ملف النسخ الاحتياطي',
    'walletDetails.originLabel.importedFreewallet': 'مستورد من FreeWallet',
    'walletDetails.originLabel.connectedHardware': 'محفظة الأجهزة',
    'walletDetails.originLabel.unknown': 'لم يتم تسجيلها',
    'walletDetails.passphrase': 'حالة عبارة المرور الإضافية',
    'walletDetails.created': 'تم إنشاؤها',
    'walletDetails.demoWallet': 'محفظة تجريبية (مؤقتة)',
    'walletDetails.id': 'ID',
    'walletDetails.upgradeRecovery': 'ترقية عبارة الاسترداد',
    'walletDetails.continueMigration': 'متابعة الترحيل',
    'walletDetails.actionsList': 'إجراءات المحفظة',
    'walletDetails.exportBackupAction': 'تصدير النسخ الاحتياطي',
    'walletDetails.action.setActive': 'قم بالتبديل إلى هذه المحفظة للأرصدة والإرسال',
    'walletDetails.action.rename': 'تغيير اسم المحفظة وبطاقتها',
    'walletDetails.action.recoveryPhrase': 'شاهد الكلمات التي تعيد هذه المحفظة',
    'walletDetails.action.exportBackup': 'احفظ ملف نسخة احتياطية مشفرًا لهذه المحفظة',
    'walletDetails.action.checkAddresses': 'ابحث عن العناوين المستخدمة في كل سلسلة',
    'walletDetails.action.upgradeRecovery': 'انقل هذه المحفظة إلى عبارة استرداد قياسية',
    'walletDetails.action.exitDemo': 'امحُ المحفظة التجريبية وبياناتها المؤقتة',
    'walletDetails.action.remove': 'أزل هذه المحفظة من هذا الجهاز',
    'walletDetails.walletMode': 'وضع المحفظة',
    'walletDetails.walletMode.full': 'عادي',
    'walletDetails.walletMode.watcher': 'يتم التوقيع على هاتف آخر',
    'walletDetails.walletMode.signer': 'جهاز توقيع لهاتف آخر',
    'walletDetails.walletMode.fullHint': 'قم بالتوقيع وإرسال المعاملات على هذا الجهاز.',
    'walletDetails.walletMode.watcherHint': 'يعرض الأرصدة ويبني المعاملات غير الموقعة ليقوم الهاتف الآخر بالتوقيع عليها. هذا الهاتف لا يوقع أبدا',
    'walletDetails.walletMode.signerHint': 'يوقع المعاملات المبنية على الهاتف الآخر. يخفي هذا الهاتف الإرسال والاستقبال ولا يقوم بالبث مطلقًا.',
    'walletDetails.walletMode.help': 'كيف تتعامل هذه المحفظة مع المعاملات: توقّع المحفظة العادية وترسل هنا، وتنشئ محفظة هاتف آخر معاملات غير موقعة للهاتف المقترن، بينما توقّع محفظة الموقّع لهاتف آخر فقط المعاملات التي ينشئها الهاتف المقترن.',
    'walletDetails.walletMode.final': 'تم اختياره مرة واحدة لهذه المحفظة. لاستخدام وضع آخر، قم بإعداد المحفظة مرة أخرى باستخدام هذا الوضع.',
    'walletDetails.remove.title': 'إزالة المحفظة',
    'walletDetails.remove.notListed': 'لم تعد هذه المحفظة مدرجة.',
};

export default messages;
