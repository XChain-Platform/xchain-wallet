// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useProtectedScreen } from '../utils/screenGuard.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import {
    Screen,
    PageHeader,
    FormPage,
    ListPage,
    Button,
    Checkbox,
    Input,
    ChainBadge,
    AddressText,
    Icon,
    StatusMessage,
    Notice,
    useFormErrors,
} from '@xchain-wallet/core/ui';

import { registry as registryLib, crypto as cryptoLib, flows as flowsLib } from '@xchain-wallet/core';
// Every note on these steps is a warning card line, never a loose paragraph:
// body size, start-aligned, with the lines that protect funds as red callouts.
import { WarningCard, WarningLine } from '../components/WarningCard.jsx';
import migrateStyles from './MigrateToBip39.module.css';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { MnemonicGrid } from '../components/MnemonicGrid.jsx';
import styles from './IssueTokenForm.module.css';
import { externalIndexOf } from '../addressSelection.js';
import { pickQuizPositions } from '../utils/pickQuizPositions.js';
import { nextPaint } from '../utils/nextPaint.js';
import { NAME_MAX_LENGTH } from '../../util/display_name.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/g09.js';
import '../../i18n/locales/en/addressList.js';
import '../../i18n/locales/en/balances.js';
import '../../i18n/locales/en/common.js';
import '../../i18n/locales/en/createWallet.js';
import '../../i18n/locales/en/desktopUpdate.js';
import '../../i18n/locales/en/onboarding.js';
import '../../i18n/locales/en/migration.js';
import '../../i18n/locales/en/screens/pinned20.js';
import '../../i18n/locales/en/screens/pinned21.js';
import {
    dismissMigrationSweeps,
    pendingMigrationSweeps,
    readMigrationSweeps,
    recordMigration,
    setMigrationRows,
    subscribeMigrationSweeps,
} from '../../flows/migrationSweeps.js';

const chainRegistry = registryLib.defaultRegistry();
const NAME_FIELD_ID = 'migrate-bip39-name';
const PASSWORD_FIELD_ID = 'migrate-bip39-password';

/**
 * Migrate-to-BIP39 wizard (§40.13).
 *
 * Creates a new BIP39 wallet alongside an existing
 * counterwallet-legacy wallet, then offers a per-chain sweep step:
 * each legacy address row deep-links into the dedicated SweepForm
 * (PC-34) prefilled with the matching new-wallet destination, which
 * also runs the gated-content key gate (unlock keys must be secured
 * in the vault before the sweep; on-chain handoffs are encrypted to
 * the OLD addresses, so post-migration recovery from the new seed
 * alone is impossible).
 *
 * One password opens every wallet on the device, so the first step asks for
 * that one and checks it before any phrase is made: the save refuses any
 * other, and by then the user would hold a phrase that belongs to no wallet.
 *
 * Stage machine: create → backup → verify → submitting → done (with
 * per-chain sweep links). Upgrade opens on its first real step: the why of
 * the upgrade is the warning card at the top of that step, with no intro
 * page and second button in front of it.
 *
 * The done list is kept per legacy wallet (flows/migrationSweeps.js), so the
 * wizard opens straight on it while any row is unswept: Back or Done from a
 * sweep, or a Continue migration entry, lands on the same list with swept
 * rows marked instead of starting another upgrade.
 *
 * @param {object} props
 * @param {string} props.legacyWalletId       source wallet (counterwallet-legacy)
 * @param {() => void} props.onBack
 * @param {(newWalletId: string) => void} [props.onMigrated]  refreshes App.jsx
 * @param {(sweep: { legacyWalletId: string, newWalletId: string, chainId: string, fromAddress: string, toAddress: string }) => void} [props.onSweepChain]
 *        Opens the SweepForm for one chain row (App wires the view + props).
 * @param {boolean} [props.resumeList]  open on the kept list even when every row is swept (the return from a sweep)
 */
export function MigrateToBip39({ legacyWalletId, onBack, onMigrated, onSweepChain, resumeList = false }) {
    // S4: Shows the new recovery phrase during migration.
    // No-op on every shell that installs no screen guard (web, extension,
    // desktop): a browser tab cannot stop a screenshot and must not pretend to.
    useProtectedScreen();

    const { messaging, shell } = useMessaging();
    const variant = screenVariantFor(shell);

    // A kept list reopens the done stage for the wallet pair it names. It
    // holds no phrase, so nothing secret comes back with it.
    const [resumed] = useState(() => (resumeList
        ? readMigrationSweeps(legacyWalletId)
        : pendingMigrationSweeps(legacyWalletId)));
    const [stage, setStage] = useState(
        /** @type {'create' | 'backup' | 'verify' | 'submitting' | 'done'} */ (resumed ? 'done' : 'create'),
    );
    const [name, setName] = useState(() => t('migration.defaultWalletName'));
    const [password, setPassword] = useState('');
    const [checkingPassword, setCheckingPassword] = useState(false);
    const createErrors = useFormErrors();
    const [error, setError] = useState(/** @type {string | null} */ (null));
    const [legacyAddrs, setLegacyAddrs] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    const [legacyAddressError, setLegacyAddressError] = useState(false);
    const [newWalletId, setNewWalletId] = useState(/** @type {string | null} */ (resumed?.newWalletId || null));
    const [sweeps, setSweeps] = useState(() => readMigrationSweeps(legacyWalletId));
    // The phrase stays in memory until the user proves their written copy and
    // the encrypted wallet is saved. No sweep path exists before that point.
    const [mnemonic, setMnemonic] = useState(/** @type {string | null} */ (null));
    const [wroteItDown, setWroteItDown] = useState(false);
    const backupErrors = useFormErrors();
    const backupConfirmationId = 'migrate-bip39-written-confirmation';
    // Set once the backup step's phrase has been revealed.
    const [phraseShown, setPhraseShown] = useState(false);
    const [quizPositions, setQuizPositions] = useState(/** @type {number[]} */ ([]));
    const [quizAnswers, setQuizAnswers] = useState(/** @type {Record<number, string>} */ ({}));
    const [quizError, setQuizError] = useState(/** @type {string | null} */ (null));
    const [newAddrs, setNewAddrs] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    const [newAddressError, setNewAddressError] = useState(false);
    const [addressLoadSeq, setAddressLoadSeq] = useState(0);
    // Two submits in one event turn both read stage 'verify'; each would save a
    // separate wallet from the same phrase. The ref closes that gap.
    const savingRef = useRef(false);
    const checkingRef = useRef(false);
    // False once the screen is gone, so a slow password check makes no phrase for it.
    const mountedRef = useRef(true);
    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    // Read the legacy wallet only after the new phrase is verified and its
    // encrypted wallet is saved. Before then every exit path is side-effect free.
    useEffect(() => {
        if (!legacyWalletId || stage !== 'done') return;
        let cancelled = false;
        setLegacyAddrs(null);
        setLegacyAddressError(false);
        messaging.getAddressesByChain(legacyWalletId)
            .then((byChain) => { if (!cancelled) setLegacyAddrs(byChain); })
            .catch(() => { if (!cancelled) setLegacyAddressError(true); });
        return () => { cancelled = true; };
    }, [legacyWalletId, messaging, addressLoadSeq, stage]);

    // Pull new-wallet addresses after creation so we can show the
    // "sweep here" destinations on the done screen.
    useEffect(() => {
        if (!newWalletId) return;
        let cancelled = false;
        setNewAddrs(null);
        setNewAddressError(false);
        messaging.getAddressesByChain(newWalletId)
            .then((byChain) => { if (!cancelled) setNewAddrs(byChain); })
            .catch(() => { if (!cancelled) setNewAddressError(true); });
        return () => { cancelled = true; };
    }, [newWalletId, messaging, addressLoadSeq]);

    const perChainPairs = useMemo(() => {
        /** @type {Array<{ chainId: string, legacy: string[], next: string | null }>} */
        const rows = [];
        const chains = new Set([
            ...Object.keys(legacyAddrs || {}),
            ...Object.keys(newAddrs || {}),
        ]);
        for (const chainId of chains) {
            // A restored Counterwallet phrase holds every used receive address,
            // and tokens sit on whichever one received them, so each receive
            // address and each imported key gets its own sweep. Change
            // addresses hold no tokens of their own, and watch-only addresses
            // hold no key to sign with.
            const legacy = (legacyAddrs?.[chainId] || [])
                .map((a) => ({ a, index: a.source === 'hd' ? externalIndexOf(a.derivationPath) : null }))
                .filter(({ a, index }) => (a.source === 'hd' && index !== null) || a.source === 'imported-wif')
                .sort((x, y) => (x.index ?? Infinity) - (y.index ?? Infinity))
                .map(({ a }) => a.address)
                .filter((address, i, list) => address && list.indexOf(address) === i);
            const next = (newAddrs?.[chainId] || []).find(
                (a) => a.source === 'hd' && externalIndexOf(a.derivationPath) !== null,
            );
            rows.push({
                chainId,
                legacy,
                next: next?.address || null,
            });
        }
        return rows;
    }, [legacyAddrs, newAddrs]);
    const addressLoadFailed = legacyAddressError || newAddressError;
    const addressesReady = !addressLoadFailed && legacyAddrs !== null && newAddrs !== null;

    // Sweeps run on their own screen and mark their row as they broadcast;
    // the list follows those writes.
    useEffect(() => {
        setSweeps(readMigrationSweeps(legacyWalletId));
        return subscribeMigrationSweeps(() => setSweeps(readMigrationSweeps(legacyWalletId)));
    }, [legacyWalletId]);

    // Keep the list the user sees, so it survives leaving this screen.
    useEffect(() => {
        if (!addressesReady || !newWalletId || !legacyWalletId) return;
        setMigrationRows(legacyWalletId, newWalletId, perChainPairs.flatMap((row) => (
            row.legacy.map((fromAddress) => ({ chainId: row.chainId, fromAddress, toAddress: row.next }))
        )));
    }, [addressesReady, perChainPairs, legacyWalletId, newWalletId]);

    // A kept list whose destination wallet is missing from this device has
    // nothing to sweep into, so it goes and the upgrade starts over.
    useEffect(() => {
        if (!resumed || typeof messaging.listWallets !== 'function') return;
        let cancelled = false;
        messaging.listWallets()
            .then((list) => {
                if (cancelled || !Array.isArray(list)) return;
                if (list.some((w) => w?.id === resumed.newWalletId)) return;
                dismissMigrationSweeps(legacyWalletId);
                setNewWalletId(null);
                setStage('create');
            })
            .catch(() => { /* the address load reports its own failure */ });
        return () => { cancelled = true; };
    }, [resumed, messaging, legacyWalletId]);

    const sweptTxids = useMemo(() => {
        const map = new Map();
        if (!sweeps || sweeps.newWalletId !== newWalletId) return map;
        for (const row of sweeps.rows) {
            if (row.swept) map.set(`${row.chainId}\n${row.fromAddress}`, row.txid || '');
        }
        return map;
    }, [sweeps, newWalletId]);
    const unsweptCount = perChainPairs.reduce((total, row) => (
        total + row.legacy.filter((address) => !sweptTxids.has(`${row.chainId}\n${address}`)).length
    ), 0);

    async function handleCreate(event) {
        event.preventDefault();
        if (stage !== 'create' || checkingRef.current) return;
        if (!createErrors.validate({
            [PASSWORD_FIELD_ID]: password ? null : t('createWallet.vaultPasswordRequired'),
        })) return;
        checkingRef.current = true;
        setCheckingPassword(true);
        try {
            await nextPaint();
            if (typeof messaging.verifyVaultPassword !== 'function') {
                throw new Error(t(
                    'screen.pinned21.migrate.secondWalletUnsupported',
                    undefined,
                    "Adding a second wallet isn't supported in this version of the app.",
                ));
            }
            await messaging.verifyVaultPassword({ password });
        } catch (err) {
            if (err?.name === 'InvalidPasswordError') {
                createErrors.validate({
                    [PASSWORD_FIELD_ID]: t('screen.pinned20.incorrectPassword', undefined, 'Incorrect password.'),
                });
            } else {
                createErrors.fail(userFacingMessage(err,
                    t('screen.MigrateToBip39.couldNotCheckPassword', {}, "Couldn't check your password. Try again.")));
            }
            return;
        } finally {
            checkingRef.current = false;
            setCheckingPassword(false);
        }
        if (!mountedRef.current) return;
        // The save uses the password that was checked, whatever was typed meanwhile.
        setPassword(password);
        setError(null);
        setMnemonic(cryptoLib.generateBip39Mnemonic(128));
        setWroteItDown(false);
        setQuizPositions([]);
        setQuizAnswers({});
        setQuizError(null);
        backupErrors.reset();
        setStage('backup');
    }

    function handleStartVerify() {
        if (!backupErrors.validate({
            [backupConfirmationId]: wroteItDown
                ? null
                : t('screen.MigrateToBip39.confirmPhraseWritten', {}, 'Confirm that you wrote down the recovery phrase.'),
        })) return;
        if (!mnemonic) return;
        const positions = pickQuizPositions(mnemonic.trim().split(/\s+/).length);
        setQuizPositions(positions);
        setQuizAnswers(Object.fromEntries(positions.map((position) => [position, ''])));
        setQuizError(null);
        setError(null);
        setStage('verify');
    }

    async function handleSubmitVerify(event) {
        event.preventDefault();
        if (!mnemonic || stage === 'submitting' || savingRef.current) return;
        const words = mnemonic.trim().split(/\s+/);
        for (const position of quizPositions) {
            const answer = (quizAnswers[position] || '').trim().toLowerCase();
            if (!answer) {
                setQuizError(t('screen.MigrateToBip39.fillEveryWord', {}, 'Fill in every requested word.'));
                return;
            }
            if (answer !== (words[position - 1] || '').toLowerCase()) {
                setQuizError(t(
                    'screen.pinned21.migrate.wordMismatch',
                    { position },
                    "Word {position} doesn't match your recovery phrase.",
                ));
                return;
            }
        }

        savingRef.current = true;
        setStage('submitting');
        setError(null);
        setQuizError(null);
        await nextPaint();
        try {
            // The add path stores a second wallet in the existing vault. The
            // fresh-install create path rejects devices that already have one.
            if (typeof messaging.addImportedWallet !== 'function') {
                throw new Error(t(
                    'screen.pinned21.migrate.secondWalletUnsupported',
                    undefined,
                    "Adding a second wallet isn't supported in this version of the app.",
                ));
            }
            const result = await messaging.addImportedWallet({
                password,
                mnemonic,
                name: name.trim() || t('migration.defaultWalletName'),
                origin: 'created',
            });
            const id = result?.walletId || result?.id || result?.wallet?.id;
            // Warn against a blind retry: the save may have stored the wallet even without returning its id
            if (!id) throw new Error(t('screen.MigrateToBip39.walletConfirmationError', {}, "The new wallet couldn't be confirmed. Check your wallet list before trying again."));
            recordMigration(legacyWalletId, id);
            setNewWalletId(id);
            try { flowsLib.markBackupVerified(id); } catch { /* best-effort reminder metadata */ }
            setPassword('');
            setMnemonic(null);
            setStage('done');
        } catch (err) {
            // Show user copy as is; developer text from the save becomes a retry prompt
            setError(userFacingMessage(err,
                t('screen.MigrateToBip39.couldNotCreateTheNewWalletYourRecovery', {}, "Couldn't create the new wallet. Your recovery phrase is still here, so you can try again.")));
            setStage('verify');
        } finally {
            savingRef.current = false;
        }
    }

    function handleBackFromBackup() {
        setMnemonic(null);
        setWroteItDown(false);
        setQuizPositions([]);
        setQuizAnswers({});
        setQuizError(null);
        setError(null);
        backupErrors.reset();
        setStage('create');
    }

    function handleDone() {
        // A finished list has nothing left to offer from the legacy wallet.
        if (addressesReady && unsweptCount === 0) dismissMigrationSweeps(legacyWalletId);
        if (newWalletId && onMigrated) onMigrated(newWalletId);
        onBack();
    }

    function handleDismiss() {
        dismissMigrationSweeps(legacyWalletId);
        if (newWalletId && onMigrated) onMigrated(newWalletId);
        onBack();
    }

    const header = (
        <PageHeader
            nested={stage === 'backup' || stage === 'verify'}
            onBack={stage === 'done'
                ? handleDone
                : stage === 'backup'
                    ? handleBackFromBackup
                    : stage === 'verify'
                        ? () => setStage('backup')
                        : onBack}
            backDisabled={stage === 'submitting'}
            // A short Title Case title on every step; the step's own
            // words go on the subtitle line, like Pair hardware wallet.
            title={t('migration.title')}
            subtitle={{
                create: t('screen.MigrateToBip39.stepOne', {}, 'Step 1 of 3: Set up the new wallet'),
                backup: t('screen.MigrateToBip39.stepTwo', {}, 'Step 2 of 3: Write down the phrase'),
                verify: t('screen.MigrateToBip39.stepThree', {}, 'Step 3 of 3: Check your copy'),
                submitting: t('screen.MigrateToBip39.creatingWallet', {}, 'Creating the new wallet'),
                done: t('screen.MigrateToBip39.walletReady', {}, 'New wallet ready'),
            }[stage]}
        />
    );
    const wrap = (children) => (
        <Screen variant={variant} header={header}>
            {children}
        </Screen>
    );

    // Each stage keeps its own form element: the Verify button of the backup
    // stage is a plain button, and a form shared with the quiz would turn that
    // same click into a submit of the empty quiz.
    // The phrase remains visible until the user starts the word quiz. Returning
    // to setup discards it because no wallet has been persisted yet.
    if (stage === 'backup') {
        return wrap(
            <FormPage
                key="migrate-backup"
                label={t('migration.backupPageLabel')}
                errors={backupErrors}
                // The explanation is a plain card; the keep-it-private line is
                // its own danger notice beside it, never inside the card (G120).
                status={[
                    <WarningCard key="backup-note">
                        <WarningLine>{t('migration.backupRestore')}</WarningLine>
                    </WarningCard>,
                    // The same red line Create wallet shows.
                    <Notice key="backup-warning" tone="danger" role="note">
                        {t('common.recoveryPhraseWarning')}
                    </Notice>,
                ]}
                // Nothing to confirm until the phrase has been shown.
                actions={phraseShown ? (
                    <Button
                        type="button"
                        variant="success"
                        onClick={handleStartVerify}
                        icon={<Icon.VerifyIcon />}
                    >
                        {t('createWallet.verifyRecoveryPhrase')}
                    </Button>
                ) : null}
            >
                {mnemonic ? <MnemonicGrid mnemonic={mnemonic} variant={variant === 'full' ? 'full' : 'small'} onRevealedChange={setPhraseShown} /> : null}
                {/* The form's own 8px gap spaces the checkbox (G80). */}
                {phraseShown ? (
                    <Checkbox
                        id={backupConfirmationId}
                        label={t('migration.backupConfirmLabel')}
                        help={t('migration.backupConfirmHelp')}
                        checked={wroteItDown}
                        error={backupErrors.errorFor(backupConfirmationId)}
                        onChange={(e) => {
                            setWroteItDown(e.target.checked);
                            backupErrors.clear(backupConfirmationId);
                        }}
                    />
                ) : null}
            </FormPage>,
        );
    }

    if (stage === 'verify') {
        return wrap(
            <FormPage
                key="migrate-verify"
                label={t('migration.verifyPageLabel')}
                onSubmit={handleSubmitVerify}
                status={[
                    <WarningCard key="verify-note">
                        <WarningLine>{t('migration.verifyNote')}</WarningLine>
                    </WarningCard>,
                    quizError ? <StatusMessage key="quiz-error" variant="error">{quizError}</StatusMessage> : null,
                    error ? <StatusMessage key="save-error" variant="error">{error}</StatusMessage> : null,
                ]}
                actions={(
                    <Button type="submit" variant="success" icon={<Icon.CheckIcon />}>
                        {t('onboarding.createNewWallet')}
                    </Button>
                )}
            >
                {quizPositions.map((position) => (
                    <Input
                        key={position}
                        label={t('migration.wordLabel', { position })}
                        help={t('migration.wordHelp', { position })}
                        value={quizAnswers[position] || ''}
                        onChange={(event) => {
                            setQuizAnswers((previous) => ({
                                ...previous,
                                [position]: event.target.value,
                            }));
                            if (quizError) setQuizError(null);
                            if (error) setError(null);
                        }}
                        autoComplete="off"
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                    />
                ))}
            </FormPage>,
        );
    }

    if (stage === 'submitting') {
        return wrap(
            <FormPage label={t('createWallet.walletCreationStatus')}>
                <div role="status" aria-live="polite">
                    <WarningCard>
                        <WarningLine>{t('migration.encryptingWallet')}</WarningLine>
                    </WarningCard>
                </div>
            </FormPage>,
        );
    }

    if (stage === 'done') {
        return wrap(
            <ListPage>
                <WarningCard>
                    <WarningLine>{t('migration.doneNote')}</WarningLine>
                </WarningCard>
                <Notice tone="danger" role="note">{t('migration.sendCoinsSeparately')}</Notice>
                {addressLoadFailed ? (
                    <StatusMessage
                        variant="error"
                        recovery={{
                            label: t('desktopUpdate.retry'),
                            onAction: () => setAddressLoadSeq((value) => value + 1),
                        }}
                    >
                        {t('migration.loadFailed')}
                    </StatusMessage>
                ) : null}
                {!addressLoadFailed && !addressesReady ? (
                    <StatusMessage>{t('migration.loading')}</StatusMessage>
                ) : null}
                {addressesReady && perChainPairs.length === 0 ? (
                    <StatusMessage>{t('migration.noneToSweep')}</StatusMessage>
                ) : null}
                {addressesReady && perChainPairs.length > 0 ? (
                    // One card per legacy address: label-left, value-right
                    // fact rows (G14), each address whole when it fits (G99).
                    <div className={migrateStyles.sweepList}>
                        {perChainPairs.flatMap((row) => {
                            const d = chainRegistry.get(row.chainId);
                            const network = d ? <ChainBadge descriptor={d} size="sm" showName={false} /> : t('addressList.detail.network');
                            if (row.legacy.length === 0) {
                                return [(
                                    <dl key={row.chainId} className={migrateStyles.sweepCard}>
                                        <div className={migrateStyles.factRow}>
                                            <dt className={migrateStyles.factLabel}>{network}</dt>
                                            <dd className={migrateStyles.factValue}>{t('migration.noLegacyAddress')}</dd>
                                        </div>
                                    </dl>
                                )];
                            }
                            return row.legacy.map((legacyAddress) => {
                                const sweptTxid = sweptTxids.get(`${row.chainId}\n${legacyAddress}`);
                                const swept = sweptTxid !== undefined;
                                return (
                                    <div key={`${row.chainId}:${legacyAddress}`} className={migrateStyles.sweepCard}>
                                        <dl className={migrateStyles.facts}>
                                            <div className={migrateStyles.factRow}>
                                                <dt className={migrateStyles.factLabel}>{t('addressList.detail.network')}</dt>
                                                <dd className={migrateStyles.factValue}>{network}</dd>
                                            </div>
                                            <div className={migrateStyles.factRow}>
                                                <dt className={migrateStyles.factLabel}>{t('migration.legacyAddress')}</dt>
                                                <dd className={migrateStyles.factValue}><AddressText address={legacyAddress} fit /></dd>
                                            </div>
                                            <div className={migrateStyles.factRow}>
                                                <dt className={migrateStyles.factLabel}>{t('migration.newAddress')}</dt>
                                                <dd className={migrateStyles.factValue}>
                                                    {row.next ? <AddressText address={row.next} fit /> : t('balances.unavailable')}
                                                </dd>
                                            </div>
                                            {swept ? (
                                                <div className={migrateStyles.factRow}>
                                                    <dt className={migrateStyles.factLabel}>{t('migration.swept')}</dt>
                                                    <dd className={migrateStyles.factValue}>
                                                        {sweptTxid ? <code className={styles.txid}>{sweptTxid}</code> : null}
                                                    </dd>
                                                </div>
                                            ) : null}
                                        </dl>
                                        {!swept && row.next && onSweepChain && newWalletId ? (
                                            <Button
                                                variant="secondary"
                                                icon={<Icon.SweepIcon />}
                                                onClick={() => onSweepChain({
                                                    legacyWalletId,
                                                    newWalletId,
                                                    chainId: row.chainId,
                                                    fromAddress: legacyAddress,
                                                    toAddress: row.next,
                                                })}
                                            >
                                                {t('migration.reviewSweep')}
                                            </Button>
                                        ) : null}
                                    </div>
                                );
                            });
                        })}
                    </div>
                ) : null}
                <div className={styles.actions}>
                    {addressesReady && unsweptCount > 0 ? (
                        <Button variant="secondary" onClick={handleDismiss} icon={<Icon.XIcon />}>
                            {t('migration.dismissList')}
                        </Button>
                    ) : null}
                    <Button variant="success" onClick={handleDone} icon={<Icon.CheckIcon />}>
                        {t('migration.finish')}
                    </Button>
                </div>
            </ListPage>,
        );
    }

    return wrap(
        <FormPage
            key="migrate-create"
            label={t('migration.setupWallet')}
            onSubmit={handleCreate}
            errors={createErrors}
            // Why upgrade is this step's one notice (the old intro page and
            // its Continue button are gone); problems show in the form error
            // notice and on the field (G120).
            status={[
                // That it is optional, what it does, what the user does, and
                // what stays behind. Coins are not moved by the token transfer.
                <Notice key="why-upgrade" tone="info" role="note">
                    {t('migration.whyUpgrade')}
                </Notice>,
            ]}
            actions={(
                <Button
                    type="submit"
                    variant="success"
                    icon={<Icon.KeyIcon />}
                    loading={checkingPassword}
                >
                    {t('migration.generatePhrase')}
                </Button>
            )}
        >
            <Input
                id={NAME_FIELD_ID}
                label={t('migration.walletNameLabel')}
                help={t('migration.walletNameHelp')}
                value={name}
                maxLength={NAME_MAX_LENGTH}
                onChange={(e) => setName(e.target.value)}
                autoComplete="off"
            />
            <Input
                id={PASSWORD_FIELD_ID}
                type="password"
                label={t('createWallet.vaultPassword')}
                help={t('migration.passwordHelp')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
            />
        </FormPage>,
    );
}
