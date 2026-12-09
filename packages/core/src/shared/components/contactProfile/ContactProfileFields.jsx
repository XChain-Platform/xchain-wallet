// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useLayoutEffect, useRef } from 'react';
import { IconSelect } from '../../../ui/index.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/contacts.js';
import '../../../i18n/locales/en/screens/g14.js';
import { ProfileValueRows } from './ProfileValueRows.jsx';
import { PostalAddressFields } from './PostalAddressFields.jsx';
import { WebsiteBirthdayFields } from './WebsiteBirthdayFields.jsx';
import { addableKinds } from './contactProfileForm.js';
import { PROFILE_KIND_ICONS } from './profileFieldIcons.js';
import { addProfileRow, removeProfileRow, updateProfileRow } from './profileFormRows.js';

const KIND_LABELS = Object.freeze({
    phone: t('screen.TokenDetail.phone'),
    email: t('screen.TokenDetail.email'),
    postal: t('contacts.profile.kind.postal'),
    website: t('screen.TokenDetail.website'),
    birthday: t('contacts.profile.kind.birthday'),
});

function fieldId(state, kind, key) {
    const slots = { phone: 'phones', email: 'emails', postal: 'postalAddresses' };
    if (slots[kind]) return `profile-${kind}-${state[slots[kind]].findIndex((row) => row.key === key)}${kind === 'postal' ? '-label' : ''}`;
    return kind === 'birthday' ? 'profile-birthday' : 'profile-website';
}

export function ContactProfileFields({ state, onChange }) {
    const pendingFocus = useRef(null);
    useLayoutEffect(() => {
        if (!pendingFocus.current) return;
        const { kind, key } = pendingFocus.current;
        const field = document.getElementById(fieldId(state, kind, key));
        if (field) {
            field.focus();
            pendingFocus.current = null;
        }
    }, [state]);

    const update = (kind, key, patch) => onChange?.(updateProfileRow(state, kind, key, patch));
    const remove = (kind, key) => onChange?.(removeProfileRow(state, kind, key));
    const add = (kind) => {
        const added = addProfileRow(state, kind);
        if (!added.key) return;
        pendingFocus.current = { kind, key: added.key };
        onChange?.(added.state);
    };
    const options = addableKinds(state).map((kind) => {
        const KindIcon = PROFILE_KIND_ICONS[kind];
        return { value: kind, label: KIND_LABELS[kind], icon: <KindIcon /> };
    });

    return (
        <>
            <ProfileValueRows kind="phone" rows={state.phones} onChange={(key, patch) => update('phone', key, patch)} onRemove={(key) => remove('phone', key)} />
            <ProfileValueRows kind="email" rows={state.emails} onChange={(key, patch) => update('email', key, patch)} onRemove={(key) => remove('email', key)} />
            {state.postalAddresses.map((row, index) => (
                <PostalAddressFields key={row.key} row={row} index={index} onChange={(patch) => update('postal', row.key, patch)} onRemove={() => remove('postal', row.key)} />
            ))}
            <WebsiteBirthdayFields state={state} onChange={onChange} />
            <IconSelect
                label={t('contacts.profile.addField')}
                help={t('contacts.profile.addFieldHelp')}
                value=""
                placeholder={t('contacts.profile.addField')}
                options={options}
                onChange={add}
            />
        </>
    );
}
