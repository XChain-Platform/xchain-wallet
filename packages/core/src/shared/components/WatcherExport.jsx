// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// WatcherExport: the body of the unsigned result a watcher-mode wallet
// shows when it builds a PSBT: the hex, an optional encoding summary and the
// animated QR (XCW or BBQr) for cross-device transport. ResultScreen owns
// the notice above it and the action row below it.
//
// Result envelope shape (the buildSendPsbt / buildActionPsbt return):
//   { psbtHex, encoding?, fromAddress?, chainId? }

import { useMemo, useState } from 'react';
import { AnimatedQrFrames, Icon, IconSelect, StatusMessage } from '../../ui/index.js';
import { Button, Tabs } from '../../ui/index.js';
import { CopyButton, Textarea } from '../../ui/index.js';
import { AddressText } from '../../ui/index.js';
import { encodeXcwChunks } from '../../uri/psbtQr.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { encodeBbqrPsbtFrames } from '../../uri/bbqrPsbt.js';
import styles from './WatcherExport.module.css';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/send.js';
import '../../i18n/locales/en/screens/g02b.js';
import '../../i18n/locales/en/ui.js';
import { encodeWatcherBundle } from '../../flows/watcherPsbtBundle.js';
import { WatcherBundleFees, WatcherBundleSummary } from './WatcherBundleSummary.jsx';
import { FormSection, FromSection } from './formStandard/index.js';
import { defaultRegistry } from '../../registry/index.js';
import { tickerForDescriptor } from '../../registry/coinTicker.js';
import { useSettings } from '../hooks/useSettings.js';
import { useFeeFiat } from '../hooks/useFeeFiat.js';

const chainRegistry = defaultRegistry();

function WatcherBundleExport({
    result,
    exportFrames,
    bundleText,
    exportValue,
    handoffFormat,
    setHandoffFormat,
    bundlePhase,
    setBundlePhase,
}) {
    const { settings } = useSettings();
    const descriptor = chainRegistry.get(result.bundle.chainId);
    const { formatNativeFee } = useFeeFiat({
        chainId: result.bundle.chainId,
        chainCoin: descriptor?.coin,
        nativeTicker: tickerForDescriptor(descriptor),
        settings,
    });
    return (
        <div className={styles.body}>
            <FromSection
                title={t('send.fields.from', undefined, 'From')}
                chainId={result.bundle.chainId}
                chainIds={[result.bundle.chainId]}
                chainRegistry={chainRegistry}
                lockNetwork
                address={result.fromAddress || null}
            />
            <FormSection
                id="watcher-bundle"
                title={t('screen.WatcherExport.bundle', undefined, 'Bundle')}
                icon={Icon.UploadIcon}
                defaultOpen
            >
                <WatcherBundleSummary bundle={result.bundle} />
                {exportFrames && exportFrames.error ? (
                    <StatusMessage variant="error">{exportFrames.error}</StatusMessage>
                ) : exportFrames && Array.isArray(exportFrames) ? (
                    <AnimatedQrFrames
                        frames={exportFrames}
                        alt={t('screen.WatcherExport.bundleQr', undefined, 'Unsigned bundle QR code')}
                        announceLoading={false}
                    />
                ) : null}
                <div className={styles.bundleActions}>
                    <CopyButton
                        value={bundleText}
                        label={t('screen.WatcherExport.copyBundle', undefined, 'Copy Bundle')}
                        appearance="outlined"
                    />
                    <Button
                        variant="secondary"
                        icon={<Icon.DownloadIcon />}
                        onClick={() => saveWatcherFile(
                            handoffFormat === 'bundle'
                                ? 'xchain-watcher-bundle.xcw'
                                : `xchain-${bundlePhase}.psbt`,
                            exportValue,
                        )}
                    >
                        {t('screen.WatcherExport.saveFile', undefined, 'Save File')}
                    </Button>
                </div>
            </FormSection>
            <WatcherBundleFees bundle={result.bundle} formatNativeFee={formatNativeFee} />
            <details className={styles.advanced}>
                <summary>
                    <Icon.GearIcon />
                    <span>{t('send.advanced', undefined, 'Advanced')}</span>
                    <span className={styles.optional}>{t('ui.field.optional', undefined, 'Optional')}</span>
                    <span className={styles.advancedChevron} aria-hidden="true"><Icon.ChevronDownIcon /></span>
                </summary>
                <div className={styles.advancedBody}>
                    <IconSelect
                        label={t('screen.WatcherExport.handoffFormat', undefined, 'Hand-off format')}
                        help={t('screen.WatcherExport.handoffHelp', undefined, 'Choose one bundle for the fewest trips, or export the commit and reveal as separate PSBT files.')}
                        value={handoffFormat}
                        onChange={(next) => { setHandoffFormat(next); setBundlePhase('commit'); }}
                        options={[
                            {
                                value: 'bundle',
                                text: t('screen.WatcherExport.oneBundle', undefined, 'One bundle'),
                                label: <span className={styles.optionLabel}>{t('screen.WatcherExport.oneBundle', undefined, 'One bundle')} <span className={styles.tripPill}>{t('screen.WatcherExport.fewestTrips', undefined, 'Fewest trips')}</span></span>,
                                icon: <Icon.DocumentIcon />,
                                sub: t('screen.WatcherExport.oneBundleHelp', undefined, 'One scan sequence carries both transactions.'),
                            },
                            {
                                value: 'separate',
                                label: t('screen.WatcherExport.twoPsbts', undefined, 'Two PSBTs'),
                                icon: <Icon.ForkIcon />,
                                sub: t('screen.WatcherExport.twoPsbtsHelp', undefined, 'Export commit first, then reveal.'),
                            },
                        ]}
                    />
                </div>
            </details>
        </div>
    );
}

function saveWatcherFile(fileName, contents) {
    const url = URL.createObjectURL(new Blob([contents], { type: 'application/x-xchain-watcher' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
}

/**
 * @param {object} props
 * @param {{ psbtHex: string, encoding?: string, fromAddress?: string, chainId?: string }} props.result
 */
export function WatcherExport({ result }) {
    const [qrFormat, setQrFormat] = useState('xcw');
    const [handoffFormat, setHandoffFormat] = useState('bundle');
    const [bundlePhase, setBundlePhase] = useState('commit');
    const bundleText = useMemo(
        () => (result?.bundle ? encodeWatcherBundle(result.bundle) : ''),
        [result?.bundle],
    );
    const psbtHex = result?.bundle
        ? (handoffFormat === 'bundle'
            ? bundleText
            : (bundlePhase === 'commit' ? result.bundle.commitPsbtHex : result.bundle.revealPsbtHex))
        : (result?.psbtHex || '');
    const exportValue = psbtHex;
    const exportFrames = useMemo(() => {
        if (!exportValue) return null;
        try {
            if (!result?.bundle) {
                return qrFormat === 'bbqr'
                    ? encodeBbqrPsbtFrames(psbtHex)
                    : encodeXcwChunks(psbtHex);
            }
            if (result?.bundle && handoffFormat === 'bundle') {
                return encodeXcwChunks(new TextEncoder().encode(exportValue));
            }
            return qrFormat === 'bbqr'
                ? encodeBbqrPsbtFrames(exportValue)
                : encodeXcwChunks(exportValue);
        } catch (e) {
            return { error: userFacingMessage(e, t('screen.WatcherExport.qrBuildFailed', undefined, "Couldn't build the QR codes for this transaction.")) };
        }
    }, [exportValue, handoffFormat, qrFormat, result?.bundle]);
    const formatLabel = qrFormat === 'bbqr'
        ? t('screen.WatcherExport.bbqrHex', undefined, 'BBQr (hex)')
        : t('screen.WatcherExport.xcwChunks', undefined, 'XCW chunks');
    if (result?.bundle) {
        return (
            <WatcherBundleExport
                result={result}
                exportFrames={exportFrames}
                bundleText={bundleText}
                exportValue={exportValue}
                handoffFormat={handoffFormat}
                setHandoffFormat={setHandoffFormat}
                bundlePhase={bundlePhase}
                setBundlePhase={setBundlePhase}
            />
        );
    }
    return (
        <div className={styles.body}>
            {result?.encoding ? (
                <dl className={styles.successSummary}>
                    <div className={styles.successRow}>
                        <dt>{t('components.watcherResultPanel.encoding')}</dt>
                        <dd>{result.encoding}</dd>
                    </div>
                    {result.fromAddress ? (
                        <div className={styles.successRow}>
                            <dt>{t('send.fields.from')}</dt>
                            <dd className={styles.successMono}>
                                <AddressText address={result.fromAddress} size="sm" />
                            </dd>
                        </div>
                    ) : null}
                </dl>
            ) : null}
            <div className={styles.successTxidBlock}>
                <p className={styles.successLabel}>
                    {t('components.watcherResultPanel.unsignedTransactionHex')}
                </p>
                <Textarea
                    readOnly
                    aria-label={t('components.watcherResultPanel.unsignedTransactionHex2')}
                    value={psbtHex}
                    rows={6}
                    className={styles.machineText}
                    style={{ width: '100%', fontFamily: 'monospace', fontSize: '0.75rem' }}
                    fieldAction={(
                        <CopyButton
                            key={psbtHex}
                            value={psbtHex}
                            label={t('components.watcherResultPanel.copyHex')}
                            ariaLabel={t('components.watcherResultPanel.copyUnsignedTransactionHex')}
                            iconOnly
                        />
                    )}
                />
            </div>
            {result?.bundle && handoffFormat === 'separate' ? (
                <Tabs
                    value={bundlePhase}
                    onChange={setBundlePhase}
                    items={[
                        { id: 'commit', label: t('screen.WatcherExport.commitPhase', undefined, 'Commit'), icon: <Icon.LockIcon /> },
                        { id: 'reveal', label: t('screen.WatcherExport.revealPhase', undefined, 'Reveal'), icon: <Icon.UnlockIcon /> },
                    ]}
                />
            ) : null}
            <div className={styles.successTxidBlock}>
                {/* The themed dropdown with an icon per option, never radios (G119). */}
                <IconSelect
                    label={t('components.watcherResultPanel.qrFormat')}
                    help={t('components.watcherResultPanel.qrFormatHelp')}
                    value={qrFormat}
                    onChange={setQrFormat}
                    disabled={Boolean(result?.bundle && handoffFormat === 'bundle')}
                    options={[
                        { value: 'xcw', label: t('screen.WatcherExport.xcwThisWallet', undefined, 'XCW (this wallet)'), icon: <Icon.WalletIcon /> },
                        { value: 'bbqr', label: t('screen.WatcherExport.bbqrCompatibleWallets', undefined, 'BBQr (Sparrow / Coldcard / SeedSigner)'), icon: <Icon.ScanIcon /> },
                    ]}
                />
            </div>
            {exportFrames && exportFrames.error ? (
                <StatusMessage variant="error">{exportFrames.error}</StatusMessage>
            ) : exportFrames && Array.isArray(exportFrames) ? (
                <>
                    <p className={styles.successLabel}>{t('components.watcherResultPanel.animatedQr')}{formatLabel})</p>
                    <AnimatedQrFrames
                        frames={exportFrames}
                        alt={t('components.watcherResultPanel.unsignedTransactionAnimatedQr')}
                        announceLoading={false}
                    />
                    <details>
                        <summary className={styles.hint}>{t('components.watcherResultPanel.plainTextChunks')}</summary>
                        <Textarea
                            readOnly
                            aria-label={t('components.watcherResultPanel.unsignedTransaction', { formatLabel })}
                            value={exportFrames.join('\n')}
                            rows={6}
                            className={styles.machineText}
                            style={{ width: '100%', fontFamily: 'monospace', fontSize: '0.75rem' }}
                        />
                    </details>
                </>
            ) : null}
            {result?.bundle ? (
                <Button
                    variant="secondary"
                    block
                    icon={<Icon.DownloadIcon />}
                    onClick={() => saveWatcherFile(
                        handoffFormat === 'bundle'
                            ? 'xchain-watcher-bundle.xcw'
                            : `xchain-${bundlePhase}.psbt`,
                        exportValue,
                    )}
                >
                    {t('screen.WatcherExport.saveFile', undefined, 'Save File')}
                </Button>
            ) : null}
            {result?.bundle ? (
                <details className={styles.advanced}>
                    <summary>
                        <Icon.GearIcon />
                        <span>{t('send.advanced', undefined, 'Advanced')}</span>
                        <span className={styles.optional}>{t('ui.field.optional', undefined, 'Optional')}</span>
                    </summary>
                    <div className={styles.advancedBody}>
                        <IconSelect
                            label={t('screen.WatcherExport.handoffFormat', undefined, 'Hand-off format')}
                            help={t('screen.WatcherExport.handoffHelp', undefined, 'Choose one bundle for the fewest trips, or export the commit and reveal as separate PSBT files.')}
                            value={handoffFormat}
                            onChange={(next) => { setHandoffFormat(next); setBundlePhase('commit'); }}
                            options={[
                                {
                                    value: 'bundle',
                                    label: t('screen.WatcherExport.oneBundle', undefined, 'One bundle'),
                                    icon: <Icon.DocumentIcon />,
                                    sub: <span>{t('screen.WatcherExport.oneBundleHelp', undefined, 'One scan sequence carries both transactions.')} <span className={styles.tripPill}>{t('screen.WatcherExport.fewestTrips', undefined, 'Fewest trips')}</span></span>,
                                },
                                {
                                    value: 'separate',
                                    label: t('screen.WatcherExport.twoPsbts', undefined, 'Two PSBTs'),
                                    icon: <Icon.ForkIcon />,
                                    sub: t('screen.WatcherExport.twoPsbtsHelp', undefined, 'Export commit first, then reveal.'),
                                },
                            ]}
                        />
                    </div>
                </details>
            ) : null}
        </div>
    );
}
