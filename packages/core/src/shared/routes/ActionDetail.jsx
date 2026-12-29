// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useEffect, useMemo, useState } from 'react';
import { EmptyState, ListPage, Screen, PageHeader } from '@xchain-wallet/core/ui';
import { flows as flowsLib } from '@xchain-wallet/core';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/actionDetail.js';
import { useMessaging, screenVariantFor } from '../useMessaging.js';
import { useWalletSource } from '../hooks/useDemoGuard.jsx';
import { detailTransferDirection } from './HistoryDetailCard.jsx';
import { ActionDetailView } from './ActionDetailView.jsx';
import { actionDisplayLabel } from '../utils/actionDisplayLabel.js';
import { titleCase } from '../utils/titleCase.js';
import { normalizeHistoryRow } from '../utils/historyRow.js';
import { useActionProofVerification } from '../hooks/useProofVerification.js';
import { useContractOutcome } from '../hooks/useContractOutcome.js';
import { useSettings } from '../hooks/useSettings.js';
import { useNetworkOffline } from '../hooks/useNetworkOffline.js';
import { useHideReachabilityNotice } from '../components/hideReachabilityNotice.js';
import { startVisibleInterval } from '../utils/visibleInterval.js';

/**
 * @param {object} props
 * @param {any} props.entry                   the history entry the user clicked
 * @param {string} props.walletId
 * @param {number} [props.chainTip]           latest known block on the entry's chain (drives confirmation count)
 * @param {number} [props.indexerWatermark]   latest indexed block on the entry's chain (drives the Indexed stage)
 * @param {() => void} props.onBack
 * @param {(chainId: string, actionIndex: string) => void} [props.onOpenDispenser]  opens the
 *   dispenser a DISPENSER action created (the page's View Dispenser button)
 * @param {(pendingTxId: string) => Promise<void>} [props.onDismissFailed]
 * @param {boolean} [props.embedded] drawn in wide Home's detail panel (G115), with no header of its own
 */
export function ActionDetail({ entry: entryProp, walletId, chainTip, indexerWatermark, onBack, onOpenDispenser, onDismissFailed: onDismissFailedProp, embedded = false }) {
    const { shell } = useMessaging();
    const source = useWalletSource(walletId);
    const { messaging } = source;
    const variant = screenVariantFor(shell);
    const { offline: networkOffline } = useNetworkOffline({ walletId });
    const browserOnline = !networkOffline;
    useHideReachabilityNotice(networkOffline);

    // M2.3: the shells hand this page a SNAPSHOT of the row the user clicked
    // and never revisit it, which is harmless for a confirmed action and wrong
    // for a pending one: the whole point of showing a transaction early is that
    // it is going to change while the user is looking at it. So the page
    // refreshes itself while it is displaying something unconfirmed, on the
    // same 20s beat as the list, and swaps in the confirmed row the moment the
    // explorer has one for the same transaction. The SPV and LINK sections
    // come back with it, because they key off the block this row now has.
    const [confirmed, setConfirmed] = useState(/** @type {any} */ (null));
    const entry = confirmed || entryProp;
    const pendingTxHash = (!(Number(entryProp?.blockIndex) > 0) && entryProp?.txHash)
        ? String(entryProp.txHash).toLowerCase()
        : '';
    useEffect(() => {
        setConfirmed(null);
    }, [entryProp?.key]);
    useEffect(() => {
        if (!source.live || !pendingTxHash || confirmed) return undefined;
        if (!browserOnline) return undefined;
        if (!entryProp?.chainId || !entryProp?.address) return undefined;
        if (typeof messaging.getAddressHistory !== 'function') return undefined;
        const { chainId, address } = entryProp;
        let cancelled = false;
        const look = () => {
            messaging.getAddressHistory({ chainId, address })
                .then((resp) => {
                    if (cancelled) return;
                    const rows = Array.isArray(resp) ? resp : (resp?.data || resp?.rows || []);
                    const hit = rows.find((row) => String(row?.tx_hash ?? row?.txHash ?? '')
                        .toLowerCase() === pendingTxHash);
                    if (!hit) return;
                    const built = normalizeHistoryRow(hit, {
                        chainId,
                        address,
                        link: entryProp.link || null,
                    });
                    // Only an actually-confirmed row is an upgrade. The
                    // explorer can carry the transaction before it has a
                    // block, and swapping to that would lose the pending
                    // detail for nothing.
                    if (built && Number(built.blockIndex) > 0) {
                        setConfirmed({ ...built, detailContext: entryProp.detailContext });
                    }
                })
                .catch(() => { /* transient; the next tick tries again */ });
        };
        look();
        const stopPoll = startVisibleInterval(look, flowsLib.PENDING_POLL_INTERVAL_MS);
        return () => { cancelled = true; stopPoll(); };
    }, [pendingTxHash, confirmed, entryProp, messaging, browserOnline, source.live]);

    // M2.3: an entry with no block has not been indexed, so every part of
    // this page keyed to a block is not merely empty but meaningless -
    // there is no action index to name in the title and no checkpoint to
    // verify against. Each is suppressed deliberately below. The linked
    // LINK peer is no longer fetched at all: it showed only in the Raw Data
    // view, which the page dropped (operator ruling 2026-11-13).
    const isPending = !(Number(entry?.blockIndex) > 0);

    // PC-50: the same SPV verdict the History list badges, on the detail view
    // the item names. Only a confirmed action with a numeric index is
    // checkpointable, and the verdict is skipped for sample data and when the
    // user has opted out of proof traffic (`verifyProofs`, default on).
    const proofSettings = useSettings();
    const verifyEnabled = proofSettings.settings?.verifyProofs !== false
        && source.live;
    // Key the verdict by the action itself, so a panel reused across rows never shows another action's proof.
    const verifyKey = !entry || isPending || entry.actionIndex == null || entry.actionIndex === ''
        ? ''
        : `${entry.chainId}:${entry.actionIndex}`;
    const verifyItems = useMemo(() => (verifyKey
        ? [{ key: verifyKey, chainId: entry.chainId, actionIndex: entry.actionIndex }]
        : []), [verifyKey, entry?.chainId, entry?.actionIndex]);
    const verifyMap = useActionProofVerification({
        messaging, items: verifyItems, enabled: verifyEnabled && browserOnline,
    });
    const verdict = (verifyKey && verifyMap[verifyKey]) || null;
    const contractOutcome = useContractOutcome({ entry, messaging, enabled: source.live && browserOnline });

    if (!entry) {
        return (
            <Screen variant={variant} header={(
                <PageHeader
                    onBack={onBack}
                    backLabel={t('actionDetail.back')}
                    title={t('actionDetail.title')}
                />
            )}>
                <ListPage>
                    <EmptyState
                        title={t('actionDetail.empty.title')}
                        body={t('actionDetail.empty.body')}
                        titleAs="p"
                    />
                </ListPage>
            </Screen>
        );
    }

    const rawActionIndex = String(entry.actionIndex ?? '').trim();
    const actionIndexLabel = /^\d+$/.test(rawActionIndex)
        ? BigInt(rawActionIndex).toString()
        : '';
    // A transfer is named by its direction, as its History row is: the
    // protocol calls both sides SEND, and an incoming one titled "Send"
    // reads as money leaving the wallet.
    const direction = detailTransferDirection(entry, entry.detailContext?.walletAddresses);
    const titleAction = direction === 'in' ? actionDisplayLabel('RECEIVE')
        : direction === 'out' || direction === 'self' ? actionDisplayLabel('SEND')
        : actionDisplayLabel(entry.action);
    // A pending action has no index, and the fallback here rendered it as
    // "#0", an index that belongs to a real action on every chain.
    const title = isPending || !actionIndexLabel
        ? titleCase(titleAction)
        : `${titleCase(titleAction)} #${actionIndexLabel}`;

    // The page body (hero, status bar and the Actions | Details toggle) is
    // ActionDetailView; this route keeps the data paths: the pending refresh
    // and the SPV verdict.
    return (
        <ActionDetailView
            entry={entry}
            walletId={walletId}
            variant={variant}
            title={title}
            onBack={onBack}
            backLabel={t('actionDetail.back')}
            networkAvailable={browserOnline}
            verdict={verdict}
            contractOutcome={contractOutcome}
            chainTip={chainTip ?? entry.detailContext?.chainTip}
            indexerWatermark={indexerWatermark ?? entry.detailContext?.indexerWatermark}
            onOpenDispenser={onOpenDispenser}
            embedded={embedded}
            onDismissFailed={onDismissFailedProp || (typeof messaging?.dismissFailedPendingTx === 'function'
                ? async (pendingTxId) => {
                    // The record is gone once this resolves, so the page has
                    // nothing left to show: back to the list, which re-reads
                    // on focus.
                    try {
                        await messaging.dismissFailedPendingTx({ pendingTxId });
                    } catch {
                        return;
                    }
                    if (typeof onBack === 'function') onBack();
                }
                : undefined)}
        />
    );
}
