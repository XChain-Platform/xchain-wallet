// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { FieldIconButton } from '../../../ui/FieldIconButton.jsx';
import { IconSelect } from '../../../ui/IconSelect.jsx';
import { Input } from '../../../ui/Input.jsx';
import { Select } from '../../../ui/Select.jsx';
import { TrashIcon } from '../../../ui/icons/index.jsx';
import { POSTAL_LABELS } from '../../../schemas/contactProfile.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/addressList.js';
import '../../../i18n/locales/en/contacts.js';
import { POSTAL_LABEL_ICONS } from './profileFieldIcons.js';
import {
    postalCountryOptions,
    postalCountryValue,
    withPostalCountry,
} from './postalCountry.js';

const POSTAL_KIND = 'postal';

const LABELS = Object.freeze({
    home: t('contacts.profile.label.home'),
    shipping: t('contacts.profile.label.shipping'),
    billing: t('contacts.profile.label.billing'),
    other: t('contacts.profile.label.other'),
});

const TEXT_FIELDS = Object.freeze([
    ['recipient', t('contacts.profile.postal.recipient'), true],
    ['street', t('contacts.profile.postal.street'), false],
    ['extended', t('contacts.profile.postal.extended'), true],
    ['locality', t('contacts.profile.postal.locality'), false],
    ['region', t('contacts.profile.postal.region'), false],
    ['postalCode', t('contacts.profile.postal.postalCode'), false],
]);

export function PostalAddressFields({ row, index = 0, onChange, onRemove }) {
    const fieldId = (part) => `profile-postal-${index}-${part}`;
    const change = (patch) => onChange?.(patch);
    const removeLabel = t('contacts.profile.remove', { kind: POSTAL_KIND });
    const labelOptions = POSTAL_LABELS.map((value) => {
        const LabelIcon = POSTAL_LABEL_ICONS[value];
        return { value, label: LABELS[value], icon: <LabelIcon /> };
    });

    return (
        <>
            <IconSelect
                id={fieldId('label')}
                label={t('addressList.detail.type')}
                help={t('contacts.profile.help.postalType')}
                value={row.label}
                options={labelOptions}
                onChange={(label) => change({ label })}
            />
            {TEXT_FIELDS.map(([part, label, optional], fieldIndex) => (
                <Input
                    key={part}
                    id={fieldId(part)}
                    label={label}
                    help={t('contacts.profile.help.postalLine')}
                    optional={optional}
                    value={row[part]}
                    autoComplete="off"
                    onChange={(event) => change({ [part]: event.target.value })}
                    fieldAction={fieldIndex === 0 ? (
                        <FieldIconButton
                            icon={<TrashIcon />}
                            label={removeLabel}
                            onClick={onRemove}
                        />
                    ) : undefined}
                />
            ))}
            <Select
                id={fieldId('country')}
                label={t('contacts.profile.postal.country')}
                help={t('contacts.profile.help.postalCountry')}
                value={postalCountryValue(row)}
                options={postalCountryOptions(row)}
                onChange={(event) => {
                    const next = withPostalCountry(row, event.target.value);
                    change({ countryCode: next.countryCode, country: next.country });
                }}
            />
        </>
    );
}
