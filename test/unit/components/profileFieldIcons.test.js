// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { describe, expect, it } from 'vitest';
import {
    EMAIL_LABELS,
    PHONE_LABELS,
    POSTAL_LABELS,
} from '../../../packages/core/src/schemas/contactProfile.js';
import {
    PROFILE_KINDS,
} from '../../../packages/core/src/shared/components/contactProfile/contactProfileForm.js';
import {
    EMAIL_LABEL_ICONS,
    PHONE_LABEL_ICONS,
    POSTAL_LABEL_ICONS,
    PROFILE_KIND_ICONS,
    profileLabelIcon,
} from '../../../packages/core/src/shared/components/contactProfile/profileFieldIcons.js';
import * as Icon from '../../../packages/core/src/ui/icons/index.jsx';

const MAP_CASES = [
    [PHONE_LABEL_ICONS, PHONE_LABELS, ['SmartphoneIcon', 'HomeIcon', 'BriefcaseIcon', 'MoreIcon']],
    [EMAIL_LABEL_ICONS, EMAIL_LABELS, ['HomeIcon', 'BriefcaseIcon', 'MoreIcon']],
    [POSTAL_LABEL_ICONS, POSTAL_LABELS, ['HomeIcon', 'TruckIcon', 'CreditCardIcon', 'MoreIcon']],
    [
        PROFILE_KIND_ICONS,
        PROFILE_KINDS,
        ['PhoneIcon', 'MailIcon', 'MapPinIcon', 'GlobeIcon', 'CalendarIcon'],
    ],
];

describe('profile field icons', () => {
    it.each(MAP_CASES)('mirrors source order with exported icon functions', (map, keys, names) => {
        expect(Object.keys(map)).toEqual(keys);
        expect(Object.values(map)).toEqual(names.map((name) => Icon[name]));
    });

    it('freezes every map', () => {
        for (const [map] of MAP_CASES) expect(Object.isFrozen(map)).toBe(true);
    });

    it('answers label icons and falls back for unknown values', () => {
        expect(profileLabelIcon('postal', 'shipping')).toBe(Icon.TruckIcon);
        expect(profileLabelIcon('phone', 'mobile')).toBe(Icon.SmartphoneIcon);
        expect(profileLabelIcon('phone', 'pager')).toBe(Icon.MoreIcon);
        expect(profileLabelIcon('fax', 'home')).toBe(Icon.MoreIcon);
    });
});
