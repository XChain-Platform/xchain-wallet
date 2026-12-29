// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// SignMessageForm: §17.4 / §30.1 / G024.
//
// User-initiated message signing surface. The user picks a chain +
// address from their wallet, types a message, enters their password,
// and gets back a signature they can copy. Signing routes through
// `messaging.signMessageRequest`, which the host implements via
// `flows.signMessageFlow`.
//
// The form is presentation-only; chain + address resolution comes
// from `messaging.getAddressesByChain` (already exposed for Send /
// Receive); the actual key handling stays inside the host. Hardware
// signers are NOT supported here yet; G024's HW counterpart lives in a
// separate FOLLOWUP and will route through the signer bridge.

import { isDeviceAddressSource } from '../../schemas/constants.js';
import { t } from '../../i18n/index.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CopyButton, Icon, Input, ListPage, PageHeader, Screen, StatusMessage, Textarea } from '@xchain-wallet/core/ui';
import { registry as registryLib } from '@xchain-wallet/core';
// The Wallet Form Standard frame.
import { FormAction, FormFrame, FormSection, FromSection, useFormSections } from '../components/formStandard/index.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { useFormDraft } from '../hooks/useFormDraft.js';
import { useSettings } from '../hooks/useSettings.js';
import { getActiveNetwork } from '../../flows/effectiveNetwork.js';
import { useWalletMode } from '../hooks/useWalletMode.js';
import { isUserRejection } from '../hooks/useActionConfirmFlow.js';
import { DraftNotice } from '../components/DraftNotice.jsx';
import styles from './SignMessageForm.module.css';
import {
    hasAnyAddress,
    preferredSourceId,
    signingAddressesByChain,
    noSigningAddressMessage,
} from '../addressSelection.js';
import { pickDefaultChainId } from '../chainSelection.js';
import { readFailureMessage } from '../utils/readFailureMessage.js';
import { assertNoDeceptiveCharacters, hasHiddenControls } from '../../flows/signRiskClassifier.js';
import { SIGN_IN_CHALLENGE_PREFIX } from '../../flows/signFlows.js';
import '../../i18n/locales/en/addressPreferences.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/verifySignature.js';
import '../../i18n/locales/en/walletMenu.js';
import '../../i18n/locales/en/screens/g13.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/pinned19.js';

const chainRegistry = registryLib.defaultRegistry();

/**
 * Why a message cannot be signed, worded for the person typing it, or null
 * when it can. The signing flow refuses the same texts; naming the reason here
 * keeps the refusal from reading as a generic failure after submission.
 *
 * @param {string} message
 * @returns {string | null}
 */
export function messageRefusalReason(message) {
    if (message.startsWith(SIGN_IN_CHALLENGE_PREFIX)) {
        return t("screen.SignMessageForm.reservedLoginMessage", { prefix: SIGN_IN_CHALLENGE_PREFIX }, "Messages that start with \"{prefix}\" are reserved for Login with XChain and can't be signed here.");
    }
    if (hasHiddenControls(message)) {
        return t("screen.SignMessageForm.thisMessageHasControlCharactersThatTheSigningFormCanTSh", {}, "This message has control characters that the signing form can't show. Remove them and try again.");
    }
    try {
        assertNoDeceptiveCharacters({ message }, 'message');
    } catch {
        return t("screen.SignMessageForm.thisMessageHasInvisibleLookAlikeOrDirectionControlChara", {}, "This message has invisible, look-alike or direction-control characters, which can hide what is signed. Remove them and try again.");
    }
    return null;
}

// Only the message is typed; the chain and address start on defaults, so a
// draft without message text holds nothing the user would want back.
function hasMessageDraft(values) {
    return typeof values?.message === 'string' && values.message.trim().length > 0;
}

/**
 * @param {object} props
 * @param {string} props.walletId
 * @param {() => void} props.onBack
 */
export function SignMessageForm({ walletId, onBack }) {
    const { messaging, shell } = useMessaging();
    const signerReady = useSignerReady(walletId);
    const { settings } = useSettings();
    const { isWatcherMode } = useWalletMode();
    const variant = screenVariantFor(shell);

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    // getActiveAddresses()[chainId], loaded in the same batch as the
    // address list so the default resolves once, not fallback-then-swap.
    const [activeByChain, setActiveByChain] = useState(
        /** @type {Record<string, any> | null} */ (null),
    );
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));

    const [chainId, setChainId] = useState(/** @type {string | null} */ (null));
    const [addressId, setAddressId] = useState(/** @type {string | null} */ (null));
    const [message, setMessage] = useState('');
    const [password, setPassword] = useState('');

    const [error, setError] = useState(/** @type {string | null} */ (null));
    const [passwordError, setPasswordError] = useState(/** @type {string | null} */ (null));
    const [signature, setSignature] = useState('');
    const [signing, setSigning] = useState(false);
    const [addressPickerOpen, setAddressPickerOpen] = useState(false);
    const pendingRequestRef = useRef(null);
    // Section open state, held above the picker page and the early
    // returns so it survives a trip to the address picker.
    const formSections = useFormSections({ from: false, message: true });

    // §37 / G125: form-draft persistence. Persists chain / address /
    // message; password stays in component state only.
    // Cluster P FOLLOWUP 6: honor settings.privacy.formDraftTtlMs.
    const formDraftTtlMs = Number.isFinite(settings?.privacy?.formDraftTtlMs)
        ? Number(settings.privacy.formDraftTtlMs)
        : undefined;
    const draftNetwork = settings ? getActiveNetwork(settings) : null;
    const draft = useFormDraft({ view: 'sign-message', walletId, network: draftNetwork, ttlMs: formDraftTtlMs });
    // draftPending is true once the form may autosave: a fresh form saves at
    // once, a stored draft waits for an explicit Restore or Discard.
    const [draftPending, setDraftPending] = useState(() => !hasMessageDraft(draft.load()));
    // Settings resolve after the first render; once the network is known a draft
    // from another network reads as absent, so the form saves from then on.
    useEffect(() => {
        if (draftNetwork && !hasMessageDraft(draft.load())) setDraftPending(true);
    }, [draftNetwork]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (signature || !draftPending) return;
        if (!hasMessageDraft({ message })) {
            draft.clear();
            return;
        }
        draft.save({ chainId, addressId, message });
    }, [signature, draftPending, draft, chainId, addressId, message]);
    const restoreDraft = useCallback(() => {
        const v = draft.load();
        if (!v) { setDraftPending(true); return; }
        if (typeof v.chainId === 'string') setChainId(v.chainId);
        if (typeof v.addressId === 'string') setAddressId(v.addressId);
        if (typeof v.message === 'string') setMessage(v.message);
        setDraftPending(true);
    }, [draft]);
    const discardSavedDraft = useCallback(() => {
        draft.clear();
        setDraftPending(true);
    }, [draft]);

    // The active map and the settings read are best-effort: a host without
    // `getActiveAddresses` / `getSettings`, or one whose call fails, still
    // yields a usable form (newest-HD source, first-chain default). This
    // reads its own settings snapshot rather than the `useSettings()` one
    // above (kept for the draft TTL), so the chain default resolves in the
    // same batch as the address list instead of racing that hook's own load.
    useEffect(() => {
        let cancelled = false;
        Promise.all([
            messaging.getAddressesByChain(walletId),
            typeof messaging.getActiveAddresses === 'function'
                ? Promise.resolve(messaging.getActiveAddresses(walletId)).catch(() => ({}))
                : Promise.resolve({}),
            typeof messaging.getSettings === 'function'
                ? Promise.resolve(messaging.getSettings()).catch(() => null)
                : Promise.resolve(null),
        ])
            .then(([byChain, active, chainSettings]) => {
                if (cancelled) return;
                // The signing host holds software keys only: a hardware
                // address would take a password and then fail to sign.
                const signingByChain = Object.fromEntries(
                    Object.entries(signingAddressesByChain(byChain))
                        .map(([id, list]) => [id, list.filter((a) => !isDeviceAddressSource(a?.source))])
                        .filter(([, list]) => list.length > 0),
                );
                setAddressesByChain(signingByChain);
                setActiveByChain(active || {});
                if (Object.keys(signingByChain).length === 0) {
                    const hardwareOnly = Object.values(signingAddressesByChain(byChain)).some((list) => list.length > 0);
                    setLoadError(hardwareOnly
                        ? t("screen.SignMessageForm.trezorAndLedgerAddressesCanTSignMessagesHereYetUseASoft", {}, "Trezor and Ledger addresses can't sign messages here yet. Use a software address to sign a message.")
                        : hasAnyAddress(byChain)
                        ? noSigningAddressMessage(byChain)
                        : t("screen.SignMessageForm.noAddressesOnAnyNetworkYetUseReceiveToGenerateOneBefore", {}, "No addresses on any network yet. Use Receive to generate one before signing."));
                    return;
                }
                // `byChain` is in address-creation order, so opening on its
                // first key opened Sign message on the wallet's OLDEST chain
                // forever. Open on the last-used chain instead, ahead of the
                // first-key fallback, exactly as Send does. A restored draft
                // (restoreDraft) still overrides this afterward.
                setChainId((prev) => pickDefaultChainId(signingByChain, {
                    explicitChainId: prev,
                    settings: chainSettings,
                }));
            })
            .catch((err) => {
                if (!cancelled) setLoadError(readFailureMessage(err, t('screen.DelegateVoteForm.loadYourAddresses', undefined, 'load your addresses')));
            });
        return () => { cancelled = true; };
    }, [walletId, messaging]);

    // Default to the same address Send and every action form start on
    // whenever the chain selector changes: the chain's active address, else
    // the newest HD external, else the first remaining record. A dispenser-
    // delegated address is never the default; the user can still pick it.
    useEffect(() => {
        if (!chainId || !addressesByChain || !activeByChain) return;
        const addrs = addressesByChain[chainId] || [];
        if (addrs.length === 0) {
            setAddressId(null);
            return;
        }
        const own = addrs.filter((a) => a.role !== 'dispenser');
        setAddressId((current) => (
            addrs.some((address) => address.id === current)
                ? current
                : preferredSourceId(own, activeByChain[chainId]) || own[0]?.id || addrs[0].id
        ));
    }, [chainId, addressesByChain, activeByChain]);

    const chainIds = useMemo(() => {
        if (!addressesByChain) return [];
        return Object.keys(addressesByChain)
            .filter((id) => (addressesByChain[id] || []).length > 0);
    }, [addressesByChain]);

    const addressOptions = useMemo(() => {
        if (!chainId || !addressesByChain) return [];
        return addressesByChain[chainId] || [];
    }, [chainId, addressesByChain]);

    const selectedAddress = useMemo(
        () => addressOptions.find((a) => a.id === addressId) || null,
        [addressOptions, addressId],
    );

    function applySigned(result) {
        setSignature(result?.signature || '');
        pendingRequestRef.current = null;
        setPassword('');
        setPasswordError(null);
        draft.clear();
        setDraftPending(false);
    }

    function clearSignature() {
        if (!signature) return;
        setSignature('');
        setDraftPending(true);
    }

    function handleSignFailure(err, request) {
        if (pendingRequestRef.current === request) pendingRequestRef.current = null;
        if (isUserRejection(err)) return;
        if (err?.name === 'InvalidPasswordError') {
            setPassword('');
            setPasswordError(t("composeMessage.incorrectPassword", {}, "Incorrect password."));
            return;
        }
        setError(readFailureMessage(err, t("screen.SignMessageForm.signThisMessage", {}, "sign this message")));
    }

    function handleSubmit(event) {
        event.preventDefault();
        if (signing || pendingRequestRef.current) return;
        setError(null);
        setPasswordError(null);
        if (!chainId) { setError(t("screen.SignMessageForm.pickANetwork", {}, "Pick a network.")); return; }
        if (!addressId || !selectedAddress) { setError(t("screen.SignMessageForm.pickAnAddress", {}, "Pick an address.")); return; }
        if (message.length === 0) { setError(t("screen.SignMessageForm.typeAMessageToSign", {}, "Type a message to sign.")); return; }
        const refusal = messageRefusalReason(message);
        if (refusal) { setError(refusal); return; }
        if (typeof messaging.signMessageRequest !== 'function') {
            setError(t('screen.SignMessageForm.signingUnavailable', undefined, "Message signing isn't available in this app."));
            return;
        }
        if (!signerReady && password.length === 0) {
            setPasswordError(t("locked.enterYourPassword", {}, "Enter your wallet password."));
            return;
        }
        const request = Object.freeze({
            walletId,
            addressId,
            password,
            message,
        });
        pendingRequestRef.current = request;
        setSigning(true);
        void Promise.resolve(messaging.signMessageRequest(request))
            .then(applySigned)
            .catch((err) => handleSignFailure(err, request))
            .finally(() => setSigning(false));
    }

    const header = (
        <PageHeader onBack={onBack} backDisabled={signing} title={t("screen.SignMessageForm.signMessage", {}, "Sign Message")} />
    );

    if (isWatcherMode) {
        return (
            <Screen variant={variant} header={header}>
                <ListPage>
                    <StatusMessage variant="status">{t('screen.SignMessageForm.watchOnlyCannotSign', undefined, "This watch-only wallet can't sign messages. Open the message on your offline signer to sign it.")}</StatusMessage>
                </ListPage>
            </Screen>
        );
    }

    if (loadError) {
        return (
            <Screen variant={variant} header={header}>
                <ListPage>
                    <StatusMessage variant="error">{loadError}</StatusMessage>
                </ListPage>
            </Screen>
        );
    }

    const draftBanner = draft.hasDraft() && !draftPending && !signature ? (
        <DraftNotice
            onRestore={restoreDraft}
            onDiscard={discardSavedDraft}
        >{t("screen.SignMessageForm.youHaveAnUnfinishedMessageDraft", {}, "You have an unfinished message draft.")}</DraftNotice>
    ) : null;

    // The closed Message summary is the message's first line.
    const messageSummary = message.trim() ? message.trim().split('\n')[0] : t("addressPreferences.notSet", {}, "Not set");

    // The Wallet Form Standard. "Signing with" (closed) holds the Network and
    // the signing address; Message (open) holds the message, signature and
    // password; notices sit above Sign message. While signing, FromSection's
    // disabled prop locks both fields.
    const formBody = (
        <FormFrame
            label={t("walletMenu.row.signMessage", {}, "Sign message")}
            onSubmit={handleSubmit}
            lead={draftBanner}
            status={error ? <StatusMessage variant="error">{error}</StatusMessage> : null}
            action={(
                <FormAction
                    icon={<Icon.SignIcon />}
                    loading={signing}
                    disabled={signing}
                >
                    {signing ? t("screen.SignMessageForm.signing", {}, "Signing…") : t("screen.SignMessageForm.signMessage", {}, "Sign Message")}
                </FormAction>
            )}
            from={(
                <FromSection
                    {...formSections.bind('from')}
                    title={t("components.confirmActionModal.signingWith", {}, "Signing with")}
                    chainId={chainId}
                    chainIds={chainIds}
                    chainRegistry={chainRegistry}
                    disabled={signing}
                    onNetworkChange={(nextChainId) => {
                        setAddressId(null);
                        setChainId(nextChainId);
                        clearSignature();
                        if (error) setError(null);
                    }}
                    networkHelp={t("screen.SignMessageForm.theNetworkForTheAddressWhoseKeySignsThisMessageChanging", {}, "The network for the address whose key signs this message. Changing it also changes the available signing addresses.")}
                    address={selectedAddress?.address || null}
                    addressLabel={t("components.confirmActionModal.signingAddress", {}, "Signing address")}
                    addressHelp={t("screen.SignMessageForm.theAddressWhoseKeySignsTheMessageAnyoneCanCheckTheSigna", {}, "The address whose key signs the message. Anyone can check the signature against this address.")}
                    onOpenPicker={() => setAddressPickerOpen(true)}
                    pickerLabel={t("screen.SignMessageForm.chooseAddress", {}, "Choose address")}
                    // Only once the list has loaded and this network has none,
                    // so a slow read never opens the section for good.
                    missing={addressesByChain && chainId && addressOptions.length === 0 ? (
                        <StatusMessage variant="error">{t("screen.SignMessageForm.noAddressOnThisNetworkCanSignMessages", {}, "No address on this network can sign messages.")}</StatusMessage>
                    ) : null}
                />
            )}
        >
            <FormSection id="message" title={t("verifySignature.message", {}, "Message")} icon={Icon.MessageIcon} {...formSections.bind('message')} summary={messageSummary}>
            <Textarea
                id="sign-message-text"
                label={t("verifySignature.message", {}, "Message")}
                help={t("screen.SignMessageForm.theExactTextToSignAnyChangeToItEvenASpaceMakesTheSignat", {}, "The exact text to sign. Any change to it, even a space, makes the signature fail to verify.")}
                value={message}
                disabled={signing}
                onChange={(e) => {
                    setMessage(e.target.value);
                    clearSignature();
                    if (error) setError(null);
                }}
                placeholder={t("screen.SignMessageForm.typeTheMessageYouWantToSign", {}, "Type the message you want to sign…")}
                rows={5}
                aria-label={t("verifySignature.message", {}, "Message")}
            />
            <div className={styles.signatureField}>
                <div className={styles.signatureLabelRow}>
                    <span className={styles.signatureLabel}>{t("verifySignature.signature", {}, "Signature")}</span>
                </div>
                <div
                    className={styles.signatureBox}
                    role="textbox"
                    aria-label={t("verifySignature.signature", {}, "Signature")}
                    aria-readonly="true"
                >
                    {signature ? (
                        <span className={styles.signatureCopy}>
                            <CopyButton
                                value={signature}
                                label={t("screen.SignMessageForm.copySignature", {}, "Copy Signature")}
                                iconOnly
                            />
                        </span>
                    ) : null}
                    <pre
                        className={signature ? styles.signatureText : styles.signaturePlaceholder}
                        dir="ltr"
                    >
                        {signature || t("screen.SignMessageForm.theSignatureAppearsHereAfterYouSign", {}, "The signature appears here after you sign.")}
                    </pre>
                </div>
            </div>
            {!signerReady ? (
                <Input
                    id="sign-message-password"
                    type="password"
                    label={t("common.password", {}, "Password")}
                    help={t("screen.SignMessageForm.passwordHelp", {}, "Your wallet password. It unlocks the key that signs this message and isn't stored.")}
                    value={password}
                    error={passwordError}
                    autoComplete="current-password"
                    disabled={signing}
                    onChange={(event) => {
                        setPassword(event.target.value);
                        if (passwordError) setPasswordError(null);
                        if (error) setError(null);
                    }}
                />
            ) : null}
            </FormSection>
        </FormFrame>
    );

    if (addressPickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t("screen.SignMessageForm.signWithAddress", {}, "Sign with Address")}
                walletId={walletId}
                chainId={chainId}
                onChainChange={(nextChainId) => {
                    setAddressId(null);
                    setChainId(nextChainId);
                    clearSignature();
                    if (error) setError(null);
                }}
                onPick={(address) => {
                    setAddressId(address.id);
                    clearSignature();
                    setAddressPickerOpen(false);
                    if (error) setError(null);
                }}
                onBack={() => setAddressPickerOpen(false)}
            />
        );
    }

    return (
        <Screen variant={variant} header={header}>
            {formBody}
        </Screen>
    );
}
