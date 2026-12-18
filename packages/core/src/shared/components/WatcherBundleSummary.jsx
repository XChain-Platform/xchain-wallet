// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { defaultRegistry } from '../../registry/index.js';
import { nativeDecimalsFor, tickerForDescriptor } from '../../registry/coinTicker.js';
import { Icon } from '../../ui/index.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/screens/g02b.js';
import '../../i18n/locales/en/actionDetail.js';
import '../../i18n/locales/en/flows.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/watch.js';
import styles from './WatcherBundleSummary.module.css';

const chainRegistry = defaultRegistry();

function amount(value, chainId) {
    const descriptor = chainRegistry.get(chainId);
    const decimals = nativeDecimalsFor(descriptor);
    const scale = 10n ** BigInt(decimals);
    const units = BigInt(value);
    const whole = units / scale;
    const fraction = String(units % scale).padStart(decimals, '0');
    return `${whole}.${fraction} ${tickerForDescriptor(descriptor)}`;
}

function coinAmount(value, chainId) {
    return amount(value, chainId).split(' ')[0];
}

function amountWithFiat(value, chainId, formatNativeFee) {
    const native = amount(value, chainId);
    const fiat = typeof formatNativeFee === 'function'
        ? formatNativeFee(coinAmount(value, chainId))
        : null;
    return [native, fiat].filter(Boolean).join(' ');
}

export function WatcherBundleFees({ bundle, formatNativeFee }) {
    const total = BigInt(bundle.commitFeeSats) + BigInt(bundle.revealFeeSats);
    return (
        <dl className={styles.fees}>
            <div><dt>{t('screen.WatcherBundleSummary.commitFee', {}, 'Commit fee')}</dt><dd>{amount(bundle.commitFeeSats, bundle.chainId)}</dd></div>
            <div><dt>{t('screen.WatcherBundleSummary.revealFee', {}, 'Reveal fee')}</dt><dd>{amount(bundle.revealFeeSats, bundle.chainId)}</dd></div>
            <div className={styles.total}><dt>{t('flows.feesCard.total', {}, 'Total')}</dt><dd>{amountWithFiat(total, bundle.chainId, formatNativeFee)}</dd></div>
        </dl>
    );
}

export function WatcherBundleSummary({ bundle, mode = 'export', phase = 'commit', formatNativeFee }) {
    if (mode === 'broadcast') {
        const commit = phase === 'commit';
        return (
            <div className={styles.stack}>
                <dl className={styles.details}>
                    <div><dt>{t('watch.status.title', {}, 'Status')}</dt><dd>{t('actionDetail.step.signed', {}, 'Signed')}</dd></div>
                    <div><dt>{t('screen.WatcherBundleSummary.goesOut', {}, 'Goes out')}</dt><dd>{commit ? t('screen.WatcherBundleSummary.first', {}, 'First') : t('screen.WatcherBundleSummary.afterCommit', {}, 'After commit')}</dd></div>
                    <div><dt>{t('screen.WatcherBundleSummary.carrierOutput', {}, 'Carrier output')}</dt><dd>{amount(bundle.carrierOutputSats, bundle.chainId)}</dd></div>
                    <div><dt>{t('send.networkFee', {}, 'Network fee')}</dt><dd>{amount(commit ? bundle.commitFeeSats : bundle.revealFeeSats, bundle.chainId)}</dd></div>
                </dl>
                <WatcherBundleFees bundle={bundle} formatNativeFee={formatNativeFee} />
            </div>
        );
    }

    return (
        <div className={styles.phases}>
                <div className={styles.phase}>
                    <span className={styles.phaseIcon}><Icon.LockIcon /></span>
                    <span className={styles.phaseText}>
                        <span className={styles.phaseHeading}>
                            <strong>{t('screen.WatcherBundleSummary.phaseCommit', {}, 'Phase 1: Commit')}</strong>
                            <span className={styles.statusPill}>{t('screen.WatcherBundleSummary.unsigned', {}, 'Unsigned')}</span>
                        </span>
                        <span>{t('screen.WatcherBundleSummary.commitHelp', {}, 'Funds the carrier output. Goes out first.')}</span>
                    </span>
                    <span className={styles.phaseChevron} aria-hidden="true" data-watcher-phase-chevron=""><Icon.ChevronDownIcon /></span>
                </div>
                <div className={styles.phase}>
                    <span className={styles.phaseIcon}><Icon.UnlockIcon /></span>
                    <span className={styles.phaseText}>
                        <span className={styles.phaseHeading}>
                            <strong>{t('screen.WatcherBundleSummary.phaseReveal', {}, 'Phase 2: Reveal')}</strong>
                            <span className={styles.statusPill}>{t('screen.WatcherBundleSummary.unsigned', {}, 'Unsigned')}</span>
                        </span>
                        <span>{t('screen.WatcherBundleSummary.revealHelp', {}, 'Spends the carrier and publishes the action.')}</span>
                    </span>
                    <span className={styles.phaseChevron} aria-hidden="true" data-watcher-phase-chevron=""><Icon.ChevronDownIcon /></span>
                </div>
            </div>
    );
}
