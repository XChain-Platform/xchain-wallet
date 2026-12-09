// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import {
    HomeIcon,
    SmartphoneIcon,
    BriefcaseIcon,
    MoreIcon,
    TruckIcon,
    CreditCardIcon,
    PhoneIcon,
    MailIcon,
    MapPinIcon,
    GlobeIcon,
    CalendarIcon,
} from '../../../ui/icons/index.jsx';

export const PHONE_LABEL_ICONS = Object.freeze({
    mobile: SmartphoneIcon,
    home: HomeIcon,
    work: BriefcaseIcon,
    other: MoreIcon,
});

export const EMAIL_LABEL_ICONS = Object.freeze({
    home: HomeIcon,
    work: BriefcaseIcon,
    other: MoreIcon,
});

export const POSTAL_LABEL_ICONS = Object.freeze({
    home: HomeIcon,
    shipping: TruckIcon,
    billing: CreditCardIcon,
    other: MoreIcon,
});

export const PROFILE_KIND_ICONS = Object.freeze({
    phone: PhoneIcon,
    email: MailIcon,
    postal: MapPinIcon,
    website: GlobeIcon,
    birthday: CalendarIcon,
});

export function profileLabelIcon(kind, label) {
    let icons;
    if (kind === 'phone') icons = PHONE_LABEL_ICONS;
    else if (kind === 'email') icons = EMAIL_LABEL_ICONS;
    else if (kind === 'postal') icons = POSTAL_LABEL_ICONS;
    else return MoreIcon;
    return Object.hasOwn(icons, label) ? icons[label] : MoreIcon;
}
