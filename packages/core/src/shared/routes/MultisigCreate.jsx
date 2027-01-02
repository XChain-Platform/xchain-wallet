// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useEffect, useMemo, useState } from 'react';
import { AddressField, Button, ChainBadge, FieldNote, FormPage, Icon, IconSelect, InfoTip, Input, ListPage, NetworkField, Notice, PageHeader, Screen, SectionHeader, Select, StatusMessage, Textarea, useFormErrors } from '@xchain-wallet/core/ui';
import { FormSection, SummaryAddress, joinSummaryParts, useFormSections } from '../components/formStandard/index.js';
import { registry as registryLib } from '@xchain-wallet/core';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/g04.js';
import '../../i18n/locales/en/screens/g09.js';
import '../../i18n/locales/en/screens/g05.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/addressList.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/multisig.js';
import '../../i18n/locales/en/settings.js';
import '../../i18n/locales/en/walletDetails.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { isCompressedPublicKey, validateCosignerXpub } from '../utils/multisigXpub.js';
import { MAX_MULTISIG_COSIGNERS } from '../../schemas/multisigConfig.js';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import sharedStyles from './IssueTokenForm.module.css';
import styles from './MultisigCreate.module.css';
// Review and done facts as label-left value-right rows, never stacked uppercase labels.
import facts from './FactRows.module.css';
import { WarningCard, WarningLine } from '../components/WarningCard.jsx';

const chainRegistry = registryLib.defaultRegistry();

// Multisig is BTC-only at launch (§22 + §10.3). The form gates the
// chain picker to BTC chains only; staking + contracts use the same
// gate but via useBtcAddressesPresent; here we filter inline because
// the multisig flow needs the BTC chainId before any address picker.
const MULTISIG_COIN = 'bitcoin';
const FORM_KEY = 'form';

const SCHEMES = [
    {
        value: 'p2sh-multisig',
        label: t('screen.MultisigCreate.labelClassic', {}, 'Classic'),
    },
    {
        value: 'p2wsh-multisig',
        label: t('screen.MultisigCreate.labelSegwit', {}, 'SegWit'),
    },
    {
        value: 'taproot-musig2',
        label: t('screen.MultisigCreate.labelTaproot', {}, 'Taproot'),
    },
];

const TYPE_HELP = t('screen.MultisigCreate.typeHelp', {}, 'Classic works with every Bitcoin wallet. SegWit has lower fees and is the common choice. Taproot is the most private and every cosigner must sign.');

let _idCounter = 0;
const newRowId = () => `cosigner-${++_idCounter}`;

export function clampThreshold({ chosen, cosignerCount, scheme }) {
    const count = Math.max(0, Math.floor(Number(cosignerCount) || 0));
    if (scheme === 'taproot-musig2') return count;
    const value = Number(chosen);
    if (!Number.isFinite(value)) return count > 0 ? 1 : 0;
    return Math.min(Math.max(Math.floor(value), 1), count);
}

export function parseCosignerSharePayload(value, networkKind) {
    let payload;
    try {
        payload = JSON.parse(value);
    } catch {
        throw new Error(t('screen.MultisigCreate.invalidJsonError', {}, "Shared cosigner setup isn't valid JSON."));
    }
    if (!payload || payload.type !== 'xchain-multisig-cosigner' || payload.version !== 1) {
        throw new Error(t('screen.MultisigCreate.unsupportedSetupError', {}, 'Shared cosigner setup has an unsupported type or version.'));
    }
    if (payload.network !== networkKind) {
        throw new Error(t('screen.MultisigCreate.wrongNetworkError', {}, 'Shared cosigner setup is for a different network than this wallet.'));
    }
    if (!isCompressedPublicKey(payload.pubkey)) {
        throw new Error(t('screen.MultisigCreate.invalidPublicKeyError', {}, 'Shared cosigner setup contains an invalid public key.'));
    }
    if (!/^[0-9a-fA-F]{8}$/.test(payload.fingerprint || '')) {
        throw new Error(t('screen.MultisigCreate.invalidFingerprintError', {}, 'Shared cosigner setup contains an invalid master fingerprint.'));
    }
    if (!/^m(?:\/\d+'?)*$/.test(payload.derivationPath || '')) {
        throw new Error(t('screen.MultisigCreate.invalidAccountPathError', {}, 'Shared cosigner setup contains an invalid account path.'));
    }
    if (typeof payload.xpub !== 'string' || payload.xpub.length === 0) {
        throw new Error(t('screen.MultisigCreate.missingExtendedKeyError', {}, "Shared cosigner setup doesn't contain an extended public key."));
    }
    const xpubError = validateCosignerXpub(
        payload.xpub,
        networkKind,
        payload.derivationPath,
        payload.pubkey,
    );
    if (xpubError) throw new Error(t('screen.MultisigCreate.sharedSetupError', { error: xpubError }, 'Shared cosigner setup: {error}'));
    return {
        xpub: payload.xpub,
        pubkey: payload.pubkey.toLowerCase(),
        fingerprint: payload.fingerprint.toLowerCase(),
        derivationPath: payload.derivationPath,
    };
}

/**
 * §22 + §42.9 multisig wallet creation coordinator (Step 17).
 *
 * Wizard-style flow that gathers N cosigners, lets the user pick
 * scheme + threshold, and persists the resulting MultisigConfig onto
 * the chosen Wallet record's `multisig` slot via
 * `messaging.createMultisigConfig`.
 *
 * Multisig is BTC-only at launch per §22 + §10.3; the chain
 * dropdown lists only the wallet's BTC chains.
 *
 * Cosigners come in three flavors per §22.2:
 *   - **local**: a software account or paired HW signer that the
 *     wallet already owns. Picked by selecting one of the wallet's
 *     own addresses; pubkey + derivationPath auto-fill from the
 *     address record and the master fingerprint from the unlocked
 *     signer (`multisig.cosignerInfo`). At most one row may be local.
 *   - **external-xpub**: an xpub copied in from another wallet. The
 *     wallet can build PSBTs but cannot sign for this cosigner.
 *   - **external-hardware**: a HW device controlled by someone else.
 *     Signs via file transfer.
 *
 * For Taproot-MuSig2 the bg handler aggregates the cosigner pubkeys
 * via `sdk.musig2.aggregateKeys` (BIP327) and stashes the resulting
 * x-only aggregated pubkey in `scriptTemplate` as `musig2:<hex>`. For
 * P2SH/P2WSH the scriptTemplate carries the cosigner pubkey list as
 * `multi:<T>:<pk1>:<pk2>:...`; the actual redeem-script bytes are
 * built at PSBT-construction time (Step 19).
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {() => void} props.onBack
 */
export function MultisigCreate({ walletId, onBack, onShare }) {
    const { messaging, shell } = useMessaging();
    const variant = screenVariantFor(shell);

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));

    const btcChainIds = useMemo(
        () => chainRegistry.byCoin(MULTISIG_COIN).map((d) => d.id),
        [],
    );
    const [chainId, setChainId] = useState(/** @type {string | null} */ (null));

    const [scheme, setScheme] = useState(/** @type {'p2sh-multisig' | 'p2wsh-multisig' | 'taproot-musig2'} */ ('p2wsh-multisig'));
    const [threshold, setThreshold] = useState('2');
    // A fresh form is incomplete by definition; the live validation message
    // only shows once the user has changed something, so the screen does not
    // open on a red error.
    const [edited, setEdited] = useState(false);
    const [touched, setTouched] = useState(/** @type {Set<string>} */ (() => new Set()));
    const touch = (key) => setTouched((current) => (current.has(key) ? current : new Set(current).add(key)));
    const [rows, setRows] = useState(/** @type {CosignerRow[]} */ ([
        { id: newRowId(), origin: 'local', name: t('screen.MultisigCreate.mySigner', {}, 'My signer'), pubkey: '', fingerprint: '', derivationPath: '', xpub: '', localSignerId: null, addressId: null },
        { id: newRowId(), origin: 'external-xpub', name: t('screen.MultisigCreate.cosignerB', {}, 'Cosigner B'), pubkey: '', fingerprint: '', derivationPath: '', xpub: '', localSignerId: null, addressId: null },
    ]));
    const formErrors = useFormErrors();
    // One collapsible section per cosigner, held here so the open state
    // survives the address picker and the review step. Every cosigner starts
    // open: a new one is empty.
    const cosignerSections = useFormSections(
        Object.fromEntries(rows.map((row) => [`cosigner-${row.id}`, true])),
    );
    // Counts the Create attempts the form refused, so every refused attempt
    // reopens the cosigners that still have a problem.
    const [refusedAttempts, setRefusedAttempts] = useState(0);
    const [localPickerRowId, setLocalPickerRowId] = useState(/** @type {string | null} */ (null));

    // Keep the selected threshold while the group grows, but never leave it
    // above the number of cosigners or below Taproot's all-signers rule.
    useEffect(() => {
        setThreshold((current) => String(clampThreshold({
            chosen: current,
            cosignerCount: rows.length,
            scheme,
        })));
    }, [rows.length, scheme]);

    const [stage, setStage] = useState(
        /** @type {'compose' | 'review' | 'submitting' | 'done'} */ ('compose'),
    );
    const [submitError, setSubmitError] = useState(/** @type {string | null} */ (null));
    const [result, setResult] = useState(/** @type {any | null} */ (null));

    useEffect(() => {
        let cancelled = false;
        messaging.getAddressesByChain(walletId)
            .then((byChain) => {
                if (cancelled) return;
                setAddressesByChain(byChain || {});
                const btcWithAddresses = btcChainIds.find(
                    (cid) => Array.isArray(byChain?.[cid]) && byChain[cid].length > 0,
                );
                if (!btcWithAddresses) {
                    // Spec §10.3: multisig is Bitcoin-only at launch.
                    setLoadError(
                        t('screen.MultisigCreate.bitcoinOnlyError', {}, 'Multisig is available on Bitcoin only for now. Use Receive on a Bitcoin network to generate an address first.'),
                    );
                    return;
                }
                setChainId(btcWithAddresses);
            })
            .catch((err) => {
                console.error('MultisigCreate: load addresses failed:', err); // eslint-disable-line no-console
                if (!cancelled) setLoadError(userFacingMessage(err, t('composeMessage.loadFailed', {}, 'Failed to load addresses.')));
            });
        return () => { cancelled = true; };
    }, [walletId, btcChainIds, messaging]);

    const updateRow = (rowId, patch, touchFields = Object.keys(patch)) => {
        setEdited(true);
        for (const field of touchFields) touch(`${rowId}:${field}`);
        for (const field of Object.keys(patch)) formErrors.clear(`${rowId}:${field}`);
        setRows((rs) => rs.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
    };

    const removeRow = (rowId) => {
        setEdited(true);
        setRows((rs) => rs.filter((r) => r.id !== rowId));
    };

    const addRow = () => {
        setEdited(true);
        const id = newRowId();
        cosignerSections.setOpen(`cosigner-${id}`, true);
        setRows((rs) => [...rs, {
            id,
            origin: 'external-xpub',
            name: t('screen.MultisigCreate.cosignerLetter', { letter: String.fromCharCode(65 + rs.length) }, 'Cosigner {letter}'),
            pubkey: '',
            fingerprint: '',
            derivationPath: '',
            xpub: '',
            localSignerId: null,
            addressId: null,
        }]);
    };

    const pickThreshold = (value) => {
        setEdited(true);
        touch('threshold');
        setThreshold(String(clampThreshold({
            chosen: Number(value),
            cosignerCount: rows.length,
            scheme,
        })));
    };

    const handleLocalAddressPick = (rowId, address) => {
        // Auto-fill pubkey + derivationPath from the picked address
        // record, then ask the host for the BIP32 master fingerprint,
        // which only the unlocked signer can compute.
        updateRow(rowId, {
            addressId: address?.id || null,
            pubkey: address?.publicKey || '',
            derivationPath: address?.derivationPath || '',
            fingerprint: '',
            fingerprintNote: null,
            // Local cosigner doesn't need a separate signer id slot
            // unless the address is HW-backed; preserve that.
            localSignerId: address?.signerId || `wallet:${walletId}`,
        }, ['addressId']);
        if (!address?.id || typeof messaging.getMultisigCosignerInfo !== 'function') return;
        messaging.getMultisigCosignerInfo({ walletId, addressId: address.id })
            .then((info) => {
                // Only fill the row if the user has not since picked another address.
                setRows((rs) => rs.map((r) => (r.id === rowId && r.addressId === address.id
                    ? { ...r, fingerprint: info?.fingerprint || '', fingerprintNote: null }
                    : r)));
            })
            .catch((err) => {
                // The field stays editable, so a failed read falls back to typing it in.
                setRows((rs) => rs.map((r) => (r.id === rowId && r.addressId === address.id
                    ? { ...r, fingerprintNote: t('screen.MultisigCreate.fingerprintReadError', {
                        error: userFacingMessage(err, t('screen.MultisigCreate.couldNotReadTheMasterFingerprint', {}, "Couldn't read the master fingerprint.")),
                    }, '{error} Enter it by hand.') }
                    : r)));
            });
    };

    // Every problem with the draft, in display order. A problem carries the
    // key of the field it belongs to ("<rowId>:<field>", "threshold") or
    // FORM_KEY when it concerns the draft as a whole.
    const composeProblems = useMemo(() => {
        const problems = [];
        const add = (key, message) => { problems.push({ key, message }); };
        const form = (message) => { add(FORM_KEY, message); return problems; };
        if (rows.length < 2) return form(t('screen.MultisigCreate.needTwoCosignersError', {}, 'Need at least 2 cosigners.'));
        // The host's table, so the form never offers a row count it refuses.
        const maxCosigners = MAX_MULTISIG_COSIGNERS[scheme];
        if (rows.length > maxCosigners) {
            return form(t('screen.MultisigCreate.maximumCosignersError', { scheme: schemeLabel(scheme), count: maxCosigners }, '{scheme} supports at most {count} cosigners.'));
        }
        const rawThreshold = threshold.trim();
        const thresholdProblem = (message) => { add('threshold', message); return problems; };
        if (!rawThreshold) return thresholdProblem(t('screen.MultisigCreate.thresholdRequiredError', {}, 'Threshold is required.'));
        if (!/^-?\d+(?:\.\d+)?$/.test(rawThreshold)) return thresholdProblem(t('screen.MultisigCreate.thresholdWholeNumberError', {}, 'Threshold must be a whole number.'));
        const required = Number(rawThreshold);
        if (!Number.isInteger(required)) return thresholdProblem(t('screen.MultisigCreate.thresholdWholeNumberError', {}, 'Threshold must be a whole number.'));
        if (required <= 0) return thresholdProblem(t('screen.MultisigCreate.thresholdMinimumError', {}, 'Threshold must be at least 1.'));
        if (required > rows.length) return thresholdProblem(t('screen.MultisigCreate.thresholdCountError', {}, 'Threshold must be ≤ cosigner count.'));
        // MuSig2 is n-of-n: a T<N Taproot-MuSig2 address can never be signed by
        // fewer than N cosigners, so the funds would be permanently locked.
        // Steer the user to P2WSH for a genuine T-of-N policy.
        if (scheme === 'taproot-musig2' && required !== rows.length) {
            return form(t('screen.MultisigCreate.taprootThresholdError', { count: rows.length, required }, 'Taproot requires all {count} cosigners to sign (set the threshold to {count}). To let {required} of {count} sign, pick SegWit instead.'));
        }
        // Only one cosigner can be this wallet's own key: local signing
        // signs for exactly one, so a second could never add its signature.
        if (rows.filter((r) => r.origin === 'local').length > 1) {
            return form(t('screen.MultisigCreate.oneLocalCosignerError', {}, "Only one cosigner can be this wallet's own key. Add the others as external cosigners."));
        }
        const selectedAddresses = chainId ? (addressesByChain?.[chainId] || []) : [];
        const ownPubkeys = new Set(
            Object.values(addressesByChain || {})
                .flat()
                .map((address) => String(address?.publicKey || '').toLowerCase())
                .filter(Boolean),
        );
        const seenPubkeys = new Set();
        for (let i = 0; i < rows.length; i += 1) {
            const r = rows[i];
            const tag = t('screen.MultisigCreate.cosignerNumber', { number: i + 1 }, 'Cosigner {number}');
            const at = (field) => `${r.id}:${field}`;
            if (!r.name.trim()) add(at('name'), t('screen.MultisigCreate.cosignerNameError', { cosigner: tag }, '{cosigner}: name is required.'));
            if (!isCompressedPublicKey(r.pubkey)) {
                add(at('pubkey'), t('screen.MultisigCreate.publicKeyLengthError', { cosigner: tag }, '{cosigner}: public key must be 66 characters starting with 02 or 03.'));
                continue;
            }
            const normalizedPubkey = r.pubkey.toLowerCase();
            if (seenPubkeys.has(normalizedPubkey)) {
                add(at('pubkey'), t('screen.MultisigCreate.duplicatePublicKeyError', {}, 'Two cosigners share the same public key.'));
                continue;
            }
            seenPubkeys.add(normalizedPubkey);
            if (r.origin !== 'local' && ownPubkeys.has(normalizedPubkey)) {
                add(at('pubkey'), t('screen.MultisigCreate.ownKeyError', { cosigner: tag }, "{cosigner}: this is one of the current wallet's own keys. Select it as the local cosigner instead."));
                continue;
            }
            if (r.origin === 'local') {
                const selected = selectedAddresses.find((address) => address.id === r.addressId);
                if (!selected) {
                    add(at('addressId'), t('screen.MultisigCreate.selectLocalAddressError', { cosigner: tag }, '{cosigner}: select a local address on the chosen network.'));
                    continue;
                }
                if (String(selected.publicKey || '').toLowerCase() !== normalizedPubkey
                    || selected.derivationPath !== r.derivationPath) {
                    add(at('addressId'), t('screen.MultisigCreate.localKeyMismatchError', { cosigner: tag }, "{cosigner}: local key details don't match the selected address."));
                    continue;
                }
            }
            if (!r.fingerprint || !/^[0-9a-fA-F]{8}$/.test(r.fingerprint)) add(at('fingerprint'), t('screen.MultisigCreate.fingerprintFormatError', { cosigner: tag }, '{cosigner}: fingerprint must be 8 characters, using 0 to 9 and a to f.'));
            if (!/^m(?:\/\d+'?)*$/.test(r.derivationPath)) {
                add(at('derivationPath'), t('screen.MultisigCreate.accountPathError', { cosigner: tag }, '{cosigner}: enter a valid account path starting with m.'));
                continue;
            }
            if (r.origin === 'external-xpub') {
                if (!r.xpub) {
                    add(at('xpub'), t('screen.MultisigCreate.accountPublicKeyError', { cosigner: tag }, '{cosigner}: enter the account public key from the other wallet.'));
                    continue;
                }
                const descriptor = chainId ? chainRegistry.get(chainId) : null;
                const xpubError = validateCosignerXpub(
                    r.xpub,
                    descriptor?.networkKind,
                    r.derivationPath,
                    r.pubkey,
                );
                if (xpubError) add(at('xpub'), t('screen.MultisigCreate.cosignerError', { cosigner: tag, error: xpubError }, '{cosigner}: {error}'));
            }
        }
        return problems;
    }, [rows, threshold, scheme, chainId, addressesByChain]);

    // Fields the user has changed or left. A problem on an untouched field
    // stays silent until Review is blocked on it; the form-wide problems show
    // once anything has been edited.
    const composeError = composeProblems.length > 0;
    const shownProblem = composeProblems.find(
        (p) => (p.key === FORM_KEY ? edited : touched.has(p.key)),
    );
    const shownError = shownProblem ? shownProblem.message : null;
    // A cosigner with a problem opens itself when a Create attempt is refused;
    // a finished one stays as the user left it, open or folded.
    const rowsWithProblems = new Set(composeProblems
        .filter((p) => p.key !== FORM_KEY)
        .map((p) => String(p.key).split(':')[0]));

    const thresholdOptions = Array.from({ length: rows.length }, (_, i) => ({
        value: String(i + 1),
        label: t('screen.MultisigCreate.labelOf', { value1: i + 1, length: rows.length }, '{value1} of {length}'),
        icon: <Icon.CheckIcon />,
        disabled: scheme === 'taproot-musig2' && i + 1 !== rows.length,
    }));

    function handleReview(event) {
        event?.preventDefault();
        if (composeError || !chainId) {
            if (composeError) {
                setEdited(true);
                for (const problem of composeProblems) touch(problem.key);
                setRefusedAttempts((count) => count + 1);
            }
            const problems = Object.fromEntries(composeProblems.map(({ key, message }) => [
                key === FORM_KEY ? 'form' : key,
                message,
            ]));
            if (!chainId) problems['multisig-network'] = t('screen.CoSignerProvision.pickBitcoinNetwork', {}, 'Pick a Bitcoin network.');
            formErrors.validate(problems);
            return;
        }
        formErrors.reset();
        setSubmitError(null);
        setStage('review');
    }

    async function handleSubmit(event) {
        event?.preventDefault();
        if (stage !== 'review') return;
        if (composeError) return;
        if (!chainId) return;
        setStage('submitting');
        setSubmitError(null);
        try {
            const r = await messaging.createMultisigConfig({
                walletId,
                chainId,
                scheme,
                threshold: Number(threshold),
                cosigners: rows.map((row) => ({
                    name: row.name,
                    pubkey: row.pubkey,
                    fingerprint: row.fingerprint,
                    origin: row.origin,
                    localSignerId: row.origin === 'local' ? row.localSignerId : null,
                    xpub: row.origin === 'external-xpub' ? row.xpub : null,
                    derivationPath: row.derivationPath,
                })),
            });
            setResult(r);
            setStage('done');
        } catch (err) {
            console.error('MultisigCreate: create multisig failed:', err); // eslint-disable-line no-console
            setSubmitError(userFacingMessage(err, t('screen.MultisigCreate.failedToCreateMultisigConfiguration', {}, 'Failed to create multisig configuration.')));
            setStage('review');
        }
    }

    const header = (
        <PageHeader
            nested={stage === 'review' || stage === 'submitting'}
            onBack={stage === 'review' || stage === 'submitting' ? () => setStage('compose') : onBack}
            backDisabled={stage === 'submitting'}
            title={stage === 'review' || stage === 'submitting'
                ? t('screen.MultisigCreate.reviewMultisig', {}, 'Review Multisig')
                : t('screen.MultisigCreate.createMultisig', {}, 'Create Multisig')}
            trailing={stage === 'compose' && onShare ? (
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    icon={<Icon.ShareIcon />}
                    onClick={onShare}
                    aria-label={t('multisig.share.title', {}, 'Share Wallet as Cosigner')}
                    title={t('multisig.share.title', {}, 'Share Wallet as Cosigner')}
                />
            ) : null}
        />
    );
    // The review always opens at its top instead of inheriting how far the
    // form was scrolled; the form keeps its own position for Back.
    const wrap = (children) => (
        <Screen
            variant={variant}
            header={header}
            restoreScroll={!(stage === 'review' || stage === 'submitting')}
        >
            {children}
        </Screen>
    );

    if (loadError) {
        return wrap(
            <ListPage>
                <StatusMessage variant="error">{loadError}</StatusMessage>
            </ListPage>,
        );
    }

    if (!addressesByChain || !chainId) {
        return wrap(<ListPage><p className={sharedStyles.hint}>{t('composeMessage.loadingWallet', {}, 'Loading wallet…')}</p></ListPage>);
    }

    if (stage === 'done') {
        const config = result?.config;
        return wrap(
            <ListPage>
                <p className={sharedStyles.successTitle}>{t('screen.MultisigCreate.multisigConfigured', {}, 'Multisig configured')}</p>
                {/* Facts as label-left value-right rows; the notes in the one warning card. */}
                <dl className={facts.list}>
                    <dt className={facts.label}>{t('settings.thisWallet.wallet', {}, 'Wallet')}</dt>
                    <dd className={facts.value}>{result?.wallet?.name || walletId}</dd>
                    <dt className={facts.label}>{t('addressList.detail.type', {}, 'Type')}</dt>
                    <dd className={facts.value}>{schemeLabel(config?.scheme) || t('screen.DeployContractForm.nA', {}, 'N/A')}</dd>
                    <dt className={facts.label}>{t('screen.MultisigCreate.signaturesRequired', {}, 'Signatures required')}</dt>
                    <dd className={facts.value}>
                        {t('screen.MultisigCreate.signaturesOfCount', { threshold: config?.threshold, count: config?.cosigners?.length }, '{threshold} of {count}')}
                    </dd>
                </dl>
                <WarningCard data-multisig-done-note="">
                    <WarningLine>{t('screen.MultisigCreate.theSharedAddressNowAppearsOnTheReceive', {}, 'The shared address now appears on the Receive screen.')}</WarningLine>
                    <WarningLine>{t('multisig.sharedAddressNotice')}</WarningLine>
                </WarningCard>
                <div className={sharedStyles.actions}>
                    <Button variant="success" icon={<Icon.CheckIcon />} onClick={onBack}>{t('common.done', {}, 'Done')}</Button>
                </div>
            </ListPage>,
        );
    }

    const descriptor = chainRegistry.get(chainId);
    const localAddresses = (addressesByChain[chainId] || []);

    if (localPickerRowId) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('screen.MultisigCreate.titleUseOneOfThisWalletsAddresses', {}, 'Use One of This Wallet\'s Addresses')}
                walletId={walletId}
                chainId={chainId}
                lockNetwork
                onPick={(address) => {
                    handleLocalAddressPick(localPickerRowId, address);
                    setLocalPickerRowId(null);
                }}
                onBack={() => setLocalPickerRowId(null)}
            />
        );
    }

    if (stage === 'review' || stage === 'submitting') {
        return wrap(
            <FormPage
                label={t('screen.MultisigCreate.labelReviewMultisig', {}, 'Review multisig')}
                onSubmit={handleSubmit}
                status={submitError ? (
                    <StatusMessage variant="error">{submitError}</StatusMessage>
                ) : null}
                actions={(
                    <div className={sharedStyles.actions}>
                        {/* Prevent the reconciled button from submitting the compose form. */}
                        <Button
                            type="button"
                            variant="secondary"
                            disabled={stage === 'submitting'}
                            icon={<Icon.PencilIcon />}
                            onClick={(event) => { event.preventDefault(); setStage('compose'); }}
                        >{t('screen.ContactsList.edit', {}, 'Edit')}</Button>
                        <Button
                            type="submit"
                            variant="success"
                            icon={<Icon.CheckIcon />}
                            loading={stage === 'submitting'}
                        >{t('screen.MultisigCreate.confirmMultisig', {}, 'Confirm Multisig')}</Button>
                    </div>
                )}
            >
                <Notice variant="warning" role="note" testId="shared-address-notice">{t('multisig.sharedAddressNotice')}</Notice>
                <Notice tone="danger" role="note" data-multisig-review-note="">{t('screen.MultisigCreate.verifyTheNetworkApprovalThresholdAndEveryCosigner', {}, "Verify the network, approval threshold, and every cosigner key. These values determine the shared address and can't be corrected after funds are sent to it.")}</Notice>
                <dl className={facts.list}>
                    <dt className={facts.label}>{t('addressList.detail.network', {}, 'Network')}</dt>
                    <dd className={facts.value}>
                        {descriptor ? <ChainBadge descriptor={descriptor} size="sm" showName={false} /> : t('screen.ListDetail.selectedNetwork', {}, 'Selected network')}
                    </dd>
                    <dt className={facts.label}>{t('screen.MultisigCreate.configuration', {}, 'Configuration')}</dt>
                    <dd className={facts.value}>
                        {t('screen.MultisigCreate.configurationSummary', {
                            threshold: Number(threshold),
                            count: rows.length,
                            scheme: schemeLabel(scheme),
                        }, '{threshold}-of-{count} {scheme}')}
                    </dd>
                </dl>
                {rows.map((row, index) => (
                    <ReviewCosigner key={row.id} row={row} index={index} />
                ))}
            </FormPage>,
        );
    }

    return wrap(
        <FormPage
            label={t('screen.MultisigCreate.labelCreateMultisig', {}, 'Create multisig')}
            onSubmit={handleReview}
            errors={formErrors}
            status={(!formErrors.hasErrors && shownError) || submitError ? (
                <>
                    {!formErrors.hasErrors && shownError ? (
                        <StatusMessage variant="error">{shownError}</StatusMessage>
                    ) : null}
                    {submitError ? (
                        <StatusMessage variant="error">{submitError}</StatusMessage>
                    ) : null}
                </>
            ) : null}
        >
            <Notice variant="warning" role="note" testId="shared-address-notice">{t('multisig.sharedAddressNotice')}</Notice>
            <NetworkField
                id="multisig-network"
                label={t('addressList.detail.network', {}, 'Network')}
                help={t('screen.MultisigCreate.helpTheBitcoinNetworkForThisMultisigWallet', {}, 'The Bitcoin network for this multisig wallet. Every cosigner key must belong to this network.')}
                value={chainId}
                onChange={(value) => {
                    setEdited(true);
                    setChainId(value);
                }}
                chainIds={btcChainIds.filter((cid) => Array.isArray(addressesByChain[cid]) && addressesByChain[cid].length > 0)}
                chainRegistry={chainRegistry}
            />

            <div className={styles.typeField}>
                <div className={styles.fieldLabelRow}>
                    <label htmlFor="multisig-type">{t('addressList.detail.type', {}, 'Type')}</label>
                    <InfoTip aria={t('screen.MultisigCreate.aboutMultisigTypes', {}, 'About multisig types')} label={TYPE_HELP} />
                </div>
                <Select
                    id="multisig-type"
                    value={scheme}
                    onChange={(event) => {
                        setEdited(true);
                        setScheme(event.target.value);
                    }}
                >
                    {SCHEMES.map((option) => (
                        <Select.Option key={option.value} value={option.value} icon={<Icon.MultisigIcon />}>{option.label}</Select.Option>
                    ))}
                </Select>
            </div>

            {/* "N of M" for every N from 1 to the signer count. Taproot is
                all-signers only, so the other options show but cannot be picked. */}
            <IconSelect
                id="threshold"
                label={t('screen.MultisigCreate.signaturesRequired', {}, 'Signatures required')}
                help={t('screen.MultisigCreate.helpChooseHowManyCosignersMustApproveEach', {}, 'Choose how many cosigners must approve each payment. Taproot requires every cosigner to approve.')}
                value={threshold}
                onChange={pickThreshold}
                options={thresholdOptions}
            />

            <section className={styles.cosignersSection} aria-labelledby="multisig-cosigners-heading">
                <SectionHeader as="h2" id="multisig-cosigners-heading" title={t('screen.MultisigCreate.titleCosigners', {}, 'Cosigners')} />
                {/* Each cosigner is its own collapsible section, never a card inside a card. */}
                <div className={styles.cosignerList} data-testid="cosigners-list">
                    {rows.map((row, i) => (
                        <CosignerRow
                            key={row.id}
                            index={i}
                            row={row}
                            addresses={localAddresses}
                            networkKind={descriptor?.networkKind}
                            onChange={(patch, touchFields) => updateRow(row.id, patch, touchFields)}
                            onRemove={() => removeRow(row.id)}
                            canRemove={rows.length > 2}
                            onOpenLocalAddressPicker={() => setLocalPickerRowId(row.id)}
                            onTouch={(field) => touch(`${row.id}:${field}`)}
                            open={cosignerSections.isOpen(`cosigner-${row.id}`)}
                            onOpenChange={(open) => cosignerSections.setOpen(`cosigner-${row.id}`, open)}
                            revealKey={rowsWithProblems.has(row.id) ? refusedAttempts : 0}
                        />
                    ))}
                </div>
                <div className={styles.mainActions}>
                    <Button
                        type="button"
                        variant="ghost"
                        block
                        icon={<Icon.PlusIcon />}
                        onClick={addRow}
                        disabled={rows.length >= MAX_MULTISIG_COSIGNERS[scheme]}
                    >{t('screen.MultisigCreate.addCosigner', {}, 'Add Cosigner')}</Button>
                    <Button
                        type="submit"
                        variant="success"
                        block
                        icon={<Icon.MultisigIcon />}
                        loading={stage === 'submitting'}
                    >{t('screen.MultisigCreate.createMultisig', {}, 'Create Multisig')}</Button>
                </div>
            </section>
        </FormPage>,
    );
}

function ReviewCosigner({ index, row }) {
    return (
        <fieldset className={sharedStyles.flatFieldset}>
            <legend className={styles.reviewLegend}>
                {t('screen.MultisigCreate.reviewCosignerTitle', {
                    number: index + 1,
                    name: row.name,
                }, 'Cosigner {number}: {name}')}
            </legend>
            <dl className={facts.list}>
                <dt className={facts.label}>{t('walletDetails.origin', {}, 'Origin')}</dt>
                <dd className={facts.value}>{originLabel(row.origin)}</dd>
                <dt className={facts.label}>{t('multisig.share.publicKey', {}, 'Public key')}</dt>
                <dd className={facts.value}><code className={styles.reviewKey}>{row.pubkey.toLowerCase()}</code></dd>
                {row.origin === 'external-xpub' ? (
                    <>
                        <dt className={facts.label}>{t('multisig.share.xpub', {}, 'Account public key')}</dt>
                        <dd className={facts.value}><code className={styles.reviewKey}>{row.xpub}</code></dd>
                    </>
                ) : null}
                <dt className={facts.label}>{t('multisig.share.masterFingerprint', {}, 'Master fingerprint')}</dt>
                <dd className={facts.value}><code className={styles.reviewKey}>{row.fingerprint.toLowerCase()}</code></dd>
                <dt className={facts.label}>{t('addressList.detail.derivationPath', {}, 'Account path')}</dt>
                <dd className={facts.value}><code className={styles.reviewKey}>{row.derivationPath}</code></dd>
            </dl>
        </fieldset>
    );
}

function CosignerRow({ index, row, addresses, networkKind, onChange, onRemove, canRemove, onOpenLocalAddressPicker, onTouch, open, onOpenChange, revealKey }) {
    const summaryValue = cosignerSummaryValue(row, addresses);
    const KindIcon = row.origin === 'external-hardware' ? Icon.UsbIcon : row.origin === 'local' ? Icon.KeyIcon : Icon.UserIcon;
    // Closed, the header reads "You, tb1q...7c1c": the kind, then the key or
    // address, fitted by the standard's summary address.
    const summary = joinSummaryParts([
        cosignerKind(row.origin),
        summaryValue ? <SummaryAddress address={summaryValue} /> : t('screen.MultisigCreate.addressOrKeyNeeded', {}, 'Address or key needed'),
    ]);
    return (
        <FormSection
            id={`cosigner-${row.id}`}
            title={row.name || t('screen.MultisigCreate.cosignerNumber', { number: index + 1 }, 'Cosigner {number}')}
            icon={KindIcon}
            summary={summary}
            open={open}
            onOpenChange={onOpenChange}
            revealKey={revealKey}
        >
            <div className={styles.cosignerEditor}>

            <Input
                id={`${row.id}:name`}
                label={t('settings.notifications.soundName', {}, 'Name')}
                help={t('screen.MultisigCreate.helpThisLabelIsVisibleOnlyToYou', {}, 'This label is visible only to you and helps you tell cosigners apart.')}
                onBlur={() => onTouch('name')}
                value={row.name}
                onChange={(e) => onChange({ name: e.target.value })}
                placeholder={t('screen.MultisigCreate.placeholderMySignerBobsTrezorColdStorageKey', {}, 'My signer / Bob\'s Trezor / cold-storage key')}
            />

            <Select
                label={t('walletDetails.origin', {}, 'Origin')}
                help={ORIGIN_HINTS[row.origin]}
                value={row.origin}
                onChange={(e) => onChange({
                    origin: e.target.value,
                    // Clear origin-specific fields when switching.
                    xpub: '',
                    addressId: null,
                    localSignerId: null,
                    fingerprintNote: null,
                    // Keys auto-filled from this wallet must not ride along
                    // into an external cosigner row.
                    ...(row.origin === 'local' ? { pubkey: '', fingerprint: '', derivationPath: '' } : {}),
                }, [])}
            >
                <Select.Option value="local" icon={<Icon.KeyIcon />}>{t('screen.MultisigCreate.localSigner', {}, 'Local signer')}</Select.Option>
                <Select.Option value="external-xpub" icon={<Icon.WalletIcon />}>{t('screen.MultisigCreate.anotherWallet', {}, 'Another wallet')}</Select.Option>
                <Select.Option value="external-hardware" icon={<Icon.UsbIcon />}>{t('screen.MultisigCreate.externalHardware', {}, 'External hardware')}</Select.Option>
            </Select>

            {row.origin === 'local' ? (
                <AddressField
                    id={`${row.id}:addressId`}
                    label={t('screen.MultisigCreate.labelUseOneOfThisWalletsAddresses', {}, 'Use one of this wallet\'s addresses')}
                    help={t('screen.MultisigCreate.helpChooseTheAddressWhoseKeyThisWallet', {}, 'Choose the address whose key this wallet adds as a cosigner.')}
                    icon="addresses"
                    value={addresses.find((address) => address.id === row.addressId)?.address || ''}
                    readOnly
                    onChange={() => {}}
                    onIconClick={onOpenLocalAddressPicker}
                    iconLabel={t('screen.MultisigCreate.chooseWalletAddress', {}, "Choose one of this wallet's addresses")}
                    placeholder={t('multisig.share.selectAddress', {}, 'Select address')}
                />
            ) : null}

            {row.origin === 'external-xpub' ? (
                <>
                    <Textarea
                        label={t('screen.MultisigCreate.labelSharedCosignerSetup', {}, 'Shared cosigner setup')}
                        help={t('screen.MultisigCreate.helpPasteTheSetupAnotherWalletSharedTo', {}, 'Paste the setup another wallet shared to fill the fields below.')}
                        optional
                        value={row.sharePayload || ''}
                        onChange={(e) => onChange({ sharePayload: e.target.value, shareError: null })}
                        rows={3}
                    />
                    <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                            try {
                                onChange({
                                    ...parseCosignerSharePayload(row.sharePayload || '', networkKind),
                                    shareError: null,
                                });
                            } catch (err) {
                                onChange({ shareError: err.message });
                            }
                        }}
                    >{t('screen.MultisigCreate.importSharedSetup', {}, 'Import Shared Setup')}</Button>
                    {row.shareError ? <FieldNote variant="error">{row.shareError}</FieldNote> : null}
                    <Input
                        id={`${row.id}:xpub`}
                        label={t('multisig.share.xpub', {}, 'Account public key')}
                        help={t('screen.MultisigCreate.helpEnterTheXpubFromTheOtherWallet', {}, 'Enter the account public key from the other wallet.')}
                        onBlur={() => onTouch('xpub')}
                        value={row.xpub}
                        onChange={(e) => onChange({ xpub: e.target.value.trim() })}
                        placeholder={t('screen.MultisigCreate.placeholderXpub6cugruonzsq4', {}, 'xpub6CUGRUonZSQ4…')}
                    />
                </>
            ) : null}

            <Input
                id={`${row.id}:pubkey`}
                label={t('multisig.share.publicKey', {}, 'Public key')}
                help={t('screen.MultisigCreate.helpEnterTheCosignersCompressedPublicKey', {}, 'Enter the cosigner\'s compressed public key.')}
                onBlur={() => onTouch('pubkey')}
                value={row.pubkey}
                onChange={(e) => onChange({ pubkey: e.target.value.trim() })}
                placeholder={t('screen.CoSignerProvision.agentPublicKeyPlaceholder', {}, '02abcdef…')}
            />

            <Input
                id={`${row.id}:fingerprint`}
                label={t('multisig.share.masterFingerprint', {}, 'Master fingerprint')}
                help={t('screen.MultisigCreate.helpEnterThe8CharacterFingerprintOfThe', {}, 'Enter the 8-character fingerprint of the cosigner\'s wallet, used by signers to find their key.')}
                onBlur={() => onTouch('fingerprint')}
                value={row.fingerprint}
                onChange={(e) => onChange({ fingerprint: e.target.value.trim() })}
                placeholder={t('screen.MultisigCreate.placeholder73c5da0a', {}, '73c5da0a')}
            />
            {row.fingerprintNote ? (
                <p className={`${sharedStyles.hint} ${styles.fingerprintNote}`}>{row.fingerprintNote}</p>
            ) : null}

            <Input
                id={`${row.id}:derivationPath`}
                label={t('addressList.detail.derivationPath', {}, 'Account path')}
                help={t('screen.MultisigCreate.helpEnterTheAccountPathForTheCosigners', {}, 'Enter the account path for the cosigner\'s key.')}
                onBlur={() => onTouch('derivationPath')}
                value={row.derivationPath}
                onChange={(e) => onChange({ derivationPath: e.target.value.trim() })}
                placeholder={t('screen.MultisigCreate.placeholderM4800200', {}, 'm/48\'/0\'/0\'/2\'/0/0')}
            />

            {/* Remove is red with the trash icon and spans the form column. */}
            <Button type="button" variant="danger" block icon={<Icon.TrashIcon />} onClick={onRemove} disabled={!canRemove}>{t('send.recipient.remove', {}, 'Remove')}</Button>
            </div>
        </FormSection>
    );
}

/** @typedef {{
 *   id: string,
 *   origin: 'local' | 'external-xpub' | 'external-hardware',
 *   name: string,
 *   pubkey: string,
 *   fingerprint: string,
 *   derivationPath: string,
 *   xpub: string,
 *   localSignerId: string | null,
 *   addressId: string | null,
 *   fingerprintNote?: string | null,
 * }} CosignerRow
 */

function schemeLabel(value) {
    const found = SCHEMES.find((s) => s.value === value);
    return found ? found.label : value;
}

function cosignerSummaryValue(row, addresses) {
    if (row.origin === 'local') {
        const address = addresses.find((candidate) => candidate.id === row.addressId);
        return address?.address || row.pubkey;
    }
    return row.xpub || row.pubkey;
}

function cosignerKind(origin) {
    if (origin === 'local') return t('screen.CreateBetFeedForm.you', {}, 'You');
    if (origin === 'external-hardware') return t('screen.MultisigCreate.hardware', {}, 'Hardware');
    return t('screen.MultisigCreate.someoneElse', {}, 'Someone else');
}

// The option labels stay short enough to show whole in a narrow select; the help
// tip explains each origin without crowding the field.
const ORIGIN_HINTS = {
    local: t('screen.MultisigCreate.localOriginHint', {}, 'A software account in this wallet, or a hardware wallet paired to it.'),
    'external-xpub': t('screen.MultisigCreate.walletOriginHint', {}, 'Paste the account public key from another wallet.'),
    'external-hardware': t('screen.MultisigCreate.hardwareOriginHint', {}, 'Sign through file transfer.'),
};

function originLabel(origin) {
    if (origin === 'local') return t('screen.MultisigCreate.localSigner', {}, 'Local signer');
    if (origin === 'external-xpub') return t('screen.MultisigCreate.anotherWallet', {}, 'Another wallet');
    return t('screen.MultisigCreate.externalHardware', {}, 'External hardware');
}
