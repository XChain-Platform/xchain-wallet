// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// HwFirmwareBanner: sign-flow warning banner that renders on top of every
// HW-signed sign screen when the paired device's firmware is below the
// recommended floor, in the known-vulnerable list, or unsupported. Sits
// alongside the pairing-time `FirmwareBanner` in `PairSignerForm.jsx`,
// but is meant for the sign path specifically. The user sees this every
// time they're about to sign with an outdated device, not just at pair
// time, so they can't forget about a vulnerable firmware after the
// initial pair.
//
// Severity-to-tone mapping (StatusMessage variants) mirrors the pairing banner:
//   - 'unsupported' / 'vulnerable' → error variant. Sign path may still
//     submit, but the form's parent should surface the banner in its
//     submit-button copy ("Update firmware first").
//   - 'outdated' → warning variant. Soft nudge.
//   - 'unknown'  → neutral note. Manifest doesn't know this model;
//     the user verifies manually.
//   - 'ok' → returns null; no banner.
//
// Renders as a `role="alert"` for vulnerable / unsupported so screen
// readers announce; `role="note"` for outdated / unknown.

import { signers as signersLib } from '@xchain-wallet/core';
import { StatusMessage } from '@xchain-wallet/core/ui';
import { safeHttpUrl } from '../utils/externalUrl.js';
import styles from './HwFirmwareBanner.module.css';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/screens/g01b.js';
import '../../i18n/locales/en/screens/pinned19.js';

const { checkFirmware } = signersLib;

/**
 * @param {object} props
 * @param {{ vendor: string, model: string, firmwareVersion: string | null }} props.signerInfo
 */
export function HwFirmwareBanner({ signerInfo }) {
    if (!signerInfo) return null;
    const { vendor, model, firmwareVersion } = signerInfo;
    if (!vendor || !model) return null;

    const verdict = checkFirmware({
        vendor,
        model,
        version: firmwareVersion ?? '',
    });

    if (verdict.status === 'ok') return null;

    const severe = verdict.status === 'vulnerable' || verdict.status === 'unsupported';
    const role = severe ? 'alert' : 'note';
    const tone = severe
        ? 'error'
        : verdict.status === 'outdated'
        ? 'warning'
        : 'info';

    const headline = severe
        ? verdict.status === 'vulnerable'
            ? t(
                'screen.HwFirmwareBanner.updateFirmwareBeforeSigning',
                {},
                'Update firmware before signing',
            )
            : t('screen.HwFirmwareBanner.unsupportedFirmware', {}, 'Unsupported firmware')
        : verdict.status === 'outdated'
        ? t('screen.HwFirmwareBanner.firmwareUpdateRecommended', {}, 'Firmware update recommended')
        : t('screen.HwFirmwareBanner.firmwareStatusUnknown', {}, 'Firmware status unknown');

    const action = verdict.status === 'unknown'
        ? t(
            'screen.HwFirmwareBanner.checkInstalledVersion',
            {},
            'Check the installed version in the vendor app before signing. Reconnect and unlock the device after any update.',
        )
        : verdict.status === 'outdated'
        ? verdict.recommended
            ? t(
                'screen.HwFirmwareBanner.installRecommendedVersion',
                { recommended: verdict.recommended },
                'Install version {recommended} or newer with the vendor update tool, then reconnect and unlock the device.',
            )
            : t(
                'screen.HwFirmwareBanner.installLatestFirmware',
                {},
                'Install the latest firmware with the vendor update tool, then reconnect and unlock the device.',
            )
        : verdict.recommended
            ? t(
                'screen.HwFirmwareBanner.doNotSignRecommendedFirmware',
                { recommended: verdict.recommended },
                "Don't sign yet. Install version {recommended} or newer with the vendor update tool, then reconnect and unlock the device.",
            )
            : t(
                'screen.HwFirmwareBanner.doNotSignLatestFirmware',
                {},
                "Don't sign yet. Install the latest firmware with the vendor update tool, then reconnect and unlock the device.",
            );
    const updateUrl = safeHttpUrl(verdict.updateUrl);

    return (
        <StatusMessage variant={tone} role={role} title={headline}>
            {verdict.detail ? (
                <p className={styles.detail}>{verdict.detail}</p>
            ) : null}
            <p className={styles.detail}>{action}</p>
            {updateUrl ? (
                <a
                    className={styles.updateLink}
                    href={updateUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    {t('components.hwFirmwareBanner.openVendorUpdateTool')} <span aria-hidden="true">↗</span>
                </a>
            ) : null}
        </StatusMessage>
    );
}
