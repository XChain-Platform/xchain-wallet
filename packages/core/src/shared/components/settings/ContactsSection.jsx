// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// ContactsSection (§35.1 Contacts panel).
//
// Export / import the address book. JSON preserves the storage representation;
// CSV uses one row per address and groups rows by contact id on import. Existing
// ids are preserved, so re-imports overwrite rather than duplicate.
//
// Editing contacts (add / rename / delete) lives in the dedicated
// `ContactsList` route reached from the main menu. Settings only
// owns the bulk export / import action.

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    Button,
    FieldNote,
    FormPage,
    Icon,
    IconSelect,
    OptionSwitch,
    OptionSwitchList,
} from '@xchain-wallet/core/ui';
import { useMessaging } from '../../useMessaging.js';
import { FileField } from '../FileField.jsx';
import { useConfirmModal } from '../../hooks/useConfirmModal.js';
import { contactsFromCsv, contactsToCsv } from '../../utils/contactsCsv.js';
import { keepStoredProfiles } from '../../utils/contactReimportProfile.js';
import { downloadText, saveContactCard } from '../../utils/contactsFileSave.js';
import { contactsToVcard } from '../../utils/vcard/contactsToVcard.js';
import { planVcardFile } from '../../utils/contactVcardImport.js';
import { detectAddressCoin, isValidAddressAnyNetwork } from '../../utils/addressValidation.js';
import { ConfirmModal } from '../ConfirmModal.jsx';
import { formatBytes } from '../../utils/formatBytes.js';
import { DiagnosticDetails } from '../DiagnosticDetails.jsx';
import {
    ROW,
    ROW_COPY,
    ROW_HINT,
    ROW_VALUE,
    STACK,
    Status,
} from './_settingsPrimitives.jsx';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/history.js';
import '../../../i18n/locales/en/settings.js';
import '../../../i18n/locales/en/contacts.js';
import '../../../i18n/locales/en/screens/g06.js';
import '../../../i18n/locales/en/screens/g12.js';
import '../../../i18n/locales/en/screens/g01d.js';

const CONTACT_ACTIONS = {
    display: 'flex',
    flex: '1 1 100%',
    flexWrap: 'wrap',
    gap: 'var(--xc-space-2)',
};
// Equal flex bases keep the three actions the same width on a row; growing
// instead of a fixed width lets a longer translation widen its button rather
// than clip a label that must stay on one line.
const CONTACT_ACTION_BUTTON = {
    flex: '1 0 9.5rem',
    whiteSpace: 'nowrap',
};

// The import field spans the row under the export actions.
const CONTACT_IMPORT_FIELD = {
    flex: '1 1 100%',
    minWidth: 0,
};
const LEGACY_CONTACT_IMPORT_ACCEPT = ['application/json', 'text/csv', '.json', '.csv'];
export const CONTACT_IMPORT_ACCEPT = [
    ...LEGACY_CONTACT_IMPORT_ACCEPT, 'text/vcard', 'text/x-vcard', '.vcf',
];

const MAX_CONTACT_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_CONTACT_VCARD_IMPORT_BYTES = 10 * 1024 * 1024;
const CONTACT_FIELDS = new Set([
    // look: the tile look Edit Contact saves, so an exported file imports back.
    'schemaVersion', 'id', 'name', 'notes', 'entries', 'avatarSeed', 'look',
    'postalAddresses', 'phones', 'emails', 'website', 'birthday', 'createdAt', 'updatedAt',
]);
const ENTRY_FIELDS = new Set(['chain', 'address', 'label']);
const SUPPORTED_CHAINS = new Set(['bitcoin', 'litecoin', 'dogecoin']);

/**
 * The address book's file export and import, shared by this section and the
 * Export contacts and Import contacts rows on Backup and Recovery. With
 * `readCount` off the contact count is read only after an import.
 *
 * @param {{ readCount?: boolean, onVcardPlan?: (result: { plan: Array<object>, refused: number }) => void }} [options]
 */
export function useContactsTransfer({ readCount = true, onVcardPlan } = {}) {
    const { messaging } = useMessaging();
    const confirmDialog = useConfirmModal();
    const [count, setCount] = useState(/** @type {number | null} */ (null));
    const [error, setError] = useState(/** @type {string | null} */ (null));
    const [importResult, setImportResult] = useState(
        /** @type {{ imported: number, duplicates: number, failures: Array<{ subject: string, message: string }> } | null} */
        (null),
    );
    const reloadRequestRef = useRef(0);

    const reload = useCallback(async () => {
        const request = ++reloadRequestRef.current;
        if (typeof messaging?.listContacts !== 'function') {
            setError(t(
                'screen.ContactsSection.contactsNotWired',
                {},
                "Contacts isn't wired in this shell yet.",
            ));
            return;
        }
        try {
            const list = await messaging.listContacts();
            if (request !== reloadRequestRef.current) return;
            setCount(Array.isArray(list) ? list.length : 0);
            setError(null);
        } catch (err) {
            if (request !== reloadRequestRef.current) return;
            setError(err instanceof Error ? err.message : String(err));
        }
    }, [messaging]);

    useEffect(() => {
        if (readCount) reload();
        return () => { reloadRequestRef.current += 1; };
    }, [reload, readCount]);

    const reportImportFailure = (
        message,
        subject = t('screen.ContactsSection.importFile', {}, 'Import file'),
    ) => {
        setError(null);
        setImportResult({
            imported: 0,
            duplicates: 0,
            failures: [{ subject, message }],
        });
    };

    const onExport = async () => {
        try {
            const list = await messaging.listContacts();
            const json = JSON.stringify(Array.isArray(list) ? list : [], null, 2);
            downloadText(contactExportFileName('json'), json, 'application/json');
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };

    const onExportCsv = async () => {
        try {
            const list = await messaging.listContacts();
            downloadText(contactExportFileName('csv'), contactsToCsv(list), 'text/csv;charset=utf-8');
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };

    const onExportVcard = async (includeCryptoAddresses = true) => {
        try {
            const list = await messaging.listContacts();
            await saveContactCard(
                contactExportFileName('vcf'),
                contactsToVcard(Array.isArray(list) ? list : [], { includeCryptoAddresses }),
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    };

    const importFromText = async (text, fileName = '', fileSize, fileType = '') => {
        setImportResult(null);
        setError(null);
        try {
            const vcard = isVcardFile(fileName, fileType);
            const maxBytes = vcard ? MAX_CONTACT_VCARD_IMPORT_BYTES : MAX_CONTACT_IMPORT_BYTES;
            const bytes = Number.isFinite(fileSize) ? fileSize : new Blob([text]).size;
            if (bytes > maxBytes) {
                throw new Error(importSizeMessage(bytes, maxBytes));
            }
            if (vcard) {
                throw new Error(t('settings.contacts.importTypeRefused'));
            }
            const leading = text.replace(/^\uFEFF/, '').trimStart()[0];
            const csv = fileName.toLowerCase().endsWith('.csv')
                || (!fileName.toLowerCase().endsWith('.json') && leading !== '[' && leading !== '{');
            let rows;
            let failures = [];
            let duplicates = 0;
            if (csv) {
                const parsed = contactsFromCsv(text);
                rows = parsed.records;
                failures = parsed.failures;
                duplicates = parsed.duplicates;
            } else {
                const parsed = JSON.parse(text);
                if (!Array.isArray(parsed)) {
                    throw new Error(t(
                        'screen.ContactsSection.expectedJsonArray',
                        {},
                        'Expected a JSON array of contact records.',
                    ));
                }
                const audited = auditJsonContacts(parsed);
                rows = audited.records;
                failures = audited.failures;
                duplicates = audited.duplicates;
            }
            const confirmed = await confirmDialog.confirm({
                title: t('screen.ContactsSection.importContactsTitle', {}, 'Import contacts?'),
                message: t(
                    'screen.ContactsSection.importContactsMessage',
                    {},
                    "Contacts with the same ID will be replaced by the imported records. This can't be undone.",
                ),
                confirmLabel: t('screen.Settings.importContacts', {}, 'Import contacts'),
                danger: true,
            });
            if (!confirmed) return;
            const stored = await messaging.listContacts();
            const records = keepStoredProfiles(
                rows.map(({ record }) => record),
                Array.isArray(stored) ? stored : [],
            );
            rows = rows.map((row, index) => ({ ...row, record: records[index] }));
            let imported = 0;
            const recordFailure = ({ record, line }, message) => {
                if (isDuplicateFailure(message)) duplicates += 1;
                failures.push({
                    subject: record?.name || record?.id || t(
                        'screen.DeployContractForm.lineNumber',
                        { line },
                        'Line {line}',
                    ),
                    message: csv
                        ? t(
                            'screen.DeployContractForm.validationErrorAtLine',
                            { line, message },
                            'Line {line}: {message}',
                        )
                        : message,
                });
            };
            if (typeof messaging.saveContacts === 'function') {
                // One vault write for the whole file: saving record by record
                // re-encrypts the vault once per contact.
                const batch = await messaging.saveContacts({ records: rows.map(({ record }) => record) });
                const failed = Array.isArray(batch?.failures) ? batch.failures : [];
                imported = Array.isArray(batch?.saved) ? batch.saved.length : 0;
                for (const { index, message } of failed) {
                    if (rows[index]) recordFailure(rows[index], message || t(
                        'screen.ContactsSection.noExplanation',
                        {},
                        'The wallet returned no explanation.',
                    ));
                }
            } else {
                for (const { record, line } of rows) {
                    try {
                        await messaging.saveContact({ record });
                        imported += 1;
                    } catch (err) {
                        const message = err instanceof Error
                            ? err.message
                            : (String(err || '') || t(
                                'screen.ContactsSection.noExplanation',
                                {},
                                'The wallet returned no explanation.',
                            ));
                        recordFailure({ record, line }, message);
                        // eslint-disable-next-line no-console
                        console.warn('contacts.import: skipping invalid record:', err);
                    }
                }
            }
            setImportResult({ imported, failures, duplicates });
            await reload();
        } catch (err) {
            reportImportFailure(
                err instanceof Error ? err.message : String(err),
                fileName || t('screen.ContactsSection.importFile', {}, 'Import file'),
            );
        }
    };

    // The dialog filters to JSON and CSV but a dropped file is not filtered,
    // so a file that names another type is refused before it is read.
    const onImportFile = async (file) => {
        if (!file) return;
        try {
            if (!isContactsImportFile(file)) {
                reportImportFailure(
                    t('settings.contacts.importTypeRefused'),
                    file.name || t('screen.ContactsSection.importFile', {}, 'Import file'),
                );
                return;
            }
            const maxBytes = isVcardFile(file.name, file.type)
                ? MAX_CONTACT_VCARD_IMPORT_BYTES
                : MAX_CONTACT_IMPORT_BYTES;
            if (Number.isFinite(file.size) && file.size > maxBytes) {
                reportImportFailure(
                    importSizeMessage(file.size, maxBytes),
                    file.name || t('screen.ContactsSection.importFile', {}, 'Import file'),
                );
                return;
            }
            if (isVcardFile(file.name, file.type)) {
                if (typeof onVcardPlan !== 'function') {
                    reportImportFailure(
                        t('settings.contacts.importTypeRefused'),
                        file.name || t('screen.ContactsSection.importFile', {}, 'Import file'),
                    );
                    return;
                }
                const existing = await messaging.listContacts();
                const result = await planVcardFile(file, existing);
                if (result.error) {
                    reportImportFailure(
                        vcardImportFailure(result),
                        file.name || t('screen.ContactsSection.importFile', {}, 'Import file'),
                    );
                    return;
                }
                onVcardPlan({ plan: result.plan, refused: result.refused });
                return;
            }
            const text = await file.text();
            await importFromText(text, file.name || '', file.size, file.type || '');
        } catch (err) {
            reportImportFailure(
                err instanceof Error ? err.message : String(err),
                file.name || t('screen.ContactsSection.importFile', {}, 'Import file'),
            );
        }
    };

    return {
        count,
        error,
        importResult,
        onExport,
        onExportCsv,
        onExportVcard,
        onImportFile,
        confirmDialog,
        reload,
    };
}

/** The import outcome and any error, under the controls that caused them. */
export function ContactsTransferMessages({ error, importResult, confirmDialog }) {
    return (
        <>
            {importResult ? (
                <>
                    <Status
                        text={t('settings.contacts.importedSummary', {
                            imported: importResult.imported,
                            skipped: importResult.failures.length,
                            duplicates: importResult.duplicates,
                        })}
                    />
                    <DiagnosticDetails
                        summary={t('settings.contacts.skippedContacts', { length: importResult.failures.length })}
                        items={importResult.failures}
                    />
                </>
            ) : null}
            {error ? <Status text={error} tone="error" /> : null}
            {confirmDialog.request ? (
                <ConfirmModal
                    {...confirmDialog.request}
                    onConfirm={confirmDialog.onConfirm}
                    onCancel={confirmDialog.onCancel}
                />
            ) : null}
        </>
    );
}

/**
 * The Export contacts page on Backup and Recovery (2026-11-14): a JSON or CSV
 * choice and the green Export button, which downloads the address book in the
 * chosen format. Neither format is encrypted, and the page says so.
 */
export function ContactsExportPage() {
    const { count, error, onExport, onExportCsv, onExportVcard, confirmDialog } = useContactsTransfer();
    const [format, setFormat] = useState('json');
    const [includeCryptoAddresses, setIncludeCryptoAddresses] = useState(true);
    const submit = async (event) => {
        event.preventDefault();
        if (count === 0) return;
        if (format === 'csv') await onExportCsv();
        else if (format === 'vcard') await onExportVcard(includeCryptoAddresses);
        else await onExport();
    };
    return (
        <FormPage
            onSubmit={submit}
            label={t('settings.contacts.exportContactsPage')}
            status={error ? <Status text={error} tone="error" /> : undefined}
            actions={(
                <Button type="submit" variant="success" icon={<Icon.DownloadIcon />} disabled={count === 0}>
                    {t('history.export.confirm')}
                </Button>
            )}
        >
            {/* The themed dropdown with an icon per option, never radios (G119);
                the not-encrypted line sits under it as the field's note. */}
            <IconSelect
                label={t('settings.contacts.fileFormat')}
                help={t('settings.contacts.fileFormatHelp')}
                value={format}
                onChange={setFormat}
                options={[
                    { value: 'json', label: t('settings.inline.jsonFile'), icon: <Icon.DocumentIcon /> },
                    { value: 'csv', label: t('settings.inline.csvFile'), icon: <Icon.GridIcon /> },
                    { value: 'vcard', label: t('contacts.settings.vcardFile'), icon: <Icon.UsersIcon /> },
                ]}
            />
            {format === 'vcard' ? (
                <OptionSwitchList>
                    <OptionSwitch
                        label={t('contacts.exportCard.includeCrypto')}
                        description={t('contacts.exportCard.includeCryptoLine')}
                        checked={includeCryptoAddresses}
                        onChange={(event) => setIncludeCryptoAddresses(event.target.checked)}
                    />
                </OptionSwitchList>
            ) : null}
            {format === 'csv' ? (
                <FieldNote variant="info">{t('contacts.settings.csvAddressesOnly')}</FieldNote>
            ) : null}
            <FieldNote variant="info">{t('settings.inline.exportNotEncrypted')}</FieldNote>
            <ContactsTransferMessages error={null} importResult={null} confirmDialog={confirmDialog} />
        </FormPage>
    );
}

export function ContactsSection() {
    const { count, error, importResult, onExport, onExportCsv, onImportFile, confirmDialog } = useContactsTransfer();

    return (
        <div style={STACK}>
            <div style={ROW}>
                <div style={ROW_COPY}>
                    <span style={ROW_VALUE}>{t('settings.contacts.contactsInThisWallet')}</span>
                    <span style={ROW_HINT}>
                        {count === null ? t('common.loading') : t('settings.contacts.storedCount', { count })}
                    </span>
                </div>
            </div>
            <div style={ROW}>
                <div style={ROW_COPY}>
                    <span style={ROW_VALUE}>{t('settings.contacts.exportAndImport')}</span>
                    <span style={ROW_HINT}>
                        {t('settings.contacts.savesOrReadsPlainJson')}
                    </span>
                </div>
                <div style={CONTACT_ACTIONS}>
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        style={CONTACT_ACTION_BUTTON}
                        onClick={onExport}
                        disabled={count === 0}
                    >
                        {t('history.export.open')}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        style={CONTACT_ACTION_BUTTON}
                        onClick={onExportCsv}
                        disabled={count === 0}
                    >
                        {t('settings.contacts.exportCsv')}
                    </Button>
                </div>
                {/* Import takes the standard file field; a file chosen in its
                    dialog or dropped on it is imported at once, behind the
                    replace confirmation. */}
                <div style={CONTACT_IMPORT_FIELD}>
                    <FileField
                        label={t('settings.contacts.importFileLabel')}
                        help={t('settings.contacts.importFileHelp')}
                        inputLabel={t('settings.contacts.importContactsJson')}
                        placeholder={t('settings.contacts.importFilePlaceholder')}
                        accept={CONTACT_IMPORT_ACCEPT}
                        onFile={onImportFile}
                    />
                </div>
            </div>
            <ContactsTransferMessages error={error} importResult={importResult} confirmDialog={confirmDialog} />
        </div>
    );
}

function auditJsonContacts(parsed) {
    const records = [];
    const failures = [];
    const ids = new Map();
    const names = new Map();
    const addresses = new Map();
    let duplicates = 0;

    parsed.forEach((record, index) => {
        const line = index + 1;
        const subject = record?.name || record?.id || t(
            'screen.ContactsSection.contactNumber',
            { number: line },
            'Contact {number}',
        );
        const problem = jsonRecordProblem(record);
        if (problem) {
            failures.push({
                subject,
                message: t(
                    'screen.ContactsSection.contactProblem',
                    { number: line, problem },
                    'Contact {number}: {problem}',
                ),
            });
            return;
        }

        const id = typeof record?.id === 'string' ? record.id.trim() : '';
        const name = typeof record?.name === 'string' ? record.name.trim().toLowerCase() : '';
        const duplicate = (id && ids.get(id)) || (name && names.get(name));
        const entries = Array.isArray(record?.entries) ? record.entries : [];
        const duplicateAddress = entries
            .map(entryKey)
            .map((key) => addresses.get(key))
            .find(Boolean);
        if (duplicate || duplicateAddress) {
            const owner = duplicate || duplicateAddress;
            failures.push({
                subject,
                message: t(
                    'screen.ContactsSection.contactDuplicates',
                    { number: line, subject: owner.subject, ownerNumber: owner.line },
                    'Contact {number}: duplicates {subject} (contact {ownerNumber}).',
                ),
            });
            duplicates += 1;
            return;
        }

        const owner = { line, subject };
        if (id) ids.set(id, owner);
        if (name) names.set(name, owner);
        entries.forEach((entry) => addresses.set(entryKey(entry), owner));
        records.push({ record, line });
    });

    return { records, failures, duplicates };
}

function jsonRecordProblem(record) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
        return t('screen.ContactsSection.mustBeObject', {}, 'must be an object.');
    }
    const unknown = Object.keys(record).find((field) => !CONTACT_FIELDS.has(field));
    if (unknown) {
        return t(
            'screen.ContactsSection.unknownField',
            { field: unknown },
            'unknown field "{field}".',
        );
    }
    if (!Array.isArray(record.entries)) return null;

    const seen = new Set();
    for (const entry of record.entries) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
        const unknownEntry = Object.keys(entry).find((field) => !ENTRY_FIELDS.has(field));
        if (unknownEntry) {
            return t(
                'screen.ContactsSection.unknownAddressField',
                { field: unknownEntry },
                'unknown address field "{field}".',
            );
        }
        const chain = String(entry.chain || '').trim().toLowerCase();
        const address = String(entry.address || '').trim();
        if (!SUPPORTED_CHAINS.has(chain)) {
            return t(
                'screen.ContactsSection.unsupportedAddressNetwork',
                { chain: chain || t('screen.ContactsSection.empty', {}, 'empty') },
                'address network must be bitcoin, litecoin, or dogecoin, not "{chain}".',
            );
        }
        if (!isValidAddressAnyNetwork(address)) {
            return t(
                'screen.ContactsSection.invalidSupportedAddress',
                { address },
                '"{address}" isn\'t a valid supported address.',
            );
        }
        const addressCoin = detectAddressCoin(address);
        if (addressCoin && addressCoin !== chain) {
            return t(
                'screen.ContactsSection.addressBelongsToNetwork',
                { addressCoin, chain },
                'address belongs to {addressCoin}, not {chain}.',
            );
        }
        const key = entryKey(entry);
        if (seen.has(key)) {
            return t(
                'screen.ContactsSection.addressAppearsMoreThanOnce',
                { address },
                'address appears more than once: {address}.',
            );
        }
        seen.add(key);
    }
    return null;
}

function entryKey(entry) {
    const chain = String(entry?.chain || '').trim().toLowerCase();
    const address = String(entry?.address || '').trim();
    const lower = address.toLowerCase();
    const normalized = /^(bc|tb|bcrt|ltc|tltc|rltc)1/.test(lower) ? lower : address;
    return `${chain}|${normalized}`;
}

function isDuplicateFailure(message) {
    return /already exists|already saved|appears more than once/i.test(message);
}

/**
 * True for a JSON or CSV contacts file by name or type. A file that states
 * neither (no name, no type) is let through to the content check.
 *
 * @param {{ name?: string, type?: string }} file
 */
function isContactsImportFile(file) {
    const name = String(file?.name || '').toLowerCase();
    const type = String(file?.type || '').toLowerCase();
    if (!name && !type) return true;
    return name.endsWith('.json') || name.endsWith('.csv') || name.endsWith('.vcf')
        || type === 'application/json' || type === 'text/csv'
        || type === 'text/vcard' || type === 'text/x-vcard';
}

function isVcardFile(fileName, fileType) {
    const name = String(fileName || '').toLowerCase();
    const type = String(fileType || '').toLowerCase();
    return name.endsWith('.vcf') || type === 'text/vcard' || type === 'text/x-vcard';
}

function importSizeMessage(bytes, maxBytes) {
    return t(
        'screen.ContactsSection.fileTooLarge',
        {
            size: formatBytes(bytes),
            max: formatBytes(maxBytes, { limit: true }),
        },
        'File is too large ({size}; max {max}).',
    );
}

function vcardImportFailure(result) {
    if (result.error === 'TOO_MANY_CARDS') {
        return t('contacts.import.tooMany', { max: result.max });
    }
    if (result.error === 'FILE_TOO_LARGE') {
        return importSizeMessage(result.size ?? result.max + 1, result.max);
    }
    return t('contacts.import.noneFound');
}

function contactExportFileName(extension) {
    return `contacts-${new Date().toISOString().slice(0, 10)}.${extension}`;
}
