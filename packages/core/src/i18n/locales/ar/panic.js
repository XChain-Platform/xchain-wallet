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
    'panic.send.title': 'وضع الذعر قيد التشغيل. لا يمكن توقيع هذا الإرسال.',
    'panic.send.detail': 'يبقى التوقيع مجمداً لمدة {remaining} أخرى. يمكنك ملء النموذج، ولكن سيتم رفض الموافقة عليه. قم بإيقاف تشغيل وضع الذعر في الإعدادات > الأمان للإرسال الآن.',
    'panic.rejectOnly.detail': '{remaining} المتبقية. لا يمكن توقيع أو إرسال أي شيء هنا حتى يتم إيقاف تشغيل وضع الذعر في المحفظة. {reject} يغلق هذا الطلب.',
    'panic.rejectOnly.detailBack': '{remaining} متبقية. لا يمكن توقيع أو إرسال أي شيء هنا حتى يتم إيقاف وضع الذعر في المحفظة. ارجع لمغادرة هذه الشاشة.',
    'panic.frozen.title': 'وضع الذعر قيد التشغيل. تم تجميد التوقيع.',
    'panic.sign.detail': '{remaining} المتبقية. سيتم رفض الموافقة حتى يتم إيقاف تشغيل وضع الذعر في الإعدادات > الأمان.',
    'panic.home.detail': 'لا يمكن إرسال أي شيء أو توقيعه لمدة {remaining} أخرى. تظل الأرصدة والسجل متاحين. أوقفه من الإعدادات > الأمان.',
    'panic.refusal': 'تم تفعيل وضع الذعر، لذا لم يتم إرسال أي شيء. يبقى التوقيع مجمداً لمدة {remaining} أخرى. قم بإيقاف تشغيل وضع الذعر في الإعدادات > الأمان للمتابعة.',
};

export default messages;
