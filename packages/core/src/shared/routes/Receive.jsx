// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { isDeviceAddressSource, isUnlinkedDeviceAddress } from '../../schemas/constants.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { AddressField, AddressText, Button, CopyButton, EmptyState, FormNotice, FormPage, Icon, ListPage, MultisigBadge, Notice, PageHeader, Screen, StatusMessage } from '@xchain-wallet/core/ui';
import {
    registry as registryLib,
    uri as uriLib,
} from '@xchain-wallet/core';
import { coinToFiatExact, fiatToCoin } from '../../flows/priceLookup.js';
import { useFiatRate } from '../hooks/useFiatRate.js';
import { useTokenInfo } from '../hooks/useTokenInfo.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useSettings } from '../hooks/useSettings.js';
import { useWalletMode } from '../hooks/useWalletMode.js';
import { isDemoWallet } from '../../flows/demoMode.js';
import { receiveAddressUsage } from '../../flows/receiveAddressUsage.js';
import { useToast } from '../components/ToastHost.jsx';
import { copyText } from '../clipboard.js';
import { shareContent, ShareOutcome, toWebShareData } from '../share.js';
import { dataUrlToBlob } from '../dataUrl.js';
import { AmountField } from '../components/AmountField.jsx';
// Receive picks its coin or token with the standard Token field and the
// shared TokenPicker.
import { TokenField } from '../components/TokenField.jsx';
import { TokenPicker } from './TokenPicker.jsx';
import { OwnAddressPickerScreen } from '../components/OwnAddressPickerScreen.jsx';
import { ActionList, ActionListItem } from '../components/ActionList.jsx';
import { XChainExplorerIcon } from '../components/ExplorerFavicon.jsx';
import { AddAddressModal } from './AddAddressModal.jsx';
import {
    formatWithThousands,
    countNonCommaBefore,
    indexAfterNonCommaCount,
    roundDecimalString,
} from '../utils/amountFormat.js';
import { pickDefaultChainId, recordLastUsedChain } from '../chainSelection.js';
import { addressTypeLabel } from '../utils/addressTypeLabel.js';
import { explorerPageUrl } from '../utils/explorerLinks.js';
import { loadSupportedAddressTypes, offeredAddressType } from '../utils/supportedAddressTypes.js';
import {
    RECEIVE_QR_ERROR_CORRECTION,
    receiveQrUri,
    requestLabelFor,
} from '../utils/receiveQrUri.js';
import { Settings } from './Settings.jsx';
import {
    hasAvailableChain,
    NO_CHAINS_BODY,
    NO_CHAINS_TITLE,
} from '../utils/chainAvailability.js';
// Ahead of the route's own sheet, so the shared button base loads first and
// the explorer link's rules follow it; a CSS-file composes would inline a
// second copy of Button.module.css that re-applies .btn over other buttons.
import styles from './Receive.module.css';
import qrStyles from '../../ui/QrDisplay.module.css';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/addressList.js';
import '../../i18n/locales/en/history.js';
import '../../i18n/locales/en/multisig.js';
import '../../i18n/locales/en/receive.js';
import '../../i18n/locales/en/hardwareConnect.js';
import '../../i18n/locales/en/screens/g02b.js';
import '../../i18n/locales/en/screens/g11.js';
import '../../i18n/locales/en/screens/pinned18.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/verifySignature.js';

const chainRegistry = registryLib.defaultRegistry();
const NATIVE_COIN_DECIMALS = 8;
const TOKEN_AMOUNT_MAX_DECIMALS = 18;
const QR_FALLBACK_PIXEL_SIZE = 512;

export { requestLabelFor };

/** Whether an address's balances hold any coin or token. */
function holdsCoins(balances) {
    return [balances?.native, ...(Array.isArray(balances?.tokens) ? balances.tokens : [])]
        .some((entry) => /[1-9]/.test(String(entry?.quantity ?? '')));
}

/** A leading decimal mark is a zero whole part (".5" is 0.5), never a dropped key that leaves the "5" to read as five coins. */
export function withLeadingZero(typed) {
    return typed.startsWith('.') ? `0${typed}` : typed;
}

export function qrPixelSizeFor(cssWidth, devicePixelRatio) {
    const width = Number(cssWidth);
    if (!Number.isFinite(width) || width <= 0) return QR_FALLBACK_PIXEL_SIZE;
    const ratio = Number(devicePixelRatio);
    const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
    return Math.ceil(width * safeRatio);
}

// Below this the code gets too small to scan reliably, so a window that
// cannot fit a code this big beside the address and Copy row scrolls instead.
export const QR_FIT_MIN_SIZE = 128;

/**
 * The largest QR side, in CSS px, that keeps the code, the address field and
 * the Copy row inside the route scroller's visible height without scrolling.
 * `contentTop` is the QR's top in the scroller's content (independent of the
 * scroll position) and `belowQr` the distance from the QR's bottom to the
 * Copy row's bottom, which does not depend on the QR's size. Returns null when
 * there is nothing to fit (no measurable scroller) or when the fitted code
 * would fall below QR_FIT_MIN_SIZE; the width cap then applies alone.
 */
export function qrFitSize({ viewportHeight, paddingBottom = 0, contentTop, belowQr }) {
    const values = [viewportHeight, paddingBottom, contentTop, belowQr].map(Number);
    if (values.some((value) => !Number.isFinite(value))) return null;
    const [height, padding, top, below] = values;
    if (height <= 0) return null;
    const fit = Math.floor(height - padding - top - below);
    return fit >= QR_FIT_MIN_SIZE ? fit : null;
}

/** The nearest ancestor that scrolls vertically, or null for the document. */
function verticalScroller(element) {
    for (let node = element?.parentElement; node && node !== document.body; node = node.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) return node;
    }
    return null;
}

// descriptor.coin is the long coin name ('bitcoin' / 'litecoin' / 'dogecoin');
// the user-facing native ticker is the short symbol ('BTC' / 'LTC' / 'DOGE').
// Uppercasing descriptor.coin directly leaks 'BITCOIN' into hints and labels.
const NATIVE_TICKER_BY_COIN = { bitcoin: 'BTC', litecoin: 'LTC', dogecoin: 'DOGE' };
function nativeTickerFor(descriptor) {
    if (!descriptor?.coin) return null;
    return NATIVE_TICKER_BY_COIN[descriptor.coin] || descriptor.coin.toUpperCase();
}

function requestTickFor(prefill) {
    if (!prefill?.tick || !prefill?.chainId) return '';
    const descriptor = chainRegistry.get(prefill.chainId);
    const nativeTicker = nativeTickerFor(descriptor);
    if (nativeTicker && prefill.tick.toUpperCase() === nativeTicker) return '';
    return prefill.tick.toUpperCase();
}

function newestAddressOfType(addresses, addressType) {
    let newest = null;
    let imported = null;
    let newestIndex = -1;
    for (const candidate of addresses || []) {
        if (candidate?.role === 'dispenser') continue;
        if (candidate?.addressType !== addressType) continue;
        if (candidate?.source === 'imported-wif') {
            imported = candidate;
            continue;
        }
        if (!['hd', 'watch-only'].includes(candidate.source || 'hd')
            && !isDeviceAddressSource(candidate.source)) continue;
        const parts = typeof candidate.derivationPath === 'string'
            ? candidate.derivationPath.split('/')
            : [];
        if (parts.length < 2 || parts[parts.length - 2] !== '0') continue;
        const index = Number(parts[parts.length - 1]);
        if (Number.isInteger(index) && index >= 0 && index > newestIndex) {
            newest = candidate;
            newestIndex = index;
        }
    }
    return newest || imported;
}

function addressUsageKey(chainId, address) {
    return `${chainId}:${String(address || '').toLowerCase()}`;
}

function preferredAddressOfType(addresses, addressType, chainId, usageByKey) {
    const unused = (addresses || []).filter((candidate) => (
        usageByKey[addressUsageKey(chainId, candidate?.address)] === false
    ));
    return newestAddressOfType(unused, addressType)
        || newestAddressOfType(addresses, addressType);
}

/**
 * Receive view: pick a chain, show the newest persisted HD address as
 * a BIP21-encoded QR, copy-to-clipboard, and optionally derive a fresh
 * next-index address through the host's unlocked signer session.
 *
 * Chain picker options are filtered to the chains this wallet has at
 * least one address on; a later piece may add "add a chain" when the
 * wallet is ready to grow into a new registry entry.
 *
 * @param {object} props
 * @param {string} props.walletId
 * @param {string} [props.accountId]   active BIP44 account; when set, scopes addresses + new-receive derivation to that account
 * @param {{ chainId?: string, tick?: string, kind?: string, displayName?: string, divisibility?: number | null, imageUrl?: string | null, address?: string }} [props.prefill]   address: open on this one of the chain's addresses instead of the newest
 *        Selection from ReceivePicker. `chainId` becomes the active
 *        chain; `tick` pre-fills the Token field unless it matches the
 *        chain's native ticker (no point encoding `?tick=BTC` on a
 *        BTC-native QR).
 * @param {() => void} [props.onBack]
 * @param {() => void} [props.onChangeAsset]   Unused; the Token field opens TokenPicker inside Receive.
 * @param {(address: any) => void} [props.onShowPrivateKey]   opens the key page of one of this wallet's own addresses
 */
export function Receive({ walletId, accountId, prefill = null, onBack, onChangeAsset, onShowPrivateKey }) {
    const { messaging, shell } = useMessaging();
    const variant = screenVariantFor(shell);
    const { showToast } = useToast();
    const settingsState = useSettings();
    const { settings } = settingsState;
    // An air-gapped signer wallet promises the receive screen is hidden.
    // Refused here as well as in the nav, because the palette and
    // `xchain:` URI intents both reach this route without a nav click.
    const { isSignerMode } = useWalletMode(walletId);
    const [chainsByWallet, setChainsByWallet] = useState(
        /** @type {Record<string, any[]> | null} */ (null),
    );
    const [walletFormat, setWalletFormat] = useState(/** @type {string | null | undefined} */ (undefined));
    const [activeChainId, setActiveChainId] = useState(
        /** @type {string | null} */ (prefill?.chainId || null),
    );
    const [loadedAddress, setAddress] = useState(/** @type {any | null} */ (null));
    const [addressContextKey, setAddressContextKey] = useState('');
    const [addressType, setAddressType] = useState('');
    // Receive-address picker: the QR icon on the Address field opens the
    // wallet's own address list for the active chain; picking one becomes
    // the address the QR / request encodes. A chain switch re-runs the
    // newest-address effect and resets the pick, which is the right
    // default for a new chain.
    const [addressPickerOpen, setAddressPickerOpen] = useState(false);
    const [addressUsageByKey, setAddressUsageByKey] = useState(
        /** @type {Record<string, boolean>} */ ({}),
    );
    const chainsByWalletRef = useRef(/** @type {Record<string, any[]> | null} */ (null));
    chainsByWalletRef.current = chainsByWallet;
    const addressUsageRef = useRef(/** @type {Record<string, boolean>} */ ({}));
    const addressTypeRef = useRef('');
    const addressManuallySelectedRef = useRef(false);
    // Labels are not edited on Receive. The Token field's pick lives here; a pick made on another chain
    // (before an address-picker chain switch) falls back to the native coin.
    const [tokenPickerOpen, setTokenPickerOpen] = useState(false);
    const [tokenPick, setTokenPick] = useState(
        /** @type {{ chainId: string, tick: string, divisibility?: number | null } | null} */ (null),
    );
    const [qrPixelSize, setQrPixelSize] = useState(QR_FALLBACK_PIXEL_SIZE);
    const qrSurfaceRef = useRef(/** @type {HTMLDivElement | null} */ (null));
    const qrActionsRef = useRef(/** @type {HTMLDivElement | null} */ (null));
    const [qrFit, setQrFit] = useState(/** @type {number | null} */ (null));
    const [renderedQr, setRenderedQr] = useState(
        /** @type {{ uri: string, dataUrl: string } | null} */ (null),
    );
    const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
    const verifyRequestRef = useRef(0);

    const requestedChainId = prefill?.chainId || activeChainId;
    const receiveContextKey = JSON.stringify([walletId, accountId || '', activeChainId || '', requestedChainId || '']);
    const receiveContextRef = useRef(receiveContextKey);
    receiveContextRef.current = receiveContextKey;
    const address = addressContextKey === receiveContextKey ? loadedAddress : null;
    const hasReceiveAddress = typeof address?.address === 'string'
        && address.address.length > 0;
    const currentAddressIdRef = useRef(address?.id || null);
    currentAddressIdRef.current = address?.id || null;

    // "the account holds no address anywhere" is a state, not an
    // error. It used to render as a red alert string and nothing else, so
    // Receive - the very screen Home tells you to use to generate one -
    // dead-ended. It now carries the cure: a CTA onto Add addresses,
    // whose coin list reaches past the (empty) occupied set.
    // Unreachable while seeding works; this is the fallback surface for
    // when it doesn't.
    const [noAddresses, setNoAddresses] = useState(false);
    const [addAddressOpen, setAddAddressOpen] = useState(false);
    const [networkSettingsOpen, setNetworkSettingsOpen] = useState(false);
    // Bumped after a generate so the chain list + newest address reload.
    const [reloadKey, setReloadKey] = useState(0);

    const selectReceiveChain = useCallback((chainId) => {
        if (!chainId) return;
        setActiveChainId(chainId);
        void recordLastUsedChain(messaging, chainId);
    }, [messaging]);

    const handleAddressesGenerated = useCallback((_count, chainId) => {
        if (chainId) selectReceiveChain(chainId);
        setReloadKey((k) => k + 1);
    }, [selectReceiveChain]);

    // §17.6 hardware receive-address confirmation. HW addresses are
    // host-mediated, so a compromised computer could swap the deposit
    // address the wallet shows. The user confirms it on the device's
    // trusted screen before depositing. status: idle | checking |
    // confirmed | mismatch | error.
    const [hwVerify, setHwVerify] = useState(
        /** @type {{ status: string, message: string }} */ ({ status: 'idle', message: '' }),
    );

    // §22 + §42.9 multisig receive integration. When the wallet has a
    // persisted MultisigConfig (Step 17) and the active chain is a
    // valid network for that config, we fetch and surface the
    // multisig output address alongside the regular single-key QR.
    // §56.3 pre-launch Step 4: multiple multisig configs per wallet.
    // Receive renders one section per config; the QR map keys QR data
    // URLs by config id so each section shows its own QR alongside
    // the badge + cosigner names.
    const [multisigs, setMultisigs] = useState(
        /** @type {Array<{ multisigConfigId: string, address: string, schemeLabel: string, threshold: number, cosignerCount: number, cosignerNames: string[], scheme: string }>} */ ([]),
    );
    const canShowKey = typeof onShowPrivateKey === 'function';
    const [sharedKeyAddresses, setSharedKeyAddresses] = useState(/** @type {Record<string, any>} */ ({}));
    const [multisigQrs, setMultisigQrs] = useState(/** @type {Record<string, string>} */ ({}));

    useEffect(() => {
        setChainsByWallet(null);
        setWalletFormat(undefined);
        setActiveChainId(prefill?.chainId || null);
        setAddress(null);
        setAddressContextKey('');
        setAddressType('');
        addressTypeRef.current = '';
        setRenderedQr(null);
        setLoadError(null);
        setNoAddresses(false);
        setMultisigs([]);
        setMultisigQrs({});
        setAddressPickerOpen(false);
        setAddressUsageByKey({});
        addressUsageRef.current = {};
        addressManuallySelectedRef.current = false;
        setAddAddressOpen(false);
        setTokenPickerOpen(false);
        setTokenPick(null);
    }, [walletId, accountId, prefill?.chainId]);

    useEffect(() => {
        verifyRequestRef.current += 1;
    }, [receiveContextKey]);

    useEffect(() => () => {
        verifyRequestRef.current += 1;
    }, []);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const [byChain, chainSettings, wallets] = await Promise.all([
                    messaging.getAddressesByChain(walletId, accountId),
                    typeof messaging.getSettings === 'function'
                        ? Promise.resolve(messaging.getSettings()).catch(() => null)
                        : Promise.resolve(null),
                    typeof messaging.listWallets === 'function'
                        ? Promise.resolve(messaging.listWallets()).catch(() => null)
                        : Promise.resolve(null),
                ]);
                if (cancelled) return;
                setChainsByWallet(byChain);
                setWalletFormat(
                    Array.isArray(wallets)
                        ? (wallets.find((wallet) => wallet?.id === walletId)?.format || null)
                        : null,
                );
                if (Object.keys(byChain || {}).length > 0) {
                    // `byChain` is in address-creation order, so opening on
                    // its first key opened Receive on the wallet's OLDEST
                    // chain forever whenever ReceivePicker sent no prefill.
                    // Prefer the last-used chain instead, behind a chainId
                    // set by ReceivePicker's prefill (or a chain the user
                    // already picked here), and ahead of the first-key
                    // fallback, exactly as Send does.
                    setActiveChainId((prev) => pickDefaultChainId(byChain, {
                        explicitChainId: prev,
                        settings: chainSettings,
                    }));
                    setNoAddresses(false);
                } else {
                    setNoAddresses(true);
                }
            } catch {
                if (!cancelled) {
                    setLoadError(t('screen.receive.addressesLoadFailed', undefined, "Couldn't load addresses. Check your connection and try again."));
                }
            }
        })();
        return () => { cancelled = true; };
    }, [walletId, accountId, messaging, reloadKey]);

    useEffect(() => {
        if (!activeChainId) return undefined;
        let cancelled = false;
        setAddress(null);
        setAddressContextKey('');
        setAddressType('');
        addressTypeRef.current = '';
        setLoadError(null);
        setAddressUsageByKey({});
        addressUsageRef.current = {};
        addressManuallySelectedRef.current = false;
        (async () => {
            try {
                const newest = await messaging.getNewestAddress(
                    walletId,
                    activeChainId,
                    accountId,
                );
                const nextDescriptor = chainRegistry.get(activeChainId);
                const offered = await loadSupportedAddressTypes(messaging, nextDescriptor);
                // A newest address of a type the SDK cannot generate (stored by an
                // older build or imported) keeps its record; the screen opens on the
                // chain default instead, on that type's own address when one exists.
                const nextType = offeredAddressType(
                    newest?.addressType,
                    offered,
                    nextDescriptor?.defaultAddressType,
                );
                const typeSwapped = Boolean(newest?.addressType) && nextType !== newest.addressType;
                const swappedAddresses = typeSwapped
                    ? ((await messaging.getAddressesByChain(walletId, accountId))?.[activeChainId] || [])
                    : null;
                if (!cancelled) {
                    setAddressContextKey(receiveContextKey);
                    addressTypeRef.current = nextType;
                    const chainAddresses = swappedAddresses || chainsByWalletRef.current?.[activeChainId] || [];
                    const includesNewest = newest && chainAddresses.some((candidate) => (
                        candidate?.id === newest.id
                    ));
                    const preferred = (!newest || includesNewest || typeSwapped)
                        ? preferredAddressOfType(
                            chainAddresses,
                            nextType,
                            activeChainId,
                            addressUsageRef.current,
                        )
                        : null;
                    // An address handed in by the caller (the address detail's
                    // Receive tile) wins over the newest pick, and counts as a
                    // manual pick so the usage lookup does not swap it away.
                    let requested = null;
                    if (prefill?.address && prefill.chainId === activeChainId) {
                        const known = swappedAddresses
                            || chainsByWalletRef.current?.[activeChainId]
                            || (await messaging.getAddressesByChain(walletId, accountId))?.[activeChainId]
                            || [];
                        requested = known.find((candidate) => candidate?.address === prefill.address) || null;
                    }
                    if (cancelled) return;
                    if (requested) {
                        addressManuallySelectedRef.current = true;
                        addressTypeRef.current = requested.addressType || nextType;
                        setAddress(requested);
                        setAddressType(requested.addressType || nextType);
                    } else {
                        setAddress(preferred || (typeSwapped ? null : newest));
                        setAddressType(nextType);
                    }
                }
            } catch {
                if (!cancelled) {
                    setLoadError(t('screen.receive.addressLoadFailed', undefined, "Couldn't load the receive address. Check your connection and try again."));
                }
            }
        })();
        return () => { cancelled = true; };
        // reloadKey: a generate lands a new newest-index address on the
        // chain already selected, which the chain-list effect alone would
        // not pick up.
    }, [walletId, accountId, activeChainId, messaging, reloadKey, receiveContextKey, prefill?.address]);

    useEffect(() => {
        if (!activeChainId || !chainsByWallet
            || (typeof messaging.getWalletHistoryBatch !== 'function'
                && typeof messaging.getAddressHistory !== 'function')) {
            return undefined;
        }
        // A demo wallet's addresses stay off every explorer. The demo lands
        // on mainnet, so this lookup would otherwise send its throwaway
        // addresses to a public mainnet explorer the moment Receive opens.
        if (isDemoWallet(walletId)) return undefined;
        const candidates = chainsByWallet[activeChainId] || [];
        const contextKey = receiveContextKey;
        let cancelled = false;
        receiveAddressUsage({
            messaging,
            walletId,
            chainId: activeChainId,
            addresses: candidates.map((candidate) => candidate.address),
        }).then((usageByAddress) => {
            if (cancelled || receiveContextRef.current !== contextKey) return;
            const next = {};
            for (const [candidateAddress, used] of Object.entries(usageByAddress)) {
                next[addressUsageKey(activeChainId, candidateAddress)] = used;
            }
            addressUsageRef.current = next;
            setAddressUsageByKey(next);
            if (!addressManuallySelectedRef.current) {
                // Only swap to a better pick; a list with no address of the
                // shown type keeps the address the newest-address load chose.
                const preferred = preferredAddressOfType(
                    candidates,
                    addressTypeRef.current,
                    activeChainId,
                    next,
                );
                if (preferred) setAddress(preferred);
            }
        }).catch(() => undefined);
        return () => { cancelled = true; };
    }, [walletId, activeChainId, chainsByWallet, messaging, receiveContextKey]);

    // §17.6: is the shown address backed by a hardware signer? Only those
    // need (and support) on-device confirmation. Reset the verify state
    // whenever the shown address changes.
    const isHwAddress = hasReceiveAddress
        && (isDeviceAddressSource(address.source));
    const hwDeviceLabel = address?.source === 'ledger'
        ? t('hardwareConnect.vendor.ledger', undefined, 'Ledger')
        : address?.source === 'trezor'
            ? t('hardwareConnect.vendor.trezor', undefined, 'Trezor')
            : t('screen.receive.device', undefined, 'device');
    useEffect(() => {
        setHwVerify({ status: 'idle', message: '' });
    }, [address?.id]);

    useEffect(() => {
        const surface = qrSurfaceRef.current;
        if (!surface) return undefined;

        const scroller = verticalScroller(surface);

        // Size the code from the height the route scroller shows as well as
        // from its width, so a short window (the 360x600 extension popup)
        // keeps the code, the address and the Copy row on screen together.
        // Every term is independent of the code's own size, so applying the
        // result never changes the next measurement.
        const fitToHeight = () => {
            // The Copy row is the action list's first row, not the whole list.
            const copyRow = qrActionsRef.current?.querySelector('li') ?? qrActionsRef.current?.firstElementChild;
            const surfaceRect = surface.getBoundingClientRect?.();
            const copyRect = copyRow?.getBoundingClientRect?.();
            if (!surfaceRect || !copyRect) return null;
            if (!scroller) {
                return qrFitSize({
                    viewportHeight: window.innerHeight,
                    contentTop: surfaceRect.top + window.scrollY,
                    belowQr: copyRect.bottom - surfaceRect.bottom,
                });
            }
            const scrollerRect = scroller.getBoundingClientRect();
            return qrFitSize({
                viewportHeight: scroller.clientHeight,
                paddingBottom: parseFloat(getComputedStyle(scroller).paddingBottom) || 0,
                contentTop: surfaceRect.top - scrollerRect.top - scroller.clientTop + scroller.scrollTop,
                belowQr: copyRect.bottom - surfaceRect.bottom,
            });
        };

        const measure = (observedWidth) => {
            const fallbackWidth = surface.getBoundingClientRect?.().width || 0;
            const width = Number(observedWidth) > 0 ? Number(observedWidth) : fallbackWidth;
            const nextSize = qrPixelSizeFor(width, window.devicePixelRatio);
            setQrPixelSize((current) => (current === nextSize ? current : nextSize));
            const nextFit = fitToHeight();
            setQrFit((current) => (current === nextFit ? current : nextFit));
        };
        measure();

        const onWindowResize = () => measure();
        window.addEventListener('resize', onWindowResize);
        let observer;
        if (typeof ResizeObserver === 'function') {
            observer = new ResizeObserver((entries) => {
                const own = entries.find((entry) => entry.target === surface);
                measure(own?.contentRect?.width);
            });
            observer.observe(surface);
            if (scroller) observer.observe(scroller);
        }
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', onWindowResize);
        };
    }, [address?.id, activeChainId, loadError]);

    // The error sits first in the page content, but the device check is lower
    // down: bring the error into view so a failed tap is not silent on a phone.
    const hwVerifyFailed = hwVerify.status === 'mismatch' || hwVerify.status === 'error';
    useEffect(() => {
        if (!hwVerifyFailed) return;
        document.getElementById('receive-hw-verify-error')?.scrollIntoView?.({ block: 'nearest' });
    }, [hwVerifyFailed]);

    const verifyOnDevice = useCallback(async () => {
        if (!hasReceiveAddress || !activeChainId) return;
        if (typeof messaging.verifyReceiveAddress !== 'function') {
            setHwVerify({ status: 'error', message: t('screen.receive.verifyUnavailable', undefined, "This app can't verify the address on your hardware wallet.") });
            return;
        }
        const request = ++verifyRequestRef.current;
        const contextKey = receiveContextKey;
        const addressId = address.id;
        const shownAddress = address.address;
        const isCurrentRequest = () => (
            verifyRequestRef.current === request
            && receiveContextRef.current === contextKey
            && currentAddressIdRef.current === addressId
        );
        setHwVerify({ status: 'checking', message: '' });
        try {
            const res = await messaging.verifyReceiveAddress({
                walletId,
                chainId: activeChainId,
                addressId: address.id,
                signerId: address.signerId,
            });
            if (!isCurrentRequest()) return;
            // The device's own address must be the one on screen: a reply
            // that says confirmed for any other address (or none) is a
            // substituted or broken answer, never a verification.
            const deviceMatches = typeof res?.deviceAddress === 'string'
                && res.deviceAddress === shownAddress;
            if (res?.confirmed === true && deviceMatches) {
                setHwVerify({ status: 'confirmed', message: '' });
            } else {
                setHwVerify({ status: 'mismatch', message: '' });
            }
        } catch (err) {
            if (!isCurrentRequest()) return;
            if (err?.name === 'HardwareAddressMismatchError') {
                setHwVerify({ status: 'mismatch', message: '' });
            } else {
                setHwVerify({
                    status: 'error',
                    message: t('screen.receive.verifyFailed', undefined, "Couldn't verify the address on your hardware wallet. Reconnect it and try again."),
                });
            }
        }
    }, [address, hasReceiveAddress, activeChainId, walletId, messaging, receiveContextKey]);

    // Derive the multisig output address whenever chain changes, if
    // this wallet has a MultisigConfig. Failures are non-fatal; we
    // simply don't render the multisig panel (e.g. wallet has no
    // multisig config, or the active chain doesn't match the config's
    // network kind). The single-key flow continues to work either way.
    useEffect(() => {
        if (!activeChainId) {
            setMultisigs([]);
            setMultisigQrs({});
            return undefined;
        }
        let cancelled = false;
        setMultisigs([]);
        setMultisigQrs({});
        if (typeof messaging.listMultisigReceiveAddresses === 'function') {
            messaging.listMultisigReceiveAddresses({ walletId, chainId: activeChainId })
                .then((list) => {
                    if (cancelled) return;
                    setMultisigs(Array.isArray(list) ? list : []);
                })
                .catch(() => { if (!cancelled) setMultisigs([]); });
        } else if (typeof messaging.getMultisigReceiveAddress === 'function') {
            // Backward compat: shells pinned before pre-launch Step 4
            // ship only the singular helper.
            messaging.getMultisigReceiveAddress({ walletId, chainId: activeChainId })
                .then((rec) => {
                    if (cancelled) return;
                    setMultisigs(rec ? [rec] : []);
                })
                .catch(() => { if (!cancelled) setMultisigs([]); });
        }
        return () => { cancelled = true; };
    }, [walletId, activeChainId, messaging]);

    // Find the key row shown with the notice about shared addresses.
    useEffect(() => {
        setSharedKeyAddresses({});
        const held = multisigs.filter((multisig) => multisig.address && multisig.localPublicKey);
        if (held.length === 0 || !canShowKey || typeof messaging.getAddressBalances !== 'function') {
            return undefined;
        }
        let cancelled = false;
        (async () => {
            const byChain = await messaging.getAddressesByChain(walletId).catch(() => null);
            const own = (byChain?.[activeChainId] || []).filter((candidate) => (
                !isDeviceAddressSource(candidate?.source)
            ));
            for (const { address: shared, localPublicKey, multisigConfigId } of held) {
                const record = own.find(({ publicKey }) => (
                    String(publicKey || '').toLowerCase() === localPublicKey.toLowerCase()
                ));
                if (!record) continue;
                const balances = await messaging.getAddressBalances(activeChainId, shared).catch(() => null);
                if (cancelled) return;
                if (holdsCoins(balances)) {
                    setSharedKeyAddresses((prev) => ({ ...prev, [multisigConfigId]: record }));
                }
            }
        })();
        return () => { cancelled = true; };
    }, [multisigs, activeChainId, walletId, messaging, canShowKey]);

    useEffect(() => {
        if (!multisigs || multisigs.length === 0) {
            setMultisigQrs({});
            return undefined;
        }
        const descriptor = chainRegistry.get(activeChainId ?? '');
        let cancelled = false;
        Promise.all(multisigs.filter((m) => m.address).map(async (m) => {
            try {
                const uri = descriptor
                    ? uriLib.encodeBip21Uri({ scheme: descriptor.uriScheme, address: m.address })
                    : m.address;
                const dataUrl = await QRCode.toDataURL(uri, {
                    errorCorrectionLevel: RECEIVE_QR_ERROR_CORRECTION,
                    margin: 4,
                    width: qrPixelSize,
                    color: { dark: '#0F172A', light: '#FFFFFF' },
                });
                return [m.multisigConfigId, dataUrl];
            } catch {
                return [m.multisigConfigId, null];
            }
        })).then((entries) => {
            if (cancelled) return;
            const next = {};
            for (const [id, url] of entries) if (url) next[id] = url;
            setMultisigQrs(next);
        });
        return () => { cancelled = true; };
    }, [multisigs, activeChainId, qrPixelSize]);

    // Unified QR effect lives below; see the `qrUri` memo. Driven by
    // address + active chain + the optional amount/tick customization.

    const descriptor = activeChainId ? chainRegistry.get(activeChainId) : null;
    const addressExplorerUrl = explorerPageUrl({
        chainId: activeChainId,
        kind: 'address',
        value: address?.address,
        settings,
    });

    // Inline payment-request fields, visible by default so customizing
    // the QR is a single-glance affair. As the amount changes, the QR
    // re-renders. Token tick seeds from a non-native ReceivePicker prefill
    // so the QR encodes the requested token without manual entry.
    const [reqAmount, setReqAmount] = useState('');
    const [amountError, setAmountError] = useState(/** @type {string | null} */ (null));
    // The Token field pick wins over the ReceivePicker prefill while it
    // is on the shown chain; the native coin is the empty request tick.
    const pickedToken = tokenPick?.chainId === activeChainId ? tokenPick : null;
    const reqTick = requestTickFor(pickedToken || prefill);

    // Fiat-aware amount entry, mirrors Send. Canonical `reqAmount` stays
    // coin-scale (it's what the QR/URI encodes); when the user toggles
    // to fiat mode we edit `fiatAmount` and derive the coin value via
    // priceLookup. Fiat support is only meaningful for the chain's
    // native asset; we hide the toggle for non-native token requests.
    const [amountInputMode, setAmountInputMode] = useState(/** @type {'coin' | 'fiat'} */ ('coin'));
    const [fiatAmount, setFiatAmount] = useState('');
    const amountInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));

    const fiatCurrency = settings?.fiatCurrency || t('screen.receive.usd', undefined, 'USD');
    const isNativeRequest = useMemo(() => {
        const requestTick = reqTick.trim().toUpperCase();
        if (!requestTick) return true;
        const native = nativeTickerFor(activeChainId ? chainRegistry.get(activeChainId) : null);
        return native ? requestTick === native : false;
    }, [reqTick, activeChainId]);
    const requestTokenInfo = useTokenInfo({
        chainId: activeChainId,
        tick: reqTick,
        skip: isNativeRequest || !reqTick,
    });
    // The live explorer omits divisibility, so TokenInfo carries null. Number(null)
    // is 0, which would cap a divisible token at whole units and erase a valid
    // amount; an unknown divisibility keeps the coin-precision fallback instead.
    const divisibilityRaw = (pickedToken ? pickedToken.divisibility : prefill?.divisibility)
        ?? requestTokenInfo?.divisibility;
    const selectedDivisibility = divisibilityRaw == null || divisibilityRaw === ''
        ? Number.NaN
        : Number(divisibilityRaw);
    const requestDivisibility = isNativeRequest
        ? NATIVE_COIN_DECIMALS
        : Number.isInteger(selectedDivisibility) && selectedDivisibility >= 0
            ? Math.min(selectedDivisibility, TOKEN_AMOUNT_MAX_DECIMALS)
            : NATIVE_COIN_DECIMALS;

    useEffect(() => {
        if (!reqAmount.includes('.')) return;
        const fraction = reqAmount.split('.')[1] || '';
        if (fraction.length <= requestDivisibility) return;
        setReqAmount('');
        setAmountError(t('screen.receive.amountPrecision', { count: requestDivisibility }, 'Amount can have at most {count} decimal places.'));
    }, [reqAmount, requestDivisibility]);
    // Oracle-primary with CoinGecko fallback (§45); the
    // fallback is gated on the privacy.priceDataEnabled setting.
    const fiatRate = useFiatRate({
        chainCoin: isNativeRequest && activeChainId
            ? chainRegistry.get(activeChainId)?.coin
            : null,
        fiatCurrency,
        allowCoingeckoFallback: settings?.privacy?.priceDataEnabled !== false,
        enabled: chainRegistry.get(activeChainId || '')?.networkKind === 'mainnet',
    });

    const onAmountFieldChange = useCallback((rawValue, cursorPos) => {
        const typedValue = String(rawValue).replace(/,/g, '');
        const stripped = withLeadingZero(typedValue);
        const validDecimal = /^\d+(?:\.\d*)?$/.test(stripped);
        const fraction = stripped.includes('.') ? stripped.split('.')[1] : '';
        const exceedsCoinPrecision = amountInputMode === 'coin'
            && fraction.length > requestDivisibility;
        if (stripped !== '' && (!validDecimal || exceedsCoinPrecision)) {
            setAmountError(exceedsCoinPrecision
                ? t('screen.receive.amountPrecision', { count: requestDivisibility }, 'Amount can have at most {count} decimal places.')
                : t('screen.receive.amountInvalid', undefined, 'Enter the amount using numbers and a decimal point only.'));
            return;
        }
        setAmountError(null);
        if (amountInputMode === 'fiat') {
            setFiatAmount(stripped);
            if (!fiatRate) {
                if (stripped === '') setReqAmount('');
            } else {
                const derivedCoin = fiatToCoin(stripped, fiatRate, requestDivisibility);
                setReqAmount(derivedCoin != null ? derivedCoin : '');
            }
        } else {
            setReqAmount(stripped);
        }
        if (typeof cursorPos === 'number' && amountInputRef.current) {
            const formattedNew = formatWithThousands(stripped);
            const addedZero = stripped.length - typedValue.length;
            const nonCommaBefore = countNonCommaBefore(String(rawValue), cursorPos) + addedZero;
            const nextCursor = indexAfterNonCommaCount(formattedNew, nonCommaBefore);
            const el = amountInputRef.current;
            requestAnimationFrame(() => {
                if (el && document.activeElement === el) {
                    try { el.setSelectionRange(nextCursor, nextCursor); } catch { /* selection unavailable */ }
                }
            });
        }
    }, [amountInputMode, fiatRate, requestDivisibility]);

    const toggleAmountInputMode = useCallback(() => {
        if (!fiatRate) return;
        setAmountError(null);
        setAmountInputMode((prev) => {
            if (prev === 'coin') {
                const value = reqAmount ? coinToFiatExact(reqAmount, fiatRate) : null;
                setFiatAmount(value != null ? roundDecimalString(value, 2) : '');
                return 'fiat';
            }
            setFiatAmount('');
            return 'coin';
        });
    }, [reqAmount, fiatRate]);

    // If the request switches to a non-native token mid-edit, fiat
    // mode loses its rate; fall back to coin entry so the input
    // doesn't show an empty fiat label with no toggle.
    useEffect(() => {
        if (!fiatRate && amountInputMode === 'fiat') {
            setAmountInputMode('coin'); // i18n-ignore: internal amount-mode token
            setFiatAmount('');
        }
    }, [fiatRate, amountInputMode]);

    const nativeTicker = nativeTickerFor(descriptor);
    const canGenerateAddresses = walletFormat !== undefined && walletFormat !== 'wif-only';

    // The QR and text-copy paths share one BIP21-style payment request. The
    // optional chain extension distinguishes testnet from regtest, whose
    // address formats and URI schemes are otherwise identical.
    const qrUri = useMemo(() => receiveQrUri({
        descriptor,
        chainId: activeChainId,
        address: hasReceiveAddress ? address.address : null,
        label: address?.label,
        amount: reqAmount,
        tick: reqTick,
    }), [address, hasReceiveAddress, descriptor, activeChainId, reqAmount, reqTick]);

    useEffect(() => {
        if (!qrUri) {
            setRenderedQr(null);
            return undefined;
        }
        let cancelled = false;
        QRCode.toDataURL(qrUri, {
            errorCorrectionLevel: RECEIVE_QR_ERROR_CORRECTION,
            margin: 4,
            width: qrPixelSize,
            color: { dark: '#0F172A', light: '#FFFFFF' },
        })
            .then((dataUrl) => {
                if (!cancelled) setRenderedQr({ uri: qrUri, dataUrl });
            })
            .catch(() => { if (!cancelled) setRenderedQr(null); });
        return () => { cancelled = true; };
    }, [qrUri, qrPixelSize]);

    const qrDataUrl = renderedQr?.uri === qrUri ? renderedQr.dataUrl : null;

    // New address is the same page the Addresses plus button opens (the
    // in-page AddAddressModal, whose Back returns here), seeded with this
    // Receive's chain so it is for the network the user is looking at.
    const generateNewAddress = useCallback(() => {
        if (!canGenerateAddresses) return;
        setAddAddressOpen(true);
    }, [canGenerateAddresses]);

    // QR image actions. Copy writes the rendered PNG when the clipboard can
    // accept images. Share always offers the payment request, and attaches
    // the PNG only when the platform reports file-share support.
    //
    // Decode the PNG in-process because each shell's CSP limits connect-src
    // to wallet hosts and therefore refuses `fetch(dataUrl)`.
    const canCopyImages = useMemo(() => (
        typeof navigator !== 'undefined'
        && typeof navigator.clipboard?.write === 'function'
        && typeof ClipboardItem === 'function'
    ), []);

    const qrFileName = useMemo(() => {
        const addrPart = address?.address ? address.address.slice(0, 8) : 'address';
        const chainPart = descriptor?.id || activeChainId || 'qr';
        return `xchain-${chainPart}-${addrPart}.png`;
    }, [address?.address, descriptor?.id, activeChainId]);

    const copyQrImage = useCallback(async () => {
        if (!qrDataUrl) return;
        // A WebView without the async image clipboard (older Android
        // WebViews, Firefox before 127) cannot take a PNG at all. Copying
        // the payment link is the useful thing the button can still do
        // there, and the toast says which one happened.
        if (!canCopyImages) {
            const { ok } = await copyText(qrUri || address?.address || '');
            showToast({
                message: ok
                    ? t('screen.receive.imageCopyUnavailable', undefined, "This app can't copy images, so it copied the payment link instead.")
                    : t('screen.receive.linkCopyFailed', undefined, "Couldn't copy the payment link. Clipboard access is unavailable."),
                variant: ok ? 'default' : 'error',
            });
            return;
        }
        try {
            const blob = dataUrlToBlob(qrDataUrl);
            await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
            showToast({ message: t('screen.receive.qrCopied', undefined, 'QR code copied to clipboard.') });
        } catch (err) {
            // The browser's own wording ("Document is not focused") goes to
            // the log; the toast stays in plain words.
            console.error('Receive QR copy failed:', err); // eslint-disable-line no-console
            const { ok } = await copyText(qrUri || address?.address || '');
            showToast(ok
                ? { message: t('screen.receive.qrCopyFallback', undefined, "Couldn't copy the QR code, so the payment link was copied instead.") }
                : { message: t('screen.receive.qrCopyFailed', undefined, "Couldn't copy the QR code. Clipboard access is unavailable."), variant: 'error' });
        }
    }, [qrDataUrl, qrUri, address?.address, canCopyImages, showToast]);

    const shareQrImage = useCallback(async () => {
        if (!qrDataUrl || !qrUri) return;
        const asset = reqTick.trim().toUpperCase() || nativeTicker || descriptor?.displayName || t('screen.receive.funds', undefined, 'funds');
        const amount = reqAmount.trim();
        const shareData = {
            title: t('screen.receive.shareTitle', { asset }, 'Receive {asset} with XChain'),
            text: amount
                ? t('screen.receive.shareTextAmount', { amount, asset }, 'Send {amount} {asset} to this XChain wallet.')
                : t('screen.receive.shareText', { asset }, 'Send {asset} to this XChain wallet.'),
            url: qrUri,
        };
        const nav = typeof navigator === 'undefined' ? null : navigator;
        let data = shareData;
        if (typeof nav?.canShare === 'function') {
            try {
                const blob = dataUrlToBlob(qrDataUrl);
                const withFile = {
                    ...shareData,
                    files: [new File([blob], qrFileName, { type: blob.type })],
                };
                if (nav.canShare(toWebShareData(withFile))) data = withFile;
            } catch { /* text and URL remain shareable without the QR image */ }
        }

        const outcome = await shareContent(data, { fallbackText: qrUri });
        if (outcome === ShareOutcome.SHARED || outcome === ShareOutcome.CANCELED) return;
        showToast(outcome === ShareOutcome.COPIED
            ? { message: t('screen.receive.shareCopied', undefined, 'Sharing is unavailable, so the payment link was copied to the clipboard.') }
            : { message: t('screen.receive.shareFailed', undefined, "Couldn't share or copy the payment link."), variant: 'error' });
    }, [qrDataUrl, qrUri, reqTick, nativeTicker, descriptor?.displayName, reqAmount, qrFileName, showToast]);

    // Single-tap address copy uses the exact value shown without URI parameters
    // or display formatting. The adjacent Copy payment link control owns the QR
    // payload.
    const copyAddress = useCallback(async () => {
        if (!address?.address) return;
        const { ok } = await copyText(address.address);
        showToast({
            message: ok
                ? t('screen.receive.addressCopied', undefined, 'Address copied to clipboard.')
                : t('screen.receive.addressCopyFailed', undefined, "Couldn't copy the address. Clipboard access is unavailable."),
            variant: ok ? 'default' : 'error',
        });
    }, [address?.address, showToast]);
    const onAddressKeyDown = useCallback((event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            copyAddress();
        }
    }, [copyAddress]);

    const header = (
        <PageHeader
            onBack={onBack}
            title={t('home.receive')}
        />
    );
    // §20: signer mode hides the receive surface, as its own hint
    // says. Named the way back, since the mode is a setting the user chose.
    if (isSignerMode) {
        return (
            <Screen variant={variant} header={header}>
                <ListPage
                    notices={(
                        <StatusMessage variant="status">
                            {t('receive.thisWalletIsInSigner')}
                        </StatusMessage>
                    )}
                />
            </Screen>
        );
    }
    if (networkSettingsOpen) {
        return (
            <Settings
                onBack={() => setNetworkSettingsOpen(false)}
                activeWallet={{ id: walletId }}
                initialSubpageId="network"
            />
        );
    }
    if (!hasAvailableChain(settingsState, chainRegistry)) {
        return (
            <Screen variant={variant} header={header}>
                <ListPage>
                    <EmptyState
                        title={NO_CHAINS_TITLE}
                        body={NO_CHAINS_BODY}
                        actionLabel={t('common.openNetworkSettings')}
                        onAction={() => setNetworkSettingsOpen(true)}
                        actionIcon={<Icon.GearIcon />}
                    />
                </ListPage>
            </Screen>
        );
    }
    if (addressPickerOpen) {
        return (
            <OwnAddressPickerScreen
                variant={variant}
                title={t('receive.chooseAReceiveAddress')}
                forReceiving
                walletId={walletId}
                accountId={accountId}
                chainId={activeChainId}
                onChainChange={selectReceiveChain}
                selectedAddress={address}
                onPick={(a) => {
                    addressManuallySelectedRef.current = true;
                    addressTypeRef.current = a?.addressType || addressType;
                    setAddress(a);
                    setAddressContextKey(receiveContextKey);
                    setAddressType(a?.addressType || addressType);
                    setAddressPickerOpen(false);
                }}
                addressUsageByKey={addressUsageByKey}
                onBack={() => setAddressPickerOpen(false)}
            />
        );
    }
    // Open the shared TokenPicker across every active chain from the Token field.
    if (tokenPickerOpen && activeChainId) {
        return (
            <TokenPicker
                purpose="receive"
                walletId={walletId}
                accountId={accountId}
                // A picker of the coin and its tokens is titled Asset.
                title={t('send.asset')}
                selectedKey={`${activeChainId}:${reqTick || nativeTicker}`}
                onSelect={(sel) => {
                    if (sel?.chainId && sel?.tick) {
                        setTokenPick({ chainId: sel.chainId, tick: String(sel.tick), divisibility: sel.divisibility ?? null });
                        setReqAmount('');
                        setFiatAmount('');
                        setAmountError(null);
                        selectReceiveChain(sel.chainId);
                        if (canGenerateAddresses && !chainsByWallet?.[sel.chainId]?.length) setAddAddressOpen(true);
                    }
                    setTokenPickerOpen(false);
                }}
                onBack={() => setTokenPickerOpen(false)}
            />
        );
    }
    if (addAddressOpen && canGenerateAddresses) {
        return (
            <AddAddressModal
                walletId={walletId}
                accountId={accountId}
                chainIds={Object.keys(chainsByWallet || {})}
                initialChainId={activeChainId || undefined}
                onClose={() => setAddAddressOpen(false)}
                onGenerated={handleAddressesGenerated}
            />
        );
    }

    const generateAddressButton = canGenerateAddresses && descriptor && addressType ? (
        <Button
            size="md"
            type="button"
            variant="secondary"
            onClick={generateNewAddress}
            icon={<Icon.PlusIcon />}
            aria-label={t('receive.generateNewAddress')}
        >
            {t('receive.newAddress')}
        </Button>
    ) : null;

    // The QR's actions are one ActionList under the code (G101): Copy, Share,
    // the explorer and a new address, a row each with what it does. Copy and
    // Share wait for the rendered code and say so while they wait.
    const qrActionsContent = hasReceiveAddress ? (
        <div ref={qrActionsRef} className={styles.qrActions}>
            <ActionList label={t('receive.qrActions')}>
                <ActionListItem
                    icon={<Icon.CopyIcon />}
                    title={canCopyImages ? t('receive.copyQrCode') : t('receive.copyPaymentLink')}
                    description={canCopyImages ? t('receive.copyQrCodeDescription') : t('receive.copyPaymentLinkDescription')}
                    onClick={copyQrImage}
                    disabled={!qrDataUrl}
                    disabledReason={t('receive.waitingForQr')}
                />
                <ActionListItem
                    icon={<Icon.UploadIcon />}
                    title={t('receive.shareQrPaymentLink')}
                    description={t('receive.shareQrPaymentLinkDescription')}
                    onClick={shareQrImage}
                    disabled={!qrDataUrl}
                    disabledReason={t('receive.waitingForQr')}
                />
                {addressExplorerUrl ? (
                    <ActionListItem
                        icon={<XChainExplorerIcon />}
                        title={t('receive.viewAddressInBlockExplorer')}
                        description={t('receive.viewAddressInBlockExplorerDescription')}
                        href={addressExplorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                    />
                ) : null}
                {canGenerateAddresses && descriptor && addressType ? (
                    <ActionListItem
                        icon={<Icon.PlusIcon />}
                        title={t('receive.generateNewAddress')}
                        description={t('receive.generateNewAddressDescription')}
                        onClick={generateNewAddress}
                    />
                ) : null}
            </ActionList>
        </div>
    ) : null;

    // One page-level error at a time, drawn as the first item of the page content
    // (above the card when wide): the load failure, then a hardware-wallet
    // verification failure. The amount error stays under its field.
    const hwVerifyNotice = isHwAddress
        ? (hwVerify.status === 'mismatch'
            ? t('receive.deviceShowedDifferentAddress', { hwDeviceLabel })
            : hwVerify.status === 'error' ? hwVerify.message : null)
        : null;
    const pageNotice = loadError
        ? <StatusMessage variant="error">{loadError}</StatusMessage>
        : hwVerifyNotice
            ? <StatusMessage variant="error" id="receive-hw-verify-error">{hwVerifyNotice}</StatusMessage>
            : null;

    const body = (
        <>
            {noAddresses ? (
                canGenerateAddresses ? (
                    <EmptyState
                        title={t('history.empty.noAddressesTitle')}
                        body={t('receive.generateAnAddressToStart')}
                        actionLabel={t('receive.generateAnAddress')}
                        onAction={() => setAddAddressOpen(true)}
                        actionIcon={<Icon.PlusIcon />}
                    />
                ) : (
                    <EmptyState
                        title={t('history.empty.noAddressesTitle')}
                        body={t('screen.AddressList.pasteWif')}
                    />
                )
            ) : null}

            {/* No Address type select; Receive uses the wallet's default
                type (the newest address's type, else the chain default). */}
            {!hasReceiveAddress && canGenerateAddresses && descriptor && addressType ? (
                <FormNotice variant="status">
                    {t('receive.noAddressOfType', { addressType: addressTypeLabel(addressType) })}
                </FormNotice>
            ) : null}

            {hasReceiveAddress ? (
                <div className={`${qrStyles.stack} ${styles.receiveQrDisplay}`}>
                    <div
                        ref={qrSurfaceRef}
                        className={styles.qrSurface}
                        style={qrFit ? { '--xc-qr-fit-size': `${qrFit}px` } : undefined}
                    >
                        {qrDataUrl ? (
                            <img
                                src={qrDataUrl}
                                alt={t('receive.qrCodeFor', { address: address.address })}
                                width={qrPixelSize}
                                height={qrPixelSize}
                                className={styles.qr}
                            />
                        ) : (
                            <div className={styles.qrPlaceholder} aria-hidden="true">
                                {t('receive.renderingQr')}
                            </div>
                        )}
                    </div>
                    <AddressField
                        size="md"
                        // Receive shows only what the user can change: the plain
                        // Address label (never the address's own name) with its '?'
                        // help (ruling 2026-11-13) and no tooltip. A tap still copies
                        // the address quietly; the list icon is the one way to change
                        // the address and its chain.
                        label={t('verifySignature.address')}
                        help={t('receive.addressHelp')}
                        icon="addresses"
                        value={address.address}
                        readOnly
                        onChange={() => {}}
                        onClick={copyAddress}
                        onKeyDown={onAddressKeyDown}
                        style={{ cursor: 'text', userSelect: 'text' }}
                        // No wrapReadOnlyAddress, so the field is the standard
                        // one-line size of every other form's address field.
                        onIconClick={() => setAddressPickerOpen(true)}
                        iconLabel={t('receive.chooseReceiveAddress')}
                        data-testid="receive-address"
                    />
                    <TokenField
                        // The native coin or a token, so the field is Asset.
                        label={t('send.asset')}
                        help={t('receive.assetHelp')}
                        placeholder={t('send.selectAsset')}
                        value={activeChainId ? { chainId: activeChainId, tick: reqTick || nativeTicker || '' } : null}
                        onOpenPicker={() => setTokenPickerOpen(true)}
                    />
                    <AmountField
                        size="md"
                        optional
                        amount={reqAmount}
                        fiatAmount={fiatAmount}
                        tick={reqTick.trim() || nativeTicker || ''}
                        fiatRate={fiatRate}
                        fiatCurrency={fiatCurrency}
                        amountInputMode={amountInputMode}
                        divisibility={requestDivisibility}
                        onAmountFieldChange={onAmountFieldChange}
                        toggleAmountInputMode={toggleAmountInputMode}
                        inputRef={amountInputRef}
                        error={amountError || undefined}
                        help={t('receive.amountHelp')}
                    />
                    {qrActionsContent}
                </div>
            ) : null}

            {!hasReceiveAddress && generateAddressButton ? (
                <div className={styles.generateAddressAction}>{generateAddressButton}</div>
            ) : null}

            {/* No Address label editor (labels are not edited on
                Receive) and no chain icon button (the Token field covers it). */}
            {hasReceiveAddress ? (
                <>
                    {isHwAddress ? (
                        <section
                            role="group"
                            aria-label={t('receive.verifyThisReceiveAddressOn')}
                            className={styles.hwVerify}
                        >
                            <div className={styles.addressBox}>
                                <AddressText address={address.address} truncate={false} size="sm" />
                                <CopyButton value={address.address} label={t('receive.copyReceiveAddress')} />
                            </div>
                            {isUnlinkedDeviceAddress(address) ? (
                                <p className={styles.hint}>{t('receive.unlinkedDevice')}</p>
                            ) : hwVerify.status === 'confirmed' ? (
                                <p className={styles.hint} role="status">
                                    {t('receive.addressVerifiedOnDevice', { hwDeviceLabel })}
                                </p>
                            ) : (
                                <p className={styles.hint}>
                                    {t('receive.verifyAddressOnDeviceHint', { hwDeviceLabel })}
                                </p>
                            )}
                            {isUnlinkedDeviceAddress(address) ? null : (
                                <Button
                                    variant="secondary"
                                    onClick={verifyOnDevice}
                                    disabled={hwVerify.status === 'checking'}
                                >
                                    {hwVerify.status === 'checking'
                                        ? t('receive.checkYour', { hwDeviceLabel })
                                        : t('receive.verifyOnYour', { hwDeviceLabel })}
                                </Button>
                            )}
                        </section>
                    ) : null}
                </>
            ) : null}

            {multisigs.map((multisig) => (multisig.overCeiling ? (
                <FormNotice key={multisig.multisigConfigId} variant="warning" role="alert">
                    {t('multisig.overCeilingNotice')}
                </FormNotice>
            ) : (
                <section
                    key={multisig.multisigConfigId}
                    role="group"
                    aria-label={t('receive.multisigReceiveAddress')}
                    className={styles.multisigCard}
                >
                    <header style={{ display: 'flex', alignItems: 'center', gap: 'var(--xc-space-2)', marginBottom: 'var(--xc-space-2)' }}>
                        <MultisigBadge
                            threshold={multisig.threshold}
                            cosignerCount={multisig.cosignerCount}
                            scheme={multisig.scheme}
                        />
                        <strong>{multisig.schemeLabel}</strong>
                    </header>
                    <Notice variant="warning" role="note" testId="shared-address-notice">
                        {t('multisig.sharedAddressNotice')}
                    </Notice>
                    {sharedKeyAddresses[multisig.multisigConfigId] ? (
                        <ActionList className={styles.sharedKey}>
                            <ActionListItem
                                icon={<Icon.KeyIcon />}
                                title={t('addressList.detail.secretKey')}
                                description={sharedKeyAddresses[multisig.multisigConfigId].address}
                                onClick={() => onShowPrivateKey(sharedKeyAddresses[multisig.multisigConfigId])}
                            />
                        </ActionList>
                    ) : null}
                    <div className={`${qrStyles.stack} ${styles.receiveQrDisplay}`}>
                        {multisigQrs[multisig.multisigConfigId] ? (
                            <div className={styles.qrSurface}>
                                <img
                                    src={multisigQrs[multisig.multisigConfigId]}
                                    alt={t('receive.multisigQrCodeFor', { address: multisig.address })}
                                    width={qrPixelSize}
                                    height={qrPixelSize}
                                    className={styles.qr}
                                />
                            </div>
                        ) : (
                            <div className={styles.qrSurface} aria-hidden="true">
                                <div className={styles.qrPlaceholder}>{t('receive.renderingMultisigQr')}</div>
                            </div>
                        )}
                        <div className={styles.addressBox}>
                            <AddressText address={multisig.address} truncate={false} size="sm" />
                            <CopyButton value={multisig.address} label={t('receive.copyMultisignatureReceiveAddress')} />
                        </div>
                    </div>
                    {multisig.cosignerNames?.length > 0 ? (
                        <p className={styles.hint} style={{ marginTop: 'var(--xc-space-2)' }}>
                            {t('receive.peopleWhoCanSignCosigners')} {multisig.cosignerNames.join(' · ')}
                        </p>
                    ) : null}
                </section>
            )))}

        </>
    );

    return (
        <Screen variant={variant} header={header}>
            <FormPage
                label={t('receive.receivePayment')}
                status={pageNotice}
                onSubmit={(event) => event.preventDefault()}
                // The form has no submit button, so Enter in the amount, its last
                // field, commits the request explicitly; other fields never submit.
                onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.target !== amountInputRef.current) return;
                    event.preventDefault();
                    event.currentTarget.requestSubmit();
                }}
            >
                {body}
            </FormPage>
        </Screen>
    );
}
