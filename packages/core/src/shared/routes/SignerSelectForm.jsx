// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// SignerSelectForm (§17.6 / G023): inline picker shown when adding an
// account or generating a new receive address on a wallet that has more
// than one signer (software seed plus one or more paired hardware
// devices).
//
// Behavior:
//
//   - On mount, fetches `messaging.listSigners(walletId)` to enumerate
//     paired SignerRecord entries (HW only; the software signer is
//     implicit per wallet).
//   - When zero HW signers exist, the component auto-resolves to the
//     implicit software signer (calls `onChange(null)` once) and renders
//     nothing. Single-signer wallets see no extra friction.
//   - When at least one HW signer exists, the component renders one
//     selectable card per option: an explicit "Software wallet
//     (this seed)" card representing the implicit SoftwareSigner, plus
//     one card per `SignerRecord`.
//
// `value === null` means "software". `value === signerRecord.id` means
// the matching HW signer.
//
// The picker is purely presentational beyond its initial fetch: parents
// own the active `value` state, listen on `onChange`, and pass the
// selected `signerId` (or undefined for software) into
// `messaging.createAccount` / `messaging.activateChainRequest`. A new
// receive or dispenser address needs no picker: the host derives it on the
// device the account's addresses are linked to.

import { useEffect, useState } from 'react';
// Under the Wallet Form Standard this is a field group placed inside
// its host's own section (Add Account's Account section, the developer-mode
// network row), so it draws no page or section frame of its own.
import { Icon, IconSelect, StatusMessage } from '@xchain-wallet/core/ui';
import { WarningCard, WarningLine } from '../components/WarningCard.jsx';
import { hardwareModelName, hardwareVendorName } from '../components/hardware/index.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/signerSelect.js';
import { useMessaging } from '../useMessaging.js';
import { useWalletMode } from '../hooks/useWalletMode.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import '../../i18n/locales/en/screens/g13.js';

const NOOP = () => {};
const hardwareWalletDescription = (device, firmware) => firmware
    ? t("screen.SignerSelectForm.hardwareWalletDescriptionWithFirmware", { device, firmware }, "Hardware wallet: connect {device} and approve there; the wallet password isn't sent to it (firmware {firmware}).")
    : t("screen.SignerSelectForm.hardwareWalletDescription", { device }, "Hardware wallet: connect {device} and approve there; the wallet password isn't sent to it.");

// The product name a paired signer is shown by when it has no label
// ("Trezor Model T"), never the raw stored codes ("trezor T2T1").
function signerDeviceName(s) {
    const code = String(s.vendor || s.kind || '').toLowerCase();
    const model = hardwareModelName(code, s.model);
    const vendor = hardwareVendorName(code);
    return model.toLowerCase().startsWith(vendor.toLowerCase()) ? model : `${vendor} ${model}`;
}

// A signer list read that never reached the wallet service: a failed fetch, a
// timeout, or a background whose message port closed or does not answer. Such
// faults say nothing about the user's signers, so the form names the outage
// and the software fallback instead of a generic failure or the raw text.
const TRANSPORT_FAULT_NAMES = new Set(['TimeoutError', 'NetworkTimeoutError', 'NetworkError', 'AbortError']);
const TRANSPORT_FAULT_TEXT = /failed to fetch|fetch failed|network ?error|network request failed|load failed|timed out|timeout|message port closed|could not establish connection|receiving end does not exist|extension context invalidated|you are offline|\b(?:ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EHOSTUNREACH|ERR_NETWORK)\b/i;

function isTransportFault(err) {
    if (!err) return false;
    const name = typeof err === 'object' ? String(/** @type {any} */ (err).name || '') : '';
    if (TRANSPORT_FAULT_NAMES.has(name)) return true;
    const code = typeof err === 'object' ? String(/** @type {any} */ (err).code || '') : '';
    const text = typeof err === 'string' ? err : String(/** @type {any} */ (err).message || '');
    return TRANSPORT_FAULT_TEXT.test(`${code} ${text}`);
}

function signerListError(err) {
    if (isTransportFault(err)) return t('signerSelect.loadUnreachable');
    return userFacingMessage(err, t('signerSelect.loadFailed'));
}

/**
 * @param {object} props
 * @param {string} props.walletId
 * @param {string | null} props.value                         currently selected signerId; null = software
 * @param {(signerId: string | null) => void} props.onChange
 * @param {boolean} [props.disabled]
 */
export function SignerSelectForm({ walletId, value, onChange, disabled = false }) {
    const { messaging } = useMessaging();
    const { isWatcherMode } = useWalletMode();
    const emitChange = typeof onChange === 'function' ? onChange : NOOP;
    const [registry, setRegistry] = useState(/** @type {{ walletId: string, messaging: any, signers: any[] | null, error: string | null } | null} */ (null));
    const currentRegistry = registry?.walletId === walletId && registry.messaging === messaging
        ? registry
        : null;
    const signers = currentRegistry?.signers ?? null;
    const error = currentRegistry?.error ?? null;

    useEffect(() => {
        let cancelled = false;
        setRegistry({ walletId, messaging, signers: null, error: null });
        if (typeof messaging.listSigners !== 'function') {
            // Shell hasn't wired listSigners; treat as zero HW signers.
            setRegistry({ walletId, messaging, signers: [], error: null });
            return () => { cancelled = true; };
        }
        Promise.resolve().then(() => messaging.listSigners(walletId))
            .then((list) => {
                if (cancelled) return;
                setRegistry({
                    walletId,
                    messaging,
                    signers: Array.isArray(list) ? list : [],
                    error: null,
                });
            })
            .catch((err) => {
                if (cancelled) return;
                // Loading the registry failed; fall back to software so
                // the parent flow stays usable. The inline note says whether
                // the wallet service was out of reach or the read failed.
                setRegistry({
                    walletId,
                    messaging,
                    signers: [],
                    error: signerListError(err),
                });
            });
        return () => { cancelled = true; };
    }, [walletId, messaging]);

    // Resolve a missing selection to software after the signer registry loads.
    useEffect(() => {
        if (signers && value !== null && !signers.some((signer) => signer.id === value)) {
            emitChange(null);
        }
    }, [signers, value, emitChange]);

    if (!signers || signers.length === 0) {
        // Either still loading (we don't render a placeholder; the
        // overall form does its own loading), or no HW signers exist
        // (auto-resolved above).
        return <StatusMessage variant="error">{error}</StatusMessage>;
    }

    /** @type {Array<{ id: string | null, label: string, sub: string, kind: string }>} */
    const options = [
        {
            id: null,
            label: t("screen.SignerSelectForm.softwareWalletThisSeed", {}, "Software wallet (this seed)"),
            sub: t("screen.SignerSelectForm.usesThisWalletSRecoveryPhraseOnThisDeviceUnlockItWithTh", {}, "Uses this wallet's recovery phrase on this device. Unlock it with the wallet password."),
            kind: 'software',
        },
        ...signers.map((s) => ({
            id: s.id,
            label: s.label || signerDeviceName(s),
            sub: hardwareWalletDescription(signerDeviceName(s), s.firmwareVersion),
            kind: s.kind,
        })),
    ];

    // No FormPage or titled section around the choice; the intro is the
    // field's help tip. A choice among a few named options is the standard
    // themed icon dropdown, an icon per option and its line under the name
    // (G44, G96), never a radio list. The watch-only note is a warning card
    // line, never a loose notice.
    return (
        <>
            {isWatcherMode ? (
                <WarningCard role="note">
                    <WarningLine>{t('signerSelect.watcherNote')}</WarningLine>
                </WarningCard>
            ) : null}
            <IconSelect
                label={t('signerSelect.title')}
                help={t('signerSelect.intro')}
                value={value ?? 'software'}
                onChange={(nextValue) => emitChange(nextValue === 'software' ? null : nextValue)}
                options={options.map((opt) => {
                    const OptionIcon = opt.kind === 'software' ? Icon.KeyIcon : Icon.UsbIcon;
                    return {
                        value: opt.id ?? 'software',
                        label: opt.label,
                        icon: <OptionIcon />,
                        sub: opt.sub,
                    };
                })}
                disabled={disabled}
            />
        </>
    );
}
