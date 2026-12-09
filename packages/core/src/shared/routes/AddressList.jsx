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
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { AddressText, Button, ChainBadge, Checkbox, EmptyState, FormNotice, FormPage, Icon, Input, ListPage, ListRow, MultisigBadge, NetworkField, PageHeader, Screen, SectionHeader, Select, Skeleton, StatusMessage, useFormErrors } from '@xchain-wallet/core/ui';
import { registry as registryLib, flows as flowsLib } from '@xchain-wallet/core';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { isDemoWallet } from '../../flows/demoMode.js';
import { NetworkFilterDropdown } from '../components/NetworkFilterDropdown.jsx';
import { ListFilterMenu } from '../components/ListFilterMenu.jsx';
import { IconSelect } from '../../ui/IconSelect.jsx';
import { ConfirmModal } from '../components/ConfirmModal.jsx';
import { useConfirmModal } from '../hooks/useConfirmModal.js';
import { useToast } from '../components/ToastHost.jsx';
import { AddAddressModal, addressTypeHint } from './AddAddressModal.jsx';
import { coinFromChainId, formatAmount, fiatValue, formatFiat } from '../components/BalanceList.jsx';
import { useSettings } from '../hooks/useSettings.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { titleCase } from '../utils/titleCase.js';
import { offeredAddressType } from '../utils/supportedAddressTypes.js';
import { useSupportedAddressTypes } from '../hooks/useSupportedAddressTypes.js';
import { addressTypeLabel } from '../utils/addressTypeLabel.js';
import { recordLastUsedChain } from '../chainSelection.js';
import { useBalancesHidden } from '../hooks/useBalancesHidden.js';
import { t } from '../../i18n/index.js';
import { BackupAfterKeyImportPrompt } from '../components/BackupAfterKeyImportPrompt.jsx';
import '../../i18n/locales/en/addressList.js';
import '../../i18n/locales/en/history.js';
import '../../i18n/locales/en/importWallet.js';
import '../../i18n/locales/en/receive.js';
import '../../i18n/locales/en/routes.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/settings.js';
import '../../i18n/locales/en/confirmStandard.js';
import '../../i18n/locales/en/ui.js';
import '../../i18n/locales/en/screens/g02b.js';
import '../../i18n/locales/en/screens/g13.js';
import '../../i18n/locales/en/screens/pinned16.js';
import { useSignerReady } from '../hooks/useSignerReady.js';
import { useRecordRevision } from '../hooks/useRecordRevision.js';
import { useProtectedScreen } from '../utils/screenGuard.js';
import { tickerForCoin, tickerForDescriptor } from '../../registry/coinTicker.js';
import { explorerPageUrl } from '../utils/explorerLinks.js';
// View Address, the detail branch: this list owns its data and writes.
import { AddressDetail } from './AddressDetail.jsx';
import styles from './History.module.css';
import local from './AddressList.module.css';

// The coin families the shared filter's network picker offers.
const NETWORK_FAMILIES = ['bitcoin', 'litecoin', 'dogecoin'];
import wifStyles from './AddressList.wif.module.css';

const chainRegistry = registryLib.defaultRegistry();
const ADDRESS_WINDOW_SIZE = 100;

// D-64: the WIF field's placeholder was a fixed "L1aW…" - a Bitcoin MAINNET
// key - shown unchanged on every chain, so the only format hint the screen
// offered was wrong on testnet and regtest, which is where a user is most
// likely to be pasting an unfamiliar key. Derived from the descriptor's own
// `wifVersionByte` rather than a per-chain table, so a chain added later
// cannot pick up a stale hint. The characters are the base58 encodings a
// 38-byte (compressed) or 37-byte (uncompressed) payload can begin with.
const WIF_PREFIX_BY_VERSION = {
    0x80: 'K, L or 5',      // bitcoin mainnet
    0xef: 'c or 9',         // bitcoin / litecoin / dogecoin test + regtest
    0xb0: 'T or 6',         // litecoin mainnet
    0x9e: 'Q or 6',         // dogecoin mainnet
    0xf1: 'c or 9',         // dogecoin testnet
};

/**
 * "starts with ..." hint for a chain's WIF keys, or null when the chain
 * declares a version byte we have no encoding for (the field then falls back
 * to generic copy rather than showing a wrong example).
 *
 * @param {{ wifVersionByte?: number } | null | undefined} descriptor
 * @returns {string | null}
 */
export function wifPrefixHint(descriptor) {
    const v = descriptor?.wifVersionByte;
    return typeof v === 'number' ? (WIF_PREFIX_BY_VERSION[v] || null) : null;
}

const isDerivedSource = (source) => source === 'hd' || isDeviceAddressSource(source);

/**
 * Confirm-dialog copy for deleting one address, built only from what the
 * list already holds: the record's source, the cached balances, the
 * dispenser tag, the active pointer and how many addresses the chain has
 * left. A derived key is described truthfully: it is not lost, and it
 * comes back through Generate, which re-derives the lowest missing index
 * before allocating a new one. An imported key really is gone.
 *
 * @param {object} opts
 * @param {{ source?: string, derivationPath?: string | null, role?: string } | null | undefined} opts.record
 * @param {string[]} [opts.holdings]   formatted non-zero balances ("0.5 DOGE", "1,000 XCP")
 * @param {'loading'|'loaded'|'failed'} [opts.balanceStatus] whether cached balances are trustworthy
 * @param {boolean} [opts.hidden]      Privacy Mode: say funds exist without the amounts
 * @param {boolean} [opts.active]      this is the chain's active address
 * @param {boolean} [opts.last]        this is the chain's only address in the wallet
 * @returns {string}
 */
export function deleteAddressMessage({ record, holdings = [], balanceStatus = 'loaded', hidden = false, active = false, last = false }) {
    const parts = [];
    if (balanceStatus !== 'loaded') {
        parts.push(t('addressList.balanceCheckWarning'));
    } else if (holdings.length > 0) {
        parts.push(hidden
            ? t('screen.AddressList.holdsFunds', undefined, 'It holds funds.')
            : t('screen.AddressList.holdsAmounts', { amounts: holdings.join(', ') }, 'It holds {amounts}.'));
    }
    if (record?.role === 'dispenser') {
        parts.push(t('screen.AddressList.runsDispenser', undefined, "It runs a dispenser, which this wallet can't show or manage while the address is gone."));
    }
    if (active) {
        parts.push(t('screen.AddressList.activeAddressWarning', undefined, "It's the active address; the lowest remaining address on the network takes over."));
    }
    if (last) {
        parts.push(t('screen.AddressList.onlyAddressWarning', undefined, "It's the only address on this network, so the network leaves the wallet until you add one."));
    }
    const derived = isDerivedSource(record?.source) && typeof record?.derivationPath === 'string';
    const onDevice = isDeviceAddressSource(record?.source);
    if (derived && onDevice) {
        parts.push(t('screen.AddressList.hardwareKeySafe', undefined, "Its key stays on your hardware wallet, so it isn't lost: Add address > Generate re-derives the lowest missing address before any new one."));
    } else if (derived) {
        parts.push(t(
            'screen.AddressList.recoveryPhraseKeySafe',
            undefined,
            "Its key comes from your recovery phrase, so it isn't lost: Add address > Generate re-derives the lowest missing address before any new one.",
        ));
    } else if (record?.source === 'watch-only') {
        parts.push(t('screen.AddressList.watchOnlyKeySafe', undefined, 'Another phone holds its key, so this address can be added again from its address string.'));
    } else {
        parts.push(t('screen.AddressList.importedKeyWarning', undefined, 'An imported key is gone unless you have a separate backup.'));
    }
    return parts.join(' ');
}

/**
 * §22 + §56.3 Pre-launch Step 2: Standalone address list. Aggregates
 * every address the wallet has generated across every chain, rendered
 * as a single flat list. Each row shows chain badge + label +
 * shortened address + copy button; rows whose address equals the
 * wallet's `getMultisigReceiveAddress` output on the BTC chain carry
 * the `<MultisigBadge>` indicator inline.
 *
 * Filtering is in-page: a toolbar with a search box + network dropdown
 * (50/50, matching the contacts list and Send address book) narrows the
 * list by address/label text and by network. The `networkFilter` /
 * `tokenQuery` props seed the initial values so deep-links still apply.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {string} [props.accountId]   active BIP44 account; when set, only that account's addresses are shown
 * @param {'account' | 'wallet'} [props.scope]   'account' (default) lists the active account's addresses; 'wallet' (Settings > Wallets > My Addresses) lists every account's addresses, grouped under a heading per account with the active account first
 * @param {() => void} props.onBack
 * @param {(sel?: { chainId: string, address: string }) => void} [props.onReceive]   the detail view's Receive tile; hands back the address shown
 * @param {(address: { id: string, address: string, source: string, chain: string, network: string, derivationPath: string | null, label: string }) => void} [props.onShowPrivateKey]   §17.7: when supplied, the detail view exposes a "Secret" affordance for non-multisig rows with a record, handing that address back to the caller (shell wires it to <ViewPrivateKey>)
 * @param {(sel: { chainId: string, address: string }) => void} [props.onEditPreferences]   PC-32: when supplied, the detail view's On-chain preferences card exposes an Edit affordance (shell wires it to <AddressPreferencesForm>)
 * @param {any | null} [props.selectedAddress]   address detail restored by the shell history
 * @param {(address: any | null) => void} [props.onSelectedAddressChange]   keeps the selected detail on the shell history entry
 * @param {() => void} [props.onDetailBack]   pops the address detail item to the Addresses list
 * @param {() => void} [props.onExportBackup]   opens this wallet's Export Backup page; when supplied, a private key import is followed by the prompt to save a backup file (operator ruling 2026-11-16)
 * @param {Record<string, boolean>} [props.addressUsageByKey]   picker mode only: chain-and-address keyed receive usage, so a used address is marked
 * @param {Array<{ key: string, label: string, sublabel?: string, onSelect: () => void }>} [props.pickerActions]   picker mode only: caller-supplied rows rendered above the address list (e.g. Dispenser's "New dispenser address"); unaffected by search/filters
 * @param {boolean} [props.networkLocked]   picker mode only: the list stays on `networkFilter` and the network switch is hidden, for a form bound to one chain
 * @param {(record: any, chainId: string) => string | null} [props.pickerUnavailableReason]   picker mode only: a non-empty reason disables that row and shows the reason on it
 * @param {any | null} [props.pickerSelectedAddress]   picker mode only: address currently shown by the calling screen
 */
export function AddressList({
    walletId,
    accountId,
    scope = 'account',
    onBack,
    onReceive,
    onShowPrivateKey,
    onEditPreferences,
    selectedAddress = null,
    onSelectedAddressChange,
    onDetailBack,
    onExportBackup,
    networkFilter = 'all',
    tokenQuery = '',
    pickerMode = false,
    onPick,
    pickerActions = [],
    addressUsageByKey = {},
    networkLocked = false,
    pickerUnavailableReason,
    title,
    pickerSelectedAddress = null,
}) {
    const { messaging, shell } = useMessaging();
    const variant = screenVariantFor(shell);
    // Wallet scope reads with no account, so the host answers for every
    // account of the wallet in one read; the active account only picks the
    // heading order and the Active badges.
    const walletScope = scope === 'wallet' && !pickerMode;
    const readAccountId = walletScope ? undefined : accountId;
    const confirmDialog = useConfirmModal();
    const { showToast, announce } = useToast();
    const { settings } = useSettings();
    const fiatCurrency = (settings?.fiatCurrency || 'USD').toUpperCase();
    // App-wide Privacy Mode (the Home eye toggle): when on, mask every
    // per-address balance here too, matching BalanceList's dot convention.
    const [balancesHidden] = useBalancesHidden();
    // Unlocked session: WIF import runs off the pooled signer's master
    // key, so the password field only renders when the wallet is locked.
    const signerReady = useSignerReady(walletId);

    // In-page search + network filter (toolbar below), seeded from any
    // shell-provided defaults so deep-links still apply on first render.
    const [query, setQuery] = useState(tokenQuery || '');
    const [network, setNetwork] = useState(networkFilter || 'all');
    // Address-type toggle: all | normal (hd) | imported (wif). Hardware/multisig
    // addresses have no dedicated tab; they surface under "All".
    const [sourceFilter, setSourceFilter] = useState('all');

    // Selected address row -> shows the address detail view in place of the list.
    const [selected, setSelected] = useState(/** @type {any | null} */ (selectedAddress));
    // View Address is an item on the Addresses route. Keep it in the shell's
    // history context so a child action can pop back to this exact address.
    useEffect(() => {
        setSelected(selectedAddress || null);
    }, [selectedAddress]);
    useEffect(() => {
        onSelectedAddressChange?.(selected);
    }, [selected, onSelectedAddressChange]);
    // Bump to refetch addresses + balances after a label edit or delete.
    const [reloadKey, setReloadKey] = useState(0);
    // The detail view's label write in flight (its Edit label form waits on it).
    const [labelSaving, setLabelSaving] = useState(false);
    const [detailAction, setDetailAction] = useState(/** @type {'use' | 'delete' | null} */ (null));
    const [showHidden, setShowHidden] = useState(false);
    const [visibilitySaving, setVisibilitySaving] = useState(false);
    const [addressWindow, setAddressWindow] = useState(() => ({
        scope: '',
        count: ADDRESS_WINDOW_SIZE,
    }));

    // PC-32: the selected address's current on-chain preferences (consensus
    // fold; protocol defaults when never written). Lazy per selection; a
    // failed or unsupported read degrades to hiding the card's values, never
    // blocking the detail view.
    const [chainPrefs, setChainPrefs] = useState(/** @type {any | null} */ (null));
    const [chainPrefsError, setChainPrefsError] = useState(/** @type {string | null} */ (null));
    useEffect(() => {
        let cancelled = false;
        setChainPrefs(null);
        setChainPrefsError(null);
        if (!selected?.address || !selected?.chainId) return undefined;
        if (typeof messaging.getAddressPreferences !== 'function') return undefined;
        // A demo wallet's addresses never go to an explorer (issue #82); the
        // card shows no values.
        if (isDemoWallet(walletId)) return undefined;
        messaging.getAddressPreferences({ chainId: selected.chainId, address: selected.address })
            .then((p) => { if (!cancelled) setChainPrefs(p); })
            .catch((err) => {
                if (!cancelled) setChainPrefsError(userFacingMessage(err, t('screen.AddressList.preferencesUnavailable', undefined, 'Preferences unavailable.')));
            });
        return () => { cancelled = true; };
    }, [messaging, selected?.address, selected?.chainId, walletId]);

    // "+" menu in the header: ordinary or advanced generation, plus import.
    const [addMenuOpen, setAddMenuOpen] = useState(false);
    const [showAddModal, setShowAddModal] = useState(false);
    const addMenuRef = useRef(null);
    useEffect(() => {
        if (!addMenuOpen) return undefined;
        const onDown = (e) => { if (!addMenuRef.current?.contains(e.target)) setAddMenuOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') setAddMenuOpen(false); };
        window.addEventListener('mousedown', onDown);
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('mousedown', onDown);
            window.removeEventListener('keydown', onKey);
        };
    }, [addMenuOpen]);

    const [addressesByChain, setAddressesByChain] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    // Keep pending and failed reads separate from a valid empty balance map.
    // Only a loaded map is safe to interpret as a zero balance.
    const [balanceRead, setBalanceRead] = useState(
        /** @type {{ status: 'loading'|'loaded'|'failed', byChain: Record<string, any[]> | null }} */ ({
            status: 'loading',
            byChain: null,
        }),
    );
    const messagingRef = useRef(messaging);
    messagingRef.current = messaging;
    useEffect(() => {
        const currentMessaging = messagingRef.current;
        if (!walletId || typeof currentMessaging.getWalletBalances !== 'function') {
            setBalanceRead({ status: 'failed', byChain: null });
            return undefined;
        }
        let cancelled = false;
        Promise.resolve()
            .then(() => currentMessaging.getWalletBalances(walletId, readAccountId))
            .then((byChain) => {
                if (cancelled) return;
                const valid = byChain !== null && typeof byChain === 'object' && !Array.isArray(byChain)
                    && Object.values(byChain).every((entries) => Array.isArray(entries));
                setBalanceRead(valid
                    ? { status: 'loaded', byChain }
                    : { status: 'failed', byChain: null });
            })
            .catch(() => {
                if (!cancelled) setBalanceRead({ status: 'failed', byChain: null });
            });
        return () => { cancelled = true; };
    }, [walletId, readAccountId]);

    const balancesByChain = balanceRead.byChain;

    // Resolved active (operating) address per chain: the row matching it gets
    // the green "Active" bubble and the detail view hides "Set active" for it.
    const [activeByChain, setActiveByChain] = useState(
        /** @type {Record<string, { id: string, address: string }>} */ ({}),
    );
    // Set active pops the detail back to this same mounted list, so the
    // badges read again when an address write lands.
    const addressRevision = useRecordRevision('addresses');
    useEffect(() => {
        if (!walletId || typeof messaging.getActiveAddresses !== 'function') return undefined;
        let cancelled = false;
        messaging.getActiveAddresses(walletId, accountId)
            .then((m) => { if (!cancelled) setActiveByChain(m || {}); })
            .catch(() => { if (!cancelled) setActiveByChain({}); });
        return () => { cancelled = true; };
    }, [walletId, accountId, messaging, reloadKey, addressRevision]);

    const isActiveRow = (row) => (
        !!row?.address && activeByChain[row.chainId]?.address === row.address
    );

    // address (chainId:address) -> native balance { quantity, tick, divisibility }.
    const nativeByKey = useMemo(() => {
        const m = new Map();
        if (!balancesByChain) return m;
        for (const [chainId, entries] of Object.entries(balancesByChain)) {
            if (!Array.isArray(entries)) continue;
            for (const e of entries) {
                const nb = e?.balances?.native;
                if (!e?.address || !nb || nb.quantity == null) continue;
                m.set(`${chainId}:${String(e.address).toLowerCase()}`, {
                    quantity: nb.quantity,
                    tick: nb.tick || null,
                    divisibility: Number(nb.divisibility ?? 8),
                    fiatRate: typeof nb.fiatRate === 'number' ? nb.fiatRate : null,
                });
            }
        }
        return m;
    }, [balancesByChain]);

    // Formatted native balance for a row, e.g. "0.0005 BTC". Privacy Mode
    // masks it everywhere this is rendered (list rows + detail Balance).
    const amountTextFor = (row) => {
        if (balanceRead.status !== 'loaded') return t('send.balance.unknown');
        if (balancesHidden) return '•••••';
        const d = chainRegistry.get(row.chainId);
        const nativeTick = tickerForDescriptor(d);
        const nb = nativeByKey.get(`${row.chainId}:${String(row.address || '').toLowerCase()}`);
        const unit = nb ? (nb.tick || nativeTick) : nativeTick;
        if (!unit) return t('send.balance.unknown');
        return nb
            ? `${formatAmount(nb.quantity, nb.divisibility)} ${unit}`
            : `0 ${unit}`;
    };
    // Every non-zero balance the cached wallet-balance read knows for a row,
    // native first then tokens, formatted like the list ("0.5 DOGE",
    // "1,000 XCP"). Feeds the delete confirm; no extra explorer read.
    const holdingsFor = (row) => {
        const entries = balancesByChain?.[row.chainId];
        if (!Array.isArray(entries)) return [];
        const wanted = String(row.address || '').toLowerCase();
        const entry = entries.find((e) => String(e?.address || '').toLowerCase() === wanted);
        const b = entry?.balances;
        if (!b || typeof b !== 'object') return [];
        const out = [];
        const nonZero = (q) => /[1-9]/.test(String(q ?? ''));
        if (b.native && nonZero(b.native.quantity)) {
            const d = chainRegistry.get(row.chainId);
            out.push(`${formatAmount(b.native.quantity, Number(b.native.divisibility ?? 8))} ${b.native.tick || tickerForCoin(d?.coin)}`);
        }
        for (const t of Array.isArray(b.tokens) ? b.tokens : []) {
            if (!t?.tick || !nonZero(t.quantity)) continue;
            out.push(`${formatAmount(t.quantity, Number(t.divisibility ?? 0))} ${t.tick}`);
        }
        return out;
    };
    // Formatted fiat value for a row, with the currency code (e.g. "€32.10 EUR"),
    // or '' when there's no price/balance.
    const fiatTextFor = (row) => {
        const nb = nativeByKey.get(`${row.chainId}:${String(row.address || '').toLowerCase()}`);
        if (!nb) return '';
        const v = fiatValue(nb.quantity, nb.divisibility, nb.fiatRate);
        return v === null ? '' : `${formatFiat(v, fiatCurrency)} ${fiatCurrency}`;
    };

    // Human label for the address type, mirroring the toggle categories.
    const typeLabelFor = (row) => (
        row.multisig
            ? t('addressList.detail.multisig', undefined, 'Multisig')
            : row.record?.role === 'change'
                ? t('confirmStandard.change', undefined, 'Change')
                : row.record?.source === 'imported-wif'
                    ? t('screen.AddressList.imported', undefined, 'Imported')
                    : row.record?.source === 'hd'
                        ? t('ui.feeSelector.normal', undefined, 'Normal')
                        : t('home.wide.allocation.other', undefined, 'Other')
    );

    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
    const [multisigs, setMultisigs] = useState(
        /** @type {Array<{ multisigConfigId: string, address: string, threshold: number, cosignerCount: number, scheme: string }>} */ ([]),
    );
    const bitcoinChainId = useMemo(() => {
        const candidates = chainRegistry.byCoin('bitcoin');
        return candidates.find((d) => d.networkKind === settings?.activeNetwork)?.id
            || candidates[0]?.id
            || '';
    }, [settings?.activeNetwork]);
    // §15.5 / G020 + G021: Import WIF inline form. Hidden until the user
    // expands it; gates submit on the §15.5.3 backup-implications warning
    // checkbox.
    const [showWifForm, setShowWifForm] = useState(false);
    // A pasted WIF is the wallet, so Android blocks capture only while this
    // form is open and leaves the ordinary address list screenshottable.
    useProtectedScreen(showWifForm);
    const [wifChainId, setWifChainId] = useState('');
    const [wifInput, setWifInput] = useState('');
    // D-68: a WIF is a spending key, so it is masked like a password by
    // default. It still needs a reveal, because the one thing a user must be
    // able to do here is check that what they pasted is what they meant.
    const [wifRevealed, setWifRevealed] = useState(false);
    const [wifLabel, setWifLabel] = useState('');
    const [wifPassword, setWifPassword] = useState('');
    // Left empty until the user picks: '' means "untouched, follow the
    // default", and `effectiveWifAddressType` below resolves that default at
    // render time. Seeding it eagerly is what produced D-64's wrong default,
    // because the wallet format that decides the answer arrives after the
    // first render (the same trap AddAddressModal hit).
    const [wifAddressType, setWifAddressType] = useState('');
    const [wifWarningAck, setWifWarningAck] = useState(false);
    const [wifBusy, setWifBusy] = useState(false);
    const [wifError, setWifError] = useState(/** @type {string | null} */ (null));
    const [wifNotice, setWifNotice] = useState(/** @type {string | null} */ (null));
    // A private key has no recovery phrase: after an import, offer the backup file.
    const [backupPrompt, setBackupPrompt] = useState(false);
    const wifFormErrors = useFormErrors();

    // D-64: which address type to pre-select depends on the WALLET, not just
    // the chain. A counterwallet-legacy wallet keeps its balances on p2pkh,
    // so offering the chain's modern default sat this form on P2WPKH while
    // the sibling Add-address modal - fixed for exactly this in - sat
    // on P2PKH. Two screens in one app disagreeing about a migrating user's
    // address format is the defect; the answer is the same resolver.
    const [walletFormat, setWalletFormat] = useState(undefined);
    const addressScopeRef = useRef({ walletId, accountId });
    if (addressScopeRef.current.walletId !== walletId
        || addressScopeRef.current.accountId !== accountId) {
        addressScopeRef.current = { walletId, accountId };
        // React retries this render with an empty scope, so no address,
        // balance, selection, or wallet format from another wallet commits.
        setAddressesByChain(null);
        setBalanceRead({ status: 'loading', byChain: null });
        setActiveByChain({});
        setMultisigs([]);
        setLoadError(null);
        setSelected(null);
        setChainPrefs(null);
        setChainPrefsError(null);
        setWalletFormat(undefined);
        setShowWifForm(false);
        setWifInput('');
        setWifPassword('');
        setWifNotice(null);
        setShowAddModal(false);
    }
    useEffect(() => {
        let live = true;
        if (typeof messaging.listWallets !== 'function') return undefined;
        messaging.listWallets()
            .then((list) => {
                if (!live) return;
                setWalletFormat((list || []).find((w) => w.id === walletId)?.format);
            })
            .catch(() => { /* fall back to the chain default */ });
        return () => { live = false; };
    }, [messaging, walletId]);

    // '' from the select means "untouched"; resolve the default here so it
    // tracks both the picked chain and the late-arriving wallet format.
    const wifDescriptor = wifChainId ? chainRegistry.get(wifChainId) : null;
    const wifOfferedTypes = useSupportedAddressTypes(wifDescriptor);
    const wifDefaultType = wifDescriptor ? flowsLib.defaultAddressTypeForFormat(wifDescriptor, walletFormat) : '';
    const effectiveWifAddressType = offeredAddressType(wifAddressType || wifDefaultType, wifOfferedTypes, wifDefaultType);

    function resetWifForm() {
        setWifAddressType('');
        setWifChainId('');
        setWifInput('');
        setWifLabel('');
        setWifPassword('');
        setWifWarningAck(false);
        setWifError(null);
        wifFormErrors.reset();
    }

    async function handleImportWif(event) {
        event.preventDefault();
        if (wifBusy) return;
        setWifError(null);
        if (!wifFormErrors.validate({
            'wif-network': !wifChainId ? t('screen.SignMessageForm.pickANetwork', undefined, 'Pick a network.') : null,
            'wif-private-key': wifInput.trim().length === 0 ? t('screen.AddressList.pasteWif', undefined, 'Paste a WIF private key.') : null,
            'wif-password': !signerReady && wifPassword.length === 0
                ? t('screen.AddressList.passwordRequired', undefined, 'Wallet password is required to encrypt the imported key.')
                : null,
            'wif-warning-ack': !wifWarningAck
                ? t('screen.AddressList.acknowledgeBackup', undefined, 'Please acknowledge the backup warning before importing.')
                : null,
        })) return;
        if (typeof messaging.importWifRequest !== 'function') {
            setWifError(t('screen.AddressList.importUnavailable', undefined, "Import WIF isn't available in this shell."));
            return;
        }
        setWifBusy(true);
        setWifError(null);
        try {
            const r = await messaging.importWifRequest({
                // Always explicit: omitting it lets the flow fall back to
                // `descriptor.defaultAddressType`, which is the chain
                // default and not this wallet's.
                addressType: effectiveWifAddressType || undefined,
                // Withheld while the session signer can supply the master key:
                // the host reaches for the pooled key only when `!req.password`
                // (createBackgroundHost, wallet.importWif). A second literal
                // `password` key below this line would override the spread
                // and send the credential regardless.
                ...(signerReady ? {} : { password: wifPassword }),
                walletId,
                chainId: wifChainId,
                wif: wifInput.trim(),
                label: wifLabel.trim() || undefined,
            });
            const importedAddress = r?.address?.address || t('screen.AddressList.unknown', undefined, '(unknown)');
            setWifNotice(t('screen.AddressList.importedAddress', { address: importedAddress }, 'Imported {address}.'));
            if (typeof onExportBackup === 'function') setBackupPrompt(true);
            resetWifForm();
            setShowWifForm(false);
            const byChain = await messaging.getAddressesByChain(walletId, readAccountId);
            setAddressesByChain(byChain || {});
        } catch (err) {
            // D-64: this used to render `err.message` verbatim, so an SDK
            // rejection reached the user as "importWif: Failed to import WIF:
            // Non-base58 character". The flow now writes plain copy for the
            // failures a user can cause; the guard is for everything else -
            // precondition strings from the flow or the host, which name a
            // function the user has never heard of.
            setWifError(userFacingMessage(
                err,
                t('screen.AddressList.importFailed', undefined, "Couldn't import that private key. Check the key and the network, then try again."),
            ));
        } finally {
            setWifBusy(false);
        }
    }

    useEffect(() => {
        let cancelled = false;
        messaging.getAddressesByChain(walletId, readAccountId)
            .then((byChain) => {
                if (cancelled) return;
                setAddressesByChain(byChain || {});
            })
            .catch((err) => {
                if (!cancelled) setLoadError(userFacingMessage(err, t(
                    'screen.AddressList.loadFailed',
                    undefined,
                    "Couldn't load the addresses for this wallet. Try again.",
                )));
            });
        return () => { cancelled = true; };
    }, [walletId, readAccountId, messaging, reloadKey]);

    // Wallet scope only: the account names for the group headings, one
    // read for the whole wallet (never one per account).
    const [accountList, setAccountList] = useState(/** @type {Array<{ id: string, name?: string }> | null} */ (null));
    useEffect(() => {
        if (!walletScope || !walletId || typeof messaging.listAccounts !== 'function') return undefined;
        let cancelled = false;
        Promise.resolve(messaging.listAccounts(walletId))
            .then((list) => { if (!cancelled) setAccountList(Array.isArray(list) ? list : []); })
            .catch(() => { if (!cancelled) setAccountList([]); });
        return () => { cancelled = true; };
    }, [walletScope, walletId, messaging]);

    useEffect(() => {
        let cancelled = false;
        if (!bitcoinChainId) return undefined;
        setMultisigs([]);
        const fetcher = typeof messaging.listMultisigReceiveAddresses === 'function'
            ? messaging.listMultisigReceiveAddresses({ walletId, chainId: bitcoinChainId })
                .then((list) => Array.isArray(list) ? list : [])
            : (typeof messaging.getMultisigReceiveAddress === 'function'
                ? messaging.getMultisigReceiveAddress({ walletId, chainId: bitcoinChainId })
                    .then((r) => (r && (typeof r.address === 'string' || r.overCeiling === true) ? [r] : []))
                : Promise.resolve([]));
        fetcher
            .then((list) => {
                if (cancelled) return;
                setMultisigs(list);
            })
            .catch(() => { /* no multisig configured; silent */ });
        return () => { cancelled = true; };
    }, [walletId, messaging, bitcoinChainId]);

    // The Import-WIF chain picker offered only the chains the
    // account already occupies, so an account with no addresses had no
    // chain to import onto - the same dead end a later change fixed for Add
    // address. Import is the recovery route when derivation is not an
    // option (a paper key, a swept address), so it has to reach every
    // chain the wallet is live on.
    const wifChainIds = useMemo(
        () => flowsLib.offerableChainIds({
            occupied: Object.keys(addressesByChain || {}),
            settings,
            chainRegistry,
        }),
        [addressesByChain, settings],
    );

    const rows = useMemo(() => {
        if (!addressesByChain) return [];
        const multisigByAddress = new Map(
            multisigs
                .filter((m) => typeof m.address === 'string')
                .map((m) => [`${bitcoinChainId}:${m.address.toLowerCase()}`, m]),
        );
        const networkMatch = (chainId) => (
            network === 'all' || chainId === network || coinFromChainId(chainId) === network
        );
        /** @type {Array<{ key: string, chainId: string, address: string, label: string, multisig: any, record: any }>} */
        const out = [];
        for (const [chainId, addrs] of Object.entries(addressesByChain)) {
            if (!networkMatch(chainId)) continue;
            if (!Array.isArray(addrs)) continue;
            for (const a of addrs) {
                const matched = multisigByAddress.get(
                    `${chainId}:${(a.address || '').toLowerCase()}`,
                ) || null;
                out.push({
                    key: `${chainId}:${a.id || a.address}`,
                    chainId,
                    address: a.address,
                    label: a.label || '',
                    accountId: a.accountId || null,
                    multisig: matched,
                    record: a,
                });
            }
        }
        // Synthesize one row per multisig config when its derived address
        // isn't already in the wallet's address table; Receive derives
        // them on-demand and doesn't necessarily persist them.
        if (bitcoinChainId && networkMatch(bitcoinChainId)) {
            for (const m of multisigs) {
                if (!out.some((r) => (
                    r.chainId === bitcoinChainId
                    && (m.address ? r.address?.toLowerCase() === m.address.toLowerCase() : false)
                ))) {
                    out.push({
                        key: `${bitcoinChainId}:${m.address || m.multisigConfigId}:synthetic`,
                        chainId: bitcoinChainId,
                        address: m.address || '',
                        label: t('screen.AddressList.multisigReceive', undefined, 'Multisig receive'),
                        multisig: m,
                        record: null,
                    });
                }
            }
        }
        let next = out;
        // Address-type filter. Multisig is always "other"; otherwise classify
        // by the record's source ('hd' = normal, 'imported-wif' = imported).
        if (sourceFilter !== 'all') {
            next = next.filter((r) => {
                // Misc catches everything that is neither a plain HD receive
                // address nor a WIF import: dispenser-role addresses,
                // multisig, hardware, watch-only.
                const cat = r.multisig
                    ? 'misc'
                    : r.record?.role === 'dispenser' || r.record?.role === 'change'
                        ? 'misc'
                        : r.record?.source === 'imported-wif'
                            ? 'imported'
                            : r.record?.source === 'hd'
                                ? 'normal'
                                : 'misc';
                return cat === sourceFilter;
            });
        }
        const q = String(query || '').trim().toLowerCase();
        if (q) {
            next = next.filter((r) => (
                String(r.address || '').toLowerCase().includes(q)
                || String(r.label || '').toLowerCase().includes(q)
            ));
        }
        return next;
    }, [addressesByChain, network, query, sourceFilter, multisigs, bitcoinChainId]);

    const hiddenRows = rows.filter((row) => row.record?.hidden === true);
    const accountAddressSource = Object.values(addressesByChain || {}).flat().find((address) => (
        isDeviceAddressSource(address?.source)
        && (!walletScope || address.accountId === accountId)
    ))?.source;
    // Wallet scope: one group per account, the active account first, then
    // the wallet's other accounts in their list order; keys the wallet owns
    // without an account (imported keys, multisig) close the list. Headings
    // show once the account names have arrived and there is more than one.
    const groupAccounts = (() => {
        if (!walletScope || !Array.isArray(accountList)) return [];
        const active = accountList.find((a) => a.id === accountId);
        return [...(active ? [active] : []), ...accountList.filter((a) => a.id !== accountId)];
    })();
    const groupIndexOf = (row) => {
        const i = groupAccounts.findIndex((a) => a.id === row.accountId);
        return i === -1 ? groupAccounts.length : i;
    };
    const showGroupHeadings = walletScope && groupAccounts.length > 1;
    const listedRows = rows.filter((row) => (
        row.record?.hidden !== true || (!pickerMode && showHidden)
    )).map((row, i) => ({ row, i, g: showGroupHeadings ? groupIndexOf(row) : 0 }))
        .sort((x, y) => (x.g - y.g) || (x.i - y.i))
        .map((x) => x.row);
    const addressListScope = [query, network, sourceFilter, showHidden ? 'hidden' : 'visible'].join('\u0000');
    const visibleAddressCount = addressWindow.scope === addressListScope
        ? addressWindow.count
        : ADDRESS_WINDOW_SIZE;
    const renderedAddressRows = listedRows.slice(0, visibleAddressCount);
    /** @type {Array<{ key: string, title: string | null, rows: typeof renderedAddressRows }>} */
    const addressGroups = [];
    for (const row of renderedAddressRows) {
        const gi = showGroupHeadings ? groupIndexOf(row) : 0;
        const key = showGroupHeadings ? String(gi) : 'all';
        let g = addressGroups[addressGroups.length - 1];
        if (!g || g.key !== key) {
            g = {
                key,
                title: !showGroupHeadings ? null
                    : (groupAccounts[gi]?.name || t('addressList.group.imported')),
                rows: [],
            };
            addressGroups.push(g);
        }
        g.rows.push(row);
    }

    const showMoreAddresses = () => {
        setAddressWindow((current) => ({
            scope: addressListScope,
            count: Math.min(
                listedRows.length,
                (current.scope === addressListScope ? current.count : ADDRESS_WINDOW_SIZE)
                    + ADDRESS_WINDOW_SIZE,
            ),
        }));
    };

    // Add addresses is its own page, same pattern as Import address.
    if (showAddModal) {
        return (
            <AddAddressModal
                walletId={walletId}
                accountId={accountId}
                chainIds={Object.keys(addressesByChain || {})}
                addressSource={accountAddressSource}
                onClose={() => setShowAddModal(false)}
                onGenerated={() => setReloadKey((k) => k + 1)}
            />
        );
    }

    // Import address is its own page (not an inline bar): the + menu
    // navigates here, and back returns to the list. The success notice
    // renders back on the list after the import completes.
    if (showWifForm) {
        return (
            <Screen
                variant={variant}
                header={(
                    <PageHeader
                        // A sub-screen of Addresses: Back closes the form in place.
                        nested
                        onBack={() => { setShowWifForm(false); resetWifForm(); }}
                        title={titleCase(t('routes.addressList.importAddress'))}
                    />
                )}
            >
                <FormPage
                    label={t('routes.addressList.importAddress')}
                    onSubmit={handleImportWif}
                    errors={wifFormErrors}
                    status={wifError ? (
                        <StatusMessage variant="error">{wifError}</StatusMessage>
                    ) : null}
                    actions={(
                        <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            loading={wifBusy}
                        >
                            {t('importWallet.import')}
                        </Button>
                    )}
                >
                        <NetworkField
                            id="wif-network"
                            label={t('send.fields.chain')}
                            help={t('addressList.wifNetworkHelp')}
                            value={wifChainId}
                            onChange={(cid) => {
                                setWifChainId(cid);
                                // Back to "untouched" so the new chain's own
                                // default applies; pinning the previous
                                // chain's type here is how the wrong one used
                                // to survive a chain switch.
                                setWifAddressType('');
                                if (wifError) setWifError(null);
                            }}
                            chainIds={wifChainIds}
                            chainRegistry={chainRegistry}
                            disabled={wifBusy}
                        />
                        {wifChainId ? (
                            <Select
                                label={t('receive.addressType')}
                                help={t('addressList.wifTypeHelp')}
                                value={effectiveWifAddressType}
                                onChange={(e) => setWifAddressType(e.target.value)}
                                disabled={wifBusy}
                            >
                                {wifOfferedTypes.map((type) => {
                                    const hint = addressTypeHint(wifDescriptor, type);
                                    return (
                                        <Select.Option key={type} value={type} icon={<Icon.AddressIcon />}>
                                            {type.toUpperCase()}{hint ? t('routes.addressList.startsWith', { hint }) : ''}
                                        </Select.Option>
                                    );
                                })}
                            </Select>
                        ) : null}
                        <Input
                            id="wif-private-key"
                            label={t('importWallet.wif.key')}
                            help={t('addressList.wifKeyHelp')}
                            type={wifRevealed ? 'text' : 'password'}
                            value={wifInput}
                            onChange={(e) => {
                                setWifInput(e.target.value);
                                if (wifError) setWifError(null);
                            }}
                            placeholder={wifPrefixHint(wifDescriptor)
                                ? t('routes.addressList.startsWith2', { wifPrefixHintValue: wifPrefixHint(wifDescriptor) })
                                : t('routes.addressList.pasteYourWifPrivateKey')}
                            autoComplete="off"
                            spellCheck={false}
                            disabled={wifBusy}
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className={wifStyles.wifToggle}
                            onClick={() => setWifRevealed((s) => !s)}
                            aria-pressed={wifRevealed}
                        >
                            {wifRevealed ? t('routes.addressList.hidePrivateKey') : t('routes.addressList.showPrivateKey')}
                        </Button>
                        <Input
                            id="wif-label"
                            label={t('routes.addressList.label')}
                            help={t('addressList.wifLabelHelp')}
                            optional
                            value={wifLabel}
                            onChange={(e) => setWifLabel(e.target.value)}
                            placeholder={t('routes.addressList.eGColdStorage2024')}
                            autoComplete="off"
                            spellCheck={false}
                            disabled={wifBusy}
                        />
                        {signerReady ? null : (
                        <Input
                            id="wif-password"
                            type="password"
                            label={t('send.gated.passwordLabel')}
                            help={t('routes.addressList.requiredEvenWhileUnlockedYour')}
                            value={wifPassword}
                            onChange={(e) => {
                                setWifPassword(e.target.value);
                                if (wifError) setWifError(null);
                            }}
                            autoComplete="current-password"
                            disabled={wifBusy}
                        />
                        )}
                        <FormNotice variant="warning" role={null} title={t('routes.addressList.notCoveredByYourRecovery')}>
                            {t('routes.addressList.keepACopyOfThe')}
                        </FormNotice>
                        <Checkbox
                            id="wif-warning-ack"
                            className={wifStyles.wifAck}
                            label={t('routes.addressList.iUnderstandThisKeyIs')}
                            help={t('addressList.wifAckHelp')}
                            checked={wifWarningAck}
                            error={wifFormErrors.errorFor('wif-warning-ack')}
                            onChange={(e) => {
                                setWifWarningAck(e.target.checked);
                                wifFormErrors.clear('wif-warning-ack');
                                if (wifError) setWifError(null);
                            }}
                            disabled={wifBusy}
                        />
                </FormPage>
            </Screen>
        );
    }

    // The page header holds only the title and Back, so the add and import
    // menu sits in the content actions row, the first item below any notice.
    const addMenu = (
        <div className={local.addMenuWrap} ref={addMenuRef}>
            {/* An icon-only plus on the title line opens the add or import menu. */}
            <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={<Icon.PlusIcon />}
                onClick={() => setAddMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={addMenuOpen}
                aria-label={t('routes.addressList.addOrImportAddress')}
                title={t('routes.addressList.addOrImportAddress')}
                data-testid="address-add-menu"
            />
            {addMenuOpen ? (
                /* The kit has no menu-list container, so native list semantics group its menu items. */
                <ul className={local.addMenu} role="menu">
                    <li>
                        <Button
                            type="button"
                            role="menuitem"
                            className={local.addMenuItem}
                            onClick={() => { setAddMenuOpen(false); setShowAddModal(true); }}
                            data-testid="address-add-address"
                        >
                            <span className={local.addMenuIcon} aria-hidden="true"><Icon.PlusIcon /></span>
                            {t('routes.addressList.addAddress')}
                        </Button>
                    </li>
                    <li>
                        <Button
                            type="button"
                            role="menuitem"
                            className={local.addMenuItem}
                            onClick={() => {
                                setAddMenuOpen(false);
                                setWifNotice(null);
                                const first = wifChainIds[0] || '';
                                // Only the chain is seeded; the
                                // address type stays '' so
                                // `effectiveWifAddressType` resolves
                                // it against this wallet's format.
                                if (!wifChainId && first) setWifChainId(first);
                                setShowWifForm(true);
                            }}
                        >
                            <span className={local.addMenuIcon} aria-hidden="true"><Icon.DownloadIcon /></span>
                            {t('routes.addressList.importAddress')}
                        </Button>
                    </li>
                </ul>
            ) : null}
        </div>
    );
    // The title line holds the plus (add or import) and the standard filter
    // (search, then network, then address type); the page below is the list.
    const header = (
        <PageHeader
            onBack={onBack}
            title={title || (pickerMode ? t('routes.addressList.chooseAddress') : t('home.addresses'))}
            trailing={(
                <>
                    {/* Filter first, the plus at the far right, as on every page. */}
                    <ListFilterMenu
                        query={query}
                        onQueryChange={setQuery}
                        active={sourceFilter !== 'all'}
                        label={t('routes.addressList.filterAddresses')}
                        searchPlaceholder={t('routes.addressList.search')}
                        searchLabel={t('routes.addressList.searchAddresses')}
                        // Home's network picker, from the shared filter.
                        chainRegistry={pickerMode && networkLocked ? null : chainRegistry}
                        coinFamilies={NETWORK_FAMILIES}
                        networkFilter={network || 'all'}
                        onNetworkFilterChange={setNetwork}
                    >
                        <IconSelect
                            size="md"
                            aria-label={t('routes.addressList.filterByAddressType')}
                            value={sourceFilter}
                            onChange={setSourceFilter}
                            options={[
                                { value: 'all', label: t('screen.AddressList.allAddresses', undefined, 'All addresses'), icon: <Icon.AddressIcon /> },
                                { value: 'normal', label: t('ui.feeSelector.normal', undefined, 'Normal'), icon: <Icon.KeyIcon /> },
                                { value: 'imported', label: t('screen.AddressList.imported', undefined, 'Imported'), icon: <Icon.DownloadIcon /> },
                                { value: 'misc', label: t('screen.AddressList.misc', undefined, 'Misc'), icon: <Icon.MoreIcon /> },
                            ]}
                        />
                    </ListFilterMenu>
                    {addMenu}
                </>
            )}
        />
    );
    const wrap = (children) => (
        <Screen variant={variant} header={header}>{children}</Screen>
    );

    if (loadError) {
        return wrap(
            <ListPage
                notices={<StatusMessage variant="error">{loadError}</StatusMessage>}
            />,
        );
    }

    if (!addressesByChain) {
        return wrap(
            <ListPage>
                <div role="status" aria-label={t('routes.addressList.loadingAddresses')}>
                    <Skeleton.List rows={5} />
                </div>
            </ListPage>,
        );
    }

    // Address detail view: shown in place of the list when a row is tapped.
    if (selected) {
        const d = chainRegistry.get(selected.chainId);
        // A hardware wallet address keeps its key on the device, so it has no
        // private key page to open.
        const onDevice = isDeviceAddressSource(selected.record?.source);
        const canSecret = !!(onShowPrivateKey && selected.record && !selected.multisig && !onDevice);
        const canDelete = !!selected.record?.id;
        // "SegWit (starts with bc1q)": the format in plain words with its prefix.
        let addressFormatText = null;
        if (selected.record?.addressType) {
            const type = selected.record.addressType;
            const prefix = addressTypeHint(d, type);
            addressFormatText = prefix
                ? t('screen.AddressList.formatWithPrefix', { format: addressTypeLabel(type), prefix }, '{format} (starts with {prefix})')
                : addressTypeLabel(type);
        }
        const explorerUrl = explorerPageUrl({
            chainId: selected.chainId,
            kind: 'address',
            value: selected.address,
            settings,
        });
        const overCeiling = selected.multisig?.overCeiling === true;
        // Resolves true once saved, so the Edit label form closes only then.
        const saveLabel = async (draft) => {
            if (!selected.record?.id || labelSaving) return false;
            const targetId = selected.record.id;
            setLabelSaving(true);
            try {
                const next = String(draft || '').trim();
                const result = await messaging.setAddressLabel(targetId, next);
                const savedLabel = typeof result?.label === 'string'
                    ? result.label
                    : (next || t('addressList.detail.unlabelled', undefined, 'Address'));
                setSelected((current) => (
                    current?.record?.id === targetId
                        ? { ...current, label: savedLabel, record: { ...current.record, label: savedLabel } }
                        : current
                ));
                setAddressesByChain((current) => Object.fromEntries(
                    Object.entries(current || {}).map(([chainId, records]) => [
                        chainId,
                        Array.isArray(records)
                            ? records.map((record) => record?.id === targetId
                                ? { ...record, label: savedLabel }
                                : record)
                            : records,
                    ]),
                ));
                announce(t('screen.AddressList.labelSaved', undefined, 'Address label saved.'));
                return true;
            } catch (err) {
                setLoadError(userFacingMessage(err, t(
                    'screen.AddressList.labelSaveFailed',
                    undefined,
                    "Couldn't save that label. Try again.",
                )));
                return false;
            } finally {
                setLabelSaving(false);
            }
        };
        const toggleAddressHidden = async () => {
            if (!selected.record?.id || visibilitySaving) return;
            const nextHidden = selected.record.hidden !== true;
            setVisibilitySaving(true);
            try {
                await messaging.setAddressHidden(selected.record.id, nextHidden);
                setAddressesByChain((current) => {
                    if (!current) return current;
                    return Object.fromEntries(Object.entries(current).map(([chainId, records]) => [
                        chainId,
                        Array.isArray(records)
                            ? records.map((record) => record.id === selected.record.id
                                ? { ...record, hidden: nextHidden }
                                : record)
                            : records,
                    ]));
                });
                setSelected(null);
            } catch (err) {
                setLoadError(userFacingMessage(err, t('screen.AddressList.visibilityFailed', undefined, "Couldn't update address visibility. Try again.")));
            } finally {
                setVisibilitySaving(false);
            }
        };
        const removeAddress = async () => {
            if (!selected.record?.id || detailAction) return;
            setDetailAction('delete'); // i18n-ignore: internal state
            // Deleting is allowed even for the active or only address on a
            // chain: the active pointer falls back to the lowest remaining
            // index on its own, and removing the last record is the only
            // way to drop a chain from the wallet. The dialog says both.
            const onChain = (addressesByChain[selected.chainId] || []).filter((a) => a?.id);
            if (!(await confirmDialog.confirm({
                title: t('screen.AddressList.deleteTitle', undefined, 'Delete this address?'),
                message: deleteAddressMessage({
                    record: selected.record,
                    holdings: holdingsFor(selected),
                    balanceStatus: balanceRead.status,
                    hidden: balancesHidden,
                    active: isActiveRow(selected),
                    last: onChain.length === 1,
                }),
                confirmLabel: t('addressList.detail.delete', undefined, 'Delete'),
                danger: true,
            }))) {
                setDetailAction(null);
                return;
            }
            // §37.2 / Cluster D FOLLOWUP 2: snapshot the whole record
            // before the delete so the Undo toast can put it back
            // verbatim. Taken here rather than inside onAction because
            // `selected` is cleared the moment the delete lands.
            const snapshot = selected.record;
            const snapshotLabel = snapshot.label || t('addressList.detail.unlabelled', undefined, 'Address');
            try {
                await messaging.deleteAddress(snapshot.id);
                setSelected(null);
                setReloadKey((k) => k + 1);
                // Shells that have not adopted the restore shim keep
                // today's no-undo behavior rather than being offered a
                // button that cannot work.
                if (typeof messaging.restoreAddress === 'function') {
                    showToast({
                        message: t('screen.AddressList.deleted', { label: snapshotLabel }, '{label} deleted'),
                        actionLabel: t('settings.connectedSites.undo', undefined, 'Undo'),
                        onAction: async () => {
                            try {
                                const res = await messaging.restoreAddress(snapshot);
                                // The host fails closed when the vault moved
                                // underneath the snapshot (the same address
                                // re-imported, or the owning account deleted,
                                // while the toast was up). Say so instead of
                                // reloading a list that did not change.
                                if (res && res.ok === false) {
                                    setLoadError(res.reason === 'address-already-present'
                                        ? t('screen.AddressList.alreadyRestored', undefined, 'That address is already back in this wallet.')
                                        : t('screen.AddressList.restoreFailed', undefined, "Couldn't restore that address."));
                                    return;
                                }
                                setReloadKey((k) => k + 1);
                            } catch (err) {
                                setLoadError(userFacingMessage(err, t('screen.AddressList.restoreRetryFailed', undefined, "Couldn't restore that address. Try again.")));
                            }
                        },
                    });
                }
            } catch (err) {
                setLoadError(userFacingMessage(err, t(
                    'screen.AddressList.deleteFailed',
                    undefined,
                    "Couldn't delete that address. Try again.",
                )));
            } finally {
                setDetailAction(null);
            }
        };
        const setAsActive = async () => {
            if (!selected.record?.id || detailAction || typeof messaging.setActiveAddress !== 'function') return;
            setDetailAction('use'); // i18n-ignore: internal state
            try {
                await messaging.setActiveAddress(accountId, selected.chainId, selected.record.id, walletId);
                // Choosing an address is choosing its chain: the action forms
                // open here next. Best-effort, and before the navigation so
                // the write is in flight before the next screen mounts.
                recordLastUsedChain(messaging, selected.chainId);
                // Back from the detail; the write above is stored first, so the
                // screen it lands on reads the new active address.
                onBack?.();
            } catch (err) {
                // D-64/D-65: this is the site that told a user
                // "setActiveAddress: address does not belong to this account"
                // when they pressed Use on an imported key. The cause is
                // fixed, but any future rejection from this call arrives the
                // same way - a flow name and an internal - so the copy is
                // guarded here rather than left to the next one.
                setLoadError(userFacingMessage(err, t(
                    'screen.AddressList.switchFailed',
                    undefined,
                    "Couldn't switch to that address. Try again.",
                )));
            } finally {
                setDetailAction(null);
            }
        };
        const hasRecord = !!selected.record?.id;
        return (
            <AddressDetail
                key={`${selected.chainId}:${selected.address}`}
                variant={variant}
                onBack={() => {
                    setSelected(null);
                    if (onDetailBack) onDetailBack();
                }}
                selected={selected}
                descriptor={d}
                active={isActiveRow(selected)}
                balanceText={amountTextFor(selected)}
                typeText={typeLabelFor(selected)}
                addressFormatText={addressFormatText}
                chainPrefs={chainPrefs}
                chainPrefsError={chainPrefsError}
                chainPrefsPending={!chainPrefs && !chainPrefsError && !isDemoWallet(walletId)
                    && typeof messaging.getAddressPreferences === 'function'}
                explorerUrl={explorerUrl}
                overCeiling={overCeiling}
                canSecret={canSecret}
                onShowSecret={() => onShowPrivateKey?.(selected.record)}
                // The shells' Receive opens the chain's Receive screen; the
                // selection rides along for a shell that can target it.
                onReceive={onReceive ? () => onReceive({ chainId: selected.chainId, address: selected.address }) : undefined}
                onEditPreferences={onEditPreferences
                    ? () => onEditPreferences({ chainId: selected.chainId, address: selected.address })
                    : undefined}
                onSaveLabel={hasRecord ? saveLabel : undefined}
                labelSaving={labelSaving}
                onToggleHidden={hasRecord && typeof messaging.setAddressHidden === 'function' ? toggleAddressHidden : undefined}
                visibilitySaving={visibilitySaving}
                onSetActive={hasRecord && !isActiveRow(selected) ? setAsActive : undefined}
                onDelete={canDelete ? removeAddress : undefined}
                detailAction={detailAction}
            >
                {confirmDialog.request ? (
                    <ConfirmModal
                        {...confirmDialog.request}
                        onConfirm={confirmDialog.onConfirm}
                        onCancel={confirmDialog.onCancel}
                    />
                ) : null}
            </AddressDetail>
        );
    }

    const activeChainIds = Object.entries(addressesByChain)
        .filter(([, addrs]) => Array.isArray(addrs) && addrs.length > 0)
        .map(([cid]) => cid);

    if (activeChainIds.length === 0 && multisigs.length === 0) {
        return wrap(
            <ListPage>
                <EmptyState
                    title={t('history.empty.noAddressesTitle')}
                    body={t('routes.addressList.generateAReceiveAddressTo')}
                    actionLabel={onReceive ? t('home.receive') : undefined}
                    onAction={onReceive}
                    actionIcon={onReceive ? <Icon.ReceiveIcon /> : undefined}
                />
            </ListPage>,
        );
    }

    return wrap(
        <ListPage>
            {wifNotice ? (
                <div className={wifStyles.wifBar}>
                    <p className={wifStyles.wifNotice} role="status">{wifNotice}</p>
                </div>
            ) : null}
            {backupPrompt && typeof onExportBackup === 'function' ? (
                <BackupAfterKeyImportPrompt
                    onSaveBackup={() => {
                        setBackupPrompt(false);
                        onExportBackup();
                    }}
                    onDismiss={() => setBackupPrompt(false)}
                />
            ) : null}


            {pickerMode && pickerActions.length > 0 ? (
                /* The kit has no list container, so native list semantics group picker actions. */
                <ul className={local.addrList} aria-label={t('routes.addressList.pickerOptions')}>
                    {pickerActions.map((act) => (
                        <li key={act.key}>
                            <ListRow
                                type="button"
                                title={act.label}
                                subtitle={act.sublabel}
                                onClick={act.onSelect}
                                aria-busy="false"
                            />
                        </li>
                    ))}
                </ul>
            ) : null}
            {listedRows.length === 0 ? (
                <EmptyState
                    title={hiddenRows.length > 0 ? t('routes.addressList.allMatchingAddressesAreHidden') : t('routes.addressList.noMatchingAddresses')}
                    body={hiddenRows.length > 0
                        ? t('routes.addressList.showHiddenAddressesToSee')
                        : t('routes.addressList.tryADifferentSearchOr')}
                />
            ) : (
            <>
            {/* The kit has no list container, so native list semantics expose the address rows. */}
            {addressGroups.map((group) => (
            <Fragment key={group.key}>
            {group.title ? <SectionHeader as="h3" title={group.title} className={local.accountHeading} /> : null}
            <ul className={local.addrList} aria-label={group.title || t('home.addresses')}>
                {group.rows.map((row) => {
                    const d = chainRegistry.get(row.chainId);
                    const used = addressUsageByKey[`${row.chainId}:${String(row.address || '').toLowerCase()}`] === true;
                    const unavailable = pickerMode && row.record && pickerUnavailableReason
                        ? pickerUnavailableReason(row.record, row.chainId) || null
                        : null;
                    const pickerCurrent = pickerMode && Boolean(pickerSelectedAddress) && (
                        (pickerSelectedAddress.id && row.record?.id === pickerSelectedAddress.id)
                        || (row.chainId === (pickerSelectedAddress.chainId || pickerSelectedAddress.chain)
                            && String(row.address || '').toLowerCase()
                                === String(pickerSelectedAddress.address || '').toLowerCase())
                    );
                    return (
                        <li key={row.key}>
                            <ListRow
                                type="button"
                                disabled={unavailable ? true : undefined}
                                onClick={() => {
                                    if (unavailable) return;
                                    if (pickerMode && onPick && row.record) { onPick(row.record, row.chainId); return; }
                                    setSelected(row);
                                }}
                                aria-label={t('routes.addressList.viewAddress2', { address: row.address })}
                                aria-current={pickerCurrent ? 'true' : undefined}
                                aria-busy="false"
                                chevron
                                title={(
                                    <span className={local.addrRowMain}>
                                        {(row.label || isActiveRow(row) || row.record?.hidden || (pickerMode && used) || unavailable) ? (
                                            <span className={local.addrTopRow}>
                                                <span className={local.addrLabel}>{row.label || ''}</span>
                                                <span className={local.addrBadges}>
                                                    {isActiveRow(row) ? (
                                                        <span className={local.addrActive}>{t('settings.developer.active')}</span>
                                                    ) : null}
                                                    {row.record?.hidden ? (
                                                        <span className={local.addrHidden}>{t('routes.addressList.hidden')}</span>
                                                    ) : null}
                                                    {pickerMode && used ? (
                                                        <span className={local.addrHidden}>{t('routes.addressList.used')}</span>
                                                    ) : null}
                                                    {unavailable ? (
                                                        <span className={local.addrHidden}>{unavailable}</span>
                                                    ) : null}
                                                </span>
                                            </span>
                                        ) : null}
                                        <span className={local.addrLine1}>
                                            {d ? <ChainBadge descriptor={d} size="sm" showName={false} /> : null}
                                            <AddressText address={row.address} fit />
                                            {row.multisig ? (
                                                <MultisigBadge
                                                    threshold={row.multisig.threshold}
                                                    cosignerCount={row.multisig.cosignerCount}
                                                    scheme={row.multisig.scheme}
                                                    size="sm"
                                                />
                                            ) : null}
                                        </span>
                                    </span>
                                )}
                                subtitle={(
                                    <span className={local.addrLine2}>
                                        <span className={local.addrAmount}>{amountTextFor(row)}</span>
                                        {fiatTextFor(row) ? (
                                            <span className={local.addrFiat}>{balancesHidden ? '•••' : fiatTextFor(row)}</span>
                                        ) : null}
                                    </span>
                                )}
                            />
                        </li>
                    );
                })}
            </ul>
            </Fragment>
            ))}
            {visibleAddressCount < listedRows.length ? (
                <div className={styles.pagination} aria-live="polite">
                    <span className={styles.paginationCount}>
                        {t('addressList.pagination', {
                            shown: Math.min(visibleAddressCount, listedRows.length),
                            total: listedRows.length,
                        })}
                    </span>
                    <Button type="button" variant="secondary" icon={<Icon.ChevronDownIcon />} onClick={showMoreAddresses}>
                        {t('routes.addressList.showMoreAddresses')}
                    </Button>
                </div>
            ) : null}
            </>
            )}
            {!pickerMode && hiddenRows.length > 0 ? (
                <Button
                    type="button"
                    variant="ghost"
                    className={local.hiddenToggle}
                    onClick={() => setShowHidden((value) => !value)}
                    aria-expanded={showHidden}
                >
                    {showHidden
                        ? t('addressList.hidden.hide', { count: hiddenRows.length })
                        : t('addressList.hidden.show', { count: hiddenRows.length })}
                </Button>
            ) : null}
        </ListPage>,
    );
}
