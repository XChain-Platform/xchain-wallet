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
    'airdrop.reviewAirdrop': 'مراجعة الإيردروب',
    'airdrop.title.reviewTokenList': 'مراجعة قائمة الرموز المميزة',
    'airdrop.title.reviewAddressList': 'مراجعة قائمة العناوين',
    'airdrop.title.waitingForIndex': 'في انتظار فهرسة القائمة',
    'airdrop.title.complete': 'اكتمل الإنزال الجوي',
    'airdrop.title.compose': 'رموز الإسقاط الجوي',
    'airdrop.picker.selectToken': 'حدد الرمز المميز',
    'airdrop.picker.addToken': 'أضف رمزًا مميزًا',
    'airdrop.picker.chooseList': 'اختر قائمة',
    'airdrop.summary.existingList': 'القائمة الموجودة',
    'airdrop.summary.holders': 'حاملو {count} {count, plural, one{رمز مميز} other{رموز مميزة}}',
    'airdrop.summary.addresses': '{count} {count, plural, one{عنوان} other{عناوين}}',
    'airdrop.summary.each': '{amount} {tick} لكل واحد',
    'airdrop.action.reviewRecipients': 'مراجعة المستلمين',
    'airdrop.otherChain.paidNotice': 'قبل الموافقة: {count, plural, one{عنوان واحد} other{# عناوين}} في هذه القائمة {count, plural, one{ينتمي} other{تنتمي}} إلى شبكة عملة أخرى. تظل الشبكة تقيد هذا الإنزال الجوي {count, plural, one{له} other{لها}} وتحاسبك {count, plural, one{عليه} other{عليها}}.',
    'airdrop.from.networkHelp': 'السلسلة التي تم تسجيل الإنزال الجوي عليها. عنوان "من" والرمز المميز والمستلمون والرسوم موجودون على هذه الشبكة.',
    'airdrop.from.addressHelp': 'العنوان الذي يرسل الإنزال الجوي. ويجب أن يحمل الرمز ويدفع الرسوم.',
    'airdrop.section.airdrop': 'إنزال جوي',
    'airdrop.file.label': 'ملف المستلمين (CSV أو TXT)',
    'airdrop.file.help': 'ملف CSV أو ملف نصي للعناوين، عنوان واحد لكل سطر أو عناوين مفصولة بفواصل. تملأ عناوينه مربع المستلمين أعلاه، حيث يمكنك التحقق منها قبل النشر.',
    'airdrop.file.inputLabel': 'تحميل CSV من العناوين',
    'airdrop.ticksFile.label': 'ملف الرموز المميزة (CSV أو TXT)',
    'airdrop.ticksFile.help': 'ملف CSV أو ملف نصي لاختصارات الرموز المميزة، اختصار واحد في كل سطر. تملأ رموزه مربع الرموز المميزة أعلاه، حيث يمكنك التحقق منها قبل النشر.',
    'airdrop.ticksFile.inputLabel': 'تحميل CSV من الرموز',
    'airdrop.ticksFile.badLines': '{count} {count, plural, one{سطر لا يحتوي} other{أسطر لا تحتوي}} على اسم رمز مميز:',
    'airdrop.ticksFile.badLine': 'السطر {line}:',
};

export default messages;
