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
    'contacts.profile.kind.postal': 'العنوان البريدي',
    'contacts.profile.kind.birthday': 'تاريخ الميلاد',
    'contacts.profile.label.mobile': 'الجوال',
    'contacts.profile.label.home': 'المنزل',
    'contacts.profile.label.work': 'العمل',
    'contacts.profile.label.shipping': 'الشحن',
    'contacts.profile.label.billing': 'الفوترة',
    'contacts.profile.label.other': 'أخرى',
    'contacts.profile.postal.recipient': 'المستلم',
    'contacts.profile.postal.street': 'الشارع',
    'contacts.profile.postal.extended': 'الشقة أو الجناح أو الطابق',
    'contacts.profile.postal.locality': 'المدينة',
    'contacts.profile.postal.region': 'الولاية أو المنطقة',
    'contacts.profile.postal.postalCode': 'الرمز البريدي',
    'contacts.profile.postal.country': 'البلد',
    'contacts.profile.birthday.day': 'اليوم',
    'contacts.profile.birthday.month': 'الشهر',
    'contacts.profile.birthday.year': 'السنة',
    'contacts.profile.help.website': 'أدخل عنوان موقع الويب لجهة الاتصال هذه.',
    'contacts.profile.help.birthdayDay': 'اختر يوم ميلاد جهة الاتصال هذه.',
    'contacts.profile.help.birthdayMonth': 'اختر شهر ميلاد جهة الاتصال هذه.',
    'contacts.profile.help.birthdayYear': 'أدخل سنة ميلاد جهة الاتصال هذه أو اتركها فارغة.',
    'contacts.profile.help.postalType': 'اختر كيفية تصنيف هذا العنوان البريدي.',
    'contacts.profile.help.postalLine': 'أدخل هذا الجزء من العنوان البريدي لجهة الاتصال هذه.',
    'contacts.profile.help.postalCountry': 'اختر البلد لهذا العنوان البريدي.',
    'contacts.profile.help.valueType': 'اختر كيفية تصنيف رقم الهاتف أو عنوان البريد الإلكتروني هذا.',
    'contacts.profile.help.value': 'أدخل رقم الهاتف أو عنوان البريد الإلكتروني لجهة الاتصال هذه.',
    'contacts.profile.addField': 'إضافة حقل',
    'contacts.profile.addFieldHelp':
        'يضيف رقم هاتف أو بريدا إلكترونيا أو عنوانا بريديا أو موقع ويب أو تاريخ ميلاد. ويمكن إزالة كل واحد منها مجددا.',
    'contacts.profile.remove':
        'إزالة {kind, select, phone {رقم الهاتف} email {البريد الإلكتروني} postal {العنوان البريدي} website {موقع الويب} birthday {تاريخ الميلاد} other {الحقل}}',
    'contacts.profile.error.phone': 'أدخل رقم هاتف يتضمن 3 أرقام على الأقل.',
    'contacts.profile.error.email': 'أدخل عنوان بريد إلكتروني مثل name@example.com.',
    'contacts.profile.error.website': 'أدخل عنوان ويب يبدأ بـ http:// أو https://.',
    'contacts.profile.error.birthday': 'اختر يوما وشهرا موجودين في التقويم.',
    'contacts.profile.error.postalEmpty': 'املأ سطرا واحدا على الأقل من هذا العنوان البريدي.',
    'contacts.profile.error.tooLong': 'اجعل هذا النص في حدود {max, number} من الأحرف.',
    'contacts.profile.error.needsDetail': 'أضف عنوانا لعملة مشفرة أو إحدى بيانات الاتصال.',
    'contacts.profile.view.contactInfo': 'معلومات الاتصال',
    'contacts.profile.editLine': 'غير الاسم والأيقونة والملاحظات ومعلومات الاتصال',
    'contacts.exportCard.action': 'تصدير بطاقة جهة الاتصال',
    'contacts.exportCard.actionLine': 'احفظ جهة الاتصال هذه كملف vCard',
    'contacts.exportCard.title': 'تصدير بطاقة جهة الاتصال',
    'contacts.exportCard.includeCrypto': 'تضمين عناوين العملات المشفرة',
    'contacts.exportCard.includeCryptoLine': 'تتجاهلها التطبيقات الأخرى؛ وتستعيدها هذه المحفظة عند الاستيراد',
    'contacts.exportCard.notEncrypted':
        'هذا الملف غير مشفر. يمكن لأي شخص يفتحه قراءة كل حقل فيه.',
    'contacts.settings.vcardFile': 'ملف vCard',
    'contacts.settings.csvAddressesOnly':
        'يحتوي CSV على الأسماء وعناوين العملات المشفرة فقط. اختر vCard أو JSON للاحتفاظ بأرقام الهواتف وعناوين البريد الإلكتروني والعناوين البريدية.',
    'contacts.settings.exportRowLine': 'بصيغة JSON أو CSV أو vCard',
    'contacts.settings.importRowLine': 'ملف JSON أو CSV أو vCard',
    'contacts.import.title': 'مراجعة الاستيراد',
    'contacts.import.summary':
        '{found, plural, zero {لم يتم العثور على أي جهة اتصال} one {تم العثور على جهة اتصال واحدة} two {تم العثور على جهتي اتصال} few {تم العثور على # جهات اتصال} many {تم العثور على # جهة اتصال} other {تم العثور على # جهة اتصال}}: {added, number} جديدة، و{merged, number} للدمج، و{saved, number} محفوظة بالفعل.',
    'contacts.import.fields':
        '{kept, plural, zero {لم يتم الاحتفاظ بأي حقل} one {تم الاحتفاظ بحقل واحد} two {تم الاحتفاظ بحقلين} few {تم الاحتفاظ بـ # حقول} many {تم الاحتفاظ بـ # حقلا} other {تم الاحتفاظ بـ # حقل}}، وتم إسقاط {dropped, number} من الحقول.',
    'contacts.import.status.new': 'جديد',
    'contacts.import.status.merge': 'دمج',
    'contacts.import.status.duplicate': 'مكرر',
    'contacts.import.include': 'استيراد جهة الاتصال هذه',
    'contacts.import.mergeInto': 'دمجها مع {name}',
    'contacts.import.keepBoth': 'الاحتفاظ بكليهما',
    'contacts.import.addsAddress': 'يضيف عنوانا لعملة مشفرة',
    'contacts.import.addsFields':
        '{count, plural, zero {لا يضيف أي حقل} one {يضيف حقلا واحدا} two {يضيف حقلين} few {يضيف # حقول} many {يضيف # حقلا} other {يضيف # حقل}}',
    'contacts.import.photos': 'صور جهات الاتصال',
    'contacts.import.photosLine': 'الاحتفاظ بالصورة المرفقة بكل جهة اتصال',
    'contacts.import.submit': 'استيراد جهات الاتصال',
    'contacts.import.done':
        '{count, plural, zero {لم يتم استيراد أي جهة اتصال} one {تم استيراد جهة اتصال واحدة} two {تم استيراد جهتي اتصال} few {تم استيراد # جهات اتصال} many {تم استيراد # جهة اتصال} other {تم استيراد # جهة اتصال}}.',
    'contacts.import.couldNotSave':
        '{count, plural, zero {لا توجد جهات اتصال لحفظها} one {تعذر حفظ جهة اتصال واحدة} two {تعذر حفظ جهتي اتصال} few {تعذر حفظ # جهات اتصال} many {تعذر حفظ # جهة اتصال} other {تعذر حفظ # جهة اتصال}}.',
    'contacts.import.tooMany':
        'يحتوي هذا الملف على أكثر من {max, number} جهة اتصال. قسمه واستورد كل جزء على حدة.',
    'contacts.import.noneFound': 'لم يتم العثور على أي جهة اتصال في هذا الملف.',
    'contacts.import.refused':
        '{count, plural, zero {لم تتعذر قراءة أي بطاقة} one {تعذرت قراءة بطاقة واحدة} two {تعذرت قراءة بطاقتين} few {تعذرت قراءة # بطاقات} many {تعذرت قراءة # بطاقة} other {تعذرت قراءة # بطاقة}}.',
    'contacts.import.unreadable': 'تعذرت قراءة جهة الاتصال هذه.',
    'contacts.picker.open': 'اختر من جهات اتصال الهاتف',
};

export default messages;
