// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { isBirthday } from '../../../schemas/contactProfile.js';
import { countryNameFor } from '../../utils/countryCodes.js';

const BIRTHDAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
});

export function formatProfileBirthday(birthday) {
    if (!isBirthday(birthday)) return '';
    const yearless = birthday.startsWith('--');
    const [year, month, day] = yearless
        ? [2000, Number(birthday.slice(2, 4)), Number(birthday.slice(5, 7))]
        : [Number(birthday.slice(0, -6)), Number(birthday.slice(-5, -3)), Number(birthday.slice(-2))];
    const date = new Date(Date.UTC(year, month - 1, day));
    const yearSuffix = yearless ? '' : ` ${birthday.slice(0, -6)}`;
    return `${BIRTHDAY_FORMAT.format(date)}${yearSuffix}`;
}

export function postalAddressLines(address = {}) {
    const country = address.country || countryNameFor(address.countryCode);
    return [
        [address.street, address.extended].filter(Boolean).join(', '),
        [address.postalCode, address.locality].filter(Boolean).join(' '),
        address.region,
        country,
    ].filter(Boolean);
}
