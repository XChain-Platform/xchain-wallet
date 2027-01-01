// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AddressField, AddressText, Button, ChainBadge, CopyButton, EmptyState, FormErrorSummary, FormErrorsContext, FormPage,
    FieldNote,
    FormSection, Icon, InfoTip, Input, ListPage, ListRow, PageHeader, Screen,
    StatusMessage,
    FormNotice, useFormErrors,
} from '@xchain-wallet/core/ui';
import {
    registry as registryLib,
    decoder as decoderLib,
    flows as flowsLib,
} from '@xchain-wallet/core';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/addressList.js';
import '../../i18n/locales/en/coSigner.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/execute.js';
import '../../i18n/locales/en/governance.js';
import '../../i18n/locales/en/issue.js';
import '../../i18n/locales/en/market.js';
import '../../i18n/locales/en/mySwaps.js';
import '../../i18n/locales/en/publishFile.js';
import '../../i18n/locales/en/routes.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/settings.js';
import '../../i18n/locales/en/ui.js';
import { isHwSource } from '../components/SignCredentials.jsx';
import { AmountField } from '../components/AmountField.jsx';
import { divideDecimalStrings, formatWithThousands, tokenAmountPrecisionError } from '../utils/amountFormat.js';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { useTickBalance } from '../hooks/useTickBalance.js';
import { useNativeFee } from '../hooks/useNativeFee.js';
import { useProtocolFeeQuote } from '../hooks/useProtocolFeeQuote.js';
import { FeeSection } from '../components/formStandard/index.js';
import { compareAmounts, multiplyAmounts } from '../../market/orderMath.js';
import {
    estimateNativeSendFeeTiers,
    customFeeEstimate,
    displayRateToSettingsCustom,
} from '../../flows/feeEstimate.js';
import { customFeeReviewStop } from '../../flows/feeEstimate.js';
import { useSettings } from '../hooks/useSettings.js';
import { startVisibleInterval } from '../utils/visibleInterval.js';
import { useTickFiatRate } from '../hooks/useFiatRate.js';
import { useHapticFeedback } from '../hooks/useHaptic.js';
import { ActionList, ActionListItem } from '../components/ActionList.jsx';
import { XChainExplorerIcon } from '../components/ExplorerFavicon.jsx';
import { explorerPageUrl } from '../utils/explorerLinks.js';
import styles from './IssueTokenForm.module.css';
import local from './DispenserDetail.module.css';
import facts from './FactRows.module.css';
import { externalIndexOf, preferredSourceId } from '../addressSelection.js';
import { MAX_REFILLS, refillsUsed, refillCeilingMessage } from '../utils/dispenserRefills.js';
import {
    dispenserStatusLabel,
    isTerminalDispenserStatus,
    ownerActionRefusal,
    reopenTermsFrom,
    terminalDispenserNotice,
} from '../utils/dispenserReopen.js';
import { dispenserStock } from '../utils/dispenserStock.js';
import {
    CHAIN_TIME_REFRESH_MS, chainClockFromTipRead, dispenserCancelTimestamp, dispenserCloseEta,
} from '../utils/dispenserCloseWindow.js';
import { submitFailureMessage } from '../utils/submitFailureMessage.js';
import { readFailureMessage } from '../utils/readFailureMessage.js';
import { dispenserPriceFloor } from '../../flows/dispenserDustFloor.js';
import {
    buyerListMessage,
    buyerListVerdict,
    dispenserRefusesEveryoneMessage,
    listMembers,
    ownerOffAllowList,
    ownerOffAllowListMessage,
} from '../../flows/allowListSelfCheck.js';
import { boundListIndex, editListConflict } from '../../flows/accessListSlots.js';
import { isListEditRemoveActive, LIST_EDIT_REMOVE_ACTIVATION_TIMES } from '../../flows/protocolActivations.js';
import { ActionConfirmScreen, ActionWarningsCard } from '../components/ActionConfirmScreen.jsx';
import { withoutCoveredWarnings } from '../../flows/actionWarnings.js';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import { ListField } from '../components/ListField.jsx';
import { ListPickerScreen } from '../components/ListPickerScreen.jsx';
import { pickedListText } from '../utils/listLabel.js';
import { ResultScreen } from '../components/ResultScreen.jsx';
import { WarningCard, WarningLine } from '../components/WarningCard.jsx';
import {
    DISPENSER_PRICE_STALE_MESSAGE,
    isDispenserPriceStale,
} from '../utils/dispenserPricing.js';
import { useToast } from '../components/ToastHost.jsx';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { useOwnerActionLane } from '../hooks/useOwnerActionLane.js';
import { useChainTipBlockTime } from '../hooks/useChainTipBlockTime.js';
import { isUserRejection, useActionConfirmFlow, useConfirmSubmit } from '../hooks/useActionConfirmFlow.js';
import { refusedBeforeSigning } from '../hooks/useConfirmAction.js';
import {
    dispenserDestinationNotice,
    openDispensersPaidBy,
    useDispenserDestination,
} from '../hooks/useDispenserDestination.js';
import { copyText } from '../clipboard.js';
import { formatLocalDateTime, formatRelativeTime } from '../utils/dateTime.js';
import { exceedsBalance } from '../utils/dividendPerUnit.js';
import { tickAmountOf } from '../utils/walletBalanceShape.js';
import { isBalanceCacheFresh, readBalanceCache } from '../utils/balanceCache.js';
import { readActiveAccount } from '../utils/activeAccountMemory.js';
// The Home-style blue card and the Actions | Details | Activity toggle.
import { DispenserHero } from './DispenserHero.jsx';
import { ActionsDetailsToggle } from '../components/ActionsDetailsToggle.jsx';
import { TickerIcon } from '../components/TickerIcon.jsx';
import { coinToFiatExact } from '../../flows/priceLookup.js';
import { formatFiatAmount } from '../utils/fiatAmountFormat.js';
import '../../i18n/locales/en/screens/g05.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/pinned04.js';

const chainRegistry = registryLib.defaultRegistry();

// Error name for the access-list refusal raised at approval, whose message is house copy.
const BUYER_ACCESS_REFUSED = 'BuyerAccessRefusedError';

// The warnings card a close carries (flows/actionWarnings.js).
const CANCEL_WARNING_IDS = ['DISPENSER_CLOSE'];

// The page's title, and the hidden heading of the wide side panel.
const DETAIL_TITLE = t('screen.DispenserDetail.dispenserDetail', {}, "Dispenser Detail");

// Address rows in the stats hero keep every character visible and wrap
// within the value column on narrow screens.
const ADDRESS_CELL_STYLE = {
    overflowWrap: 'anywhere',
    minWidth: 0,
};

/** Read only the dispenser owner's address, with a chain-scoped fallback for old hosts. */
export async function readDispenserAddressBalance({ messaging, walletId, chainId, address }) {
    if (typeof messaging.getAddressBalances === 'function') {
        const balances = await messaging.getAddressBalances(chainId, address);
        if (balances && typeof balances === 'object'
            && ('native' in balances || Array.isArray(balances.tokens))) {
            return { address, balances, error: null };
        }
    }
    const byChain = await messaging.getWalletBalances(walletId, undefined, chainId);
    return (byChain?.[chainId] || []).find((entry) => (
        String(entry?.address || '').toLowerCase() === String(address || '').toLowerCase()
    )) || null;
}

/**
 * Dispenser detail page (§40.7.1): management surface for a single
 * dispenser. Step 22a surfaces:
 *
 *   - Static metadata (rate, give/get coins + ticks, creator, memo,
 *     block + status) pulled via `dispensers.byActionIndex`.
 *   - Recent dispense events (fills) via `dispenses.query` with
 *     type='source' scoped to the dispenser's source address (the
 *     explorer doesn't yet have a by-dispenser-action-index dispense
 *     query).
 *   - For owners (the wallet holds the creator address or the dispenser
 *     address; the creator signs when both are held), owner actions signed through the shared confirm page and its
 *     network pre-flight, via `messaging.dispenserAction` (HW via
 *     `dispenserActionHw`; watcher mode builds an unsigned transaction):
 *     Close (v1 cancel), Refill (v2 edit topping up GIVE_ESCROW), and
 *     Edit (v2 edit of EXPIRATION / ALLOW_LIST / BLOCK_LIST, PC-19). All
 *     owner actions gate on the live status (open only). On a status that
 *     can never be open again (sold out, closed, expired) they are hidden
 *     instead, and the creator is offered Open again.
 *   - State display: current expiration + allow/block lists, dispenses
 *     this fill against the 1,000 cap, and a close-window banner while
 *     the dispenser sits in its 1-hour "cancelling" state.
 *
 * Refills-remaining (of the 5-refill / 6,000-lifetime ceiling) is the
 * one deferred counter: the explorer's dispenser row exposes neither a
 * refill_count nor per-edit give_escrow (getDispenserEdits omits it), so
 * the wallet states the cap as policy copy on the refill form instead of
 * a live count until that field lands (see xchain-explorer/src/db.js).
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {string} props.chainId
 * @param {string} props.actionIndex
 * @param {() => void} props.onBack
 * @param {() => void} [props.onCanceled]           called after a successful cancel broadcast
 * @param {(terms: object) => void} [props.onOpenAgain]  opens DispenserForm prefilled with these
 *   terms; a shell that does not pass it gets no Open again button
 * @param {boolean} [props.embedded] drawn inside the wide Dispensers detail panel
 * @param {(el: HTMLElement | null) => void} [props.measureRef] standalone detail route width probe
 */
export function DispenserDetail({
    walletId,
    chainId,
    actionIndex,
    onBack,
    onCanceled,
    onOpenAgain,
    embedded = false,
    measureRef,
}) {
    const haptic = useHapticFeedback();
    const { messaging, shell } = useMessaging();
    const { settings, error: settingsError } = useSettings();
    const demoGuard = useDemoGuard(walletId, { onBack });
    const signerReady = useSignerReady(walletId);
    const variant = screenVariantFor(shell);
    // A demo wallet's dispensers are fixtures; no explorer or chain read applies.
    const isDemoWallet = flowsLib.isDemoWallet(walletId);
    const detailIdentity = `${walletId}\u0000${chainId}\u0000${actionIndex}`;
    const detailIdentityRef = useRef(detailIdentity);
    detailIdentityRef.current = detailIdentity;
    const buyInFlightRef = useRef(false);
    const ownerActionInFlightRef = useRef(false);

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
    // Bumped when an owner action (refill / edit / close) finishes, to re-read
    // the dispenser. Without it the page returning from a successful refill
    // still showed the PRE-refill escrow - the one number the owner just
    // changed - until they navigated away and back (D-44).
    const [reloadKey, setReloadKey] = useState(0);
    const [dispenser, setDispenser] = useState(/** @type {any | null} */ (null));
    const [action, setAction] = useState(/** @type {any | null} */ (null));
    const [dispenses, setDispenses] = useState(/** @type {any[]} */ ([]));
    const [dispensesLoaded, setDispensesLoaded] = useState(false);
    // The live quote of the ORACLE a Mode B dispenser is priced by. Its price is
    // not on the dispenser row - it lives on the oracle's own published feed -
    // so a panel that does not fetch it cannot state a price at all, and told
    // buyers only that "an oracle" sets one. Null while unknown, which the copy
    // distinguishes from a feed that has genuinely gone dark.
    const [oracleQuote, setOracleQuote] = useState(/** @type {any | null} */ (null));
    const [oracleQuoteChecked, setOracleQuoteChecked] = useState(false);
    // PC-21 trade lifecycle: non-dispense events (refills/edits, closes,
    // expirations) merged with dispenses into one timeline under a tab.
    const [lifecycle, setLifecycle] = useState(/** @type {any[]} */ ([]));
    const [lifecycleLoaded, setLifecycleLoaded] = useState(false);
    // The wallet address that signs close / refill / edit: the creator when
    // this wallet holds it, otherwise the dispenser's own address.
    const [ownerAddress, setOwnerAddress] = useState(
        /** @type {any | null} */ (null),
    );
    // True only when the wallet holds the creator (SOURCE): origin standing to
    // open a new dispenser on the same address belongs to the creator alone.
    const [creatorHeld, setCreatorHeld] = useState(false);
    // Every address this wallet holds on the chain, so the close banner can
    // tell whether the escrow returns here or to someone else.
    const [heldAddresses, setHeldAddresses] = useState(/** @type {string[]} */ ([]));
    const [buyerAddresses, setBuyerAddresses] = useState(/** @type {any[]} */ ([]));
    const [buyerAddressId, setBuyerAddressId] = useState(
        /** @type {string | null} */ (null),
    );
    const [buyerAddressPickerOpen, setBuyerAddressPickerOpen] = useState(false);

    // Refill (DISPENSER v2 edit: top up GIVE_ESCROW) mirrors the cancel flow.
    const [refillStage, setRefillStage] = useState(
        /** @type {'idle' | 'confirm' | 'submitting' | 'done'} */ ('idle'),
    );
    const [refillAmount, setRefillAmount] = useState('');
    const [refillError, setRefillError] = useState(/** @type {string | null} */ (null));
    const [refillResult, setRefillResult] = useState(/** @type {any | null} */ (null));
    // Owner's spendable balance of the give tick (coin-scale string),
    // backing the refill AmountField's Max button + "available" footer.
    const [refillBalance, setRefillBalance] = useState(
        /** @type {string | null} */ (null),
    );
    const [refillDivisibility, setRefillDivisibility] = useState(
        /** @type {number | string | null} */ (null),
    );
    // D-147: how many of the five refills are gone, derived from the lifecycle
    // events this page already loads. The refill now reaches the confirm page's
    // network dry run too, but this count is what says so on the form itself,
    // before a sixth refill is composed against a rule that rejects it every
    // time.
    const refillCount = useMemo(() => refillsUsed(lifecycle), [lifecycle]);

    // Edit (DISPENSER v2: reschedule EXPIRATION / update ALLOW_LIST /
    // BLOCK_LIST). Blank = leave unchanged (the indexer treats a null
    // field as "keep current"), so the form shows current values as
    // read-only context and only sends the fields the owner fills in.
    const [editStage, setEditStage] = useState(
        /** @type {'idle' | 'confirm' | 'submitting' | 'done'} */ ('idle'),
    );
    const [editExpiration, setEditExpiration] = useState('');
    const [editAllowList, setEditAllowList] = useState('');
    const [editBlockList, setEditBlockList] = useState('');
    // The edit panel's list pickers (G114): which one is open, the names of
    // the lists picked in this edit, and the wallet's own addresses on the
    // chain that the picker reads its "My lists" view from.
    const [editListPickerFor, setEditListPickerFor] = useState(/** @type {'allow' | 'block' | null} */ (null));
    const [editAllowPick, setEditAllowPick] = useState(/** @type {{ index: string, name: unknown } | null} */ (null));
    const [editBlockPick, setEditBlockPick] = useState(/** @type {{ index: string, name: unknown } | null} */ (null));
    const [chainAddresses, setChainAddresses] = useState(/** @type {any[]} */ ([]));
    const [currentListNames, setCurrentListNames] = useState(/** @type {Record<string, string>} */ ({}));
    const [editError, setEditError] = useState(/** @type {string | null} */ (null));
    const editFormErrors = useFormErrors();
    const [editResult, setEditResult] = useState(/** @type {any | null} */ (null));
    // Which fields the last submitted edit actually changed, so the done
    // screen can tailor its 1-hour-list-delay note.
    const [editedLists, setEditedLists] = useState(false);
    // Each setting has its own edit page (G104): the expiration page or the
    // allow and block lists page. Both compose the same DISPENSER v2 edit
    // through handleEdit; the page only decides which fields it shows.
    const [editPage, setEditPage] = useState(/** @type {'expiration' | 'lists'} */ ('expiration'));
    // The page's three tabs, Actions | Details | Activity (ActionsDetailsToggle,
    // G102); only the chosen tab's content shows and every viewer opens on
    // Actions. The page owns the pick so a form page opened from an action row
    // returns to the same tab.
    const [section, setSection] = useState(
        /** @type {'actions' | 'details' | 'activity'} */ ('actions'),
    );
    // The Buy form is a page of its own, opened from the Buy action row a
    // buyer sees first; Back returns to the tabs.
    const [buyOpen, setBuyOpen] = useState(false);
    // A route reused for another dispenser opens on its tabs, never on the
    // Buy page left open for the last one.
    useEffect(() => { setBuyOpen(false); }, [detailIdentity]);
    // Resolve the owner's give-tick balance when the refill form opens.
    useEffect(() => {
        const tick = String(dispenser?.give_tick || '').toUpperCase();
        if (refillStage === 'idle' || refillStage === 'done' || !ownerAddress || !tick) return undefined;
        if (typeof messaging.getAddressBalances !== 'function'
            && typeof messaging.getWalletBalances !== 'function') return undefined;
        if (!settings && !settingsError) return undefined;
        setRefillBalance(null);
        setRefillDivisibility(null);
        let cancelled = false;
        const activeNetwork = settings?.activeNetwork || 'mainnet';
        const accountId = ownerAddress.accountId || readActiveAccount(walletId) || undefined;
        const saved = !flowsLib.isDemoWallet(walletId)
            ? readBalanceCache(walletId, accountId, activeNetwork)
            : null;
        const cachedEntry = isBalanceCacheFresh(saved)
            ? (saved.balances?.[chainId] || []).find((entry) => (
                String(entry?.address || '').toLowerCase()
                === String(ownerAddress.address || '').toLowerCase()
            ))
            : null;
        const read = cachedEntry
            ? Promise.resolve(cachedEntry)
            : readDispenserAddressBalance({
                messaging,
                walletId,
                chainId,
                address: ownerAddress.address,
            });
        read.then((entry) => {
            if (cancelled || !entry) return;
            const rows = decoderLib.balancesFromSdk(entry.balances) || [];
            const match = rows.find((b) => String(b.tick).toUpperCase() === tick);
            setRefillBalance(tickAmountOf(entry, match));
            const rawMatch = (entry?.balances?.tokens || [])
                .find((b) => String(b?.tick || '').toUpperCase() === tick);
            setRefillDivisibility(rawMatch?.divisibility ?? null);
        })
            .catch(() => { /* footer just stays empty on failure */ });
        return () => { cancelled = true; };
    }, [refillStage, dispenser, ownerAddress, chainId, walletId, messaging, settings, settingsError]);

    const [cancelStage, setCancelStage] = useState(
        /** @type {'idle' | 'confirm' | 'submitting' | 'done'} */ ('idle'),
    );
    const [cancelError, setCancelError] = useState(/** @type {string | null} */ (null));
    const [cancelResult, setCancelResult] = useState(/** @type {any | null} */ (null));

    // Buy state, shared by the token-paid and coin-paid lanes.
    const [fills, setFills] = useState('1');
    const [buyStage, setBuyStage] = useState(
        /** @type {'idle' | 'submitting' | 'done'} */ ('idle'),
    );
    const [buyPassword, setBuyPassword] = useState('');
    const [buyError, setBuyError] = useState(/** @type {string | null} */ (null));
    const buyFormErrors = useFormErrors();
    const [buyResult, setBuyResult] = useState(/** @type {any | null} */ (null));
    const buyPasswordRef = useRef('');
    buyPasswordRef.current = buyPassword;
    const [copied, setCopied] = useState(/** @type {string | null} */ (null));
    const [copyError, setCopyError] = useState(/** @type {string | null} */ (null));
    const { announce } = useToast();

    const descriptor = chainRegistry.get(chainId);

    // Network-fee tier picker (Low / Normal / Fast / Custom) shared by the
    // close and refill forms, mirroring ComposeMessage / Send.
    const [feePick, setFeePick] = useState(
        /** @type {{ mode: 'low' | 'normal' | 'fast' | 'custom', customRate?: number }} */ ({ mode: 'normal' }),
    );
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
    const selectedFeeEstimate = feePick.mode === 'custom'
        ? feeCustomEstimate
        : (feeTiers ? feeTiers[feePick.mode] : null);
    // Picked rate in the encoder's feePerKb unit; null falls back to the
    // encoder's default pricing.
    const feePerKb = (selectedFeeEstimate && selectedFeeEstimate.unit
        && Number.isFinite(selectedFeeEstimate.rateValue) && selectedFeeEstimate.rateValue > 0)
        ? displayRateToSettingsCustom(selectedFeeEstimate.unit, selectedFeeEstimate.rateValue)
        : null;
    const dispenserExplorerUrl = explorerPageUrl({
        chainId,
        kind: 'dispenser',
        value: actionIndex,
        settings,
    });
    const NATIVE_TICKER_BY_CHAIN = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' };
    const feeCoinTicker = descriptor?.coin
        ? (NATIVE_TICKER_BY_CHAIN[descriptor.coin] || descriptor.coin.toUpperCase())
        : '';

    // PC-51: the owner actions on this screen compose DISPENSER
    // updates, and off Bitcoin the native-coin output IS the protocol fee
    //Without this flag the action confirms on chain and the indexer
    // then rejects it "insufficient fee (native coin output required)" while
    // this screen reports the edit as applied.
    //
    // Threaded on ALL THREE owner paths, not just the one known to be priced.
    // Which DISPENSER updates carry a fee is consensus knowledge (the gas
    // schedule plus the expiration free-days rule) that changes without the
    // wallet, and `protocolFeeRow.js` is explicit that the client must not keep
    // a list of unpriced actions to check against. The submit path quotes for
    // real and `applyNativeFeePreflight` builds no fee output for a zero quote,
    // so threading it everywhere is correct on a free action and correct when
    // consensus starts pricing one; enumerating would be wrong the day it does.
    const nativeFee = useNativeFee(chainId, { messaging, chainId });
    const clearOwnerActionErrors = useCallback(() => {
        setCancelError(null);
        setRefillError(null);
        setEditError(null);
    }, []);
    // Load the dispenser action + wallet addresses (to detect ownership)
    // in parallel. Recent dispenses come on a best-effort basis;
    // failure there still lets the user see the dispenser metadata.
    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setLoadError(null);
        setAction(null);
        setDispenser(null);
        setDispenses([]);
        setDispensesLoaded(false);
        setLifecycle([]);
        setLifecycleLoaded(false);
        setOwnerAddress(null);
        setCreatorHeld(false);
        setHeldAddresses([]);
        setBuyerAddresses([]);
        setBuyerAddressId(null);
        setBuyerAddressPickerOpen(false);
        if (!/^\d+$/.test(String(actionIndex || ''))) {
            setLoadError(t('screen.DispenserDetail.dispenserIdMustBeAWholeNumber', {}, "Dispenser ID must be a whole number."));
            setLoading(false);
            return () => { cancelled = true; };
        }
        // Demo wallet: resolve the fixture row (owned by the first address
        // on this chain) instead of querying an explorer.
        const isDemo = isDemoWallet;
        Promise.all([
            isDemo
                ? Promise.resolve(null)
                : messaging.getDispenserByActionIndex({ chainId, actionIndex })
                    .then((resp) => (cancelled ? null : resp))
                    .catch((err) => { if (!cancelled) throw err; }),
            messaging.getAddressesByChain(walletId)
                .then((byChain) => (cancelled ? null : byChain))
                .catch(() => null),
            typeof messaging.getActiveAddresses === 'function'
                ? Promise.resolve(messaging.getActiveAddresses(walletId)).catch(() => ({}))
                : Promise.resolve({}),
        ]).then(([realResp, addrsByChain, activeByChain]) => {
            let resp = realResp;
            if (isDemo && !cancelled) {
                const first = (addrsByChain?.[chainId] || [])[0]?.address;
                const rows = first ? flowsLib.synthesizeDemoDispensers(chainId, first) : [];
                const marketRows = flowsLib.synthesizeDemoMarketDispensers(chainId);
                resp = [...rows, ...marketRows]
                    .find((r) => String(r.action_index) === String(actionIndex)) || null;
            }
            if (cancelled) return;
            const act = pickAction(resp);
            const disp = pickDispenser(resp);
            if (!act) {
                setLoading(false);
                return;
            }
            setAction(act);
            setDispenser(disp);

            const source = disp?.source || act?.source;
            const hostAddr = disp?.address || disp?.get_address || '';
            if (addrsByChain) {
                const onChain = (addrsByChain[chainId] || []);
                // The protocol lets either the creator or the dispenser address
                // close, refill or edit, so holding either makes this wallet an
                // owner. The creator signs when held: its close returns escrow to it.
                const creator = source ? onChain.find((a) => a.address === source) : null;
                const host = !creator && hostAddr ? onChain.find((a) => a.address === hostAddr) : null;
                if (creator || host) setOwnerAddress(creator || host);
                setCreatorHeld(Boolean(creator));
                setHeldAddresses(onChain.map((a) => a.address).filter(Boolean));
                setChainAddresses(onChain);
                // Pre-populate the buyer-address picker with this wallet's
                // HD addresses on the dispenser's chain. Non-HD (watch-
                // only) addresses are filtered out because they can't
                // sign. The default is the chain's active address, else
                // the newest external address, as Send does.
                const spendable = onChain.filter(
                    (a) => a.source === 'hd'
                        && externalIndexOf(a.derivationPath) !== null,
                );
                setBuyerAddresses(spendable);
                if (spendable.length > 0) {
                    setBuyerAddressId(preferredSourceId(spendable, activeByChain?.[chainId]));
                }
            }
            setLoading(false);

            if (isDemo) {
                setDispenses(flowsLib.synthesizeDemoDispenses(actionIndex));
                setDispensesLoaded(true);
                setLifecycleLoaded(true);
            } else if (source) {
                // Fills of THIS dispenser, keyed by its action index. The source
                // lane answers "fills on this address", which over-reports as soon
                // as the address hosts a second dispenser - the normal case, since
                // dispensers open on their creator's source. Older explorers have
                // no dispenser lane, so fall back to the source lane and let
                // matchingDispenses() filter what it can (D-38).
                messaging.getDispenses({ chainId, query: actionIndex, type: 'dispenser' })
                    .then((d) => {
                        if (cancelled) return;
                        setDispenses(extractRows(d));
                        setDispensesLoaded(true);
                    })
                    .catch(() => messaging.getDispenses({ chainId, query: source, type: 'source' })
                        .then((d) => {
                            if (cancelled) return;
                            setDispenses(extractRows(d));
                            setDispensesLoaded(true);
                        }))
                    .catch(() => { /* best-effort; detail still usable without dispenses */ })
                    .finally(() => { if (!cancelled) setDispensesLoaded(true); });
                // PC-21: the rest of the lifecycle (refills/edits, closes,
                // expirations). Best-effort; scoped to this dispenser by its
                // action index when the event rows carry it.
                if (typeof messaging.getDispenserLifecycle === 'function') {
                    // 'cancels' is the owner's own cancel action - the one that STARTS
                    // the 1-hour close window - while 'closes' is the completion the chain
                    // writes when the window ends. Omitting it left the cancel invisible on
                    // the timeline for that whole hour, right after the owner took it (D-45).
                    const lanes = ['edits', 'cancels', 'closes', 'expires'].map((kind) => ({ kind, query: source }));
                    // The cancels feed is keyed by the cancelling address, and the
                    // dispenser address may close too, so its cancel (which dates the
                    // close window) is read from that address as well.
                    const canceller = disp?.cancelled_by;
                    if (canceller && canceller !== source) lanes.push({ kind: 'cancels', query: canceller });
                    Promise.all(lanes.map(({ kind, query }) => messaging
                        .getDispenserLifecycle({ chainId, kind, query, type: 'address' })
                        .then((r) => ({ kind, rows: extractRows(r) }))
                        .catch(() => ({ kind, rows: [] }))))
                        .then((results) => {
                            if (cancelled) return;
                            const evs = [];
                            const seenEvents = new Set();
                            for (const { kind, rows } of results) {
                                for (const row of rows) {
                                    const dai = row.dispenser_action_index;
                                    if (dai != null && String(dai) !== String(actionIndex)) continue;
                                    // Two lanes can return the same row when both addresses are read.
                                    const eventKey = row.action_index != null ? `${kind}:${row.action_index}` : null;
                                    if (eventKey && seenEvents.has(eventKey)) continue;
                                    if (eventKey) seenEvents.add(eventKey);
                                    evs.push({ kind, row });
                                }
                            }
                            setLifecycle(evs);
                            setLifecycleLoaded(true);
                        })
                        .catch(() => { if (!cancelled) setLifecycleLoaded(true); });
                } else {
                    setLifecycleLoaded(true);
                }
            } else {
                setDispensesLoaded(true);
                setLifecycleLoaded(true);
            }
        }).catch((err) => {
            if (!cancelled) {
                setLoadError(readFailureMessage(err, t('screen.DispenserDetail.loadThisDispenser', {}, "load this dispenser")));
                setLoading(false);
            }
        });
        return () => { cancelled = true; };
    }, [walletId, chainId, actionIndex, messaging, reloadKey, isDemoWallet]);

    const cancelParams = useMemo(() => ({
        VERSION: '1',
        DISPENSER_ACTION_INDEX: String(actionIndex),
    }), [actionIndex]);

    const decodedCancel = useMemo(() => {
        if (cancelStage !== 'confirm' && cancelStage !== 'submitting') return null;
        return decoderLib.decodeAction({
            action: 'DISPENSER',
            params: cancelParams,
            chainId,
            chainRegistry,
        });
    }, [cancelStage, cancelParams, chainId]);

    // Buyer lanes, both through messaging.sendToken so the wallet signs and
    // broadcasts through the standard pipeline:
    //   - Token-paid (dispenser.get_tick non-empty): an XChain SEND of
    //     GET_TICK to the dispenser address.
    //   - Coin-paid (dispenser.get_coin set, dispenser.get_tick empty): a
    //     bare native-coin payment to the dispenser address per DISPENSER.md
    //     ("no XChain action needed from the buyer"). Sending the chain's
    //     native ticker through the same flow IS that payment: the flow
    //     appends the real destination output and drops the empty action
    //     (flows/nativePayment.js). A fiat-priced dispenser stays on the
    //     pay-here panel, because the coin owed is fixed only when the payment
    //     lands and the wallet cannot size it in advance.
    //   The pay-here panel stays for coin-paid dispensers either way, for a
    //   buyer paying from another wallet.
    const getTick = dispenser?.get_tick || '';
    const getCoin = dispenser?.get_coin || '';
    const getAmount = dispenser?.get_amount;
    const giveTick = dispenser?.give_tick;
    const giveAmount = dispenser?.give_amount;
    // D-144: a FIAT-priced dispenser stores NO coin price. GET_AMOUNT is 0 by
    // protocol convention and the real price is derived at settlement from
    // FIAT_AMOUNT and the validator snapshot for GET_COIN (dispense.js ->
    // reversePriceMatch). This panel priced straight off GET_AMOUNT and so told
    // a buyer to "Send exactly 0 LTC per fill" - an instruction that costs them
    // a network fee and buys nothing. The explorer already serves `fiat`,
    // `fiat_amount` and `oracle_address` on the dispenser row; read them and say
    // what is actually true instead of quoting a zero as if it were a price.
    const fiatCode = dispenser?.fiat || dispenser?.fiat_code || '';
    const fiatAmount = dispenser?.fiat_amount;
    const oracleAddress = dispenser?.oracle_address || '';
    const isFiatPriced = Boolean(fiatCode) && (Boolean(oracleAddress) || fiatAmount != null);
    // Where a buyer sends payment. The by-action-index read path returns the
    // flattened action row, which carries `get_address`/`source` but no
    // `address` column, so keying only on `address` left the pay-to-buy panel
    // showing a blank address and kept the token-paid Buy button disabled.
    // Order follows the protocol: GET_ADDRESS when the dispenser set one,
    // otherwise the source that opened it.
    const dispAddr = dispenser?.address
        || dispenser?.get_address
        || dispenser?.source
        || action?.source
        || '';
    // A Mode B dispenser prices its fills from a quote published by SOMEONE
    // ELSE, at an address named on the dispenser row - so the price a buyer
    // needs is one lookup away and the panel used to make it nobody's job. The
    // consequences of not knowing are asymmetric and both bad: pay too little
    // and the dispense is refused with the coin KEPT (dispense.js runs the
    // price match after the payment has already moved), pay too much and the
    // remainder is floored away and kept as a tip.
    useEffect(() => {
        setOracleQuote(null);
        setOracleQuoteChecked(false);
        if (!oracleAddress || fiatAmount != null) { setOracleQuoteChecked(true); return undefined; }
        if (typeof messaging?.oracleFeeds !== 'function') { setOracleQuoteChecked(true); return undefined; }
        let cancelled = false;
        messaging.oracleFeeds({ chainId, address: oracleAddress })
            .then((feeds) => {
                if (cancelled) return;
                // An oracle may run many feeds in parallel; a dispenser is
                // priced by exactly the one matching its own (coin, tick,
                // fiat). Picking any other would quote a different asset's
                // price with total confidence.
                const match = (Array.isArray(feeds) ? feeds : []).find((f) => f
                    && String(f.coin || '').toUpperCase() === String(getCoin || '').toUpperCase()
                    && String(f.tick || '').toUpperCase() === String(giveTick || '').toUpperCase()
                    && String(f.fiat || '').toUpperCase() === String(fiatCode || '').toUpperCase());
                // `live`, never `pending`: a published quote is inert for 24
                // hours, so the maturing one prices nothing yet and showing it
                // would be a price no payment made today can buy at.
                setOracleQuote(match?.live || null);
                setOracleQuoteChecked(true);
            })
            .catch(() => { if (!cancelled) setOracleQuoteChecked(true); });
        return () => { cancelled = true; };
    }, [oracleAddress, fiatAmount, fiatCode, getCoin, giveTick, chainId, messaging]);

    // Live status: everything that can change after the create - the 1-hour
    // "cancelling" close window, expiry, sold-out - plus the post-edit
    // expiration and allow/block lists. The by-action-index read path returns
    // these in a `state` block (the create columns beside it keep their
    // ORIGINAL values, so reading those shows stale terms after an edit).
    // `current_status` is the list-lane spelling and demo fixtures carry only
    // the create `status`; both stay as fallbacks. Reading `current_status`
    // alone left liveStatus at 'valid' forever, which disabled Close / Refill /
    // Edit on every real dispenser and hid the close-window banner (D-39).
    const liveState = flowsLib.dispenserLiveState(dispenser);
    const liveStatus = liveState.status;
    const isOpen = liveStatus === 'open';
    const isClosing = liveStatus === 'cancelling';
    // The dispenser record names who closed it but not when, so the close
    // window is dated from the cancel row the Activity tab already loads.
    const cancelTimestamp = useMemo(
        () => (isClosing
            ? dispenserCancelTimestamp(lifecycle.filter((e) => e.kind === 'cancels').map((e) => e.row), actionIndex)
            : null),
        [isClosing, lifecycle, actionIndex],
    );
    // Re-render once a minute while a countdown is on screen. The close is
    // judged by the chain's protocol time, not the wall clock, so the same
    // timer re-reads that time, at most once per CHAIN_TIME_REFRESH_MS.
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [chainClock, setChainClock] = useState(
        /** @type {null | { chainTime: number, chainTimeReadAtMs: number }} */ (null),
    );
    useEffect(() => {
        if (cancelTimestamp == null) return undefined;
        let stopped = false;
        let lastReadMs = -Infinity;
        const tick = () => {
            const now = Date.now();
            setNowMs(now);
            if (now - lastReadMs < CHAIN_TIME_REFRESH_MS) return;
            // Demo dispensers are fixtures with no chain to read.
            if (isDemoWallet || typeof messaging?.getChainTipBlockTime !== 'function') return;
            lastReadMs = now;
            // A failed read keeps the last chain time, which the countdown
            // keeps advancing by local elapsed time.
            messaging.getChainTipBlockTime({ chainId, withProtocolTime: true })
                .then((r) => { if (!stopped) setChainClock(chainClockFromTipRead(r, Date.now())); })
                .catch(() => {});
        };
        tick();
        const stopTimer = startVisibleInterval(tick, 60000);
        return () => { stopped = true; stopTimer(); };
    }, [cancelTimestamp, chainId, messaging, isDemoWallet]);
    const closeEta = cancelTimestamp != null
        ? dispenserCloseEta(cancelTimestamp, { nowMs, ...(chainClock || {}) })
        : null;
    const isTerminal = isTerminalDispenserStatus(liveStatus);
    // An ownership dispenser's form lane does not exist (DispenserForm has no
    // GIVE_OWNERSHIP), and a sold one no longer has the ownership to offer.
    const canOpenAgain = isTerminal && creatorHeld && typeof onOpenAgain === 'function'
        && Number(dispenser?.give_ownership || 0) !== 1;
    // Holding only the dispenser address grants close / refill / edit but no
    // origin standing, so such a wallet may not open a new dispenser there.
    const ownsOnlyDispenserAddress = Boolean(ownerAddress) && !creatorHeld;
    const creatorSource = dispenser?.source || action?.source || '';
    const priceStale = isDispenserPriceStale(dispenser);
    const currentExpiration = liveState.expiration;
    const currentAllowList = boundListIndex(liveState.allowList);
    const currentBlockList = boundListIndex(liveState.blockList);
    const listEditBlockTime = useChainTipBlockTime(
        messaging, chainId, LIST_EDIT_REMOVE_ACTIVATION_TIMES[chainId] > 0,
    );
    const canRemoveList = isListEditRemoveActive({ chainId, blockTime: listEditBlockTime });
    // Fills this dispenser can still pay out, shown as a bubble next to the
    // dispense count and used to cap the buy panel's Max. Needs the LIVE
    // escrow: `escrow_remaining` is the demo fixtures' spelling and the real
    // read path serves the drawn-down figure as state.give_remaining, so
    // reading the fixture name alone left this null on every real dispenser
    // (no escrow shown, and Max bounded only by what the buyer could afford).
    const escrowRemaining = liveState.giveRemaining;
    const remainingFills = useMemo(
        () => remainingFillsFrom(escrowRemaining, dispenser?.give_amount),
        [escrowRemaining, dispenser],
    );
    const hasCompleteFill = remainingFills == null || remainingFills > 0n;
    const isTokenPaid = Boolean(getTick) && !!getAmount;
    const isCoinPaid = !getTick && Boolean(getCoin) && !!getAmount;
    // What a buyer pays with: the payment token, or the chain's native coin.
    // The native ticker comes from the chain descriptor, because it is what
    // the send flow matches to recognise a native payment; the row's
    // `get_coin` must agree, or this wallet cannot pay the dispenser at all.
    const coinBuyable = isCoinPaid && !isFiatPriced && Boolean(feeCoinTicker)
        && String(getCoin).toUpperCase() === feeCoinTicker;
    const payTick = isTokenPaid ? getTick : (coinBuyable ? feeCoinTicker : '');
    const fiatCurrency = settings?.fiatCurrency || 'USD';
    const payFiatRate = useTickFiatRate({
        chainCoin: descriptor?.coin,
        tick: payTick,
        nativeTicker: feeCoinTicker,
        fiatCurrency,
        allowCoingeckoFallback: settings?.privacy?.priceDataEnabled !== false,
        enabled: embedded && descriptor?.networkKind === 'mainnet' && Boolean(payTick),
    });
    const canBuyWithSend = (isTokenPaid || coinBuyable) && buyerAddresses.length > 0
        && !ownerAddress && isOpen && hasCompleteFill;
    const showPayHere = isCoinPaid && !ownerAddress && isOpen && hasCompleteFill;

    // A coin-paid dispenser can be priced below the chain's dust floor (one
    // opened before the create form refused that, or by another client), and the
    // indexer still fills floor(paid / GET_AMOUNT) times - so the smallest
    // payment a buyer can send is many fills, and asking for fewer builds a
    // payment every node refuses. Gated on `coinBuyable` alone: that already
    // excludes FIAT-priced rows (GET_AMOUNT 0) and token-paid ones, which is
    // the only lane this floor applies to.
    const priceFloor = useMemo(
        () => (coinBuyable ? dispenserPriceFloor({ coin: descriptor?.coin, getAmount }) : null),
        [coinBuyable, descriptor, getAmount],
    );
    const minFills = priceFloor ? priceFloor.minFills : 1;

    const fillsCount = useMemo(() => {
        const value = String(fills).trim();
        if (!/^\d+$/.test(value)) return null;
        const count = BigInt(value);
        return count > 0n ? count : null;
    }, [fills]);
    const fillsError = fillsCount == null
        ? t('screen.DispenserDetail.enterAWholeNumberOfFillsAtLeast', {}, "Enter a whole number of fills, at least 1.")
        : null;
    const inventoryError = fillsCount != null && remainingFills != null && fillsCount > remainingFills
        ? t('screen.DispenserDetail.onlyCompleteFillRemainReduceTheNumberOf', { remainingFills: Number(remainingFills) }, "Only {remainingFills} complete {remainingFills, plural, one {fill} other {fills}} remain. Reduce the number of fills.")
        : null;

    // Default Fills to the floor the first time a dispenser needing one loads,
    // so a buyer who never learns dispensers can be priced under dust does not
    // find out by broadcasting a refused payment. Keyed to the load, not just
    // to `minFills`, so a buyer who edits Fills back down is not overridden a
    // second time by the same value recomputing.
    const fillsDefaultedForRef = useRef(/** @type {string | null} */ (null));
    useEffect(() => {
        const loadKey = `${actionIndex}:${reloadKey}`;
        if (loading || minFills <= 1 || fillsDefaultedForRef.current === loadKey) return;
        fillsDefaultedForRef.current = loadKey;
        setFills(String(minFills));
    }, [actionIndex, reloadKey, loading, minFills]);

    // True only when NO fill count helps: the dispenser's entire remaining
    // escrow can't reach the floor, so every payment it could still pay out
    // is refused regardless of what the buyer types.
    const dispenserPricedBelowFloor = useMemo(() => {
        if (!priceFloor || minFills <= 1 || remainingFills == null) return false;
        return remainingFills < BigInt(minFills);
    }, [priceFloor, minFills, remainingFills]);

    // The blocking message, in the same style as Send.jsx's dustBlock: either
    // a per-buy dust violation the buyer fixes by raising Fills, or, when the
    // dispenser can't be bought from at any fill count, a fixed refusal.
    const buyDustBlock = useMemo(() => {
        if (!priceFloor || minFills <= 1) return null;
        if (dispenserPricedBelowFloor) {
            return t('screen.DispenserDetail.cannotBuyAsPriced', {
                floor: priceFloor.floor,
                feeCoinTicker,
            }, "This dispenser can't be bought from as priced: every payment it can still pay out prices below the {floor} {feeCoinTicker} minimum the network will relay.");
        }
        if (fillsCount != null && fillsCount < BigInt(minFills)) {
            return t('screen.DispenserDetail.buyingFewerThanFillsBuildsAPaymentUnder', { minFills: minFills, floor: priceFloor.floor, feeCoinTicker: feeCoinTicker, minFills2: minFills }, "Buying fewer than {minFills} fills builds a payment under {floor} {feeCoinTicker}, which every node refuses. Enter at least {minFills2} fills to buy from this dispenser.");
        }
        return null;
    }, [priceFloor, minFills, dispenserPricedBelowFloor, fillsCount, feeCoinTicker]);

    // Retract the refusal once Fills clears it, identity-matched against what
    // this guard itself pushed (mirrors Send.jsx's dustErrorRef) so an
    // unrelated submit failure sitting in buyError is never wiped out from
    // under the buyer.
    const buyDustErrorRef = useRef(/** @type {string | null} */ (null));
    useEffect(() => {
        if (buyDustBlock) return;
        const pushed = buyDustErrorRef.current;
        buyDustErrorRef.current = null;
        setBuyError((prev) => (prev !== null && prev === pushed ? null : prev));
    }, [buyDustBlock]);

    // The plain-language line shown whenever a purchase floor applies at all,
    // even before Fills holds an invalid value.
    const minFillsNotice = (priceFloor && minFills > 1 && !dispenserPricedBelowFloor)
        ? t('screen.DispenserDetail.theSmallestPurchaseIsFillsPaymentsUnderAre', { minFills: minFills, minPayment: priceFloor.minPayment, feeCoinTicker: feeCoinTicker, feeCoinTicker2: feeCoinTicker, floor: priceFloor.floor, feeCoinTicker3: feeCoinTicker }, "The smallest purchase is {minFills} fills ({minPayment} {feeCoinTicker}): {feeCoinTicker2} payments under {floor} {feeCoinTicker3} are refused by every node.")
        : null;

    const totalPayAmount = useMemo(() => {
        if (!getAmount || fillsCount == null) return null;
        // `buyRequest` sends this exact value on the wire as the SEND amount,
        // so it must be computed in exact decimal space. Float multiplication
        // drifts ('0.1' x 3 -> '0.30000000000000004') and collapses tiny
        // amounts to scientific notation ('0.00000001' x 3 -> '3e-8'), either
        // of which the encoder rejects or mis-prices. The display string is
        // derived from this same exact value.
        return multiplyAmounts(getAmount, fillsCount.toString());
    }, [getAmount, fillsCount]);

    const totalReceive = useMemo(() => {
        if (!giveAmount || fillsCount == null) return null;
        return multiplyAmounts(giveAmount, fillsCount.toString());
    }, [giveAmount, fillsCount]);

    // What ONE fill of a Mode B (oracle-priced) dispenser costs in its fiat
    // currency. The oracle publishes the price of one TOKEN - its own publishing
    // form says "Price of one <TICK> in <FIAT>" - and a fill is GIVE_AMOUNT
    // tokens, so the figure a buyer has to send is the quote multiplied out. The
    // panel used to print the bare quote as the fill price, which was right about
    // the chain of the day (settlement spent the quote as the price of one whole
    // fill) and wrong about the price: it under-stated a GIVE_AMOUNT-5 fill by
    // 5x. Settlement now divides by GIVE_AMOUNT
    // (DISPENSER_ORACLE_PER_TOKEN_PRICE), so per-token is what the quote means
    // everywhere and this multiplication is what a buyer owes.
    //
    // Exact decimal multiplication, never floats: a fiat price of '0.05' times a
    // GIVE_AMOUNT of '3' has to read 0.15, not 0.15000000000000002.
    // Null whenever there is nothing trustworthy to multiply (no live quote, or
    // an ownership dispenser, which carries no GIVE_AMOUNT and sells one record
    // rather than a token quantity), so the copy falls through to its explicit
    // "no price to show" branch instead of quoting a guess.
    const oracleFillPrice = useMemo(() => {
        if (oracleQuote?.value == null) return null;
        if (!giveAmount) return String(oracleQuote.value);
        return multiplyAmounts(String(oracleQuote.value), String(giveAmount));
    }, [oracleQuote, giveAmount]);

    async function handleCopy(text, label) {
        const { ok } = await copyText(text);
        if (ok) {
            setCopyError(null);
            setCopied(label);
            setTimeout(() => setCopied(null), 1500);
            haptic.tap();
            announce(label === 'address' ? t('screen.DispenserDetail.dispenserAddressCopied', {}, "Dispenser address copied.") : t('screen.DispenserDetail.actionIndexCopied', {}, "Action index copied."));
            return;
        }
        setCopied(null);
        haptic.error();
        setCopyError(t('components.logConsole.copyFailedClipboardUnavailable', {}, "Copy failed: clipboard unavailable"));
    }

    const buyerAddress = useMemo(() => {
        if (!buyerAddressId) return null;
        return buyerAddresses.find((a) => a.id === buyerAddressId) || null;
    }, [buyerAddressId, buyerAddresses]);

    // Apply the same three policy pairs as settlement: the dispenser, the
    // payment token, and the dispensed token. Each list read uses its resolved
    // current membership through listMembers().

    // Fetch current token-policy pointers on every assessment so token edits
    // cannot leave the detail page using metadata from an earlier render.
    // Deduplicate shared list references before reading their memberships.

    // Keep failed reads unknown; only a resolved membership answer drives a
    // refusal verdict.
    // An Approve-time read passes `fresh` so it reflects the indexer at Approve,
    // past the explorer wrapper's read reuse and the HTTP cache.
    const readBuyerPolicies = useCallback(async ({ fresh = false } = {}) => {
        const tag = fresh ? { fresh: true } : {};
        const readToken = async (tick) => {
            if (isDemoWallet || !tick || typeof messaging.getTokenInfo !== 'function') return null;
            try {
                return await messaging.getTokenInfo({ chainId, tick, ...tag });
            } catch {
                return null;
            }
        };
        const [paymentInfo, giveInfo] = await Promise.all([
            readToken(getTick),
            readToken(giveTick),
        ]);
        const refs = [
            { scope: 'dispenser', allowList: currentAllowList, blockList: currentBlockList },
            { scope: t('screen.DispenserDetail.paymentToken', {}, "payment token"), allowList: paymentInfo?.allowList, blockList: paymentInfo?.blockList },
            { scope: t('screen.DispenserDetail.dispensedToken', {}, "dispensed token"), allowList: giveInfo?.allowList, blockList: giveInfo?.blockList },
        ];
        const indexes = [...new Set(refs
            .flatMap((policy) => [policy.allowList, policy.blockList])
            .filter((index) => index != null && String(index) !== '')
            .map(String))];
        const members = new Map();
        if (!isDemoWallet && typeof messaging.getListByActionIndex === 'function') {
            await Promise.all(indexes.map(async (index) => {
                try {
                    const detail = await messaging.getListByActionIndex({ chainId, actionIndex: index, ...tag });
                    members.set(index, listMembers(detail));
                } catch {
                    members.set(index, null);
                }
            }));
        }
        return refs.map((policy) => ({
            ...policy,
            allowMembers: policy.allowList != null
                ? members.get(String(policy.allowList)) ?? null : null,
            blockMembers: policy.blockList != null
                ? members.get(String(policy.blockList)) ?? null : null,
        }));
    }, [chainId, currentAllowList, currentBlockList, getTick, giveTick, messaging, isDemoWallet]);

    const [buyerPolicies, setBuyerPolicies] = useState(/** @type {any[]} */ ([]));
    const [eligibilityChecking, setEligibilityChecking] = useState(true);
    useEffect(() => {
        let live = true;
        setEligibilityChecking(true);
        readBuyerPolicies()
            .then((policies) => {
                if (!live) return;
                setBuyerPolicies(policies);
                setEligibilityChecking(false);
            })
            .catch(() => { if (live) setEligibilityChecking(false); });
        return () => { live = false; };
    }, [readBuyerPolicies]);

    // Judge only the address the purchase flow will actually put in `from`.
    const buyerVerdict = useMemo(() => buyerListVerdict({
        addresses: buyerAddress?.address ? [buyerAddress.address] : [],
        policies: buyerPolicies,
    }), [buyerAddress, buyerPolicies]);
    const dispenserVerdict = useMemo(() => buyerListVerdict({
        addresses: dispAddr ? [dispAddr] : [],
        policies: buyerPolicies,
    }), [dispAddr, buyerPolicies]);
    const dispenserSelfBarred = dispenserVerdict.verdict === 'refused';
    const buyerEligibilityBarred = buyerVerdict.verdict === 'refused';
    const buyerListNotice = dispenserSelfBarred
        ? dispenserRefusesEveryoneMessage()
        : buyerListMessage(buyerVerdict);
    const tokenPolicyDescriptions = buyerPolicies.flatMap((policy) => {
        if (policy.scope === 'dispenser') return [];
        const descriptions = [];
        if (policy.allowList != null && String(policy.allowList) !== '') {
            descriptions.push(t('screen.DispenserDetail.allowList', { scope: policy.scope, allowList: policy.allowList }, "{scope} allow-list #{allowList}"));
        }
        if (policy.blockList != null && String(policy.blockList) !== '') {
            descriptions.push(t('screen.DispenserDetail.blockList', { scope: policy.scope, blockList: policy.blockList }, "{scope} block-list #{blockList}"));
        }
        return descriptions;
    });

    const refreshBuyerEligibility = useCallback(async (
        expectedIdentity = detailIdentityRef.current,
        { fresh = false } = {},
    ) => {
        if (expectedIdentity !== detailIdentityRef.current) return true;
        setEligibilityChecking(true);
        const policies = await readBuyerPolicies({ fresh });
        if (expectedIdentity !== detailIdentityRef.current) return true;
        setBuyerPolicies(policies);
        setEligibilityChecking(false);
        const payerVerdict = buyerListVerdict({
            addresses: buyerAddress?.address ? [buyerAddress.address] : [],
            policies,
        });
        const payToVerdict = buyerListVerdict({
            addresses: dispAddr ? [dispAddr] : [],
            policies,
        });
        return payerVerdict.verdict === 'refused' || payToVerdict.verdict === 'refused';
    }, [buyerAddress, dispAddr, readBuyerPolicies]);

    // D-37: what the paying address actually holds of the payment
    // token, through the same hook that backs every other form's Max +
    // "N available" footer. Without it the buy panel was the one spending
    // surface in the wallet with no funding check, and a buyer holding zero
    // could sign and broadcast a SEND the chain rejected as `invalid:
    // insufficient funds` - a network fee paid for nothing.
    const buyBalance = useTickBalance({
        messaging,
        walletId,
        chainId,
        address: canBuyWithSend ? buyerAddress?.address : null,
        tick: payTick,
    });

    // Largest whole fill count the balance covers: floor(balance / price),
    // exact (the same reason remainingFillsFrom exists - float division
    // misfloors ordinary token amounts).
    const affordableFills = useMemo(
        () => remainingFillsFrom(buyBalance, getAmount),
        [buyBalance, getAmount],
    );
    // Max offers what the buyer can both afford AND actually receive: paying
    // past the escrow's remaining fills buys nothing.
    const maxBuyFills = useMemo(() => {
        if (affordableFills == null) return null;
        if (remainingFills == null) return affordableFills;
        return affordableFills < remainingFills ? affordableFills : remainingFills;
    }, [affordableFills, remainingFills]);
    const onMaxFills = useCallback(() => {
        if (maxBuyFills == null || maxBuyFills <= 0n) return;
        setFills(maxBuyFills.toString());
        buyFormErrors.clear(`dispenser-${actionIndex}-dispenses`);
    }, [actionIndex, buyFormErrors, maxBuyFills]);

    // This local funding check can prove the buyer cannot pay, never that the
    // fill will land. A failure blocks review; successful network checks belong
    // only to the shared confirmation body.
    const buyPreflight = useMemo(() => {
        if (!canBuyWithSend || !totalPayAmount || buyBalance == null) return null;
        const covered = compareAmounts(buyBalance, totalPayAmount);
        if (covered == null) return null;
        const tickLabel = String(payTick || '').toUpperCase();
        return {
            verdict: covered < 0 ? 'fail' : 'pass',
            restricted: true,
            findings: covered < 0
                ? [{
                    // The registry code, hand-copied as a literal for the same
                    // reason the pre-flight Tier-1 codes are literals: nothing
                    // in packages/core may pull the SDK into the extension
                    // bundle. `findings[].code` has ONE normative home
                    // (FINDING_CODES in the SDK's preflight/constants.js)
                    // because the code is the IDENTITY every code-keyed consumer
                    // matches on - the override key (utils/preflightFindingKey.js),
                    // the Approve gate (hooks/useConfirmAction.js), the panel's
                    // ack test id - so a code invented at this call site is one
                    // none of them can recognise. The wallet's other producer of
                    // this report shape (packages/web/src/hostBridge.js) already
                    // emits the registry literal.
                    //
                    // `overridable: false` diverges from the registry's `network`
                    // classification of this code, deliberately. That
                    // classification exists to give the user an escape hatch from
                    // a censored or stale NETWORK answer; this report is local
                    // arithmetic against a balance this wallet already read, so
                    // there is no staleness to trade against and an override
                    // would buy only a rejected action and a wasted fee. The same
                    // reasoning is written out at length in
                    // test/e2e/tests/dispensers/buy-funding.regtest.spec.js.
                    code: 'BALANCE_INSUFFICIENT',
                    severity: 'error',
                    overridable: false,
                    message: t('screen.DispenserDetail.thisBuyPaysButThisAddressHolds', { formatWithThousands: formatWithThousands(totalPayAmount), tickLabel: tickLabel, formatWithThousands2: formatWithThousands(buyBalance), tickLabel2: tickLabel }, "This buy pays {formatWithThousands} {tickLabel}, but this address holds {formatWithThousands2} {tickLabel2}."),
                }]
                : [],
            unverified: [{
                check: 'dispenser_state',
                reason: t('screen.DispenserDetail.theDispenserCanStillCloseOrSellOut', { top: isTokenPaid
                    ? t('screen.DispenserDetail.onlyYourPaymentTokenBalanceWasChecked', {}, "Only your payment-token balance was checked.")
                    : t('screen.DispenserDetail.onlyYourBalanceWasCheckedAndTheNetwork', { tickLabel }, "Only your {tickLabel} balance was checked, and the network fee comes on top.") }, "{top} The dispenser can still close or sell out before your payment confirms."),
            }],
        };
    }, [canBuyWithSend, totalPayAmount, buyBalance, payTick, isTokenPaid]);
    const buyUnderfunded = buyPreflight?.verdict === 'fail';

    const buyHw = isHwSource(buyerAddress);
    const [buyHwStatus, setBuyHwStatus] = useState('idle');
    const onBuyHwStatusChange = useCallback(({ status }) => setBuyHwStatus(status), []);
    const buyConfirm = useActionConfirmFlow({ messaging, walletId, slice: 'send' });
    const buyFrom = useMemo(() => (buyerAddress ? {
        address: buyerAddress.address,
        publicKey: buyerAddress.publicKey,
        derivationPath: buyerAddress.derivationPath,
        addressId: buyerAddress.id,
        source: buyerAddress.source,
        signerId: buyerAddress.signerId,
    } : null), [buyerAddress]);
    const submitConfirmedBuy = useConfirmSubmit({
        messaging,
        isHw: buyHw,
        signerId: buyerAddress?.signerId,
        passwordRef: buyPasswordRef,
        software: 'sendToken',
        hardware: 'sendAssetHw',
    });
    const buyRequest = useMemo(() => {
        if (!buyFrom || !payTick || !dispAddr || !totalPayAmount) return null;
        return {
            walletId,
            chainId,
            from: buyFrom,
            to: dispAddr,
            tick: payTick,
            amount: totalPayAmount,
            ...(feePerKb != null ? { feePerKb } : {}),
            // Label the pending payment as a buy instead of a plain send.
            actionSummary: totalReceive
                ? t('screen.DispenserDetail.buyFillsFromDispenserFor', {
                    formattedFillCount: formatWithThousands(String(fillsCount)),
                    fillCount: Number(fillsCount),
                    actionIndex,
                    payAmount: formatWithThousands(String(totalPayAmount)),
                    payTick,
                    receiveAmount: formatWithThousands(String(totalReceive)),
                    giveTick: giveTick || '',
                }, "Buy {formattedFillCount} {fillCount, plural, one {fill} other {fills}} from dispenser #{actionIndex}: {payAmount} {payTick} for {receiveAmount} {giveTick}")
                : t('screen.DispenserDetail.buyFillFromDispenser', {
                    formattedFillCount: formatWithThousands(String(fillsCount)),
                    fillCount: Number(fillsCount),
                    actionIndex,
                    payAmount: formatWithThousands(String(totalPayAmount)),
                    payTick,
                }, "Buy {formattedFillCount} {fillCount, plural, one {fill} other {fills}} from dispenser #{actionIndex}: {payAmount} {payTick}"),
        };
    }, [buyFrom, payTick, dispAddr, totalPayAmount, walletId, chainId, feePerKb,
        fillsCount, actionIndex, totalReceive, giveTick]);
    // Bumped when a buy finds a dispenser at the pay-to that the review does not name.
    const [buyDestinationReadKey, setBuyDestinationReadKey] = useState(0);
    const dispensersAtBuyDestination = useDispenserDestination({
        messaging,
        chainId,
        to: dispAddr || '',
        paymentTick: payTick,
        isNativePayment: coinBuyable,
        enabled: canBuyWithSend,
        refreshKey: buyDestinationReadKey,
    });
    const shownBuyDestinationRef = useRef(/** @type {string[]} */ ([]));
    shownBuyDestinationRef.current = dispensersAtBuyDestination.map((d) => String(d.row?.action_index));
    const buyDestinationNotice = useMemo(() => dispenserDestinationNotice({
        dispensers: dispensersAtBuyDestination,
        payer: buyerAddress?.address,
        amount: totalPayAmount || '',
    }), [dispensersAtBuyDestination, buyerAddress?.address, totalPayAmount]);
    const buyReviewReport = useMemo(() => {
        const report = buyConfirm.confirmAction.report;
        if (!report || !buyDestinationNotice?.warnings?.length) return report;
        return {
            ...report,
            unverified: [
                ...(Array.isArray(report.unverified) ? report.unverified : []),
                ...buyDestinationNotice.warnings.map((reason, index) => ({
                    check: `dispenser_destination_${index}`,
                    reason,
                })),
            ],
        };
    }, [buyConfirm.confirmAction.report, buyDestinationNotice]);
    // Close, refill and edit all sign through the shared confirm page, which
    // runs the network dry run and signs the bytes it previewed.
    const ownerLane = useOwnerActionLane({
        messaging,
        walletId,
        chainId,
        owner: ownerAddress,
        software: 'dispenserAction',
        hardware: 'dispenserActionHw',
    });

    // A close returns escrow to whichever address signs it, so the close
    // screens name that address. Closing someone else's dispenser from the
    // dispenser address keeps the escrow here, which the creator may not expect.
    const closeEscrowNote = ownerAddress ? (
        <p className={styles.hint} data-testid="close-escrow-destination">{t('screen.DispenserDetail.escrowReturnsTo', {}, "Unsold tokens return to")}{' '}<AddressText address={ownerAddress.address} />{' '}{t('screen.DispenserDetail.thisWallet', {}, "(this wallet).")} {escrowRemaining != null && giveTick
                ? t('screen.DispenserDetail.remainingEscrow', { formatWithThousands: formatWithThousands(String(escrowRemaining)), giveTick: giveTick }, "Still for sale: {formatWithThousands} {giveTick}.")
                : null}
            {ownsOnlyDispenserAddress && creatorSource && creatorSource !== ownerAddress.address
                ? t('screen.DispenserDetail.anotherAddressOpenedThisDispenserClosingItFrom', {}, "Another address opened this dispenser; closing it from the dispenser address returns what is still for sale to this wallet, not to the creator.")
                : null}
        </p>
    ) : null;

    // The NEW allow-list's members, read as soon as the owner types a list
    // number, so the edit form can say before signing when the dispenser's
    // own address is missing from it. Keyed by index so a stale read for a
    // list the owner has since retyped never produces the warning.
    const editAllowIdx = boundListIndex(editAllowList) || '';
    const [editAllowRead, setEditAllowRead] = useState(
        /** @type {{ idx: string, members: string[] | null } | null} */ (null),
    );
    useEffect(() => {
        if (isDemoWallet || !editAllowIdx || !chainId || typeof messaging.getListByActionIndex !== 'function') return undefined;
        let live = true;
        const timer = setTimeout(() => {
            messaging.getListByActionIndex({ chainId, actionIndex: editAllowIdx })
                .then((detail) => { if (live) setEditAllowRead({ idx: editAllowIdx, members: listMembers(detail) }); })
                .catch(() => { /* best-effort: no warning beats a wrong one */ });
        }, 400);
        return () => { live = false; clearTimeout(timer); };
    }, [editAllowIdx, chainId, messaging, isDemoWallet]);
    const editAllowSelfWarning = editAllowIdx && editAllowRead?.idx === editAllowIdx
        && ownerOffAllowList({ members: editAllowRead.members, getAddress: dispAddr })
        ? ownerOffAllowListMessage(dispAddr)
        : null;
    // The names of the lists the dispenser holds now, read while the lists
    // page is open so its list fields show a name rather than a bare number.
    useEffect(() => {
        if (editStage !== 'confirm' || editPage !== 'lists' || isDemoWallet || !chainId
            || typeof messaging.getListByActionIndex !== 'function') return undefined;
        let live = true;
        [currentAllowList, currentBlockList].filter(Boolean).forEach((idx) => {
            Promise.resolve(messaging.getListByActionIndex({ chainId, actionIndex: idx }))
                .then((detail) => {
                    const name = detail?.name;
                    if (live && typeof name === 'string' && name.length > 0) {
                        setCurrentListNames((prev) => ({ ...prev, [idx]: name }));
                    }
                })
                .catch(() => { /* best-effort: the number alone still reads */ });
        });
        return () => { live = false; };
    }, [editStage, editPage, currentAllowList, currentBlockList, chainId, messaging, isDemoWallet]);
    // One list in both slots admits nobody; checked against the pair the
    // dispenser will hold after the edit, so the edit is refused.
    const editListConflictText = editListConflict({
        allowList: editAllowList.trim(),
        blockList: editBlockList.trim(),
        currentAllowList,
        currentBlockList,
    });
    const refillQuoteParams = useMemo(() => {
        const amount = refillAmount.trim();
        const ready = /^\d+(?:\.\d+)?$/.test(amount)
            && compareAmounts(amount, '0') === 1
            && !tokenAmountPrecisionError(amount, {
                divisibility: refillDivisibility,
                tick: giveTick,
                noun: t('screen.DispenserDetail.refillAmount', {}, "Refill amount"),
            })
            && compareAmounts(amount, giveAmount) !== -1
            && refillBalance != null
            && !exceedsBalance(amount, refillBalance)
            && !(refillCount.remaining <= 0 && refillCount.exact);
        return ready ? {
            VERSION: '2',
            DISPENSER_ACTION_INDEX: String(actionIndex),
            GIVE_ESCROW: amount,
        } : null;
    }, [refillAmount, refillDivisibility, giveTick, giveAmount, refillBalance, refillCount, actionIndex]);
    const editQuoteParams = useMemo(() => {
        const params = { VERSION: '2', DISPENSER_ACTION_INDEX: String(actionIndex) };
        const expiration = editExpiration.trim();
        if (expiration) {
            const unix = localInputToUnix(expiration);
            if (!unix || unix <= Math.floor(Date.now() / 1000)) return null;
            params.EXPIRATION = String(unix);
        }
        const allowList = editAllowList.trim();
        if (allowList) {
            if (!/^\d+$/.test(allowList)) return null;
            params.ALLOW_LIST = allowList;
        }
        const blockList = editBlockList.trim();
        if (blockList) {
            if (!/^\d+$/.test(blockList)) return null;
            params.BLOCK_LIST = blockList;
        }
        if (params.EXPIRATION === undefined && params.ALLOW_LIST === undefined
            && params.BLOCK_LIST === undefined) return null;
        return editListConflictText ? null : params;
    }, [actionIndex, editExpiration, editAllowList, editBlockList, editListConflictText]);
    const quoteActionData = useMemo(() => {
        if (!ownerAddress?.address) return null;
        if (cancelStage === 'confirm' || cancelStage === 'submitting') {
            return { action: 'DISPENSER', params: cancelParams };
        }
        if ((refillStage === 'confirm' || refillStage === 'submitting') && refillQuoteParams) {
            return { action: 'DISPENSER', params: refillQuoteParams };
        }
        if ((editStage === 'confirm' || editStage === 'submitting') && editQuoteParams) {
            return { action: 'DISPENSER', params: editQuoteParams };
        }
        return null;
    }, [ownerAddress, cancelStage, cancelParams, refillStage, refillQuoteParams,
        editStage, editQuoteParams]);
    const { quote: protocolFeeQuote, pending: protocolFeePending } = useProtocolFeeQuote({
        messaging,
        chainId,
        source: ownerAddress?.address,
        actionData: quoteActionData,
    });
    // The one Fees section on the refill, edit and close forms: the speed
    // slider, the network and protocol fee lines and the pay-in-coin switch.
    const feeCard = (
        <FeeSection
            chainId={chainId}
            coinTicker={feeCoinTicker}
            tiers={feeTiers}
            value={feePick}
            onChange={(next) => {
                setFeePick(next);
                clearOwnerActionErrors();
            }}
            customEstimate={feeCustomEstimate}
            fees={{
                quote: protocolFeeQuote,
                pending: protocolFeePending,
                nativeFeeProps: {
                    ...nativeFee.toggleProps,
                    coinTicker: feeCoinTicker,
                    onChange: (next) => {
                        nativeFee.toggleProps.onChange(next);
                        clearOwnerActionErrors();
                    },
                },
            }}
        />
    );

    // Turn a failed sign into house copy; the thrown text survives only as the fallback.
    // A refusal this screen raised itself is already house copy, so it is shown as written.
    const submitFailureText = (err, fallback) => (err?.name === 'InvalidPasswordError'
        ? t('composeMessage.incorrectPassword', {}, "Incorrect password.")
        : err?.name === BUYER_ACCESS_REFUSED
            ? err.message
            : submitFailureMessage(err, {
                chainId, coinTicker: feeCoinTicker, mandatory: nativeFee.mandatory,
                fallback: err?.message || fallback,
            }));

    // The page keeps the dispenser it loaded. A dispenser that closed, expired
    // or sold out since then still draws the payment, which reaches the creator
    // and releases nothing, so the buy reads the dispenser again before it
    // composes and again at approval. A failed read is unknown, never a refusal.
    // The approval read passes `fresh`: a dispenser that opened at the pay-to a
    // moment ago must not hide behind the review read's reuse or cache.
    const buyStateRefusal = useCallback(async (expectedIdentity, { fresh: freshRead = false } = {}) => {
        if (isDemoWallet || typeof messaging.getDispenserByActionIndex !== 'function') return null;
        const tag = freshRead ? { fresh: true } : {};
        let fresh;
        try {
            fresh = pickDispenser(await messaging.getDispenserByActionIndex({ chainId, actionIndex, ...tag }));
        } catch {
            return null;
        }
        if (!fresh || expectedIdentity !== detailIdentityRef.current) return null;
        const live = flowsLib.dispenserLiveState(fresh);
        if (live.status && live.status !== 'open' && live.status !== 'valid') {
            setDispenser(fresh);
            return t('screen.DispenserDetail.thisDispenserIsAndNoLongerSellsNothing', {
                status: live.status === 'cancelling'
                    ? t('screen.DispenserDetail.closingLowercase', {}, "closing")
                    : (dispenserStatusLabel(live.status) || t('screen.DispenserDetail.notOpen', {}, "not open")).toLowerCase(),
            }, "This dispenser is {status} and no longer sells. Nothing was sent.");
        }
        const left = remainingFillsFrom(live.giveRemaining, fresh.give_amount);
        if (left != null && fillsCount != null && fillsCount > left) {
            setDispenser(fresh);
            return left === 0n
                ? t('screen.DispenserDetail.thisDispenserHasSoldOutNothingWasSent', {}, "This dispenser has sold out. Nothing was sent.")
                : t('screen.DispenserDetail.onlyCompleteFillRemainReduceTheNumberOf2', { left: Number(left) }, "Only {left} complete {left, plural, one {fill} other {fills}} remain. Reduce the number of fills.");
        }
        // One payment fills every open dispenser at the pay-to that sells for the same
        // asset, so a neighbour the review does not name takes part of this buy.
        if (typeof messaging.getDispensersForAddress !== 'function' || !dispAddr) return null;
        let neighbours;
        try {
            neighbours = openDispensersPaidBy(
                await messaging.getDispensersForAddress({ chainId, address: dispAddr, ...tag }),
                { dest: dispAddr, sentTick: payTick, isNativePayment: coinBuyable },
            ).filter((row) => flowsLib.dispenserLiveState(row).status === 'open');
        } catch {
            return null;
        }
        if (expectedIdentity !== detailIdentityRef.current) return null;
        const unseen = neighbours
            .map((row) => String(row.action_index))
            .filter((id) => id !== String(actionIndex) && !shownBuyDestinationRef.current.includes(id));
        if (unseen.length > 0) {
            setBuyDestinationReadKey((key) => key + 1);
            return t('screen.DispenserDetail.anotherOpenDispenserAtThisAddressSellsFor', { join: unseen.join(', #') }, "Another open dispenser at this address (#{join}) sells for the same payment, and one payment can fill more than one of them. Nothing was sent. Review the buy again.");
        }
        return null;
    }, [chainId, actionIndex, messaging, isDemoWallet, fillsCount, dispAddr, payTick, coinBuyable]);

    const beginBuy = useCallback(async () => {
        // A demo wallet never composes; the press answers with the refusal.
        if (demoGuard.blocked) { demoGuard.refuse(); return; }
        if (buyInFlightRef.current || buyStage === 'submitting') return;
        const validateBuy = () => buyFormErrors.validate({
            [`dispenser-${actionIndex}-dispenses`]: fillsError || inventoryError || buyDustBlock,
            'dispenser-buy-address': !buyerAddress
                ? t('screen.DispenserDetail.chooseAPaymentAddress', {}, "Choose a payment address.")
                : (buyerEligibilityBarred ? t('screen.DispenserDetail.theSelectedPaymentAddressIsBarredByThis', {}, "The selected payment address is barred by this dispenser.") : null),
            'form:buy-destination': !dispAddr
                ? t('screen.DispenserDetail.thisDispenserHasNoPaymentAddress', {}, "This dispenser has no payment address.")
                : (dispenserSelfBarred ? t('screen.DispenserDetail.thisDispenserAddressIsBarredByItsAccess', {}, "This dispenser address is barred by its access lists.") : null),
            'form:buy-balance': buyUnderfunded
                ? (buyPreflight?.findings?.[0]?.message || t('screen.DispenserDetail.thisAddressDoesnTHaveEnoughBalanceFor', {}, "This address doesn't have enough balance for the purchase."))
                : null,
            'form:buy-eligibility': eligibilityChecking ? t('screen.DispenserDetail.waitForTheAccessListCheckToFinish', {}, "Wait for the access-list check to finish.") : null,
            'form:buy-price': priceStale ? DISPENSER_PRICE_STALE_MESSAGE : null,
            'form:buy-request': !buyRequest && !fillsError && !inventoryError && !buyDustBlock
                && buyerAddress && dispAddr && !buyUnderfunded && !eligibilityChecking
                && !buyerEligibilityBarred && !dispenserSelfBarred && !priceStale
                ? t('screen.DispenserDetail.thisPurchaseIsnTReadyYetTryAgain', {}, "This purchase isn't ready yet. Try again.")
                : null,
        });
        if (!validateBuy()) return;
        buyInFlightRef.current = true;
        const expectedIdentity = detailIdentityRef.current;
        try {
            const stateRefusal = await buyStateRefusal(expectedIdentity);
            if (stateRefusal) {
                if (expectedIdentity === detailIdentityRef.current) setBuyError(stateRefusal);
                return;
            }
            // Resolve every buyer and pay-to list before any transaction reaches Confirm.
            if (await refreshBuyerEligibility(expectedIdentity)) return;
            if (expectedIdentity !== detailIdentityRef.current) return;
            if (!validateBuy()) return;
            setBuyStage('submitting'); // i18n-ignore: internal state identifier
            setBuyError(null);
            const res = ownerLane.isWatcherMode
                ? await messaging.buildSendPsbtRequest(buyRequest)
                : await buyConfirm.run({
                    chainId,
                    from: buyRequest.from,
                    compose: () => messaging.composeForConfirm(buyRequest),
                    onApprove: async (prebuiltPsbt) => {
                        // Recheck at approval because the dispenser can close while Confirm is open.
                        const closedRefusal = await buyStateRefusal(expectedIdentity, { fresh: true });
                        if (closedRefusal) {
                            const refused = new Error(closedRefusal);
                            refused.name = BUYER_ACCESS_REFUSED;
                            throw refusedBeforeSigning(refused);
                        }
                        // Recheck at approval because list edits can land while Confirm is open.
                        if (await refreshBuyerEligibility(expectedIdentity, { fresh: true })) {
                            const refused = new Error(
                                t('screen.DispenserDetail.theSelectedPayingAddressOrDispenserAddressIs', {}, "The selected paying address or dispenser address is refused by a current access list."),
                            );
                            refused.name = BUYER_ACCESS_REFUSED;
                            throw refusedBeforeSigning(refused);
                        }
                        return submitConfirmedBuy({ ...buyRequest, prebuiltPsbt });
                    },
                });
            if (expectedIdentity !== detailIdentityRef.current) return;
            setBuyResult(res);
            setBuyStage('done'); // i18n-ignore: internal state identifier
        } catch (err) {
            if (expectedIdentity !== detailIdentityRef.current) return;
            setBuyStage('idle'); // i18n-ignore: internal state identifier
            if (!isUserRejection(err)) setBuyError(submitFailureText(err, t('screen.DispenserDetail.buyFailed', {}, "Buy failed.")));
        } finally {
            buyInFlightRef.current = false;
            if (expectedIdentity === detailIdentityRef.current) setBuyPassword('');
        }
    }, [demoGuard, buyStage, buyRequest, priceStale, refreshBuyerEligibility, buyUnderfunded, buyDustBlock,
        fillsError, inventoryError, buyFormErrors, actionIndex, buyerAddress, buyerEligibilityBarred,
        buyPreflight, dispenserSelfBarred, dispAddr, eligibilityChecking,
        ownerLane.isWatcherMode, buyConfirm, chainId, messaging, submitConfirmedBuy, buyStateRefusal]);

    /**
     * Sign one owner action (close, refill or edit) and settle its stage.
     * A full wallet opens the shared confirm page, so the network dry run
     * runs and Approve signs the exact bytes previewed; Reject returns to
     * the form quietly. Watcher mode builds an unsigned transaction instead.
     */
    async function runOwnerAction({ params, setStage, setError, setResult, fallback, onSigned }) {
        if (ownerActionInFlightRef.current) return;
        ownerActionInFlightRef.current = true;
        const expectedIdentity = detailIdentityRef.current;
        setStage('submitting');
        setError(null);
        try {
            // Demo wallet: fabricated dispensers can't broadcast; simulate.
            if (flowsLib.isDemoWallet(walletId)) {
                await new Promise((resolve) => setTimeout(resolve, 600));
                if (expectedIdentity !== detailIdentityRef.current) return;
                setResult({ txid: null });
                setStage('done');
                onSigned?.({ txid: null });
                return;
            }
            const res = await ownerLane.run({
                actionData: { action: 'DISPENSER', params },
                encoderOpts: {
                    // `flag` is true or undefined, never false, so on Bitcoin
                    // (where the fee is opt-in) this leaves the payload untouched.
                    payFeeInNativeCoin: nativeFee.flag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                },
                submitExtra: { params },
            });
            if (expectedIdentity !== detailIdentityRef.current) return;
            setResult(res || {});
            setStage('done');
            onSigned?.(res || {});
        } catch (err) {
            if (expectedIdentity !== detailIdentityRef.current) return;
            setStage('confirm');
            if (!isUserRejection(err)) setError(submitFailureText(err, fallback));
        } finally {
            ownerActionInFlightRef.current = false;
        }
    }

    async function verifyOwnerActionOpen(setError, action) {
        if (!isOpen) {
            setError(ownerActionRefusal(liveStatus, action));
            return false;
        }
        try {
            // Demo dispensers have no chain row to refresh, but their loaded
            // fixture still passes through the same status check as live data.
            const fresh = isDemoWallet
                ? dispenser
                : pickDispenser(await messaging.getDispenserByActionIndex({ chainId, actionIndex, fresh: true }));
            const freshStatus = flowsLib.dispenserLiveState(fresh).status;
            if (freshStatus === 'open') return true;
            if (fresh) setDispenser(fresh);
            setError(ownerActionRefusal(freshStatus, action));
        } catch {
            setError(action === 'close'
                ? t('screen.DispenserDetail.couldnTVerifyThatThisDispenserIsStillClosing', {}, "Couldn't verify that this dispenser is still open. Try closing it again.")
                : t('screen.DispenserDetail.couldnTVerifyThatThisDispenserIsStill', {}, "Couldn't verify that this dispenser is still open. Try refilling it again."));
        }
        return false;
    }

    async function handleRefill(event) {
        event.preventDefault();
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStop) { setRefillError(feeStop.formError); return; }
        if (refillStage === 'submitting' || !ownerAddress) return;
        const amt = refillAmount.trim();
        if (!/^\d+(?:\.\d+)?$/.test(amt) || compareAmounts(amt, '0') !== 1) {
            setRefillError(t('screen.DispenserDetail.refillAmountMustBeAPositiveNumber', {}, "Refill amount must be a positive number."));
            return;
        }
        const precisionError = tokenAmountPrecisionError(amt, {
            divisibility: refillDivisibility,
            tick: giveTick,
            noun: t('screen.DispenserDetail.refillAmount', {}, "Refill amount"),
        });
        if (precisionError) { setRefillError(precisionError); return; }
        if (compareAmounts(amt, giveAmount) === -1) {
            setRefillError(
                t('screen.DispenserDetail.refillAmountMustBeAtLeastOneFill', { formatWithThousands: formatWithThousands(String(giveAmount)), giveTick: giveTick }, "Refill amount must be at least one fill ({formatWithThousands} {giveTick})."),
            );
            return;
        }
        if (refillBalance == null) {
            setRefillError(t('screen.DispenserDetail.waitForTheAvailableBalanceBeforeRefilling', {}, "Wait for the available balance before refilling."));
            return;
        }
        if (exceedsBalance(amt, refillBalance)) {
            setRefillError(
                t('screen.DispenserDetail.thisAddressHoldsOnlyEnterARefillAmount', { formatWithThousands: formatWithThousands(refillBalance), giveTick: giveTick }, "This address holds only {formatWithThousands} {giveTick}. Enter a refill amount at or below that balance."),
            );
            return;
        }
        // D-147: a spent ceiling is refused here as well as on the button.
        if (refillCount.remaining <= 0 && refillCount.exact) return;
        if (!await verifyOwnerActionOpen(setRefillError, 'refill')) return;
        await runOwnerAction({
            params: {
                VERSION: '2',
                DISPENSER_ACTION_INDEX: String(actionIndex),
                GIVE_ESCROW: amt,
            },
            setStage: setRefillStage,
            setError: setRefillError,
            setResult: setRefillResult,
            fallback: t('screen.DispenserDetail.refillFailed', {}, "Refill failed."),
        });
    }

    async function handleEdit(event) {
        event.preventDefault();
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (editStage === 'submitting') return;

        // Assemble only the fields the owner filled in; a blank field is
        // left unchanged (indexer null = keep current). Refill lives in its
        // own flow, so GIVE_ESCROW is never touched here.
        const params = { VERSION: '2', DISPENSER_ACTION_INDEX: String(actionIndex) };
        let changedLists = false;

        const expTrim = editExpiration.trim();
        let expirationError = null;
        if (expTrim) {
            const unix = localInputToUnix(expTrim);
            const nowSec = Math.floor(Date.now() / 1000);
            if (!unix || unix <= nowSec) {
                expirationError = t('screen.CreateOrderForm.expirationInvalid', {}, "Expiration must be a future date and time.");
            } else {
                params.EXPIRATION = String(unix);
            }
        }
        const alTrim = editAllowList.trim();
        const allowListError = alTrim && !/^\d+$/.test(alTrim)
            ? t('screen.DispenserDetail.allowListMustBeAListNumberDigits', {}, "Allow list must be a list number (digits only).")
            : null;
        if (alTrim) {
            if (!allowListError) {
                params.ALLOW_LIST = alTrim;
                changedLists = true;
            }
        }
        const blTrim = editBlockList.trim();
        const blockListError = blTrim && !/^\d+$/.test(blTrim)
            ? t('screen.DispenserDetail.blockListMustBeAListNumberDigits', {}, "Block list must be a list number (digits only).")
            : null;
        if (blTrim) {
            if (!blockListError) {
                params.BLOCK_LIST = blTrim;
                changedLists = true;
            }
        }
        const noChange = params.EXPIRATION === undefined && params.ALLOW_LIST === undefined && params.BLOCK_LIST === undefined;
        if (!editFormErrors.validate({
            'form:dispenser-edit-fee': feeStop?.formError,
            'form:dispenser-edit-owner': !ownerAddress ? t('screen.DispenserDetail.thisWalletNoLongerControlsTheDispenser', {}, "This wallet no longer controls the dispenser.") : null,
            'dispenser-edit-expiration': expirationError || (editPage === 'expiration' && noChange
                ? t('screen.DispenserDetail.chooseANewExpirationDateAndTime', {}, "Choose a new expiration date and time.")
                : null),
            'dispenser-edit-allow-list': allowListError || (editPage === 'lists' && noChange
                ? t('screen.DispenserDetail.changeAtLeastOneListBeforeUpdating', {}, "Change at least one list before updating.")
                : editListConflictText),
            'dispenser-edit-block-list': blockListError,
        }) || feeStop) return;
        setEditError(null);

        await runOwnerAction({
            params,
            setStage: setEditStage,
            setError: setEditError,
            setResult: setEditResult,
            fallback: t('screen.DispenserDetail.editFailed', {}, "Edit failed."),
            onSigned: () => setEditedLists(changedLists),
        });
    }

    async function handleCancel(event) {
        event.preventDefault();
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStop) { setCancelError(feeStop.formError); return; }
        if (cancelStage === 'submitting' || !ownerAddress) return;
        if (!await verifyOwnerActionOpen(setCancelError, 'close')) return;
        await runOwnerAction({
            params: cancelParams,
            setStage: setCancelStage,
            setError: setCancelError,
            setResult: setCancelResult,
            fallback: t('screen.DispenserDetail.cancelFailed', {}, "Cancel failed."),
            // Only a broadcast cancel has started the close window.
            onSigned: (res) => { if (res.txid || res.broadcast?.txid) onCanceled?.(); },
        });
    }

    // The two edit pages share the edit fields, so each opens and leaves with
    // all of them blank: a list picked and then abandoned on the lists page
    // must never ride along on an expiration-only edit.
    const resetEditFields = () => {
        setEditExpiration('');
        setEditAllowList('');
        setEditBlockList('');
        setEditAllowPick(null);
        setEditBlockPick(null);
        setEditListPickerFor(null);
        setEditError(null);
        editFormErrors.reset();
    };
    const openEditPage = (page) => {
        resetEditFields();
        setEditPage(page);
        setEditStage('confirm'); // i18n-ignore: internal state identifier
    };
    // Every form page opened from an action row is pushed over the tabs, so
    // its Back returns to them (G104); the tabs page's own Back leaves the
    // route. A pushed page shares this route, so the header marks it nested
    // and its Back shows even when the dispenser page is a root page.
    const formBack = cancelStage === 'confirm'
        ? () => { setCancelStage('idle'); setCancelError(null); } // i18n-ignore: internal state identifier
        : refillStage === 'confirm'
            ? () => { setRefillStage('idle'); setRefillAmount(''); setRefillError(null); } // i18n-ignore: internal state identifier
            : editStage === 'confirm'
                ? () => { setEditStage('idle'); resetEditFields(); } // i18n-ignore: internal state identifier
                : buyOpen && buyStage === 'idle'
                    ? () => { setBuyOpen(false); setBuyError(null); }
                    : null;
    const header = (
        <PageHeader
            onBack={formBack || onBack}
            nested={Boolean(formBack)}
            title={cancelStage === 'confirm' || cancelStage === 'submitting'
                    ? t('screen.DispenserDetail.confirmClose', {}, "Confirm Close")
                    : refillStage === 'confirm' || refillStage === 'submitting'
                        ? t('components.confirmSummary.verbRefillDispenser', {}, "Refill Dispenser")
                        : editStage === 'confirm' || editStage === 'submitting'
                            ? (editPage === 'lists' ? t('screen.DispenserDetail.allowAndBlockLists', {}, "Allow and Block Lists") : t('screen.DispenserDetail.changeExpiration', {}, "Change Expiration"))
                            : buyStage === 'submitting'
                                ? t('screen.DispenserDetail.confirmBuy', {}, "Confirm Buy")
                                : buyOpen
                                    ? t('screen.DispenserDetail.buyFromDispenser', {}, "Buy from Dispenser")
                                    : DETAIL_TITLE}
        />
    );
    const wrap = (children, template = 'list') => {
        const page = template === 'list' ? <ListPage>{children}</ListPage> : children;
        // The side panel has no title bar of its own: a hidden heading names
        // the detail, and the list moves focus to it when a row opens it.
        if (embedded) {
            return (
                <>
                    <h1 className="sr-only" tabIndex={-1} data-panel-detail-heading="">{DETAIL_TITLE}</h1>
                    {page}
                </>
            );
        }
        return (
            <Screen variant={variant} header={header}>
                {measureRef ? (
                    <div ref={measureRef} style={{ minWidth: 0 }} data-list-detail="page">{page}</div>
                ) : page}
            </Screen>
        );
    };

    if (loading) return wrap(<StatusMessage variant="status">{t('screen.DispenserDetail.loadingDispenser', {}, "Loading dispenser…")}</StatusMessage>);
    if (loadError) return wrap(<StatusMessage variant="error">{loadError}</StatusMessage>);
    if (!action) return wrap(<EmptyState title={t('screen.DispenserDetail.dispenserNotFound', {}, "Dispenser not found")} body={t('market.notFound.body', {}, "It may have been closed or not indexed yet.")} />);

    if (buyerAddressPickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('screen.DispenserDetail.payFrom', {}, "Pay From")}
                walletId={walletId}
                chainId={chainId}
                lockNetwork
                unavailableReason={(address) => (
                    buyerAddresses.some((buyer) => buyer.id === address.id)
                        ? null
                        : t('screen.DispenserDetail.addressCannotSignAPayment', undefined, "This address can't sign a payment.")
                )}
                onPick={(address) => {
                    setBuyerAddressId(address.id);
                    buyFormErrors.clear('dispenser-buy-address');
                    setBuyerAddressPickerOpen(false);
                }}
                onBack={() => setBuyerAddressPickerOpen(false)}
            />
        );
    }

    // The confirm page stands in for whichever owner form opened it; that
    // form's state stays intact behind it, so Reject lands back on it.
    if (ownerLane.open) {
        // Edit, refill and close share this lane; a refill states the
        // amount it moves into the dispenser.
        const ownerKind = editStage === 'submitting' ? 'edit' : refillStage === 'submitting' ? 'refill' : 'close';
        const refillOut = ownerKind === 'refill' && refillAmount.trim() && giveTick;
        const ownerSummary = {
            verb: ownerKind === 'edit'
                ? t('components.confirmSummary.verbEditDispenser')
                : ownerKind === 'refill'
                    ? t('components.confirmSummary.verbRefillDispenser')
                    : t('components.confirmSummary.verbCloseDispenser'),
            ...(refillOut
                ? { amount: refillAmount.trim(), ticker: String(giveTick).toUpperCase(), direction: 'out' }
                : { ...(giveTick ? { ticker: String(giveTick).toUpperCase() } : {}), direction: 'none' }),
            chainId,
            address: ownerAddress?.address,
        };
        return (
            <ActionConfirmScreen
                {...ownerLane.confirmProps}
                summary={ownerSummary}
                screenVariant={variant}
                feeEstimate={selectedFeeEstimate}
                chainLabel={descriptor ? <ChainBadge descriptor={descriptor} size="sm" /> : null}
                coinTicker={feeCoinTicker}
                signerReady={signerReady}
                hintClassName={styles.hint}
                extraCredentials={(
                    <OwnerConfirmNotes
                        kind={editStage === 'submitting' ? 'edit' : refillStage === 'submitting' ? 'refill' : 'close'}
                        allowListWarning={editAllowSelfWarning}
                        listsChanged={Boolean(editAllowList.trim() || editBlockList.trim())}
                        refillNote={refillCeilingMessage(refillCount)}
                        closeNote={closeEscrowNote}
                        actionIndex={actionIndex}
                        refillAmount={refillAmount.trim()}
                        giveTick={giveTick}
                        editExpiration={editExpiration.trim()}
                        editAllowList={editAllowList.trim()}
                        editBlockList={editBlockList.trim()}
                    />
                )}
            />
        );
    }

    if (buyConfirm.open) {
        // A buy is a payment to the dispenser address.
        const buySummary = {
            verb: t('components.placeOrderPanel.buy'),
            ...(totalPayAmount && payTick
                ? { amount: String(totalPayAmount), ticker: String(payTick).toUpperCase() }
                : {}),
            direction: 'out',
            chainId,
            address: buyFrom?.address,
            ...(dispAddr ? { recipient: dispAddr } : {}),
            facts: [
                { label: t('screen.DispenserDetail.pricePerFill', {}, "Price per fill"), value: t('screen.DispenserDetail.copy', { formatWithThousands: formatWithThousands(String(getAmount)), payTick: payTick }, "{formatWithThousands} {payTick}") },
                { label: t('components.placeOrderPanel.fills', {}, "Fills"), value: formatWithThousands(String(fillsCount)) },
                { label: t('screen.DispenserDetail.youReceive', {}, "You receive"), value: t('screen.DispenserDetail.copy2', { formatWithThousands: formatWithThousands(String(totalReceive)), giveTick: giveTick }, "{formatWithThousands} {giveTick}") },
            ],
            notice: buyDestinationNotice?.summary || '',
        };
        return (
            <ActionConfirmScreen
                confirmAction={{ ...buyConfirm.confirmAction, report: buyReviewReport }}
                summary={buySummary}
                extraWarnings={[
                    t('screen.DispenserDetail.theDispenserTriggersWhenYourPaymentConfirmsIf', { giveTick }, "The dispenser triggers when your payment confirms. If it closes or runs out first, the payment reaches the creator but no {giveTick} is released."),
                ]}
                screenVariant={variant}
                feeEstimate={selectedFeeEstimate}
                chainLabel={descriptor ? <ChainBadge descriptor={descriptor} size="sm" /> : null}
                coinTicker={feeCoinTicker}
                signerReady={signerReady}
                password={buyPassword}
                onPasswordChange={(value) => {
                    setBuyPassword(value);
                    if (buyError) setBuyError(null);
                }}
                hintClassName={styles.hint}
                hwSource={buyHw ? buyerAddress : null}
                hwStatus={buyHwStatus}
                onHwStatusChange={onBuyHwStatusChange}
                chainId={chainId}
                getSignerStatus={messaging.getSignerStatus}
            />
        );
    }

    // A watcher build or a signed-but-queued broadcast is not a success:
    // nothing reached the chain yet, so neither gets the "submitted" copy.
    const ownerPendingPanel = (res, onDone) => {
        if (res?.queued) {
            return wrap(<ResultScreen state="signed-not-broadcast" onDone={onDone} what={t('screen.DispenserDetail.dispenserUpdate', {}, "dispenser update")} unsaved={res.unsaved} />);
        }
        if (res?.psbtHex && !(res.txid || res.broadcast?.txid)) {
            return wrap(<ResultScreen state="unsigned" result={res} onDone={onDone} />);
        }
        return null;
    };

    // The four submitted screens are the shared ResultScreen, as Bet create's
    // is: the notice, the transaction id as a label-left value-right fact row,
    // any note in a WarningCard (never a loose paragraph), and the green Done.
    const txidFact = (txid) => (txid ? (
        <dl className={facts.list} data-dispenser-result-txid="">
            <dt className={facts.label}>{t('send.txid', {}, "Transaction ID")}</dt>
            <dd className={facts.value}>{txid}</dd>
        </dl>
    ) : null);

    if (cancelStage === 'done') {
        const pending = ownerPendingPanel(cancelResult, onBack);
        if (pending) return pending;
        const txid = cancelResult?.txid || cancelResult?.broadcast?.txid;
        return wrap(
            <ResultScreen state="success" title={t('screen.DispenserDetail.cancelSubmitted', {}, "Cancel submitted.")} onDone={onBack}>
                {txidFact(txid)}
                <WarningCard>
                    <WarningLine>{t('screen.DispenserDetail.theDispenserEntersA1HourCloseWindow', {}, "The dispenser enters a 1-hour close window before unsold tokens are released.")}</WarningLine>
                </WarningCard>
            </ResultScreen>,
        );
    }

    if (refillStage === 'done') {
        const pending = ownerPendingPanel(refillResult, () => { setRefillStage('idle'); setRefillAmount(''); }); // i18n-ignore: internal state identifier
        if (pending) return pending;
        const txid = refillResult?.txid || refillResult?.broadcast?.txid;
        return wrap(
            <ResultScreen
                state="success"
                title={t('screen.DispenserDetail.refillSubmitted', {}, "Refill submitted.")}
                message={t('screen.DispenserDetail.movesIntoEscrowWhenTheEditConfirms', { formatWithThousands: formatWithThousands(refillAmount), giveTick: giveTick }, "{formatWithThousands} {giveTick} goes up for sale when the edit confirms.")}
                onDone={() => { setRefillStage('idle'); setRefillAmount(''); setReloadKey((k) => k + 1); }} // i18n-ignore: internal state identifier
            >
                {txidFact(txid)}
            </ResultScreen>,
        );
    }

    if (refillStage === 'confirm' || refillStage === 'submitting') {
        return wrap(
            <FormPage
                demoGuard={demoGuard}
                label={t('screen.DispenserDetail.refillDispenser', {}, "Refill dispenser")}
                onSubmit={handleRefill}
                status={refillError ? <StatusMessage variant="error">{refillError}</StatusMessage> : null}
                actions={(
                    <Button
                        type="submit"
                        variant="success"
                        icon={<Icon.PlusIcon />}
                        loading={refillStage === 'submitting'}
                        disabled={refillBalance == null || (refillCount.remaining <= 0 && refillCount.exact)}
                    >
                        {ownerLane.isWatcherMode
                            ? t('publishFile.review.createUnsigned', {}, "Create Unsigned Transaction")
                            : t('components.confirmSummary.verbRefillDispenser', {}, "Refill Dispenser")}
                    </Button>
                )}
            >
                {/*
                  * D-147: this used to be policy copy alone ("a dispenser allows
                  * up to 5 refills … a 6th is rejected") with no count, on a
                  * lane that had no dry run then. It now says where THIS dispenser
                  * stands, and when the ceiling is spent it says so as an alert and
                  * the sign button goes away, because the alternative is a signed
                  * transaction the chain always rejects.
                  */}
                {refillCount.remaining <= 0 && refillCount.exact ? (
                    <FormNotice variant="error">
                        {refillCeilingMessage(refillCount)}
                    </FormNotice>
                ) : (
                    <p className={styles.hint}>{refillCeilingMessage(refillCount)}</p>
                )}
                <AmountField
                    label={t('screen.DispenserDetail.refillAmount', {}, "Refill amount")}
                    help={t('screen.DispenserDetail.amountOfToAddToEscrow', { giveTick: giveTick }, "Amount of {giveTick} to add for sale.")}
                    amount={refillAmount}
                    tick={giveTick || ''}
                    divisibility={refillDivisibility}
                    onAmountFieldChange={(rawValue) => {
                        const stripped = String(rawValue).replace(/,/g, '');
                        if (stripped !== '' && !/^\d*\.?\d*$/.test(stripped)) return;
                        setRefillAmount(stripped);
                        if (refillError) setRefillError(null);
                    }}
                    onMax={refillBalance && Number(refillBalance) > 0
                        ? () => {
                            setRefillAmount(refillBalance);
                            if (refillError) setRefillError(null);
                        }
                        : undefined}
                    maxDisabled={!refillBalance}
                    balanceText={refillBalance != null
                        ? t('screen.DispenserDetail.available', { formatWithThousands: formatWithThousands(refillBalance), toUpperCase: giveTick || '' }, "{formatWithThousands} {toUpperCase} available").replace(/\s+/g, ' ')
                        : null}
                />
                {feeCard}
                {ownerLane.isWatcherMode ? (
                    <p className={styles.hint}>
                        {t('common.watcherBuildsUnsigned')}
                    </p>
                ) : null}
            </FormPage>,
            'form',
        );
    }

    // The edit panel's list text and clear action (G114): a blank edit shows
    // the list the dispenser holds now, '0' means it will hold none, anything
    // else is the list just picked.
    const editListText = (value, pick, current) => {
        if (value === '0') return t('screen.DispenserDetail.noneAfterThisUpdate', {}, "None after this update");
        if (value) return pickedListText(value, pick);
        return current ? pickedListText(current, { index: String(current), name: currentListNames[current] }) : null;
    };
    const editListClear = (value, current, setValue, setPick) => {
        if (value) return () => { setValue(''); setPick(null); editFormErrors.reset(); if (editError) setEditError(null); };
        return canRemoveList && current ? () => { setValue('0'); setPick(null); editFormErrors.reset(); } : undefined;
    };

    if (editListPickerFor && (editStage === 'confirm' || editStage === 'submitting')) {
        const forAllow = editListPickerFor === 'allow';
        return (
            <ListPickerScreen
                variant={variant}
                messaging={messaging}
                chainId={chainId}
                addresses={chainAddresses}
                filterType="2"
                walletId={walletId}
                title={forAllow ? t('screen.CreateBetFeedForm.chooseAllowList', {}, "Choose Allow-List") : t('screen.CreateBetFeedForm.chooseBlockList', {}, "Choose Block-List")}
                onSelect={(row) => {
                    const pick = { index: String(row.actionIndex), name: row.name };
                    if (forAllow) { setEditAllowList(String(row.actionIndex)); setEditAllowPick(pick); }
                    else { setEditBlockList(String(row.actionIndex)); setEditBlockPick(pick); }
                    editFormErrors.clear(forAllow ? 'dispenser-edit-allow-list' : 'dispenser-edit-block-list');
                    if (editError) setEditError(null);
                    setEditListPickerFor(null);
                }}
                onBack={() => setEditListPickerFor(null)}
            />
        );
    }

    if (editStage === 'done') {
        const pending = ownerPendingPanel(editResult, () => {
            setEditStage('idle'); // i18n-ignore: internal state identifier
            setEditExpiration('');
            setEditAllowList('');
            setEditBlockList('');
        });
        if (pending) return pending;
        const txid = editResult?.txid || editResult?.broadcast?.txid;
        return wrap(
            <ResultScreen
                state="success"
                title={t('screen.DispenserDetail.editSubmitted', {}, "Edit submitted.")}
                message={editedLists
                    ? t('screen.DispenserDetail.anyExpirationChangeAppliesWhenThisTransactionConfirms', {}, "Any expiration change applies when this transaction confirms.")
                    : t('screen.DispenserDetail.theChangeAppliesWhenThisTransactionConfirms', {}, "The change applies when this transaction confirms.")}
                onDone={() => {
                    setEditStage('idle'); // i18n-ignore: internal state identifier
                    setEditExpiration('');
                    setEditAllowList('');
                    setEditBlockList('');
                    setReloadKey((k) => k + 1);
                }}
            >
                {txidFact(txid)}
                {editedLists ? (
                    <WarningCard>
                        <WarningLine>{t('screen.DispenserDetail.allowBlockListChangesTakeEffectAbout1', {}, "Allow/block list changes take effect about 1 hour after this transaction confirms.")}</WarningLine>
                    </WarningCard>
                ) : null}
            </ResultScreen>,
        );
    }

    if (editStage === 'confirm' || editStage === 'submitting') {
        const anyListFilled = Boolean(editAllowList.trim() || editBlockList.trim());
        const listsPage = editPage === 'lists';
        return wrap(
            <FormPage
                demoGuard={demoGuard}
                label={listsPage ? t('screen.DispenserDetail.editAllowAndBlockLists', {}, "Edit allow and block lists") : t('screen.DispenserDetail.changeExpiration2', {}, "Change expiration")}
                onSubmit={handleEdit}
                errors={editFormErrors}
                status={editError ? <StatusMessage variant="error">{editError}</StatusMessage> : null}
                actions={(
                    <Button
                        type="submit"
                        variant="success"
                        icon={<Icon.PencilIcon />}
                        loading={editStage === 'submitting'}
                    >
                        {ownerLane.isWatcherMode
                            ? t('publishFile.review.createUnsigned', {}, "Create Unsigned Transaction")
                            : t('screen.DispenserDetail.updateDispenser', {}, "Update Dispenser")}
                    </Button>
                )}
            >
                {/* One setting per page (G104): the expiration page shows only
                    the date; the lists page only the two list fields. */}
                {listsPage ? null : (
                    <Input
                        id="dispenser-edit-expiration"
                        type="datetime-local"
                        label={t('screen.DispenserDetail.newExpiration', {}, "New expiration")}
                        help={currentExpiration
                            ? t('screen.DispenserDetail.enterANewDateToRescheduleTheAutomatic', {}, "Enter a new date to reschedule the automatic close.")
                            : t('screen.DispenserDetail.enterADateToScheduleAnAutomaticClose', {}, "Enter a date to schedule an automatic close.")}
                        hint={currentExpiration
                            ? t('screen.DispenserDetail.currentExpiration', { expiration: formatUnixDate(currentExpiration) }, "Current: {expiration}.")
                            : t('screen.DispenserDetail.noExpirationSet', {}, "No expiration set")}
                        value={editExpiration}
                        onChange={(e) => { setEditExpiration(e.target.value); if (editError) setEditError(null); }}
                        autoComplete="off"
                    />
                )}
                {/* Allow and block lists are picker fields (G114). Blank keeps the
                    dispenser's current list, shown by name; picking replaces it;
                    clear undoes a pick, or removes the current list where the
                    network allows it ('0' is the remove sentinel). */}
                {listsPage ? (
                    <>
                        <ListField
                            id="dispenser-edit-allow-list"
                            label={t('issue.allowList', {}, "Allow list")}
                            optional
                            help={t('screen.DispenserDetail.pickTheAddressListThatLimitsWhoCan', {}, "Pick the address list that limits who can trigger this dispenser, or leave it to keep the current one.")}
                            placeholder={t('issue.listNoneSet', {}, "None set")}
                            valueText={editListText(editAllowList, editAllowPick, currentAllowList)}
                            onOpenPicker={() => setEditListPickerFor('allow')} // i18n-ignore: internal state identifier
                            onClear={editListClear(editAllowList, currentAllowList, setEditAllowList, setEditAllowPick)}
                            clearLabel={editAllowList || !currentAllowList
                                ? t('screen.CreateBetFeedForm.clearAllowList', {}, "Clear allow list")
                                : t('screen.DispenserDetail.removeAllowList', {}, "Remove allow list")}
                            error={editFormErrors.errorFor('dispenser-edit-allow-list')}
                        />
                        <ListField
                            id="dispenser-edit-block-list"
                            label={t('issue.blockList', {}, "Block list")}
                            optional
                            help={t('screen.DispenserDetail.pickTheAddressListThatBarsAddressesFrom', {}, "Pick the address list that bars addresses from triggering it, or leave it to keep the current one.")}
                            placeholder={t('issue.listNoneSet', {}, "None set")}
                            valueText={editListText(editBlockList, editBlockPick, currentBlockList)}
                            onOpenPicker={() => setEditListPickerFor('block')} // i18n-ignore: internal state identifier
                            onClear={editListClear(editBlockList, currentBlockList, setEditBlockList, setEditBlockPick)}
                            clearLabel={editBlockList || !currentBlockList
                                ? t('screen.CreateBetFeedForm.clearBlockList', {}, "Clear block list")
                                : t('screen.DispenserDetail.removeBlockList', {}, "Remove block list")}
                            error={editFormErrors.errorFor('dispenser-edit-block-list')}
                        />
                        {anyListFilled ? (
                            <p className={styles.hint}>{t('screen.DispenserDetail.allowBlockListChangesTakeEffectAbout12', {}, "Allow/block list changes take effect about 1 hour after this transaction confirms, per the dispenser list-edit delay.")}</p>
                        ) : null}
                        {/* D-161 on the edit lane: the NEW allow-list gates the
                            dispenser's own address too, so a list without it refuses
                            every buyer. Same check and copy as the create form. */}
                        {editAllowSelfWarning ? (
                            <FieldNote variant="warning" role="alert">{editAllowSelfWarning}</FieldNote>
                        ) : null}
                    </>
                ) : null}
                {feeCard}
                {ownerLane.isWatcherMode ? (
                    <p className={styles.hint}>
                        {t('common.watcherBuildsUnsigned')}
                    </p>
                ) : null}
            </FormPage>,
            'form',
        );
    }

    if (buyStage === 'done') {
        if (buyResult?.psbtHex && !(buyResult.txid || buyResult.broadcast?.txid)) {
            return wrap(<ResultScreen state="unsigned" result={buyResult} onDone={onBack} />);
        }
        const txid = buyResult?.txid || buyResult?.broadcast?.txid;
        return wrap(
            <ResultScreen
                state="success"
                title={t('screen.DispenserDetail.buySubmitted', {}, "Buy submitted.")}
                message={t('screen.DispenserDetail.youPaid', { formatWithThousands: formatWithThousands(String(totalPayAmount)), payTick: payTick }, "You paid {formatWithThousands} {payTick}.")}
                onDone={onBack}
            >
                {txidFact(txid)}
                <WarningCard>
                    <WarningLine>
                        {t('screen.DispenserDetail.ifTheDispenserIsStillOpenWhenThis', { formatWithThousands: formatWithThousands(String(totalReceive)), giveTick: giveTick }, "If the dispenser is still open when this confirms, you should receive {formatWithThousands} {giveTick}.")}
                    </WarningLine>
                </WarningCard>
            </ResultScreen>,
        );
    }

    if (cancelStage === 'confirm' || cancelStage === 'submitting') {
        const cancelDecoderWarnings = withoutCoveredWarnings(decodedCancel?.warnings, CANCEL_WARNING_IDS);
        return wrap(
            <FormPage
                demoGuard={demoGuard}
                label={t('screen.DispenserDetail.closeDispenser', {}, "Close dispenser")}
                onSubmit={handleCancel}
                intro={decodedCancel?.summary}
                status={cancelError ? <StatusMessage variant="error">{cancelError}</StatusMessage> : null}
                actions={(
                    <Button
                        type="submit"
                        variant="danger"
                        icon={<Icon.XIcon />}
                        loading={cancelStage === 'submitting'}
                        disabled={cancelStage === 'submitting'}
                    >
                        {ownerLane.isWatcherMode
                            ? t('publishFile.review.createUnsigned', {}, "Create Unsigned Transaction")
                            : t('components.confirmSummary.verbCloseDispenser', {}, "Close Dispenser")}
                    </Button>
                )}
            >
                <dl className={styles.detailsList}>
                    {descriptor ? (
                        <>
                            <dt className={styles.detailsLabel}>{t('addressList.detail.network', {}, "Network")}</dt>
                            <dd className={styles.detailsValue}><ChainBadge descriptor={descriptor} size="sm" /></dd>
                        </>
                    ) : null}
                    <dt className={styles.detailsLabel}>{t('execute.caller', {}, "From")}</dt>
                    <dd className={styles.detailsValue}>
                        <AddressText address={ownerAddress?.address || ''} />
                    </dd>
                    {(decodedCancel?.details || []).map((d) => (
                        <DetailRow key={d.label} label={d.label} value={d.value} />
                    ))}
                </dl>
                {/* That the escrow returns after the close window is the
                    confirm screen's warnings card; a watcher build has no
                    confirm screen, so it shows the card here. Decoder lines
                    the card does not say (a missing index, a bad memo) stay. */}
                {ownerLane.isWatcherMode ? <ActionWarningsCard ids={CANCEL_WARNING_IDS} /> : null}
                {cancelDecoderWarnings.length > 0 ? (
                    <FormNotice variant="warning" role="alert" lines={cancelDecoderWarnings} bullets />
                ) : null}
                {closeEscrowNote}
                {feeCard}
                {ownerLane.isWatcherMode ? (
                    <p className={styles.hint}>
                        {t('common.watcherBuildsUnsigned')}
                    </p>
                ) : null}
            </FormPage>,
            'form',
        );
    }

    const source = dispenser?.source || action?.source;
    // Same key trap as dispAddr above: the by-action-index row carries the
    // delegated pay-to address as `get_address`, not `address`. Reading only
    // `address` made the stats hero fall back to `source`, presenting the
    // WRONG pay-to address for a delegated-GET_ADDRESS dispenser (payments
    // to source do not fill; the coin arrives as a plain transfer).
    const dispAddress = dispenser?.address || dispenser?.get_address;
    // D-38: a fill belongs to this dispenser only when it names it (see
    // dispensesOfDispenser for why ticks cannot decide it). Each row arrives
    // tagged `valid`; a refused dispense stays in the list so the attempt is
    // visible, but counts for nothing.
    const matchingDispenses = flowsLib.dispensesOfDispenser(dispenses, actionIndex, dispenser);
    const validDispenseCount = matchingDispenses.filter((d) => d.valid).length;
    const vendedSoFar = flowsLib.vendedTotal(matchingDispenses);

    // PC-21: the Activity tab's one dated list (newest first) merging the
    // fills with the refill/edit, close and expire events, and the opening
    // action itself last. Every row comes from reads the page already made.
    const LIFECYCLE_LABEL = {
        dispense: t('screen.DispenserDetail.dispensedLabel', {}, "Dispensed"),
        opened: t('screen.DispenserDetail.opened', {}, "Opened"),
        edits: t('screen.DispenserDetail.refilledEdited', {}, "Refilled / edited"),
        cancels: t('screen.DispenserDetail.closeRequested', {}, "Close requested"),
        closes: t('mySwaps.status.closed', {}, "Closed"),
        expires: t('mySwaps.status.expired', {}, "Expired"),
    };
    const openedRow = action && (action.block_index != null || action.timestamp != null || action.block_time != null)
        ? { kind: 'opened', row: { ...action, action_index: actionIndex } }
        : null;
    const activityTimeline = [
        ...matchingDispenses.map((row) => ({ kind: 'dispense', row })),
        ...lifecycle,
    ]
        .sort(compareActivityNewestFirst)
        .concat(openedRow ? [openedRow] : []);

    // Allow/block-list warnings, rendered once: in the Buy page's form when this
    // wallet can pay, otherwise in the pay-here panel.
    const listWarnings = (
        <>
            {/*
              * D-148: this used to say "Any {coin} wallet can trigger a
              * fill" unconditionally, and for a dispenser carrying an
              * allow- or block-list that is the opposite of the truth.
              * The gate runs in dispense.js AFTER the coin has moved -
              * a dispenser is triggered by a BARE payment - so a buyer
              * the list refuses is out the trigger price and the miner
              * fee and receives nothing. Measured on Litecoin regtest:
              * 5,005,460 sats for a refused fill, unrecoverable.
              */}
            {currentAllowList || currentBlockList || tokenPolicyDescriptions.length > 0 ? (
                <StatusMessage variant="warning" role="alert" title={t('screen.DispenserDetail.thisDispenserIsRestricted', {}, "This dispenser is restricted.")}>
                    {currentAllowList
                        ? t('screen.DispenserDetail.onlyAddressesOnListCanTriggerAFill', { currentAllowList: currentAllowList }, "Only addresses on list #{currentAllowList} can trigger a fill.")
                        : ''}
                    {currentAllowList && currentBlockList ? ' ' : ''}
                    {currentBlockList
                        ? t('screen.DispenserDetail.addressesOnListAreBarredFromTriggeringIt', { currentBlockList: currentBlockList }, "Addresses on list #{currentBlockList} are barred from triggering it.")
                        : ''}
                    {tokenPolicyDescriptions.length > 0
                        ? t('screen.DispenserDetail.settlementAlsoChecksThe', { join: tokenPolicyDescriptions.join(t('screen.DispenserDetail.and', {}, " and ")) }, " Settlement also checks the {join}.")
                        : ''}
                    {' '}{t('screen.DispenserDetail.aPaymentFromAnAddressItRefusesIs', {}, "A payment from an address it refuses is")}{' '}<strong>{t('screen.DispenserDetail.notReturned', {}, "not returned")}</strong>{t('screen.DispenserDetail.the', {}, ": the")}{' '}{payTick || getCoin}{' '}{t('screen.DispenserDetail.isSpentTheDispenseIsRecordedInvalidAnd', {}, "is spent, the dispense is recorded invalid, and nothing comes back.")}</StatusMessage>
            ) : null}
            {/*
              * Show the specific eligibility verdict the wallet can resolve
              * from current list membership.
              */}
            {/*
              * Treat the pay-to verdict as payer-independent: a dispenser
              * address refused by any settlement policy sells to nobody.
              */}
            {/*
              * Keep this silent when a read failed or both addresses pass,
              * since the generic restriction warning still stands on its own.
              */}
            {buyerListNotice ? (
                <StatusMessage variant="warning" role="alert">{buyerListNotice}</StatusMessage>
            ) : null}
        </>
    );

    // The blue card's figures, all from what this page already read.
    const payUnit = getTick || getCoin || '';
    const heroPrice = isFiatPriced
        ? (oracleAddress && fiatAmount == null
            ? (oracleFillPrice != null ? t('screen.DispenserDetail.copy3', { oracleFillPrice: oracleFillPrice, fiatCode: fiatCode }, "{oracleFillPrice} {fiatCode}") : t('screen.DispenserDetail.aPrice', { fiatCode: fiatCode }, "a {fiatCode} price"))
            : t('screen.DispenserDetail.copy4', { fiatAmount: fiatAmount, fiatCode: fiatCode }, "{fiatAmount} {fiatCode}"))
        : (getAmount != null && payUnit ? t('screen.DispenserDetail.copy5', { formatNum: formatNum(getAmount), payUnit: payUnit }, "{formatNum} {payUnit}") : null);
    const heroGive = giveAmount != null && String(giveAmount) !== ''
        ? t('screen.DispenserDetail.copy6', { formatNum: formatNum(giveAmount), detailText: detailText(giveTick) }, "{formatNum} {detailText}")
        : detailText(giveTick);
    // Fill times in Unix seconds, read the way the list's relative times are
    // (seconds, milliseconds or an ISO string), so the chart and "Last fill"
    // agree with the fill rows under the Activity tab.
    const fillTimes = matchingDispenses
        .filter((d) => d.valid)
        .map((d) => fillTimeSec(d.timestamp || d.block_time))
        .filter((v) => v != null);
    const lastFillAt = fillTimes.length > 0 ? Math.max(...fillTimes) : null;
    // The gauge bar needs a true total: the escrow the dispenser opened with,
    // and only while no refill has added to it. Loaded fill rows are not a
    // total (a partial or failed read would draw a full bar), so without one
    // the card states the two figures and draws no bar.
    const createdEscrow = Number(dispenser?.give_escrow);
    const escrowForGauge = escrowRemaining != null ? Number(escrowRemaining) : null;
    const heroGauge = escrowRemaining != null ? {
        left: t('screen.DispenserDetail.left', { formatNum: formatNum(escrowRemaining), detailText: detailText(giveTick) }, "{formatNum} {detailText} left"),
        right: remainingFills != null
            ? t('screen.DispenserDetail.dispenseLeft', { formattedCount: formatNum(String(remainingFills)), count: Number(remainingFills) }, "{formattedCount} {count, plural, one {dispense} other {dispenses}} left")
            : '',
        fraction: Number.isFinite(createdEscrow) && createdEscrow > 0 && Number.isFinite(escrowForGauge)
            && lifecycleLoaded && refillCount.exact && refillCount.used === 0
            ? escrowForGauge / createdEscrow
            : null,
    } : null;
    const copyAddressLabel = copied === 'address' ? t('screen.DispenserDetail.dispenserAddressCopied2', {}, "Dispenser Address Copied") : t('screen.DispenserDetail.copyDispenserAddress', {}, "Copy Dispenser Address");
    // Each setting row states its current value, so the owner reads it
    // without opening the page (G104). Lists show by number, as Details does:
    // their names are read only on the lists page.
    const listValueText = (idx) => (idx ? t('screen.DispenserDetail.copy7', { idx: idx }, "#{idx}") : t('issue.listNoneSet', {}, "None set"));
    const expirationText = currentExpiration ? t('screen.DispenserDetail.expires', { formatUnixDate: formatUnixDate(currentExpiration) }, "Expires {formatUnixDate}") : t('screen.DispenserDetail.noExpirationSet', {}, "No expiration set");
    const listsText = t('screen.DispenserDetail.allowBlock', { listValueText: listValueText(currentAllowList), listValueText2: listValueText(currentBlockList) }, "Allow: {listValueText}. Block: {listValueText2}.");
    // When the dispenser opened, from the action row already loaded.
    const openedAt = action ? activityTimeSec(action) : null;
    const openedText = [
        openedAt != null ? formatRelativeTime(openedAt) : null,
        action?.block_index != null ? t('screen.DispenserDetail.block', { block_index: action.block_index }, "block {block_index}") : null,
    ].filter(Boolean).join(', ') || null;
    // The refill count comes from the lifecycle rows; until they load, or when
    // the explorer serves no refill amounts, the row says only what it does.
    const refillText = lifecycleLoaded && refillCount.exact
        ? t('screen.DispenserDetail.addTokensToTheEscrowRefillLeft', { remaining: refillCount.remaining }, "Add tokens for sale, {remaining} {remaining, plural, one {refill} other {refills}} left")
        : t('screen.DispenserDetail.addMoreTokensToTheEscrow', {}, "Add more tokens for sale");
    // A buyer's first action opens the Buy page: the dispense stepper and pay
    // panel, or the pay-here panel for a coin-paid dispenser.
    const canOpenBuy = canBuyWithSend || showPayHere;
    // One plain line when this wallet cannot buy here, instead of an empty page.
    const buyUnavailable = ownerAddress
        ? t('screen.DispenserDetail.thisWalletOwnsThisDispenserSoItDoesn', {}, "This wallet owns this dispenser, so it doesn't buy from it here.")
        : isClosing
            ? t('screen.DispenserDetail.thisDispenserIsClosingSoThisWalletDoesn', {}, "This dispenser is closing, so this wallet doesn't start a new buy from it.")
            : !isOpen
                ? t('screen.DispenserDetail.notOpenDoesNotSell', undefined, "This dispenser isn't open, so it doesn't sell right now.")
            : !hasCompleteFill
                ? t('screen.DispenserDetail.nothingIsLeftToBuyFromThisDispenser', {}, "Nothing is left to buy from this dispenser.")
                : (isTokenPaid || coinBuyable)
                    ? t('screen.DispenserDetail.noAddressInThisWalletCanPayOn', { payTick: payTick }, "No address in this wallet can pay {payTick} on this network.")
                    : t('screen.DispenserDetail.thisDispenserHasNoPriceThisWalletCan', {}, "This dispenser has no price this wallet can pay.");
    const stepperId = `dispenser-${actionIndex}-dispenses`;
    const stepFills = (delta) => {
        const current = fillsCount ?? 0n;
        let next = current + BigInt(delta);
        if (next < 1n) next = 1n;
        if (delta > 0 && remainingFills != null && next > remainingFills) next = remainingFills > 0n ? remainingFills : 1n;
        setFills(next.toString());
        buyFormErrors.clear(stepperId);
    };

    const recordedFills = dispenser?.dispense_count != null && /^\d+$/.test(String(dispenser.dispense_count))
        ? BigInt(dispenser.dispense_count)
        : (dispensesLoaded ? BigInt(validDispenseCount) : null);
    const stock = dispenserStock({
        remainingEscrow: escrowRemaining,
        giveAmount,
        originalEscrow: action?.give_escrow
            ?? dispenser?.original_give_escrow
            ?? dispenser?.give_escrow,
        totalDispenses: dispenser?.total_dispenses ?? dispenser?.dispense_total,
        dispenseCount: recordedFills,
    });
    // A fiat-priced dispenser stores GET_AMOUNT 0, so no coin per-token price
    // exists; dividing it out would quote "0 BTC" (D-144).
    const perTokenPrice = getAmount && giveAmount && !isFiatPriced
        ? divideDecimalStrings(String(getAmount), String(giveAmount), 8)
        : null;
    const priceFiat = getAmount && payFiatRate ? coinToFiatExact(String(getAmount), payFiatRate) : null;
    const priceFiatText = priceFiat ? formatFiatAmount(priceFiat, fiatCurrency, settings?.language) : '';
    // The pay-here block, the balance line and the stale-price alert are the
    // full page's pieces; the wide side panel renders the same ones, so a
    // buyer gets the same facts at every width.
    const payHerePanel = showPayHere ? (
        <FormSection title={t('screen.DispenserDetail.payToBuy', undefined, 'Pay to buy')} className={local.buySection}>
            {canBuyWithSend ? null : listWarnings}
            <p className={styles.hintLeft}>
                {isFiatPriced
                    ? currentAllowList || currentBlockList
                        ? t('screen.DispenserDetail.barePaymentsFiatPrice', { getCoin, fiatCode }, "This dispenser accepts bare {getCoin} payments. Its price is set in {fiatCode}, not in {getCoin}: the {getCoin} each fill costs is worked out when your payment lands, from the price feed the network was using at that moment. Send at least that much or the payment buys nothing.")
                        : t('screen.DispenserDetail.barePaymentsFiatPriceAnyWallet', { getCoin, fiatCode }, "This dispenser accepts bare {getCoin} payments. Any {getCoin} wallet can trigger a fill. Its price is set in {fiatCode}, not in {getCoin}: the {getCoin} each fill costs is worked out when your payment lands, from the price feed the network was using at that moment. Send at least that much or the payment buys nothing.")
                    : currentAllowList || currentBlockList
                        ? t('screen.DispenserDetail.barePaymentsFixedPrice', { getCoin, amount: formatNum(getAmount) }, "This dispenser accepts bare {getCoin} payments. Send exactly {amount} {getCoin} per fill to the dispenser address.")
                        : t('screen.DispenserDetail.barePaymentsFixedPriceAnyWallet', { getCoin, amount: formatNum(getAmount) }, "This dispenser accepts bare {getCoin} payments. Any {getCoin} wallet can trigger a fill. Send exactly {amount} {getCoin} per fill to the dispenser address.")}
            </p>
            <dl className={styles.detailsList}>
                <dt className={styles.detailsLabel}>{t('send.mode.label', {}, "Send to")}</dt>
                <dd className={styles.detailsValue}>
                    <code style={{ wordBreak: 'break-all' }}>{dispAddr}</code>
                    {' '}
                    <CopyButton value={dispAddr} label={t('screen.DispenserDetail.copyDispenserPaymentAddress', {}, "Copy Dispenser Payment Address")} />
                </dd>
                {isFiatPriced ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.pricePerFill', {}, "Price per fill")}</dt>
                        <dd className={styles.detailsValue}>
                            {/* A price, or an explicit statement that there
                                is none to show. "Set by an oracle" was
                                neither: it named the mechanism and left the
                                buyer to guess the number, on a payment that
                                is not returned if it guesses low. The oracle
                                prices ONE TOKEN, and a fill is GIVE_AMOUNT
                                tokens, so the fill price is the quote
                                multiplied out (see oracleFillPrice). The
                                per-token quote is shown beside it whenever a
                                fill is more than one token, because that is
                                the number the oracle's own feed publishes and
                                a buyer comparing the two should not have to
                                guess which is which. */}
                            {oracleAddress && fiatAmount == null
                                ? (oracleFillPrice != null
                                    ? giveAmount && String(giveAmount) !== '1'
                                        ? t('screen.DispenserDetail.oracleFillPricePerToken', {
                                            fillPrice: formatNum(oracleFillPrice),
                                            fiatCode,
                                            giveAmount: formatNum(giveAmount),
                                            giveTick: giveTick || t('screen.DispenserDetail.tokens', {}, "tokens"),
                                            tokenPrice: formatNum(oracleQuote.value),
                                        }, "{fillPrice} {fiatCode} ({giveAmount} {giveTick} at {tokenPrice} {fiatCode} each)")
                                        : t('screen.DispenserDetail.copy3', { oracleFillPrice, fiatCode }, "{oracleFillPrice} {fiatCode}")
                                    : (oracleQuoteChecked
                                        ? t('screen.DispenserDetail.setByTheOracleAtInAndIt', { oracleAddress: oracleAddress, fiatCode: fiatCode }, "Set by the oracle at {oracleAddress}, in {fiatCode}, and it's publishing no price this wallet can read right now. A payment made against a dark oracle is refused and NOT returned.")
                                        : t('screen.DispenserDetail.setByAnOracleIn', { fiatCode: fiatCode }, "Set by an oracle, in {fiatCode}")))
                                : t('screen.DispenserDetail.copy9', { formatNum: formatNum(fiatAmount), fiatCode: fiatCode }, "{formatNum} {fiatCode}")}
                            {t('screen.DispenserDetail.paidInAtTheRateWhenYourPayment', { getCoin: getCoin }, " (paid in {getCoin} at the rate when your payment lands)")}
                        </dd>
                    </>
                ) : (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.sendExactly', {}, "Send exactly")}</dt>
                        <dd className={styles.detailsValue}>
                            <code>{getAmount} {getCoin}</code>
                            {' '}
                            <CopyButton value={String(getAmount)} label={t('screen.DispenserDetail.copyAmount', {}, "Copy Amount")} />
                            {t('screen.DispenserDetail.perFill', {}, " per fill")}
                        </dd>
                    </>
                )}
                <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.youReceivePerFill', {}, "You receive per fill")}</dt>
                <dd className={styles.detailsValue}>{giveAmount} {giveTick}</dd>
            </dl>
            <p className={styles.hintLeft}>
                {canBuyWithSend
                    ? t('screen.DispenserDetail.payingFromAnotherWalletWorksTooSendThe', { getCoin: getCoin }, "Paying from another {getCoin} wallet works too: send the amount above to this address.")
                    : isFiatPriced
                        ? t('screen.DispenserDetail.cannotSizeFiatPayment', { getCoin }, "This wallet can't size a fiat-priced payment before it lands; use any {getCoin} wallet to trigger the dispense.")
                        : t('screen.DispenserDetail.noSpendableAddressInThisWalletOnThis', { getCoin: getCoin, getCoin2: getCoin }, "No spendable {getCoin} address in this wallet on this network; use any {getCoin2} wallet to trigger the dispense.")}
            </p>
        </FormSection>
    ) : null;
    const buyBalanceLine = (
        <p className={styles.hintLeft} data-testid="buy-balance">
            {buyBalance == null
                ? t('screen.DispenserDetail.checkingYourBalance', { toUpperCase: String(payTick).toUpperCase() }, "Checking your {toUpperCase} balance…")
                : t('screen.DispenserDetail.available', { formatWithThousands: formatWithThousands(buyBalance), toUpperCase: String(payTick).toUpperCase() }, "{formatWithThousands} {toUpperCase} available")}
        </p>
    );
    const priceStaleAlert = priceStale ? (
        <StatusMessage variant="warning" role="alert" title={DISPENSER_PRICE_STALE_MESSAGE}>{t('screen.DispenserDetail.aPaymentMadeNowWouldBeRefusedAnd', {}, "A payment made now would be refused and kept.")}</StatusMessage>
    ) : null;

    if (embedded && !ownerAddress) {
        return wrap(
            <div className={local.embeddedLayout} data-testid="embedded-dispenser-detail">
                <section className={local.identityCard} aria-label={t('screen.DispenserDetail.dispenserIdentity', {}, "Dispenser identity")} data-testid="embedded-identity">
                    <TickerIcon chainId={chainId} tick={detailText(giveTick)} size={64} />
                    <h2 className={local.identityAmount}>{heroGive}</h2>
                    <p className={local.identityPrice}>
                        {heroPrice ? t('screen.DispenserDetail.forEachDispense', { heroPrice: heroPrice }, "for {heroPrice} each dispense") : t('screen.DispenserDetail.priceUnavailable', {}, "Price unavailable")}
                        {priceFiatText ? t('screen.DispenserDetail.about', { priceFiatText: priceFiatText }, ", about {priceFiatText}") : ''}
                    </p>
                    <span className={`${local.identityStatus} ${isOpen ? local.statusOpen : isClosing ? local.statusClosing : local.statusDone}`}>
                        {isClosing ? t('mySwaps.status.cancelling', {}, "Closing") : detailText(dispenserStatusLabel(liveStatus))}
                    </span>
                </section>

                <section className={local.embeddedSection} aria-labelledby="embedded-buy-title" data-testid="embedded-buy">
                    <h3 id="embedded-buy-title" className={local.embeddedTitle}>{t('components.placeOrderPanel.buy', undefined, 'Buy')}</h3>
                    <div className={local.embeddedCard}>
                        <div className={local.stockHead}>
                            <span>{t('screen.DispenserDetail.stock', {}, "Stock")}</span>
                            <strong>
                                {stock.label}
                            </strong>
                        </div>
                        <span
                            className={local.stockTrack}
                            role="meter"
                            aria-label={t('screen.DispenserDetail.stockLeft', {}, "Stock left")}
                            aria-valuemin="0"
                            aria-valuemax="100"
                            aria-valuenow={stock.percent}
                        >
                            <span className={local.stockFill} style={{ width: `${stock.percent}%` }} />
                        </span>
                        <p className={local.stockCaption}>
                            {recordedFills != null ? t('screen.DispenserDetail.dispensedSoFar', { formatNum: formatNum(String(recordedFills)) }, "{formatNum} dispensed so far") : ''}
                        </p>

                        {canBuyWithSend ? (
                            <FormErrorsContext.Provider value={buyFormErrors}>
                                <div className={local.embeddedBuyForm} data-testid="dispenser-buy-form">
                                    <FormErrorSummary form={buyFormErrors} />
                                    {listWarnings}
                                    <div className={local.wideStepper} data-testid="buy-stepper">
                                        <div className={local.wideStepperLabel}>
                                            <label htmlFor={stepperId}>{t('screen.DispenserDetail.dispenses', {}, "Dispenses")}</label>
                                            <span id={`${stepperId}-hint`}>
                                                {maxBuyFills != null && maxBuyFills > 0n
                                                    ? t('screen.DispenserDetail.upTo', { formatNum: formatNum(String(maxBuyFills)) }, "Up to {formatNum}")
                                                    : ''}
                                            </span>
                                        </div>
                                        <div className={local.stepperRow}>
                                            <Button
                                                type="button"
                                                variant="secondary"
                                                icon={<Icon.MinusIcon />}
                                                aria-label={t('screen.DispenserDetail.oneFewerDispense', {}, "One fewer dispense")}
                                                onClick={() => stepFills(-1)}
                                                disabled={fillsCount == null || fillsCount <= 1n}
                                            />
                                            <div className={local.stepperField}>
                                                <Input
                                                    id={stepperId}
                                                    className={local.stepperInput}
                                                    inputMode="numeric"
                                                    enterKeyHint="done"
                                                    autoComplete="off"
                                                    value={fills}
                                                    onChange={(event) => {
                                                        setFills(String(event.target.value).replace(/,/g, ''));
                                                        buyFormErrors.clear(stepperId);
                                                    }}
                                                    aria-describedby={`${stepperId}-hint`}
                                                />
                                            </div>
                                            <Button
                                                type="button"
                                                variant="secondary"
                                                icon={<Icon.PlusIcon />}
                                                aria-label={t('screen.DispenserDetail.oneMoreDispense', {}, "One more dispense")}
                                                onClick={() => stepFills(1)}
                                                disabled={remainingFills != null && fillsCount != null && fillsCount >= remainingFills}
                                            />
                                        </div>
                                    </div>
                                    {totalPayAmount && totalReceive ? (
                                        <dl className={local.wideTotals} data-testid="buy-totals">
                                            <div>
                                                <dt>{t('components.giveGet.youGet', {}, "You get")}</dt>
                                                <dd>{formatWithThousands(totalReceive)} {giveTick}</dd>
                                            </div>
                                            <div>
                                                <dt>{t('market.trade.youPay', {}, "You pay")}</dt>
                                                <dd>{formatWithThousands(totalPayAmount)} {payTick}</dd>
                                                <span>
                                                    {selectedFeeEstimate?.coinAmount
                                                        ? t('screen.DispenserDetail.networkFee', { formatWithThousands: formatWithThousands(selectedFeeEstimate.coinAmount), feeCoinTicker: feeCoinTicker }, "Network fee ~{formatWithThousands} {feeCoinTicker}")
                                                        : t('screen.DispenserDetail.networkFeeUnavailable', {}, "Network fee unavailable")}
                                                </span>
                                            </div>
                                        </dl>
                                    ) : null}
                                    {fillsError ? <StatusMessage variant="warning" role="alert">{fillsError}</StatusMessage> : null}
                                    {inventoryError ? <StatusMessage variant="warning" role="alert">{inventoryError}</StatusMessage> : null}
                                    {minFillsNotice ? <StatusMessage variant="warning">{minFillsNotice}</StatusMessage> : null}
                                    {buyDustBlock ? <StatusMessage variant="warning" role="alert" testId="buy-dust-block">{buyDustBlock}</StatusMessage> : null}
                                    {buyBalanceLine}
                                    {buyUnderfunded ? (
                                        <FormNotice variant="warning" role="alert">
                                            {buyPreflight?.findings?.[0]?.message}
                                        </FormNotice>
                                    ) : null}
                                    {buyError ? <StatusMessage variant="error">{buyError}</StatusMessage> : null}
                                    {demoGuard.note}
                                    {demoGuard.dialog}
                                    <Button
                                        variant="success"
                                        block
                                        className={local.buyButton}
                                        icon={<Icon.TokenIcon />}
                                        onClick={beginBuy}
                                        loading={buyStage === 'submitting' || buyConfirm.composing}
                                    >
                                        {ownerLane.isWatcherMode ? t('publishFile.review.createUnsigned', {}, "Create Unsigned Transaction") : t('components.placeOrderPanel.buy', {}, "Buy")}
                                    </Button>
                                </div>
                            </FormErrorsContext.Provider>
                        ) : showPayHere ? (
                            // No in-wallet form (fiat or oracle price, or no
                            // spendable address): pay the dispenser address.
                            <>
                                {priceStaleAlert}
                                {payHerePanel}
                            </>
                        ) : (
                            <StatusMessage variant="status">{buyUnavailable}</StatusMessage>
                        )}
                    </div>
                </section>

                <section className={local.embeddedSection} aria-labelledby="embedded-details-title" data-testid="embedded-details">
                    <h3 id="embedded-details-title" className={local.embeddedTitle}>{t('addressList.detail.details', undefined, 'Details')}</h3>
                    <dl className={`${styles.detailsList} ${local.embeddedDetails}`}>
                        <dt className={styles.detailsLabel}>{t('addressList.detail.network', undefined, 'Network')}</dt>
                        <dd className={styles.detailsValue}>{descriptor?.displayName || chainId}</dd>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.eachDispenseGivesLabel', undefined, 'Each dispense gives')}</dt>
                        <dd className={styles.detailsValue}>{heroGive}</dd>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.pricePerDispense', undefined, 'Price per dispense')}</dt>
                        <dd className={styles.detailsValue}>{heroPrice || '-'}</dd>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.pricePerToken', undefined, 'Price per token')}</dt>
                        <dd className={styles.detailsValue}>
                            {perTokenPrice ? t('screen.DispenserDetail.copy5', { formatNum: formatNum(perTokenPrice), payUnit: payUnit }, "{formatNum} {payUnit}") : '-'}
                        </dd>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.stock', undefined, 'Stock')}</dt>
                        <dd className={styles.detailsValue}>
                            {stock.label}
                        </dd>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.inEscrow', undefined, 'For sale')}</dt>
                        <dd className={styles.detailsValue}>
                            {escrowRemaining != null ? t('screen.DispenserDetail.copy6', { formatNum: formatNum(escrowRemaining), detailText: detailText(giveTick) }, "{formatNum} {detailText}") : '-'}
                        </dd>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.vended', undefined, 'Vended')}</dt>
                        <dd className={styles.detailsValue} data-testid="vended-total">
                            {vendedSoFar != null
                                ? t('screen.DispenserDetail.inFills', { formatNum: formatNum(vendedSoFar), giveTick: giveTick || '', formatNum2: formatNum(String(recordedFills ?? 0n)) }, "{formatNum} {giveTick} in {formatNum2} fills")
                                : '-'}
                        </dd>
                        <dt className={styles.detailsLabel}>{t('governance.statusFilter.label', undefined, 'Status')}</dt>
                        <dd className={styles.detailsValue}>
                            {isClosing ? t('screen.DispenserDetail.closing1HourWindow', {}, "Closing (1-hour window)") : detailText(dispenserStatusLabel(liveStatus))}
                        </dd>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.opened', undefined, 'Opened')}</dt>
                        <dd className={styles.detailsValue}>{openedText || '-'}</dd>
                        <dt className={styles.detailsLabel}>{t('components.expiration.expires', undefined, 'Expires')}</dt>
                        <dd className={styles.detailsValue}>{currentExpiration ? formatUnixDate(currentExpiration) : t('settings.safety.neverUntilAppCloses', {}, "Never")}</dd>
                        <dt className={styles.detailsLabel}>{t('issue.allowList', undefined, 'Allow list')}</dt>
                        <dd className={styles.detailsValue}>{listValueText(currentAllowList)}</dd>
                        <dt className={styles.detailsLabel}>{t('issue.blockList', undefined, 'Block list')}</dt>
                        <dd className={styles.detailsValue}>{listValueText(currentBlockList)}</dd>
                    </dl>
                </section>

                <section className={local.embeddedSection} aria-labelledby="embedded-recent-title" data-testid="embedded-recent">
                    <div className={local.recentHead}>
                        <h3 id="embedded-recent-title" className={local.embeddedTitle}>{t('screen.DispenserDetail.recentDispenses', {}, "Recent dispenses")}</h3>
                        {recordedFills != null ? <span>{t('screen.DispenserDetail.fillCount', {
                            count: formatNum(String(recordedFills)),
                        }, "{count} fills")}</span> : null}
                    </div>
                    {!dispensesLoaded ? (
                        <StatusMessage variant="status">{t('screen.DispenserDetail.loadingRecentDispenses', {}, "Loading recent dispenses…")}</StatusMessage>
                    ) : matchingDispenses.length === 0 ? (
                        <EmptyState title={t('screen.DispenserDetail.noDispensesYet', {}, "No dispenses yet")} body={t('screen.DispenserDetail.completedDispensesAppearHere', {}, "Completed dispenses appear here.")} titleAs="p" />
                    ) : (
                        <ul className={local.dispenseList} aria-label={t('screen.DispenserDetail.recentDispenses', {}, "Recent dispenses")}>
                            {matchingDispenses.slice(0, 40).map((row) => {
                                const refused = !row.valid;
                                const fillGive = t('screen.DispenserDetail.copy10', { formatNum: formatNum(row.give_amount), giveTick: row.give_tick || giveTick || '' }, "{formatNum} {giveTick}").trim();
                                const paidAmount = row.get_amount ?? getAmount;
                                const paidUnit = row.get_tick || row.get_coin || getTick || getCoin || '';
                                const when = activityTimeSec(row);
                                return (
                                    <li key={row.action_index}>
                                        <ListRow
                                            className={refused ? local.dispenseInvalid : undefined}
                                            leading={<TickerIcon chainId={chainId} tick={row.give_tick || giveTick || ''} />}
                                            title={<span className={local.dispenseAmount}>
                                                {refused ? t('screen.DispenserDetail.dispenseRefused', {}, "Dispense refused") : t('screen.DispenserDetail.dispensed', { fillGive: fillGive }, "Dispensed {fillGive}")}
                                            </span>}
                                            subtitle={<span className={local.dispensePaid}>
                                                {paidAmount != null ? t('screen.DispenserDetail.paidFor', { amount: formatNum(paidAmount), paidUnit }, "for {amount} {paidUnit}") : ''}
                                                {refused ? <InvalidMarker row={row} /> : null}
                                            </span>}
                                            trailing={<span className={local.dispenseWhen}>
                                                {when != null ? formatRelativeTime(when) : ''}
                                            </span>}
                                        />
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>
            </div>,
        );
    }

    return wrap(
        <>
            {isClosing ? (
                <StatusMessage variant="warning" role="status" testId="close-window-banner">
                    {closeWindowNotice({
                        eta: closeEta,
                        escrowRemaining,
                        giveTick,
                        cancelledBy: dispenser?.cancelled_by ?? dispenser?.state?.cancelled_by ?? null,
                        heldAddresses,
                    })}
                </StatusMessage>
            ) : null}
            {isTerminal ? (
                <StatusMessage variant="warning" role="status">
                    {terminalDispenserNotice(liveStatus, { canReopen: canOpenAgain })}
                </StatusMessage>
            ) : null}
            {isTerminal && ownsOnlyDispenserAddress ? (
                /* A note is a WarningCard, never a loose paragraph. */
                <WarningCard data-testid="reopen-origin-note">
                    <WarningLine>{t('screen.DispenserDetail.onlyTheAddressThatOpenedThisDispenserCan', {}, "Only the address that opened this dispenser can open it again.")}</WarningLine>
                </WarningCard>
            ) : null}
            {priceStaleAlert}
            {!ownerAddress && isOpen && !hasCompleteFill ? (
                <StatusMessage variant="warning" role="status">{t('screen.DispenserDetail.thisDispenserHasNoCompleteFillsLeftTo', {}, "This dispenser has no complete fills left to buy.")}</StatusMessage>
            ) : null}
            {/* The hero and tabs stay in one full-width column, including when
                this detail is embedded in the wide Dispensers panel. */}
            <div className={local.layout}>
            {buyOpen ? null : (
            <div className={local.column}>
            {/* The Home-style blue card: the offer, the stock gauge and the
                counts on top, the fills chart behind them. */}
            <DispenserHero
                chainId={chainId}
                tick={detailText(giveTick)}
                statusText={isClosing ? t('mySwaps.status.cancelling', {}, "Closing") : detailText(dispenserStatusLabel(liveStatus))}
                statusTone={isOpen ? 'open' : isClosing ? 'closing' : 'done'}
                headline={heroPrice ? t('screen.DispenserDetail.for', { heroGive: heroGive, heroPrice: heroPrice }, "{heroGive} for {heroPrice}") : heroGive}
                subLeft={t('screen.DispenserDetail.dispenser', { actionIndex: actionIndex }, "Dispenser #{actionIndex}")}
                subRight={lastFillAt != null
                    ? t('screen.DispenserDetail.lastFill', { time: formatRelativeTime(lastFillAt) }, "Last fill {time}")
                    : (dispensesLoaded ? t('screen.DispenserDetail.noFillsYet', {}, "No fills yet") : '')}
                gauge={heroGauge}
                fillTimes={fillTimes}
                fillsSoFar={dispensesLoaded ? validDispenseCount : null}
                fillsLoaded={dispensesLoaded}
                onShare={(dispAddress || source) ? () => handleCopy(dispAddress || source || '', 'address') : undefined}
                shareLabel={copyAddressLabel}
            />

            {copyError ? <StatusMessage variant="error">{copyError}</StatusMessage> : null}
            </div>
            )}

            <div className={local.column}>
            {/* Actions | Details | Activity (G102). The action list (G101): a
                buyer's Buy comes first. The owner's Refill, then one row per
                setting showing its value and opening its own page (G104), then
                Close; a status that can never reopen drops them and offers Open
                again in their place. The chain refuses them unless the status
                is open, so while it is closing they stay as dimmed rows that
                say why. The copy row and the explorer link are open to every
                viewer. */}
            {buyOpen ? null : (
            <ActionsDetailsToggle
                view={section}
                onViewChange={setSection}
                label={t('screen.DispenserDetail.dispenserSections', {}, "Dispenser sections")}
                actions={(
                <ActionList label={t('screen.DispenserDetail.dispenserActions', undefined, 'Dispenser actions')}>
                    {!ownerAddress ? (
                        <ActionListItem
                            icon={<Icon.TokenIcon />}
                            title={t('components.placeOrderPanel.buy', {}, "Buy")}
                            description={canBuyWithSend
                                ? t('screen.DispenserDetail.payFromThisWalletForOneOrMore', {}, "Pay from this wallet for one or more dispenses")
                                : t('screen.DispenserDetail.sendAPaymentToTheDispenserAddress', {}, "Send a payment to the dispenser address")}
                            onClick={() => setBuyOpen(true)}
                            disabled={!canOpenBuy}
                            disabledReason={buyUnavailable}
                            data-testid="dispenser-buy-row"
                        />
                    ) : null}
                    {ownerAddress && !isTerminal ? (
                        <>
                            <ActionListItem
                                icon={<Icon.DownloadIcon />}
                                title={t('screen.DispenserDetail.refill', {}, "Refill")}
                                description={refillText}
                                onClick={() => /* i18n-ignore: stage id */ setRefillStage('confirm')}
                                disabled={!isOpen}
                                disabledReason={t('screen.DispenserDetail.dispenserIsNotOpen', undefined, "Dispenser isn't open")}
                            />
                            <ActionListItem
                                icon={<Icon.ClockIcon />}
                                title={t('screen.DispenserDetail.changeExpiration2', {}, "Change expiration")}
                                description={expirationText}
                                onClick={() => openEditPage('expiration')}
                                disabled={!isOpen}
                                disabledReason={t('screen.DispenserDetail.dispenserIsNotOpen', undefined, "Dispenser isn't open")}
                            />
                            <ActionListItem
                                icon={<Icon.ListIcon />}
                                title={t('issue.section.lists', {}, "Allow and block lists")}
                                description={listsText}
                                onClick={() => openEditPage('lists')}
                                disabled={!isOpen}
                                disabledReason={t('screen.DispenserDetail.dispenserIsNotOpen', undefined, "Dispenser isn't open")}
                            />
                            <ActionListItem
                                icon={<Icon.XIcon />}
                                title={t('components.gatedFileViewer.close', {}, "Close")}
                                description={t('screen.DispenserDetail.stopSalesAndReturnTheEscrow', {}, "Stop sales and return the tokens")}
                                tone="danger"
                                onClick={() => /* i18n-ignore: stage id */ setCancelStage('confirm')}
                                disabled={!isOpen}
                                disabledReason={t('screen.DispenserDetail.dispenserIsNotOpen', undefined, "Dispenser isn't open")}
                            />
                        </>
                    ) : null}
                    {ownerAddress && canOpenAgain ? (
                        <ActionListItem
                            icon={<Icon.RefreshIcon />}
                            title={t('screen.DispenserDetail.openAgain', {}, "Open again")}
                            description={t('screen.DispenserDetail.openANewDispenserOnThisAddressWith', {}, "Open a new dispenser on this address with the same terms")}
                            onClick={() => onOpenAgain(reopenTermsFrom(dispenser, liveState, { chainId }))}
                        />
                    ) : null}
                    <ActionListItem
                        icon={copied === 'index' ? <Icon.CheckIcon /> : <Icon.CopyIcon />}
                        title={copied === 'index' ? t('screen.DispenserDetail.actionIndexCopied2', {}, "Action index copied") : t('screen.DispenserDetail.copyActionIndex', {}, "Copy action index")}
                        description={t('screen.DispenserDetail.copy11', { actionIndex: actionIndex }, "#{actionIndex}")}
                        onClick={() => handleCopy(String(actionIndex), 'index')}
                        chevron={false}
                    />
                    {dispenserExplorerUrl ? (
                        <ActionListItem
                            icon={<XChainExplorerIcon />}
                            title={t('screen.DispenserDetail.viewOnTheXchainExplorer', {}, "View on the XChain explorer")}
                            description={t('screen.DispenserDetail.seeThisDispenserAndItsFills', {}, "See this dispenser and its fills")}
                            href={dispenserExplorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                        />
                    ) : null}
                </ActionList>
                )}
                details={(
            <section className={local.card} aria-label={t('screen.DispenserDetail.dispenserDetails', {}, "Dispenser details")}>
            <h3 className={local.cardTitle}>{t('screen.DispenserDetail.dispenserDetails2', {}, "Dispenser Details")}</h3>
            <dl className={styles.detailsList}>
                <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.dispensing', {}, "Dispensing")}</dt>
                <dd className={styles.detailsValue}>
                    {giveAmount == null && !giveTick
                        ? '-'
                        : t('screen.DispenserDetail.amountPerFill', { amount: formatNum(giveAmount), giveTick: detailText(giveTick) }, "{amount} {giveTick} per fill")}
                </dd>
                <dt className={styles.detailsLabel}>{t('send.section.payment', {}, "Payment")}</dt>
                <dd className={styles.detailsValue}>
                    {/* A fiat-priced dispenser stores GET_AMOUNT 0, which printed as a
                        price would read "0 DOGE", as if free. Same branches as the
                        pay-here panel's price line below, so the two agree. */}
                    {isFiatPriced
                        ? (oracleAddress && fiatAmount == null
                            ? (oracleFillPrice != null
                                ? t('screen.DispenserDetail.oraclePrice', { oracleFillPrice, fiatCode, oracleAddress }, "{oracleFillPrice} {fiatCode} (oracle {oracleAddress})")
                                : (oracleQuoteChecked
                                    ? t('screen.DispenserDetail.oraclePriceStale', { fiatCode, oracleAddress }, "{fiatCode} via oracle {oracleAddress}: no current price (stale)")
                                    : t('screen.DispenserDetail.oraclePriceLoading', { fiatCode, oracleAddress }, "{fiatCode} via oracle {oracleAddress}…")))
                            : t('screen.DispenserDetail.copy4', { fiatAmount, fiatCode }, "{fiatAmount} {fiatCode}"))
                        : getAmount == null && !getTick && !getCoin
                            ? '-'
                            : getTick
                                ? t('screen.DispenserDetail.tokenPaymentAmount', { amount: formatNum(getAmount), unit: detailText(getTick) }, "{amount} {unit} (token)")
                                : t('screen.DispenserDetail.nativePaymentAmount', { amount: formatNum(getAmount), unit: detailText(getCoin) }, "{amount} {unit} (native coin)")}
                </dd>
                {escrowRemaining != null ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('addressList.detail.balance', {}, "Balance")}</dt>
                        <dd className={styles.detailsValue}>{t('screen.DispenserDetail.amountInEscrow', {
                            amount: formatNum(escrowRemaining),
                            ticker: detailText(giveTick),
                        }, "{amount} {ticker} for sale")}</dd>
                    </>
                ) : null}
                {dispensesLoaded ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.dispenses', {}, "Dispenses")}</dt>
                        <dd className={styles.detailsValue}>
                            {t('screen.DispenserDetail.fillProgress', { count: formatNum(validDispenseCount) }, "{count} of 1,000 this fill")}{remainingFills != null ? (
                                <span
                                    className={`${local.remainingPill} ${remainingFills > 0n ? local.remainingOk : local.remainingEmpty}`}
                                    title={t('screen.DispenserDetail.moreFillAtEach', { remainingFills: Number(remainingFills), amount: formatNum(giveAmount), giveTick: giveTick || '' }, "{remainingFills} more {remainingFills, plural, one {fill} other {fills}} at {amount} {giveTick} each").trim()}
                                >
                                    {t('screen.DispenserDetail.fillsLeft', { count: formatNum(String(remainingFills)) }, "{count} left")}</span>
                            ) : null}
                        </dd>
                    </>
                ) : null}
                {vendedSoFar != null ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.vended', {}, "Vended")}</dt>
                        <dd className={styles.detailsValue} data-testid="vended-total">{t('screen.DispenserDetail.vendedInFills', {
                            amount: formatNum(vendedSoFar),
                            ticker: giveTick || '',
                            count: validDispenseCount,
                        }, "{amount} {ticker} in {count} {count, plural, one {fill} other {fills}}")}</dd>
                    </>
                ) : null}
                {source ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.source', {}, "Source")}</dt>
                        <dd className={styles.detailsValue} style={ADDRESS_CELL_STYLE}>
                            <AddressText address={source} truncate={false} />
                            {creatorHeld ? t('screen.DispenserDetail.youSuffix', {}, " (you)") : ''}
                        </dd>
                    </>
                ) : null}
                {(dispAddress || source) ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('addressList.detail.card', {}, "Address")}</dt>
                        <dd className={styles.detailsValue} style={ADDRESS_CELL_STYLE}>
                            <AddressText address={dispAddress || source} truncate={false} />
                            {ownsOnlyDispenserAddress ? t('screen.DispenserDetail.youSuffix', {}, " (you)") : ''}
                        </dd>
                    </>
                ) : null}
                <dt className={styles.detailsLabel}>{t('governance.statusFilter.label', {}, "Status")}</dt>
                <dd className={styles.detailsValue}>
                    {isClosing ? t('screen.DispenserDetail.closing1HourWindow', {}, "Closing (1-hour window)") : detailText(dispenserStatusLabel(liveStatus))}
                </dd>
                {currentExpiration ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('components.expiration.expires', {}, "Expires")}</dt>
                        <dd className={styles.detailsValue}>{formatUnixDate(currentExpiration)}</dd>
                    </>
                ) : null}
                <dt className={styles.detailsLabel}>{t('issue.allowList', {}, "Allow list")}</dt>
                <dd className={styles.detailsValue}>{listValueText(currentAllowList)}</dd>
                <dt className={styles.detailsLabel}>{t('issue.blockList', {}, "Block list")}</dt>
                <dd className={styles.detailsValue}>{listValueText(currentBlockList)}</dd>
                {/* The refill count the old Settings tab held, from the
                    lifecycle rows already loaded; approximate where the
                    explorer serves no refill amounts. */}
                {lifecycleLoaded ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.refills', {}, "Refills")}</dt>
                        <dd className={styles.detailsValue} data-testid="refills-used">
                            {refillCount.exact
                                ? t('screen.DispenserDetail.refillsUsed', { used: refillCount.used, maximum: MAX_REFILLS }, "{used} of {maximum} used")
                                : t('screen.DispenserDetail.refillsUsedApproximate', { used: refillCount.used, maximum: MAX_REFILLS }, "{used} of {maximum} used (approximate)")}
                        </dd>
                    </>
                ) : null}
                {openedText ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.opened', {}, "Opened")}</dt>
                        <dd className={styles.detailsValue}>{openedText}</dd>
                    </>
                ) : null}
                {dispenser?.memo ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('send.memo', {}, "Memo")}</dt>
                        <dd className={styles.detailsValue}>{dispenser.memo}</dd>
                    </>
                ) : null}
            </dl>
            </section>
                )}
                extra={{
                    id: 'activity',
                    label: t('home.tabs.activity', {}, "Activity"),
                    icon: <Icon.HistoryIcon />,
                    after: true,
                    // Fills and lifecycle events in one dated list, newest
                    // first (PC-21), with the opening action last. The list
                    // waits for both reads, so it never shows a partial
                    // history or calls a loading one empty.
                    panel: !dispensesLoaded || !lifecycleLoaded ? (
                        <StatusMessage variant="status">{t('screen.DispenserDetail.loadingActivity', {}, "Loading activity…")}</StatusMessage>
                    ) : activityTimeline.length === 0 ? (
                        // An empty list shows the bare empty state, never a box around it.
                        <EmptyState title={t('coSigner.detail.activityEmptyTitle', {}, "No activity yet")} body={t('screen.DispenserDetail.fillsRefillsAndClosesAppearHere', {}, "Fills, refills and closes appear here.")} titleAs="p" />
                    ) : (
                        <ul className={local.dispenseList} aria-label={t('screen.DispenserDetail.dispenserActivity', {}, "Dispenser activity")}>
                            {activityTimeline.slice(0, 40).map((e) => {
                                const isFill = e.kind === 'dispense';
                                const refused = isFill && !e.row.valid;
                                const paidAmount = isFill ? (e.row.get_amount ?? getAmount) : null;
                                const paidUnit = e.row.get_tick || e.row.get_coin || getTick || getCoin || '';
                                const when = activityTimeSec(e.row);
                                const fillGive = `${formatNum(e.row.give_amount)} ${e.row.give_tick || giveTick || ''}`.trim();
                                const fillPaid = paidAmount != null ? t('screen.DispenserDetail.paidFor', { amount: formatNum(paidAmount), paidUnit }, "for {amount} {paidUnit}") : '';
                                return (
                                    <li key={`${e.kind}-${e.row.action_index}`}>
                                        <ListRow
                                            className={refused ? local.dispenseInvalid : undefined}
                                            title={<span className={local.dispenseAmount}>
                                                {refused
                                                    ? t('screen.DispenserDetail.dispenseRefused', {}, "Dispense refused")
                                                    : isFill
                                                        ? t('screen.DispenserDetail.dispensed', { fillGive: fillGive }, "Dispensed {fillGive}")
                                                        : (LIFECYCLE_LABEL[e.kind] || e.kind)}
                                            </span>}
                                            subtitle={<span className={local.dispensePaid}>
                                                {/* A refused fill still names what it asked for and
                                                    what the buyer paid, which was kept. */}
                                                {isFill
                                                    ? (refused ? `${fillGive} ${fillPaid}`.trim() : fillPaid)
                                                    : e.kind === 'opened'
                                                        ? (dispenser?.give_escrow != null
                                                            ? t('screen.DispenserDetail.amountInEscrow', { amount: formatNum(dispenser.give_escrow), ticker: detailText(giveTick) }, "{amount} {ticker} for sale")
                                                            : `#${actionIndex}`)
                                                        : (e.row.expiration ? t('screen.DispenserDetail.expiresLowercase', { expiration: formatUnixDate(e.row.expiration) }, "expires {expiration}") : `#${e.row.action_index}`)}
                                                {refused ? <InvalidMarker row={e.row} /> : null}
                                            </span>}
                                            trailing={<span className={local.dispenseWhen}>
                                                {when != null
                                                    ? formatRelativeTime(when)
                                                    : (e.row.block_index ? t('screen.DispenserDetail.block', { block_index: e.row.block_index }, "block {block_index}") : '')}
                                            </span>}
                                        />
                                    </li>
                                );
                            })}
                        </ul>
                    ),
                }}
            />
            )}

            {/* The Buy page, opened from the Buy action row: the dispense
                stepper, what the buyer gets and pays, and the full-width Buy
                button; the pay-here panel for a coin-paid dispenser. */}
            {buyOpen && !canBuyWithSend && !showPayHere ? (
                <StatusMessage variant="status">{buyUnavailable}</StatusMessage>
            ) : null}
            {buyOpen && canBuyWithSend ? (
                <FormErrorsContext.Provider value={buyFormErrors}>
                <div data-testid="dispenser-buy-form">
                    <FormErrorSummary form={buyFormErrors} />
                    <FormSection title={t('screen.DispenserDetail.buyFromThisDispenser', {}, "Buy from this dispenser")} className={local.buySection}>
                        <p className={styles.hintLeft}>
                            {isTokenPaid
                                ? t('screen.DispenserDetail.sendPerFillTokensDispenseWhenTheSend', { amount: formatNum(getAmount), getTick }, "Send {amount} {getTick} per fill. Tokens dispense when the SEND confirms and the dispenser is still open.")
                                : t('screen.DispenserDetail.payPerFillFromThisWalletTokensDispense', { amount: formatNum(getAmount), payTick }, "Pay {amount} {payTick} per fill from this wallet. Tokens dispense when the payment confirms and the dispenser is still open.")}
                        </p>
                        {listWarnings}
                        {buyerAddress ? (
                            <AddressField
                                id="dispenser-buy-address"
                                label={t('screen.DispenserDetail.payFrom2', {}, "Pay from")}
                                help={t('screen.DispenserDetail.walletAddressThatSendsThePaymentForThis', {}, "Wallet address that sends the payment for this dispenser purchase.")}
                                icon="addresses"
                                value={buyerAddress.address}
                                readOnly
                                onChange={() => {}}
                                onIconClick={() => setBuyerAddressPickerOpen(true)}
                                iconLabel={t('screen.DispenserDetail.choosePaymentAddress', {}, "Choose payment address")}
                            />
                        ) : null}
                        {/* A minus / count / plus stepper; "Up to N" is the Max
                            (what the buyer can afford and the escrow can still
                            pay out). */}
                        <div className={local.stepper} data-testid="buy-stepper">
                            <div className={local.stepperHead}>
                                <span>
                                    <label htmlFor={stepperId} className={local.stepperLabel}>{t('screen.DispenserDetail.howManyDispenses', {}, "How Many Dispenses")}</label>
                                    <InfoTip
                                        aria={t('ui.field.about', { label: t('screen.DispenserDetail.howManyDispenses', {}, "How Many Dispenses") })}
                                        label={t('screen.DispenserDetail.howManyTimesToBuyFromThisDispenser', {}, "How many times to buy from this dispenser in one payment. Each dispense pays out the same amount.")}
                                    />
                                </span>
                                {maxBuyFills != null && maxBuyFills > 0n ? (
                                    <button type="button" className={local.stepperMax} onClick={onMaxFills}>{t('screen.DispenserDetail.upTo', { formatNum: formatNum(String(maxBuyFills)) }, "Up to {formatNum}")}
                                    </button>
                                ) : null}
                            </div>
                            <div className={local.stepperRow}>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    icon={<Icon.MinusIcon />}
                                    aria-label={t('screen.DispenserDetail.oneFewerDispense', {}, "One fewer dispense")}
                                    onClick={() => stepFills(-1)}
                                    disabled={fillsCount == null || fillsCount <= 1n}
                                />
                                <span className={local.stepperField}>
                                    {/* The kit has no bare numeric input for a stepper's centre cell. */}
                                    <input
                                        id={stepperId}
                                        className={local.stepperInput}
                                        inputMode="numeric"
                                        enterKeyHint="done"
                                        autoComplete="off"
                                        value={fills}
                                        onChange={(e) => {
                                            setFills(String(e.target.value).replace(/,/g, ''));
                                            buyFormErrors.clear(stepperId);
                                        }}
                                        aria-describedby={`${stepperId}-hint`}
                                    />
                                    <span className={local.stepperUnit} aria-hidden="true">
                                        {fillsCount === 1n ? t('screen.DispenserDetail.dispense', {}, "dispense") : t('screen.DispenserDetail.dispenses2', {}, "dispenses")}
                                    </span>
                                </span>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    icon={<Icon.PlusIcon />}
                                    aria-label={t('screen.DispenserDetail.oneMoreDispense', {}, "One more dispense")}
                                    onClick={() => stepFills(1)}
                                    disabled={remainingFills != null && fillsCount != null && fillsCount >= remainingFills}
                                />
                            </div>
                            <p id={`${stepperId}-hint`} className={local.stepperHint}>{t('screen.DispenserDetail.eachDispenseGivesFor', {
                                giveAmount: formatWithThousands(String(giveAmount)),
                                giveTick,
                                getAmount: formatWithThousands(String(getAmount)),
                                payTick,
                            }, "Each dispense gives {giveAmount} {giveTick} for {getAmount} {payTick}.")}
                            </p>
                        </div>
                        {totalPayAmount && totalReceive ? (
                            <dl className={styles.detailsList} data-testid="buy-totals">
                                <dt className={styles.detailsLabel}>{t('components.giveGet.youGet', {}, "You get")}</dt>
                                <dd className={styles.detailsValue}>{formatWithThousands(totalReceive)} {giveTick}</dd>
                                <dt className={styles.detailsLabel}>{t('market.trade.youPay', {}, "You pay")}</dt>
                                <dd className={styles.detailsValue}>{formatWithThousands(totalPayAmount)} {payTick}</dd>
                                <dt className={styles.detailsLabel}>{t('send.networkFee', {}, "Network fee")}</dt>
                                <dd className={styles.detailsValue}>
                                    {selectedFeeEstimate?.coinAmount
                                        ? t('screen.DispenserDetail.copy12', { formatWithThousands: formatWithThousands(selectedFeeEstimate.coinAmount), feeCoinTicker: feeCoinTicker }, "~{formatWithThousands} {feeCoinTicker}")
                                        : t('screen.DispenserDetail.shownBeforeYouSign', {}, "Shown before you sign")}
                                </dd>
                            </dl>
                        ) : null}
                        {fillsError ? (
                            <StatusMessage variant="warning" role="alert">{fillsError}</StatusMessage>
                        ) : null}
                        {inventoryError ? (
                            <StatusMessage variant="warning" role="alert">{inventoryError}</StatusMessage>
                        ) : null}
                        {minFillsNotice ? (
                            <p className={styles.hintLeft} data-testid="min-fills-notice">{minFillsNotice}</p>
                        ) : null}
                        {buyDustBlock ? (
                            <StatusMessage variant="warning" role="alert" testId="buy-dust-block">{buyDustBlock}</StatusMessage>
                        ) : null}
                        {buyBalanceLine}
                        {buyUnderfunded ? (
                            <FormNotice variant="warning" role="alert">
                                {buyPreflight?.findings?.[0]?.message}
                            </FormNotice>
                        ) : null}
                        {buyError ? (
                            <StatusMessage variant="error">{buyError}</StatusMessage>
                        ) : null}
                        {ownerLane.isWatcherMode ? (
                            <p className={styles.hintLeft}>
                                {t('common.watcherBuildsUnsigned')}
                            </p>
                        ) : null}
                        {demoGuard.note}
                        {demoGuard.dialog}
                        <Button
                            variant="success"
                            block
                            className={local.buyButton}
                            icon={<Icon.TokenIcon />}
                            onClick={beginBuy}
                            loading={buyStage === 'submitting' || buyConfirm.composing}
                        >
                            {ownerLane.isWatcherMode
                                ? t('publishFile.review.createUnsigned', {}, "Create Unsigned Transaction")
                                : fillsCount != null
                                    ? t('screen.DispenserDetail.buy', { fillsCount: Number(fillsCount) }, "Buy {fillsCount} {fillsCount, plural, one {Dispense} other {Dispenses}}")
                                    : t('screen.DispenserDetail.buyDispenses', {}, "Buy Dispenses") /* The stepper's word, no ticker. */}
                        </Button>
                    </FormSection>
                </div>
                </FormErrorsContext.Provider>
            ) : null}

            {buyOpen ? payHerePanel : null}
            </div>
            </div>
        </>,
    );
}

// Thousands separators on the integer part of a decimal string, exact
// (no float round-trip): '4750' -> '4,750', '0.005' stays '0.005'.
/**
 * How many more times this dispenser can pay out:
 * floor(escrow_remaining / give_amount).
 *
 * Both values are decimal strings, so scale them to a common integer basis and
 * divide with BigInt. Float division misfloors on ordinary token amounts
 * (0.3 / 0.1 === 2.9999999999999996, which would floor to 2 fills, not 3).
 *
 * @returns {bigint | null} null when either input is missing or unparseable.
 */
function remainingFillsFrom(escrowRemaining, giveAmount) {
    if (escrowRemaining == null || giveAmount == null) return null;
    const decimals = (v) => (String(v).split('.')[1] || '').length;
    const scaled = (v, dp) => {
        const s = String(v).trim();
        if (!/^\d+(\.\d+)?$/.test(s)) return null;
        const [int, frac = ''] = s.split('.');
        return BigInt(int + frac.padEnd(dp, '0'));
    };
    const dp = Math.max(decimals(escrowRemaining), decimals(giveAmount));
    const left = scaled(escrowRemaining, dp);
    const perFill = scaled(giveAmount, dp);
    if (left == null || perFill == null || perFill <= 0n) return null;
    return left / perFill;
}

function formatNum(v) {
    if (v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) return '-';
    const s = String(v);
    if (/^(?:undefined|null|nan)$/i.test(s.trim())) return '-';
    const [int, frac] = s.split('.');
    if (!/^\d+$/.test(int)) return s;
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return frac != null ? `${grouped}.${frac}` : grouped;
}

// A fill's time in Unix seconds from seconds, milliseconds or an ISO
// string, the forms formatRelativeTime reads; null when unreadable.
function fillTimeSec(value) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) {
        if (numeric <= 0) return null;
        return numeric < 1e11 ? numeric : Math.floor(numeric / 1000);
    }
    if (typeof value !== 'string' || !value.trim()) return null;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
}

// An Activity row's time in Unix seconds, read the way the hero reads the
// fills (a zero timestamp falls through to the block time).
function activityTimeSec(row) {
    return fillTimeSec(row?.timestamp || row?.block_time);
}

function blockOf(row) {
    const block = Number(row?.block_index);
    return Number.isFinite(block) && block > 0 ? block : null;
}

/**
 * Newest first for the Activity list. Fills and lifecycle events come from
 * different feeds, so two rows compare by the block both carry, else by the
 * time both carry; a tie (two events in one block) falls to the later
 * action index.
 */
function compareActivityNewestFirst(a, b) {
    const blockA = blockOf(a.row);
    const blockB = blockOf(b.row);
    const timeA = activityTimeSec(a.row);
    const timeB = activityTimeSec(b.row);
    let diff = 0;
    if (blockA != null && blockB != null) diff = blockB - blockA;
    else if (timeA != null && timeB != null) diff = timeB - timeA;
    else {
        // A row with no block or time to place it sorts after the rows that have one.
        const placedA = blockA != null || timeA != null;
        const placedB = blockB != null || timeB != null;
        diff = placedA === placedB ? 0 : (placedA ? -1 : 1);
    }
    if (diff !== 0) return diff;
    return Number(b.row?.action_index ?? 0) - Number(a.row?.action_index ?? 0);
}

function detailText(value) {
    if (value == null || value === '' || (typeof value === 'number' && !Number.isFinite(value))) return '-';
    const text = String(value).trim();
    return !text || /^(?:undefined|null|nan)$/i.test(text) ? '-' : text;
}

// Format a Unix timestamp (seconds; tolerates ms) as a short local
// date-time with the zone named, so it reads against the edit field's
// local-time entry. '' for unparseable input so callers can omit the row.
export function formatUnixDate(ts) {
    return formatLocalDateTime(ts) || '';
}

// The close-window banner copy. Escrow returns to whichever address closed
// the dispenser (creator or dispenser address), so the destination comes from
// `cancelled_by`, never from who created it. Without a readable cancel time
// the copy states the window without a clock.
function closeWindowNotice({ eta, escrowRemaining, giveTick, cancelledBy, heldAddresses }) {
    const escrow = escrowRemaining != null
        ? t('screen.DispenserDetail.remainingInEscrow', { amount: formatNum(escrowRemaining), giveTick: giveTick || '' }, "the {amount} {giveTick} still for sale").replace(/\s+/g, ' ')
        : t('screen.DispenserDetail.theRemainingEscrow', {}, "what is still for sale");
    const destination = cancelledBy && heldAddresses.includes(cancelledBy)
        ? t('screen.DispenserDetail.thisWallet2', {}, "this wallet")
        // The notice wraps, so the address is named in full (G99).
        : (cancelledBy ? String(cancelledBy) : t('screen.DispenserDetail.theAddressThatClosedIt', {}, "the address that closed it"));
    const honored = t('screen.DispenserDetail.dispensesThatConfirmBeforeTheCloseAreStill', {}, "Dispenses that confirm before the close are still honored.");
    if (!eta) {
        return t('screen.DispenserDetail.closingThisDispenserIsInIts1Hour', { capitalize: capitalize(escrow), destination: destination, honored: honored }, "Closing: this dispenser is in its 1-hour close window. {capitalize} returns to {destination} when the window ends. {honored}");
    }
    // Past the window, the close waits for a block whose protocol time is
    // later than the window's end, so no clock time is promised. Only a chain
    // time reading can say the next block is that block; the device clock
    // alone cannot, since the chain's time can trail it.
    if (eta.pastDue && eta.basis === 'chain') {
        return t('screen.DispenserDetail.closingAtTheNextBlockTheNetworkHas', { capitalize: capitalize(escrow), destination: destination, honored: honored }, "Closing at the next block: the network has passed the end of the 1-hour close window. {capitalize} returns to {destination}. {honored}");
    }
    if (eta.pastDue) {
        return t('screen.DispenserDetail.closingAnyBlockNowThe1HourClose', { capitalize: capitalize(escrow), destination: destination, honored: honored }, "Closing any block now: the 1-hour close window has passed by this device's clock, and the close lands with the first block after the network's time passes it too. {capitalize} returns to {destination}. {honored}");
    }
    return t('screen.DispenserDetail.closingInAroundThisDispenserIsInIts', { countdown: eta.countdown, formatLocalClock: formatLocalClock(eta.closeAtMs), escrow: escrow, destination: destination, honored: honored }, "Closing in {countdown} (around {formatLocalClock}). This dispenser is in its 1-hour close window; {escrow} returns to {destination} with the first block after it ends. {honored}");
}

function capitalize(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

// Hour and minute in the viewer's own zone and clock style.
export function formatLocalClock(ms) {
    try {
        return new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    } catch {
        const date = new Date(ms);
        const hours = String(date.getUTCHours()).padStart(2, '0');
        const minutes = String(date.getUTCMinutes()).padStart(2, '0');
        return t('screen.DispenserDetail.utc', { hours: hours, minutes: minutes }, "{hours}:{minutes} UTC");
    }
}

// Convert a datetime-local input value ('2026-07-24T15:30', interpreted in
// the user's local zone) to Unix seconds. null on unparseable input.
function localInputToUnix(localStr) {
    const ms = Date.parse(String(localStr));
    if (!Number.isFinite(ms)) return null;
    return Math.floor(ms / 1000);
}

/**
 * The dispenser-only facts that must still sit in front of Approve on the
 * confirm page, which shows the decoded action but knows nothing of these.
 */
function OwnerConfirmNotes({
    kind,
    allowListWarning,
    listsChanged,
    refillNote,
    closeNote,
    actionIndex,
    refillAmount,
    giveTick,
    editExpiration,
    editAllowList,
    editBlockList,
}) {
    if (kind === 'refill') {
        return (
            <>
                <dl className={styles.detailsList} data-testid="refill-review-summary">
                    <dt className={styles.detailsLabel}>{t('routes.manageToken.dispenser', {}, "Dispenser")}</dt>
                    <dd className={styles.detailsValue}>#{actionIndex}</dd>
                    <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.addToEscrow', {}, "More for sale")}</dt>
                    <dd className={styles.detailsValue}>{formatWithThousands(refillAmount)} {giveTick}</dd>
                </dl>
                <p className={styles.hint}>{refillNote}</p>
            </>
        );
    }
    if (kind === 'close') {
        return (
            <>
                <p className={styles.hint}>{t('screen.DispenserDetail.theDispenserEntersA1HourCloseWindow', {}, "The dispenser enters a 1-hour close window before unsold tokens are released.")}</p>
                {closeNote}
            </>
        );
    }
    return (
        <>
            <dl className={styles.detailsList} data-testid="edit-review-summary">
                <dt className={styles.detailsLabel}>{t('routes.manageToken.dispenser', {}, "Dispenser")}</dt>
                <dd className={styles.detailsValue}>#{actionIndex}</dd>
                {editExpiration ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('screen.DispenserDetail.newExpiration', {}, "New expiration")}</dt>
                        <dd className={styles.detailsValue}>
                            {formatUnixDate(localInputToUnix(editExpiration))}
                            {' '}{t('screen.DispenserDetail.unixTimestamp', {
                                unix: localInputToUnix(editExpiration),
                            }, "(Unix {unix})")}
                        </dd>
                    </>
                ) : null}
                {editAllowList ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('issue.allowList', {}, "Allow list")}</dt>
                        <dd className={styles.detailsValue}>#{editAllowList}</dd>
                    </>
                ) : null}
                {editBlockList ? (
                    <>
                        <dt className={styles.detailsLabel}>{t('issue.blockList', {}, "Block list")}</dt>
                        <dd className={styles.detailsValue}>#{editBlockList}</dd>
                    </>
                ) : null}
            </dl>
            {allowListWarning ? (
                <StatusMessage variant="warning" role="alert">
                    <p>{allowListWarning}</p>
                </StatusMessage>
            ) : null}
            {listsChanged ? (
                <p className={styles.hint}>{t('screen.DispenserDetail.allowBlockListChangesTakeEffectAbout1', {}, "Allow/block list changes take effect about 1 hour after this transaction confirms.")}</p>
            ) : null}
        </>
    );
}

function DetailRow({ label, value }) {
    return (
        <>
            <dt className={styles.detailsLabel}>{label}</dt>
            <dd className={styles.detailsValue}>{value}</dd>
        </>
    );
}

// The marker a refused dispense carries in both lists: the word, then the
// indexer's reason when it gave one, so the attempt stays visible without
// reading as a fill.
function InvalidMarker({ row }) {
    const reason = flowsLib.dispenseInvalidReason(row);
    return (
        <span className={local.dispenseInvalidMarker} data-testid="dispense-invalid">
            <span className={local.dispenseInvalidBadge}>{t('mySwaps.status.invalid', {}, "Invalid")}</span>
            {reason ? <span className={local.dispenseInvalidReason}>{reason}</span> : null}
        </span>
    );
}

function pickAction(resp) {
    if (!resp) return null;
    if (resp.action) return resp.action;
    if (Array.isArray(resp.data) && resp.data.length > 0) return resp.data[0];
    return resp;
}

function pickDispenser(resp) {
    if (!resp) return null;
    if (resp.dispenser) return resp.dispenser;
    if (resp.data && resp.data.dispenser) return resp.data.dispenser;
    // Many explorer endpoints flatten DISPENSER fields onto the action.
    if (resp.give_tick || resp.get_amount) return resp;
    if (Array.isArray(resp.data) && resp.data.length > 0) return resp.data[0];
    return null;
}

function extractRows(resp) {
    if (!resp) return [];
    if (Array.isArray(resp)) return resp;
    if (Array.isArray(resp.data)) return resp.data;
    if (Array.isArray(resp.rows)) return resp.rows;
    return [];
}
