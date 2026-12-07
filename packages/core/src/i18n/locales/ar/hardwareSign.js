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
    'hardwareSign.title': 'وقّع على {vendor}',
    'hardwareSign.backToConfirm': 'العودة إلى التأكيد',
    'hardwareSign.heading': 'قم بالتأكيد على {vendor} الخاص بك',
    'hardwareSign.checkSend': 'تحقق من المبلغ والعنوان على شاشته',
    'hardwareSign.checkMessage': 'تحقق من الرسالة التي تظهر على شاشتها',
    'hardwareSign.ledgerRegtestPrefix': 'يعرض Ledger هذا العنوان بدءًا من تي بي 1.',
    'hardwareSign.statusLabel': 'تقدم التوقيع',
    'hardwareSign.step.device': 'الجهاز',
    'hardwareSign.failed.unplugged': '{vendor} الخاص بك غير متصل. قم بتوصيله وفتحه.',
    'hardwareSign.failed.rejected': 'تم رفض التوقيع على {vendor} الخاص بك. لم يتم التوقيع على أي شيء.',
    'hardwareSign.failed.timeout': '{vendor} الخاص بك لم يجيب في الوقت المناسب. لم يتم التوقيع على أي شيء.',
    'hardwareSign.failed.other': 'تعذر على {vendor} التوقيع. لم يتم التوقيع على أي شيء.',
    'hardwareSign.failed.wrongApp': 'افتح التطبيق {app} على جهاز Ledger، ثم حاول مرة أخرى.',
    'hardwareSign.failed.wrongAppAny': 'افتح التطبيق الخاص بهذه الشبكة على جهاز Ledger، ثم حاول مرة أخرى.',
    'hardwareSign.notConnected': '{vendor} الخاص بك غير متصل بعد. قم بتوصيله وفتحه، ثم حدد موافقة لتوصيله.',
};

export default messages;
