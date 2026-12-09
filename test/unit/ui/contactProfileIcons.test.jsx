// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
    BriefcaseIcon,
    CalendarIcon,
    CreditCardIcon,
    GlobeIcon,
    MailIcon,
    MapPinIcon,
    PhoneIcon,
    SmartphoneIcon,
    TruckIcon,
} from '../../../packages/core/src/ui/icons/index.jsx';

const CONTACT_PROFILE_ICONS = [
    ['PhoneIcon', PhoneIcon],
    ['SmartphoneIcon', SmartphoneIcon],
    ['MailIcon', MailIcon],
    ['MapPinIcon', MapPinIcon],
    ['GlobeIcon', GlobeIcon],
    ['CalendarIcon', CalendarIcon],
    ['BriefcaseIcon', BriefcaseIcon],
    ['TruckIcon', TruckIcon],
    ['CreditCardIcon', CreditCardIcon],
];

describe('contact profile icons', () => {
    it.each(CONTACT_PROFILE_ICONS)('renders %s as an aria-hidden SVG', (_name, Icon) => {
        const { container } = render(<Icon />);
        const icon = container.firstElementChild;

        expect(icon?.tagName).toBe('svg');
        expect(icon).toHaveAttribute('aria-hidden', 'true');
    });
});
