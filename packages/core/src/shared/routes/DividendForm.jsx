// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { isDeviceAddressSource } from '../../schemas/constants.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { t } from '../../i18n/index.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// Network, From and the fee selector come from the Wallet Form
// Standard's FromSection and FeeSection.
import { Button, ChainBadge, FormNotice, FormPage, Icon, PageHeader, Screen, StatusMessage, useFormErrors } from '@xchain-wallet/core/ui';
// Pay Dividend is laid out on the Wallet Form Standard: From
// (closed), Dividend (open), Memo (optional, closed), Network fee (the
// FeesCard with the native-fee switch), the status slot and Pay Dividend.
import {
    FeeSection,
    FormAction,
    FormFrame,
    FormSection,
    FromSection,
    joinSummary,
    MemoSection,
    useFormSections,
} from '../components/formStandard/index.js';
import {
    registry as registryLib,
    decoder as decoderLib,
} from '@xchain-wallet/core';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/airdrop.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/hardwareConnect.js';
import '../../i18n/locales/en/issue.js';
import '../../i18n/locales/en/routes.js';
import '../../i18n/locales/en/screens/g02b.js';
import '../../i18n/locales/en/screens/g05.js';
import '../../i18n/locales/en/screens/g06.js';
import '../../i18n/locales/en/screens/g07.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { useGatedTickNotice, gatedTickWarningCopy } from '../hooks/useGatedTickNotice.js';
import { useActionConfirmFlow, useConfirmSubmit, isUserRejection } from '../hooks/useActionConfirmFlow.js';
import { ActionConfirmScreen } from '../components/ActionConfirmScreen.jsx';
import { ConfirmActionModal } from '../components/ConfirmActionModal.jsx';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { ResultScreen } from '../components/ResultScreen.jsx';
import { useWalletMode } from '../hooks/useWalletMode.js';
import { useSignerInfo } from '../hooks/useSignerInfo.js';
import { AmountField } from '../components/AmountField.jsx';
import { useTickBalance } from '../hooks/useTickBalance.js';
import { useTokenInfo } from '../hooks/useTokenInfo.js';
import { compareDecimalStrings, formatWithThousands, groupDecodedAmounts, tokenAmountPrecisionError } from '../utils/amountFormat.js';
import {
    perUnitMax,
    dividendPreview,
    addDecimal,
    exceedsBalance,
} from '../utils/dividendPerUnit.js';
import { TokenField } from '../components/TokenField.jsx';
// NativeFeeToggle and FeesCard render inside the standard FeeSection.

import { submitFailureMessage } from '../utils/submitFailureMessage.js';
import { readFailureMessage } from '../utils/readFailureMessage.js';
import { useNativeFee } from '../hooks/useNativeFee.js';
import { TokenPicker } from './TokenPicker.jsx';
import { coinFromChainId } from '../components/BalanceList.jsx';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import {
    estimateNativeSendFee,
    estimateNativeSendFeeTiers,
    customFeeEstimate,
    displayRateToSettingsCustom,
} from '../../flows/feeEstimate.js';
import { customFeeReviewStop } from '../../flows/feeEstimate.js';
import { extractHolderRows } from '../utils/holderRows.js';
import { tickerReferenceError } from '../utils/tickerGrammar.js';
import { tickLookupVerdict } from '../utils/listTickItems.js';
import { isNativeCoinTick, nativeCoinTickMessage, unknownTickMessage } from '../utils/dividendTickChecks.js';
import styles from './IssueTokenForm.module.css';
import { preferredSourceId } from '../addressSelection.js';
import { pickDefaultChainId } from '../chainSelection.js';
import { MAX_MEMO_LENGTH, memoLengthError } from '../utils/memoLimit.js';
import { listMembers } from '../../flows/allowListSelfCheck.js';
import { useProtocolFeeQuote } from '../hooks/useProtocolFeeQuote.js';
import { normalizeProtocolFee } from '../../flows/protocolFeeRow.js';

const chainRegistry = registryLib.defaultRegistry();
const NO_ACKNOWLEDGMENTS = new Set();

const PROTOCOL_COIN_TICKER = {
    bitcoin: 'BTC',
    litecoin: 'LTC',
    dogecoin: 'DOGE',
};

/**
 * Dividend form (§40.8).
 *
 * Pays a dividend of DIVIDEND_TICK to every holder of TICK at the
 * snapshot block (per DIVIDEND.md: the action is processed at the
 * block it confirms in; source address is excluded from receiving).
 *
 * Once the user fills in the "of token" ticker, the form fetches the
 * holder list via `messaging.getHoldersForToken` and renders a cost
 * preview (holder count + total distribution). The holder read must be
 * complete before review because a partial set understates the payout.
 *
 * Spec §40.8 shows the form reachable from a Token detail page with
 * TICK pre-filled. Until the Token detail page ships, TICK is typed
 * manually; a future step can accept a `tick` prop for pre-fill.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {() => void} props.onBack
 */
export function DividendForm({ walletId, onBack, initialChainId, initialTick, initialFromAddress }) {
    const { messaging, shell } = useMessaging();
    const demoGuard = useDemoGuard(walletId, { onBack });
    const signerReady = useSignerReady(walletId);
    const variant = screenVariantFor(shell);

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    const [activeByChain, setActiveByChain] = useState(
        /** @type {Record<string, { id?: string, address?: string }> | null} */ (null),
    );
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));

    const [chainId, setChainId] = useState(/** @type {string | null} */ (initialChainId || null));
    const lockedToken = !!(initialChainId && initialTick);
    const [fromAddressId, setFromAddressId] = useState(
        /** @type {string | null} */ (null),
    );

    const [tick, setTick] = useState(initialTick || '');
    const [dividendTick, setDividendTick] = useState('');
    // PC-26: dividends carry no gated-key handoff; warn when the
    // distributed token has gated content.
    const gatedDividendNotice = useGatedTickNotice({ messaging, chainId, tick: dividendTick });
    const [amount, setAmount] = useState('');
    const [memo, setMemo] = useState('');
    const [password, setPassword] = useState('');
    const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
    const [tokenPickerOpen, setTokenPickerOpen] = useState(false);
    const [dividendPickerOpen, setDividendPickerOpen] = useState(false);
    // The standard sections' open state, held above every early
    // return (pickers, review). Only Dividend opens.
    const formSections = useFormSections({ from: false, dividend: true, memo: false, fee: false });
    // Counts Pay Dividend presses, so the section holding the error
    // reopens on every attempt even after the user closed it.
    const [reviewAttempt, setReviewAttempt] = useState(0);
    // Set by a Pay Dividend press (G22): each required field still empty
    // then shows red with its own message.
    const [attempted, setAttempted] = useState(false);

    const [stage, setStage] = useState(
        /** @type {'form' | 'review' | 'submitting' | 'done'} */ ('form'),
    );
    const [formError, setFormError] = useState(/** @type {string | null} */ (null));
    const formErrors = useFormErrors();
    // The amount field reports when the per-unit amount holds more decimals
    // than the dividend token allows, so the submit gate matches its error.
    const [amountPrecisionError, setAmountPrecisionError] = useState(/** @type {string | null} */ (null));
    const [submitError, setSubmitError] = useState(/** @type {string | null} */ (null));
    const [result, setResult] = useState(/** @type {any | null} */ (null));
    const passwordRef = useRef(/** @type {HTMLInputElement | null} */ (null));

    // Holders preview: fetched when the user's TICK input stabilizes,
    // display-only. { loading, rows, error }. Rows per explorer shape:
    // { address, amount, percent }.
    const [holders, setHolders] = useState(
        /** @type {{ loading: boolean, rows: any[] | null, error: string | null }} */
        ({ loading: false, rows: null, error: null }),
    );
    const [holderRetry, setHolderRetry] = useState(0);
    const [holderReviewPending, setHolderReviewPending] = useState(false);
    const holderReviewPendingRef = useRef(false);
    const holderSelectionRef = useRef('');
    holderSelectionRef.current = `${chainId || ''}\u0000${tick.trim()}`;

    // The active map and the settings read are best-effort: a host without
    // `getActiveAddresses` / `getSettings`, or one whose call fails, still
    // yields a usable form (newest-HD source, first-chain default). Settings
    // ride the same load so the last-used chain is known in the render that
    // first shows the form, never applied a beat later.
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
            .then(([byChain, active, settings]) => {
                if (cancelled) return;
                setAddressesByChain(byChain);
                setActiveByChain(active || {});
                const first = Object.keys(byChain)[0];
                if (!first) {
                    setLoadError(
                        t(
                            'screen.DividendForm.noAddresses',
                            undefined,
                            'No addresses on any network yet. Use Receive to generate one before paying dividends.',
                        ),
                    );
                    return;
                }
                // `byChain` is in address-creation order, so opening on its
                // first key opened Pay dividend on the wallet's OLDEST chain
                // forever. Open on the last-used chain instead, behind a
                // caller-seeded one (a token context) and ahead of the
                // first-key fallback, exactly as Send and Swap do.
                if (!lockedToken) {
                    setChainId((prev) => pickDefaultChainId(byChain, {
                        explicitChainId: prev,
                        settings,
                    }));
                }
            })
            .catch((err) => {
                if (!cancelled) setLoadError(userFacingMessage(err, t('composeMessage.loadFailed', undefined, "Failed to load addresses.")));
            });
        return () => { cancelled = true; };
    }, [walletId, messaging]);

    useEffect(() => {
        if (!chainId || !addressesByChain || !activeByChain) return;
        const all = addressesByChain[chainId] || [];
        if (initialFromAddress) {
            const match = all.find((a) => a.address === initialFromAddress);
            if (match) { setFromAddressId(match.id); return; }
        }
        // The same default as Send and every other spend-from-balance form:
        // the chain's active address, else the newest HD external. The
        // hand-rolled newest-index sort this replaces ignored the active
        // address entirely, so a wallet that had just generated a receive
        // address paid the dividend fee from an empty one. role='dispenser'
        // excluded: a delegated address vends rather than funds, and must
        // never be a default payer.
        const funding = all.filter((a) => a.role !== 'dispenser');
        setFromAddressId(preferredSourceId(funding, activeByChain[chainId]));
    }, [chainId, addressesByChain, activeByChain, initialFromAddress]);

    useEffect(() => {
        if (stage === 'review') {
            setTimeout(() => passwordRef.current?.focus(), 0);
        }
    }, [stage]);

    // Fetch holders whenever TICK settles. Debounced so fast typing
    // doesn't fire one query per keystroke; the 400ms window is long
    // enough to feel snappy without hammering the explorer.
    useEffect(() => {
        const trimmed = tick.trim();
        if (!chainId || !trimmed) {
            setHolders({ loading: false, rows: null, error: null });
            return;
        }
        // The previous token's holders must not feed the payout total, the
        // balance gate or Max while this token's holders load.
        setHolders({ loading: true, rows: null, error: null });
        let cancelled = false;
        const handle = setTimeout(() => {
            messaging.getHoldersForToken({ chainId, tick: trimmed, all: true })
                .then((resp) => {
                    if (cancelled) return;
                    setHolders({ loading: false, rows: completeHolderRows(resp), error: null });
                })
                .catch((err) => {
                    if (cancelled) return;
                    setHolders({
                        loading: false,
                        rows: null,
                        error: readFailureMessage(
                            err,
                            t('screen.DividendForm.loadHolders', undefined, 'load the holders'),
                        ),
                    });
                });
        }, 400);
        return () => { cancelled = true; clearTimeout(handle); };
    }, [tick, chainId, messaging, holderRetry]);

    const descriptor = chainId ? chainRegistry.get(chainId) : null;
    const fromAddress = useMemo(() => {
        if (!chainId || !fromAddressId || !addressesByChain) return null;
        return (addressesByChain[chainId] || []).find((a) => a.id === fromAddressId) || null;
    }, [chainId, fromAddressId, addressesByChain]);

    const chainsWithAddresses = addressesByChain ? Object.keys(addressesByChain) : [];
    const coinTicker = descriptor ? PROTOCOL_COIN_TICKER[descriptor.coin] : '';

    // Native-coin protocol fee (DIVIDEND is quotable); the
    // authoritative price check runs at submit via applyNativeFeePreflight.
    const nativeFee = useNativeFee(coinTicker, { messaging, chainId });

    // DIVIDEND pays holders of an XChain token: the chain's own coin has no
    // such holder set, so typing it (BTC/LTC/DOGE, or a testnet/regtest
    // explorer form like TDOGE) is refused here instead of at the
    // confirm-time dry run. A `^ID` reference never names the coin.
    const trimmedTick = tick.trim();
    const tickIsNativeCoin = useMemo(
        () => !trimmedTick.startsWith('^') && isNativeCoinTick(trimmedTick, { coinTicker, descriptor }),
        [trimmedTick, coinTicker, descriptor],
    );

    // TICK / DIVIDEND_TICK existence: the indexer refuses the whole action
    // when either names no XChain token on this chain (validateDividend:
    // "TICK (unknown)" / "DIVIDEND_TICK (unknown)"). Checked the same way
    // ListCreateForm checks a token-list member - debounced, `^ID`
    // references left unchecked (the indexer resolves those, not a name
    // lookup) - so the form says which ticker is wrong before the dry run's
    // one generic sentence. `verdict` stays null on a network failure so an
    // explorer hiccup shows the same non-blocking style as the holders
    // count above, rather than refusing every dividend.
    const [tickCheck, setTickCheck] = useState(
        /** @type {{ verdict: 'found' | 'missing' | null, error: string | null }} */
        ({ verdict: null, error: null }),
    );
    const [dividendTickCheck, setDividendTickCheck] = useState(
        /** @type {{ verdict: 'found' | 'missing' | null, error: string | null }} */
        ({ verdict: null, error: null }),
    );

    useEffect(() => {
        setTickCheck({ verdict: null, error: null });
        // A preset TICK arrived from a real token context (Token Detail's
        // pre-fill), never hand-typed, so the existence check stays off while
        // the field holds that preset; picking another token or network runs it.
        if (lockedToken && trimmedTick === initialTick && chainId === initialChainId) return undefined;
        if (!chainId || !trimmedTick || trimmedTick.startsWith('^') || tickIsNativeCoin) return undefined;
        if (typeof messaging?.getTokenInfo !== 'function') return undefined;
        let cancelled = false;
        const handle = setTimeout(() => {
            messaging.getTokenInfo({ chainId, tick: trimmedTick })
                .then((info) => {
                    if (cancelled) return;
                    setTickCheck({ verdict: tickLookupVerdict(info), error: null });
                })
                .catch((err) => {
                    if (cancelled) return;
                    setTickCheck({
                        verdict: null,
                        error: readFailureMessage(
                            err,
                            t('screen.DividendForm.verifyToken', undefined, 'verify this token'),
                        )
                            .replace(/^Couldn't verify this token\.\s*/, ''),
                    });
                });
        }, 400);
        return () => { cancelled = true; clearTimeout(handle); };
    }, [trimmedTick, chainId, messaging, tickIsNativeCoin, lockedToken, initialTick, initialChainId]);

    const trimmedDividendTick = dividendTick.trim();
    useEffect(() => {
        setDividendTickCheck({ verdict: null, error: null });
        if (!chainId || !trimmedDividendTick || trimmedDividendTick.startsWith('^')) return undefined;
        if (typeof messaging?.getTokenInfo !== 'function') return undefined;
        let cancelled = false;
        const handle = setTimeout(() => {
            messaging.getTokenInfo({ chainId, tick: trimmedDividendTick })
                .then((info) => {
                    if (cancelled) return;
                    setDividendTickCheck({ verdict: tickLookupVerdict(info), error: null });
                })
                .catch((err) => {
                    if (cancelled) return;
                    setDividendTickCheck({
                        verdict: null,
                        error: readFailureMessage(
                            err,
                            t('screen.DividendForm.verifyToken', undefined, 'verify this token'),
                        )
                            .replace(/^Couldn't verify this token\.\s*/, ''),
                    });
                });
        }, 400);
        return () => { cancelled = true; clearTimeout(handle); };
    }, [trimmedDividendTick, chainId, messaging]);

    const tickFieldError = tickIsNativeCoin
        ? nativeCoinTickMessage(
            coinTicker,
            t('screen.DividendForm.activeNetwork', undefined, 'the active network'),
        )
        : tickCheck.verdict === 'missing'
            ? unknownTickMessage(
                trimmedTick,
                t('screen.DividendForm.activeNetwork', undefined, 'the active network'),
            )
            : tickCheck.error
                ? t('screen.DividendForm.verifyTokenFailed', {
                    error: tickCheck.error,
                }, "Couldn't verify this token: {error}")
                : undefined;
    const dividendTickFieldError = dividendTickCheck.verdict === 'missing'
        ? unknownTickMessage(
            trimmedDividendTick,
            t('screen.DividendForm.activeNetwork', undefined, 'the active network'),
        )
        : dividendTickCheck.error
            ? t('screen.DividendForm.verifyTokenFailed', {
                error: dividendTickCheck.error,
            }, "Couldn't verify this token: {error}")
            : undefined;

    // Source balance of the dividend ticker, backing the per-unit
    // AmountField's "available" footer. It is NOT the Max: see
    // `maxPerUnit` below.
    const dividendBalance = useTickBalance({
        messaging,
        walletId,
        chainId,
        address: fromAddress?.address,
        tick: dividendTick,
    });

    // Divisibility of the DIVIDEND token, so the per-unit Max floors to a
    // rate the token can actually express (an indivisible dividend cannot
    // be paid at 9.998 per unit).
    const dividendInfo = useTokenInfo({
        chainId,
        tick: dividendTick.trim(),
        skip: !dividendTick.trim(),
    });

    // DIVIDEND applies the payment token's allow/block lists before it counts
    // recipients or charges its per-recipient fee. Read the currently resolved
    // members so the authoring preview applies the same gates.
    const [accessLists, setAccessLists] = useState(
        /** @type {{ allow: string[] | null, block: string[] | null }} */
        ({ allow: [], block: [] }),
    );
    useEffect(() => {
        const allowIndex = dividendInfo?.allowList;
        const blockIndex = dividendInfo?.blockList;
        setAccessLists({ allow: allowIndex ? null : [], block: blockIndex ? null : [] });
        if ((!allowIndex && !blockIndex) || typeof messaging.getListByActionIndex !== 'function') {
            return undefined;
        }
        let cancelled = false;
        const read = (actionIndex) => (actionIndex
            ? messaging.getListByActionIndex({ chainId, actionIndex }).then(listMembers).catch(() => null)
            : Promise.resolve([]));
        Promise.all([read(allowIndex), read(blockIndex)]).then(([allow, block]) => {
            if (!cancelled) setAccessLists({ allow, block });
        });
        return () => { cancelled = true; };
    }, [chainId, dividendInfo?.allowList, dividendInfo?.blockList, messaging]);

    // Network fee: Low / Normal / Fast / Custom via FeeSelector; feePerKb
    // prices the broadcast (mirrors DispenserForm / SwapForm).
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
    const feeEstimate = feePick.mode === 'custom'
        ? feeCustomEstimate
        : (feeTiers ? feeTiers[feePick.mode] : estimateNativeSendFee({ chainId, chainRegistry, speed: feePick.mode }));
    const feePerKb = (feeEstimate && feeEstimate.unit
        && Number.isFinite(feeEstimate.rateValue) && feeEstimate.rateValue > 0)
        ? displayRateToSettingsCustom(feeEstimate.unit, feeEstimate.rateValue)
        : null;

    const actionParams = useMemo(() => {
        /** @type {Record<string, string>} */
        const p = {
            VERSION: '0',
            TICK: tick.trim(),
            DIVIDEND_TICK: dividendTick.trim(),
            AMOUNT: String(amount).trim(),
        };
        if (memo.trim()) p.MEMO = memo.trim();
        return p;
    }, [tick, dividendTick, amount, memo]);

    // The venue's forced-rollback quote prices these exact wire fields and
    // applies the current holder set, rounding and access lists. It is display
    // only here; compose and submit continue to receive actionParams unchanged.
    const dividendQuoteReady = Boolean(actionParams.TICK && actionParams.DIVIDEND_TICK
        && Number(actionParams.AMOUNT) > 0);
    const { quote: protocolFeeQuote, pending: protocolFeePending } = useProtocolFeeQuote({
        messaging,
        chainId,
        source: fromAddress?.address,
        actionString: dividendQuoteReady ? dividendActionString(actionParams) : null,
    });

    const decoded = useMemo(() => {
        if (stage !== 'review' && stage !== 'submitting') return null;
        return groupDecodedAmounts(decoderLib.decodeAction({
            action: 'DIVIDEND',
            params: actionParams,
            chainId: chainId || undefined,
            chainRegistry,
        }));
    }, [stage, actionParams, chainId]);
    const legacyComposed = useMemo(() => {
        if (!decoded) return null;
        const quote = normalizeProtocolFee(protocolFeeQuote);
        return {
            action: 'DIVIDEND',
            chainId,
            decoded,
            quote: protocolFeeQuote,
            protocolFeeKnownFree: quote.known && quote.free,
        };
    }, [chainId, decoded, protocolFeeQuote]);

    // Holder-count preview excludes the source address per DIVIDEND.md
    // ("SOURCE address is excluded from receiving dividends"). When
    // `holders.rows` is null (unfetched / error), the preview just
    // shows the error / loading state.
    const preview = useMemo(() => {
        if (!holders.rows) return null;
        if (!Array.isArray(accessLists.allow) || !Array.isArray(accessLists.block)) return null;
        return dividendPreview({
            rows: holders.rows,
            sourceAddress: fromAddress?.address,
            amount: String(amount).trim(),
            divisibility: dividendInfo?.divisibility ?? 8,
            allowMembers: accessLists.allow,
            blockMembers: accessLists.block,
        });
    }, [holders.rows, fromAddress, amount, dividendInfo?.divisibility, accessLists]);
    const maxPreview = useMemo(() => {
        if (!holders.rows) return null;
        if (!Array.isArray(accessLists.allow) || !Array.isArray(accessLists.block)) return null;
        return dividendPreview({
            rows: holders.rows,
            sourceAddress: fromAddress?.address,
            amount: '',
            divisibility: dividendInfo?.divisibility ?? 8,
            allowMembers: accessLists.allow,
            blockMembers: accessLists.block,
        });
    }, [holders.rows, fromAddress, dividendInfo?.divisibility, accessLists]);

    const protocolFee = normalizeProtocolFee(protocolFeeQuote).amount;
    const protocolFeeTick = 'XCHAIN';
    const feeSharesPayoutBalance = !nativeFee.payFeeInNativeCoin
        && trimmedDividendTick === protocolFeeTick;
    const totalTokenCost = preview?.total != null
        ? addDecimal(preview.total, feeSharesPayoutBalance ? (protocolFee || '0') : '0')
        : null;
    const xchainBalance = useTickBalance({
        messaging,
        walletId,
        chainId,
        address: fromAddress?.address,
        tick: protocolFeeTick,
    });

    // Quote the fee at the unreserved ceiling. If that rate wakes up holders
    // whose smaller payout rounds to zero, the quote includes them and the
    // final ceiling reserves their fees as well.
    const unreservedMax = perUnitMax({
        balance: dividendBalance,
        eligibleUnits: maxPreview?.eligibleUnits,
        divisibility: dividendInfo?.divisibility ?? null,
    });
    const [maxFeeQuote, setMaxFeeQuote] = useState(/** @type {any} */ (null));
    useEffect(() => {
        setMaxFeeQuote(null);
        if (!feeSharesPayoutBalance || !unreservedMax || !chainId || !fromAddress?.address
            || !actionParams.TICK || !actionParams.DIVIDEND_TICK
            || typeof messaging.requoteNativeFee !== 'function') return undefined;
        let cancelled = false;
        const timer = setTimeout(() => {
            messaging.requoteNativeFee({
                chainId,
                source: fromAddress.address,
                actionString: dividendActionString({ ...actionParams, AMOUNT: unreservedMax }),
            })
                .then((quote) => { if (!cancelled) setMaxFeeQuote(quote || null); })
                .catch(() => { /* an unknown fee leaves Max unavailable */ });
        }, 400);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [feeSharesPayoutBalance, unreservedMax, chainId, fromAddress?.address, actionParams, messaging]);

    // (E2E D-86): AMOUNT is a RATE - dividend tokens per one unit
    // of the holder-of token - so the whole balance is the wrong
    // dimension for it. Max used to fill the balance, and the form's own
    // summary then quoted a distribution 500x what the address held, with
    // submit still live. The payable ceiling is balance / eligible units,
    // and the eligible set is already resolved one line above for the
    // preview. Same family as D-23 (contract Withdraw sized off the
    // wallet) and (Mint sized off holdings, not headroom).
    const maxFee = normalizeProtocolFee(maxFeeQuote);
    const payoutBalanceAfterFee = feeSharesPayoutBalance
        ? (maxFee.known
            ? addDecimal(dividendBalance, `-${maxFee.amount || '0'}`)
            : null)
        : dividendBalance;
    const maxPerUnit = useMemo(
        () => perUnitMax({
            balance: payoutBalanceAfterFee,
            eligibleUnits: maxPreview?.eligibleUnits,
            divisibility: dividendInfo?.divisibility ?? null,
        }),
        [payoutBalanceAfterFee, maxPreview?.eligibleUnits, dividendInfo],
    );
    const maxPayable = maxPerUnit !== null && Number(maxPerUnit) > 0;
    const payoutShort = totalTokenCost != null
        && exceedsBalance(totalTokenCost, dividendBalance);
    const feeShort = !nativeFee.payFeeInNativeCoin && !feeSharesPayoutBalance
        && protocolFee != null && exceedsBalance(protocolFee, xchainBalance);
    const balanceError = payoutShort
        ? insufficientDividendBalanceMessage({
            balance: dividendBalance,
            payout: preview?.total,
            fee: feeSharesPayoutBalance ? protocolFee : null,
            tick: trimmedDividendTick,
            maxPerUnit,
        })
        : feeShort
            ? t('screen.DividendForm.protocolFeeBalance', {
                fee: formatWithThousands(protocolFee),
                balance: formatWithThousands(xchainBalance),
            }, 'The protocol fee is {fee} XCHAIN, but this address holds {balance} XCHAIN.')
            : null;
    const nativeProtocolFee = protocolFeeQuote?.requiredFeeNative != null
        ? String(protocolFeeQuote.requiredFeeNative) : null;
    const protocolFeeText = nativeFee.payFeeInNativeCoin
        ? (nativeProtocolFee ? t('hardwareConnect.accounts.amount', {
            amount: formatWithThousands(nativeProtocolFee),
            ticker: coinTicker,
        }, '{amount} {ticker}') : null)
        : (protocolFee ? t('hardwareConnect.accounts.amount', {
            amount: formatWithThousands(protocolFee),
            ticker: 'XCHAIN',
        }, '{amount} {ticker}') : null);
    const totalCostText = preview?.total != null && trimmedDividendTick
        ? feeSharesPayoutBalance && protocolFee
            ? t('screen.DividendForm.approximateAmount', {
                amount: formatWithThousands(totalTokenCost),
                tick: trimmedDividendTick,
            }, '~{amount} {tick}')
            : protocolFeeText
                ? t('screen.DividendForm.payoutPlusProtocolFee', {
                    payout: formatWithThousands(preview.total),
                    tick: trimmedDividendTick,
                    fee: protocolFeeText,
                }, '~{payout} {tick} + {fee} protocol fee')
                : t('screen.DividendForm.approximateAmount', {
                    amount: formatWithThousands(preview.total),
                    tick: trimmedDividendTick,
                }, '~{amount} {tick}')
        : null;

    async function handleReview(event) {
        event.preventDefault();
        setReviewAttempt((n) => n + 1);
        setAttempted(true);
        // G22: an empty required field is marked on the field itself and
        // takes the cursor; nothing else is checked until it is filled.
        const missing = {
            'dividend-holder-token': !tick.trim()
                ? t('screen.DividendForm.pickHolderToken', undefined, 'Pick the holder token.') : null,
            'dividend-token': !dividendTick.trim()
                ? t('screen.DividendForm.pickDividendToken', undefined, 'Pick the dividend token.') : null,
            'dividend-amount': !String(amount).trim()
                ? t('screen.DividendForm.enterPerUnitAmount', undefined, 'Enter the per-unit amount.')
                : amountPrecisionError,
        };
        const firstMissing = Object.keys(missing).find((id) => missing[id]) || null;
        if (!formErrors.validate(missing)) {
            setFormError(null);
            setTimeout(() => document.getElementById(firstMissing)?.focus(), 0);
            return;
        }
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStop) { setFormError(null); formErrors.fail(feeStop.formError, 'form:fee'); return; }
        if (!chainId || !fromAddress) {
            setFormError(null);
            formErrors.fail(t(
                'screen.CreateOrderForm.sourceAddressRequired',
                undefined,
                'Pick a source address first.',
            ), 'form:from');
            return;
        }
        if (!tick.trim()) {
            setFormError(t(
                'screen.DividendForm.holderTokenRequired',
                undefined,
                'Holder-of token is required.',
            ));
            return;
        }
        const tickError = tickerReferenceError(tick, {
            noun: t('screen.DividendForm.holderTicker', undefined, 'Holder-of ticker'),
            allowRef: true,
        });
        if (tickError) {
            setFormError(tickError);
            return;
        }
        if (tickIsNativeCoin) {
            formErrors.validate({
                'dividend-holder-token': nativeCoinTickMessage(
                    coinTicker,
                    t('screen.DividendForm.activeNetwork', undefined, 'the active network'),
                ),
            });
            return;
        }
        if (tickCheck.verdict === 'missing') {
            formErrors.validate({
                'dividend-holder-token': unknownTickMessage(
                    trimmedTick,
                    t('screen.DividendForm.activeNetwork', undefined, 'the active network'),
                ),
            });
            return;
        }
        if (!dividendTick.trim()) {
            setFormError(t(
                'screen.DividendForm.dividendTickerRequired',
                undefined,
                'Dividend ticker is required.',
            ));
            return;
        }
        const dividendTickError = tickerReferenceError(dividendTick, {
            noun: t('screen.DividendForm.dividendTicker', undefined, 'Dividend ticker'),
            allowRef: true,
        });
        if (dividendTickError) {
            setFormError(dividendTickError);
            return;
        }
        if (dividendTickCheck.verdict === 'missing') {
            formErrors.validate({
                'dividend-token': unknownTickMessage(
                    trimmedDividendTick,
                    t('screen.DividendForm.activeNetwork', undefined, 'the active network'),
                ),
            });
            return;
        }
        const amt = String(amount).trim();
        if (!amt) {
            setFormError(t(
                'screen.DividendForm.perUnitAmountRequired',
                undefined,
                'Per-unit amount is required.',
            ));
            return;
        }
        const amountComparison = compareDecimalStrings(amt, '0');
        if (amountComparison !== 1) {
            formErrors.validate({ 'dividend-amount': amountComparison === null
                ? t(
                    'screen.DividendForm.perUnitPositiveDecimal',
                    undefined,
                    'Per-unit amount must be a positive decimal number.',
                )
                : t(
                    'screen.DividendForm.perUnitGreaterThanZero',
                    undefined,
                    'Per-unit amount must be greater than zero.',
                ) });
            return;
        }
        // Keep each payout within the dividend token's on-chain decimal scale.
        const precisionError = tokenAmountPrecisionError(amt, {
            divisibility: dividendInfo?.divisibility,
            tick: dividendTick,
            noun: t('screen.DividendForm.perUnitAmount', undefined, 'Per-unit amount'),
        });
        if (precisionError) {
            formErrors.validate({ 'dividend-amount': precisionError });
            return;
        }
        // Stop a payout the balance cannot cover here, not three screens
        // later. This check runs when both projected total and balance are
        // known; holder completeness is gated separately below.
        if (balanceError) {
            formErrors.validate({ 'dividend-amount': balanceError });
            return;
        }
        if (memo && /[|;]/.test(memo)) {
            setFormError(t(
                'screen.AirdropForm.memoInvalid',
                undefined,
                "Memo can't contain | or ; characters.",
            ));
            return;
        }
        const memoError = memoLengthError(memo.trim());
        if (memoError) { setFormError(memoError); return; }
        if (!holders.rows || !preview) {
            formErrors.fail(holders.error || t(
                'screen.DividendForm.waitForHolders',
                undefined,
                'Wait for the wallet to finish loading the holder list.',
            ));
            return;
        }
        if (holderReviewPendingRef.current) return;

        // Refresh at the review boundary so a holder change cannot leave the
        // displayed payout behind the set used by the network. A changed set
        // returns to the form for an explicit review of the new total.
        const selectionKey = `${chainId}\u0000${tick.trim()}`;
        holderReviewPendingRef.current = true;
        setHolderReviewPending(true);
        try {
            const resp = await messaging.getHoldersForToken({ chainId, tick: tick.trim(), all: true });
            const freshRows = completeHolderRows(resp);
            if (holderSelectionRef.current !== selectionKey) return;
            if (holderRowsKey(freshRows) !== holderRowsKey(holders.rows)) {
                setHolders({ loading: false, rows: freshRows, error: null });
                setFormError(t('send.dividend.holdersChanged'));
                return;
            }
            setFormError(null);
            if (singleEncode) { openConfirmScreen(); return; }
            setStage('review');
        } catch (err) {
            if (holderSelectionRef.current !== selectionKey) return;
            const error = readFailureMessage(
                err,
                t('screen.DividendForm.loadHolders', undefined, 'load the holders'),
            );
            setHolders({ loading: false, rows: null, error });
            setFormError(error);
        } finally {
            holderReviewPendingRef.current = false;
            setHolderReviewPending(false);
        }
    }

    const isHwSource = isDeviceAddressSource(fromAddress?.source);
    const hwSignerInfo = useSignerInfo({
        walletId,
        signerId: isHwSource ? fromAddress?.signerId : null,
    });
    const [hwStatus, setHwStatus] = useState('idle');
    const onHwStatusChange = useCallback(({ status }) => setHwStatus(status), []);

    const { isWatcherMode } = useWalletMode();

    // (§5.6 slice 2): the software path composes ONE PSBT
    // host-side and confirms it on the shared confirm page, hardware
    // included. Watcher mode still branches: it encodes, it
    // never signs.
    const actionConfirm = useActionConfirmFlow({ messaging, walletId });
    const singleEncode = !isWatcherMode;
    // The confirm page's password field writes `password` state; the approve
    // callback reads the ref so it sees the latest keystrokes.
    const passwordValueRef = useRef('');
    passwordValueRef.current = password;
    // Hardware signs the SAME prebuilt PSBT through the same host
    // flow, with the device standing in for the password.
    const submitConfirmed = useConfirmSubmit({
        messaging,
        isHw: isHwSource,
        signerId: fromAddress?.signerId,
        passwordRef: passwordValueRef,
        software: 'dividendAction',
        hardware: 'dividendActionHw',
    });

    // Compose + tamper-check + pre-flight all run HOST-side; Approve signs the
    // byte-identical prebuilt PSBT. Reject is a calm no-op back to the form.
    async function openConfirmScreen() {
        const from = {
            address: fromAddress.address,
            publicKey: fromAddress.publicKey,
            derivationPath: fromAddress.derivationPath,
            addressId: fromAddress.id,
            source: fromAddress.source,
            signerId: fromAddress.signerId,
        };
        setSubmitError(null);
        try {
            const res = await actionConfirm.run({
                chainId,
                from,
                actionData: { action: 'DIVIDEND', params: actionParams },
                // PC-51: the opt-in must reach COMPOSE so the FEE_DESTINATION
                // output sits inside the PSBT the user approves.
                encoderOpts: {
                    payFeeInNativeCoin: nativeFee.flag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                },
                onApprove: (prebuiltPsbt) => submitConfirmed({
                    walletId,
                    chainId,
                    from,
                    params: actionParams,
                    payFeeInNativeCoin: nativeFee.flag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                    prebuiltPsbt,
                }),
            });
            setResult(res);
            setPassword('');
            setStage('done');
        } catch (err) {
            if (isUserRejection(err)) return;
            setFormError(nativeFeeAwareMessage(err) || t(
                'screen.DividendForm.dividendFailed',
                undefined,
                'Dividend failed.',
            ));
        }
    }

    // A native-fee refusal arrives as NativeFeeForfeitError, whose own message is wire
    // wording ("native-coin fee pre-flight failed (dust): ..."). nativeFeeErrorMessage turns
    // it into the sentence that says what to do about it, and knows the advice differs
    // where there is no XCHAIN lane to fall back to.
    function nativeFeeAwareMessage(err) {
        return submitFailureMessage(err, {
            chainId,
            coinTicker,
            mandatory: nativeFee.mandatory,
            fallback: err?.message,
        });
    }

    async function handleSubmit(event) {
        event.preventDefault();
        if (stage === 'submitting') return;
        if (!isWatcherMode && !isHwSource && (!signerReady && password.length === 0)) return;
        if (!isWatcherMode && isHwSource && hwStatus !== 'available') return;
        setStage('submitting');
        setSubmitError(null);
        try {
            const base = {
                walletId,
                chainId,
                from: {
                    address: fromAddress.address,
                    publicKey: fromAddress.publicKey,
                    derivationPath: fromAddress.derivationPath,
                    addressId: fromAddress.id,
                    source: fromAddress.source,
                    signerId: fromAddress.signerId,
                },
                params: actionParams,
                payFeeInNativeCoin: nativeFee.flag,
                ...(feePerKb != null ? { feePerKb } : {}),
            };
            let res;
            if (isWatcherMode) {
                res = await messaging.buildActionPsbtRequest({
                    chainId,
                    from: base.from,
                    actionData: { action: 'DIVIDEND', params: actionParams },
                    encoderOpts: {
                        payFeeInNativeCoin: nativeFee.flag,
                        ...(feePerKb != null ? { feePerKb } : {}),
                    },
                });
            } else if (isHwSource) {
                res = await messaging.dividendActionHw({ ...base, signerId: fromAddress.signerId });
            } else {
                res = await messaging.dividendAction({ ...base, password });
            }
            setResult(res);
            setPassword('');
            setStage('done');
        } catch (err) {
            const isBadPassword = err?.name === 'InvalidPasswordError';
            setSubmitError(
                isBadPassword
                    ? t('composeMessage.incorrectPassword', undefined, "Incorrect password.")
                    : submitFailureMessage(err, {
                        chainId,
                        coinTicker: coinTicker,
                        mandatory: nativeFee.mandatory,
                        fallback: err?.message || t(
                            'screen.DividendForm.dividendFailed',
                            undefined,
                            'Dividend failed.',
                        ),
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
                    ? t('screen.DividendForm.reviewDividend', undefined, 'Review Dividend')
                    : t('components.confirmSummary.verbPayDividend', undefined, "Pay Dividend")}
        />
    );
    const wrap = (children) => (
        <Screen variant={variant} header={header} restoreScroll={!(stage === 'review' || stage === 'submitting')}>
            {children}
        </Screen>
    );

    // The load error, the loading line and every result lay out through
    // FormPage like the form itself, so no state draws straight into Screen.
    // None of them submits anything, so each is the div form of the template.
    if (loadError) {
        return wrap(
            <FormPage as="div" label={t('screen.DividendForm.payDividend', undefined, 'Pay dividend')}>
                <StatusMessage variant="error">{loadError}</StatusMessage>
            </FormPage>,
        );
    }
    if (!addressesByChain || !chainId) {
        return wrap(
            <FormPage as="div" label={t('screen.DividendForm.payDividend', undefined, 'Pay dividend')}>
                <p className={styles.hint}>{t('common.loading', undefined, "Loading…")}</p>
            </FormPage>,
        );
    }

    if (stage === 'done') {
        const txid = result?.txid || result?.broadcast?.txid;
        if (result?.psbtHex && !txid) {
            return wrap(
                <FormPage
                    as="div"
                    label={t(
                        'screen.DividendForm.unsignedDividendTransaction',
                        undefined,
                        'Unsigned dividend transaction',
                    )}
                >
                    <ResultScreen
                        state="unsigned"
                        result={result}
                        onBuildAnother={handleBuildAnother}
                        onDone={onBack}
                    />
                </FormPage>,
            );
        }
        // This is the form the campaign proved it on. A queued result
        // means signed and NOT broadcast; "Dividend sent" told a user whose
        // node was briefly unreachable that their holders had been paid.
        if (result?.queued) {
            return wrap(
                <FormPage
                    as="div"
                    label={t(
                        'screen.DividendForm.queuedDividendTransaction',
                        undefined,
                        'Queued dividend transaction',
                    )}
                >
                    <ResultScreen
                        state="signed-not-broadcast"
                        onDone={onBack}
                        what={t('screen.DividendForm.dividendLower', undefined, 'dividend')}
                        unsaved={result.unsaved}
                    />
                </FormPage>,
            );
        }
        return wrap(
            <FormPage
                as="div"
                label={t('screen.DividendForm.dividendResult', undefined, 'Dividend result')}
                actions={(
                    <Button variant="success" icon={<Icon.CheckIcon />} onClick={onBack}>
                        {t('common.done', undefined, "Done")}
                    </Button>
                )}
            >
                <h2 className={styles.successTitle}>
                    {t('screen.DividendForm.dividendSent', undefined, 'Dividend sent')}
                </h2>
                {txid ? (
                    <>
                        <p className={styles.successLabel}>{t('send.txid', undefined, "Transaction ID")}</p>
                        <code className={styles.txid}>{txid}</code>
                    </>
                ) : (
                    <p className={styles.hint}>{t('issue.broadcastComplete', undefined, "Broadcast complete.")}</p>
                )}
            </FormPage>,
        );
    }

    if (stage === 'review' || stage === 'submitting') {
        const payTick = String(actionParams.DIVIDEND_TICK || '').toUpperCase();
        const holderTick = String(actionParams.TICK || '').toUpperCase();
        return (
            <ConfirmActionModal
                phase={stage === 'submitting' ? 'signing' : 'ready'}
                composed={legacyComposed}
                report={null}
                reportLoading={false}
                acknowledged={NO_ACKNOWLEDGMENTS}
                onAcknowledge={() => {}}
                canApprove={stage === 'review'}
                onApprove={() => handleSubmit({ preventDefault() {} })}
                onReject={() => { setSubmitError(null); setStage('form'); }}
                decoded={decoded}
                chainLabel={descriptor?.displayName || chainId}
                screenVariant={variant}
                error={submitError}
                sourceAddress={fromAddress?.address}
                nativeTicker={coinTicker}
                credentials={<p className={styles.hint}>{t('common.watcherBuildsUnsigned')}</p>}
                credentialsReady
                summary={{
                    verb: t('components.confirmSummary.verbPayDividend', undefined, 'Pay Dividend'),
                    ...(payTick ? { ticker: payTick } : {}),
                    ...(payTick && preview?.total != null ? { amount: String(preview.total) } : {}),
                    ...(holderTick ? { target: t('components.confirmSummary.holdersTarget', { tick: holderTick }) } : {}),
                    direction: 'out',
                    chainId,
                    address: fromAddress?.address,
                    facts: preview ? [{
                        label: t('screen.DividendForm.eligibleHolders', undefined, 'Eligible holders'),
                        value: t('screen.DividendForm.eligibleHolderCount', {
                            count: formatWithThousands(preview.eligibleCount),
                            sourceExcluded: preview.sourceExcluded
                                ? t('screen.DividendForm.sourceExcluded', undefined, ' (source excluded)')
                                : '',
                        }, '{count}{sourceExcluded}'),
                    }] : [],
                    ...(!nativeFee.payFeeInNativeCoin && protocolFee
                        ? { protocolFee: { amount: String(protocolFee), ticker: protocolFeeTick } }
                        : {}),
                }}
                networkFee={feeEstimate?.coinAmount ? {
                    amount: String(feeEstimate.coinAmount), ticker: coinTicker, estimate: true,
                } : null}
            />
        );
    }

    // confirm page, rendered in place of the form (the overlay modal
    // didn't fit small/mobile viewports); form state stays intact behind it.
    if (actionConfirm.open) {
        // The payout leaves in the dividend token, to the holders of the
        // other; its total shows when the holder preview knows it.
        const payTick = String(actionParams.DIVIDEND_TICK || '').toUpperCase();
        const holderTick = String(actionParams.TICK || '').toUpperCase();
        const dividendSummary = {
            verb: t('components.confirmSummary.verbPayDividend', undefined, 'Pay Dividend'),
            ...(payTick ? { ticker: payTick } : {}),
            ...(payTick && preview?.total != null ? { amount: String(preview.total) } : {}),
            ...(holderTick ? { target: t('components.confirmSummary.holdersTarget', { tick: holderTick }) } : {}),
            direction: 'out',
            chainId,
            address: fromAddress?.address,
            // The XCHAIN lane's quoted protocol fee, so the confirm Total
            // counts it when the pre-flight report carries no figure; a
            // native-coin fee is a composed output the screen reads itself.
            ...(!nativeFee.payFeeInNativeCoin && protocolFee
                ? { protocolFee: { amount: String(protocolFee), ticker: protocolFeeTick } }
                : {}),
        };
        return (
            <ActionConfirmScreen
                confirmAction={actionConfirm.confirmAction}
                summary={dividendSummary}
                screenVariant={variant}
                chainLabel={descriptor ? <ChainBadge descriptor={descriptor} size="sm" /> : null}
                feeEstimate={feeEstimate}
                feeText={feeEstimate?.coinAmount
                    ? t('send.networkFeeValue', {
                        amount: feeEstimate.coinAmount,
                        ticker: coinTicker,
                    }, 'Network fee: {amount} {ticker}').trim()
                    : undefined}
                totalText={totalCostText ? t('send.totalTokenCostValue', { amount: totalCostText }) : undefined}
                signerReady={signerReady}
                password={password}
                onPasswordChange={setPassword}
                hintClassName={styles.hint}
                // Hardware swaps the password field for the device block
                // and gates Approve on the device being available (§5.1).
                hwSource={isHwSource ? fromAddress : null}
                hwStatus={hwStatus}
                onHwStatusChange={onHwStatusChange}
                hwSignerInfo={hwSignerInfo}
                chainId={chainId}
                getSignerStatus={messaging.getSignerStatus}
            />
        );
    }

    if (sourcePickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('send.fromAddress', undefined, "From Address")}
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

    if (tokenPickerOpen) {
        return (
            <TokenPicker
                purpose="receive"
                walletId={walletId}
                from={{ chainId, address: fromAddress?.address }}
                // Holders are counted from the token ledger, which never holds the network coin.
                kindFilter="tokens"
                kindLocked
                title={t('airdrop.picker.selectToken', undefined, "Select Token")}
                networkFilter={coinFromChainId(chainId)}
                onSelect={(sel) => {
                    setTick(String(sel.tick || ''));
                    setTokenPickerOpen(false);
                }}
                onBack={() => setTokenPickerOpen(false)}
            />
        );
    }

    if (dividendPickerOpen) {
        return (
            <TokenPicker
                purpose="send"
                walletId={walletId}
                from={{ chainId, address: fromAddress?.address }}
                // DIVIDEND_TICK must be a known token, so a dividend is never paid in the network coin.
                kindFilter="tokens"
                kindLocked
                title={t(
                    'screen.DividendForm.selectDividendToken',
                    undefined,
                    'Select Dividend Token',
                )}
                networkFilter={coinFromChainId(chainId)}
                onSelect={(sel) => {
                    setDividendTick(String(sel.tick || ''));
                    setDividendPickerOpen(false);
                }}
                onBack={() => setDividendPickerOpen(false)}
            />
        );
    }

    // Which standard section the current error belongs to, and the
    // closed sections' one-line summaries.
    const errorSection = (() => {
        if (!formError) return null;
        if (/source address/i.test(formError)) return 'from';
        // A custom fee refusal (the review's fee stop) belongs to Network fee.
        const feeStopNow = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStopNow && feeStopNow.formError === formError) return 'fee';
        if (/memo/i.test(formError)) return 'memo';
        return 'dividend';
    })();
    // G22 marks: shown once Pay Dividend was pressed, cleared as soon as filled.
    const holderTokenMark = attempted && !tick.trim() ? t(
        'screen.DividendForm.holderTokenRequired',
        undefined,
        'Holder-of token is required.',
    ) : undefined;
    const dividendTokenMark = attempted && !dividendTick.trim() ? t(
        'screen.DividendForm.dividendTokenRequired',
        undefined,
        'Dividend token is required.',
    ) : undefined;
    const amountMark = attempted && !String(amount).trim() ? t(
        'screen.DividendForm.perUnitAmountRequired',
        undefined,
        'Per-unit amount is required.',
    ) : undefined;
    const sectionErrorKey = (id) => (
        errorSection === id || (id === 'dividend' && (holderTokenMark || dividendTokenMark || amountMark))
            ? reviewAttempt + 1 : 0
    );
    const dividendSummary = joinSummary(
        amount && dividendTick.trim()
            ? t('screen.DividendForm.amountPerUnit', {
                amount: formatWithThousands(amount),
                tick: dividendTick.trim().toUpperCase(),
            }, '{amount} {tick} per unit')
            : (dividendTick.trim() ? dividendTick.trim().toUpperCase() : null),
        tick.trim() ? t('screen.DividendForm.toHolders', {
            tick: tick.trim().toUpperCase(),
        }, 'to {tick} holders') : null,
    ) || null;
    // No source to default to: no funding address on the network (the default
    // skips dispenser-delegated ones) and none picked by hand.
    const sourceMissing = Boolean(addressesByChain) && !fromAddress
        && (addressesByChain[chainId] || []).filter((a) => a.role !== 'dispenser').length === 0;
    return wrap(
        <FormFrame
            demoGuard={demoGuard}
            label={t('screen.DividendForm.payDividend', undefined, 'Pay dividend')}
            onSubmit={handleReview}
            errors={formErrors}
            // G120: the balance refusal shows when Review is pressed (the
            // submit sets formError), never live, so flipping the pay-in-coin
            // switch, which moves the fee off the XCHAIN balance, shows or
            // hides no notice.
            status={formError ? (
                <StatusMessage variant="error">{formError}</StatusMessage>
            ) : null}
            action={(
                <FormAction
                    icon={<Icon.CoinsIcon />}
                    loading={actionConfirm.composing || holderReviewPending}
                    // Invalid values answer the tap through the form summary.
                >
                    {t('components.confirmSummary.verbPayDividend', undefined, "Pay Dividend")}
                </FormAction>
            )}
            from={(
                // Network and From live in the closed From section.
                // Both token pickers list only this network's tokens, so
                // Network stays selectable (it is never locked by a token).
                <FromSection
                    {...formSections.bind('from')}
                    revealKey={sectionErrorKey('from')}
                    chainId={chainId}
                    chainIds={chainsWithAddresses.length ? chainsWithAddresses : (chainId ? [chainId] : [])}
                    chainRegistry={chainRegistry}
                    onNetworkChange={setChainId}
                    networkHelp={t(
                        'screen.DividendForm.networkHelp',
                        undefined,
                        'The chain the dividend is recorded on. The holder token, dividend token, From address, and fees are on this network.',
                    )}
                    address={fromAddress?.address || null}
                    onOpenPicker={() => setSourcePickerOpen(true)}
                    pickerLabel={t(
                        'send.source.choose',
                        undefined,
                        'Choose source address',
                    )}
                    addressHelp={t(
                        'screen.DividendForm.sourceAddressHelp',
                        undefined,
                        'The address that pays the dividend. It must hold the dividend token and pays the network fee.',
                    )}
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
                    fees={{
                        quote: protocolFeeQuote,
                        pending: protocolFeePending,
                        nativeFeeProps: { ...nativeFee.toggleProps, coinTicker, fee: protocolFeeQuote },
                    }}
                />
            )}
        >
            <FormSection
                id="dividend"
                title={t('routes.manageToken.dividend', undefined, "Dividend")}
                icon={Icon.CoinsIcon}
                {...formSections.bind('dividend')}
                revealKey={sectionErrorKey('dividend')}
                summary={dividendSummary}
            >
            {/* Always the standard Token fields, even when the token
                arrives already chosen; the preset token simply fills the
                Holder-of token field. */}
            {(
                <TokenField
                    id="dividend-holder-token"
                    label={t('screen.DividendForm.holderToken', undefined, 'Holder-of token')}
                    help={t(
                        'screen.DividendForm.holderTokenHelp',
                        undefined,
                        'The token whose holders receive this dividend. Each holder is paid according to their balance.',
                    )}
                    value={tick && chainId ? { chainId, tick } : null}
                    onOpenPicker={() => setTokenPickerOpen(true)}
                    error={tickFieldError || holderTokenMark}
                />
            )}
            <TokenField
                id="dividend-token"
                label={t('screen.DividendForm.dividendToken', undefined, 'Dividend token')}
                help={t(
                    'screen.DividendForm.dividendTokenHelp',
                    undefined,
                    'The token distributed to holders. Your From address must have enough to fund the dividend.',
                )}
                value={dividendTick && chainId ? { chainId, tick: dividendTick } : null}
                onOpenPicker={() => setDividendPickerOpen(true)}
                error={dividendTickFieldError || dividendTokenMark}
            />
            <AmountField
                id="dividend-amount"
                error={amountMark}
                label={t('screen.DividendForm.perUnitAmount', undefined, 'Per-unit amount')}
                help={t(
                    'screen.DividendForm.perUnitAmountHelp',
                    undefined,
                    'Amount of dividend ticker per 1 unit of holder-of token.',
                )}
                amount={amount}
                tick={dividendTick}
                divisibility={dividendTick.trim() ? dividendInfo?.divisibility : undefined}
                onValidationError={setAmountPrecisionError}
                onAmountFieldChange={(rawValue) => {
                    const stripped = String(rawValue).replace(/,/g, '');
                    if (stripped !== '' && !/^\d*\.?\d*$/.test(stripped)) return;
                    setAmount(stripped);
                }}
                onMax={maxPayable ? () => setAmount(maxPerUnit) : undefined}
                maxDisabled={!maxPayable}
                balanceText={dividendBalance != null && dividendTick.trim()
                    ? t('screen.DividendForm.balanceAvailable', {
                        balance: formatWithThousands(dividendBalance),
                        tick: dividendTick.trim(),
                        max: maxPayable ? t('screen.DividendForm.upToPerUnit', {
                            amount: formatWithThousands(maxPerUnit),
                        }, ' · up to {amount} per unit') : '',
                    }, '{balance} {tick} available{max}')
                    : null}
            />
            {/* Memo lives in its own optional section below. */}
            {gatedDividendNotice.gated ? (
                <FormNotice variant="warning" role="alert">
                    {gatedTickWarningCopy(
                        dividendTick,
                        t('screen.DividendForm.dividendRecipients', undefined, 'dividend recipients'),
                    )}
                </FormNotice>
            ) : null}

            {tick.trim() ? (
                <>
                    <p className={styles.hint}>
                        {holders.loading ? t('screen.DividendForm.countingHolders', undefined, 'Counting holders…')
                            : holders.error ? holders.error
                                : holders.rows ? (preview?.eligibleCount ?? 0) === 1
                                    ? t('screen.DividendForm.eligibleHolderSingular', undefined, '1 eligible holder')
                                    : t('screen.DividendForm.eligibleHolderSummary', {
                                        count: preview?.eligibleCount ?? 0,
                                    }, '{count} eligible holders')
                                    : ''}
                        {preview?.total
                            ? t('screen.DividendForm.totalDistribution', {
                                total: formatWithThousands(preview.total),
                                tick: dividendTick.trim() || t(
                                    'screen.DispenserDetail.tokens',
                                    undefined,
                                    'tokens',
                                ),
                            }, ' · total distribution ~{total} {tick}')
                            : ''}
                    </p>
                    {holders.error ? (
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setHolderRetry((attempt) => attempt + 1)}
                        >
                            {t('send.dividend.retryHolders')}
                        </Button>
                    ) : null}
                </>
            ) : null}

            {totalCostText ? (
                <p className={styles.hint} data-testid="dividend-cost-preview">
                    {t('screen.DividendForm.totalTokenCost', {
                        cost: totalCostText,
                    }, 'Total token cost {cost}')}
                    {feeSharesPayoutBalance && protocolFeeText
                        ? t('screen.DividendForm.includesProtocolFee', {
                            fee: protocolFeeText,
                        }, ' · includes {fee} protocol fee') : ''}
                </p>
            ) : null}
            </FormSection>

            {/* Memo holds only the memo: the section title names the field
                and carries its count. */}
            <MemoSection
                {...formSections.bind('memo')}
                revealKey={sectionErrorKey('memo')}
                aria-required="false"
                maxLength={MAX_MEMO_LENGTH}
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
            />
            {/* The FeesCard (network fee selector, protocol fee and the
                pay-in-native switch) opens from the one Network fee section. */}
        </FormFrame>,
    );
}

// The explorer's holder envelope is normalized in one place now
// (utils/holderRows.js), after ManageToken shipped without an equivalent
// and reported zero holders for every token - D-76.
const extractRows = extractHolderRows;

function completeHolderRows(resp) {
    const hasRows = Array.isArray(resp)
        || Array.isArray(resp?.data)
        || Array.isArray(resp?.rows)
        || Array.isArray(resp?.holders);
    if (!hasRows) throw new Error(t('send.dividend.holdersIncomplete'));
    const rows = extractRows(resp);
    // A page overlap repeats a holder; counted twice it overstates the payout,
    // and dropped it leaves the list one short of its total, so either way the
    // snapshot is incomplete.
    const addresses = new Set(rows.map((row) => String(row?.address ?? '')));
    if (addresses.size !== rows.length) throw new Error(t('send.dividend.holdersIncomplete'));
    if (!Array.isArray(resp) && resp.total !== undefined) {
        const rawTotal = String(resp.total).trim();
        if (!/^\d+$/.test(rawTotal) || BigInt(rawTotal) !== BigInt(rows.length)) {
            throw new Error(t('send.dividend.holdersIncomplete'));
        }
    }
    return rows;
}

function holderRowsKey(rows) {
    return rows
        .map((row) => JSON.stringify([String(row?.address ?? ''), String(row?.amount ?? '')]))
        .sort()
        .join('\n');
}

function dividendActionString(params) {
    const parts = [
        'DIVIDEND',
        String(params.VERSION ?? ''),
        String(params.TICK ?? ''),
        String(params.DIVIDEND_TICK ?? ''),
        String(params.AMOUNT ?? ''),
        String(params.MEMO ?? ''),
    ];
    while (parts.length > 2 && parts[parts.length - 1] === '') parts.pop();
    return parts.join('|');
}

function insufficientDividendBalanceMessage({ balance, payout, fee, tick, maxPerUnit }) {
    const ceiling = maxPerUnit && Number(maxPerUnit) > 0
        ? t('screen.DividendForm.payablePerUnit', {
            amount: formatWithThousands(maxPerUnit),
        }, ' Up to {amount} per unit is payable.') : '';
    if (fee) {
        const total = addDecimal(payout, fee);
        return t('screen.DividendForm.insufficientBalanceWithFee', {
            total: formatWithThousands(total),
            tick,
            payout: formatWithThousands(payout),
            fee: formatWithThousands(fee),
            balance: formatWithThousands(balance),
            ceiling,
        }, 'Total token cost is ~{total} {tick}: {payout} payout + {fee} protocol fee, but this address holds {balance} {tick}.{ceiling}');
    }
    return t('screen.DividendForm.insufficientBalance', {
        payout: formatWithThousands(payout),
        tick,
        balance: formatWithThousands(balance),
        ceiling,
    }, 'This pays ~{payout} {tick} in total, more than the {balance} {tick} this address holds.{ceiling}');
}
