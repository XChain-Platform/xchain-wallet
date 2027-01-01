// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { userFacingMessage } from '../utils/userFacingMessage.js';
import { t } from '../../i18n/index.js';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
// Network, From, the fee selector and the Fees card come from
// the standard FromSection and FeeSection.
import { Button, CopyButton, EmptyState, FieldNote, FormNotice, Icon, ListPage, ListRow, PageHeader, Screen, Select, StatusMessage, Textarea, useFormErrors } from '@xchain-wallet/core/ui';
// The compose stage sits on the Wallet Form Standard frame.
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
    airdrop as airdropLib,
    schemas as schemasLib,
} from '@xchain-wallet/core';
import '../../i18n/locales/en/airdrop.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/composeMessage.js';
import '../../i18n/locales/en/confirmStandard.js';
import '../../i18n/locales/en/issue.js';
import '../../i18n/locales/en/screens/g02b.js';
import '../../i18n/locales/en/screens/g04.js';
import '../../i18n/locales/en/screens/g05.js';
import '../../i18n/locales/en/screens/g13.js';
import '../../i18n/locales/en/screens/pinned03.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useDemoGuard } from '../hooks/useDemoGuard.jsx';
import { useGatedTickNotice, gatedTickWarningCopy } from '../hooks/useGatedTickNotice.js';
import { useActionConfirmFlow, useConfirmSubmit, isUserRejection } from '../hooks/useActionConfirmFlow.js';
import { startVisibleInterval } from '../utils/visibleInterval.js';
import { ActionConfirmScreen } from '../components/ActionConfirmScreen.jsx';
import { ConfirmActionModal } from '../components/ConfirmActionModal.jsx';
import { AmountField } from '../components/AmountField.jsx';
import { useTickBalance } from '../hooks/useTickBalance.js';
import { useTokenInfo } from '../hooks/useTokenInfo.js';
import {
    compareDecimalStrings,
    formatWithThousands,
    subtractDecimalStrings,
    tokenAmountPrecisionError,
} from '../utils/amountFormat.js';
import {
    compareDecimal,
    perUnitMax,
    multiplyDecimal,
    exceedsBalance,
} from '../utils/dividendPerUnit.js';
import { TokenField } from '../components/TokenField.jsx';
import { FileField } from '../components/FileField.jsx';
import { WarningCard, WarningLine } from '../components/WarningCard.jsx';
import { TokenPicker } from './TokenPicker.jsx';
// The Fees card and its pay-in-native switch render inside FeeSection.
import { useNativeFee } from '../hooks/useNativeFee.js';
import { isNativeFeeMandatory } from '../../registry/nativeFee.js';
import { useProtocolFeeQuote } from '../hooks/useProtocolFeeQuote.js';
import { isHwSource } from '../components/SignCredentials.jsx';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { useWalletMode } from '../hooks/useWalletMode.js';
import { useDropZone } from '../hooks/useDropZone.js';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import { DiagnosticDetails } from '../components/DiagnosticDetails.jsx';
import { contactsPickerStyles as pickerStyles } from '../components/ContactsPickerScreen.jsx';
import {
    estimateNativeSendFee,
    estimateNativeSendFeeTiers,
    customFeeEstimate,
    displayRateToSettingsCustom,
} from '../../flows/feeEstimate.js';
import { customFeeReviewStop } from '../../flows/feeEstimate.js';
import { completeHolderAddresses, extractHolderCount } from '../utils/holderRows.js';
import { extractActionIndex } from '../utils/actionIndexFromTx.js';
import styles from './IssueTokenForm.module.css';
import { preferredSourceId } from '../addressSelection.js';
import { pickDefaultChainId } from '../chainSelection.js';
import { submitFailureMessage, SIGNED_NOT_BROADCAST_MESSAGE } from '../utils/submitFailureMessage.js';
import { tickerReferenceError } from '../utils/tickerGrammar.js';
import { classifyTickItems } from '../utils/listTickItems.js';
import { currentListItems } from '../../flows/listMembership.js';
import { MAX_MEMO_LENGTH, memoLengthError } from '../utils/memoLimit.js';
import { readFailureMessage } from '../utils/readFailureMessage.js';
import { existingListRowText } from '../utils/existingListRowText.js';
import { ListField } from '../components/ListField.jsx';
import { pickedListText } from '../utils/listLabel.js';
import { ADDRESS_REFERENCE_ITEM_MESSAGE, addressReferenceNote } from '../utils/addressReferenceCopy.js';
import {
    classifyRecipientEntries,
    classifyRecipientEntriesAsync,
    parseCsvEntries,
    parsePasteEntries,
} from '../../airdrop/parseRecipients.js';
import { maxListItemsThatFit, splitListItems } from '../../airdrop/listSizeLimit.js';

const chainRegistry = registryLib.defaultRegistry();
const NO_ACKNOWLEDGMENTS = new Set();
// 30 s: BTC blocks are 10 min apart, so an index check changes at most once per block.
const POLL_INTERVAL_MS = 30_000;
// How long step 2 waits for the stored-list read-back before it treats the
// read as failed, so a hung read cannot lock a paid-for airdrop.
const RECONCILE_READ_CAP_MS = 15_000;
const OWNED_LIST_REVALIDATE_MS = 16_000;
const LIST_DETAIL_CONCURRENCY = 4;
const UNION_LIST_UNSUPPORTED = t(
    'screen.pinned03.unionListUnsupported',
    undefined,
    "This list combines other lists, so this wallet can't count its recipients. Pick a plain address or token list.",
);

// A first row naming the column, skipped like the addresses file's "address" header.
const TICKS_FILE_HEADERS = new Set(['tick', 'ticker', 'token', 'tokens']);

const PROTOCOL_COIN_TICKER = {
    bitcoin: 'BTC',
    litecoin: 'LTC',
    dogecoin: 'DOGE',
};

/**
 * Airdrop form: §40.9, extended by PC-11 with a source-mode selector.
 *
 * Three ways to pick who gets paid (`sourceMode`):
 *
 *   'paste'    (default) - paste/upload addresses, publish a new
 *              ADDRESS list (TYPE=2), then airdrop to it. Two
 *              sequential transactions:
 *                1. LIST (v0, TYPE=2): creates the address list; gets
 *                   an ACTION_INDEX assigned by the indexer.
 *                2. AIRDROP (v0): references that ACTION_INDEX to pay
 *                   the per-recipient amount to each address.
 *   'existing' - pick an already-published list (either type) via the
 *              PC-10 listsForSource picker and airdrop straight to its
 *              ACTION_INDEX. No new LIST is created, so this is a
 *              single transaction; picking a TOKEN list here is how a
 *              holder-snapshot list gets *reused* rather than rebuilt.
 *   'holders'  - pick one or more tokens, publish a new TICK list
 *              (TYPE=1), then airdrop to it so every current holder of
 *              those tokens gets paid. Same two-transaction shape as
 *              'paste', just with TYPE=1 / ITEM=ticks.
 *
 * Stage machine (paste / holders):
 *   compose         - user fills in the list source, picks token+amount
 *   review-list     - decoder-rendered LIST preview + sign
 *   wait-index      - poll explorer for LIST's ACTION_INDEX
 *   review-airdrop  - decoder-rendered AIRDROP preview + sign
 *   done            - both txids shown
 *
 * Stage machine (existing): compose -> review-airdrop -> done. There is
 * no LIST leg, so `listTxid` never gets set and 'review-list'/'wait-index'
 * are never entered; `listActionIndex` is populated directly from the
 * picker's selection instead of from a broadcast + poll.
 *
 * Holder-snapshot honesty (holders / existing-with-a-TOKEN-list): a
 * TICK list pays every current HOLDER of the listed tokens, and that
 * holder set is only fixed at AIRDROP execution, not at compose or
 * review time (LIST_ACTION_INDEX just names the list; the indexer
 * resolves membership when the AIRDROP itself confirms). Any holder
 * count shown before that is a best-effort preview that can be
 * inflated between preview and settlement (e.g. by splitting a token
 * balance across more addresses), so it is always labeled "current,
 * not final" with the binding time called out. There is no min-balance
 * threshold field anywhere in this form: AIRDROP.md defines none.
 *
 * Progress is persisted to `vault.pendingAirdrops` at each stage
 * transition for the two-transaction modes (paste / holders) so the
 * user can close the wallet between signs and resume. AirdropForm
 * accepts an optional `resumeId`; when set, it hydrates from the saved
 * record (including which list TYPE it was building) and jumps to the
 * right stage. The single-transaction 'existing' mode has nothing
 * mid-flight to resume, so it never writes a pending-airdrop record.
 *
 * Address validation is light (length + base58/bech32 charset);
 * anything that slips through is caught by the encoder at sign time.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {string | null} [props.resumeId]
 * @param {() => void} props.onBack
 */
export function AirdropForm({ walletId, resumeId = null, onBack, initialChainId, initialTick, initialFromAddress }) {
    const { messaging, shell } = useMessaging();
    const demoGuard = useDemoGuard(walletId, { onBack });
    const signerReady = useSignerReady(walletId);
    const variant = screenVariantFor(shell);

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    // getActiveAddresses()[chainId], loaded in the same batch as the
    // address list so the source default resolves once, not fallback-then-swap.
    const [activeByChain, setActiveByChain] = useState(
        /** @type {Record<string, any> | null} */ (null),
    );
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));

    const [chainId, setChainId] = useState(/** @type {string | null} */ (initialChainId || null));
    const lockedToken = !!(initialChainId && initialTick);
    const [tokenPickerOpen, setTokenPickerOpen] = useState(false);
    const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
    const [fromAddressId, setFromAddressId] = useState(
        /** @type {string | null} */ (null),
    );

    const [token, setToken] = useState(initialTick || '');
    // PC-26: airdrops carry no gated-key handoff; warn when the dropped
    // token has gated content.
    const gatedDropNotice = useGatedTickNotice({ messaging, chainId, tick: token });
    const [amountPer, setAmountPer] = useState('');
    const [amountValidationError, setAmountValidationError] = useState(/** @type {string | null} */ (null));
    const [memo, setMemo] = useState('');
    const [password, setPassword] = useState('');

    // PC-11: which of the three ways to name the list of recipients is
    // in play. 'paste' is the pre-PC-11 default and behavior.
    const [sourceMode, setSourceMode] = useState(
        /** @type {'paste' | 'existing' | 'holders'} */ ('paste'),
    );

    // 'paste' mode: paste/upload addresses -> new ADDRESS list (TYPE=2).
    const [pasteText, setPasteText] = useState('');
    // Addresses taken off a list too large for one airdrop, kept on screen so
    // the user can copy them into the next one.
    const [setAsideRecipients, setSetAsideRecipients] = useState(/** @type {string[]} */ ([]));
    const [committedRecipients, setCommittedRecipients] = useState(
        /** @type {{ valid: string[], invalid: string[], duplicates: number, wrongNetwork: string[], addressRefs?: string[], invalidLines?: Array<{ address: string, line: number }> }} */
        ({ valid: [], invalid: [], duplicates: 0, wrongNetwork: [], addressRefs: [], invalidLines: [] }),
    );
    const [importedRecipientEntries, setImportedRecipientEntries] = useState(
        /** @type {{ text: string, entries: Array<{ value: string, line: number }> } | null} */ (null),
    );
    // The name of the recipients file loaded into the box, shown in its field.
    const [recipientsFileName, setRecipientsFileName] = useState('');
    const [showInvalid, setShowInvalid] = useState(false);

    // 'holders' mode: type/pick tokens -> new TICK list (TYPE=1). Same
    // free-text tick parsing as ListCreateForm's TYPE=1 body, reused
    // verbatim so validation matches exactly.
    const [ticksText, setTicksText] = useState('');
    const [holderTicksPickerOpen, setHolderTicksPickerOpen] = useState(false);
    // The tokens file loaded into the box, and the lines of it that are not tickers.
    const [ticksFileName, setTicksFileName] = useState('');
    const [ticksFileText, setTicksFileText] = useState('');
    const [ticksFileBadLines, setTicksFileBadLines] = useState(
        /** @type {Array<{ value: string, line: number }>} */ ([]),
    );

    // 'existing' mode: pick an already-published list (either type) via
    // the PC-10 listsForSource picker; no new LIST gets created.
    const [listPickerOpen, setListPickerOpen] = useState(false);
    const [selectedListRow, setSelectedListRow] = useState(/** @type {any | null} */ (null));
    // Best-effort detail (type + current members) for the list picked in
    // 'existing' mode, fetched once its ACTION_INDEX is known. Backs the
    // "address list" (deterministic count) vs "token list" (holder-
    // snapshot preview) branch in the review-airdrop stage.
    const [existingListDetail, setExistingListDetail] = useState(
        /** @type {{ loading: boolean, kind: 'address' | 'tick' | null,
         * items: string[], name: string | null, error: string | null,
         * unsupported?: boolean } | null} */
        (null),
    );
    // Best-effort holder-count preview for whichever tick set is in play
    // (typed in 'holders' mode, or read off an 'existing' TYPE=1 list).
    // Always a preview, never a promise: see the file-level doc comment.
    const [holderPreview, setHolderPreview] = useState(
        /** @type {{ loading: boolean, total: string | null, error: string | null, failures: Array<{ subject: string, message: string }> }} */
        ({ loading: false, total: null, error: null, failures: [] }),
    );
    const [holderPreviewRetry, setHolderPreviewRetry] = useState(0);

    const [stage, setStage] = useState(
        /** @type {'compose' | 'review-list' | 'wait-index' | 'review-airdrop' | 'done'} */
        ('compose'),
    );
    const [submitting, setSubmitting] = useState(false);
    const [clearingPending, setClearingPending] = useState(false);
    const [formError, setFormError] = useState(/** @type {string | null} */ (null));
    const formErrors = useFormErrors();
    const [submitError, setSubmitError] = useState(/** @type {string | null} */ (null));
    const [pendingId, setPendingId] = useState(/** @type {string | null} */ (null));
    const [listTxid, setListTxid] = useState(/** @type {string | null} */ (null));
    const [listActionIndex, setListActionIndex] = useState(
        /** @type {string | null} */ (null),
    );
    // What the chain actually stored for the LIST this flow just
    // published, read back once it is indexed and BEFORE step 2 is priced.
    // The indexer drops items it rejects into `list_items_invalid` and still
    // marks the LIST valid, so a shorter stored list is the only signal that
    // the recipient count (and therefore the per-recipient AIRDROP cost) the
    // user was shown is wrong. `null` means "not read yet / read failed",
    // which leaves the pre-existing behaviour untouched.
    const [listReconcile, setListReconcile] = useState(
        /** @type {{ storedCount: number, expectedCount: number, missing: string[], stored: unknown[] } | null} */
        (null),
    );
    // The read-back key (chain, list, submitted addresses) whose read has
    // settled: answered, failed or timed out. Step 2 signing holds until it
    // matches the current key.
    const [reconcileSettledFor, setReconcileSettledFor] = useState(/** @type {string | null} */ (null));
    const [airdropTxid, setAirdropTxid] = useState(/** @type {string | null} */ (null));
    const [waitElapsed, setWaitElapsed] = useState(0);
    const [indexReadError, setIndexReadError] = useState(/** @type {string | null} */ (null));
    const [hydrated, setHydrated] = useState(false);
    const passwordRef = useRef(/** @type {HTMLInputElement | null} */ (null));
    // Section open state, held above the early returns so it survives the
    // pickers and review. A refusal names its section and bumps the counter,
    // so that section reopens even after being closed.
    const formSections = useFormSections({ from: false, airdrop: true, memo: false, fee: false });
    const [errorSection, setErrorSection] = useState(/** @type {'from' | 'airdrop' | 'memo' | 'fee' | null} */ (null));
    const [reviewAttempt, setReviewAttempt] = useState(0);

    // The active map and the settings read are best-effort: a host without
    // `getActiveAddresses` / `getSettings`, or one whose call fails, still
    // yields a usable form (newest-HD source, first-chain default).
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
                        t('screen.AirdropForm.noAddresses', undefined, 'No addresses on any network yet. Use Receive to generate one before airdropping.'),
                    );
                    return;
                }
                // `byChain` is in address-creation order, so opening on its
                // first key airdropped on the wallet's OLDEST chain forever.
                // Open on the last-used chain instead, behind a caller-seeded
                // one (a token context; a resumed airdrop sets its own chain
                // from the pending record) and ahead of the first-key
                // fallback, exactly as Send and Swap do.
                if (!resumeId && !lockedToken) {
                    setChainId((prev) => pickDefaultChainId(byChain, {
                        explicitChainId: prev,
                        settings,
                    }));
                }
            })
            .catch((err) => {
                if (!cancelled) setLoadError(userFacingMessage(err, t('composeMessage.loadFailed', undefined, 'Failed to load addresses.')));
            });
        return () => { cancelled = true; };
    }, [walletId, messaging, resumeId]);

    useEffect(() => {
        if (!resumeId || hydrated || !addressesByChain) return;
        let cancelled = false;
        messaging.listPendingAirdropsForWallet({ walletId })
            .then((records) => {
                if (cancelled) return;
                const rec = (records || []).find((r) => r.id === resumeId);
                if (!rec) {
                    setLoadError(t('screen.AirdropForm.pendingNotFound', undefined, 'Pending airdrop not found. It may have been cleared.'));
                    return;
                }
                setChainId(rec.chainId);
                setToken(rec.token);
                setAmountPer(rec.amountPer);
                // rec.listType only distinguishes 'paste' (TYPE=2) from
                // 'holders' (TYPE=1); 'existing' never persists a pending
                // record (single tx, nothing mid-flight to resume from).
                if (rec.listType === '1') {
                    setSourceMode('holders'); // i18n-ignore: internal state
                    setTicksText(rec.recipients.join('\n'));
                } else {
                    setSourceMode('paste'); // i18n-ignore: internal state
                    setCommittedRecipients({
                        valid: [...rec.recipients], invalid: [], duplicates: 0, wrongNetwork: [],
                    });
                }
                setMemo(rec.memo || '');
                // The review stage renders no fee toggle, so the lane the LIST
                // was paid on is the only record of the signer's choice.
                // A record without one keeps the default of its chain.
                nativeFee.setPayFeeInNativeCoin(rec.payFeeInNativeCoin ?? isNativeFeeMandatory(rec.chainId), rec.chainId);
                setPendingId(rec.id);
                setListTxid(rec.listTxid);
                setListActionIndex(rec.listActionIndex);
                setAirdropTxid(rec.airdropTxid);
                if (rec.stage === 'waiting-index') setStage('wait-index'); // i18n-ignore: internal state
                else if (rec.stage === 'ready-to-airdrop') setStage('review-airdrop'); // i18n-ignore: internal state
                else if (rec.stage === 'done') setStage('done'); // i18n-ignore: internal state
                // Pick matching fromAddressId once addresses load.
                const addrs = addressesByChain[rec.chainId] || [];
                const match = addrs.find((a) => a.address === rec.fromAddress);
                if (match) setFromAddressId(match.id);
                setHydrated(true);
            })
            .catch((err) => {
                if (!cancelled) setLoadError(userFacingMessage(err, t('screen.AirdropForm.pendingLoadFailed', undefined, 'Failed to load pending airdrop.')));
            });
        return () => { cancelled = true; };
    }, [resumeId, hydrated, addressesByChain, walletId, messaging]);

    // Default fromAddressId: the preferred issuer address when present,
    // else the same default as Send and every other spend-from-balance
    // form: the chain's active address, else the newest HD external. A
    // dispenser-delegated address is never the default; it vends rather
    // than funds.
    useEffect(() => {
        if (!chainId || !addressesByChain || !activeByChain || fromAddressId) return;
        const all = addressesByChain[chainId] || [];
        if (initialFromAddress) {
            const match = all.find((a) => a.address === initialFromAddress);
            if (match) { setFromAddressId(match.id); return; }
        }
        const funding = all.filter((a) => a.role !== 'dispenser');
        const picked = preferredSourceId(funding, activeByChain[chainId]);
        if (picked) setFromAddressId(picked);
    }, [chainId, addressesByChain, activeByChain, fromAddressId, initialFromAddress]);

    const descriptor = chainId ? chainRegistry.get(chainId) : null;
    // The chain the recipients have to be spendable ON. Passing it to
    // the parser is what makes a mainnet address pasted into a regtest wallet
    // count as skipped instead of valid; without it the form only checked
    // length + charset and the chain silently dropped the address after the
    // user had already paid for it. Split out as a plain object so recipient
    // classification depends on the two fields rather than descriptor identity.
    const recipientCoin = descriptor?.coin || null;
    const recipientNetwork = descriptor?.networkKind || null;

    // Deferred parsing keeps textarea updates at input priority for large lists.
    // Submit stays disabled until the deferred snapshot catches up.
    const deferredPasteText = useDeferredValue(pasteText);
    const deferredRecipientsPending = deferredPasteText !== pasteText;
    const recipientEntries = useMemo(
        () => (importedRecipientEntries?.text === deferredPasteText
            ? importedRecipientEntries.entries
            : parsePasteEntries(deferredPasteText)),
        [deferredPasteText, importedRecipientEntries],
    );
    const immediateRecipients = useMemo(
        () => (recipientEntries.length <= 1_000 ? classifyRecipientEntries(
            recipientEntries,
            { coin: recipientCoin, network: recipientNetwork },
        ) : null),
        [recipientEntries, recipientCoin, recipientNetwork],
    );
    const [largeRecipientResult, setLargeRecipientResult] = useState(
        /** @type {{ entries: Array<{ value: string, line: number }> | null, coin: string | null, network: string | null, recipients: any }} */
        ({ entries: null, coin: null, network: null, recipients: null }),
    );
    useEffect(() => {
        if (immediateRecipients) {
            setLargeRecipientResult((current) => (current.entries === null ? current : {
                entries: null,
                coin: null,
                network: null,
                recipients: null,
            }));
            return undefined;
        }
        if (stage !== 'compose' || sourceMode !== 'paste') return undefined;
        let cancelled = false;
        classifyRecipientEntriesAsync(
            recipientEntries,
            { coin: recipientCoin, network: recipientNetwork },
            { shouldCancel: () => cancelled },
        ).then((next) => {
            if (!cancelled && next) setLargeRecipientResult({
                entries: recipientEntries,
                coin: recipientCoin,
                network: recipientNetwork,
                recipients: next,
            });
        });
        return () => { cancelled = true; };
    }, [recipientEntries, immediateRecipients, recipientCoin, recipientNetwork, stage, sourceMode]);
    const largeRecipientsReady = largeRecipientResult.entries === recipientEntries
        && largeRecipientResult.coin === recipientCoin
        && largeRecipientResult.network === recipientNetwork;
    const parsedRecipients = immediateRecipients
        || (largeRecipientsReady ? largeRecipientResult.recipients : committedRecipients);
    const recipientClassificationPending = !immediateRecipients && !largeRecipientsReady;
    const recipientsPending = deferredRecipientsPending || recipientClassificationPending;
    const recipients = stage === 'compose' ? parsedRecipients : committedRecipients;
    // A resumed record carries no classification, so it has no reference list.
    const addressRefs = recipients.addressRefs || [];

    // Parse holder tickers with the same chain grammar as every token-list form.
    const tickItems = useMemo(() => classifyTickItems(ticksText), [ticksText]);
    const memberTicks = tickItems.valid;
    const invalidTicks = tickItems.invalid;

    // 'existing' mode: once a list is picked, fetch its type + current
    // members (same read ListDetail.jsx uses) so the review stage can
    // tell a deterministic ADDRESS-list count from a TICK-list
    // holder-snapshot preview.
    useEffect(() => {
        if (sourceMode !== 'existing' || !listActionIndex || !chainId) {
            setExistingListDetail(null);
            return undefined;
        }
        let cancelled = false;
        setExistingListDetail({ loading: true, kind: null, items: [], name: null, error: null });
        messaging.getListByActionIndex({ chainId, actionIndex: listActionIndex })
            .then((row) => {
                if (cancelled) return;
                const name = typeof row?.name === 'string' && row.name.length > 0 ? row.name : null;
                if (Number(row?.type) === 3) {
                    setExistingListDetail({
                        loading: false, kind: null, items: [], name,
                        error: UNION_LIST_UNSUPPORTED, unsupported: true,
                    });
                    return;
                }
                const kind = String(row?.type) === '1' ? 'tick' : 'address';
                // The airdrop pays the list's newest valid edit, not its created members
                const items = currentListItems(row) || [];
                setExistingListDetail({ loading: false, kind, items, name, error: null });
            })
            .catch((err) => {
                if (cancelled) return;
                setExistingListDetail({
                    loading: false, kind: null, items: [], name: null,
                    error: readFailureMessage(err, t('screen.AirdropForm.loadListAction', undefined, 'load this list')),
                });
            });
        return () => { cancelled = true; };
    }, [sourceMode, listActionIndex, chainId, messaging]);

    // Identify stored members outside the airdrop coin for an informational notice.
    // The network still credits every stored TYPE=2 member.
    const [existingChainCheck, setExistingChainCheck] = useState(
        /** @type {{ items: string[], coin: string, network: string, invalid: string[] } | null} */
        (null),
    );
    useEffect(() => {
        const detail = existingListDetail;
        if (sourceMode !== 'existing' || detail?.kind !== 'address' || detail.loading
            || !recipientCoin || !recipientNetwork) {
            setExistingChainCheck(null);
            return undefined;
        }
        const items = detail.items;
        let cancelled = false;
        classifyRecipientEntriesAsync(
            items.map((value, index) => ({ value, line: index + 1 })),
            { coin: recipientCoin, network: recipientNetwork },
            { shouldCancel: () => cancelled },
        ).then((next) => {
            if (!cancelled && next) {
                setExistingChainCheck({ items, coin: recipientCoin, network: recipientNetwork, invalid: next.invalid });
            }
        });
        return () => { cancelled = true; };
    }, [sourceMode, existingListDetail, recipientCoin, recipientNetwork]);

    // Best-effort holder-count preview for whichever tick set is in
    // play right now: typed directly in 'holders' mode, or read off an
    // 'existing' TYPE=1 list's current members. Debounced like
    // DividendForm's holder fetch so fast typing doesn't hammer the
    // explorer. AIRDROP collects every listed tick's holders into one set,
    // so each distinct address is paid once. Multi-token previews therefore
    // read complete holder lists and count their union.
    const previewTicks = sourceMode === 'holders'
        ? memberTicks
        : (sourceMode === 'existing' && existingListDetail?.kind === 'tick')
            ? existingListDetail.items
            : [];
    const previewTicksKey = previewTicks.join('|');
    useEffect(() => {
        if (previewTicks.length === 0 || !chainId) {
            setHolderPreview({ loading: false, total: null, error: null, failures: [] });
            return undefined;
        }
        let cancelled = false;
        setHolderPreview({ loading: true, total: null, error: null, failures: [] });
        const handle = setTimeout(() => {
            // A short automatic retry absorbs transient explorer failures.
            // The final cause stays visible and the manual retry below lets
            // the user recover without editing the token list.
            const countHolders = async (ticker) => {
                let lastErr = null;
                for (let attempt = 0; attempt < 2; attempt += 1) {
                    if (attempt > 0) {
                        await new Promise((resolve) => { setTimeout(resolve, 1200); });
                        if (cancelled) return { tick: ticker, count: null, error: null };
                    }
                    try {
                        const resp = await messaging.getHoldersForToken({
                            chainId,
                            tick: ticker,
                            ...(previewTicks.length > 1 ? { all: true } : {}),
                        });
                        const count = extractHolderCount(resp);
                        // An unreadable reply is a failed read, so it retries and is named.
                        if (count === null) throw new Error(t('screen.AirdropForm.noHolderCount', undefined, 'The explorer reply carries no holder count.'));
                        const addresses = previewTicks.length > 1
                            ? completeHolderAddresses(resp)
                            : null;
                        return { tick: ticker, count, addresses, error: null };
                    } catch (err) {
                        lastErr = err;
                    }
                }
                return {
                    tick: ticker,
                    count: null,
                    error: readFailureMessage(lastErr, t('screen.AirdropForm.countHoldersAction', { ticker }, 'count holders of {ticker}')),
                };
            };
            const readCounts = async () => {
                const results = [];
                for (const tick of previewTicks) results.push(await countHolders(tick));
                return results;
            };
            readCounts()
                .then((results) => {
                    if (cancelled) return;
                    const valid = results.filter((r) => r.count !== null);
                    const failures = results
                        .filter((r) => r.count === null)
                        .map((r) => ({ subject: r.tick, message: r.error }));
                    if (valid.length === 0) {
                        setHolderPreview({
                            loading: false,
                            total: null,
                            error: t('screen.AirdropForm.holderCountsUnavailable', {
                                count: failures.length,
                                suffix: failures.length === 1 ? '' : 's',
                            }, 'Holder counts unavailable for {count} token{suffix}'),
                            failures,
                        });
                        return;
                    }
                    let total = valid.reduce((sum, r) => sum + BigInt(r.count), 0n).toString();
                    if (previewTicks.length > 1 && valid.every((r) => r.addresses !== null)) {
                        const addresses = new Set();
                        valid.forEach((result) => result.addresses.forEach((address) => addresses.add(address)));
                        total = String(addresses.size);
                    }
                    setHolderPreview({
                        loading: false,
                        // Any missing token makes the overall payout unknown.
                        // An understated count would make Max unaffordable.
                        total: failures.length > 0 ? null : total,
                        error: failures.length > 0
                            ? t('screen.AirdropForm.someHolderCountsUnavailable', {
                                failed: failures.length,
                                total: results.length,
                            }, 'Holder counts unavailable for {failed} of {total} tokens')
                            : null,
                        failures,
                    });
                });
        }, 400);
        return () => { cancelled = true; clearTimeout(handle); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [previewTicksKey, chainId, messaging, holderPreviewRetry]);

    useEffect(() => {
        if (stage === 'review-list' || stage === 'review-airdrop') {
            setTimeout(() => passwordRef.current?.focus(), 0);
        }
    }, [stage]);

    // reconcile: once the LIST this flow published is indexed, read the
    // membership the chain actually stored and compare it with what the wallet
    // submitted. The indexer accepts a LIST whose items it partly rejected (it
    // writes the rejects to `list_items_invalid` and still marks the action
    // valid), so without this read the wallet keeps quoting a per-recipient
    // AIRDROP cost for recipients that are not on the list. Deliberately runs
    // before step 2 is signed. 'existing' mode already reads its list through
    // existingListDetail, and 'holders' publishes ticks, not addresses.
    // `reconcilePending` holds step 2 signing until the read settles; its
    // conditions mirror the effect's early returns so no other mode is held.
    const submittedKey = recipients.valid.join('|');
    const reconcileKey = `${chainId}:${listActionIndex}:${submittedKey}`;
    const reconcilePending = sourceMode === 'paste' && !!listActionIndex && !!chainId
        && submittedKey !== '' && typeof messaging.getListByActionIndex === 'function'
        && reconcileSettledFor !== reconcileKey;
    // A stored member nobody submitted would be paid without ever being
    // reviewed, so step 2 stays unsignable; the way out is a new list.
    const reconcileForeign = sourceMode === 'paste' && Array.isArray(listReconcile?.unexpected)
        ? listReconcile.unexpected : [];
    const reconcileBlocked = reconcileForeign.length > 0;
    const reconcileBlockedMessage = reconcileBlocked
        ? t(
            'screen.pinned03.reconcileBlocked',
            { count: reconcileForeign.length, addresses: reconcileForeign.join(', ') },
            'The published list holds {count, plural, one {1 address} other {# addresses}} you did not submit: {addresses}. This airdrop would pay {count, plural, one {it} other {them}}, so signing is blocked. Start a new airdrop to publish a corrected list, or pick a list you checked under Existing list.',
        )
        : null;
    useEffect(() => {
        if (sourceMode !== 'paste' || !listActionIndex || !chainId) return undefined;
        if (typeof messaging.getListByActionIndex !== 'function') return undefined;
        const submitted = submittedKey ? submittedKey.split('|') : [];
        if (submitted.length === 0) return undefined;
        let cancelled = false;
        const settle = () => { if (!cancelled) setReconcileSettledFor(reconcileKey); };
        const timer = setTimeout(settle, RECONCILE_READ_CAP_MS);
        messaging.getListByActionIndex({ chainId, actionIndex: listActionIndex })
            .then((row) => {
                if (cancelled) return;
                // Reconcile against what the airdrop will resolve the list to
                const stored = currentListItems(row);
                // A row with no member array says nothing about membership, so it
                // takes the failed-read path instead of reading as an empty list.
                if (!stored) {
                    setListReconcile(null);
                } else {
                    // Keep the stored members too: the token's access lists are matched against them.
                    setListReconcile({ ...airdropLib.reconcileStoredList(submitted, stored), stored });
                }
                settle();
            })
            .catch(() => {
                // Non-fatal: a failed read must not block a paid-for airdrop.
                // Leaving it null keeps the pre-reconcile display.
                if (cancelled) return;
                setListReconcile(null);
                settle();
            });
        return () => { cancelled = true; clearTimeout(timer); };
    }, [sourceMode, listActionIndex, chainId, submittedKey, reconcileKey, messaging]);

    // Stage-4 polling: waits for the LIST to be indexed and resolves
    // its ACTION_INDEX. Pauses when the tab is hidden to avoid burning
    // explorer bandwidth for off-screen windows.
    useEffect(() => {
        if (stage !== 'wait-index' || !listTxid || !chainId) return undefined;
        let cancelled = false;
        const started = Date.now();
        const tick = async () => {
            if (cancelled) return;
            setWaitElapsed(Math.floor((Date.now() - started) / 1000));
            try {
                const resp = await messaging.getActionByTxid({ chainId, txid: listTxid });
                if (cancelled) return;
                setIndexReadError(null);
                const idx = extractActionIndex(resp);
                if (idx) {
                    setListActionIndex(idx);
                    try {
                        if (pendingId) {
                            await messaging.updatePendingAirdrop({
                                id: pendingId,
                                patch: { stage: 'ready-to-airdrop', listActionIndex: idx },
                            });
                        }
                    } catch (err) {
                        // Persistence failure is non-fatal here; the in-memory
                        // state still advances, and the user can re-sign.
                    }
                    setStage('review-airdrop'); // i18n-ignore: internal state
                }
            } catch (err) {
                if (!cancelled) {
                    setIndexReadError(readFailureMessage(err, t('screen.AirdropForm.checkIndexedAction', undefined, 'check whether the recipient list is indexed')));
                }
            }
        };
        tick(); // fire once immediately
        const stopPoll = startVisibleInterval(tick, POLL_INTERVAL_MS);
        return () => { cancelled = true; stopPoll(); };
    }, [stage, listTxid, chainId, pendingId, messaging]);

    const fromAddress = useMemo(() => {
        if (!chainId || !fromAddressId || !addressesByChain) return null;
        return (addressesByChain[chainId] || []).find((a) => a.id === fromAddressId) || null;
    }, [chainId, fromAddressId, addressesByChain]);

    // Balance of the amount tick at the source address, backing the
    // AmountField's "available" footer. It is NOT the Max: the field is
    // per-recipient, so see `maxPerRecipient` below.
    const tickAmtBalance = useTickBalance({
        messaging,
        walletId,
        chainId,
        address: fromAddress?.address,
        tick: token,
    });

    // Divisibility of the dropped token, so the per-recipient Max floors
    // to an amount the token can actually express (an indivisible token
    // cannot pay 16.6666 to each of three addresses).
    const dropInfo = useTokenInfo({
        chainId,
        tick: token.trim(),
        skip: !token.trim(),
    });

    // The network pays only the addresses the dropped token's own allow and
    // block lists admit, so read their members for the review count. A failed
    // read keeps the unfiltered count and says the payout may be smaller.
    const accessAllow = dropInfo?.allowList ?? null;
    const accessBlock = dropInfo?.blockList ?? null;
    const [accessLists, setAccessLists] = useState(
        /** @type {{ loading: boolean, allow: unknown[] | null, block: unknown[] | null, error: string | null } | null} */
        (null),
    );
    useEffect(() => {
        if (!chainId || (!accessAllow && !accessBlock)) {
            setAccessLists(null);
            return undefined;
        }
        let cancelled = false;
        const readMembers = (actionIndex) => {
            if (!actionIndex) return Promise.resolve(null);
            if (typeof messaging.getListByActionIndex !== 'function') {
                return Promise.reject(new Error(t('screen.AirdropForm.listReadsUnavailable', undefined, "list reads aren't available")));
            }
            return messaging.getListByActionIndex({ chainId, actionIndex }).then((row) => {
                // Count only a valid plain address list (a union row carries no members of its own).
                if (Number(row?.type) === 3) throw new Error(t(
                    'screen.pinned03.unionListCannotCount',
                    undefined,
                    "It combines other lists, which this wallet can't count.",
                ));
                if (Number(row?.type) !== 2) throw new Error(t('screen.AirdropForm.notAddressList', undefined, "It isn't an address list."));
                if (row.status != null && row.status !== 'valid') throw new Error(t('screen.AirdropForm.invalidNamedList', undefined, "The list it names isn't valid."));
                const members = currentListItems(row);
                if (!Array.isArray(members)) throw new Error(t('screen.AirdropForm.noMemberData', undefined, 'the list has no member data'));
                return members;
            });
        };
        setAccessLists({ loading: true, allow: null, block: null, error: null });
        Promise.all([readMembers(accessAllow), readMembers(accessBlock)])
            .then(([allow, block]) => {
                if (!cancelled) setAccessLists({ loading: false, allow, block, error: null });
            })
            .catch((err) => {
                if (cancelled) return;
                setAccessLists({
                    loading: false, allow: null, block: null,
                    error: readFailureMessage(err, t('screen.AirdropForm.readAccessListAction', undefined, "read this token's allow or block list")),
                });
            });
        return () => { cancelled = true; };
    }, [chainId, accessAllow, accessBlock, messaging]);

    const chainsWithAddresses = addressesByChain ? Object.keys(addressesByChain) : [];
    const coinTicker = descriptor ? PROTOCOL_COIN_TICKER[descriptor.coin] : '';

    // PC-51: native-coin protocol fee (LIST and AIRDROP are both
    // quotable, so the opt-in rides BOTH legs); the authoritative price
    // check runs at submit via applyNativeFeePreflight.
    const nativeFee = useNativeFee(coinTicker, { messaging, chainId });

    // Stable reference (only changes when chainId/addressesByChain actually
    // do) so ExistingListPickerScreen's data-fetch effect below doesn't see
    // a fresh `[]` identity every render when this chain has no addresses.
    const currentChainAddresses = useMemo(
        () => (chainId && addressesByChain ? (addressesByChain[chainId] || []) : []),
        [chainId, addressesByChain],
    );

    // Network fee: Low / Normal / Fast / Custom via FeeSelector; feePerKb
    // prices both broadcasts (the LIST and the AIRDROP).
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

    // Only meaningful for 'paste' (TYPE=2, ITEM=addresses) and 'holders'
    // (TYPE=1, ITEM=ticks); 'existing' mode never enters the stages that
    // decode/broadcast a LIST, so this is simply unused there.
    const listItems = sourceMode === 'holders' ? memberTicks : recipients.valid;
    const listType = sourceMode === 'holders' ? '1' : '2';
    // Name the list the way the review title does, never by its opcode
    const listNoun = sourceMode === 'holders'
        ? t('screen.SharedListDirectory.tokenList', undefined, 'token list')
        : t('screen.SharedListDirectory.addressList', undefined, 'address list');
    const listParams = useMemo(() => {
        /** @type {Record<string, string | string[]>} */
        const p = {
            VERSION: '0',
            TYPE: listType,
            ITEM: [...listItems],
        };
        return p;
    }, [listType, listItems]);

    // Above 8 KB this wallet cannot verify the LIST it would sign
    // (airdrop/listSizeLimit.js), so a list that large is named here, from the
    // items it would publish, before anything is composed. Null when it fits.
    const listFit = useMemo(() => {
        if (sourceMode === 'existing' || listItems.length === 0) return null;
        const fits = maxListItemsThatFit(listItems, listType);
        if (fits >= listItems.length) return null;
        const batches = splitListItems(listItems, listType);
        return { fits, total: listItems.length, batches: batches ? batches.length : null };
    }, [sourceMode, listItems, listType]);

    // Trim the paste box to the first airdrop's worth of valid addresses and
    // keep the rest on screen for the next one. Nothing is composed here: the
    // trimmed list still goes through review like any other.
    const keepFirstListBatch = useCallback(() => {
        if (!listFit || sourceMode !== 'paste') return;
        setSetAsideRecipients(listItems.slice(listFit.fits));
        setImportedRecipientEntries(null);
        setPasteText(listItems.slice(0, listFit.fits).join('\n'));
        setFormError(null);
    }, [listFit, listItems, sourceMode]);

    const airdropParams = useMemo(() => {
        /** @type {Record<string, string> } */
        const p = {
            VERSION: '0',
            TICK: token.trim(),
            AMOUNT: String(amountPer).trim(),
            LIST_ACTION_INDEX: listActionIndex || '',
        };
        if (memo.trim()) p.MEMO = memo.trim();
        return p;
    }, [token, amountPer, memo, listActionIndex]);

    const quoteActionData = useMemo(() => {
        if (!chainId || !fromAddress?.address) return null;
        const hasKnownList = /^[1-9]\d*$/.test(listActionIndex || '');
        if (!hasKnownList && sourceMode !== 'existing') {
            const listReady = sourceMode === 'holders'
                ? memberTicks.length > 0 && invalidTicks.length === 0
                : !recipientsPending && recipients.valid.length > 0;
            return listReady && !listFit ? { action: 'LIST', params: listParams } : null;
        }
        const amount = String(amountPer).trim();
        const airdropReady = hasKnownList
            && !tickerReferenceError(token, { noun: 'Token ticker', allowRef: true })
            && compareDecimalStrings(amount, '0') === 1
            && !tokenAmountPrecisionError(amount, {
                divisibility: dropInfo?.divisibility,
                tick: token,
                noun: 'Per-recipient amount',
            })
            && !(memo && /[|;]/.test(memo))
            && !memoLengthError(memo.trim())
            && (sourceMode !== 'existing'
                || Boolean(existingListDetail && !existingListDetail.loading && !existingListDetail.unsupported));
        return airdropReady ? { action: 'AIRDROP', params: airdropParams } : null;
    }, [chainId, fromAddress, listActionIndex, sourceMode, memberTicks, invalidTicks,
        recipientsPending, recipients.valid, listFit, listParams, amountPer, token,
        dropInfo, memo, existingListDetail, airdropParams]);
    const { quote: protocolFeeQuote, pending: protocolFeePending } = useProtocolFeeQuote({
        messaging,
        chainId,
        source: fromAddress?.address,
        actionData: quoteActionData,
    });

    const listDecoded = useMemo(() => {
        if (stage !== 'review-list' && stage !== 'wait-index') return null;
        return decoderLib.decodeAction({
            action: 'LIST',
            params: listParams,
            chainId: chainId || undefined,
            chainRegistry,
        });
    }, [stage, listParams, chainId]);

    const airdropDecoded = useMemo(() => {
        if (stage !== 'review-airdrop' && stage !== 'done') return null;
        return decoderLib.decodeAction({
            action: 'AIRDROP',
            params: airdropParams,
            chainId: chainId || undefined,
            chainRegistry,
        });
    }, [stage, airdropParams, chainId]);

    // Unified "who gets paid" preview across all three source modes.
    // ADDRESS lists (paste, or an 'existing' TYPE=2 pick) have a
    // deterministic recipient count fixed at the list's item count.
    // TICK lists (holders, or an 'existing' TYPE=1 pick) pay every
    // current HOLDER of the listed tokens instead, a set that is only
    // fixed at AIRDROP execution, not now -- so `volatile: true` there
    // means the count is a preview, never a promise (see the file-level
    // doc comment for the full honesty rationale).
    const recipientPreview = useMemo(() => {
        // Count only the listed addresses the token's access lists admit, once both are read.
        const addressPreview = (listed, unfilteredCount) => {
            const ready = accessLists && !accessLists.loading && !accessLists.error;
            const { approved, excluded } = ready
                ? airdropLib.applyTokenAccessLists(listed, accessLists)
                : { approved: null, excluded: [] };
            const count = approved ? approved.length : unfilteredCount;
            return {
                kind: 'address', count, listedCount: unfilteredCount, loading: false, error: null, volatile: false, excluded,
            };
        };
        if (sourceMode === 'paste') {
            // Once the published list has been read back, the chain's
            // count is the truth - it is what the AIRDROP will actually pay
            // and be charged for. Before that (and if the read failed) fall
            // back to what was submitted.
            const count = listReconcile ? listReconcile.storedCount : recipients.valid.length;
            return addressPreview(listReconcile ? listReconcile.stored : recipients.valid, count);
        }
        if (sourceMode === 'holders') {
            return { kind: 'tick', count: holderPreview.total, loading: holderPreview.loading, error: holderPreview.error, volatile: true };
        }
        // sourceMode === 'existing'
        if (!existingListDetail || existingListDetail.loading) {
            return { kind: null, count: null, loading: true, error: null, volatile: false };
        }
        if (existingListDetail.error) {
            return { kind: null, count: null, loading: false, error: existingListDetail.error, volatile: false };
        }
        if (existingListDetail.kind === 'address') {
            return addressPreview(existingListDetail.items, existingListDetail.items.length);
        }
        return { kind: 'tick', count: holderPreview.total, loading: holderPreview.loading, error: holderPreview.error, volatile: true };
    }, [sourceMode, recipients.valid, holderPreview, existingListDetail, listReconcile, accessLists]);

    // Say who the token's access lists keep out of this airdrop, or that they could not be read.
    const excludedRecipients = recipientPreview.excluded || [];
    const accessListNotice = !accessLists || accessLists.loading
        ? null
        : accessLists.error
            ? t('screen.AirdropForm.accessListReadFailed', { error: accessLists.error }, '{error} This token has an allow or block list, so the network may pay fewer addresses than shown here.')
            : recipientPreview.kind === 'tick'
                ? t('screen.AirdropForm.accessListHolderNotice', undefined, 'This token has an allow or block list, and the network pays no holder it excludes, so fewer addresses may be paid than counted here.')
                : excludedRecipients.length > 0
                    ? t('screen.AirdropForm.excludedRecipientsNotice', {
                        excludedCount: excludedRecipients.length,
                        paidCount: recipientPreview.count,
                        listedCount: recipientPreview.listedCount,
                        addresses: excludedRecipients.join(', '),
                    }, "This token's allow or block list excludes {excludedCount} of these addresses, and the network pays {excludedCount, plural, one {it} other {them}} nothing. As the lists stand now, this airdrop pays {paidCount}. The lists can change before the airdrop confirms, so Max and the balance check still cover all {listedCount} listed addresses. The excluded {excludedCount, plural, one {address} other {addresses}}: {addresses}.")
                    : null;

    // Count stored members outside this coin and explain that they are still paid.
    // Wait for the check so Confirm cannot briefly omit the notice.
    const existingChainCheckPending = sourceMode === 'existing'
        && existingListDetail?.kind === 'address'
        && !existingListDetail.loading
        && (!recipientCoin
            || !recipientNetwork
            || !existingChainCheck
            || existingChainCheck.items !== existingListDetail.items
            || existingChainCheck.coin !== recipientCoin
            || existingChainCheck.network !== recipientNetwork);
    // Only a well-formed list index ever loads, so a malformed one must not hold
    // Review busy: the tap has to reach its "invalid action index" refusal.
    const existingReviewPending = sourceMode === 'existing'
        && /^[1-9]\d*$/.test(String(listActionIndex || ''))
        && (!existingListDetail || existingListDetail.loading || existingChainCheckPending);
    const otherChainNotice = useMemo(() => {
        const check = existingChainCheck;
        if (sourceMode !== 'existing' || !check || check.items !== existingListDetail?.items
            || check.coin !== recipientCoin || check.network !== recipientNetwork) return null;
        return check.invalid.length > 0
            ? t('airdrop.otherChain.paidNotice', { count: check.invalid.length })
            : null;
    }, [sourceMode, existingChainCheck, existingListDetail, recipientCoin, recipientNetwork]);

    const listReviewDecoded = useMemo(() => {
        if (!listDecoded) return null;
        return {
            ...listDecoded,
            warnings: [
                ...(listDecoded.warnings || []),
                ...(accessListNotice ? [accessListNotice] : []),
                ...(recipientPreview.volatile
                    ? [t('screen.AirdropForm.holderCountEstimate', undefined, 'Holder counts can change before the airdrop confirms, so the distribution and protocol fee remain estimates.')]
                    : []),
            ],
        };
    }, [accessListNotice, listDecoded, recipientPreview.volatile]);
    const listLegacyComposed = useMemo(() => (listReviewDecoded ? {
        action: 'LIST', chainId, decoded: listReviewDecoded,
    } : null), [chainId, listReviewDecoded]);
    const airdropReviewDecoded = useMemo(() => {
        if (!airdropDecoded) return null;
        const reconcileWarning = listReconcile && listReconcile.missing.length > 0
            // Names each rejected address so the sender can see which recipient
            // the network dropped (most often one from another network).
            ? t('screen.AirdropForm.rejectedRecipientsNotice', {
                storedCount: listReconcile.expectedCount - listReconcile.missing.length,
                expectedCount: listReconcile.expectedCount,
                rejectedCount: listReconcile.missing.length,
                paidCount: recipientPreview.count ?? listReconcile.storedCount,
                addresses: listReconcile.missing.join(', '),
            }, 'The published list holds {storedCount} of the {expectedCount} addresses you submitted. The network rejected {rejectedCount}, so this airdrop pays {paidCount}. Rejected: {addresses}.')
            : null;
        const volatileWarning = recipientPreview.volatile
            ? t('screen.AirdropForm.volatileHolderNotice', undefined, 'This airdrop pays current token holders. The holder set is fixed only when the transaction confirms, so the count and final cost can change.')
            : null;
        // Signing waits until the published list has been checked against the submitted addresses.
        const reconcilePendingNotice = reconcilePending
            ? t('screen.AirdropForm.reconcilePendingNotice', undefined, 'Checking the published list against the addresses you submitted before you can sign.')
            : null;
        return {
            ...airdropDecoded,
            warnings: [
                ...(airdropDecoded.warnings || []),
                ...(reconcilePendingNotice ? [reconcilePendingNotice] : []),
                ...(reconcileBlockedMessage ? [reconcileBlockedMessage] : []),
                ...(reconcileWarning ? [reconcileWarning] : []),
                ...(accessListNotice ? [accessListNotice] : []),
                ...(volatileWarning ? [volatileWarning] : []),
            ],
        };
    }, [accessListNotice, airdropDecoded, listReconcile, reconcileBlockedMessage, reconcilePending, recipientPreview.count, recipientPreview.volatile]);
    const airdropLegacyComposed = useMemo(() => (airdropReviewDecoded ? {
        action: 'AIRDROP', chainId, decoded: airdropReviewDecoded,
    } : null), [airdropReviewDecoded, chainId]);

    // Exact decimal math, not a float product. This number prices the
    // preview and its funded twin below gates submit, so an ulp of drift is
    // the difference between a payable drop and one the chain rejects.
    const totalDistribution = useMemo(() => {
        const amt = String(amountPer).trim();
        if (!(Number(amt) > 0)) return null;
        if (recipientPreview.count === null || recipientPreview.count === undefined) return null;
        return multiplyDecimal(amt, String(recipientPreview.count));
    }, [amountPer, recipientPreview.count]);

    // Size Max and the balance check on every listed address, not only the ones the
    // token's access lists admit now (those lists can widen before the airdrop confirms).
    const fundedCount = recipientPreview.listedCount ?? recipientPreview.count;
    const fundedDistribution = useMemo(() => {
        const amt = String(amountPer).trim();
        if (!(Number(amt) > 0)) return null;
        if (fundedCount === null || fundedCount === undefined) return null;
        return multiplyDecimal(amt, String(fundedCount));
    }, [amountPer, fundedCount]);

    // (E2E D-86, second form): the amount field is PER RECIPIENT,
    // so filling the whole balance into it proposes a payout of balance x
    // recipients - N times the total the form itself prints one row below.
    // Same defect and the same shape as Pay dividend's Max, whose divisor
    // was eligible units rather than a recipient count. The payable
    // ceiling is balance / recipients, floored to the token's
    // divisibility so the product can never round back above the balance.
    //
    // For a token-holder list the count is a live preview, not a promise
    // (holders can join before the AIRDROP lands), so this is a ceiling on
    // what is knowable now, exactly like the total distribution beside it.
    const maxPerRecipient = useMemo(
        () => perUnitMax({
            balance: tickAmtBalance,
            eligibleUnits: fundedCount != null ? String(fundedCount) : null,
            divisibility: dropInfo?.divisibility ?? null,
        }),
        [tickAmtBalance, fundedCount, dropInfo],
    );
    const maxPayable = maxPerRecipient !== null && Number(maxPerRecipient) > 0;
    const roundingRemainder = useMemo(() => {
        if (!maxPayable || compareDecimal(amountPer, maxPerRecipient) !== 0) return null;
        if (fundedDistribution === null || tickAmtBalance === null) return null;
        const remainder = subtractDecimalStrings(tickAmtBalance, fundedDistribution);
        return compareDecimal(remainder, '0') === 1 ? remainder : null;
    }, [amountPer, maxPayable, maxPerRecipient, tickAmtBalance, fundedDistribution]);

    const applyImportedRecipients = useCallback((text) => {
        const entries = parseCsvEntries(text);
        const normalized = entries.map(({ value }) => value).join('\n');
        setImportedRecipientEntries({ text: normalized, entries });
        setPasteText(normalized);
    }, []);

    // Recipient CSV and TXT files arrive by drop or by the file picker; both go
    // through the hook's size cap, type check and read-error report.
    const recipientsDrop = useDropZone({
        accept: ['.csv', '.txt', 'text/csv', 'text/plain'],
        readAs: 'text',
        onError: (msg) => setFormError(msg),
        onFile: ({ file, content }) => {
            const text = typeof content === 'string' ? content : '';
            applyImportedRecipients(text);
            setRecipientsFileName(file?.name || '');
        },
    });

    // Removing the file takes its addresses out of the box only while the
    // box still holds exactly what the file loaded; typed edits stay.
    function clearRecipientsFile() {
        if (importedRecipientEntries && pasteText === importedRecipientEntries.text) setPasteText('');
        setImportedRecipientEntries(null);
        setRecipientsFileName('');
    }

    // A tokens file reads like the addresses file (first CSV column, one per
    // line, line numbers kept) and fills the Tokens box, where it can be edited.
    // A line that is not a ticker is named with its line number.
    const ticksDrop = useDropZone({
        accept: ['.csv', '.txt', 'text/csv', 'text/plain'],
        readAs: 'text',
        onError: (msg) => setFormError(msg),
        onFile: ({ file, content }) => {
            const text = typeof content === 'string' ? content : '';
            const entries = parseCsvEntries(text);
            const rows = entries.length > 0 && TICKS_FILE_HEADERS.has(entries[0].value.toLowerCase())
                ? entries.slice(1)
                : entries;
            const normalized = rows.map(({ value }) => value).join('\n');
            setTicksText(normalized);
            setTicksFileText(normalized);
            setTicksFileName(file?.name || '');
            setTicksFileBadLines(rows.filter(
                ({ value }) => tickerReferenceError(value, { allowRef: true }) !== null,
            ));
        },
    });

    // Removing the file takes its tokens out of the box only while the box
    // still holds exactly what the file loaded; typed edits stay.
    function clearTicksFile() {
        if (ticksText === ticksFileText) setTicksText('');
        setTicksFileText('');
        setTicksFileName('');
        setTicksFileBadLines([]);
    }

    // PC-11: the single compose-stage submit handler for all three
    // source modes. 'existing' skips straight to 'review-airdrop' (no
    // LIST leg to review); 'paste' / 'holders' still land on
    // 'review-list' first, exactly as the pre-PC-11 flow did.
    function handleComposeSubmit(event) {
        event.preventDefault();
        // Each attempt bumps the counter; a refusal belongs to the
        // Airdrop section unless it names From, Memo or the fee.
        setReviewAttempt((n) => n + 1);
        setErrorSection('airdrop'); // i18n-ignore: internal state
        const primaryProblems = {
            'airdrop-token': !token.trim() ? t('screen.AirdropForm.pickToken', undefined, 'Pick the token to drop.') : null,
            'airdrop-amount': !String(amountPer).trim()
                ? t('screen.AirdropForm.amountRequired', undefined, 'Per-recipient amount is required.') : amountValidationError,
        };
        if (!formErrors.validate(primaryProblems)) {
            setFormError(null);
            return;
        }
        const feeStop = customFeeReviewStop({ feePick, tiers: feeTiers, estimate: feeCustomEstimate });
        if (feeStop) { setErrorSection('fee'); /* i18n-ignore: internal state */ setFormError(null); formErrors.fail(feeStop.formError, 'form:fee'); return; }
        if (!chainId || !fromAddress) {
            setErrorSection('from'); // i18n-ignore: internal state
            setFormError(null);
            formErrors.fail(t('screen.CreateOrderForm.sourceAddressRequired', undefined, 'Pick a source address first.'), 'form:from');
            return;
        }
        if (!token.trim()) {
            setFormError(t('screen.AirdropForm.tokenRequired', undefined, 'Token is required.'));
            return;
        }
        const tokenError = tickerReferenceError(token, { noun: t('screen.CallbackForm.tokenTicker', undefined, 'Token ticker'), allowRef: true });
        if (tokenError) {
            formErrors.validate({ 'airdrop-token': tokenError });
            return;
        }
        const amt = String(amountPer).trim();
        if (!amt) {
            setFormError(t('screen.AirdropForm.amountRequired', undefined, 'Per-recipient amount is required.'));
            return;
        }
        if (amountValidationError) {
            formErrors.validate({ 'airdrop-amount': amountValidationError });
            return;
        }
        const amountComparison = compareDecimalStrings(amt, '0');
        if (amountComparison !== 1) {
            formErrors.validate({ 'airdrop-amount': amountComparison === null
                ? t('screen.AirdropForm.amountPositiveDecimal', undefined, 'Per-recipient amount must be a positive decimal number.')
                : t('screen.AirdropForm.amountGreaterThanZero', undefined, 'Per-recipient amount must be greater than zero.') });
            return;
        }
        // Keep each payout within the dropped token's on-chain decimal scale.
        const precisionError = tokenAmountPrecisionError(amt, {
            divisibility: dropInfo?.divisibility,
            tick: token,
            noun: t('screen.AirdropForm.amountNoun', undefined, 'Per-recipient amount'),
        });
        if (precisionError) {
            formErrors.validate({ 'airdrop-amount': precisionError });
            return;
        }
        // Stop a drop the balance cannot cover here, not several
        // screens and one broadcast LIST later. Only fires when both the
        // projected total and the balance are known, so an explorer
        // hiccup leaves the form ungated.
        if (fundedDistribution && exceedsBalance(fundedDistribution, tickAmtBalance)) {
            const TICK = token.trim();
            const amountVars = {
                distribution: formatWithThousands(fundedDistribution),
                ticker: TICK,
                balance: formatWithThousands(tickAmtBalance),
                max: formatWithThousands(maxPerRecipient),
            };
            const balanceError = fundedCount === recipientPreview.count
                ? t('screen.AirdropForm.balanceTooLow', {
                    distribution: formatWithThousands(fundedDistribution),
                    ticker: TICK,
                    balance: formatWithThousands(tickAmtBalance),
                    max: formatWithThousands(maxPerRecipient),
                }, 'This pays ~{distribution} {ticker} in total, more than the {balance} {ticker} this address holds.')
                : t('screen.AirdropForm.listedBalanceTooLow', {
                    distribution: amountVars.distribution,
                    ticker: amountVars.ticker,
                    balance: amountVars.balance,
                }, 'Paying every listed address takes ~{distribution} {ticker} in total, more than the {balance} {ticker} this address holds.');
            formErrors.validate({ 'airdrop-amount': maxPayable
                ? t('screen.AirdropForm.balanceTooLowWithMax', { error: balanceError, max: amountVars.max }, '{error} Up to {max} each is payable.')
                : balanceError });
            return;
        }
        if (memo && /[|;]/.test(memo)) {
            setErrorSection('memo'); // i18n-ignore: internal state
            setFormError(t('screen.AirdropForm.memoInvalid', undefined, "Memo can't contain | or ; characters."));
            return;
        }
        const memoError = memoLengthError(memo.trim());
        if (memoError) { setErrorSection('memo'); /* i18n-ignore: internal state */ setFormError(memoError); return; }
        if (sourceMode === 'existing') {
            if (!listActionIndex) {
                setFormError(t('screen.AirdropForm.chooseListFirst', undefined, 'Choose an existing list first.'));
                return;
            }
            if (!/^[1-9]\d*$/.test(listActionIndex)) {
                setFormError(t('screen.AirdropForm.invalidListIndex', undefined, 'The selected list has an invalid action index. Choose the list again.'));
                return;
            }
            if (!existingListDetail || existingListDetail.loading) {
                setFormError(t('screen.AirdropForm.listStillLoading', undefined, 'Still loading the selected list. Try again in a moment.'));
                return;
            }
            if (existingListDetail.unsupported) {
                setFormError(existingListDetail.error);
                return;
            }
            if (existingChainCheckPending) {
                setFormError(t('screen.AirdropForm.listStillChecking', undefined, 'Still checking the selected list addresses. Try again in a moment.'));
                return;
            }
            setFormError(null);
            setStage('review-airdrop'); // i18n-ignore: internal state
            return;
        }
        if (sourceMode === 'holders') {
            // Verify every token name is well formed before counting valid items.
            if (invalidTicks.length > 0) {
                setFormError(t('screen.AirdropForm.invalidTokenNames', { tokens: invalidTicks.join(', ') }, "These don't look like token names: {tokens}"));
                return;
            }
            if (memberTicks.length === 0) {
                setFormError(t('screen.AirdropForm.addToken', undefined, 'Add at least one token.'));
                return;
            }
        } else if (recipientsPending) {
            setFormError(null);
            formErrors.validate({ 'airdrop-recipients': t('screen.AirdropForm.recipientsStillChecking', undefined, 'Still checking the recipient list. Try again in a moment.') });
            return;
        } else if (recipients.valid.length === 0) {
            setFormError(null);
            formErrors.validate({ 'airdrop-recipients': t('screen.AirdropForm.addRecipient', undefined, 'Add at least one valid recipient address.') });
            return;
        }
        // A LIST this wallet could not verify is refused here, before compose,
        // rather than at Approve with a refusal that reads like tampering.
        if (listFit) {
            formErrors.validate({
                [sourceMode === 'holders' ? 'airdrop-holder-ticks' : 'airdrop-recipients']:
                    listTooLargeMessage(listFit, sourceMode === 'holders' ? 'holders' : 'paste'),
            });
            return;
        }
        if (sourceMode === 'paste') setCommittedRecipients(recipients);
        setFormError(null);
        setStage('review-list'); // i18n-ignore: internal state
    }

    const hw = isHwSource(fromAddress);
    const [hwStatus, setHwStatus] = useState('idle');
    const onHwStatusChange = useCallback(({ status }) => setHwStatus(status), []);

    // §20 / Cluster W FOLLOWUP 5: AIRDROP is a multi-phase action. LIST is
    // broadcast first, then the wallet polls for indexer confirmation, then
    // AIRDROP is broadcast referencing the indexed LIST's ACTION_INDEX. The
    // index-wait step is fundamentally incompatible with the watcher-mode
    // contract (the wallet that builds the PSBT is not the wallet that
    // broadcasts it, so it can't observe the broadcast hitting the indexer).
    // Block the form in watcher mode with a redirect rather than ship a
    // partial flow that strands the user mid-LIST.
    const { isWatcherMode } = useWalletMode();

    // (§5.6 slice 2): AIRDROP is two signed transactions, so
    // BOTH legs get their own single-encode confirm round. The recipient-list
    // review stage stays: it is a data review (who gets what), not an encoded-
    // action preview, and the confirm page is what gates each signature.
    // Hardware comes through here too, on both legs.
    const actionConfirm = useActionConfirmFlow({ messaging, walletId });
    const singleEncode = !isWatcherMode;
    const passwordValueRef = useRef('');
    passwordValueRef.current = password;
    const hwDispatch = {
        messaging,
        isHw: hw,
        signerId: fromAddress?.signerId,
        passwordRef: passwordValueRef,
    };
    const submitListConfirmed = useConfirmSubmit({
        ...hwDispatch, software: 'createList', hardware: 'createListHw',
    });
    const submitAirdropConfirmed = useConfirmSubmit({
        ...hwDispatch, software: 'airdropAction', hardware: 'airdropActionHw',
    });
    function sourceDescriptor() {
        return {
            address: fromAddress.address,
            publicKey: fromAddress.publicKey,
            derivationPath: fromAddress.derivationPath,
            addressId: fromAddress.id,
            source: fromAddress.source,
            signerId: fromAddress.signerId,
        };
    }

    // Leg 1: the LIST that names the recipients. On Approve the prebuilt PSBT
    // is signed and the pending-airdrop record is written before the wallet
    // starts polling the indexer for the LIST's ACTION_INDEX.
    async function openListConfirm() {
        const from = sourceDescriptor();
        setSubmitError(null);
        try {
            const res = await actionConfirm.run({
                chainId,
                from,
                actionData: { action: 'LIST', params: listParams },
                encoderOpts: {
                    payFeeInNativeCoin: nativeFee.flag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                },
                onApprove: (prebuiltPsbt) => submitListConfirmed({
                    walletId,
                    chainId,
                    from,
                    params: listParams,
                    payFeeInNativeCoin: nativeFee.flag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                    prebuiltPsbt,
                }),
            });
            const txid = res?.txid || res?.broadcast?.txid;
            // A TRANSIENT post-sign broadcast failure RESOLVES as
            // `queued` rather than throwing. The LIST is signed and waiting in
            // the broadcast queue for the user to send it, but it has
            // no txid yet, so the pending-airdrop record that anchors leg 2
            // cannot be written. Say that, instead of the "did not return a
            // txid" internal that fell out below.
            if (res?.queued) {
                setSubmitError(t('screen.AirdropForm.listQueued', { message: SIGNED_NOT_BROADCAST_MESSAGE }, '{message} Come back and finish the airdrop once the recipient list has confirmed.'));
                return;
            }
            if (!txid) throw new Error(t('screen.AirdropForm.listMissingTxid', undefined, "Recipient list broadcast didn't return a transaction ID."));
            const record = schemasLib.createPendingAirdrop({
                walletId,
                chainId,
                fromAddress: fromAddress.address,
                token: token.trim(),
                amountPer: String(amountPer).trim(),
                recipients: listItems,
                listTxid: txid,
                listType,
                memo: memo.trim() || undefined,
                payFeeInNativeCoin: nativeFee.payFeeInNativeCoin,
            });
            // The list is already on the network, so a failed save of the resume
            // record only costs the resume: the airdrop continues in this window
            // instead of reporting a failed broadcast that invites a second list.
            let savedId = null;
            try {
                await messaging.savePendingAirdrop({ record });
                savedId = record.id;
            } catch { /* continue without a resume record */ }
            setPendingId(savedId);
            setListTxid(txid);
            setPassword('');
            setStage('wait-index'); // i18n-ignore: internal state
        } catch (err) {
            if (isUserRejection(err)) return;
            setSubmitError(submitFailureMessage(err, {
                chainId,
                coinTicker, mandatory: nativeFee.mandatory, fallback: err?.message || t('screen.AirdropForm.listBroadcastFailed', undefined, 'Recipient list broadcast failed.'),
            }));
        }
    }

    // Leg 2: the AIRDROP that references the now-indexed LIST.
    async function openAirdropConfirm() {
        const from = sourceDescriptor();
        setSubmitError(null);
        try {
            const res = await actionConfirm.run({
                chainId,
                from,
                actionData: { action: 'AIRDROP', params: airdropParams },
                encoderOpts: {
                    payFeeInNativeCoin: nativeFee.flag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                },
                onApprove: (prebuiltPsbt) => submitAirdropConfirmed({
                    walletId,
                    chainId,
                    from,
                    params: airdropParams,
                    payFeeInNativeCoin: nativeFee.flag,
                    ...(feePerKb != null ? { feePerKb } : {}),
                    prebuiltPsbt,
                }),
            });
            const txid = res?.txid || res?.broadcast?.txid;
            // Signed, queued, no txid yet (see leg 1). The pending
            // record stays at its current stage, so broadcasting the queued
            // copy from the banner is what completes the airdrop.
            if (res?.queued) {
                setSubmitError(SIGNED_NOT_BROADCAST_MESSAGE);
                return;
            }
            if (!txid) throw new Error(t('screen.AirdropForm.airdropMissingTxid', undefined, "Airdrop broadcast didn't return a transaction ID."));
            setAirdropTxid(txid);
            if (pendingId) {
                try {
                    await messaging.updatePendingAirdrop({
                        id: pendingId,
                        patch: { stage: 'done', airdropTxid: txid },
                    });
                } catch (_err) { /* non-fatal */ }
            }
            setPassword('');
            setStage('done'); // i18n-ignore: internal state
        } catch (err) {
            if (isUserRejection(err)) return;
            setSubmitError(submitFailureMessage(err, {
                chainId,
                coinTicker, mandatory: nativeFee.mandatory, fallback: err?.message || t('screen.AirdropForm.airdropBroadcastFailed', undefined, 'Airdrop broadcast failed.'),
            }));
        }
    }

    async function handleSignList(event) {
        event.preventDefault();
        if (singleEncode) { openListConfirm(); return; }
        if (submitting) return;
        if (!hw && (!signerReady && password.length === 0)) return;
        if (hw && hwStatus !== 'available') return;
        setSubmitting(true);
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
                params: listParams,
                payFeeInNativeCoin: nativeFee.flag,
                ...(feePerKb != null ? { feePerKb } : {}),
            };
            const res = hw
                ? await messaging.createListHw({ ...base, signerId: fromAddress.signerId })
                : await messaging.createList({ ...base, password });
            const txid = res?.txid || res?.broadcast?.txid;
            if (!txid) throw new Error(t('screen.AirdropForm.listMissingTxid', undefined, "Recipient list broadcast didn't return a transaction ID."));
            const record = schemasLib.createPendingAirdrop({
                walletId,
                chainId,
                fromAddress: fromAddress.address,
                token: token.trim(),
                amountPer: String(amountPer).trim(),
                recipients: listItems,
                listTxid: txid,
                listType,
                memo: memo.trim() || undefined,
                payFeeInNativeCoin: nativeFee.payFeeInNativeCoin,
            });
            // The list is already on the network, so a failed save of the resume
            // record only costs the resume: the airdrop continues in this window
            // instead of reporting a failed broadcast that invites a second list.
            let savedId = null;
            try {
                await messaging.savePendingAirdrop({ record });
                savedId = record.id;
            } catch { /* continue without a resume record */ }
            setPendingId(savedId);
            setListTxid(txid);
            setPassword('');
            setStage('wait-index'); // i18n-ignore: internal state
        } catch (err) {
            const isBadPassword = err?.name === 'InvalidPasswordError';
            setSubmitError(
                isBadPassword
                    ? t('composeMessage.incorrectPassword', undefined, 'Incorrect password.')
                    : submitFailureMessage(err, {
                        chainId,
                        coinTicker,
                        mandatory: nativeFee.mandatory,
                        fallback: err?.message || t('screen.AirdropForm.listBroadcastFailed', undefined, 'Recipient list broadcast failed.'),
                    }),
            );
            if (!hw) {
                passwordRef.current?.focus();
                passwordRef.current?.select();
            }
        } finally {
            setSubmitting(false);
        }
    }

    async function handleSignAirdrop(event) {
        event.preventDefault();
        if (sourceMode === 'existing' && existingListDetail?.unsupported) {
            setSubmitError(existingListDetail.error);
            return;
        }
        if (reconcilePending) return;
        if (reconcileBlocked) { setSubmitError(reconcileBlockedMessage); return; }
        if (singleEncode) { openAirdropConfirm(); return; }
        if (submitting) return;
        if (!hw && (!signerReady && password.length === 0)) return;
        if (hw && hwStatus !== 'available') return;
        setSubmitting(true);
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
                params: airdropParams,
                payFeeInNativeCoin: nativeFee.flag,
                ...(feePerKb != null ? { feePerKb } : {}),
            };
            const res = hw
                ? await messaging.airdropActionHw({ ...base, signerId: fromAddress.signerId })
                : await messaging.airdropAction({ ...base, password });
            const txid = res?.txid || res?.broadcast?.txid;
            if (!txid) throw new Error(t('screen.AirdropForm.airdropMissingTxid', undefined, "Airdrop broadcast didn't return a transaction ID."));
            setAirdropTxid(txid);
            if (pendingId) {
                try {
                    await messaging.updatePendingAirdrop({
                        id: pendingId,
                        patch: { stage: 'done', airdropTxid: txid },
                    });
                } catch (err) { /* non-fatal */ }
            }
            setPassword('');
            setStage('done'); // i18n-ignore: internal state
        } catch (err) {
            const isBadPassword = err?.name === 'InvalidPasswordError';
            setSubmitError(
                isBadPassword
                    ? t('composeMessage.incorrectPassword', undefined, 'Incorrect password.')
                    : submitFailureMessage(err, {
                        chainId,
                        coinTicker,
                        mandatory: nativeFee.mandatory,
                        fallback: err?.message || t('screen.AirdropForm.airdropBroadcastFailed', undefined, 'Airdrop broadcast failed.'),
                    }),
            );
            if (!hw) {
                passwordRef.current?.focus();
                passwordRef.current?.select();
            }
        } finally {
            setSubmitting(false);
        }
    }

    async function handleClearPending() {
        if (clearingPending) return;
        setClearingPending(true);
        try {
            if (pendingId) {
                try { await messaging.clearPendingAirdrop({ id: pendingId }); } catch (_) { /* */ }
            }
            onBack();
        } finally {
            setClearingPending(false);
        }
    }

    const headerBack = stage === 'review-list'
        ? () => {
            setSubmitError(null);
            // i18n-ignore: internal state
            setStage('compose');
        }
        : stage === 'review-airdrop' && sourceMode === 'existing'
            ? () => {
                setSubmitError(null);
                // i18n-ignore: internal state
                setStage('compose');
            }
            : onBack;
    const header = (
        <PageHeader
            // A review step's Back returns to compose inside this page.
            nested={headerBack !== onBack}
            onBack={headerBack}
            title={stage === 'review-list' ? (sourceMode === 'holders' ? t('airdrop.title.reviewTokenList') : t('airdrop.title.reviewAddressList'))
                    : stage === 'wait-index' ? t('airdrop.title.waitingForIndex')
                        : stage === 'review-airdrop' ? t('airdrop.reviewAirdrop')
                            : stage === 'done' ? t('airdrop.title.complete')
                                : t('airdrop.title.compose')}
        />
    );
    // A review always opens at its top instead of inheriting how far the
    // form was scrolled; the form keeps its own position for Back.
    const wrap = (children) => (
        <Screen
            variant={variant}
            header={header}
            restoreScroll={stage !== 'review-list' && stage !== 'review-airdrop'}
        >
            {children}
        </Screen>
    );
    // The load error, the loading line, the watcher-mode notice and the
    // wait-for-index and done panels show state rather than take input, so
    // they lay out through ListPage; the compose and review stages use FormPage.
    const wrapState = (children, notices = null) => wrap(
        <ListPage notices={notices}>{children}</ListPage>,
    );

    if (loadError) {
        return wrapState(null, <StatusMessage variant="error">{loadError}</StatusMessage>);
    }
    if (!addressesByChain || !chainId) {
        return wrapState(<p className={styles.hint}>{t('common.loading', undefined, 'Loading…')}</p>);
    }
    if (isWatcherMode) {
        return wrapState(
            <>
                <h2 className={styles.successTitle}>{t('screen.AirdropForm.watcherUnavailable', undefined, 'Not available when another phone signs')}</h2>
                {/* Notes sit in the one warning card, never loose paragraphs. */}
                <WarningCard data-airdrop-watcher-note="">
                    <WarningLine>{t('screen.AirdropForm.watcherUnavailableBody', undefined, "Airdrop is a two-phase action: the wallet broadcasts a recipient-list transaction, waits for the network to confirm it, then broadcasts the airdrop transaction referencing the list. Another phone signs for this wallet, so it can't see the recipient list land on-chain, and this flow can't be split across two phones today.")}</WarningLine>
                    <WarningLine>{t('screen.AirdropForm.watcherAlternative', undefined, 'To author an airdrop, use a wallet that signs on this device and holds the same recovery phrase.')}</WarningLine>
                </WarningCard>
            </>,
        );
    }

    // confirm page, rendered in place of the review stage (the overlay
    // modal didn't fit small/mobile viewports); flow state stays intact.
    if (actionConfirm.open) {
        // The recipient list goes out first; the airdrop then sends the
        // token, its total when the recipient count is known.
        const listLeg = stage === 'review-list';
        const airdropTick = String(airdropParams.TICK || '').toUpperCase();
        const airdropSummary = {
            verb: listLeg ? t('components.confirmSummary.verbCreateList') : t('airdrop.section.airdrop'),
            ...(airdropTick ? { ticker: airdropTick } : {}),
            ...(!listLeg && airdropTick && totalDistribution ? { amount: String(totalDistribution) } : {}),
            direction: listLeg ? 'none' : 'out',
            chainId,
            address: fromAddress?.address,
            ...(!listLeg && otherChainNotice ? { notice: otherChainNotice } : {}),
        };
        return (
            <ActionConfirmScreen
                confirmAction={actionConfirm.confirmAction}
                summary={airdropSummary}
                screenVariant={variant}
                feeEstimate={feeEstimate}
                feeText={feeEstimate?.coinAmount
                    ? t('send.networkFeeValue', { amount: feeEstimate.coinAmount, ticker: coinTicker }, 'Network fee: {amount} {ticker}').trim()
                    : undefined}
                signerReady={signerReady}
                password={password}
                onPasswordChange={setPassword}
                hintClassName={styles.hint}
                // Hardware swaps the password field for the device block
                // and gates Approve on the device being available (§5.1).
                hwSource={hw ? fromAddress : null}
                hwStatus={hwStatus}
                onHwStatusChange={onHwStatusChange}
                chainId={chainId}
                getSignerStatus={messaging.getSignerStatus}
            />
        );
    }

    if (stage === 'done') {
        return wrapState(
            <>
                <h2 className={styles.successTitle}>{t('screen.AirdropForm.sent', undefined, 'Airdrop sent')}</h2>
                {listTxid ? (
                    <>
                        <p className={styles.successLabel}>{t('screen.AirdropForm.recipientListTransaction', undefined, 'Recipient list transaction')}</p>
                        <code className={styles.txid}>{listTxid}</code>
                    </>
                ) : null}
                <p className={styles.successLabel}>{t('screen.AirdropForm.airdropTransaction', undefined, 'Airdrop transaction')}</p>
                <code className={styles.txid}>{airdropTxid}</code>
                <div className={styles.actions}>
                    <Button variant="success" icon={<Icon.CheckIcon />} onClick={handleClearPending} loading={clearingPending}>{t('common.done', undefined, 'Done')}</Button>
                </div>
            </>,
        );
    }

    if (stage === 'wait-index') {
        const minutes = Math.floor(waitElapsed / 60);
        const slow = minutes >= 5;
        return wrapState(
            <>
                <p className={styles.summary}>{listDecoded?.summary}</p>
                <dl className={styles.detailsList}>
                    <dt className={styles.detailsLabel}>{t('screen.AirdropForm.recipientListTransaction', undefined, 'Recipient list transaction')}</dt>
                    <dd className={styles.detailsValue}>
                        <code className={styles.txid}>{listTxid}</code>
                    </dd>
                    <dt className={styles.detailsLabel}>{t('screen.AirdropForm.elapsed', undefined, 'Elapsed')}</dt>
                    <dd className={styles.detailsValue}>
                        {minutes > 0
                            ? t('screen.AirdropForm.elapsedMinutes', { minutes, seconds: waitElapsed % 60 }, '{minutes} min {seconds}s')
                            : t('screen.AirdropForm.elapsedSeconds', { seconds: waitElapsed }, '{seconds}s')}
                    </dd>
                </dl>
                <WarningCard data-airdrop-wait-note="">
                    <WarningLine>{t('screen.AirdropForm.waitingForIndexBody', undefined, "Waiting for the recipient-list transaction to be indexed. Once the explorer assigns an action index, we'll continue to the airdrop step. Safe to close the wallet; we'll resume from Home when you reopen it.")}</WarningLine>
                    {slow ? (
                        <WarningLine>{t('screen.AirdropForm.slowIndexBody', undefined, 'This is taking longer than usual. Typical wait is 1–2 block confirmations. You can leave it running or come back later.')}</WarningLine>
                    ) : null}
                </WarningCard>
                {indexReadError ? (
                    <StatusMessage variant="error">{indexReadError}</StatusMessage>
                ) : null}
                <div className={styles.actions}>
                    <Button variant="ghost" onClick={onBack}>{t('screen.AirdropForm.closeKeepWaiting', undefined, 'Close (keep waiting)')}</Button>
                    <Button variant="danger" onClick={handleClearPending} loading={clearingPending}>{t('screen.AirdropForm.cancelAirdrop', undefined, 'Cancel airdrop')}</Button>
                </div>
            </>,
        );
    }

    if (stage === 'review-list') {
        return (
            <ConfirmActionModal
                phase={submitting || actionConfirm.composing ? 'signing' : 'ready'}
                composed={listLegacyComposed}
                report={null}
                reportLoading={false}
                acknowledged={NO_ACKNOWLEDGMENTS}
                onAcknowledge={() => {}}
                canApprove={!submitting && !actionConfirm.composing}
                onApprove={() => handleSignList({ preventDefault() {} })}
                onReject={() => {
                    setSubmitError(null);
                    // i18n-ignore: internal state
                    setStage('compose');
                }}
                decoded={listReviewDecoded}
                chainLabel={descriptor?.displayName || chainId}
                screenVariant={variant}
                error={submitError}
                sourceAddress={fromAddress?.address}
                nativeTicker={coinTicker}
                credentialsReady
                summary={{
                    verb: t('components.confirmSummary.verbCreateList'),
                    direction: 'none',
                    chainId,
                    address: fromAddress?.address,
                    facts: [
                        {
                            label: recipientPreview.kind === 'tick'
                                ? t('screen.AirdropForm.holdersCurrent', undefined, 'Holders (current, not final)')
                                : t('send.multi.listLabel', undefined, 'Recipients'),
                            value: recipientPreview.loading
                                ? t('screen.AirdropForm.counting', undefined, 'Counting…')
                                : recipientPreview.error
                                    ? t('screen.AirdropForm.unknownWithError', { error: recipientPreview.error }, 'Unknown ({error})')
                                    : recipientPreview.count != null
                                        ? formatWithThousands(recipientPreview.count)
                                        : t('screen.StakingList.unknown', undefined, 'Unknown'),
                        },
                        ...(totalDistribution !== null ? [{
                            label: recipientPreview.volatile
                                ? t('screen.AirdropForm.estimatedDistribution', undefined, 'Estimated distribution')
                                : t('screen.AirdropForm.totalDistribution', undefined, 'Total distribution'),
                            value: `~${formatWithThousands(totalDistribution)} ${token.trim()}`,
                        }] : []),
                        ...(roundingRemainder !== null ? [{
                            label: t('screen.AirdropForm.roundingRemainder', undefined, 'Rounding remainder'),
                            value: t('screen.AirdropForm.remainderAtSource', {
                                amount: formatWithThousands(roundingRemainder),
                                ticker: token.trim(),
                            }, '{amount} {ticker} stays at the source address'),
                        }] : []),
                    ],
                    notice: t('screen.AirdropForm.firstTransactionNotice', { list: listNoun }, 'This is the first of two transactions. After the {list} confirms, you will approve the airdrop.'),
                }}
                networkFee={feeEstimate?.coinAmount ? {
                    amount: String(feeEstimate.coinAmount), ticker: coinTicker, estimate: true,
                } : null}
            />
        );
    }

    if (stage === 'review-airdrop') {
        const airdropTick = String(airdropParams.TICK || '').toUpperCase();
        return (
            <ConfirmActionModal
                phase={submitting || actionConfirm.composing ? 'signing' : 'ready'}
                composed={airdropLegacyComposed}
                report={null}
                reportLoading={false}
                acknowledged={NO_ACKNOWLEDGMENTS}
                onAcknowledge={() => {}}
                canApprove={Boolean(listActionIndex) && !existingReviewPending
                    && !reconcilePending && !reconcileBlocked && !submitting && !actionConfirm.composing
                    && !(sourceMode === 'existing' && existingListDetail?.unsupported)}
                onApprove={() => handleSignAirdrop({ preventDefault() {} })}
                onReject={headerBack}
                decoded={airdropReviewDecoded}
                chainLabel={descriptor?.displayName || chainId}
                screenVariant={variant}
                error={submitError}
                sourceAddress={fromAddress?.address}
                nativeTicker={coinTicker}
                credentialsReady
                summary={{
                    verb: t('airdrop.section.airdrop'),
                    ...(airdropTick ? { ticker: airdropTick } : {}),
                    ...(airdropTick && totalDistribution ? { amount: String(totalDistribution) } : {}),
                    direction: 'out',
                    chainId,
                    address: fromAddress?.address,
                    ...(otherChainNotice ? { notice: otherChainNotice } : {}),
                    facts: [
                        {
                            label: recipientPreview.kind === 'tick'
                                ? t('screen.AirdropForm.holdersCurrent', undefined, 'Holders (current, not final)')
                                : t('send.multi.listLabel', undefined, 'Recipients'),
                            value: recipientPreview.loading
                                ? t('screen.AirdropForm.counting', undefined, 'Counting…')
                                : recipientPreview.error
                                    ? t('screen.AirdropForm.unknownWithError', { error: recipientPreview.error }, 'Unknown ({error})')
                                    : recipientPreview.count != null
                                        ? formatWithThousands(recipientPreview.count)
                                        : t('screen.StakingList.unknown', undefined, 'Unknown'),
                        },
                        ...(roundingRemainder !== null ? [{
                            label: t('screen.AirdropForm.roundingRemainder', undefined, 'Rounding remainder'),
                            value: t('screen.AirdropForm.remainderAtSource', {
                                amount: formatWithThousands(roundingRemainder),
                                ticker: token.trim(),
                            }, '{amount} {ticker} stays at the source address'),
                        }] : []),
                    ],
                }}
                networkFee={feeEstimate?.coinAmount ? {
                    amount: String(feeEstimate.coinAmount), ticker: coinTicker, estimate: true,
                } : null}
            />
        );
    }

    if (sourcePickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('send.fromAddress')}
                walletId={walletId}
                chainId={chainId}
                onChainChange={(cid) => { setChainId(cid); setFromAddressId(null); }}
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
                purpose="send"
                walletId={walletId}
                from={{ chainId, address: fromAddress?.address }}
                // AIRDROP moves token supply; the network coin is not a token.
                kindFilter="tokens"
                kindLocked
                title={t('airdrop.picker.selectToken')}
                onSelect={(sel) => {
                    setToken(String(sel.tick || ''));
                    // Picking a token on ANOTHER chain re-targets the whole
                    // form, so the source address has to be re-defaulted with
                    // it: the default effect below returns early once
                    // fromAddressId is set, so a stale id from the old chain
                    // survives and resolves to nothing on the new one. See the
                    // NetworkField below for what that looks like on screen.
                    // The Token field is live with a preset token
                    // too, so a pick on another chain re-targets the form.
                    if (sel.chainId) {
                        if (sel.chainId !== chainId) setFromAddressId(null);
                        setChainId(sel.chainId);
                    }
                    setTokenPickerOpen(false);
                }}
                onBack={() => setTokenPickerOpen(false)}
            />
        );
    }

    if (holderTicksPickerOpen) {
        return (
            <TokenPicker
                purpose="receive"
                walletId={walletId}
                from={{ chainId, address: fromAddress?.address }}
                // A holder list names tokens; nobody holds the network coin on the token ledger.
                kindFilter="tokens"
                kindLocked
                title={t('airdrop.picker.addToken')}
                onSelect={(sel) => {
                    const tickValue = String(sel.tick || '');
                    if (tickValue) setTicksText((prev) => (prev.trim() ? `${prev}\n${tickValue}` : tickValue));
                    setHolderTicksPickerOpen(false);
                }}
                onBack={() => setHolderTicksPickerOpen(false)}
            />
        );
    }

    if (listPickerOpen) {
        return (
            <ExistingListPickerScreen
                variant={variant}
                messaging={messaging}
                chainId={chainId}
                addresses={currentChainAddresses}
                onSelect={(row) => {
                    setListActionIndex(String(row.action_index));
                    setSelectedListRow(row);
                    setExistingListDetail(null);
                    setListPickerOpen(false);
                }}
                onBack={() => setListPickerOpen(false)}
            />
        );
    }

    // stage === 'compose'
    // A section holding the last refusal gets a key that changes on
    // every attempt, so it reopens even after being closed.
    const sectionErrorKey = (id) => (errorSection === id && formError ? reviewAttempt : 0);
    const recipientsSummary = sourceMode === 'existing'
        ? (listActionIndex ? t('airdrop.summary.existingList') : null)
        : sourceMode === 'holders'
            ? (memberTicks.length ? t('airdrop.summary.holders', { count: memberTicks.length }) : null)
            : (recipients.valid.length ? t('airdrop.summary.addresses', { count: recipients.valid.length }) : null);
    const airdropSummary = joinSummary(
        amountPer && token ? t('airdrop.summary.each', { amount: amountPer, tick: token.trim() }) : (token.trim() || null),
        recipientsSummary,
    );
    const fundingAddresses = (addressesByChain[chainId] || []).filter((a) => a.role !== 'dispenser');
    return wrap(
        <FormFrame
            demoGuard={demoGuard}
            label={t('screen.AirdropForm.formLabel', undefined, 'Token airdrop')}
            onSubmit={handleComposeSubmit}
            errors={formErrors}
            status={formError ? (
                <StatusMessage variant="error">{formError}</StatusMessage>
            ) : null}
            action={(
                <FormAction
                    icon={<Icon.UsersIcon />}
                    loading={existingReviewPending}
                >
                    {sourceMode === 'existing' ? t('airdrop.reviewAirdrop') : t('airdrop.action.reviewRecipients')}
                </FormAction>
            )}
            /* The standard order: From (closed), Airdrop (open: token, amount,
               recipients), Memo (closed), then the Network fee row. A picked
               token decides the network; a pick on another chain moves the form. */
            from={(
                <FromSection
                    {...formSections.bind('from')}
                    chainId={chainId}
                    chainIds={chainsWithAddresses.length ? chainsWithAddresses : (chainId ? [chainId] : [])}
                    chainRegistry={chainRegistry}
                    // Clearing the source address with the chain is load-
                    // bearing, not tidiness: the default effect above returns
                    // early while fromAddressId is set (so an explicit pick is
                    // not clobbered by an unrelated address refresh), which
                    // means a chain switch leaves an id belonging to the OLD
                    // chain. It resolves to nothing on the new one, and the
                    // form then renders "No address on this chain. Use Receive
                    // to generate one first." over a wallet that has plenty.
                    // Same shape as ListCreateForm / ControllerBindForm, which
                    // have always reset here.
                    onNetworkChange={(cid) => { setChainId(cid); setFromAddressId(null); }}
                    lockNetwork={Boolean(token.trim())}
                    networkHelp={t('airdrop.from.networkHelp')}
                    address={fromAddress?.address || null}
                    onOpenPicker={() => setSourcePickerOpen(true)}
                    pickerLabel={t('send.source.choose')}
                    addressHelp={t('airdrop.from.addressHelp')}
                    revealKey={sectionErrorKey('from')}
                    // Only when this network truly has no funding address: the
                    // default source resolves in an effect after the list lands.
                    missing={fundingAddresses.length === 0 ? (
                        <FormNotice variant="error">
                            {t('send.source.noAddress')}
                        </FormNotice>
                    ) : null}
                />
            )}
            fee={(
                <FeeSection
                    {...formSections.bind('fee')}
                    chainId={chainId}
                    coinTicker={coinTicker}
                    tiers={feeTiers}
                    value={feePick}
                    onChange={setFeePick}
                    customEstimate={feeCustomEstimate}
                    revealKey={sectionErrorKey('fee')}
                    fees={{
                        quote: protocolFeeQuote,
                        pending: protocolFeePending,
                        nativeFeeProps: nativeFee.toggleProps,
                    }}
                />
            )}
        >
            <FormSection
                id="airdrop"
                title={t('airdrop.section.airdrop')}
                icon={Icon.UsersIcon}
                {...formSections.bind('airdrop')}
                revealKey={sectionErrorKey('airdrop')}
                summary={airdropSummary || null}
            >
            {/* Always the standard Token field, even when the token arrives
                already chosen; the preset token simply fills it. */}
            {(
                <TokenField
                    id="airdrop-token"
                    label={t('screen.AirdropForm.tokenToDrop', undefined, 'Token to drop')}
                    help={t('screen.AirdropForm.tokenToDropHelp', undefined, 'The token sent to every recipient. Only tokens available to send from this wallet are listed.')}
                    value={token && chainId ? { chainId, tick: token } : null}
                    onOpenPicker={() => setTokenPickerOpen(true)}
                />
            )}
            {gatedDropNotice.gated ? (
                <FormNotice variant="warning" role="alert">
                    {gatedTickWarningCopy(token, 'airdrop recipients')}
                </FormNotice>
            ) : null}
            <AmountField
                id="airdrop-amount"
                label={t('screen.AirdropForm.amountNoun', undefined, 'Per-recipient amount')}
                help={t('screen.AirdropForm.amountHelp', undefined, 'Amount sent to each address (or, for a token-holder list, each holder).')}
                amount={amountPer}
                tick={token}
                divisibility={dropInfo?.divisibility}
                onValidationError={setAmountValidationError}
                onAmountFieldChange={(rawValue) => {
                    const stripped = String(rawValue).replace(/,/g, '');
                    if (stripped !== '' && !/^\d*\.?\d*$/.test(stripped)) return;
                    setAmountPer(stripped);
                }}
                onMax={maxPayable ? () => setAmountPer(maxPerRecipient) : undefined}
                maxDisabled={!maxPayable}
                balanceText={tickAmtBalance != null && (token)
                    ? (maxPayable
                        ? t('screen.AirdropForm.balanceWithMax', {
                            balance: formatWithThousands(tickAmtBalance),
                            ticker: String(token),
                            max: formatWithThousands(maxPerRecipient),
                        }, '{balance} {ticker} available · up to {max} each')
                        : t('screen.CreateOrderForm.balanceAvailable', {
                            balance: formatWithThousands(tickAmtBalance),
                            ticker: String(token),
                        }, '{balance} {ticker} available'))
                    : null}
            />

            <Select
                label={t('screen.AirdropForm.airdropTo', undefined, 'Airdrop to')}
                value={sourceMode}
                onChange={(e) => {
                    const next = /** @type {'paste' | 'existing' | 'holders'} */ (e.target.value);
                    setSourceMode(next);
                    // Compose is the only stage these can be set from, so
                    // resetting on every mode change keeps a stale pick
                    // from a previous mode out of the AIRDROP params.
                    setListActionIndex(null);
                    setExistingListDetail(null);
                    setSelectedListRow(null);
                }}
                help={sourceMode === 'paste'
                    ? t('screen.AirdropForm.addressesModeHelp', undefined, 'Enter or upload addresses; publishes a new address list, then airdrops to it.')
                    : sourceMode === 'existing'
                        ? t('screen.AirdropForm.existingModeHelp', undefined, "Pick a list you've already published (address or token) and airdrop straight to it; no new list gets created. A token list pays every current holder of each listed token; the holder set is only fixed when the airdrop confirms on-chain, so its count is an estimate.")
                        : t('screen.AirdropForm.holdersModeHelp', undefined, 'Pick one or more tokens; publishes a new token list, then airdrops to every current holder of those tokens.')}
            >
                <Select.Option value="paste" icon={<Icon.AddressIcon />}>{t('home.addresses', undefined, 'Addresses')}</Select.Option>
                <Select.Option value="existing" icon={<Icon.ListIcon />}>{t('screen.AirdropForm.existingList', undefined, 'Existing list')}</Select.Option>
                <Select.Option value="holders" icon={<Icon.UsersIcon />}>{t('screen.AirdropForm.tokenHolders', undefined, 'Token holders')}</Select.Option>
            </Select>
            {roundingRemainder !== null ? (
                <p className={styles.hint}>{t('screen.AirdropForm.roundingRemainderBody', {
                    amount: formatWithThousands(roundingRemainder),
                    ticker: token.trim(),
                    places: dropInfo?.divisibility ?? 8,
                    suffix: (dropInfo?.divisibility ?? 8) === 1 ? '' : 's',
                }, 'Rounding remainder: {amount} {ticker} stays at the source address because the per-recipient amount is limited to {places} decimal place{suffix}.')}</p>
            ) : null}

            {sourceMode === 'paste' ? (
                <>
                    <div
                        {...recipientsDrop.rootProps}
                        data-drop-active={recipientsDrop.isDragOver ? 'true' : 'false'}
                    >
                        <Textarea
                            id="airdrop-recipients"
                            label={t('send.multi.listLabel', undefined, 'Recipients')}
                            help={t('screen.AirdropForm.recipientsHelp', undefined, 'Enter or upload the recipient addresses for this airdrop. A new address list is published first, then the airdrop is sent to that list.')}
                            value={pasteText}
                            onChange={(e) => {
                                setImportedRecipientEntries(null);
                                setPasteText(e.target.value);
                            }}
                            placeholder={recipientsDrop.isDragOver
                                ? t('screen.AirdropForm.dropFileHere', undefined, 'Drop the CSV / TXT file here')
                                : t('screen.AirdropForm.addressesPlaceholder', undefined, 'Enter addresses, one per line or comma-separated.')}
                            rows={8}
                            spellCheck={false}
                            autoCapitalize="off"
                            autoCorrect="off"
                            autoComplete="off"
                        />
                    </div>
                    {/* The standard file field; the drop-zone hook keeps its
                        size cap, type check and read for both the dialog and
                        a drop on the field. */}
                    <FileField
                        label={t('airdrop.file.label')}
                        help={t('airdrop.file.help')}
                        optional
                        inputLabel={t('airdrop.file.inputLabel')}
                        fileName={recipientsFileName}
                        drop={recipientsDrop}
                        onClear={clearRecipientsFile}
                    />

                    {pasteText.trim() ? (
                        <p className={styles.hint}>
                            {t('screen.AirdropForm.recipientSummary', {
                                valid: recipients.valid.length,
                                duplicates: recipients.duplicates,
                                invalid: recipients.invalid.length,
                                hasTotal: totalDistribution !== null ? 'yes' : 'no',
                                total: totalDistribution !== null ? formatWithThousands(totalDistribution) : '',
                                ticker: token.trim() || t('screen.AirdropForm.defaultToken', undefined, 'TOKEN'),
                            }, '{valid, plural, one {# valid address} other {# valid addresses}}{duplicates, plural, =0 {} one { · # duplicate removed} other { · # duplicates removed}}{invalid, plural, =0 {} other { · # invalid skipped}}{hasTotal, select, yes { · total ~{total} {ticker}} other {}}')}
                        </p>
                    ) : null}

                    {/* One airdrop's LIST is capped in bytes, so the note names how
                        many of THESE addresses fit and offers to keep that many. */}
                    {listFit && sourceMode === 'paste' ? (
                        <FieldNote
                            variant="warning"
                            testId="airdrop-list-too-large"
                            action={(
                                <Button type="button" variant="secondary" onClick={keepFirstListBatch}>
                                    {t('screen.AirdropForm.keepFirstAddresses', { count: formatWithThousands(String(listFit.fits)) }, 'Keep the first {count} addresses')}
                                </Button>
                            )}
                        >
                            <p>{listTooLargeMessage(listFit, 'paste')}</p>
                        </FieldNote>
                    ) : null}
                    {setAsideRecipients.length > 0 ? (
                        <FieldNote
                            variant="info"
                            testId="airdrop-set-aside"
                            action={(
                                <CopyButton
                                    value={setAsideRecipients.join('\n')}
                                    label={t('screen.AirdropForm.copyOther', { count: formatWithThousands(String(setAsideRecipients.length)) }, 'Copy the other {count}')}
                                    appearance="outlined"
                                />
                            )}
                        >
                            <p>{t('screen.AirdropForm.setAsideBody', {
                                count: formatWithThousands(String(setAsideRecipients.length)),
                                countRaw: setAsideRecipients.length,
                            }, '{countRaw, plural, one {{count} more address was} other {{count} more addresses were}} set aside for another airdrop. Copy them before leaving this screen.')}</p>
                        </FieldNote>
                    ) : null}

                    {recipients.invalid.length > 0 ? (
                        <div className={styles.hint}>
                            <Button
                                type="button"
                                className={styles.back}
                                icon={showInvalid ? <Icon.EyeOffIcon /> : <Icon.EyeIcon />}
                                onClick={() => setShowInvalid((s) => !s)}
                            >
                                {showInvalid
                                    ? t('screen.AirdropForm.hideInvalid', { count: recipients.invalid.length }, 'Hide {count} invalid')
                                    : t('screen.AirdropForm.showInvalid', { count: recipients.invalid.length }, 'Show {count} invalid')}
                            </Button>
                            {showInvalid ? (
                                <ul>
                                    {(recipients.invalidLines || recipients.invalid.map((address, index) => ({
                                        address,
                                        line: index + 1,
                                    }))).map(({ address, line }) => (
                                        <li key={`${line}:${address}`}>
                                            {t('airdrop.ticksFile.badLine', { line }, 'Line {line}:')} <code>{address}</code>
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                        </div>
                    ) : null}

                    {/* A well-formed address for the wrong chain is not a
                        typo, and calling it "invalid" hides what went wrong. Name
                        it, and name the chain this airdrop pays on. */}
                    {recipients.wrongNetwork.length > 0 ? (
                        <FieldNote variant="warning" role="alert">
                            <p>{t('screen.AirdropForm.wrongNetworkBody', {
                                count: recipients.wrongNetwork.length,
                            }, "{count, plural, one {# address is for another network and was skipped because this airdrop can't deliver to it} other {# addresses are for another network and were skipped because this airdrop can't deliver to them}}.")}</p>
                            <DiagnosticDetails
                                summary={t('screen.AirdropForm.skippedAddresses', { count: recipients.wrongNetwork.length }, 'Skipped addresses ({count})')}
                                keepAddresses
                                items={recipients.wrongNetwork.map((address) => ({
                                    subject: address,
                                    message: t(
                                        'screen.pinned03.notActiveNetwork',
                                        undefined,
                                        "Doesn't belong to the active network.",
                                    ),
                                }))}
                            />
                        </FieldNote>
                    ) : null}

                    {/* A ^<index> entry is an address reference, not a typo. This
                        form needs the address itself, so say that instead of "invalid". */}
                    {addressRefs.length > 0 ? (
                        <FieldNote variant="warning" role="alert">
                            <p>{addressReferenceNote(addressRefs.length)}</p>
                            <DiagnosticDetails
                                summary={t('screen.AirdropForm.addressReferences', { count: addressRefs.length }, 'Address references ({count})')}
                                keepAddresses
                                items={addressRefs.map((ref) => ({
                                    subject: ref,
                                    message: ADDRESS_REFERENCE_ITEM_MESSAGE,
                                }))}
                            />
                        </FieldNote>
                    ) : null}
                </>
            ) : null}

            {sourceMode === 'holders' ? (
                <>
                    <Textarea
                        id="airdrop-holder-ticks"
                        label={t('screen.AirdropForm.tokensLabel', undefined, 'Tokens (one per line)')}
                        help={t('screen.AirdropForm.tokensHelp', undefined, 'Enter one token ticker per line. A new token list is published first, then the airdrop is sent to every current holder of those tokens. A wallet holding several listed tokens is paid once. The holder set is fixed only when the airdrop confirms, so the count is a preview.')}
                        value={ticksText}
                        onChange={(e) => {
                            setTicksText(e.target.value);
                            setTicksFileBadLines([]);
                        }}
                        rows={6}
                        spellCheck={false}
                        autoCapitalize="off"
                        placeholder={t('components.tickItemsEditor.tick1Tick2', undefined, 'TICK1\nTICK2')}
                    />
                    <FileField
                        label={t('airdrop.ticksFile.label')}
                        help={t('airdrop.ticksFile.help')}
                        optional
                        inputLabel={t('airdrop.ticksFile.inputLabel')}
                        fileName={ticksFileName}
                        drop={ticksDrop}
                        onClear={clearTicksFile}
                    />
                    {ticksFileBadLines.length > 0 ? (
                        <div className={styles.hint} data-testid="airdrop-ticks-file-bad-lines">
                            {t('airdrop.ticksFile.badLines', { count: ticksFileBadLines.length })}
                            <ul>
                                {ticksFileBadLines.map(({ value, line }) => (
                                    <li key={`${line}:${value}`}>
                                        {t('airdrop.ticksFile.badLine', { line })} <code>{value}</code>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ) : null}
                    <div className={styles.tokenPickerRow}>
                        <Button
                            type="button"
                            variant="ghost"
                            block
                            icon={<Icon.PlusIcon />}
                            onClick={() => setHolderTicksPickerOpen(true)}
                        >
                            {t('screen.AirdropForm.addFromPicker', undefined, 'Add from token picker')}
                        </Button>
                    </div>
                    {memberTicks.length > 0 ? (
                        <p className={styles.hint}>{t('screen.AirdropForm.tokenHolderSummary', {
                            count: memberTicks.length,
                            status: holderPreview.loading
                                ? t('screen.AirdropForm.countingHolders', undefined, 'counting holders…')
                                : holderPreview.error
                                    ? holderPreview.error
                                    : holderPreview.total != null
                                        ? t('screen.AirdropForm.holdersRightNow', {
                                            count: Number(holderPreview.total),
                                            formattedCount: formatWithThousands(holderPreview.total),
                                        }, '{count, plural, one {~{formattedCount} holder right now} other {~{formattedCount} holders right now}}')
                                        : '',
                        }, '{count, plural, one {# token} other {# tokens}} · {status}')}</p>
                    ) : null}
                    {invalidTicks.length > 0 ? (
                        <p className={styles.hint}>{t('screen.AirdropForm.invalidTokenNames', { tokens: invalidTicks.join(', ') }, "These don't look like token names: {tokens}")}</p>
                    ) : null}
                </>
            ) : null}

            {sourceMode === 'existing' ? (
                <>
                    <ListField
                        label={t('confirmStandard.fact.list', undefined, 'List')}
                        help={t('screen.AirdropForm.listHelp', undefined, 'The published list to airdrop to. Pick one in the list picker.')}
                        placeholder={t('issue.listNoneSet', undefined, 'None set')}
                        valueText={pickedListText(listActionIndex, {
                            index: String(listActionIndex ?? ''),
                            name: existingListDetail?.label || existingListDetail?.name
                                || selectedListRow?.label || selectedListRow?.name || null,
                        })}
                        onOpenPicker={() => setListPickerOpen(true)}
                    />
                    {existingListDetail?.unsupported ? (
                        <p className={styles.hint}>{existingListDetail.error}</p>
                    ) : existingListDetail?.error ? (
                        <p className={styles.hint}>{t('screen.AirdropForm.listLoadError', { error: existingListDetail.error }, "Couldn't load this list: {error}")}</p>
                    ) : existingListDetail?.kind === 'tick' ? (
                        // Live values only (U57); what a token list pays and why
                        // the count is an estimate is the Airdrop to tip.
                        <p className={styles.hint}>{t('screen.AirdropForm.existingTokenListSummary', {
                            tokens: existingListDetail.items.join(', '),
                            status: holderPreview.loading
                                ? t('screen.AirdropForm.countingHolders', undefined, 'counting holders…')
                                : holderPreview.error
                                    ? holderPreview.error
                                    : holderPreview.total != null
                                        ? t('screen.AirdropForm.holdersRightNow', {
                                            count: Number(holderPreview.total),
                                            formattedCount: formatWithThousands(holderPreview.total),
                                        }, '{count, plural, one {~{formattedCount} holder right now} other {~{formattedCount} holders right now}}')
                                        : '',
                        }, 'Token list: {tokens} · {status}')}</p>
                    ) : existingListDetail?.kind === 'address' ? (
                        <p className={styles.hint}>{t('screen.AirdropForm.addressesOnList', {
                            count: existingListDetail.items.length,
                        }, '{count, plural, one {# address} other {# addresses}} on this list.')}</p>
                    ) : null}
                </>
            ) : null}

            <DiagnosticDetails
                summary={t('screen.AirdropForm.holderCountDetails', { count: holderPreview.failures.length }, 'Holder count details ({count})')}
                items={holderPreview.failures}
                className={styles.hint}
            />
            {holderPreview.failures.length > 0 ? (
                <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setHolderPreviewRetry((attempt) => attempt + 1)}
                    disabled={holderPreview.loading}
                >
                    {t('screen.AirdropForm.retryHolderCounts', undefined, 'Retry holder counts')}
                </Button>
            ) : null}
            </FormSection>

            {/* Memo is its own optional section, closed, holding only the
                memo: the section title names the field and carries its count. */}
            <MemoSection
                {...formSections.bind('memo')}
                revealKey={sectionErrorKey('memo')}
                maxLength={MAX_MEMO_LENGTH}
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
            />
        </FormFrame>,
    );
}

/**
 * Why a list is too large for one airdrop, with the count of THESE items that
 * fit, since the limit is in bytes and address lengths vary.
 *
 * @param {{ fits: number, total: number, batches: number|null }} fit
 * @param {'paste' | 'holders'} mode
 * @returns {string}
 */
function listTooLargeMessage({ fits, total, batches }, mode) {
    const vars = {
        total,
        totalFormatted: formatWithThousands(String(total)),
        fits,
        fitsFormatted: formatWithThousands(String(fits)),
        batches: batches || 0,
        batchesFormatted: batches ? formatWithThousands(String(batches)) : '',
    };
    if (mode === 'holders') {
        return batches && batches > 1
            ? t('screen.AirdropForm.tokenListTooLargeBatches', {
                total: vars.total,
                totalFormatted: vars.totalFormatted,
                fits: vars.fits,
                fitsFormatted: vars.fitsFormatted,
                batchesFormatted: vars.batchesFormatted,
            }, 'This airdrop lists {total, plural, one {{totalFormatted} token} other {{totalFormatted} tokens}}, more than this wallet can verify in one airdrop: up to {fitsFormatted} of these fit. Split it into {batchesFormatted} airdrops of up to {fits, plural, one {{fitsFormatted} token} other {{fitsFormatted} tokens}} each.')
            : t('screen.AirdropForm.tokenListTooLarge', {
                total: vars.total,
                totalFormatted: vars.totalFormatted,
                fitsFormatted: vars.fitsFormatted,
            }, 'This airdrop lists {total, plural, one {{totalFormatted} token} other {{totalFormatted} tokens}}, more than this wallet can verify in one airdrop: up to {fitsFormatted} of these fit. Split it into several smaller airdrops.');
    }
    return batches && batches > 1
        ? t('screen.AirdropForm.addressListTooLargeBatches', {
            total: vars.total,
            totalFormatted: vars.totalFormatted,
            fits: vars.fits,
            fitsFormatted: vars.fitsFormatted,
            batchesFormatted: vars.batchesFormatted,
        }, 'This airdrop lists {total, plural, one {{totalFormatted} address} other {{totalFormatted} addresses}}, more than this wallet can verify in one airdrop: up to {fitsFormatted} of these fit. Split it into {batchesFormatted} airdrops of up to {fits, plural, one {{fitsFormatted} address} other {{fitsFormatted} addresses}} each.')
        : t('screen.AirdropForm.addressListTooLarge', {
            total: vars.total,
            totalFormatted: vars.totalFormatted,
            fitsFormatted: vars.fitsFormatted,
        }, 'This airdrop lists {total, plural, one {{totalFormatted} address} other {{totalFormatted} addresses}}, more than this wallet can verify in one airdrop: up to {fitsFormatted} of these fit. Split it into several smaller airdrops.');
}

// Resolve the ACTION_INDEX from whatever shape the explorer returns.
// Normalizes messaging.getListsForSource's response into a row array;
// same shape MyLists.jsx's extractRows already handles.
function extractListRows(resp) {
    if (!resp) return [];
    if (Array.isArray(resp)) return resp;
    if (Array.isArray(resp.data)) return resp.data;
    if (Array.isArray(resp.rows)) return resp.rows;
    return [];
}

/**
 * PC-11 'existing' mode picker: fans `messaging.getListsForSource` out
 * over every address the wallet holds on `chainId` (same shape MyLists
 * uses across every chain), merges + de-dupes by action_index, and reads
 * list details in a bounded queue so each row can name its current members.
 * Deliberately narrower than MyLists (no search/network filter): the form
 * already knows the chain, and the picker only answers "which list".
 *
 * @param {object} props
 * @param {'full' | 'compact'} props.variant
 * @param {{
 *   getListsForSource: (req: { chainId: string, address: string }) => Promise<unknown>,
 *   getListByActionIndex?: (req: { chainId: string, actionIndex: string }) => Promise<unknown>,
 * }} props.messaging
 * @param {string} props.chainId
 * @param {any[]} props.addresses   the wallet's own addresses on chainId
 * @param {(row: any) => void} props.onSelect
 * @param {() => void} props.onBack
 */
function ExistingListPickerScreen({ variant, messaging, chainId, addresses, onSelect, onBack }) {
    const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
    const [loadAttempt, setLoadAttempt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        setRows(null);
        setLoadError(null);
        const addrList = (addresses || []).map((a) => a.address);
        if (addrList.length === 0) {
            setRows([]);
            return undefined;
        }
        Promise.all(addrList.map((addr) => Promise.resolve()
            .then(() => messaging.getListsForSource({ chainId, address: addr }))
            .then((resp) => ({ rows: extractListRows(resp), error: null }))
            .catch((error) => ({ rows: [], error }))))
            .then(async (results) => {
                if (cancelled) return;
                const merged = results.flatMap((result) => result.rows);
                const seen = new Set();
                let uniq = merged.filter((row) => {
                    const key = String(row.action_index ?? row.tx_hash ?? JSON.stringify(row));
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
                // Rejected lists cannot receive an airdrop and must not be
                // offered as a choice. Pending lists remain selectable.
                uniq = uniq.filter((row) => !row.status
                    || ['valid', 'pending'].includes(String(row.status).trim().toLowerCase()));
                uniq.sort((a, b) => Number(b.block_index || 0) - Number(a.block_index || 0));
                const failed = results.find((result) => result.error);
                if (failed && uniq.length === 0) {
                    setLoadError(readFailureMessage(failed.error, t('screen.AirdropForm.loadListsAction', undefined, 'load your lists')));
                    return;
                }
                if (typeof messaging.getListByActionIndex !== 'function') {
                    setRows(uniq);
                    return;
                }

                const detailed = new Array(uniq.length);
                let cursor = 0;
                const readNext = async () => {
                    while (cursor < uniq.length && !cancelled) {
                        const position = cursor;
                        cursor += 1;
                        const row = uniq[position];
                        try {
                            // Limit simultaneous explorer reads so a wallet with
                            // many lists does not trip the service rate limit.
                            // eslint-disable-next-line no-await-in-loop
                            const detail = await messaging.getListByActionIndex({
                                chainId,
                                actionIndex: String(row.action_index),
                            });
                            detailed[position] = {
                                ...row,
                                ...(detail && typeof detail === 'object' ? detail : {}),
                                action_index: row.action_index,
                            };
                        } catch {
                            detailed[position] = row;
                        }
                    }
                };
                await Promise.all(Array.from(
                    { length: Math.min(LIST_DETAIL_CONCURRENCY, uniq.length) },
                    readNext,
                ));
                if (!cancelled) setRows(detailed);
            });
        return () => { cancelled = true; };
    }, [chainId, addresses, messaging, loadAttempt]);

    useEffect(() => {
        if (!rows || loadAttempt > 0) return undefined;
        const timer = setTimeout(() => setLoadAttempt(1), OWNED_LIST_REVALIDATE_MS);
        return () => clearTimeout(timer);
    }, [rows, loadAttempt]);

    // A picker inside the Airdrop form: Back closes it in place.
    const header = <PageHeader nested onBack={onBack} title={t('airdrop.picker.chooseList')} />;
    const wrap = (children) => (
        <Screen variant={variant} header={header}>
            <ListPage>{children}</ListPage>
        </Screen>
    );

    if (loadError) {
        return wrap(
            <StatusMessage
                variant="error"
                recovery={{ label: t('vaultUnavailable.actions.retry.title', undefined, 'Try again'), onAction: () => setLoadAttempt((value) => value + 1) }}
            >
                {loadError}
            </StatusMessage>,
        );
    }
    if (!rows) return wrap(<p className={styles.hint}>{t('components.listPickerScreen.loadingLists', undefined, 'Loading lists…')}</p>);
    if (rows.length === 0) {
        return wrap(
            <EmptyState
                title={t('components.listPickerScreen.noPublishedListsYet', undefined, 'No published lists yet')}
                body={t('screen.AirdropForm.noPublishedListsBody', undefined, 'Address and token lists published from this network appear here.')}
            />,
        );
    }
    return wrap(
        <ul className={pickerStyles.abList}>
            {rows.map((row) => {
                const isTick = String(row.type) === '1';
                const text = existingListRowText(row);
                return (
                    <li key={String(row.action_index)}>
                        <ListRow
                            type="button"
                            className={pickerStyles.abRow}
                            onClick={() => onSelect(row)}
                            aria-label={text}
                            leading={isTick ? <Icon.TokenListIcon /> : <Icon.UsersIcon />}
                            title={text}
                        />
                    </li>
                );
            })}
        </ul>,
    );
}
