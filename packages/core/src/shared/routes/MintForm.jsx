// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/g07.js';
import '../../i18n/locales/en/screens/g09.js';
import '../../i18n/locales/en/screens/g05.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/pinned21b.js';
import '../../i18n/locales/en/addressList.js';
import '../../i18n/locales/en/airdrop.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/issue.js';
import { useEffect, useMemo, useRef, useState } from 'react';
// Network and the fee selector come from the Wallet Form Standard's
// FromSection and FeeSection.
import { AddressField, AddressText, Button, ChainBadge, FormNotice, FormPage, Icon, ListPage, PageHeader, Screen, StatusMessage, useFormErrors } from '@xchain-wallet/core/ui';
// Mint is laid out on the Wallet Form Standard: From (closed), Mint (open:
// Token, Amount, Destination), Network fee, the status slot and Mint.
import {
    FeeSection,
    FormAction,
    FormFrame,
    FormSection,
    FromSection,
    joinSummaryParts,
    SummaryAddress,
    useFormSections,
} from '../components/formStandard/index.js';
import { withAdvancedOptions } from '../components/formStandard/advancedOptions.js';
import {
    registry as registryLib,
    decoder as decoderLib,
} from '@xchain-wallet/core';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/routes.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { useSettings } from '../hooks/useSettings.js';
import { useConfirmAction } from '../hooks/useConfirmAction.js';
import { prebuiltPsbtFromComposed } from '../../flows/prebuiltPsbtFromComposed.js';
import { ActionConfirmScreen } from '../components/ActionConfirmScreen.jsx';
import {
    resolvePreflightPrivacy,
} from '../../schemas/settings.js';
import { humanizeError } from '../utils/humanizeError.js';
import { AmountField } from '../components/AmountField.jsx';
import { useTokenInfo } from '../hooks/useTokenInfo.js';
import {
    compareDecimal, mintHeadroom, exceedsHeadroom, mintWindowState, mintWindowMessage,
    mintLockMessage, subtractDecimal,
} from '../utils/mintHeadroom.js';
import { amountEntryProblem, formatDisplayAmount, formatWithThousands, groupDecodedAmounts, sumDecimalStrings, tokenAmountPrecisionError } from '../utils/amountFormat.js';
import { recheckMintableRecord, tokenRecordChangedMessage } from '../utils/tokenRecordDrift.js';
import { invalidateTokenInfo } from '../utils/tokenInfoCache.js';
import { SignCredentials } from '../components/SignCredentials.jsx';
import { ResultScreen } from '../components/ResultScreen.jsx';
import { useActionForm } from '../hooks/useActionForm.js';
import {
    estimateNativeSendFee,
    estimateNativeSendFeeTiers,
    customFeeEstimate,
    displayRateToSettingsCustom,
} from '../../flows/feeEstimate.js';
import { customFeeReviewStop } from '../../flows/feeEstimate.js';
import { ContactsPickerScreen } from '../components/ContactsPickerScreen.jsx';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import { TokenField } from '../components/TokenField.jsx';
import { TokenPicker } from './TokenPicker.jsx';
import styles from './IssueTokenForm.module.css';
import { useFeeFiat } from '../hooks/useFeeFiat.js';
import { useFeeChoice } from '../hooks/useFeeChoice.js';
import { submitFailureMessage } from '../utils/submitFailureMessage.js';
import { tickerReferenceError } from '../utils/tickerGrammar.js';
import { isValidAddressForChain } from '../utils/addressValidation.js';

const chainRegistry = registryLib.defaultRegistry();

const PROTOCOL_COIN_TICKER = {
    bitcoin: 'BTC',
    litecoin: 'LTC',
    dogecoin: 'DOGE',
};

/**
 * Mint form (§40.3).
 *
 * Mints additional supply of an existing mintable token the user owns.
 * Per-mint-limit enforcement and owner checks happen at the protocol
 * layer; the form only collects ticker + amount + optional destination.
 *
 * Destination defaults to the fee-paying address when left blank;
 * protocol §MINT treats an absent DESTINATION as "credit the
 * broadcasting address," which the decoder also surfaces on the
 * review screen.
 *
 * Until the Token detail page (§40.5 context) ships, the ticker is
 * user-entered. Once Token detail exists, callers can prefill ticker
 * via a later prop.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {() => void} props.onBack
 * @param {string} [props.initialChainId]   When supplied with `initialTick`, the chain + ticker are locked (no picker / no input). Used by ManageToken so per-token actions can't operate on the wrong token.
 * @param {string} [props.initialTick]
 */
export function MintForm({ walletId, onBack, initialChainId, initialTick, initialFromAddress }) {
    const { messaging, shell } = useMessaging();
    const demoGuard = useDemoGuard(walletId, { onBack });
    const { settings } = useSettings();
    const variant = screenVariantFor(shell);

    const lockedToken = !!(initialChainId && initialTick);
    // Shared source-loading + `from` descriptor + signer dispatch (G6).
    const {
        addressesByChain,
        loadError,
        chainId,
        setChainId,
        fromAddress,
        setFromAddressId,
        chainsWithAddresses,
        descriptor,
        signerReady,
        isWatcherMode,
        isHwSource,
        hwStatus,
        onHwStatusChange,
        buildFrom,
        submit,
    } = useActionForm({
        walletId,
        action: 'MINT',
        submitMethods: { hw: 'mintAssetHw', software: 'mintToken' },
        initialChainId,
        initialFromAddress,
        lockedToken,
        noAddressMessage:
            t('screen.MintForm.noAddresses', {}, 'No addresses on any network yet. Use Receive to generate one before minting.'),
    });


    const [ticker, setTicker] = useState(initialTick || '');

    // What a MINT can carry is the token's remaining transaction, supply and
    // source-address headroom, never the minter's balance. The address cap is
    // cumulative over valid mints authored by this source, regardless of the
    // destination those mints credited.
    const tokenInfo = useTokenInfo({ chainId, tick: ticker, skip: !ticker });
    const addressCap = tokenInfo?.mintAddressMax ?? null;
    const addressReadKey = addressCap && chainId && fromAddress?.address && ticker
        ? `${chainId}\n${fromAddress.address}\n${ticker}`
        : '';
    const [addressMintRead, setAddressMintRead] = useState(
        /** @type {{ key: string, status: 'idle'|'loading'|'loaded'|'failed', amount: string | null }} */ (
            { key: '', status: 'idle', amount: null }
        ),
    );
    useEffect(() => {
        if (!addressReadKey) {
            setAddressMintRead({ key: '', status: 'idle', amount: null });
            return undefined;
        }
        let cancelled = false;
        setAddressMintRead({ key: addressReadKey, status: 'loading', amount: null });
        if (typeof messaging?.getMintedAmountForAddress !== 'function') {
            setAddressMintRead({ key: addressReadKey, status: 'failed', amount: null });
            return undefined;
        }
        messaging.getMintedAmountForAddress({
            chainId,
            address: fromAddress.address,
            tick: ticker,
        }).then((result) => {
            if (cancelled) return;
            const minted = result?.amount;
            if (compareDecimal(minted, '0') === null || compareDecimal(minted, '0') === -1) {
                throw new Error(t('screen.MintForm.mintHistoryUnreadableAmount', {}, 'Mint history returned an unreadable amount.'));
            }
            setAddressMintRead({
                key: addressReadKey,
                status: 'loaded',
                amount: String(minted).trim(),
            });
        }).catch(() => {
            if (!cancelled) {
                setAddressMintRead({ key: addressReadKey, status: 'failed', amount: null });
            }
        });
        return () => { cancelled = true; };
    }, [addressReadKey, chainId, fromAddress?.address, messaging, ticker]);
    const addressMintStatus = addressCap
        ? (addressMintRead.key === addressReadKey ? addressMintRead.status : 'loading')
        : 'idle';
    const mintedByAddress = addressMintStatus === 'loaded'
        ? addressMintRead.amount
        : (addressMintStatus === 'failed' ? '0' : null);
    const addressRoom = addressMintStatus === 'loaded'
        ? subtractDecimal(addressCap, addressMintRead.amount)
        : null;
    const maxWaitsOnAddress = addressMintStatus === 'loading';
    const headroom = useMemo(
        () => mintHeadroom({
            maxSupply: tokenInfo?.maxSupply ?? null,
            totalSupply: tokenInfo?.totalSupply ?? null,
            mintMax: tokenInfo?.mintMax ?? null,
            mintAddressMax: addressCap,
            mintedByAddress,
        }),
        [addressCap, mintedByAddress, tokenInfo],
    );
    // Nothing bounds a mint of an uncapped token with no MAX_MINT, so
    // there is no Max to offer and no number to quote; say so instead of
    // leaving a bare field that looks like a still-loading one.
    const uncapped = !!tokenInfo && headroom === null && !addressCap;

    // D-164: a token can also be un-mintable for a reason that is not a
    // quantity. `mint.js` gates on MINT_START_BLOCK and MINT_STOP_BLOCK, and
    // this form used to offer a full transaction's worth while the window was
    // shut - and then show the network's refusal of that exact amount
    // underneath it. Both blocks arrive in the same `tokenInfo` object the
    // headroom above is computed from; the only thing that was missing is the
    // tip, which the wizard already reads the same way for its callback rail.
    const [tipHeight, setTipHeight] = useState(/** @type {number | null} */ (null));
    useEffect(() => {
        if (!chainId) return undefined;
        if (typeof messaging?.getIndexerWatermark !== 'function') return undefined;
        let cancelled = false;
        messaging.getIndexerWatermark({ chainId })
            .then((r) => {
                if (!cancelled) setTipHeight(r && r.watermark != null ? Number(r.watermark) : null);
            })
            .catch(() => { if (!cancelled) setTipHeight(null); });
        return () => { cancelled = true; };
    }, [chainId, ticker, messaging, walletId]);

    const mintWindow = useMemo(
        () => mintWindowState({
            mintStartBlock: tokenInfo?.mintStartBlock ?? null,
            mintStopBlock: tokenInfo?.mintStopBlock ?? null,
            tip: tipHeight,
        }),
        [tokenInfo, tipHeight],
    );
    const windowShut = mintWindow.state === 'before' || mintWindow.state === 'closed';
    // D-167: LOCK_MINT outranks the window, because the two say different
    // things - a window opens or closed on a schedule, and this never changes.
    // Same object, same read, third bound.
    const lockNotice = mintLockMessage(tokenInfo?.locks, ticker);
    const mintBlocked = !!lockNotice || windowShut;
    const blockedNotice = lockNotice || mintWindowMessage(mintWindow, ticker);
    const [amount, setAmount] = useState('');
    const [destination, setDestination] = useState('');
    const [password, setPassword] = useState('');
    const reviewErrors = useFormErrors();
    const [tokenPickerOpen, setTokenPickerOpen] = useState(false);
    const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
    const [contactsPickerOpen, setContactsPickerOpen] = useState(false);
    const [contacts, setContacts] = useState(/** @type {any[]} */ ([]));
    // The standard sections' open state, held above every early
    // return (pickers, review) so it survives a picker page. Only Mint opens.
    const formSections = useFormSections({ from: false, mint: true, fee: false });
    // Counts Mint presses, so a section holding the error reopens
    // on every attempt even after the user closed it.
    const [reviewAttempt, setReviewAttempt] = useState(0);
    // Set by a Mint press (G22): the button is always enabled, and each
    // required field still empty then shows red with its own message.
    const [attempted, setAttempted] = useState(false);

    const coinTicker = descriptor ? PROTOCOL_COIN_TICKER[descriptor.coin] : '';
    const { formatNativeFee } = useFeeFiat({
        chainId: descriptor?.id,
        chainCoin: descriptor?.coin,
        nativeTicker: coinTicker,
        settings,
    });

    // Network fee: Low / Normal / Fast / Custom via FeeSelector; feePerKb
    // prices the broadcast (mirrors DispenserForm / SwapForm).
    const [feePick, setFeePick] = useFeeChoice(chainId);
    const feeTiers = useMemo(
        () => estimateNativeSendFeeTiers({ chainId, chainRegistry }),
        [chainId],
    );
    const feeCustomEstimate = useMemo(
        () => (feePick.mode === 'custom'
            ? customFeeEstimate({ chainId, chainRegistry, rate: Number(feePick.customRate) || 0 })
            : null),
        [chainId, feePick],
    );
    const feeEstimate = feePick.mode === 'custom'
        ? feeCustomEstimate
        : (feeTiers ? feeTiers[feePick.mode] : estimateNativeSendFee({ chainId, chainRegistry, speed: feePick.mode }));
    const feeFiat = feeEstimate ? formatNativeFee(feeEstimate.coinAmount) : null;
    const feePerKb = (feeEstimate && feeEstimate.unit
        && Number.isFinite(feeEstimate.rateValue) && feeEstimate.rateValue > 0)
        ? displayRateToSettingsCustom(feeEstimate.unit, feeEstimate.rateValue)
        : null;

    useEffect(() => {
        let cancelled = false;
        if (typeof messaging.listContacts !== 'function') return undefined;
        messaging.listContacts()
            .then((rows) => { if (!cancelled) setContacts(rows || []); })
            .catch(() => { if (!cancelled) setContacts([]); });
        return () => { cancelled = true; };
    }, [walletId, messaging]);

    const [stage, setStage] = useState(
        /** @type {'form' | 'review' | 'submitting' | 'done'} */ ('form'),
    );
    const [formError, setFormError] = useState(/** @type {string | null} */ (null));
    // An amount refusal shows under the Amount field, which takes focus, so a
    // phone shows it beside the value to fix instead of above the fold.
    const [amountError, setAmountError] = useState(/** @type {string | null} */ (null));
    // The Amount field shows the chosen token's own format (U61): "1" stays
    // "1", "1.5" pads to "1.50000000" for an 8-place token, and extra digits
    // get its own field error, which also holds the Mint button.
    const amountDivisibility = amountPlacesFor(tokenInfo);
    // The field shows its own precision error and holds the last valid
    // amount, so a press while it shows refuses here (G22: never disabled).
    const [amountPrecisionError, setAmountPrecisionError] = useState(/** @type {string | null} */ (null));
    const amountInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
    const refuseAmount = (message) => {
        setFormError(null);
        setAmountError(message);
        amountInputRef.current?.focus();
    };
    const [submitError, setSubmitError] = useState(/** @type {string | null} */ (null));
    const [result, setResult] = useState(/** @type {any | null} */ (null));
    const passwordRef = useRef(/** @type {HTMLInputElement | null} */ (null));
    const reviewInFlightRef = useRef(false);

    // §5.6 slice 2 (actionForms): mints go through the single-encode
    // confirm page (compose + tamper + sdk.preflight all host-side), hardware
    // included. Watcher mode keeps the legacy review stage: it
    // encodes, it never signs.
    const confirmAction = useConfirmAction();
    const mintConfirmSnapshotRef = useRef(null);
    const CONFIRM_MODAL_PHASES = ['preflighting', 'ready', 'signing', 'rechecking'];
    const confirmModalOpen = CONFIRM_MODAL_PHASES.includes(confirmAction.phase);
    // The modal's password field writes `password` state; the approve
    // callback reads the ref so it sees the latest keystrokes.
    const passwordValueRef = useRef('');
    passwordValueRef.current = password;

    useEffect(() => {
        if (stage === 'review') {
            setTimeout(() => passwordRef.current?.focus(), 0);
        }
    }, [stage]);

    const actionParams = useMemo(() => {
        /** @type {Record<string, string>} */
        const p = {
            VERSION: '0',
            TICK: ticker.trim(),
            AMOUNT: String(amount).trim(),
        };
        if (destination.trim()) p.DESTINATION = destination.trim();
        return p;
    }, [ticker, amount, destination]);

    const decoded = useMemo(() => {
        // residual (§5.6 slice 5): the confirm page renders the intent
        // the HOST described from the composed action string
        // (`composed.decoded`), so this local describer serves the LEGACY
        // review stage only - the watcher, demo and locked-ECDH path. It used
        // to also recompute while the confirm page was open, which was work
        // nothing read and, worse, read like the confirm surface still
        // depended on form state.
        if (stage !== 'review' && stage !== 'submitting') return null;
        return groupDecodedAmounts(decoderLib.decodeAction({
            action: 'MINT',
            params: actionParams,
            chainId: chainId || undefined,
            chainRegistry,
        }));
    }, [stage, confirmModalOpen, actionParams, chainId]);

    // Reads the token again and asks whether `amt` can still be minted from
    // `address`. Every rule of the token must be as reviewed; of the supply only
    // the room left counts, since other mints land all the time. The address's
    // own total is no part of the record, so a capped token reads it again too.
    async function recheckMint({ tick, amt, address, current, minted }) {
        const { changed, fresh } = await recheckMintableRecord({ messaging, chainId, tick, current });
        if (changed) return { refusal: tokenRecordChangedMessage(tick), record: current, minted };
        if (!fresh) return { refusal: null, record: current, minted };
        let mintedNow = minted;
        if (fresh.mintAddressMax) {
            try {
                const read = await messaging.getMintedAmountForAddress({ chainId, address, tick, fresh: true });
                if ([0, 1].includes(compareDecimal(read?.amount, '0'))) {
                    mintedNow = String(read.amount).trim();
                    const key = `${chainId}\n${address}\n${tick}`;
                    setAddressMintRead((prev) => (
                        prev.key === key ? { key, status: 'loaded', amount: mintedNow } : prev
                    ));
                }
            } catch { /* the last known total stands */ }
        }
        const room = mintHeadroom({
            maxSupply: fresh.maxSupply ?? null,
            totalSupply: fresh.totalSupply ?? null,
            mintMax: fresh.mintMax ?? null,
            mintAddressMax: fresh.mintAddressMax ?? null,
            mintedByAddress: mintedNow,
        });
        if (!exceedsHeadroom(amt, room)) return { refusal: null, record: fresh, minted: mintedNow };
        invalidateTokenInfo(chainId, tick);
        const addressLeft = subtractDecimal(fresh.mintAddressMax, mintedNow);
        return { refusal: headroomRefusal({ room, addressLeft, tick }), record: fresh, minted: mintedNow };
    }

    // Single-encode confirm (mirrors Send slice 1): compose + tamper-check +
    // pre-flight run HOST-side; Approve signs the byte-identical prebuilt
    // PSBT via mintToken.prebuiltPsbt. Reject is a calm no-op back to the
    // form; real failures land in the form error banner.
    // `reviewed` is what the Review press read: the token record and this
    // address's minted total.
    async function openConfirmModal(reviewed) {
        const from = buildFrom();
        if (!chainId || !from) return;
        const mintAmount = String(amount).trim();
        const reviewedSupply = reviewed.record?.totalSupply;
        const supplyBefore = reviewedSupply != null && compareDecimal(reviewedSupply, '0') !== null
            ? String(reviewedSupply)
            : null;
        const snapshot = {
            chainId,
            from,
            params: { ...actionParams },
            summary: {
                verb: t('routes.manageToken.mint'),
                amount: mintAmount,
                ticker: ticker.trim().toUpperCase(),
                chainId,
                direction: 'in',
                address: from.address,
                recipient: destination.trim() || undefined,
                changes: supplyBefore ? [{
                    label: t('components.confirmSummary.totalSupply'),
                    before: formatDisplayAmount(supplyBefore),
                    after: formatDisplayAmount(sumDecimalStrings([supplyBefore, mintAmount])),
                }] : [],
                networkFee: feeEstimate?.coinAmount
                    ? { amount: String(feeEstimate.coinAmount), ticker: coinTicker }
                    : undefined,
            },
            feeEstimate,
            feeFiat,
            coinTicker,
            feePerKb,
            source: fromAddress,
            isHwSource,
        };
        mintConfirmSnapshotRef.current = snapshot;
        setSubmitError(null);
        const reviewedTick = ticker.trim();
        try {
            const res = await confirmAction.confirm({
                chainId: snapshot.chainId,
                source: from.address,
                preflightOpts: {
                    mode: resolvePreflightPrivacy(settings) === 'local' ? 'local' : 'report',
                },
                compose: () => messaging.composeForConfirm(withAdvancedOptions({
                    walletId,
                    chainId: snapshot.chainId,
                    from: snapshot.from,
                    actionData: { action: 'MINT', params: snapshot.params },
                    encoderOpts: {
                        ...(snapshot.feePerKb != null ? { feePerKb: snapshot.feePerKb } : {}),
                    },
                })),
                preflight: (o) => messaging.preflight({ chainId: snapshot.chainId, ...o }),
                // §4.6: the input-liveness half of the Approve-time re-check,
                // the same one useActionConfirmFlow.run gives every migrated form.
                checkInputs: (psbtHex) => messaging.checkInputLiveness({ chainId: snapshot.chainId, psbtHex }),
                releaseEncoderInputs: (token) => messaging.releaseEncoderInputs({ token }),
                // §4.7: reserve the debited balance on the host-shared ledger,
                // so two windows cannot both approve against the same balance.
                reservationLedger: {
                    reserve: (e) => messaging.reserve(e),
                    release: (id) => messaging.releaseReservation({ id }),
                },
                // Read the token once more at Approve. The confirm page can sit
                // open while the issuer locks minting, closes the window or
                // other mints use up the headroom, and a MINT signed against the
                // reviewed record pays its fees for a refusal. A read that fails
                // proceeds, as at Review: the pre-flight is the backstop, and an
                // explorer hiccup must not block every mint.
                recheckBeforeSign: async () => (await recheckMint({
                    tick: reviewedTick,
                    amt: mintAmount,
                    address: from.address,
                    current: reviewed.record,
                    minted: reviewed.minted,
                })).refusal,
                onApprove: (_creds, composed) => submit({
                    params: snapshot.params,
                    password: passwordValueRef.current,
                    extraBase: {
                        ...(snapshot.feePerKb != null ? { feePerKb: snapshot.feePerKb } : {}),
                        // The shared mapping, envelope and deferred outputs included.
                        prebuiltPsbt: prebuiltPsbtFromComposed(composed),
                    },
                }),
            });
            setResult(res);
            setPassword('');
            setStage('done');
        } catch (err) {
            if (err && (err.reason === 'user-rejected' || err.name === 'UserRejectedError')) return;
            console.error('Mint (confirm) failed:', err); // eslint-disable-line no-console
            setFormError(submitFailureMessage(err, {
                chainId,
                coinTicker,
                fallback: humanizeError(err, 'mint').message,
            }));
        }
    }

    async function handleReview(event) {
        event.preventDefault();
        setReviewAttempt((n) => n + 1);
        setAttempted(true);
        // G22: an empty required field is marked on the field itself and
        // takes the cursor; nothing else is checked until it is filled.
        const firstMissing = !ticker.trim() ? 'mint-token'
            : (!String(amount).trim() || amountPrecisionError) ? 'mint-amount' : null;
        if (firstMissing) {
            setFormError(null);
            setTimeout(() => document.getElementById(firstMissing)?.focus(), 0);
            return;
        }
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStop) { setFormError(feeStop.formError); return; }
        if (reviewInFlightRef.current) return;
        if (!chainId || !fromAddress) {
            setFormError(t('screen.CreateOrderForm.sourceAddressRequired', {}, 'Pick a source address first.'));
            return;
        }
        const tickerError = tickerReferenceError(ticker);
        if (tickerError) {
            setFormError(tickerError);
            return;
        }
        const amt = String(amount).trim();
        // Digits, not a float: Number('.') is NaN and slips past a <= 0 test.
        const amountProblem = amountEntryProblem(amt);
        if (amountProblem === 'shape') {
            refuseAmount(t('screen.DestroyForm.writeTheAmountWithDigitsOnBothSides', {}, 'Write the amount with digits on both sides of the decimal point, such as 0.5.'));
            return;
        }
        if (amountProblem) {
            refuseAmount(t('screen.DestroyForm.amountMustBeAPositiveNumber', {}, 'Amount must be a positive number.'));
            return;
        }
        // Keep the amount within the token's on-chain decimal scale.
        const precisionError = tokenAmountPrecisionError(amt, {
            divisibility: tokenInfo?.divisibility,
            tick: ticker,
        });
        if (precisionError) {
            refuseAmount(precisionError);
            return;
        }
        setAmountError(null);
        if (destination.trim() && !isValidAddressForChain(
            destination.trim(), descriptor?.coin, descriptor?.networkKind,
        )) {
            setFormError(t(
                'screen.MintForm.invalidDestination',
                { network: descriptor?.displayName || 'this chain' },
                "Destination isn't valid for {network}.",
            ));
            return;
        }
        // Stop an over-mint here rather than three screens later.
        // The confirm page already catches it (MAX_MINT + supply-headroom
        // preflight, plus the dry run), but only behind three individual
        // "sign anyway" overrides and after the user has left this field.
        // D-164: the same reason, one bound over. A mint outside the window is
        // refused whatever its size, so stopping it here costs the user a
        // round trip they cannot win and tells them WHEN instead - the one
        // remedy the generic pre-flight sentence says does not exist
        // ("Waiting will not change this").
        if (mintBlocked) {
            setFormError(blockedNotice);
            return;
        }
        if (exceedsHeadroom(amt, headroom)) {
            setFormError(headroomRefusal({ room: headroom, addressLeft: addressRoom, tick: ticker.trim() }));
            return;
        }
        // The gates above ran on the record read when the form opened. A lock,
        // a closed window or a smaller headroom that landed since would send
        // the user to a confirm page for an action the network refuses.
        reviewInFlightRef.current = true;
        let reviewed;
        try {
            reviewed = await recheckMint({
                tick: ticker.trim(),
                amt,
                address: fromAddress.address,
                current: tokenInfo,
                minted: mintedByAddress,
            });
            if (reviewed.refusal) {
                setFormError(reviewed.refusal);
                return;
            }
        } finally {
            reviewInFlightRef.current = false;
        }
        setFormError(null);
        // Mints go straight to the single-encode confirm page instead of the
        // legacy review stage.
        if (!isWatcherMode) {
            openConfirmModal(reviewed);
            return;
        }
        setStage('review');
    }

    async function handleSubmit(event) {
        event.preventDefault();
        if (stage === 'submitting') return;
        if (!isWatcherMode && !isHwSource && !signerReady && password.length === 0) {
            setSubmitError(null);
            reviewErrors.validate({ 'mint-review-password': t('locked.enterYourPassword', undefined, 'Enter your wallet password.') });
            return;
        }
        if (!isWatcherMode && isHwSource && hwStatus !== 'available') return;
        reviewErrors.reset();
        setStage('submitting');
        setSubmitError(null);
        try {
            const res = await submit({
                params: actionParams,
                password,
                extraBase: {
                    ...(feePerKb != null ? { feePerKb } : {}),
                },
                encoderOpts: {
                    ...(feePerKb != null ? { feePerKb } : {}),
                },
            });
            setResult(res);
            setPassword('');
            setStage('done');
        } catch (err) {
            const isBadPassword = err?.name === 'InvalidPasswordError';
            setSubmitError(
                isBadPassword
                    ? t('composeMessage.incorrectPassword', {}, 'Incorrect password.')
                    : submitFailureMessage(err, {
                        chainId,
                        coinTicker,
                        fallback: err?.message || t('screen.MintForm.mintFailed', {}, 'Mint failed.'),
                    }),
            );
            setStage('review');
            if (!isWatcherMode && !isHwSource) {
                passwordRef.current?.focus();
                passwordRef.current?.select();
            }
        }
    }

    function handleBuildAnother() {
        setResult(null);
        setAttempted(false); // a fresh form opens with no G22 marks
        setSubmitError(null);
        setStage('form');
    }
        const header = (
        <PageHeader
            nested={stage === 'review' || stage === 'submitting'}
            onBack={stage === 'review'
                ? () => { setSubmitError(null); setStage('form'); }
                : onBack}
            backDisabled={stage === 'submitting'}
            title={stage === 'review' || stage === 'submitting'
                    ? t('screen.MintForm.reviewMint', {}, 'Review Mint')
                    : t('routes.manageToken.mint', {}, 'Mint')}
        />
    );
    const wrap = (children, footer = null) => (
        <Screen
            variant={variant}
            header={header}
            restoreScroll={!(stage === 'review' || stage === 'submitting')}
        >
            {children}
            {footer}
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
        return wrap(<ListPage><p className={styles.hint}>{t('addressList.detail.loading', {}, 'Loading…')}</p></ListPage>);
    }

    if (stage === 'done') {
        const txid = result?.txid || result?.broadcast?.txid;
        if (result?.psbtHex && !txid) {
            return wrap(
                <ListPage>
                    <ResultScreen
                        state="unsigned"
                        result={result}
                        onBuildAnother={handleBuildAnother}
                        onDone={onBack}
                    />
                </ListPage>,
            );
        }
        // A queued result is signed and NOT broadcast, so "Minted"
        // would claim the one thing that has not happened yet.
        if (result?.queued) {
            return wrap(
                <ListPage>
                    <ResultScreen state="signed-not-broadcast" onDone={onBack} what={t('screen.MintForm.mintLowercase', {}, 'mint')} unsaved={result.unsaved} />
                </ListPage>,
            );
        }
        return wrap(
            <ListPage>
                <h2 className={styles.successTitle}>{t('screen.MintForm.minted', {}, 'Minted')}</h2>
                {txid ? (
                    <>
                        <p className={styles.successLabel}>{t('send.txid', {}, 'Transaction ID')}</p>
                        <code className={styles.txid}>{txid}</code>
                    </>
                ) : (
                    <p className={styles.hint}>{t('issue.broadcastComplete', {}, 'Broadcast complete.')}</p>
                )}
                <div className={styles.actions}>
                    <Button variant="success" icon={<Icon.CheckIcon />} onClick={onBack}>{t('common.done', {}, 'Done')}</Button>
                </div>
            </ListPage>,
        );
    }

    if (stage === 'review' || stage === 'submitting') {
        return wrap(
            <FormPage
                demoGuard={demoGuard}
                label={t('screen.MintForm.labelReviewMint', {}, 'Review mint')}
                onSubmit={handleSubmit}
                errors={reviewErrors}
                status={(isWatcherMode || isHwSource) && submitError ? (
                    <StatusMessage variant="error">{submitError}</StatusMessage>
                ) : null}
                actions={(
                    <Button
                        type="submit"
                        variant="primary"
                        icon={<Icon.SignIcon />}
                        loading={stage === 'submitting'}
                        aria-disabled={!isWatcherMode && isHwSource && hwStatus !== 'available' ? 'true' : undefined}
                    >
                        {isWatcherMode
                            ? t('screen.MintForm.createUnsignedMint', {}, 'Create Unsigned Transaction: Mint')
                            : t('screen.MintForm.signMint', {}, 'Sign Mint')}
                    </Button>
                )}
            >
                <p className={styles.summary}>{decoded?.summary}</p>
                <dl className={styles.detailsList}>
                    <dt className={styles.detailsLabel}>{t('send.fields.chain', {}, 'Network')}</dt>
                    <dd className={styles.detailsValue}>
                        {descriptor ? <ChainBadge descriptor={descriptor} size="sm" showName={false} /> : t('screen.ListDetail.selectedNetwork', {}, 'Selected network')}
                    </dd>
                    <dt className={styles.detailsLabel}>{t('send.fields.from', {}, 'From')}</dt>
                    <dd className={styles.detailsValue}>
                        <AddressText address={fromAddress.address} />
                    </dd>
                    {(decoded?.details || []).map((d) => (
                        <DetailRow key={d.label} label={d.label} value={d.value} />
                    ))}
                    <DetailRow
                        label={t('send.networkFee', {}, 'Network fee')}
                        value={feeEstimate
                            ? t('screen.MintForm.feeEstimate', {
                                amount: feeEstimate.coinAmount,
                                ticker: coinTicker,
                                rate: feeEstimate.rate ? t('screen.MintForm.parenthesizedValue', { value: feeEstimate.rate }, ' ({value})') : '',
                                fiat: feeFiat ? t('screen.MintForm.parenthesizedValue', { value: feeFiat }, ' ({value})') : '',
                            }, '{amount} {ticker}{rate}{fiat}')
                            : t('screen.DispenserForm.feeEstimateUnavailable', {}, 'Fee estimate unavailable for this network.')}
                    />
                </dl>
                {decoded && decoded.warnings.length > 0 ? (
                    <FormNotice variant="warning" role="alert" lines={decoded.warnings} bullets />
                ) : null}
                {isWatcherMode ? (
                    <p className={styles.hint}>
                        {t('common.watcherBuildsUnsigned')}
                    </p>
                ) : (
                    <SignCredentials
                        unlocked={signerReady}
                        fromAddress={fromAddress}
                        chainId={chainId}
                        password={password}
                        onPasswordChange={(v) => {
                            setPassword(v);
                            if (submitError) setSubmitError(null);
                        }}
                        onStatusChange={onHwStatusChange}
                        passwordRef={passwordRef}
                        passwordFieldId="mint-review-password"
                        submitError={submitError}
                        disabled={stage === 'submitting'}
                        getSignerStatus={messaging.getSignerStatus}
                    />
                )}
            </FormPage>,
        );
    }

    // The confirm page renders in place of the form (an overlay modal did not
    // fit small/mobile viewports). All other form state stays intact behind it.
    if (confirmModalOpen) {
        // K6 hero and before and after, from what this form already holds:
        // the amount and token being minted, and the token's supply as read
        // for the headroom check. Balances come from the host's projection.
        const snapshot = mintConfirmSnapshotRef.current;
        const mintSummary = { ...snapshot.summary, verb: snapshot.summary.verb };
        return (
            <ActionConfirmScreen
                confirmAction={confirmAction}
                summary={mintSummary}
                screenVariant={variant}
                chainLabel={null}
                // Fallback only: the composed PSBT's exact fee wins (§5.2.5).
                feeText={snapshot.feeEstimate?.coinAmount
                    ? t('screen.MintForm.networkFee', {
                        amount: snapshot.feeEstimate.coinAmount,
                        ticker: snapshot.coinTicker,
                        fiat: snapshot.feeFiat ? t('screen.MintForm.parenthesizedValue', { value: snapshot.feeFiat }, ' ({value})') : '',
                    }, 'Network fee: {amount} {ticker}{fiat}').trim()
                    : t('common.networkFeeUnavailable', {}, 'Network fee estimate unavailable.')}
                signerReady={signerReady}
                password={password}
                onPasswordChange={setPassword}
                formatNativeFee={formatNativeFee}
                hintClassName={styles.hint}
                // Hardware swaps the password field for the device block
                // and gates Approve on the device being available (§5.1).
                hwSource={snapshot.isHwSource ? snapshot.source : null}
                hwStatus={hwStatus}
                onHwStatusChange={onHwStatusChange}
                chainId={snapshot.chainId}
                getSignerStatus={messaging.getSignerStatus}
            />
        );
    }

    if (tokenPickerOpen) {
        return (
            <TokenPicker
                // 'receive', not 'send': the send list is spendable balances,
                // which is the wrong question for MINT - you mint precisely
                // what you do NOT hold. With the send list this form could not
                // reach a mint-by-anyone token (XCHAIN on regtest/testnet), nor
                // let an issuer top up a supply they had spent to zero: the
                // picker answered "No matching balances" and there was no other
                // way in. 'receive' runs the platform-wide token discovery,
                // which is the same "meaningful at zero balance" case (D-41).
                purpose="receive"
                walletId={walletId}
                from={{ chainId, address: fromAddress?.address }}
                // MINT adds token supply; the network coin cannot be minted.
                kindFilter="tokens"
                kindLocked
                title={t('airdrop.picker.selectToken', {}, 'Select Token')}
                onSelect={(sel) => {
                    setTicker(String(sel.tick || ''));
                    // The Token field is live with a preset token too, so a
                    // pick on another chain re-targets the form.
                    if (sel.chainId) setChainId(sel.chainId);
                    setTokenPickerOpen(false);
                }}
                onBack={() => setTokenPickerOpen(false)}
            />
        );
    }

    if (sourcePickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('send.fromAddress', {}, 'From Address')}
                walletId={walletId}
                chainId={chainId}
                onChainChange={setChainId}
                onPick={(a) => {
                    setFromAddressId(a.id);
                    setSourcePickerOpen(false);
                }}
                onBack={() => setSourcePickerOpen(false)}
            />
        );
    }

    if (contactsPickerOpen) {
        return (
            <ContactsPickerScreen
                variant={variant}
                contacts={contacts}
                onPick={(entry) => {
                    setDestination(entry.address);
                    setContactsPickerOpen(false);
                }}
                onBack={() => setContactsPickerOpen(false)}
            />
        );
    }

    // Which standard section the current error belongs to, and the
    // one-line summaries of the closed sections.
    const errorSection = (() => {
        if (!formError) return null;
        if (/source address/i.test(formError)) return 'from';
        // A custom fee refusal (the review's fee stop) belongs to Network fee.
        const feeStopNow = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStopNow && feeStopNow.formError === formError) return 'fee';
        return 'mint';
    })();
    // G22 marks: shown once Mint was pressed, cleared as soon as filled.
    const tokenMark = attempted && !ticker.trim()
        ? t('screen.MintForm.pickTokenError', {}, 'Pick the token to mint.')
        : undefined;
    const amountMark = attempted && !String(amount).trim()
        ? t('screen.MintForm.enterAmountError', {}, 'Enter how much to mint.')
        : undefined;
    const sectionErrorKey = (id) => (
        errorSection === id || (id === 'mint' && (tokenMark || amountMark)) ? reviewAttempt + 1 : 0
    );
    const tickUpper = String(ticker || '').trim().toUpperCase();
    const mintSummary = joinSummaryParts([
        [amount ? formatWithThousands(amount) : null, tickUpper].filter(Boolean).join(' ') || null,
        destination.trim() ? <>{t('screen.DelegateVoteForm.to', {}, 'to')}{' '}<SummaryAddress address={destination} /></> : null,
    ]) || null;
    const sourceMissing = Boolean(addressesByChain) && !fromAddress
        && (addressesByChain[chainId] || []).length === 0;
    let mintBalanceText = blockedNotice || null;
    if (!mintBalanceText && addressRoom === '0') {
        mintBalanceText = t('screen.MintForm.addressCapReached', {}, 'This address has reached its per-address cap.');
    } else if (!mintBalanceText && headroom !== null && ticker) {
        // Quote the number alone: the Amount label already names the unit,
        // and a numeric ticker beside it reads as a second number.
        const balanceVars = {
            amount: formatWithThousands(headroom),
            cap: addressCap == null ? '' : formatWithThousands(addressCap),
            addressRoom: addressRoom == null ? '' : formatWithThousands(addressRoom),
        };
        if (addressMintStatus === 'loading') {
            mintBalanceText = t('screen.MintForm.availableWithHistoryLoading', { amount: balanceVars.amount, cap: balanceVars.cap }, '{amount} available to mint, {cap} per address in total (mint history loading)');
        } else if (addressMintStatus === 'loaded') {
            mintBalanceText = t('screen.MintForm.availableWithAddressRoom', { amount: balanceVars.amount, addressRoom: balanceVars.addressRoom }, '{amount} available to mint, {addressRoom} left for this address');
        } else if (addressMintStatus === 'failed') {
            mintBalanceText = t('screen.MintForm.availableWithAddressCap', { amount: balanceVars.amount, cap: balanceVars.cap }, '{amount} available to mint, {cap} per address in total');
        } else {
            mintBalanceText = t('screen.MintForm.availableToMint', { amount: balanceVars.amount }, '{amount} available to mint');
        }
    } else if (!mintBalanceText && addressMintStatus === 'loading') {
        mintBalanceText = t('screen.MintForm.addressCapHistoryLoading', { cap: formatWithThousands(addressCap) }, '{cap} per address in total (mint history loading)');
    } else if (!mintBalanceText && uncapped && ticker) {
        mintBalanceText = t('screen.MintForm.noSupplyCap', {}, 'No supply cap');
    }
    return wrap(
        <FormFrame
            demoGuard={demoGuard}
            label={t('screen.MintForm.labelMintTokens', {}, 'Mint tokens')}
            onSubmit={handleReview}
            status={formError ? (
                <StatusMessage variant="error">{formError}</StatusMessage>
            ) : null}
            action={(
                <FormAction
                    icon={<Icon.MintIcon />}
                    loading={confirmAction.composing}
                    disabled={confirmAction.composing}
                >{t('routes.manageToken.mint', {}, 'Mint')}</FormAction>
            )}
            from={(
                // Network and From live in the closed From section.
                // The picked token decides the network (its picker lists every
                // chain and moves the form), so Network locks once a token is set.
                <FromSection
                    {...formSections.bind('from')}
                    revealKey={sectionErrorKey('from')}
                    chainId={chainId}
                    chainIds={chainsWithAddresses.length ? chainsWithAddresses : (chainId ? [chainId] : [])}
                    chainRegistry={chainRegistry}
                    onNetworkChange={setChainId}
                    lockNetwork={Boolean(ticker)}
                    networkHelp={t('screen.MintForm.networkhelpTheChainTheMintIsRecordedOn', {}, 'The chain the mint is recorded on. Your From address and the fee are on this network.')}
                    address={fromAddress?.address || null}
                    onOpenPicker={() => setSourcePickerOpen(true)}
                    pickerLabel={t('send.source.choose', {}, 'Choose source address')}
                    addressHelp={t('screen.MintForm.addresshelpTheAddressThatSignsAndPaysFor', {}, 'The address that signs and pays for this mint. What it mints counts toward the token\'s per-address cap.')}
                    missing={sourceMissing ? (
                        <FormNotice variant="error">
                            {t('send.source.noAddress')}
                        </FormNotice>
                    ) : null}
                />
            )}
            fee={(
                <FeeSection
                    {...formSections.bind('fee')}
                    revealKey={sectionErrorKey('fee')}
                    chainId={chainId}
                    coinTicker={coinTicker}
                    tiers={feeTiers}
                    value={feePick}
                    onChange={setFeePick}
                    customEstimate={feeCustomEstimate}
                />
            )}
        >
            <FormSection
                id="mint"
                // The main section names the action without repeating
                // the Mint button's own name.
                title={t('screen.MintForm.titleTokensToMint', {}, 'Tokens to Mint')}
                icon={Icon.MintIcon}
                {...formSections.bind('mint')}
                revealKey={sectionErrorKey('mint')}
                summary={mintSummary}
            >
            {/* Always the standard Token field, even when the token arrives
                already chosen; the preset token simply fills it. */}
            {(
                <TokenField
                    id="mint-token"
                    error={tokenMark}
                    label={t('send.fields.token', {}, 'Token')}
                    help={t('screen.MintForm.helpTheTokenYouAreMintingMoreOf', {}, 'The token you are minting more of. Only tokens with public minting open are listed.')}
                    value={ticker && chainId ? { chainId, tick: ticker } : null}
                    onOpenPicker={() => setTokenPickerOpen(true)}
                />
            )}
            <AmountField
                label={t('send.fields.amount', {}, 'Amount')}
                help={t('screen.MintForm.helpHowMuchToMint', {}, 'How much to mint.')}
                amount={amount}
                tick={ticker}
                divisibility={amountDivisibility}
                id="mint-amount"
                inputRef={amountInputRef}
                error={amountError || amountMark}
                onValidationError={setAmountPrecisionError}
                onAmountFieldChange={(rawValue) => {
                    const stripped = String(rawValue).replace(/,/g, '');
                    if (stripped !== '' && !/^\d*\.?\d*$/.test(stripped)) return;
                    setAmount(stripped);
                    setAmountError(null);
                }}
                // Max is min(MAX_MINT, supply room, this address's room). While
                // the address's mint history is still loading the third cap is
                // unknown, so Max waits rather than fill an amount it may refuse.
                onMax={!mintBlocked && !maxWaitsOnAddress && headroom !== null && Number(headroom) > 0
                    ? () => { setAmount(headroom); setFormError(null); setAmountError(null); }
                    : undefined}
                maxDisabled={mintBlocked || maxWaitsOnAddress || headroom === null || Number(headroom) <= 0}
                // D-164: the window outranks the quantity. "10 available to
                // mint" over a closed window is a claim the network refuses on
                // the same screen, so the window's own sentence replaces it
                // rather than sitting beside it.
                balanceText={mintBalanceText}
            />
            <AddressField
                label={t('screen.MintForm.labelDestination', {}, 'Destination')}
                optional
                icon="contacts"
                help={t('screen.MintForm.helpLeaveBlankToMintToTheFee', {}, 'Leave blank to mint to the fee-paying address.')}
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                onIconClick={() => setContactsPickerOpen(true)}
            />
            </FormSection>
            {/* The fee selector lives in the Network fee section. */}
        </FormFrame>,
    );
}

/**
 * Why an amount over the headroom is refused, naming how much is left.
 *
 * @param {{ room: string | null, addressLeft: string | null, tick: string }} args
 */
function headroomRefusal({ room, addressLeft, tick }) {
    if (addressLeft === '0') {
        return t('screen.MintForm.addressCapReached', {}, 'This address has reached its per-address cap.');
    }
    return Number(room) > 0
        ? t('screen.MintForm.onlyAmountLeftToMint', { amount: formatWithThousands(room) }, 'Only {amount} can still be minted.')
        : t('screen.MintForm.supplyCapReached', { tick }, '{tick} is at its supply cap - no more can be minted.');
}

function DetailRow({ label, value }) {
    return (
        <>
            <dt className={styles.detailsLabel}>{label}</dt>
            <dd className={styles.detailsValue}>{value}</dd>
        </>
    );
}

/**
 * The chosen token's decimal places for the Amount field, or undefined while
 * the token record is unknown. A missing value must stay undefined: the field
 * reads Number(null) as 0 and would refuse every decimal.
 *
 * @param {{ divisibility?: unknown } | null | undefined} info
 * @returns {number | undefined}
 */
function amountPlacesFor(info) {
    const raw = info?.divisibility;
    if (raw === null || raw === undefined || raw === '') return undefined;
    const places = Number(raw);
    return Number.isInteger(places) && places >= 0 ? places : undefined;
}
