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
    'addressList.balanceCheckWarning': 'تعذر التحقق من الرصيد. قد يحتوي هذا العنوان على عملات.',
    'addressList.hidden.show': '{count, plural, one{إظهار # العنوان المخفي} other{إظهار # العناوين المخفية}}',
    'addressList.hidden.hide': '{count, plural, one{إخفاء # العنوان المخفي} other{إخفاء # العناوين المخفية}}',
    'addressList.group.imported': 'المفاتيح المستوردة',
    'addressList.pagination': '{shown, number} من {total, plural, one{# عنوان} other{# عناوين}} معروضة',
    'addressList.wifNetworkHelp': 'شبكة العملات التي ينتمي إليها هذا المفتاح الخاص. ينضم العنوان المستورد إلى هذا الحساب على تلك الشبكة.',
    'addressList.wifTypeHelp': 'تنسيق العنوان الذي يُستورد به هذا المفتاح. يعطي المفتاح الواحد عنوانًا مختلفًا في كل تنسيق، لذا اختر التنسيق الذي يحتوي على عملاتك.',
    'addressList.wifKeyHelp': 'المفتاح الخاص في شكل WIF، كما تم تصديره من محفظة أخرى. ويظل مشفرًا في هذه المحفظة ويوقع على العنوان المستورد.',
    'addressList.wifLabelHelp': 'اختياري. اسم للعنوان المستورد، يظهر في قائمة العناوين الخاصة بك حتى تتمكن من تمييزه.',
    'addressList.wifAckHelp': 'يأتي هذا العنوان من المفتاح، وليس من عبارة استرداد هذه المحفظة، لذا فإن استعادة العبارة لن تعيده. احتفظ بنسخة احتياطية مستقلة من المفتاح.',
    'addressList.detail.title': 'عرض العنوان',
    'addressList.detail.card': 'العنوان',
    'addressList.detail.unlabelled': 'العنوان',
    'addressList.detail.qr': 'رمز QR لهذا العنوان',
    'addressList.detail.copy': 'نسخ العنوان',
    'addressList.detail.copied': 'تم النسخ',
    'addressList.detail.view': 'عرض العنوان',
    'addressList.detail.actions': 'الإجراءات',
    'addressList.detail.details': 'التفاصيل',
    'addressList.detail.receive': 'استلام',
    'addressList.detail.editLabel': 'تحرير التسمية',
    'addressList.detail.onChainPrefs': 'التفضيلات على السلسلة',
    'addressList.detail.hide': 'إخفاء',
    'addressList.detail.unhide': 'إظهار',
    'addressList.detail.setActive': 'تعيين نشط',
    'addressList.detail.switching': 'التبديل…',
    'addressList.detail.secretKey': 'المفتاح السري',
    'addressList.detail.watchOnlyLocked': 'لا يوجد مفتاح في هذه المحفظة',
    'addressList.detail.explorer': 'المستكشف',
    'addressList.detail.delete': 'حذف',
    'addressList.detail.deleting': 'جارٍ الحذف...',
    'addressList.detail.receiveDescription': 'أظهر هذا العنوان ورمز QR الخاص به لتلقي المدفوعات',
    'addressList.detail.editLabelDescription': 'أعط هذا العنوان اسمًا ستتعرف عليه',
    'addressList.detail.onChainPrefsDescription': 'قم بتعيين قواعد الرسوم والمذكرة والموزع على السلسلة',
    'addressList.detail.hideDescription': 'اتركه خارج قائمة العناوين',
    'addressList.detail.unhideDescription': 'أظهره في قائمة العناوين مرة أخرى',
    'addressList.detail.setActiveDescription': 'إرسال واستقبال من هذا العنوان',
    'addressList.detail.secretKeyDescription': 'كشف المفتاح الخاص وراء هذا العنوان',
    'addressList.detail.explorerDescription': 'افتح هذا العنوان في مستكشف الكتل',
    'addressList.detail.deleteDescription': 'أزل هذا العنوان من المحفظة',
    'addressList.detail.network': 'الشبكة',
    'addressList.detail.balance': 'الرصيد',
    'addressList.detail.type': 'النوع',
    'addressList.detail.addressFormat': 'تنسيق العنوان',
    'addressList.detail.addressFormatHelp': 'يتحكم هذا في كيفية بدء العنوان والخدمات التي يمكنها الإرسال إليه. لا يمكن لبعض الخدمات القديمة استخدام التنسيقات الأحدث.',
    'addressList.detail.derivationPath': 'مسار الحساب',
    'addressList.detail.derivationPathHelp': 'حيث يوجد هذا الحساب داخل عبارة الاسترداد الخاصة بك. تنتج المسارات المختلفة عناوين مختلفة من نفس العبارة. هذه تفاصيل فنية نادرًا ما تحتاج إلى تغييرها.',
    'addressList.detail.multisig': 'متعدد التوقيعات',
    'addressList.detail.preferences': 'التفضيلات على السلسلة',
    'addressList.detail.protocolFee': 'رسوم البروتوكول',
    'addressList.detail.incomingSends': 'عمليات الإرسال الواردة',
    'addressList.detail.dispensers': 'موزعات',
    'addressList.detail.loading': 'جارٍ التحميل…',
    'addressList.detail.help': 'مساعدة {label}',
    'addressList.detail.editTitle': 'تحرير التسمية',
    'addressList.detail.labelSection': 'التسمية',
    'addressList.detail.labelField': 'تسمية العنوان',
    'addressList.detail.labelPlaceholder': 'أضف تسمية',
    'addressList.detail.labelHelp': 'اسم لا تراه إلا أنت لهذا العنوان. يبقى في هذه المحفظة ولا يُنشر على السلسلة أبدًا.',
    'addressList.detail.saveLabel': 'حفظ التسمية',
};

export default messages;
