// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { AddressText, Chip, Icon, IconSelect, OptionSwitch } from '@xchain-wallet/core/ui';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/contacts.js';
import { importRowAddedCount, importRowChoices } from '../../utils/contactImportRow.js';

const STATUS_KEYS = {
    new: 'contacts.import.status.new',
    merge: 'contacts.import.status.merge',
    duplicate: 'contacts.import.status.duplicate',
};

export function ImportPreviewRow({ row, onChange }) {
    const addedFields = importRowAddedCount(row);
    const choices = importRowChoices(row).map((value) => ({
        value,
        label: value === 'merge'
            ? t('contacts.import.mergeInto', { name: row.target.name })
            : t('contacts.import.keepBoth'),
        icon: value === 'merge' ? <Icon.UsersIcon /> : <Icon.CopyIcon />,
    }));
    const status = String(row.status || '').toLowerCase();

    return (
        <article data-contact-import-row={row.index}>
            <header>
                <strong>{row.candidate.name}</strong>
                <Chip data-import-status={status}>{t(STATUS_KEYS[status])}</Chip>
                {row.addsAddress ? <Chip>{t('contacts.import.addsAddress')}</Chip> : null}
            </header>
            {row.target ? <div data-matched-contact>{row.target.name}</div> : null}
            {(row.added?.entries ?? []).map((entry, index) => (
                <div key={`${entry.chain}:${entry.address}:${index}`}>
                    <AddressText address={entry.address} truncate={false} />
                </div>
            ))}
            {addedFields > 0 ? <div>{t('contacts.import.addsFields', { count: addedFields })}</div> : null}
            {row.target ? (
                <IconSelect
                    value={row.choice}
                    options={choices}
                    onChange={(choice) => onChange?.({ choice })}
                    aria-label={row.candidate.name}
                />
            ) : null}
            <OptionSwitch
                label={t('contacts.import.include')}
                checked={Boolean(row.include)}
                onChange={(event) => onChange?.({ include: event.target.checked })}
            />
        </article>
    );
}
