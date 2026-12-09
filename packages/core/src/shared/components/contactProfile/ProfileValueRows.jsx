// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
// SPDX-License-Identifier: AGPL-3.0-or-later

import { FieldIconButton, IconSelect, Input, useFormFieldError } from '../../../ui/index.js';
import { TrashIcon } from '../../../ui/icons/index.jsx';
import { EMAIL_LABELS, PHONE_LABELS } from '../../../schemas/contactProfile.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/addressList.js';
import '../../../i18n/locales/en/contacts.js';
import '../../../i18n/locales/en/screens/g14.js';
import { EMAIL_LABEL_ICONS, PHONE_LABEL_ICONS } from './profileFieldIcons.js';

const LABEL_TEXT = {
    mobile: t('contacts.profile.label.mobile'),
    home: t('contacts.profile.label.home'),
    work: t('contacts.profile.label.work'),
    other: t('contacts.profile.label.other'),
};

const KIND_TEXT = {
    phone: t('screen.TokenDetail.phone'),
    email: t('screen.TokenDetail.email'),
};

function ProfileValueRow({ kind, row, index, onChange, onRemove }) {
    const id = `profile-${kind}-${index}`;
    const field = useFormFieldError(id);
    const labels = kind === 'phone' ? PHONE_LABELS : EMAIL_LABELS;
    const icons = kind === 'phone' ? PHONE_LABEL_ICONS : EMAIL_LABEL_ICONS;
    const options = labels.map((label) => {
        const LabelIcon = icons[label];
        return { value: label, label: LABEL_TEXT[label], icon: <LabelIcon /> };
    });

    return (
        <div data-profile-value-row={kind}>
            <IconSelect
                label={t('addressList.detail.type')}
                help={t('contacts.profile.help.valueType')}
                value={row.label}
                options={options}
                onChange={(label) => onChange?.(row.key, { label })}
            />
            <Input
                id={id}
                label={KIND_TEXT[kind]}
                help={t('contacts.profile.help.value')}
                type={kind === 'phone' ? 'tel' : 'email'}
                inputMode={kind === 'phone' ? 'tel' : 'email'}
                autoComplete="off"
                value={row.value}
                error={field.error}
                errorKey={field.errorKey}
                onChange={(event) => onChange?.(row.key, { value: event.target.value })}
                fieldAction={(
                    <FieldIconButton
                        icon={<TrashIcon />}
                        label={t('contacts.profile.remove', { kind })}
                        onClick={() => onRemove?.(row.key)}
                    />
                )}
            />
        </div>
    );
}

export function ProfileValueRows({ kind, rows = [], onChange, onRemove }) {
    return rows.map((row, index) => (
        <ProfileValueRow
            key={row.key}
            kind={kind}
            row={row}
            index={index}
            onChange={onChange}
            onRemove={onRemove}
        />
    ));
}
