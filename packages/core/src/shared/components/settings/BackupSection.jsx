// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// BackupSection: §35.1 Backup panel.
//
// Live:
//   - Export encrypted backup (.xchain-wallet): wires `exportBackupFile`
//     core flow through the `wallet.exportBackup` host handler.
//   - Back up recovery phrase: wires `revealMnemonic` core flow through
//     the `wallet.revealMnemonic` host handler. Inline password gate;
//     mnemonic blurred until tapped; row collapses on done.
//   - Test backup (dry-run restore): wires `dryRunRestore` core flow
//     through the `wallet.dryRunRestore` host handler. User pastes a
//     candidate mnemonic; the panel renders an overall match flag plus
//     a per-chain comparison report (matched / divergent / missing
//     counts and the address behind every difference).
//   - Publish labels (§19.5.2): prepares the encrypted FILE payload
//     through `wallet.prepareLabels`, then composes, dry-runs and confirms
//     it before `wallet.publishLabels` signs those exact bytes. The result
//     reports the txid + payload size.
//   - Label auto-sync (§19.5.2 cadence): the background debounces
//     label / contact edits and marks ONE publish due per unlock
//     window; this panel surfaces that as a notice which opens the
//     same publish form.
//   - Check chain for backed-up contacts (§19.5.2 restore, on-demand
//     half): the automatic restore only ever runs once, inside the
//     from-seed import flow, so a wallet that already exists has no way
//     to re-pull a payload it published earlier. This button runs the
//     same fetch-and-decrypt against the *current* wallet's seed for a
//     chosen chain, through `wallet.restoreLabels`, and applies whatever
//     it finds with `applyLabelSyncPayload`'s 'preserve' policy, which
//     only adds or updates matching records and never deletes a local
//     contact or label the chain copy doesn't know about.

import { useEffect, useRef, useState } from 'react';
import {
    crypto as cryptoLib,
    flows as flowsLib,
    registry as registryLib,
    uri as uriLib,
} from '@xchain-wallet/core';
import {
    Button,
    ChainBadge,
    CopyButton,
    EmptyState,
    FormErrorSummary,
    FormPage,
    FormSection,
    Icon,
    InfoTip,
    Input,
    NetworkField,
    Notice,
    PageNotice as Status,
    SectionHeader,
    Select,
    StatusMessage,
    Textarea,
    useFormErrors,
} from '@xchain-wallet/core/ui';
import { useBackHandler } from '../../../ui/backStack.js';
import { useMessaging, screenVariantFor } from '../../useMessaging.js';
import { DiagnosticDetails } from '../DiagnosticDetails.jsx';
import { WarningCard, WarningLine } from '../WarningCard.jsx';
import { ActionConfirmScreen } from '../ActionConfirmScreen.jsx';
import { KeyQR } from '../KeyQR.jsx';
import { isUserRejection, useActionConfirmFlow } from '../../hooks/useActionConfirmFlow.js';
import { useSignerReady } from '../../hooks/useSignerReady.js';
import { isHardwareWallet } from '../../../flows/hardwareWallet.js';
import { userFacingMessage } from '../../utils/userFacingMessage.js';
import { submitFailureMessage } from '../../utils/submitFailureMessage.js';
import { useLongOperationStatus } from '../../hooks/useLongOperationStatus.js';
import { startVisibleInterval } from '../../utils/visibleInterval.js';
import { ADDRESS_TYPE_LABEL } from '../../utils/addressTypeLabel.js';
import { blurNumberInputOnWheel } from '../../utils/formInput.js';
import { useProtectedScreen } from '../../utils/screenGuard.js';
import {
    backupFileName,
    backupSaveRoute,
    isSaveCancel,
    pickBackupFile,
    saveBackupThroughShell,
    startBackupDownload,
    writeBackupFile,
} from '../../utils/backupFileSave.js';
import { ROW_HINT, STACK, SettingsActionRow, SettingsInlineForm } from './_settingsPrimitives.jsx';
import cardStyles from '../../../ui/Card.module.css';
import styles from './BackupSection.module.css';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/history.js';
import '../../../i18n/locales/en/importWallet.js';
import '../../../i18n/locales/en/send.js';
import '../../../i18n/locales/en/settings.js';
import '../../../i18n/locales/en/ui.js';
import '../../../i18n/locales/en/walletPicker.js';
import { isFreeWalletFormat } from '../../../schemas/constants.js';
import '../../../i18n/locales/en/composeMessage.js';
import '../../../i18n/locales/en/components.js';
import '../../../i18n/locales/en/screens/g01d.js';
import '../../../i18n/locales/en/screens/pinned22b.js';

/** How often the Backup panel asks the background whether a batched publish came due. */
const AUTO_SYNC_POLL_MS = 15_000;

// Treat a seed-decrypt tag mismatch as a mistyped password (its message is the cipher library's).
// Matched by name, since errors cross the shell messaging boundary as plain objects.
function isWrongPasswordError(err) {
    const name = err?.name;
    return name === 'AeadAuthError' || name === 'InvalidPasswordError';
}

const INCORRECT_PASSWORD = t('composeMessage.incorrectPassword', {}, 'Incorrect password.');

/** Plain copy for a password-gated backup step that failed. */
function passwordStepFailure(err, fallback) {
    return isWrongPasswordError(err) ? INCORRECT_PASSWORD : userFacingMessage(err, fallback);
}

const PUBLISH_FAILED = t(
    'screen.BackupSection.failedToPublishLabels',
    {},
    'Failed to publish labels.',
);

// The host's refusal when a label step reached it with no password and no
// pooled signer: the session's pool emptied after the page read it.
const NO_SESSION_RE = /password is required|either `password` or `signer` is required/;

/**
 * Plain copy for a label publish that failed. Copy a flow wrote for the user
 * still passes through; a refusal whose sentence the generic filter would hide
 * (a confirm-time tamper refusal, an encoder or broadcast failure) gets the
 * shared submit wording instead of the bare fallback.
 *
 * @param {unknown} err
 * @param {string} chainId
 */
function publishStepFailure(err, chainId) {
    if (isWrongPasswordError(err)) return INCORRECT_PASSWORD;
    const own = userFacingMessage(err, '');
    if (own) return own;
    return submitFailureMessage(err, { chainId, fallback: PUBLISH_FAILED, verb: 'publish labels' });
}

/**
 * @param {object} props
 * @param {{ id: string, name: string } | null} [props.activeWallet]
 * @param {() => void} [props.onExportInTab]   set in the extension's toolbar popup, which closes when
 *   a download or dialog takes focus: the export runs in a full extension tab instead
 */
// `only` renders one action (export, phrase, test, publish or
// restore) on its own Settings page; null renders every action.
// `direct` (with `only`) lands that page straight on its form, with no intro
// row first and no Cancel (Back leaves). Each such page is a plain Form
// Standard page: its notes are one notice at the top of the form column
// (G120, U15), then the fields, then the button, with no card around the
// form on a phone. Every gate stays: the password steps, the blurred words,
// the publish confirm screen.
export function BackupSection({ activeWallet, onExportInTab, only = null, direct = false }) {
    // A hardware wallet keeps its keys on the device: there is no seed to
    // export, show or test against, and no seed key to publish or find labels
    // under, so every part here is refused by the host and none shows for it.
    const seedless = isHardwareWallet(activeWallet);
    const show = (part) => (!only || only === part) && !seedless;
    const directPart = direct ? only : null;
    const phraseDirect = directPart === 'phrase';
    const testDirect = directPart === 'test';
    const publishDirect = directPart === 'publish';
    const restoreDirect = directPart === 'restore';
    const { messaging, shell } = useMessaging();
    const signerReady = useSignerReady(activeWallet?.id);
    // Publish labels and Check network open the seed with the pooled signer's
    // master key while the session holds it, so their password field shows
    // only with the pool empty (operator preference 2026-11-14). Set when the
    // host says the pool emptied after the page read it.
    const [labelPoolGone, setLabelPoolGone] = useState(false);
    const labelAskPassword = !signerReady || labelPoolGone;
    const actionConfirm = useActionConfirmFlow({ messaging, walletId: activeWallet?.id || '' });
    const [exporting, setExporting] = useState(false);
    const [exportError, setExportError] = useState(/** @type {string | null} */ (null));
    const [pendingPassword, setPendingPassword] = useState(/** @type {string | null} */ (null));
    const [exportResult, setExportResult] = useState(
        /** @type {{ fileName: string, walletName: string, walletId: string, route: 'desktop' | 'picker' | 'download', confirmed: boolean } | null} */ (null),
    );
    const exportAttemptRef = useRef(0);
    const exportTime = useLongOperationStatus(exporting, { timeoutMs: 30_000 });

    // §19.3 reveal-seed state.
    const [revealStage, setRevealStage] = useState(
        /** @type {'idle' | 'password' | 'shown'} */ ('idle'),
    );
    const [revealing, setRevealing] = useState(false);
    const [revealError, setRevealError] = useState(/** @type {string | null} */ (null));
    const [mnemonic, setMnemonic] = useState('');
    const [mnemonicHidden, setMnemonicHidden] = useState(true);
    const [revealPassphraseEnabled, setRevealPassphraseEnabled] = useState(false);
    const [revealPassphrase, setRevealPassphrase] = useState(/** @type {string | null} */ (null));
    const [revealedWalletId, setRevealedWalletId] = useState(/** @type {string | null} */ (null));
    const revealAttemptRef = useRef(0);
    const activeWalletId = activeWallet?.id || null;
    const activeWalletIdRef = useRef(activeWalletId);
    activeWalletIdRef.current = activeWalletId;

    // The direct Recovery phrase page rests on its password step, which is
    // protected like the step an intro button used to open.
    useProtectedScreen(revealStage !== 'idle' || phraseDirect);

    useEffect(() => {
        revealAttemptRef.current += 1;
        setRevealing(false);
        setMnemonic('');
        setRevealPassphraseEnabled(false);
        setRevealPassphrase(null);
        setRevealedWalletId(null);
        setMnemonicHidden(true);
        // i18n-ignore: internal value, not rendered
        setRevealStage('idle');
        setRevealError(null);
    }, [activeWalletId]);

    // Re-cover the phrase whenever attention leaves the window. Desktop also
    // reports native minimize and hide because those paths do not reliably
    // emit a DOM blur or visibility transition.
    useEffect(() => {
        const hide = () => setMnemonicHidden(true);
        window.addEventListener('blur', hide);
        window.addEventListener('xc:window-hidden', hide);
        return () => {
            window.removeEventListener('blur', hide);
            window.removeEventListener('xc:window-hidden', hide);
        };
    }, []);

    // Leaving the screen (a lock included) retires any reveal or export still
    // in flight, so a reply that lands afterwards neither shows a phrase nor
    // saves a file the user no longer asked to see.
    useEffect(() => () => {
        revealAttemptRef.current += 1;
        exportAttemptRef.current += 1;
    }, []);

    // §19.6 dry-run restore state.
    const [dryRunStage, setDryRunStage] = useState(
        /** @type {'idle' | 'form' | 'running' | 'result'} */ ('idle'),
    );
    const [dryRunError, setDryRunError] = useState(/** @type {string | null} */ (null));
    const [dryRunResult, setDryRunResult] = useState(/** @type {any} */ (null));

    // §19.5.2 publish-labels state.
    const [publishStage, setPublishStage] = useState(
        /** @type {'idle' | 'form' | 'running' | 'result'} */ ('idle'),
    );
    const [publishError, setPublishError] = useState(/** @type {string | null} */ (null));
    const [publishResult, setPublishResult] = useState(/** @type {any} */ (null));
    const [publishPreparation, setPublishPreparation] = useState(/** @type {any} */ (null));
    const [publishPassword, setPublishPassword] = useState('');
    const publishPasswordRef = useRef('');

    // §19.5.2 on-demand restore state ("Check chain for backed-up
    // contacts"). Separate from the auto-sync state above: that one
    // only ever fires once, silently, inside the from-seed import.
    const [restoreStage, setRestoreStage] = useState(
        /** @type {'idle' | 'form' | 'running' | 'result'} */ ('idle'),
    );
    const [restoreError, setRestoreError] = useState(/** @type {string | null} */ (null));
    const [restoreResult, setRestoreResult] = useState(/** @type {any} */ (null));

    // §19.5.2 auto-sync state. The background debounces label / contact
    // edits and marks ONE publish due per unlock window; this panel is
    // where that lands, because publishing needs the wallet password
    // and the wallet never caches the seed to avoid asking.
    const [autoSync, setAutoSync] = useState(/** @type {any} */ (null));
    useEffect(() => {
        if (typeof messaging?.labelSyncStatusRequest !== 'function') return undefined;
        // Only the publish page (or the whole section) shows the notice.
        if (only && only !== 'publish') return undefined;
        let live = true;
        const poll = () => {
            messaging.labelSyncStatusRequest()
                .then((s) => { if (live) setAutoSync(s); })
                .catch(() => { /* locked or not wired: leave the row hidden */ });
        };
        poll();
        const stopPoll = startVisibleInterval(poll, AUTO_SYNC_POLL_MS);
        return () => { live = false; stopPoll(); };
    }, [messaging, only]);

    const autoSyncDue = Boolean(autoSync?.due) && publishStage === 'idle';

    async function dismissAutoSync() {
        setAutoSync(null);
        if (typeof messaging?.labelSyncDismissRequest === 'function') {
            try { await messaging.labelSyncDismissRequest(); } catch { /* best-effort */ }
        }
    }

    const onExport = async (password) => {
        if (exporting) return;
        if (typeof messaging?.exportBackupFile !== 'function') {
            setExportError(t(
                'screen.BackupSection.backupExportNotWired',
                {},
                "Backup export isn't wired in this shell yet.",
            ));
            return;
        }
        if (!activeWallet?.id) {
            setExportError(t(
                'screen.BackupSection.noActiveWalletToBackUp',
                {},
                'No active wallet to back up.',
            ));
            return;
        }
        const walletId = activeWallet.id;
        const attempt = ++exportAttemptRef.current;
        setExporting(true);
        setExportError(null);
        let route = backupSaveRoute();
        let handle = null;
        if (route === 'picker') {
            // The picker opens inside this click, before encryption, because it
            // needs the click's user activation and Argon2id can outlast it.
            try {
                handle = await pickBackupFile(
                    backupFileName(activeWallet.name || walletId),
                    t('settings.backup.walletBackupFileType'),
                );
            } catch (err) {
                if (attempt !== exportAttemptRef.current) return;
                if (isSaveCancel(err)) {
                    setExporting(false);
                    setExportError(t('settings.backup.theBackupFileWasNotSaved'));
                    return;
                }
                route = 'download';
            }
            if (attempt !== exportAttemptRef.current) return;
        }
        let stage = 'export';
        try {
            const { fileContent } = await messaging.exportBackupFile({
                walletId,
                password,
            });
            if (attempt !== exportAttemptRef.current) return;
            const backup = describeBackup(activeWallet.name || walletId, fileContent);
            stage = 'save';
            if (route === 'download') {
                // A download reports nothing back, so the backup counts as
                // done only when the user confirms the file arrived.
                startBackupDownload(backup.fileName, fileContent);
                setExportResult({ ...backup, walletId, route, confirmed: false });
                setPendingPassword(null);
                return;
            }
            let location = backup.fileName;
            if (route === 'desktop') {
                const saved = await saveBackupThroughShell(backup.fileName, fileContent);
                if (attempt !== exportAttemptRef.current) return;
                if (!saved.saved) {
                    setExportError(t('settings.backup.theBackupFileWasNotSaved'));
                    return;
                }
                location = saved.path;
            } else {
                await writeBackupFile(handle, fileContent);
                if (attempt !== exportAttemptRef.current) return;
                if (typeof handle?.name === 'string' && handle.name) location = handle.name;
            }
            // §19.7 / G034: a backup file written where the user chose counts
            // as a fresh backup verification for reminder purposes.
            try { flowsLib.markBackupVerified(walletId); } catch { /* best-effort */ }
            setExportResult({ ...backup, fileName: location, walletId, route, confirmed: true });
            setPendingPassword(null);
        } catch (err) {
            if (attempt !== exportAttemptRef.current) return;
            setExportError(stage === 'save'
                ? t('settings.backup.couldNotSaveTheBackupFile')
                : userFacingMessage(err, t(
                    'screen.BackupSection.couldNotExportBackup',
                    {},
                    "Couldn't export the backup. Try again.",
                )));
        } finally {
            if (attempt === exportAttemptRef.current) setExporting(false);
        }
    };

    const confirmDownloadedBackup = () => {
        if (!exportResult) return;
        try { flowsLib.markBackupVerified(exportResult.walletId); } catch { /* best-effort */ }
        setExportResult({ ...exportResult, confirmed: true });
    };

    const cancelExport = () => {
        exportAttemptRef.current += 1;
        setExporting(false);
        setPendingPassword(null);
        setExportError(null);
    };

    const onReveal = async (password) => {
        if (typeof messaging?.revealMnemonicRequest !== 'function') {
            setRevealError(t(
                'screen.BackupSection.recoveryPhraseRevealNotWired',
                {},
                "Recovery phrase reveal isn't wired in this shell yet.",
            ));
            return;
        }
        if (!activeWallet?.id) {
            setRevealError(t('settings.thisWallet.noActiveWallet', {}, 'No active wallet.'));
            return;
        }
        const walletId = activeWallet.id;
        const attempt = ++revealAttemptRef.current;
        setRevealing(true);
        setRevealError(null);
        try {
            const r = await messaging.revealMnemonicRequest({
                walletId,
                password,
            });
            if (attempt !== revealAttemptRef.current || activeWalletIdRef.current !== walletId) return;
            setMnemonic(r?.mnemonic || '');
            setRevealPassphraseEnabled(Boolean(r?.passphraseEnabled));
            setRevealPassphrase(typeof r?.bip39Passphrase === 'string' ? r.bip39Passphrase : null);
            setRevealedWalletId(walletId);
            // i18n-ignore: internal value, not rendered
            setRevealStage('shown');
            setMnemonicHidden(true);
        } catch (err) {
            if (attempt !== revealAttemptRef.current || activeWalletIdRef.current !== walletId) return;
            const name = err?.name || '';
            const msg = name === 'NoMnemonicForWifOnlyError'
                ? t(
                    'screen.BackupSection.noRecoveryPhraseForPrivateKeyWallet',
                    {},
                    'This wallet was imported from a private key only. There is no recovery phrase to reveal.',
                )
                : passwordStepFailure(err, t(
                    'screen.BackupSection.revealFailed',
                    undefined,
                    "Couldn't show the recovery phrase. Try again.",
                ));
            setRevealError(msg);
        } finally {
            if (attempt === revealAttemptRef.current) setRevealing(false);
        }
    };

    function handleHideMnemonic() {
        revealAttemptRef.current += 1;
        setMnemonic('');
        setRevealPassphraseEnabled(false);
        setRevealPassphrase(null);
        setRevealedWalletId(null);
        setMnemonicHidden(true);
        // i18n-ignore: internal value, not rendered
        setRevealStage('idle');
        setRevealError(null);
    }

    useBackHandler(revealStage !== 'idle' ? handleHideMnemonic : undefined);

    async function runDryRun({ mnemonic: candidate, bip39Passphrase, gapLimit }) {
        if (typeof messaging?.dryRunRestoreRequest !== 'function') {
            setDryRunError(t(
                'screen.BackupSection.dryRunRestoreNotWired',
                {},
                "Dry-run restore isn't wired in this shell yet.",
            ));
            return;
        }
        if (!activeWallet?.id) {
            setDryRunError(t('settings.thisWallet.noActiveWallet', {}, 'No active wallet.'));
            return;
        }
        // i18n-ignore: internal value, not rendered
        setDryRunStage('running');
        setDryRunError(null);
        try {
            const r = await messaging.dryRunRestoreRequest({
                walletId: activeWallet.id,
                mnemonic: candidate,
                bip39Passphrase,
                gapLimit,
            });
            setDryRunResult(r);
            // i18n-ignore: internal value, not rendered
            setDryRunStage('result');
        } catch (err) {
            // Say what to fix for a mistyped phrase; filter any other flow error to plain copy.
            setDryRunError(err?.name === 'InvalidMnemonicError'
                ? t(
                    'screen.BackupSection.invalidRecoveryPhrase',
                    {},
                    "That recovery phrase isn't valid. Check each word and its order against this wallet's backup.",
                )
                : userFacingMessage(
                    err,
                    t('screen.BackupSection.dryRunRestoreFailed', {}, 'Dry-run restore failed.'),
                ));
            // i18n-ignore: internal value, not rendered
            setDryRunStage('form');
        }
    }

    function resetDryRun() {
        setDryRunResult(null);
        setDryRunError(null);
        // i18n-ignore: internal value, not rendered
        setDryRunStage('idle');
    }

    async function runPublish({ chainId, password }) {
        // Require a chain with a source address for the FILE action.
        if (!chainId) {
            setPublishError(t(
                'screen.BackupSection.chooseNetworkToPublishLabels',
                {},
                'Choose a network with an address to publish labels.',
            ));
            return;
        }
        // Require the wallet credential before preparing encrypted labels,
        // unless the session's pooled signer opens the seed instead.
        const sendPassword = labelAskPassword;
        if (sendPassword && !password) {
            setPublishError(t(
                'screen.BackupSection.enterPasswordToPublishLabels',
                {},
                'Enter your wallet password to publish labels.',
            ));
            return;
        }
        if (typeof messaging?.prepareLabelsRequest !== 'function') {
            setPublishError(t(
                'screen.BackupSection.labelPreparationNotWired',
                {},
                "Label preparation isn't wired in this shell yet.",
            ));
            return;
        }
        if (typeof messaging?.publishLabelsRequest !== 'function') {
            setPublishError(t(
                'screen.BackupSection.labelPublishNotWired',
                {},
                "Label publish isn't wired in this shell yet.",
            ));
            return;
        }
        if (!activeWallet?.id) {
            setPublishError(t('settings.thisWallet.noActiveWallet', {}, 'No active wallet.'));
            return;
        }
        // i18n-ignore: internal value, not rendered
        setPublishStage('running');
        setPublishError(null);
        setPublishPassword(sendPassword ? password : '');
        publishPasswordRef.current = sendPassword ? password : '';
        try {
            const preparation = await messaging.prepareLabelsRequest({
                walletId: activeWallet.id,
                password: sendPassword ? password : undefined,
                chainId,
            });
            setPublishPreparation(preparation);
            const r = await actionConfirm.run({
                chainId: preparation.chainId,
                from: preparation.from,
                actionData: preparation.actionData,
                encoderOpts: preparation.encoderOpts,
                onApprove: (prebuiltPsbt) => messaging.publishLabelsRequest({
                    walletId: activeWallet.id,
                    password: publishPasswordRef.current || undefined,
                    chainId: preparation.chainId,
                    preparation,
                    prebuiltPsbt,
                }),
            });
            setPublishResult(r);
            // i18n-ignore: internal value, not rendered
            setPublishStage('result');
            setPublishPreparation(null);
            // The background clears the pending batch on a successful
            // publish; drop it here too so the notice goes away without
            // waiting for the next poll. A queued publish has not landed,
            // so its batch stays pending and the notice stays.
            if (!r?.queued) setAutoSync(null);
        } catch (err) {
            if (!sendPassword && !publishPasswordRef.current && NO_SESSION_RE.test(String(err?.message || ''))) {
                // The pool emptied since the page read it: ask in place now.
                setLabelPoolGone(true);
                setPublishError(t(
                    'screen.BackupSection.enterPasswordToPublishLabels',
                    {},
                    'Enter your wallet password to publish labels.',
                ));
            } else if (!isUserRejection(err)) {
                setPublishError(publishStepFailure(err, chainId));
            }
            // i18n-ignore: internal value, not rendered
            setPublishStage('form');
        } finally {
            setPublishPassword('');
            publishPasswordRef.current = '';
        }
    }

    function resetPublish() {
        setPublishResult(null);
        setPublishError(null);
        setPublishPreparation(null);
        setPublishPassword('');
        publishPasswordRef.current = '';
        // i18n-ignore: internal value, not rendered
        setPublishStage('idle');
    }

    /**
     * §19.5.2 restore, on-demand half. No signature and no broadcast, so
     * this skips `actionConfirm` entirely: it is a read (fetch the FILE,
     * decrypt it against this wallet's own seed) and a vault write, not a
     * transaction. `wallet.restoreLabels` derives the seed itself, from the
     * password or the pooled signer's master key, and never returns it here.
     */
    async function runRestore({ chainId, password }) {
        if (typeof messaging?.restoreLabelsRequest !== 'function') {
            setRestoreError(t(
                'screen.BackupSection.networkRestoreNotWired',
                {},
                "Network restore isn't wired in this shell yet.",
            ));
            return;
        }
        if (!activeWallet?.id) {
            setRestoreError(t('settings.thisWallet.noActiveWallet', {}, 'No active wallet.'));
            return;
        }
        const sendPassword = labelAskPassword;
        if (sendPassword && !password) {
            setRestoreError(t(
                'screen.BackupSection.enterPasswordToCheckContacts',
                {},
                'Enter your wallet password to check for backed-up contacts.',
            ));
            return;
        }
        // i18n-ignore: internal value, not rendered
        setRestoreStage('running');
        setRestoreError(null);
        try {
            const r = await messaging.restoreLabelsRequest({
                walletId: activeWallet.id,
                password: sendPassword ? password : undefined,
                chainId,
            });
            // The result never says which chain it searched when nothing
            // authenticated (chainId comes back null on a miss), so the
            // requested chain rides along for the "not found on X" copy.
            setRestoreResult({ ...r, requestedChainId: chainId });
            // i18n-ignore: internal value, not rendered
            setRestoreStage('result');
        } catch (err) {
            if (!sendPassword && NO_SESSION_RE.test(String(err?.message || ''))) {
                // The pool emptied since the page read it: ask in place now.
                setLabelPoolGone(true);
                setRestoreError(t(
                    'screen.BackupSection.enterPasswordToCheckContacts',
                    {},
                    'Enter your wallet password to check for backed-up contacts.',
                ));
            } else {
                setRestoreError(passwordStepFailure(err, t(
                    'screen.BackupSection.failedToCheckNetworkForContacts',
                    {},
                    'Failed to check the network for backed-up contacts.',
                )));
            }
            // i18n-ignore: internal value, not rendered
            setRestoreStage('form');
        }
    }

    function resetRestore() {
        setRestoreResult(null);
        setRestoreError(null);
        // i18n-ignore: internal value, not rendered
        setRestoreStage('idle');
    }

    if (actionConfirm.open) {
        // The decoder sees only FILE params, which carry no encryption flag
        // for this payload, so its warning can't tell the user that this one
        // is unreadable without the seed. The panel that built it can.
        return (
            <div style={STACK}>
                {/* A note lives in the shared notice card, never as a loose paragraph. */}
                <WarningCard data-testid="publish-labels-encrypted-note">
                    <WarningLine>{t('settings.backup.yourLabelsAndContactsAre')}</WarningLine>
                </WarningCard>
                <ActionConfirmScreen
                    confirmAction={actionConfirm.confirmAction}
                    summary={{
                        verb: t('settings.help.backup.publishLabels'),
                        direction: 'none',
                        chainId: publishPreparation?.chainId,
                        address: publishPreparation?.from?.address,
                    }}
                    screenVariant={screenVariantFor(shell)}
                    chainLabel={chainDisplayName(publishPreparation?.chainId)}
                    signerReady={signerReady}
                    password={publishPassword}
                    onPasswordChange={(value) => {
                        setPublishPassword(value);
                        publishPasswordRef.current = value;
                    }}
                    chainId={publishPreparation?.chainId}
                    getSignerStatus={messaging.getSignerStatus}
                />
            </div>
        );
    }

    return (
        <div className={styles.rows} style={STACK}>
            {seedless ? (
                <div style={ROW_HINT} data-testid="backup-hardware-note">
                    {t('settings.backup.hardwareNothingToBackUp')}
                </div>
            ) : null}
            {!show('export') ? null : exportResult && !exportResult.confirmed ? (
                <BackupDownloadConfirm
                    fileName={exportResult.fileName}
                    onConfirm={confirmDownloadedBackup}
                    onCancel={() => setExportResult(null)}
                />
            ) : exportResult ? (
                <BackupExportResult
                    result={exportResult}
                    onDone={() => setExportResult(null)}
                />
            ) : direct ? (
                <PasswordPrompt
                    direct
                    label={t('settings.backup.backupPassword')}
                    busy={exporting}
                    operationTime={exportTime}
                    onCancel={cancelExport}
                    // The popup closes when a download takes focus, so there the
                    // export continues in a full tab (no password crosses over).
                    onSubmit={(pw) => (onExportInTab ? onExportInTab() : onExport(pw))}
                    error={exportError}
                />
            ) : pendingPassword !== null ? (
                <PasswordPrompt
                    label={t('settings.backup.backupPassword')}
                    hint={backupSaveRoute() === 'download'
                        ? t('settings.backup.chooseAPasswordOfAt', { MIN_BACKUP_PASSWORD_LENGTH: flowsLib.MIN_BACKUP_PASSWORD_LENGTH })
                        : t('settings.backup.chooseAPasswordThenWhere', { MIN_BACKUP_PASSWORD_LENGTH: flowsLib.MIN_BACKUP_PASSWORD_LENGTH })}
                    busy={exporting}
                    operationTime={exportTime}
                    onCancel={cancelExport}
                    onSubmit={(pw) => onExport(pw)}
                    error={exportError}
                />
            ) : (
                <BackupRow
                    label={t('settings.backup.exportEncryptedBackup')}
                    /* Spec §19.4 */
                    hint={t('settings.backup.saveTheWalletAddressesLabels')}
                    actionLabel={t('history.export.open')}
                    disabled={!activeWallet}
                    onClick={onExportInTab
                        ? onExportInTab
                        : () => { setPendingPassword(''); setExportError(null); setExportResult(null); }}
                />
            )}

            {!show('phrase') ? null : revealStage === 'password' || (phraseDirect && !(revealStage === 'shown' && revealedWalletId === activeWalletId)) ? (
                <UnlockPrompt
                    direct={phraseDirect}
                    label={t('settings.backup.revealRecoveryPhrase')}
                    hint={t('settings.backup.enterYourWalletPasswordMake', {
                        warning: t('common.recoveryPhraseWarning'),
                    })}
                    busy={revealing}
                    onCancel={phraseDirect ? undefined : handleHideMnemonic}
                    onSubmit={(pw) => onReveal(pw)}
                    error={revealError}
                />
            ) : revealStage === 'shown' && revealedWalletId === activeWalletId ? (
                <RevealedMnemonic
                    mnemonic={mnemonic}
                    hidden={mnemonicHidden}
                    walletName={activeWallet?.name || activeWallet?.id || t('settings.backup.walletFallback')}
                    passphraseEnabled={revealPassphraseEnabled}
                    passphrase={revealPassphrase}
                    onToggle={() => setMnemonicHidden((h) => !h)}
                    onPrint={printRecoverySheet}
                    onDone={handleHideMnemonic}
                />
            ) : (
                <BackupRow
                    label={t('settings.backup.backUpRecoveryPhrase')}
                    hint={t('settings.backup.useTheWalletPasswordTo')}
                    actionLabel={t('settings.backup.show')}
                    disabled={!activeWallet}
                    // i18n-ignore: internal value, not rendered
                    onClick={() => { setRevealStage('password'); setRevealError(null); }}
                />
            )}
            {!show('test') ? null : dryRunStage === 'form' || dryRunStage === 'running' || (testDirect && dryRunStage === 'idle') ? (
                <DryRunForm
                    direct={testDirect}
                    busy={dryRunStage === 'running'}
                    error={dryRunError}
                    walletFormat={activeWallet?.format}
                    onCancel={testDirect ? undefined : resetDryRun}
                    onSubmit={runDryRun}
                />
            ) : dryRunStage === 'result' ? (
                <DryRunReport
                    result={dryRunResult}
                    onDone={resetDryRun}
                />
            ) : (
                <BackupRow
                    label={t('settings.backup.testBackupDryRunRestore')}
                    /* Spec §19.6 */
                    hint={t('settings.backup.checkARecoveryPhraseAgainst')}
                    actionLabel={t('settings.backup.test')}
                    icon={<Icon.VerifyIcon />}
                    disabled={!activeWallet}
                    // i18n-ignore: internal value, not rendered
                    onClick={() => { setDryRunStage('form'); setDryRunError(null); }}
                />
            )}
            {/* The direct page is already the publish form, so a due batch is
                a line in its notes, not a card with a second Publish button. */}
            {show('publish') && autoSyncDue && !publishDirect ? (
                <LabelSyncDueNotice
                    changeCount={autoSync?.batch?.changeCount ?? autoSync?.changeCount ?? 0}
                    disabled={!activeWallet}
                    // i18n-ignore: internal value, not rendered
                    onPublish={() => { setPublishStage('form'); setPublishError(null); }}
                    onDismiss={dismissAutoSync}
                />
            ) : null}
            {!show('publish') ? null : publishStage === 'form' || publishStage === 'running' || (publishDirect && publishStage === 'idle') ? (
                <PublishLabelsForm
                    direct={publishDirect}
                    pendingChanges={publishDirect && autoSyncDue ? (autoSync?.batch?.changeCount ?? autoSync?.changeCount ?? 0) : 0}
                    walletId={activeWallet?.id}
                    busy={publishStage === 'running'}
                    error={publishError}
                    askPassword={labelAskPassword}
                    password={publishPassword}
                    onPasswordChange={(value) => {
                        setPublishPassword(value);
                        publishPasswordRef.current = value;
                        if (publishError) setPublishError(null);
                    }}
                    onCancel={publishDirect ? undefined : resetPublish}
                    onSubmit={runPublish}
                />
            ) : publishStage === 'result' ? (
                <PublishLabelsReport
                    result={publishResult}
                    onDone={resetPublish}
                />
            ) : (
                <BackupRow
                    label={t('settings.backup.publishLabelsOnChain')}
                    hint={t('settings.backup.encryptThisWalletSLabels')}
                    actionLabel={t('settings.backup.publishNow')}
                    disabled={!activeWallet}
                    // i18n-ignore: internal value, not rendered
                    onClick={() => { setPublishStage('form'); setPublishError(null); }}
                />
            )}
            {!show('restore') ? null : restoreStage === 'form' || restoreStage === 'running' || (restoreDirect && restoreStage === 'idle') ? (
                <RestoreLabelsForm
                    direct={restoreDirect}
                    walletId={activeWallet?.id}
                    busy={restoreStage === 'running'}
                    error={restoreError}
                    askPassword={labelAskPassword}
                    onCancel={restoreDirect ? undefined : resetRestore}
                    onSubmit={runRestore}
                />
            ) : restoreStage === 'result' ? (
                <RestoreLabelsReport
                    result={restoreResult}
                    onDone={resetRestore}
                />
            ) : (
                <BackupRow
                    label={t('settings.backup.checkChainForBackedUp')}
                    hint={t('settings.backup.looksForLabelsAndContacts')}
                    actionLabel={t('settings.backup.check')}
                    disabled={!activeWallet}
                    // i18n-ignore: internal value, not rendered
                    onClick={() => { setRestoreStage('form'); setRestoreError(null); }}
                />
            )}
        </div>
    );
}

/**
 * §19.5.2 auto-sync notice. Shown once per unlock window, after label
 * edits have settled, because the on-chain copy is now behind. It asks
 * rather than publishes: the wallet never keeps the seed around, so
 * only the user (with the password) can complete the write.
 *
 * @param {object} props
 * @param {number} props.changeCount
 * @param {boolean} [props.disabled]
 * @param {() => void} props.onPublish
 * @param {() => void} props.onDismiss
 */
function LabelSyncDueNotice({ changeCount, disabled, onPublish, onDismiss }) {
    return (
        <FormSection
            title={t('settings.backup.labelsChangedSinceTheLast')}
            description={t('settings.backup.labelChangeNotice', { count: changeCount })}
            className={cardStyles.card}
        >
            <div className={styles.actions}>
                <Button variant="secondary" size="sm" icon={<Icon.XIcon />} onClick={onDismiss}>
                    {t('extensionBanner.notNow')}
                </Button>
                <Button
                    variant="success"
                    size="sm"
                    icon={<Icon.UploadIcon />}
                    onClick={onPublish}
                    disabled={disabled}
                >
                    {t('settings.help.backup.publishLabels')}
                </Button>
            </div>
        </FormSection>
    );
}

function BackupRow({ label, hint, actionLabel, icon, disabled, onClick }) {
    return (
        <SettingsActionRow label={label} hint={hint}>
            <Button
                variant="secondary"
                size="sm"
                className={styles.rowAction}
                icon={icon}
                onClick={onClick}
                disabled={disabled}
            >
                {actionLabel}
            </Button>
        </SettingsActionRow>
    );
}

/**
 * Single-password unlock prompt used by the §19.3 seed-phrase reveal
 * flow. Differs from `<PasswordPrompt>` (the backup-export flow) by
 * not asking for confirmation, since the user is entering an EXISTING
 * password rather than picking a new one.
 */
function UnlockPrompt({ label, hint, busy, error, onCancel, onSubmit, direct = false }) {
    const [pw, setPw] = useState('');
    // G130: the reveal button is never disabled for an empty password; the
    // press marks the field and leads the form with the error summary.
    const formErrors = useFormErrors();
    const submit = (event) => {
        event.preventDefault();
        if (busy) return;
        if (!formErrors.validate({ 'backup-reveal-password': pw.length === 0 ? t('locked.enterYourPassword') : null })) return;
        onSubmit(pw);
    };
    return (
        <SettingsInlineForm onCancel={onCancel} cancelDisabled={busy}>
            <Status text={error && error !== INCORRECT_PASSWORD ? error : null} tone="error" />
            <FormPage onSubmit={submit} sectioned={!direct} submitFromAnyField label={label} errors={formErrors}>
                {/* The direct page is a plain Form Standard page: one notice at
                    the top of the form column (G120, U15) holding the warning
                    and the page's note, then the field, then the button. */}
                {direct ? (
                    <Notice tone="danger" role="note" testId="reveal-phrase-note">
                        <p>{t('common.recoveryPhraseWarning')}</p>
                        <p>{t('settings.backup.directPhraseNote')}</p>
                    </Notice>
                ) : null}
                <FormSection title={direct ? undefined : label} description={direct ? undefined : hint}>
                    <Input
                        id="backup-reveal-password"
                        type="password"
                        revealable
                        label={t('send.gated.passwordLabel')}
                        help={t('settings.help.backup.revealPassword')}
                        value={pw}
                        onChange={(e) => setPw(e.target.value)}
                        autoFocus
                        autoComplete="current-password"
                        aria-label={t('send.gated.passwordLabel')}
                        error={error === INCORRECT_PASSWORD ? error : undefined}
                    />
                    <div className={styles.actions}>
                        {onCancel ? (
                            <Button variant="secondary" size="sm" icon={<Icon.XIcon />} onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
                        ) : null}
                        <Button
                            type="submit"
                            variant="success"
                            size={direct ? 'md' : 'sm'}
                            block={direct}
                            icon={<Icon.EyeIcon />}
                            disabled={busy}
                        >
                            {busy ? t('settings.backup.revealing') : t('settings.help.backup.revealPhrase')}
                        </Button>
                    </div>
                </FormSection>
            </FormPage>
        </SettingsInlineForm>
    );
}

/** Cancels a copy gesture on a revealed seed or passphrase. */
function blockSecretCopy(event) {
    event.preventDefault();
}

/**
 * Tap-to-reveal mnemonic display. The seed is rendered with a CSS blur
 * filter when hidden, so the layout is stable but the text isn't
 * legible without an explicit user action. Window-blur privacy
 * (§26 / G069) layers on top via `usePrivacyBlur`.
 *
 * §15.6: a wallet with a stored 25th-word passphrase shows it under the
 * words, behind the same tap-to-reveal blur and the same password gate
 * as the seed itself. There is no separate reveal toggle and no copy
 * control for it, matching the seed row above, because clipboard
 * contents are available to other apps. A wallet without `passphraseEnabled`
 * renders nothing extra; a legacy wallet that has not captured its
 * passphrase yet (`passphraseEnabled` true, nothing stored) gets one
 * line saying so instead of a blank row.
 */
function RevealedMnemonic({
    mnemonic,
    hidden,
    walletName,
    passphraseEnabled,
    passphrase,
    onToggle,
    onPrint,
    onDone,
}) {
    return (
        <FormSection
            title={t('settings.backup.yourRecoveryPhrase')}
            description={t('settings.backup.writeItOnPaperOr', {
                warning: t('common.recoveryPhraseWarning'),
            })}
            className={`${cardStyles.card} ${styles.recoverySheet}`}
        >
            <div className={styles.sheetMeta} data-xc-recovery-sheet>{t('settings.backup.wallet')} {walletName}</div>
            {/* The words and the passphrase refuse a copy: the only way out of
                this sheet is paper or the print path. data-secret marks both
                for every screenshot mask. */}
            <Button
                variant="secondary"
                block
                icon={null}
                data-secret=""
                onCopy={blockSecretCopy}
                onClick={onToggle}
                aria-label={hidden ? t('settings.backup.revealRecoveryPhrase') : t('settings.backup.hideRecoveryPhrase')}
                className={styles.secret}
                style={{
                    background: 'var(--xc-bg)',
                    border: '1px solid var(--xc-border)',
                    borderRadius: 'var(--xc-radius-md)',
                    padding: 'var(--xc-space-3)',
                    fontFamily: 'var(--xc-font-mono)',
                    fontSize: 'var(--xc-text-sm)',
                    color: 'var(--xc-text)',
                    textAlign: 'left',
                    cursor: 'pointer',
                    filter: hidden ? 'blur(8px)' : 'none',
                    transition: 'filter 200ms',
                    minHeight: 60,
                    wordBreak: 'break-word',
                    whiteSpace: 'pre-wrap',
                    WebkitUserSelect: 'none',
                    userSelect: 'none',
                }}
            >
                {mnemonic || ' '}
            </Button>
            {passphraseEnabled && typeof passphrase === 'string' ? (
                <>
                    <SectionHeader as="h3" title={t('settings.backup.passphrase25thWord')} />
                    <Button
                        variant="secondary"
                        block
                        icon={null}
                        data-secret=""
                        onCopy={blockSecretCopy}
                        onClick={onToggle}
                        aria-label={hidden ? t('settings.backup.revealPassphrase') : t('common.hidePassphrase')}
                        className={styles.secret}
                        style={{
                            background: 'var(--xc-bg)',
                            border: '1px solid var(--xc-border)',
                            borderRadius: 'var(--xc-radius-md)',
                            padding: 'var(--xc-space-3)',
                            fontFamily: 'var(--xc-font-mono)',
                            fontSize: 'var(--xc-text-sm)',
                            color: 'var(--xc-text)',
                            textAlign: 'left',
                            cursor: 'pointer',
                            filter: hidden ? 'blur(8px)' : 'none',
                            transition: 'filter 200ms',
                            minHeight: 60,
                            wordBreak: 'break-word',
                            whiteSpace: 'pre-wrap',
                            WebkitUserSelect: 'none',
                            userSelect: 'none',
                        }}
                    >
                        {passphrase || ' '}
                    </Button>
                </>
            ) : passphraseEnabled ? (
                <div style={ROW_HINT}>
                    {t('settings.backup.thisWalletUsesA25th')}
                </div>
            ) : null}
            <div className={styles.screenOnly} style={{
                color: 'var(--xc-text-muted)',
                fontSize: 'var(--xc-text-xs)',
                textAlign: 'center',
            }}>
                {hidden ? t('settings.backup.tapToReveal') : t('settings.backup.tapToHideAgain')}
            </div>
            <div className={`${styles.screenOnly} ${styles.actions}`}>
                {!hidden ? (
                    <Button variant="secondary" size="sm" icon={<Icon.PrinterIcon />} onClick={onPrint}>
                        {t('settings.backup.printRecoverySheet')}
                    </Button>
                ) : null}
                <Button variant="secondary" size="sm" icon={<Icon.CheckIcon />} onClick={onDone}>
                    {t('common.done')}
                </Button>
            </div>
        </FormSection>
    );
}

/**
 * Dry-run restore form: paste mnemonic and pick passphrase / gap limit,
 * then fire the comparison against the wallet's stored format.
 */
function DryRunForm({ busy, error, walletFormat, onCancel, onSubmit, direct = false }) {
    // The form takes a whole recovery phrase in clear text, so it is
    // mnemonic entry under the screenGuard policy: no screenshot, no
    // recents thumbnail, for as long as the field is on screen.
    useProtectedScreen();
    const [mn, setMn] = useState('');
    const isFreeWallet = isFreeWalletFormat(walletFormat);
    const isKnownFormat = walletFormat === 'bip39' || isFreeWallet;
    const [passphrase, setPassphrase] = useState('');
    const [gapLimit, setGapLimit] = useState('10');

    const gapLimitNumber = Number(gapLimit);
    const gapLimitValid = /^\d+$/.test(gapLimit)
        && gapLimitNumber >= 1
        && gapLimitNumber <= 100;
    // G130: Run Test is never disabled for missing input; the press marks
    // each problem field and leads the form with the error summary.
    const formErrors = useFormErrors();
    const submit = (event) => {
        event.preventDefault();
        if (busy) return;
        if (!formErrors.validate({
            'backup-test-phrase': mn.trim().length === 0 ? t('settings.backup.enterThePhraseToTest') : null,
            'backup-test-gap': gapLimitValid ? null : t('settings.backup.addressesToCheckMustBe'),
        })) return;
        onSubmit({
            mnemonic: mn.trim(),
            bip39Passphrase: isFreeWallet ? '' : passphrase,
            gapLimit: gapLimitNumber,
        });
    };

    return (
        <SettingsInlineForm onCancel={onCancel} cancelDisabled={busy}>
            <Status text={error} tone="error" />
            <FormPage onSubmit={submit} sectioned={!direct} label={t('settings.backup.testBackup')} errors={formErrors}>
                {/* The page is titled Test backup; its note is the info notice at
                    the top of the form column (G120, U15). */}
                {direct ? (
                    <Notice tone="info" role="note" testId="test-backup-note">
                        {t('settings.backup.enterTheRecoveryPhraseFrom', { countState: gapLimitValid ? 'number' : 'selected', value: gapLimitNumber })}
                    </Notice>
                ) : null}
                <FormSection
                    title={direct ? undefined : t('settings.backup.testBackup')}
                    description={direct ? undefined : t('settings.backup.enterTheRecoveryPhraseFrom', { countState: gapLimitValid ? 'number' : 'selected', value: gapLimitNumber })}
                >
                    <Textarea
                        id="backup-test-phrase"
                        label={t('settings.backup.recoveryPhraseToTest')}
                        help={t('settings.help.backup.testPhrase')}
                        autoFocus
                        value={mn}
                        onChange={(e) => setMn(e.target.value)}
                        placeholder={t('settings.backup.recoveryPhraseWordsSeparatedBy')}
                        rows={3}
                        autoComplete="off"
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-label={t('settings.backup.recoveryPhraseToTest')}
                        className={styles.mnemonicInput}
                    />
                    <div className={styles.fieldRow}>
                        {isKnownFormat ? (
                            <div className={styles.readOnlyFormat}>
                                <span>
                                    {t('settings.backup.format')}{' '}
                                    <InfoTip
                                        aria={t('ui.field.about', { label: t('settings.backup.format') })}
                                        label={t('settings.help.backup.testFormat')}
                                    />
                                </span>
                                <strong>{walletFormat === 'freewallet-bip39'
                                    ? t('walletPicker.freewallet')
                                    : t(isFreeWallet
                                        ? 'settings.backup.counterwalletLegacy'
                                        : 'settings.backup.standardBip39')}</strong>
                            </div>
                        ) : null}
                        <Input
                                id="backup-test-gap"
                                label={t('settings.backup.addressesToCheck2')}
                                help={t('settings.help.backup.testGap')}
                                type="number"
                                inputMode="numeric"
                                enterKeyHint="go"
                                autoComplete="off"
                                min={1}
                                max={100}
                                step={1}
                                value={gapLimit}
                                onChange={(e) => setGapLimit(e.target.value)}
                                onWheel={blurNumberInputOnWheel}
                                aria-label={t('settings.backup.addressesToCheck2')}
                                className={styles.gapLimitInput}
                            />
                    </div>
                    {!isFreeWallet ? (
                        <Input
                            type="password"
                            revealable
                            label={t('importWallet.passphrase.label')}
                            optional
                            help={t('settings.help.backup.testPassphrase')}
                            value={passphrase}
                            onChange={(e) => setPassphrase(e.target.value)}
                            autoComplete="off"
                            aria-label={t('importWallet.passphrase.label')}
                        />
                    ) : null}
                    {!gapLimitValid ? (
                        <Status text={t('settings.backup.addressesToCheckMustBe')} tone="error" />
                    ) : null}
                    <div className={styles.actions}>
                        {onCancel ? (
                            <Button variant="secondary" size="sm" icon={<Icon.XIcon />} onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
                        ) : null}
                        <Button
                            type="submit"
                            variant="success"
                            size={direct ? 'md' : 'sm'}
                            block={direct}
                            icon={<Icon.VerifyIcon />}
                            disabled={busy}
                        >
                            {busy ? t('settings.backup.testing') : t('settings.backup.runTest')}
                        </Button>
                    </div>
                </FormSection>
            </FormPage>
        </SettingsInlineForm>
    );
}

/**
 * Dry-run comparison report. Shows the overall match flag and a
 * per-chain breakdown with every divergent or missing address.
 */
function DryRunReport({ result, onDone }) {
    const overall = result?.overallMatch === true;
    const perChain = Array.isArray(result?.perChain) ? result.perChain : [];
    const title = overall
        ? t(
            'screen.BackupSection.backupMatchesEveryNetwork',
            {},
            '✓ Backup matches this wallet on every active network.',
        )
        : t(
            'screen.BackupSection.backupDoesNotMatchEveryNetwork',
            {},
            "✗ Backup doesn't match this wallet on at least one network.",
        );
    return (
        <FormSection title={title} className={cardStyles.card}>
            {perChain.length > 0 ? (
                <div className={styles.reportList}>
                    {perChain.map((c) => (
                    <DryRunChainReport key={`${c.chainId}-${c.addressType}`} chain={c} />
                    ))}
                </div>
            ) : (
                <EmptyState
                    title={t('settings.backup.noChainComparisons')}
                    body={t('settings.backup.chainComparisonResultsAppearHere')}
                    titleAs="h3"
                />
            )}
            <div className={styles.actions}>
                <Button variant="secondary" size="sm" icon={<Icon.CheckIcon />} onClick={onDone}>{t('common.done')}</Button>
            </div>
        </FormSection>
    );
}

const chainRegistry = registryLib.defaultRegistry();

function chainDisplayName(chainId) {
    if (!chainId) return '';
    return chainRegistry.get(chainId)?.displayName
        || String(chainId).replace(/-(?:mainnet|testnet|regtest)$/i, '');
}

function DryRunChainReport({ chain }) {
    const descriptor = chain.chainId ? chainRegistry.get(chain.chainId) : null;
    const typeLabel = ADDRESS_TYPE_LABEL[chain.addressType] || chain.addressType;
    const derivedByIndex = new Map(
        (Array.isArray(chain.derived) ? chain.derived : []).map((item) => [item.index, item]),
    );
    // List every address that differs in plain words, both addresses in full
    // so the user can reconcile them; the derivation path goes to the details.
    const differences = (Array.isArray(chain.comparisons) ? chain.comparisons : [])
        .filter((comparison) => comparison.match !== true)
        .map((comparison) => {
            const derived = derivedByIndex.get(comparison.index);
            const label = t(
                'screen.BackupSection.addressNumber',
                { number: comparison.index + 1 },
                'Address #{number}',
            );
            const address = comparison.derived || derived?.address || t(
                'components.balanceChanges.unknown',
                {},
                'unknown',
            );
            const text = comparison.expected === null
                ? t(
                    'screen.BackupSection.addressNotInWallet',
                    { label, address },
                    '{label}: not in your wallet yet; this recovery phrase gives {address}',
                )
                : t(
                    'screen.BackupSection.addressDiffers',
                    { label, expected: comparison.expected, address },
                    '{label}: your wallet has {expected}, but this recovery phrase gives {address}',
                );
            return {
                key: `${comparison.index}-${comparison.expected || 'new'}`,
                text,
                detail: {
                    subject: label,
                    message: derived?.path || t(
                        'screen.BackupSection.indexNumber',
                        { index: comparison.index },
                        'index {index}',
                    ),
                },
            };
        });
    return (
        <div style={{ fontSize: 'var(--xc-text-sm)', color: 'var(--xc-text)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 'var(--xc-space-2)' }}>
                <span>
                    {descriptor
                        ? <ChainBadge descriptor={descriptor} size="sm" showNetworkKind={false} />
                        : chainDisplayName(chain.chainId)}{' '}
                    <span style={{ color: 'var(--xc-text-muted)' }} title={chain.addressType}>{typeLabel}</span>
                </span>
                <span style={{ fontFamily: 'var(--xc-font-mono)' }}>
                    <span style={{ color: 'var(--xc-accent-text)' }}>{chain.matchedCount} ✓</span>
                    {chain.divergentCount > 0
                        ? <span style={{ color: 'var(--xc-danger-fg)' }}> · {chain.divergentCount} ✗</span>
                        : null}
                    {chain.missingCount > 0
                        ? <span style={{ color: 'var(--xc-text-muted)' }}> · {chain.missingCount} {t('settings.backup.new')}</span>
                        : null}
                </span>
            </div>
            {differences.length > 0 ? (
                /* A semantic result list has no dedicated style guide equivalent. */
                <ul style={{ marginBlock: 4, paddingInlineStart: 'var(--xc-space-5)' }}>
                    {differences.map((difference) => (
                        <li key={difference.key} style={{ fontFamily: 'var(--xc-font-mono)', overflowWrap: 'anywhere' }}>
                            {difference.text}
                        </li>
                    ))}
                </ul>
            ) : null}
            <DiagnosticDetails
                summary={t('pending.detail.technicalDetails')}
                items={differences.map((difference) => difference.detail)}
            />
        </div>
    );
}

function PasswordPrompt({ label, hint, busy, operationTime, error, onCancel, onSubmit, direct = false }) {
    const [pw1, setPw1] = useState('');
    const [pw2, setPw2] = useState('');
    const passwordStrongEnough = pw1.length >= flowsLib.MIN_BACKUP_PASSWORD_LENGTH;
    const mismatch = pw2.length > 0 && pw1 !== pw2;
    // G130: Export Backup is never disabled for missing input; the press marks
    // each problem field and leads the form with the error summary.
    const formErrors = useFormErrors();
    const submit = (event) => {
        event.preventDefault();
        if (busy) return;
        const tooShort = t('settings.backup.backupPasswordMustBeAt', { MIN_BACKUP_PASSWORD_LENGTH: flowsLib.MIN_BACKUP_PASSWORD_LENGTH });
        if (!formErrors.validate({
            'backup-export-password': pw1.length === 0
                ? t('settings.backup.chooseABackupPassword')
                : (passwordStrongEnough ? null : tooShort),
            'backup-export-confirm': pw2.length === 0
                ? t('settings.backup.confirmTheBackupPassword')
                : (pw1 === pw2 ? null : t('settings.backup.backupPasswordsDoNotMatch')),
        })) return;
        onSubmit(pw1);
    };
    const Wrap = direct ? DirectWrap : SettingsInlineForm;
    return (
        <Wrap onCancel={onCancel} cancelDisabled={busy}>
            <Status text={error} tone="error" />
            <FormPage onSubmit={submit} sectioned={!direct} label={t('settings.backup.exportEncryptedBackup')} errors={formErrors}>
                {/* The direct page's explanation is the first block of the form: a
                    shared info notice, bare on a phone and inside the one form card
                    on wide widths, so the note, fields and button share one width. */}
                {direct ? (
                    <StatusMessage variant="info" testId="export-backup-note">
                        {t('settings.backup.directExportNote')}
                    </StatusMessage>
                ) : null}
                <FormSection
                    title={direct ? undefined : t('settings.backup.exportEncryptedBackup')}
                    description={direct ? undefined : hint}
                >
                    <Input
                        id="backup-export-password"
                        label={label}
                        help={t('settings.help.backup.exportPassword')}
                        type="password"
                        revealable
                        placeholder={t('settings.backup.backupPassword')}
                        value={pw1}
                        onChange={(e) => setPw1(e.target.value)}
                        autoFocus
                        autoComplete="new-password"
                        aria-label={t('settings.backup.backupPassword')}
                        disabled={busy}
                        error={pw1.length > 0 && !passwordStrongEnough
                            ? t('settings.backup.backupPasswordMustBeAt', { MIN_BACKUP_PASSWORD_LENGTH: flowsLib.MIN_BACKUP_PASSWORD_LENGTH })
                            : undefined}
                        errorKey={pw1}
                    />
                    <Input
                        id="backup-export-confirm"
                        type="password"
                        revealable
                        label={t('settings.backup.confirmBackupPassword')}
                        help={t('settings.help.backup.exportConfirm')}
                        value={pw2}
                        onChange={(e) => setPw2(e.target.value)}
                        autoComplete="new-password"
                        aria-label={t('settings.backup.confirmBackupPassword')}
                        disabled={busy}
                        error={mismatch ? t('settings.backup.backupPasswordsDoNotMatch') : undefined}
                        errorKey={pw2}
                    />
                    {operationTime?.showElapsed ? (
                        <Status text={t('settings.backup.encryptingForSeconds', { elapsedSeconds: operationTime.elapsedSeconds })} />
                    ) : null}
                    {operationTime?.timedOut ? (
                        <Status
                            text={t('settings.backup.encryptionIsTakingLongerThan')}
                            tone="error"
                        />
                    ) : null}
                    <div className={styles.actions}>
                        {direct ? null : (
                            <Button variant="secondary" size="sm" icon={<Icon.XIcon />} onClick={onCancel}>{t('common.cancel')}</Button>
                        )}
                        <Button
                            type="submit"
                            variant="success"
                            size={direct ? 'md' : 'sm'}
                            block={direct}
                            icon={<Icon.DownloadIcon />}
                            disabled={busy}
                        >
                            {busy ? t('settings.backup.exporting') : t('settings.help.backup.exportBackup')}
                        </Button>
                    </div>
                </FormSection>
            </FormPage>
        </Wrap>
    );
}

/** Bare wrapper for the direct export page: no inline-form card or Cancel row. */
function DirectWrap({ children }) {
    return <div style={STACK}>{children}</div>;
}

function BackupExportResult({ result, onDone }) {
    const [location, setLocation] = useState('');
    const [pointer, setPointer] = useState('');
    const [pointerError, setPointerError] = useState(/** @type {string | null} */ (null));

    const createPointer = () => {
        setPointer('');
        setPointerError(null);
        let url;
        try {
            url = new URL(location.trim());
        } catch {
            setPointerError(t(
                'screen.BackupSection.enterFullHttpsAddress',
                {},
                'Enter the full HTTPS address where the encrypted backup file is stored.',
            ));
            return;
        }
        // Require an encrypted transport because another device fetches the backup from this exact address.
        if (url.protocol !== 'https:') {
            setPointerError(t(
                'screen.BackupSection.backupLocationMustUseHttps',
                {},
                'The backup location must use HTTPS.',
            ));
            return;
        }
        setPointer(uriLib.buildBackupPointer({
            location: url.toString(),
            name: result.walletName,
        }));
    };

    return (
        <FormSection title={t('settings.backup.backupFileSaved')} className={cardStyles.card}>
            <Status text={result.fileName} />
            <div style={ROW_HINT}>
                {result.route === 'download'
                    ? t('settings.backup.yourBrowserSentThisFile')
                    : t('settings.backup.theFileIsWhereYouChose')}
            </div>
            <SectionHeader
                as="h3"
                title={t('settings.backup.optionalBackupPointerQr')}
                description={t('settings.backup.afterUploadingTheEncryptedFile')}
            />
            <Input
                type="url"
                label={t('settings.help.backup.pointerAddressLabel')}
                optional
                help={t('settings.help.backup.pointerAddress')}
                placeholder={t('settings.backup.httpsExampleComMyBackup')}
                value={location}
                onChange={(e) => { setLocation(e.target.value); setPointer(''); setPointerError(null); }}
                aria-label={t('settings.backup.backupFileHttpsAddress')}
                autoComplete="off"
            />
            {pointerError ? <Status text={pointerError} tone="error" /> : null}
            {pointer ? (
                <div style={{ display: 'grid', justifyItems: 'center', gap: 'var(--xc-space-2)' }}>
                    <KeyQR value={pointer} alt={t('settings.backup.backupPointerQr')} />
                    <code style={{ overflowWrap: 'anywhere', color: 'var(--xc-text-muted)' }}>{pointer}</code>
                </div>
            ) : null}
            <div className={styles.actions}>
                <Button variant="success" size="sm" icon={<Icon.PlusIcon />} onClick={createPointer}>{t('settings.backup.createPointerQr')}</Button>
                <Button variant="secondary" size="sm" icon={<Icon.CheckIcon />} onClick={onDone}>{t('common.done')}</Button>
            </div>
        </FormSection>
    );
}

/**
 * A download reports nothing back, so the backup is not done until the user
 * says the file arrived: the reminder stays until then.
 */
function BackupDownloadConfirm({ fileName, onConfirm, onCancel }) {
    return (
        <FormSection title={t('settings.backup.confirmTheBackupFile')} className={cardStyles.card}>
            <Status text={fileName} />
            <div style={ROW_HINT}>{t('settings.backup.checkThatTheFileIsInYourDownloads')}</div>
            <div className={styles.actions}>
                <Button variant="secondary" size="sm" icon={<Icon.XIcon />} onClick={onCancel}>{t('common.cancel')}</Button>
                <Button variant="success" size="sm" icon={<Icon.CheckIcon />} onClick={onConfirm}>{t('settings.backup.iSavedTheFile')}</Button>
            </div>
        </FormSection>
    );
}

function printRecoverySheet() {
    document.body.classList.add('xc-print-recovery-sheet');
    try {
        window.print();
    } finally {
        document.body.classList.remove('xc-print-recovery-sheet');
    }
}

/**
 * Check the export reply is a backup envelope and name its file.
 *
 * @param {string} fallbackWalletName
 * @param {unknown} fileContent
 * @returns {{ fileName: string, walletName: string }}
 */
function describeBackup(fallbackWalletName, fileContent) {
    if (typeof fileContent !== 'string') {
        throw new Error(t(
            'screen.BackupSection.backupExportReturnedNoContents',
            {},
            'Backup export returned no file contents.',
        ));
    }
    let envelope;
    try {
        envelope = cryptoLib.parseBackupEnvelope(fileContent);
    } catch {
        throw new Error(t(
            'screen.BackupSection.backupExportReturnedInvalidFile',
            {},
            'Backup export returned an invalid file.',
        ));
    }
    const walletName = typeof envelope.walletName === 'string' && envelope.walletName.length > 0
        ? envelope.walletName
        : fallbackWalletName;
    return {
        fileName: backupFileName(walletName, envelope.createdAt),
        walletName: String(walletName || t(
            'components.tileLook.nounWallet',
            {},
            'wallet',
        )),
    };
}

/**
 * §19.5.2 publish-labels form. Pulls the wallet's address-bearing
 * chains from `messaging.getAddressesByChain` so the picker only
 * surfaces chains where the FILE action can actually be broadcast,
 * then takes the wallet password and prepares the encrypted FILE payload.
 */
// `askPassword` false: the session's pooled signer opens the seed, so the
// form draws no password field (operator preference 2026-11-14).
function PublishLabelsForm({ walletId, busy, error, password, onPasswordChange, onCancel, onSubmit, direct = false, pendingChanges = 0, askPassword = true }) {
    const { messaging } = useMessaging();
    const [chains, setChains] = useState(/** @type {string[] | null} */ (null));
    const [chainId, setChainId] = useState(/** @type {string} */ (''));
    const [chainsError, setChainsError] = useState(/** @type {string | null} */ (null));

    useEffect(() => {
        let cancelled = false;
        if (!walletId || typeof messaging?.getAddressesByChain !== 'function') {
            setChains([]);
            return () => { cancelled = true; };
        }
        messaging.getAddressesByChain(walletId)
            .then((byChain) => {
                if (cancelled) return;
                const ids = Object.keys(byChain || {})
                    .filter((cid) => Array.isArray(byChain[cid]) && byChain[cid].length > 0);
                setChains(ids);
                if (ids.length > 0) setChainId(ids[0]);
            })
            .catch((err) => {
                if (cancelled) return;
                setChains([]);
                setChainsError(userFacingMessage(
                    err,
                    t('screen.BackupSection.failedToLoadNetworks', {}, 'Failed to load networks.'),
                ));
            });
        return () => { cancelled = true; };
    }, [walletId, messaging]);

    const loadingChains = chains === null;
    const canSubmit = !busy && !loadingChains;

    const form = (
            <FormSection
                title={direct ? undefined : t('settings.backup.publishLabelsOnChain')}
                description={direct ? undefined : t('settings.backup.theLabelsContactsAreEncrypted')}
                className={direct ? undefined : cardStyles.card}
            >
                {chains === null ? (
                    <div style={ROW_HINT}>{t('settings.backup.loadingChains')}</div>
                ) : chains.length === 0 ? (
                    <EmptyState
                        title={t('settings.backup.noChainsWithAddresses')}
                        body={chainsError || t('settings.backup.noChainsHaveAddressesOn')}
                        titleAs="h3"
                        role={chainsError ? 'alert' : 'status'}
                    />
                ) : (
                    // The standard Network field and its full-screen list
                    // (operator ruling 2026-11-13).
                    <NetworkField
                        label={t('send.fields.chain')}
                        help={t('settings.help.backup.publishChain')}
                        value={chainId}
                        onChange={setChainId}
                        chainIds={chains}
                        chainRegistry={chainRegistry}
                    />
                )}
                {askPassword ? (
                    <Input
                        type="password"
                        revealable
                        label={t('send.gated.passwordLabel')}
                        help={t('settings.help.backup.publishPassword')}
                        placeholder={t('send.gated.passwordLabel')}
                        value={password}
                        onChange={(e) => onPasswordChange(e.target.value)}
                        autoFocus
                        autoComplete="current-password"
                        aria-label={t('send.gated.passwordLabel')}
                        error={error === INCORRECT_PASSWORD ? error : undefined}
                    />
                ) : null}
                <div className={styles.actions}>
                    {onCancel ? (
                        <Button variant="secondary" size="sm" icon={<Icon.XIcon />} onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
                    ) : null}
                    <Button
                        variant="success"
                        size={direct ? 'md' : 'sm'}
                        block={direct}
                        icon={<Icon.UploadIcon />}
                        onClick={() => onSubmit({ chainId, password })}
                        disabled={!canSubmit}
                    >
                        {busy ? t('settings.backup.publishing') : loadingChains ? t('settings.backup.loadingChainsBusy') : t('settings.help.backup.publishLabels')}
                    </Button>
                </div>
            </FormSection>
    );

    return (
        <SettingsInlineForm onCancel={onCancel} cancelDisabled={busy}>
            <Status text={error && error !== INCORRECT_PASSWORD ? error : null} tone="error" />
            {direct ? (
                // The direct page is a plain Form Standard page: its notes are one
                // info notice at the top of the form column (G120, U15), then the
                // fields, then the button. A div form keeps the button the only
                // way to publish, as before (no Enter submit).
                <FormPage as="div" label={t('settings.backup.publishLabelsOnChain')}>
                    <Notice tone="info" role="note" testId="publish-labels-note">
                        {pendingChanges > 0 ? <p>{t('settings.backup.labelChangeNotice', { count: pendingChanges })}</p> : null}
                        <p>{t('settings.backup.theLabelsContactsAreEncrypted')}</p>
                    </Notice>
                    {form}
                </FormPage>
            ) : form}
        </SettingsInlineForm>
    );
}

/**
 * §19.5.2 publish-labels result panel: shows the broadcast txid + the
 * payload metadata (chain, encrypted size, discovery name). The user
 * can copy the txid; "Done" resets the section back to the idle row.
 */
function PublishLabelsReport({ result, onDone }) {
    const txid = result?.txid || '';
    // Say "published" only for a broadcast that returned a txid; a transient
    // failure resolves queued, with the signed bytes in the broadcast queue.
    if (!txid) {
        return (
            <div data-testid="publish-labels-queued">
                <FormSection title={t('settings.backup.labelsSignedNotBroadcastYet')} className={cardStyles.card}>
                    <div style={ROW_HINT}>
                        {result?.queued
                            ? t('settings.backup.theLabelTransactionIsWaiting')
                            : t('settings.backup.noTransactionIdCameBack')}
                    </div>
                    <div className={styles.actions}>
                        <Button variant="secondary" size="sm" icon={<Icon.CheckIcon />} onClick={onDone}>{t('common.done')}</Button>
                    </div>
                </FormSection>
            </div>
        );
    }
    return (
        <FormSection title={t('settings.backup.labelsPublished')} className={cardStyles.card}>
            <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px var(--xc-space-3)', margin: 0 }}>
                <dt style={ROW_HINT}>{t('send.txid')}</dt>
                <dd style={{ margin: 0, fontFamily: 'var(--xc-font-mono)', fontSize: 'var(--xc-text-xs)', wordBreak: 'break-all' }}>{txid}</dd>
                <dt style={ROW_HINT}>{t('send.fields.chain')}</dt>
                <dd style={{ margin: 0, fontSize: 'var(--xc-text-sm)' }}>
                    {chainDisplayName(result?.chainId) || '-'}
                </dd>
                <dt style={ROW_HINT}>{t('settings.backup.encryptedSize')}</dt>
                <dd style={{ margin: 0, fontSize: 'var(--xc-text-sm)' }}>{result?.sizeBytes ?? 0} {t('settings.backup.bytes')}</dd>
                <dt style={ROW_HINT}>{t('settings.backup.discoveryName')}</dt>
                <dd style={{ margin: 0, fontFamily: 'var(--xc-font-mono)', fontSize: 'var(--xc-text-xs)', wordBreak: 'break-all' }}>{result?.discoveryName || '-'}</dd>
            </dl>
            <div className={styles.actions}>
                <CopyButton value={txid} label={t('common.copyTransactionId')} />
                <Button variant="secondary" size="sm" icon={<Icon.CheckIcon />} onClick={onDone}>{t('common.done')}</Button>
            </div>
        </FormSection>
    );
}

/**
 * §19.5.2 restore, on-demand half. Same chain picker as
 * `PublishLabelsForm` (only chains this wallet already has an address
 * on can carry a FILE the wallet itself would have published), because
 * a chain with nothing to publish from also never held a label-sync
 * publish to find.
 */
// `askPassword` false: the session's pooled signer opens the seed, so the
// form draws no password field (operator preference 2026-11-14).
function RestoreLabelsForm({ walletId, busy, error, onCancel, onSubmit, direct = false, askPassword = true }) {
    const { messaging } = useMessaging();
    const [chains, setChains] = useState(/** @type {string[] | null} */ (null));
    const [chainId, setChainId] = useState(/** @type {string} */ (''));
    const [chainsError, setChainsError] = useState(/** @type {string | null} */ (null));
    const [password, setPassword] = useState('');

    useEffect(() => {
        let cancelled = false;
        if (!walletId || typeof messaging?.getAddressesByChain !== 'function') {
            setChains([]);
            return () => { cancelled = true; };
        }
        messaging.getAddressesByChain(walletId)
            .then((byChain) => {
                if (cancelled) return;
                const ids = Object.keys(byChain || {})
                    .filter((cid) => Array.isArray(byChain[cid]) && byChain[cid].length > 0);
                setChains(ids);
                if (ids.length > 0) setChainId(ids[0]);
            })
            .catch((err) => {
                if (cancelled) return;
                setChains([]);
                setChainsError(userFacingMessage(
                    err,
                    t('screen.BackupSection.failedToLoadNetworks', {}, 'Failed to load networks.'),
                ));
            });
        return () => { cancelled = true; };
    }, [walletId, messaging]);

    // G130: Check for Contacts is never disabled for missing input; the press
    // names what is missing at the top of the form and on the field.
    const formErrors = useFormErrors();
    const check = () => {
        if (busy) return;
        if (!formErrors.validate({
            'form:restore-chain': chainId ? null : t('settings.backup.chooseANetwork'),
            'backup-restore-password': askPassword && password.length === 0 ? t('locked.enterYourPassword') : null,
        })) return;
        onSubmit({ chainId, password });
    };

    const form = (
            <FormSection
                title={direct ? undefined : t('settings.backup.checkChainForBackedUp')}
                description={direct ? undefined : t('settings.backup.decryptsTheLabelsContactsFile')}
                className={direct ? undefined : cardStyles.card}
            >
                {chains === null ? (
                    <div style={ROW_HINT}>{t('settings.backup.loadingChains')}</div>
                ) : chains.length === 0 ? (
                    <EmptyState
                        title={t('settings.backup.noChainsWithAddresses')}
                        body={chainsError || t('settings.backup.noChainsHaveAddressesOn')}
                        titleAs="h3"
                        role={chainsError ? 'alert' : 'status'}
                    />
                ) : (
                    // The standard Network field and its full-screen list
                    // (operator ruling 2026-11-13).
                    <NetworkField
                        label={t('send.fields.chain')}
                        help={t('settings.help.backup.restoreChain')}
                        value={chainId}
                        onChange={setChainId}
                        chainIds={chains}
                        chainRegistry={chainRegistry}
                    />
                )}
                {askPassword ? (
                    <Input
                        id="backup-restore-password"
                        type="password"
                        revealable
                        label={t('send.gated.passwordLabel')}
                        help={t('settings.help.backup.restorePassword')}
                        placeholder={t('send.gated.passwordLabel')}
                        value={password}
                        onChange={(e) => { setPassword(e.target.value); formErrors.clear('backup-restore-password'); }}
                        autoFocus
                        autoComplete="current-password"
                        aria-label={t('send.gated.passwordLabel')}
                        error={error === INCORRECT_PASSWORD ? error : formErrors.errorFor('backup-restore-password')}
                        errorKey={formErrors.attempt}
                    />
                ) : null}
                <div className={styles.actions}>
                    {onCancel ? (
                        <Button variant="secondary" size="sm" icon={<Icon.XIcon />} onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
                    ) : null}
                    <Button
                        variant="success"
                        size={direct ? 'md' : 'sm'}
                        block={direct}
                        icon={<Icon.SearchIcon />}
                        onClick={check}
                        disabled={busy}
                    >
                        {busy ? t('settings.backup.checking') : t('settings.help.backup.checkForContacts')}
                    </Button>
                </div>
            </FormSection>
    );

    return (
        <SettingsInlineForm onCancel={onCancel} cancelDisabled={busy}>
            <Status text={error && error !== INCORRECT_PASSWORD ? error : null} tone="error" />
            {direct ? (
                // The page carries the short title Restore Contacts (G01); the
                // notice at the top of the form column (G120, U15) says in full
                // what it does, then the Network field, then the button. A div
                // form keeps the button the only way to check, as before.
                <FormPage as="div" label={t('settings.backup.restoreContactsTitle')} errors={formErrors}>
                    <Notice
                        tone="info"
                        role="note"
                        testId="restore-contacts-note"
                        title={t('settings.backup.checkChainForBackedUp')}
                    >
                        {t('settings.backup.decryptsTheLabelsContactsFile')}
                    </Notice>
                    {form}
                </FormPage>
            ) : (
                <>
                    <FormErrorSummary form={formErrors} />
                    {form}
                </>
            )}
        </SettingsInlineForm>
    );
}

/**
 * Turn a `wallet.restoreLabels` result into the one line the user reads.
 * The three outcomes worth telling apart are
 * "found and merged something", "authenticated nothing under this seed
 * on this chain", and "the search itself failed" (an unreachable
 * explorer, collected per-chain in `errors` rather than thrown, per
 * `restoreLabelSyncAfterImport`'s best-effort contract).
 *
 * @param {any} result
 * @returns {string}
 */
function restoreLabelsMessage(result) {
    if (!result) return '';
    if (result.skipped === 'wif-only') {
        return t(
            'screen.BackupSection.noSeedForOnChainBackups',
            {},
            'This wallet was imported from a private key only. There is no seed to check on-chain backups with.',
        );
    }
    if (result.skipped === 'passphrase-required') {
        return t('settings.backup.restorePassphraseRequired');
    }
    const chainLabel = chainDisplayName(result.chainId || result.requestedChainId)
        || t('send.rbf.thisChain', {}, 'this network');
    if (result.restored === true) {
        const contacts = Number(result.contactsAdded || 0) + Number(result.contactsUpdated || 0);
        const labels = Number(result.addressesUpdated || 0);
        return t('settings.backup.restoredSummary', { contacts, labels });
    }
    const firstError = Array.isArray(result.errors) && result.errors.length > 0 ? result.errors[0] : null;
    if (firstError) return firstError.message;
    return t(
        'screen.BackupSection.noBackedUpLabelsFound',
        { chainLabel },
        'No backed-up labels found on {chainLabel}.',
    );
}

/**
 * §19.5.2 restore report. `applyLabelSyncPayload` runs with the
 * 'preserve' conflict policy here (see `wallet.restoreLabels`), so a
 * "Restored" result only ever added a missing contact/label or filled
 * one in that was blank; it never overwrote something the user typed
 * on this device since the last publish.
 */
function RestoreLabelsReport({ result, onDone }) {
    return (
        <FormSection title={restoreLabelsMessage(result)} className={cardStyles.card}>
            <div className={styles.actions}>
                <Button variant="secondary" size="sm" icon={<Icon.CheckIcon />} onClick={onDone}>{t('common.done')}</Button>
            </div>
        </FormSection>
    );
}
