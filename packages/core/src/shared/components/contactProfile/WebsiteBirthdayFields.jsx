// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { FieldIconButton, Icon, Input, Select } from '../../../ui/index.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/contacts.js';
import '../../../i18n/locales/en/screens/g14.js';
import { birthdayDayOptions, birthdayMonthOptions } from './birthdayOptions.js';
import { removeProfileRow, updateProfileRow } from './profileFormRows.js';

const WEBSITE_KIND = 'website';
const BIRTHDAY_KIND = 'birthday';
const BIRTHDAY_ICON = <Icon.CalendarIcon />;
const BIRTHDAY_ROW = {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 0.7fr) minmax(0, 1.4fr) minmax(0, 1fr)',
    gap: 'var(--xc-space-2)',
    alignItems: 'end',
};

export function WebsiteBirthdayFields({ state, onChange, locale = 'en' }) {
    const websiteRow = state?.website;
    const birthdayRow = state?.birthday;
    const change = (kind, key, patch) => onChange(updateProfileRow(state, kind, key, patch));
    const remove = (kind, key) => onChange(removeProfileRow(state, kind, key));

    return (
        <>
            {websiteRow ? (
                <Input
                    id="profile-website"
                    label={t('screen.TokenDetail.website')}
                    help={t('contacts.profile.help.website')}
                    type="url"
                    value={websiteRow.value}
                    maxLength={500}
                    autoComplete="off"
                    onChange={(event) => change(WEBSITE_KIND, websiteRow.key, { value: event.target.value })}
                    fieldAction={<FieldIconButton icon={<Icon.TrashIcon />} label={t('contacts.profile.remove', { kind: WEBSITE_KIND })} onClick={() => remove(WEBSITE_KIND, websiteRow.key)} />}
                />
            ) : null}
            {birthdayRow ? (
                <div style={BIRTHDAY_ROW} data-contact-profile-birthday="">
                    <Select
                        id="profile-birthday"
                        label={t('contacts.profile.birthday.day')}
                        help={t('contacts.profile.help.birthdayDay')}
                        value={birthdayRow.day}
                        options={[
                            { value: '', label: t('contacts.profile.birthday.day'), icon: BIRTHDAY_ICON, disabled: true },
                            ...birthdayDayOptions().map((option) => ({ ...option, icon: BIRTHDAY_ICON })),
                        ]}
                        onChange={(event) => change(BIRTHDAY_KIND, birthdayRow.key, { day: event.target.value })}
                    />
                    <Select
                        id="profile-birthday-month"
                        label={t('contacts.profile.birthday.month')}
                        help={t('contacts.profile.help.birthdayMonth')}
                        value={birthdayRow.month}
                        options={[
                            { value: '', label: t('contacts.profile.birthday.month'), icon: BIRTHDAY_ICON, disabled: true },
                            ...birthdayMonthOptions(locale).map((option) => ({ ...option, icon: BIRTHDAY_ICON })),
                        ]}
                        onChange={(event) => change(BIRTHDAY_KIND, birthdayRow.key, { month: event.target.value })}
                    />
                    <Input
                        id="profile-birthday-year"
                        label={t('contacts.profile.birthday.year')}
                        help={t('contacts.profile.help.birthdayYear')}
                        optional
                        value={birthdayRow.year}
                        inputMode="numeric"
                        maxLength={4}
                        autoComplete="off"
                        onChange={(event) => change(BIRTHDAY_KIND, birthdayRow.key, { year: event.target.value })}
                        fieldAction={<FieldIconButton icon={<Icon.TrashIcon />} label={t('contacts.profile.remove', { kind: BIRTHDAY_KIND })} onClick={() => remove(BIRTHDAY_KIND, birthdayRow.key)} />}
                    />
                </div>
            ) : null}
        </>
    );
}
