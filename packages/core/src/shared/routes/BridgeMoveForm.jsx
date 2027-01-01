// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// The source Network, From and the fee selector come from the
// standard FromSection and FeeSection.
import { AddressField, AddressText, Button, ChainBadge, FormNotice, FormPage, Icon, NetworkField, PageHeader, Screen, StatusMessage, useFormErrors } from '@xchain-wallet/core/ui';
// The Wallet Form Standard frame (From, main section, Memo, Network
// fee, status slot, one action).
import {
    FeeSection,
    FormAction,
    FormFrame,
    FormSection,
    FromSection,
    MemoSection,
    SummaryAddress,
    joinSummaryParts,
    useFormSections,
} from '../components/formStandard/index.js';
import { registry as registryLib } from '@xchain-wallet/core';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { AmountField } from '../components/AmountField.jsx';
import { TokenField } from '../components/TokenField.jsx';
import { TokenPicker } from './TokenPicker.jsx';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import { SignCredentials, isHwSource } from '../components/SignCredentials.jsx';
// The Fees card and its pay-in-native switch render inside FeeSection.
import { ResultScreen } from '../components/ResultScreen.jsx';
import { ActionConfirmScreen, ActionWarningsCard } from '../components/ActionConfirmScreen.jsx';
import { useTickBalance } from '../hooks/useTickBalance.js';
import { useTokenInfo } from '../hooks/useTokenInfo.js';
import { useNativeFee } from '../hooks/useNativeFee.js';
import { useProtocolFeeQuote } from '../hooks/useProtocolFeeQuote.js';
import { useFeeSchedule } from '../hooks/useFeeSchedule.js';
import { baseItemFeeFromSchedule } from '../../flows/scheduleFee.js';
import { normalizeProtocolFee } from '../../flows/protocolFeeRow.js';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { useWalletMode } from '../hooks/useWalletMode.js';
import { useActionConfirmFlow, useConfirmSubmit, isUserRejection } from '../hooks/useActionConfirmFlow.js';
import { activeSourceId, externalIndexOf } from '../addressSelection.js';
import { isUnlinkedDeviceAddress } from '../../schemas/constants.js';
import { submitFailureMessage } from '../utils/submitFailureMessage.js';
import { formatWithThousands, tokenAmountPrecisionError } from '../utils/amountFormat.js';
import { addressValidationError, isValidAddressForChain } from '../utils/addressValidation.js';
import { targetBlockSecondsForCoin } from '../utils/blockDateEstimate.js';
import { MAX_MEMO_LENGTH, memoLengthError } from '../utils/memoLimit.js';
import { invalidateTokenInfo } from '../utils/tokenInfoCache.js';
import { tickerReferenceError } from '../utils/tickerGrammar.js';
import { coinFromChainId } from '../components/BalanceList.jsx';
import { tickerForCoin } from '../../registry/coinTicker.js';
import {
    estimateNativeSendFee,
    estimateNativeSendFeeTiers,
    customFeeEstimate,
    displayRateToSettingsCustom,
} from '../../flows/feeEstimate.js';
import { customFeeReviewStop } from '../../flows/feeEstimate.js';
import {
    GAS_TICK,
    bridgeLegFor,
    bridgeChainsList,
    bridgeDestinationError,
    bridgeDisplayTick,
    belowFeeWarning,
    quotedProtocolFee,
    xbridgeActionString,
    compareDecimal,
} from './BridgeTick.js';
import styles from './IssueTokenForm.module.css';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/common.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/governance.js';
import '../../i18n/locales/en/screens/g03.js';
import '../../i18n/locales/en/screens/g05.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/g13.js';
import '../../i18n/locales/en/screens/pinned15.js';
import '../../i18n/locales/en/screens/pinned22.js';
import '../../i18n/locales/en/send.js';

const chainRegistry = registryLib.defaultRegistry();

// How long the fee quote waits after the last keystroke. Same 400 ms
// useTickBalance settles on: long enough that typing an amount does not fan a
// request per character, short enough that the warning is on screen before the
// user reaches the button.

// Mirror the platform's factory confirmation depths so the form can explain
// the normal wait before submission. Token MIN_DEPTH may only raise this floor.
const PLATFORM_CONFIRMATION_DEPTH_BY_COIN = Object.freeze({
    bitcoin: 6,
    litecoin: 12,
    dogecoin: 60,
});

/**
 * BridgeMoveForm: "move XCHAIN to Dogecoin / back to Bitcoin", generalized to
 * any bridgeable token (xchain-bridge.md section 13 wallet row, base row 10;
 * xchain-token-bridge.md section 9).
 *
 * What makes this different from every other authoring form in the wallet, and
 * what the whole screen is shaped around: a bridge leg is IRREVERSIBLE and
 * lands on a chain this screen cannot see. The SDK's own describer says so in
 * as many words ("the credit cannot be undone or redirected"), so:
 *
 *   - the destination starts with the user's own account on the other chain,
 *     but accepts any address that validates for that destination network. A
 *     typo is an unrecoverable loss with no counterparty to ask, so the field is
 *     checked live and the move is refused until it is valid;
 *   - a chain the wallet holds no address on is not offered as a destination at
 *     all, and says why;
 *   - the leg (lock or burn) is derived from the asset, never chosen: locking
 *     happens on the origin chain, burning everywhere else. A v0 composed on the
 *     wrong chain is refused after the miner fee is already spent;
 *   - the amount is checked against the REAL protocol fee, quoted from the venue
 *     for these exact bytes (base D13 ruled no dust floor in consensus, so the
 *     wallet is the only thing that can warn).
 *
 * The pending display (D4 / D61) lives on the done stage: from the moment the
 * source leg is broadcast the move is IN FLIGHT, and the destination credit
 * arrives only after the federation has seen the source leg confirmed to depth
 * and signed it. The exact depth is consensus configuration that changes without
 * the wallet (the hub's `coins.resolveConfirmations`, raised per token by the
 * issuer's MIN_DEPTH), so this states the rule and shows the number only when it
 * actually holds one, the same discipline protocolFeeRow.js applies to fees.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {string} [props.accountId]
 * @param {string} [props.initialChainId]
 * @param {string} [props.initialTick]
 * @param {() => void} props.onBack
 */
export function BridgeMoveForm({ walletId, accountId, initialChainId, initialTick, onBack }) {
    const { messaging, shell } = useMessaging();
    const demoGuard = useDemoGuard(walletId, { onBack });
    const signerReady = useSignerReady(walletId);
    const variant = screenVariantFor(shell);
    const { isWatcherMode } = useWalletMode();

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    const [activeByChain, setActiveByChain] = useState(/** @type {Record<string, any>} */ ({}));
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));

    const [sourceChainId, setSourceChainId] = useState(
        /** @type {string | null} */ (initialChainId || null),
    );
    const [destChainId, setDestChainId] = useState(/** @type {string | null} */ (null));
    const [fromAddressId, setFromAddressId] = useState(/** @type {string | null} */ (null));
    const [tick, setTick] = useState(initialTick || GAS_TICK);
    const [amount, setAmount] = useState('');
    const [amountInputError, setAmountInputError] = useState(/** @type {string | null} */ (null));
    const [memo, setMemo] = useState('');
    const [password, setPassword] = useState('');

    const [destAddress, setDestAddress] = useState('');
    const destPrefillRef = useRef('');
    const [tokenPickerOpen, setTokenPickerOpen] = useState(false);
    const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
    const [destPickerOpen, setDestPickerOpen] = useState(false);

    // The form error standard: a Review press lists every problem in one
    // notice at the top and outlines each failing field; a field clears when
    // it changes. Refusals with no field (sign, network) go through form.fail.
    const form = useFormErrors();
    // The standard sections' open state, held above the picker pages
    // (early returns) so it survives them, and the section the last press
    // refusal belongs to, so that section reopens with it.
    const formSections = useFormSections({ from: false, main: true, memo: false, fee: false });
    const [errorSection, setErrorSection] = useState(/** @type {'from' | 'main' | 'fee' | null} */ (null));
    const [result, setResult] = useState(/** @type {any | null} */ (null));
    const [stage, setStage] = useState(/** @type {'form' | 'submitting' | 'done'} */ ('form'));
    const [hwStatus, setHwStatus] = useState('idle');
    const passwordRef = useRef(/** @type {HTMLInputElement | null} */ (null));
    const submitInFlightRef = useRef(false);
    const onHwStatusChange = useCallback(({ status }) => setHwStatus(status), []);

    useEffect(() => {
        let cancelled = false;
        Promise.all([
            messaging.getAddressesByChain(walletId, accountId),
            typeof messaging.getActiveAddresses === 'function'
                ? messaging.getActiveAddresses(walletId, accountId)
                : Promise.resolve({}),
        ])
            .then(([byChain, active]) => {
                if (cancelled) return;
                setAddressesByChain(byChain || {});
                setActiveByChain(active || {});
                const chains = chainsWithAddresses(byChain);
                if (chains.length === 0) {
                    setLoadError(t('screen.BridgeMoveForm.noAddresses', {}, 'No addresses on any network yet. Use Receive to create one before moving anything across the bridge.'));
                    return;
                }
                setSourceChainId((current) => (current && chains.includes(current) ? current : chains[0]));
            })
            .catch(() => {
                if (!cancelled) setLoadError(t('screen.BridgeMoveForm.loadAddressesError', undefined, "Couldn't load your addresses. Try again."));
            });
        return () => { cancelled = true; };
    }, [walletId, accountId, messaging]);

    // Source address: the chain's active address, else the newest external HD
    // index, the selection every other authoring form makes.
    useEffect(() => {
        if (!addressesByChain || !sourceChainId) {
            setFromAddressId(null);
            return;
        }
        const addrs = (addressesByChain[sourceChainId] || [])
            .filter((address) => !isUnlinkedDeviceAddress(address));
        const activeId = activeSourceId(addrs, activeByChain[sourceChainId]);
        if (activeId) { setFromAddressId(activeId); return; }
        const hd = addrs.filter((a) => a.source === 'hd' && externalIndexOf(a.derivationPath) !== null);
        const pool = hd.length > 0 ? hd : addrs;
        if (pool.length === 0) { setFromAddressId(null); return; }
        const sorted = [...pool].sort(
            (a, b) => (externalIndexOf(b.derivationPath) ?? -1) - (externalIndexOf(a.derivationPath) ?? -1),
        );
        setFromAddressId(sorted[0].id);
    }, [sourceChainId, addressesByChain, activeByChain]);

    const fromAddress = useMemo(() => {
        if (!addressesByChain || !fromAddressId || !sourceChainId) return null;
        return (addressesByChain[sourceChainId] || []).find((a) => a.id === fromAddressId) || null;
    }, [addressesByChain, fromAddressId, sourceChainId]);

    const sourceDescriptor = sourceChainId ? chainRegistry.get(sourceChainId) : null;
    const destDescriptor = destChainId ? chainRegistry.get(destChainId) : null;
    const sourceCoin = sourceDescriptor ? tickerForCoin(sourceDescriptor.coin) : '';
    const destCoin = destDescriptor ? tickerForCoin(destDescriptor.coin) : '';

    const leg = useMemo(
        () => bridgeLegFor({ tick, sourceCoin }),
        [tick, sourceCoin],
    );
    const shown = bridgeDisplayTick(tick, sourceCoin);

    // Candidate destinations: every chain on the SAME network kind that this
    // wallet can receive on, minus the source. Network kind matters because a
    // mainnet lock cannot credit a regtest ledger, and the registry is the only
    // thing that knows which is which.
    const destChainIds = useMemo(() => {
        if (!addressesByChain || !sourceDescriptor) return [];
        return chainsWithAddresses(addressesByChain)
            .filter((cid) => cid !== sourceChainId)
            .filter((cid) => chainRegistry.get(cid)?.networkKind === sourceDescriptor.networkKind);
    }, [addressesByChain, sourceChainId, sourceDescriptor]);

    // A burn has exactly one destination (the origin chain holds the escrow),
    // so the picker does not offer a choice that does not exist.
    const offeredDestChainIds = useMemo(() => {
        if (!leg.fixedDestination) return destChainIds;
        return destChainIds.filter((cid) => tickerForCoin(chainRegistry.get(cid)?.coin) === leg.fixedDestination);
    }, [destChainIds, leg.fixedDestination]);

    useEffect(() => {
        setDestChainId((current) => {
            if (current && offeredDestChainIds.includes(current)) return current;
            return offeredDestChainIds[0] || null;
        });
    }, [offeredDestChainIds]);

    // Prefill from the wallet's own account without replacing an address the
    // user typed or picked while the newest-address lookup was in flight.
    useEffect(() => {
        if (!destChainId) return undefined;
        const known = (addressesByChain?.[destChainId] || [])[0];
        const previousPrefill = destPrefillRef.current;
        const applyPrefill = (address) => {
            if (!address) return;
            setDestAddress((current) => {
                if (current && current !== previousPrefill) return current;
                destPrefillRef.current = address;
                return address;
            });
        };
        if (typeof messaging.getNewestAddress !== 'function') {
            applyPrefill(known?.address);
            return undefined;
        }
        let cancelled = false;
        messaging.getNewestAddress(walletId, destChainId, accountId)
            .then((rec) => {
                if (cancelled) return;
                applyPrefill(rec?.address || known?.address);
            })
            .catch(() => { if (!cancelled) applyPrefill(known?.address); });
        return () => { cancelled = true; };
    }, [walletId, accountId, destChainId, addressesByChain, messaging]);

    const balance = useTickBalance({
        messaging, walletId, accountId, chainId: sourceChainId, address: fromAddress?.address, tick,
    });

    // The issuer's opt-in, read off the origin row. Null when the venue does not
    // carry the field, and a null is NOT an opt-out: the form then makes no
    // claim about bridgeability and lets consensus answer.
    const tokenInfo = useTokenInfo({
        chainId: sourceChainId,
        tick,
        skip: !tick || tick.toUpperCase() === GAS_TICK,
    });
    const bridgeChains = useMemo(
        () => bridgeChainsList(tokenInfo?.bridgeChains ?? tokenInfo?.bridge_chains ?? null),
        [tokenInfo],
    );
    const minDepth = readMinDepth(tokenInfo);
    const requiredDepth = requiredBridgeDepth(sourceDescriptor, minDepth);

    const nativeFee = useNativeFee(sourceChainId, { messaging, chainId: sourceChainId });
    const [feePick, setFeePick] = useState(
        /** @type {{ mode: 'low'|'normal'|'fast'|'custom', customRate?: number }} */ ({ mode: 'normal' }),
    );
    const feeTiers = useMemo(
        () => estimateNativeSendFeeTiers({ chainId: sourceChainId, chainRegistry }),
        [sourceChainId],
    );
    const feeCustomEstimate = useMemo(
        () => (feePick.mode === 'custom'
            ? customFeeEstimate({ chainId: sourceChainId, chainRegistry, rate: Number(feePick.customRate) || 0 })
            : null),
        [sourceChainId, feePick],
    );
    const feeEstimate = feePick.mode === 'custom'
        ? feeCustomEstimate
        : (feeTiers ? feeTiers[feePick.mode] : estimateNativeSendFee({ chainId: sourceChainId, chainRegistry, speed: feePick.mode }));
    const feePerKb = (feeEstimate && feeEstimate.unit
        && Number.isFinite(feeEstimate.rateValue) && feeEstimate.rateValue > 0)
        ? displayRateToSettingsCustom(feeEstimate.unit, feeEstimate.rateValue)
        : null;

    // The wire params, named once so the confirm lane, the watcher lane and the
    // fee quote all price the same bytes.
    const actionParams = useMemo(() => {
        if (!leg.version) return null;
        const amt = String(amount).trim();
        const destination = String(destAddress).trim();
        const m = memo.trim();
        const base = { VERSION: leg.version, ...(m ? { MEMO: m } : {}) };
        if (leg.version === '0') {
            return { ...base, DEST_COIN: destCoin, DEST_ADDRESS: destination, AMOUNT: amt };
        }
        if (leg.version === '1') {
            return { ...base, BTC_ADDRESS: destination, AMOUNT: amt };
        }
        if (leg.version === '3') {
            return {
                ...base, TICK: tick.trim(), DEST_COIN: destCoin, DEST_ADDRESS: destination, AMOUNT: amt,
            };
        }
        return {
            ...base, TICK: tick.trim(), ORIGIN_ADDRESS: destination, AMOUNT: amt,
        };
    }, [leg.version, destCoin, destAddress, amount, memo, tick]);

    // The REAL protocol fee for these exact bytes, from the venue's own
    // /feequote through the host re-quote lane. Not a constant: the gas schedule
    // and GAS_PRICE are consensus configuration that moves without the wallet,
    // and a stale copy would go on lying confidently (protocolFeeRow.js).
    const actionString = actionParams ? xbridgeActionString(actionParams) : null;
    const { quote: protocolFeeQuote, pending: protocolFeePending } = useProtocolFeeQuote({
        messaging,
        chainId: sourceChainId,
        source: fromAddress?.address,
        actionString,
        enabled: Boolean(actionString),
    });
    const feeQuote = quotedProtocolFee(protocolFeeQuote);
    // XBRIDGE pays one flat fee, GAS_SCHEDULE.XBRIDGE_BASE, for every
    // user-broadcast version (xchain-indexer actions/xbridge/index.js), so
    // until the form is complete enough to quote, the Fees section shows it
    // from the venue's own published schedule (read once per chain), never a
    // copy in the wallet. The live quote takes over once it answers.
    const feeSchedule = useFeeSchedule({ messaging, chainId: sourceChainId });
    const scheduleBridgeFee = useMemo(
        () => baseItemFeeFromSchedule(feeSchedule, { baseKey: 'XBRIDGE_BASE' }),
        [feeSchedule],
    );
    const liveBridgeFeeKnown = normalizeProtocolFee(protocolFeeQuote).known;
    const bridgeFeeQuote = liveBridgeFeeKnown ? protocolFeeQuote : (scheduleBridgeFee || protocolFeeQuote);
    const bridgeFeePending = liveBridgeFeeKnown || scheduleBridgeFee ? false : protocolFeePending;

    const noDestinationAccount = destChainIds.length === 0;
    const requiredDestinationMissing = destChainIds.length > 0
        && offeredDestChainIds.length === 0
        && !!leg.fixedDestination;
    const destinationUnavailable = noDestinationAccount || requiredDestinationMissing;
    const destinationError = useMemo(() => {
        if (!sourceCoin || !destCoin) return null;
        const error = bridgeDestinationError({
            tick, sourceCoin, destCoin, bridgeChains,
        });
        return error
            ? t('screen.BridgeMoveForm.destinationUnsupported', undefined, "This token can't move to the selected destination network.")
            : null;
    }, [tick, sourceCoin, destCoin, bridgeChains]);

    const overBalanceError = useMemo(() => {
        const amt = String(amount).trim();
        if (!amt || balance === null) return null;
        const cmp = compareDecimal(amt, balance);
        if (cmp === null || cmp <= 0) return null;
        return t('screen.BridgeMoveForm.sourceBalanceError', {
            balance: formatWithThousands(balance),
            token: shown.label,
        }, "You hold {balance} {token} at the source address. A bridge move can't be partly funded: reduce the amount or move a different token.");
    }, [amount, balance, shown.label, sourceDescriptor, sourceChainId]);

    const amountError = useMemo(() => {
        const value = String(amount).trim();
        if (!value) return null;
        if (compareDecimal(value, '0') !== 1) return t('screen.BridgeMoveForm.positiveAmount', {}, 'Enter a positive amount to move.');
        return tokenAmountPrecisionError(value, {
            divisibility: tick.toUpperCase() === GAS_TICK ? 8 : tokenInfo?.divisibility,
            tick: shown.label,
        });
    }, [amount, shown.label, tick, tokenInfo?.divisibility]);

    const sourceAddressError = fromAddress
        ? addressValidationError(fromAddress.address, sourceDescriptor)
        : sourceChainId && (addressesByChain?.[sourceChainId] || []).length > 0
            ? t('screen.BridgeMoveForm.noUsableSource', {}, 'No usable source address is available. Choose another source address.')
            : null;
    const destinationAddressValid = !!destAddress
        && !!destDescriptor?.coin
        && !!destDescriptor?.networkKind
        && isValidAddressForChain(destAddress, destDescriptor.coin, destDescriptor.networkKind);
    const destinationAddressError = destAddress && !destinationAddressValid
        ? addressValidationError(destAddress, destDescriptor)
        : null;
    const tokenError = tick.toUpperCase() === GAS_TICK
        ? null
        : tickerReferenceError(tick, { noun: t('send.fields.token', {}, 'Token'), allowRef: true });
    const memoError = memo.includes('|') || memo.includes(';')
        ? t('screen.pinned22.memoDelimiter', undefined, "Memo can't contain \"|\" or \";\".")
        : memoLengthError(memo.trim());

    const feeWarning = useMemo(
        () => belowFeeWarning({ amount, fee: feeQuote, tick: shown.label }),
        [amount, feeQuote, shown.label],
    );

    const blockingError = leg.reason
        || sourceAddressError
        || destinationAddressError
        || tokenError
        || destinationError
        || amountError
        || overBalanceError
        || memoError
        || null;

    // A refusal from a Review press describes the values it was pressed on. A
    // field entry clears when that field changes (the kit does it, the From
    // and Fees sections and the Move to field included, through their
    // formErrorKey); the form-level refusal clears when what it describes changes.
    useEffect(() => { form.clear('form'); }, [actionParams, fromAddressId, feePerKb, nativeFee.flag]);
    // The live check of the current values shows first; a press refusal is
    // only the list at the top.
    const pressError = form.hasErrors;

    const actionConfirm = useActionConfirmFlow({ messaging, walletId });
    const passwordValueRef = useRef('');
    passwordValueRef.current = password;
    const hw = isHwSource(fromAddress);
    // XBRIDGE has no dedicated host submit handler and does not need one: the
    // generic `action.advanced` lane takes an (action, params) pair and runs the
    // same SDK validator, encoder and signer. Adding a bespoke `action.bridge`
    // would be a third copy of that plumbing for no behaviour, and the host is
    // outside this surface anyway.
    const submitConfirmed = useConfirmSubmit({
        messaging,
        isHw: hw,
        signerId: fromAddress?.signerId,
        passwordRef: passwordValueRef,
        software: 'advancedAction',
        hardware: 'advancedActionHw',
    });

    async function openConfirmScreen() {
        const from = {
            address: fromAddress.address,
            publicKey: fromAddress.publicKey,
            derivationPath: fromAddress.derivationPath,
            addressId: fromAddress.id,
            source: fromAddress.source,
            signerId: fromAddress.signerId,
        };
        form.clear('form');
        try {
            const r = await actionConfirm.run({
                chainId: sourceChainId,
                from,
                actionData: { action: 'XBRIDGE', params: actionParams },
                encoderOpts: {
                    payFeeInNativeCoin: nativeFee.flag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                },
                onApprove: (prebuiltPsbt) => submitConfirmed({
                    walletId,
                    chainId: sourceChainId,
                    from,
                    action: 'XBRIDGE',
                    params: actionParams,
                    payFeeInNativeCoin: nativeFee.flag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                    prebuiltPsbt,
                }),
            });
            setResult(r);
            setPassword('');
            setStage('done'); // i18n-ignore: internal state identifier
        } catch (err) {
            if (isUserRejection(err)) return;
            form.fail(submitFailureMessage(err, {
                chainId: sourceChainId,
                coinTicker: sourceCoin,
                mandatory: nativeFee.mandatory,
                fallback: err?.message || t('screen.CrossChainSwapForm.signFailed', {}, 'Sign failed.'),
            }));
        }
    }

    async function handleSubmit(event) {
        event.preventDefault();
        if (destinationUnavailable) return;
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (stage === 'submitting' && !feeStop) return;
        // Every check runs on each press so the notice lists every problem and
        // each failing field is marked.
        const problems = {
            'form:fee': feeStop ? feeStop.formError : null,
            'form:from': sourceAddressError || (!fromAddress || !sourceChainId
                ? t('screen.BridgeMoveForm.noUsableSource', {}, 'No usable source address is available. Choose another source address.') : null),
            'form:dest-network': !destChainId
                ? t('screen.BridgeMoveForm.pickDestinationNetwork', {}, 'Pick a destination network for this bridge move.') : destinationError,
            'bridge-token': tokenError || leg.reason,
            'bridge-dest-address': !destAddress
                ? t('screen.BridgeMoveForm.enterDestinationAddress', {}, 'Enter a destination address to receive the transfer.')
                : destinationAddressError,
            'bridge-amount': !String(amount).trim()
                ? t('screen.BridgeMoveForm.enterAmount', {}, 'Enter an amount to move.') : (amountInputError || amountError || overBalanceError),
            'form:memo': memoError,
        };
        // Name the section each refusal belongs to (fee, From, else
        // the main section) so it reopens with the message.
        setErrorSection(problems['form:fee'] ? 'fee' : problems['form:from'] ? 'from' : 'main');
        if (!form.validate(problems)) return;
        if (submitInFlightRef.current) return;
        submitInFlightRef.current = true;
        try {
            if (tick.toUpperCase() !== GAS_TICK && typeof messaging.getTokenInfo === 'function') {
                let freshTokenInfo;
                try {
                    freshTokenInfo = await messaging.getTokenInfo({
                        chainId: sourceChainId,
                        tick,
                        demo: false,
                    });
                } catch {
                    form.fail(t('screen.BridgeMoveForm.refreshSettingsFailed', {}, "Couldn't refresh this token's bridge settings. Check your connection and try again."));
                    return;
                }
                if (bridgeSettingsSnapshot(freshTokenInfo) !== bridgeSettingsSnapshot(tokenInfo)) {
                    invalidateTokenInfo(sourceChainId, tick);
                    form.fail(t('screen.BridgeMoveForm.settingsChanged', {}, "This token's bridge settings changed. The form is refreshing them; review the route and try again."));
                    return;
                }
            }
            if (isWatcherMode) {
                setStage('submitting'); // i18n-ignore: internal state identifier
                const r = await messaging.buildActionPsbtRequest({
                    chainId: sourceChainId,
                    from: {
                        address: fromAddress.address,
                        publicKey: fromAddress.publicKey,
                        derivationPath: fromAddress.derivationPath,
                        addressId: fromAddress.id,
                        source: fromAddress.source,
                    },
                    actionData: { action: 'XBRIDGE', params: actionParams },
                    encoderOpts: {
                        payFeeInNativeCoin: nativeFee.flag,
                        ...(feePerKb != null ? { feePerKb } : {}),
                    },
                });
                setResult(r);
                setStage('done'); // i18n-ignore: internal state identifier
                return;
            }
            await openConfirmScreen();
        } catch (err) {
            form.fail(submitFailureMessage(err, {
                chainId: sourceChainId,
                coinTicker: sourceCoin,
                mandatory: nativeFee.mandatory,
                fallback: t('screen.BridgeMoveForm.unsignedBuildFailed', {}, "Couldn't build the unsigned transaction. Review the form and try again."),
            }));
            setStage('form'); // i18n-ignore: internal state identifier
        } finally {
            submitInFlightRef.current = false;
        }
    }

    const doneTitle = result?.queued
        ? t('screen.BridgeMoveForm.bridgeTransferQueued', {}, 'Bridge Transfer Queued')
        : result?.psbtHex && !result?.txid
            ? t('screen.BridgeMoveForm.unsignedBridgeTransfer', {}, 'Unsigned Bridge Transfer')
            : t('screen.BridgeMoveForm.bridgeTransferPendingTitle', {}, 'Bridge Transfer Pending');
    const header = (
        <PageHeader onBack={onBack} title={stage === 'done' ? doneTitle : t('screen.BridgeMoveForm.moveAcrossNetworksTitle', {}, 'Move Across Networks')} />
    );
    const wrap = (children) => (
        <Screen variant={variant} header={header}>
            {children}
        </Screen>
    );

    // The load error, the loading line and every result lay out through
    // FormPage like the form itself, so no state draws straight into Screen.
    if (loadError) {
        return wrap(
            <FormPage
                label={t('screen.BridgeMoveForm.moveAcrossNetworks', {}, 'Move across networks')}
                status={<StatusMessage variant="error">{loadError}</StatusMessage>}
            />,
        );
    }
    if (!addressesByChain) {
        return wrap(<FormPage label={t('screen.BridgeMoveForm.moveAcrossNetworks', {}, 'Move across networks')}><p className={styles.hint}>{t('composeMessage.loadingWallet', {}, 'Loading wallet…')}</p></FormPage>);
    }

    if (stage === 'done') {
        if (result?.psbtHex && !result?.txid) {
            return wrap(
                <FormPage label={doneTitle}>
                    <ResultScreen
                        state="unsigned"
                        result={result}
                        onBuildAnother={() => { /* i18n-ignore: internal state identifier */ setResult(null); setStage('form'); }}
                        onDone={onBack}
                    />
                </FormPage>,
            );
        }
        if (result?.queued) {
            return wrap(
                <FormPage label={doneTitle}>
                    <ResultScreen
                        state="signed-not-broadcast"
                        onDone={onBack}
                        what={t('screen.BridgeMoveForm.bridgeTransfer', {}, 'bridge transfer')}
                        unsaved={result?.unsaved}
                    />
                </FormPage>,
            );
        }
        return wrap(
            <FormPage label={doneTitle}>
                <BridgePendingPanel
                    txid={result?.txid}
                    leg={leg}
                    amount={amount}
                    tickLabel={shown.label}
                    sourceDescriptor={sourceDescriptor}
                    destDescriptor={destDescriptor}
                    destAddress={destAddress}
                    minDepth={minDepth}
                    onDone={onBack}
                />
            </FormPage>,
        );
    }

    if (actionConfirm.open) {
        // K6: the amount leaving this network, and the lock-and-credit fact the
        // form leaves to this confirm screen instead of a standing notice.
        const moveSummary = {
            verb: t('components.confirmSummary.verbMove'),
            amount: String(amount).trim(),
            ticker: shown.label,
            chainId: sourceChainId,
            direction: 'out',
            notice: destChainId && leg.version
                ? bridgeMoveNoticeText({
                    leg,
                    amount,
                    tickLabel: shown.label,
                    sourceDescriptor,
                    destDescriptor,
                    requiredDepth,
                })
                : undefined,
        };
        return (
            <ActionConfirmScreen
                confirmAction={actionConfirm.confirmAction}
                summary={moveSummary}
                screenVariant={variant}
                coinTicker={sourceCoin}
                feeEstimate={feeEstimate}
                signerReady={signerReady}
                password={password}
                onPasswordChange={setPassword}
                hwSource={hw ? fromAddress : null}
                hwStatus={hwStatus}
                onHwStatusChange={onHwStatusChange}
                chainId={sourceChainId}
                getSignerStatus={messaging.getSignerStatus}
                hintClassName={styles.hint}
            />
        );
    }

    if (sourcePickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('send.fromAddress', {}, 'From Address')}
                walletId={walletId}
                chainId={sourceChainId}
                onChainChange={(cid) => {
                    if (cid === sourceChainId) return;
                    setSourceChainId(cid);
                    setTick(GAS_TICK);
                    setAmount('');
                    setAmountInputError(null);
                    setDestChainId(null);
                    form.reset();
                }}
                onPick={(a) => { setFromAddressId(a.id); setSourcePickerOpen(false); }}
                onBack={() => setSourcePickerOpen(false)}
            />
        );
    }

    if (destPickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('screen.CreateOrderForm.receiveAtTitle', {}, 'Receive At')}
                forReceiving
                walletId={walletId}
                chainId={destChainId}
                onChainChange={(cid) => {
                    if (cid === destChainId) return;
                    setDestChainId(cid);
                }}
                onPick={(a) => { setDestAddress(a.address); form.clear('bridge-dest-address'); setDestPickerOpen(false); }}
                onBack={() => setDestPickerOpen(false)}
            />
        );
    }

    if (tokenPickerOpen) {
        return (
            <TokenPicker
                purpose="send"
                walletId={walletId}
                accountId={accountId}
                from={{ chainId: sourceChainId, address: fromAddress?.address }}
                title={t('screen.BridgeMoveForm.selectTokenToMove', {}, 'Select Token to Move')}
                networkFilter={coinFromChainId(sourceChainId)}
                // The bridge moves TOKENS. A chain's native coin has no token
                // row to lock and no escrow to hold it, so offering BTC/LTC/DOGE
                // here would be offering an action consensus refuses.
                kindFilter="tokens"
                kindLocked
                onSelect={(sel) => {
                    setTick(String(sel.tick || ''));
                    setAmountInputError(null);
                    setTokenPickerOpen(false);
                }}
                onBack={() => setTokenPickerOpen(false)}
            />
        );
    }

    const sourceChainIds = chainsWithAddresses(addressesByChain);

    // The section each refusal belongs to. A live refusal of the
    // current values opens its section at once; a press refusal reopens its
    // section on every Review press, even after the user closed it.
    const blockingSection = !blockingError
        ? null
        : blockingError === sourceAddressError
            ? 'from'
            : blockingError === memoError ? 'memo' : 'main';
    // A live key changes with the refusal's text; the From one waits for a
    // resolved source address, so the moment between the address list
    // loading and the default address being picked does not open From.
    const liveKey = (id) => (blockingSection === id && !(id === 'from' && !fromAddress)
        ? `live:${blockingError}`
        : null);
    const pressKey = (id) => (!blockingError && pressError && errorSection === id
        ? form.attempt + 1
        : null);
    const errorKey = (id) => liveKey(id) || pressKey(id) || 0;
    // The main section's closed summary, "10 XCHAIN to D9xy...7c1c";
    // no network names (they live in From and the Move to field).
    const amountText = String(amount).trim();
    const mainSummary = joinSummaryParts([
        amountText ? amountText : shown.label,
        destAddress ? <>{t('screen.DelegateVoteForm.to', {}, 'to')} <SummaryAddress address={destAddress} /></> : null,
    ], ' ') || null;
    const onSourceNetworkChange = (cid) => {
        if (cid === sourceChainId) return;
        setSourceChainId(cid);
        setTick(GAS_TICK);
        setAmount('');
        setAmountInputError(null);
        setDestChainId(null);
        form.reset();
    };

    return wrap(
        <FormFrame
            demoGuard={demoGuard}
            label={t('screen.BridgeMoveForm.moveAcrossNetworks', {}, 'Move across networks')}
            onSubmit={handleSubmit}
            data-form-standard="bridge-move"
            errors={form}
            status={[
                /* A warning, not a refusal: base D13 ruled there is NO dust floor in
                   consensus, so a below-fee move is legal and the user may have a
                   reason. `status` rather than `error` is deliberate - an alert role
                   on a legal choice trains people to ignore the real refusals below
                   it. */
                feeWarning ? (
                    <StatusMessage key="fee-warning" variant="status">{feeWarning}</StatusMessage>
                ) : null,
                blockingError && !form.hasErrors ? (
                    <StatusMessage key="blocking" variant="error">{blockingError}</StatusMessage>
                ) : null,
            ]}
            /* From holds the source network (the network the token
               leaves) and the From address. */
            from={(
                <FromSection
                    {...formSections.bind('from')}
                    chainId={sourceChainId || undefined}
                    chainIds={sourceChainIds}
                    chainRegistry={chainRegistry}
                    onNetworkChange={onSourceNetworkChange}
                    networkHelp={t('screen.BridgeMoveForm.networkHelp', {}, 'The network the token leaves. Your From address, the token and the network fee are on this network.')}
                    address={fromAddress?.address || null}
                    onOpenPicker={() => setSourcePickerOpen(true)}
                    pickerLabel={t('send.source.choose', {}, 'Choose source address')}
                    addressHelp={t('screen.BridgeMoveForm.sourceAddressHelp', {}, 'Your address on the source network that holds the tokens to move.')}
                    revealKey={errorKey('from')}
                    formErrorKey="form:from"
                />
            )}
            fee={(
                <FeeSection
                    {...formSections.bind('fee')}
                    chainId={sourceChainId}
                    coinTicker={sourceCoin}
                    tiers={feeTiers}
                    value={feePick}
                    onChange={setFeePick}
                    customEstimate={feeCustomEstimate}
                    revealKey={errorKey('fee')}
                    formErrorKey="form:fee"
                    fees={{
                        quote: bridgeFeeQuote,
                        pending: bridgeFeePending,
                        nativeFeeProps: nativeFee.toggleProps,
                    }}
                />
            )}
            action={(
                <FormAction
                    icon={<Icon.MigrateIcon />}
                    loading={actionConfirm.composing || stage === 'submitting'}
                    aria-disabled={destinationUnavailable ? 'true' : undefined}
                >
                    {leg.leg === 'burn'
                        ? t('screen.BridgeMoveForm.moveBack', {}, 'Move Back')
                        : t('components.confirmSummary.verbMove', {}, 'Move')}
                </FormAction>
            )}
        >
            {/* The main section holds the token, where it goes, the amount and
                the signing block. The destination network stays a field here
                because a typed Receive at address is validated against it. */}
            <FormSection
                id="main"
                title={t('screen.BridgeMoveForm.bridgeTransferTitle', {}, 'Bridge Transfer')}
                icon={Icon.MigrateIcon}
                {...formSections.bind('main')}
                revealKey={errorKey('main')}
                summary={mainSummary}
            >
            <TokenField
                id="bridge-token"
                label={t('send.fields.token', {}, 'Token')}
                help={t('screen.BridgeMoveForm.tokenHelp', {}, 'The token to move across the bridge. Only tokens with a bridge route from the source network can be moved.')}
                value={tick && sourceChainId ? { chainId: sourceChainId, tick } : null}
                onOpenPicker={() => setTokenPickerOpen(true)}
            />
            {shown.origin ? (
                <p className={styles.hint}>
                    {t('screen.BridgeMoveForm.bridgedCopy', { token: shown.label }, '{token} here is a bridged copy of its origin-chain asset.')}
                </p>
            ) : null}

            {noDestinationAccount ? (
                <FormNotice variant="error">
                    {leg.fixedDestination
                        ? t('screen.BridgeMoveForm.noRequiredDestinationAddress', undefined, "You have no address on the required destination network in this wallet yet. Use Receive to create one first: this bridged copy can only move back to its origin network, and the release can't be redirected once it applies.")
                        : t('screen.BridgeMoveForm.noOtherNetworkAddress', undefined, "You have no address on another network yet. Use Receive to create one first: a bridge transfer credits an address you control, and the credit can't be redirected once it applies.")}
                </FormNotice>
            ) : requiredDestinationMissing ? (
                <FormNotice variant="error">
                    {t('screen.BridgeMoveForm.requiredDestinationUnavailable', {}, 'This bridge route is unavailable because this wallet has no address on the required destination chain. Use Receive there to create one first.')}
                </FormNotice>
            ) : (
                <>
                    <NetworkField
                        label={t('screen.BridgeMoveForm.moveTo', {}, 'Move to')}
                        help={t('screen.BridgeMoveForm.destinationNetworkHelp', undefined, "The network that receives the token. It's credited to the Receive at address below, which you control, and the credit can't be redirected once it applies.")}
                        value={destChainId || ''}
                        onChange={(cid) => {
                            if (cid === destChainId) return;
                            setDestChainId(cid);
                        }}
                        chainIds={offeredDestChainIds}
                        chainRegistry={chainRegistry}
                        // The destination network, not the source (that sits in From).
                        notSource
                        formErrorKey="form:dest-network"
                    />
                    <AddressField
                        id="bridge-dest-address"
                        label={t('screen.CrossChainOrderForm.receiveAt2', {}, 'Receive at')}
                        help={t('screen.BridgeMoveForm.receiveAddressHelp', {}, 'The address on the destination network that receives the tokens. It starts as one of your own addresses; you can type or paste any valid address on that network.')}
                        icon="addresses"
                        value={destAddress}
                        onChange={(event) => setDestAddress(event.target.value)}
                        onIconClick={() => setDestPickerOpen(true)}
                        iconLabel={t('screen.CrossChainSwapForm.chooseReceivingAddress', {}, 'Choose receiving address')}
                        error={destinationAddressError}
                    />
                </>
            )}

            <AmountField
                id="bridge-amount"
                label={t('send.fields.amount', {}, 'Amount')}
                help={t('screen.BridgeMoveForm.amountHelp', {}, "How much of the token to move. It must fit the token's decimal places.")}
                amount={amount}
                tick={shown.label}
                divisibility={tick.toUpperCase() === GAS_TICK ? 8 : tokenInfo?.divisibility}
                onAmountFieldChange={(rawValue) => {
                    const stripped = String(rawValue).replace(/,/g, '');
                    if (stripped !== '' && !/^\d*\.?\d*$/.test(stripped)) return;
                    setAmount(stripped);
                }}
                onValidationError={setAmountInputError}
                onMax={balance && Number(balance) > 0 ? () => { setAmount(balance); form.clear('bridge-amount'); } : undefined}
                maxDisabled={!balance}
                balanceText={balance != null
                    ? t('screen.BridgeMoveForm.balanceAvailable', { balance: formatWithThousands(balance), token: shown.label }, '{balance} {token} available')
                    : null}
            />

            {/* A watcher build has no confirm screen, so the warnings card's
                line that a move can't be undone shows here instead. */}
            {isWatcherMode ? (
                <>
                    <ActionWarningsCard ids={['BRIDGE_MOVE']} />
                    <p className={styles.hint}>{t('common.watcherBuildsUnsigned')}</p>
                </>
            ) : null}

            {!isWatcherMode ? (
                <SignCredentials
                    unlocked={signerReady}
                    fromAddress={fromAddress}
                    chainId={sourceChainId}
                    password={password}
                    onPasswordChange={(v) => { setPassword(v); form.clear('form'); }}
                    onStatusChange={onHwStatusChange}
                    passwordRef={passwordRef}
                    submitError={null}
                    disabled={stage === 'submitting'}
                    getSignerStatus={messaging.getSignerStatus}
                />
            ) : null}
            </FormSection>

            {/* Memo is its own optional section holding only the memo: the
                section title names the field and carries its count. A memo the
                network would refuse opens it. */}
            <MemoSection
                {...formSections.bind('memo')}
                revealKey={errorKey('memo')}
                maxLength={MAX_MEMO_LENGTH}
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
            />
        </FormFrame>,
    );
}

/**
 * The pending display (D4 / D61): what has happened, what has not happened yet,
 * and what the wait actually depends on.
 *
 * The source leg is on chain the moment this renders; the destination credit is
 * not, and will not be until the federation has seen the source leg confirmed to
 * the platform depth for that chain (raised to the issuer's MIN_DEPTH when the
 * token declares one) and signed the transfer. The depth is consensus
 * configuration the wallet does not carry a copy of, so the number is shown only
 * when the token row supplied one and the rule is stated either way. A wallet
 * that invented "about 6 confirmations" would be wrong the first time an
 * operator raised it, and silently.
 */
export function BridgePendingPanel({
    txid, leg, amount, tickLabel, sourceDescriptor, destDescriptor, destAddress, minDepth, onDone,
}) {
    const moved = `${String(amount).trim()} ${tickLabel}`;
    return (
        <>
            <p className={styles.successTitle} role="status">
                {t('screen.BridgeMoveForm.bridgeTransferPending', {}, 'Bridge transfer pending')}
            </p>
            {txid ? (
                <>
                    <p className={styles.successLabel}>{t('screen.BridgeMoveForm.sourceTransaction', {}, 'Source transaction')}</p>
                    <code className={styles.txid}>{txid}</code>
                </>
            ) : null}
            <dl className={styles.detailsList}>
                <dt className={styles.detailsLabel}>{t('screen.BridgeMoveForm.moving', {}, 'Moving')}</dt>
                <dd className={styles.detailsValue}>{moved}</dd>
                {sourceDescriptor ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.BridgeMoveForm.sourceNetwork', {}, 'Source network')}</dt>
                        <dd className={styles.detailsValue}>
                            <ChainBadge descriptor={sourceDescriptor} size="sm" showName={false} />
                        </dd>
                    </>
                ) : null}
                {destDescriptor ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.BridgeMoveForm.destinationNetwork', {}, 'Destination network')}</dt>
                        <dd className={styles.detailsValue}>
                            <ChainBadge descriptor={destDescriptor} size="sm" showName={false} />
                        </dd>
                    </>
                ) : null}
                <dt className={styles.detailsLabel}>{t('screen.CrossChainOrderForm.receiveAt2', {}, 'Receive at')}</dt>
                <dd className={styles.detailsValue}><AddressText address={destAddress} /></dd>
                <dt className={styles.detailsLabel}>{t('governance.statusFilter.label', {}, 'Status')}</dt>
                <dd className={styles.detailsValue}>
                    {t('screen.BridgeMoveForm.sourceBroadcastDestinationPending', {
                        action: leg.leg === 'lock'
                            ? t('screen.SleepForm.lock', {}, 'Lock')
                            : t('screen.BridgeMoveForm.burn', {}, 'Burn'),
                    }, '{action} broadcast; destination pending')}
                </dd>
                <dt className={styles.detailsLabel}>{t('screen.BridgeMoveForm.expectedArrival', {}, 'Expected arrival')}</dt>
                <dd className={styles.detailsValue}>{expectedArrivalText(minDepth)}</dd>
            </dl>
            <p className={styles.hint}>
                {minDepth
                    ? t('screen.BridgeMoveForm.transferInFlightWithDepth', {
                        result: leg.leg === 'lock'
                            ? t('screen.BridgeMoveForm.credit', {}, 'credit')
                            : t('screen.BridgeMoveForm.release', {}, 'release'),
                        depth: minDepth,
                    }, "This transfer is in flight. The {result} appears on the destination network once the validators have seen the source transaction confirmed and signed the transfer, which this token requires to be at least {depth} confirmations deep. Nothing further is needed from you, and it can't be cancelled or redirected.")
                    : t('screen.BridgeMoveForm.transferInFlight', {
                        result: leg.leg === 'lock'
                            ? t('screen.BridgeMoveForm.credit', {}, 'credit')
                            : t('screen.BridgeMoveForm.release', {}, 'release'),
                    }, "This transfer is in flight. The {result} appears on the destination network once the validators have seen the source transaction confirmed and signed the transfer. Nothing further is needed from you, and it can't be cancelled or redirected.")}
            </p>
            <div className={styles.actions}>
                <Button variant="success" icon={<Icon.CheckIcon />} onClick={onDone}>{t('common.done', {}, 'Done')}</Button>
            </div>
        </>
    );
}

function chainsWithAddresses(byChain) {
    return Object.entries(byChain || {})
        .filter(([, addrs]) => Array.isArray(addrs) && addrs.length > 0)
        .map(([cid]) => cid);
}

function requiredBridgeDepth(sourceDescriptor, minDepth) {
    const platformDepth = PLATFORM_CONFIRMATION_DEPTH_BY_COIN[sourceDescriptor?.coin] || 0;
    return Math.max(platformDepth, minDepth || 0) || null;
}

function bridgeMoveNoticeText({
    leg, amount, tickLabel, sourceDescriptor, destDescriptor, requiredDepth,
}) {
    const sourceName = sourceDescriptor?.displayName || t('screen.BridgeMoveForm.sourceNetworkFallback', {}, 'the source network');
    const destinationName = destDescriptor?.displayName || t('screen.BridgeMoveForm.destinationNetworkFallback', {}, 'the destination network');
    const enteredAmount = String(amount).trim();
    const moved = enteredAmount ? `${formatWithThousands(enteredAmount)} ${tickLabel}` : t('screen.BridgeMoveForm.amountFallback', {}, 'the amount');
    const depth = requiredDepth || 1;
    const targetSeconds = targetBlockSecondsForCoin(sourceDescriptor?.coin);
    const duration = targetSeconds ? approximateDurationText(depth * targetSeconds) : null;
    const arrival = duration
        ? t('screen.BridgeMoveForm.arrivalWithDuration', { depth, duration }, 'after {depth} {depth, plural, one {confirmation} other {confirmations}} (~{duration})')
        : t('screen.BridgeMoveForm.arrival', { depth }, 'after {depth} {depth, plural, one {confirmation} other {confirmations}}');
    // That the move can't be undone or redirected is the warnings card's
    // line (flows/actionWarnings.js BRIDGE_MOVE), so it is not said here too.
    if (leg.leg === 'burn') {
        return t('screen.BridgeMoveForm.burnNotice', { moved, source: sourceName, destination: destinationName, arrival }, 'Burns {moved} on {source} and releases it on {destination} {arrival}.');
    }
    return t('screen.BridgeMoveForm.lockNotice', { moved, source: sourceName, destination: destinationName, arrival }, 'Locks {moved} on {source} and credits it on {destination} {arrival}.');
}

function approximateDurationText(seconds) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    if (minutes < 120) return t('screen.BridgeMoveForm.minutes', { minutes }, '{minutes} min');
    const hours = Math.round(minutes / 60);
    if (hours < 48) return t('screen.BridgeMoveForm.hours', { hours }, '{hours} hr');
    return t('screen.CreateBetFeedForm.customDays', { days: Math.round(hours / 24) }, '{days} days');
}

function expectedArrivalText(minDepth) {
    const confirmationNote = minDepth
        ? t('screen.BridgeMoveForm.confirmationRequirement', { depth: minDepth }, ' This token requires at least {depth} confirmations.')
        : '';
    return t('screen.BridgeMoveForm.expectedArrivalText', { requirement: confirmationNote }, 'After the source transaction reaches its required confirmation depth and validators sign the transfer.{requirement}');
}

// The issuer-raised confirmation depth off the origin token row, when the venue
// carries it. Tolerant of both the normalized and the raw wire spelling: the
// field is new, and a shape that arrives unrecognized must read as "no number"
// rather than as zero.
function readMinDepth(info) {
    const raw = info?.minDepth ?? info?.min_depth ?? null;
    if (raw === null || raw === undefined) return null;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function bridgeSettingsSnapshot(info) {
    return JSON.stringify({
        chains: bridgeChainsList(info?.bridgeChains ?? info?.bridge_chains ?? null),
        minDepth: readMinDepth(info),
    });
}
