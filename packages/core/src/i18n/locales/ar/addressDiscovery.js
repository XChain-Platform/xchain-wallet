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
    'addressDiscovery.checking': 'التحقق من العناوين المستخدمة (تم التحقق من {done} من أصل {total, plural, one {# شبكة} other {# شبكات}})',
    'addressDiscovery.found': '{count, plural, =0{لم يتم العثور على عناوين أخرى مستخدمة} one{تم العثور على عنوان مستخدم واحد} other{تم العثور على # عنوان مستخدم}}',
    'addressDiscovery.failed': 'تعذر إنهاء التحقق من العناوين المستخدمة على {chains}. حاول مرة أخرى',
    'addressDiscovery.action': 'تحقق من العناوين المستخدمة',
};

export default messages;
