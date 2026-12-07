// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState } from 'react';
import { Button, FormPage, Icon, OptionSwitch, StatusMessage } from '@xchain-wallet/core/ui';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/contacts.js';
import '../../../i18n/locales/en/screens/g01d.js';
import { scaleTo64 } from '../TileLookFields.jsx';
import { recordsForImport } from '../../utils/contactImportPlan.js';
import { scaleImportPhotos } from '../../utils/contactImportPhotos.js';
import { importPlanSummary, importSaveCounts } from '../../utils/contactImportSummary.js';
import { formatBytes } from '../../utils/formatBytes.js';
import { ImportPreviewRow } from './ImportPreviewRow.jsx';

const RECORDS_LIMIT = 6 * 1024 * 1024;
const hasPhoto = (row) => row?.include
    && typeof row?.candidate?.photo?.type === 'string'
    && typeof row?.candidate?.photo?.base64 === 'string';

export function ContactImportPreview({ plan, refused = 0, onImport, onDone }) {
    const [rows, setRows] = useState(() => plan ?? []);
    const [includePhotos, setIncludePhotos] = useState(true);
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState(null);
    const [tooLarge, setTooLarge] = useState(false);
    const summary = useMemo(() => importPlanSummary(rows), [rows]);

    const changeRow = (index, change) => setRows((current) => current.map(
        (row) => row.index === index ? { ...row, ...change } : row,
    ));
    const submit = async (event) => {
        event.preventDefault();
        if (busy || saved) return;
        setBusy(true);
        setTooLarge(false);
        try {
            const photos = includePhotos ? await scaleImportPhotos(rows, scaleTo64) : [];
            const scaleDrops = includePhotos
                ? rows.filter(hasPhoto).length - photos.filter(Boolean).length
                : 0;
            const prepared = recordsForImport(rows, { photos });
            const result = await onImport?.({
                records: prepared.records,
                expectedUpdatedAt: prepared.expectedUpdatedAt,
            });
            setSaved(importSaveCounts(result, {
                photosDropped: prepared.photosDropped + scaleDrops,
            }));
            onDone?.();
        } catch (error) {
            if (error?.code === 'tooLarge') setTooLarge(true);
            else throw error;
        } finally {
            setBusy(false);
        }
    };
    const dropped = summary.dropped + (saved?.dropped ?? 0);

    return (
        <FormPage
            onSubmit={submit}
            label={t('contacts.import.title')}
            aria-busy={busy}
            actions={(
                <Button
                    type="submit"
                    variant="success"
                    icon={<Icon.UploadIcon />}
                    disabled={busy || Boolean(saved) || rows.length === 0}
                >
                    {t('contacts.import.submit')}
                </Button>
            )}
        >
            <p>{t('contacts.import.summary', {
                found: summary.found,
                added: summary.added,
                merged: summary.merged,
                saved: summary.saved,
            })}</p>
            <p>{t('contacts.import.fields', { kept: summary.kept, dropped })}</p>
            {refused > 0 ? <StatusMessage variant="error">{t('contacts.import.refused', { count: refused })}</StatusMessage> : null}
            {saved ? <StatusMessage variant="success">{t('contacts.import.done', { count: saved.imported })}</StatusMessage> : null}
            {saved?.failed > 0 ? <StatusMessage variant="error">{t('contacts.import.couldNotSave', { count: saved.failed })}</StatusMessage> : null}
            {tooLarge ? (
                <StatusMessage variant="error">
                    {t('screen.ContactsSection.fileTooLarge', {
                        size: formatBytes(RECORDS_LIMIT + 1),
                        max: formatBytes(RECORDS_LIMIT, { limit: true }),
                    })}
                </StatusMessage>
            ) : null}
            <OptionSwitch
                label={t('contacts.import.photos')}
                description={t('contacts.import.photosLine')}
                checked={includePhotos}
                onChange={(event) => setIncludePhotos(event.target.checked)}
            />
            {rows.length === 0 ? <p>{t('contacts.import.noneFound')}</p> : rows.map((row) => (
                <ImportPreviewRow
                    key={row.index}
                    row={row}
                    onChange={(change) => changeRow(row.index, change)}
                />
            ))}
        </FormPage>
    );
}
