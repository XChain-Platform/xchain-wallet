// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md.

import { Fragment } from 'react';
import { CopyButton } from '../../../ui/index.js';
import { CONTACT_PROFILE_KEYS } from '../../../schemas/contactProfile.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/common.js';
import '../../../i18n/locales/en/contacts.js';
import '../../../i18n/locales/en/screens/g14.js';
import facts from '../../routes/FactRows.module.css';
import contactStyles from '../../routes/ContactsList.module.css';
import { formatProfileBirthday, postalAddressLines } from './profileDisplay.js';

const PROFILE_LABELS = Object.freeze({
    mobile: t('contacts.profile.label.mobile'),
    home: t('contacts.profile.label.home'),
    work: t('contacts.profile.label.work'),
    shipping: t('contacts.profile.label.shipping'),
    billing: t('contacts.profile.label.billing'),
    other: t('contacts.profile.label.other'),
});

const profileLabel = (value) => PROFILE_LABELS[value] || PROFILE_LABELS.other;

export function ContactProfileView({ contact }) {
    if (!CONTACT_PROFILE_KEYS.some((key) => Object.hasOwn(contact ?? {}, key))) return null;

    const points = [
        ...(Array.isArray(contact.phones) ? contact.phones : []),
        ...(Array.isArray(contact.emails) ? contact.emails : []),
    ];
    const birthday = formatProfileBirthday(contact.birthday);
    const hasInfo = points.length > 0 || Boolean(contact.website) || Boolean(birthday);
    const postalAddresses = Array.isArray(contact.postalAddresses) ? contact.postalAddresses : [];
    const websiteLabel = t('screen.TokenDetail.website');
    const postalLabel = t('contacts.profile.kind.postal');

    return (
        <>
            {hasInfo ? (
                <dl className={facts.list} aria-label={t('contacts.profile.view.contactInfo')} data-contact-info="">
                    {points.map((point, index) => (
                        <Fragment key={`${point.label}-${point.value}-${index}`}>
                            <dt className={facts.label}>{profileLabel(point.label)}</dt>
                            <dd className={facts.value}>{point.value}</dd>
                        </Fragment>
                    ))}
                    {contact.website ? (
                        <>
                            <dt className={facts.label}>{websiteLabel}</dt>
                            <dd className={facts.value}>
                                <span>{contact.website}</span>{' '}
                                <CopyButton value={contact.website} label={`${t('common.copy')} ${websiteLabel}`} iconOnly />
                            </dd>
                        </>
                    ) : null}
                    {birthday ? (
                        <>
                            <dt className={facts.label}>{t('contacts.profile.kind.birthday')}</dt>
                            <dd className={facts.value}>{birthday}</dd>
                        </>
                    ) : null}
                </dl>
            ) : null}
            {postalAddresses.map((address, index) => (
                <section
                    key={index}
                    className={contactStyles.infoCard}
                    aria-label={postalLabel}
                    data-contact-postal-card=""
                >
                    <div className={contactStyles.addressCardHead}>
                        <strong className={contactStyles.addressCardName}>{postalLabel}</strong>
                        <span className={contactStyles.addressCardLabel} data-contact-postal-type="">
                            {profileLabel(address.label)}
                        </span>
                    </div>
                    <div className={contactStyles.addressCardRow}>
                        {postalAddressLines(address).map((line, lineIndex) => (
                            <span key={`${line}-${lineIndex}`}>{line}</span>
                        ))}
                    </div>
                </section>
            ))}
        </>
    );
}
