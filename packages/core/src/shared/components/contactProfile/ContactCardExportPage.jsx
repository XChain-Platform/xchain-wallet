// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'react';
import { Button, FieldNote, FormPage, Icon, OptionSwitch } from '@xchain-wallet/core/ui';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/contacts.js';
import '../../../i18n/locales/en/history.js';
import { contactCardFileName, saveContactCard } from '../../utils/contactsFileSave.js';
import { contactsToVcard } from '../../utils/vcard/contactsToVcard.js';

export function ContactCardExportPage({ contact, onDone }) {
    const [includeCryptoAddresses, setIncludeCryptoAddresses] = useState(true);
    const submit = async (event) => {
        event.preventDefault();
        const saved = await saveContactCard(
            contactCardFileName(contact),
            contactsToVcard([contact], { includeCryptoAddresses }),
        );
        if (saved) onDone?.();
    };

    return (
        <FormPage
            onSubmit={submit}
            label={t('contacts.exportCard.title')}
            actions={(
                <Button type="submit" variant="success" icon={<Icon.DownloadIcon />}>
                    {t('history.export.confirm')}
                </Button>
            )}
        >
            <OptionSwitch
                label={t('contacts.exportCard.includeCrypto')}
                description={t('contacts.exportCard.includeCryptoLine')}
                checked={includeCryptoAddresses}
                onChange={(event) => setIncludeCryptoAddresses(event.target.checked)}
            />
            <FieldNote variant="info">{t('contacts.exportCard.notEncrypted')}</FieldNote>
        </FormPage>
    );
}
