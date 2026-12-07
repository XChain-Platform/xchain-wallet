// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

export function birthdayMonthOptions(locale = 'en') {
    const formatter = new Intl.DateTimeFormat(locale, {
        month: 'long',
        timeZone: 'UTC',
    });
    return Object.freeze(Array.from({ length: 12 }, (_, index) => Object.freeze({
        value: String(index + 1),
        label: formatter.format(new Date(Date.UTC(2000, index, 1))),
    })));
}

export function birthdayDayOptions() {
    return Object.freeze(Array.from({ length: 31 }, (_, index) => {
        const value = String(index + 1);
        return Object.freeze({ value, label: value });
    }));
}
