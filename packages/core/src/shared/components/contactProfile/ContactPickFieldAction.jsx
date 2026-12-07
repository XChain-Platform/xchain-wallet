// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef, useState } from 'react';
import { FieldIconButton } from '../../../ui/index.js';
import { UsersIcon } from '../../../ui/icons/index.jsx';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/contacts.js';
import { contactPickerAvailable, pickPhoneContact } from '../../contactsPicker.js';
import { planPickedContact } from '../../utils/contactPickImport.js';

export function ContactPickFieldAction({ contacts, onResult, env = globalThis }) {
    const pending = useRef(false);
    const [busy, setBusy] = useState(false);

    if (!contactPickerAvailable(env)) return null;

    const pick = async () => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        let result;
        try {
            result = await planPickedContact(contacts, () => pickPhoneContact(env));
        } catch (error) {
            result = { status: 'failed', error };
        }
        pending.current = false;
        setBusy(false);
        onResult?.(result);
    };

    return (
        <FieldIconButton
            icon={<UsersIcon />}
            label={t('contacts.picker.open')}
            onClick={pick}
            disabled={busy}
            aria-busy={busy}
        />
    );
}
