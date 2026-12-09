// Copyright © 2025–2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createElement } from 'react';
import { GlobeIcon } from '../../../ui/icons/index.jsx';
import { COUNTRY_OPTIONS, countryNameFor } from '../../utils/countryCodes.js';

export const KEEP_COUNTRY = 'keep';
const COUNTRY_ICON = createElement(GlobeIcon);
const POSTAL_COUNTRY_OPTIONS = Object.freeze(COUNTRY_OPTIONS.map((option) => Object.freeze({
    ...option,
    icon: COUNTRY_ICON,
})));

export function postalCountryValue(row) {
    if (countryNameFor(row.countryCode)) return row.countryCode;
    return row.country.trim() ? KEEP_COUNTRY : '';
}

export function postalCountryOptions(row) {
    if (postalCountryValue(row) !== KEEP_COUNTRY) return POSTAL_COUNTRY_OPTIONS;
    const option = Object.freeze({ value: KEEP_COUNTRY, label: row.country.trim(), icon: COUNTRY_ICON });
    return Object.freeze([option, ...POSTAL_COUNTRY_OPTIONS]);
}

export function withPostalCountry(row, value) {
    const country = countryNameFor(value);
    if (country) return { ...row, countryCode: value, country };
    if (value === '') return { ...row, countryCode: '', country: '' };
    return { ...row };
}
