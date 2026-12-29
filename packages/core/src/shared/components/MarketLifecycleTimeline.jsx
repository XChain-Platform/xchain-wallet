// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// MarketLifecycleTimeline (PC-21): the per-order / per-swap lifecycle rail
// rendered inline when a MyOrdersView / MySwapsView row is expanded. It is
// the DEX-side twin of DispenserDetail's Lifecycle tab: one chronological
// (newest-first) list merging the trade's own creation with its edit,
// match/fill, expire, and cancel events.
//
// Read-only, best-effort. `kind` picks the ORDER vs SWAP messaging path.
// Edits/expires/cancels are fetched by the owner address and filtered
// client-side by the parent action index (order_action_index /
// swap_action_index). Matches are block-keyed with no per-trade query, so
// we read the RECENT global match feed and filter by give/get_action_index
// - this can miss an old trade's fills, which is acceptable for a P3
// display surface (the row's status chip remains the authoritative state).

import { useEffect, useState } from 'react';
import S from './MarketLifecycleTimeline.module.css';
import { StatusMessage } from '@xchain-wallet/core/ui';
import { formatDecimalAmount } from '../utils/amountFormat.js';
import { userFacingMessage } from '../utils/userFacingMessage.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/multisig.js';
import '../../i18n/locales/en/mySwaps.js';
import '../../i18n/locales/en/screens/g01b.js';
import '../../i18n/locales/en/walletDetails.js';

function eventLabel(kind) {
    switch (kind) {
        case 'created':
            return t('walletDetails.created', {}, 'Created');
        case 'edits':
            return t('screen.MarketLifecycleTimeline.edited', {}, 'Edited');
        case 'matches':
            return t('screen.MarketLifecycleTimeline.filledMatched', {}, 'Filled / matched');
        case 'expires':
            return t('mySwaps.status.expired', {}, 'Expired');
        case 'cancels':
            return t('multisig.sessions.pillCancelled', {}, 'Cancelled');
        default:
            return kind;
    }
}

function extractRows(resp) {
    if (!resp) return [];
    if (Array.isArray(resp)) return resp;
    if (Array.isArray(resp.data)) return resp.data;
    if (Array.isArray(resp.rows)) return resp.rows;
    return [];
}

// Sort weight: prefer block height, then block time, then the event's own
// action index. Higher = more recent (rendered first).
function sortKey(row) {
    return Number(row.block_index ?? row.timestamp ?? row.action_index ?? 0);
}

/**
 * @param {object} props
 * @param {any} props.messaging               shell messaging module
 * @param {'order' | 'swap'} props.kind
 * @param {string} props.chainId
 * @param {string} props.address              owner address (source)
 * @param {string | number} props.actionIndex the trade's action index
 * @param {string | number} [props.createdBlock] block the trade was created in
 * @param {Promise<any>} [props.matchesRead] an already-started matches read to reuse
 * @param {(rows: any[]) => void} [props.onMatchesLoaded] filtered match rows already fetched for this timeline
 */
export function MarketLifecycleTimeline({
    messaging, kind, chainId, address, actionIndex, createdBlock, matchesRead, onMatchesLoaded,
}) {
    const [state, setState] = useState(
        /** @type {{ loading: boolean, events: any[] | null, error: string | null }} */
        ({ loading: true, events: null, error: null }),
    );

    useEffect(() => {
        let cancelled = false;
        const fetchLifecycle = kind === 'order' ? messaging?.getOrderLifecycle : messaging?.getSwapLifecycle;
        if (typeof fetchLifecycle !== 'function') {
            setState({
                loading: false,
                events: [{ kind: 'created', row: { action_index: String(actionIndex), block_index: createdBlock } }],
                error: t(
                    'screen.MarketLifecycleTimeline.timelineUnavailable',
                    {},
                    'Timeline is unavailable.',
                ),
            });
            return undefined;
        }
        const idx = String(actionIndex);
        const parentKey = kind === 'order' ? 'order_action_index' : 'swap_action_index';
        setState({ loading: true, events: null, error: null });

        const lane = (k, req) => Promise.resolve()
            .then(() => fetchLifecycle({ chainId, kind: k, ...req }))
            .then((r) => ({ k, rows: extractRows(r), error: null }), (error) => ({ k, rows: [], error }));

        const matchesLane = matchesRead
            ? Promise.resolve(matchesRead)
                .then((r) => ({ k: 'matches', rows: extractRows(r), error: null }), (error) => ({ k: 'matches', rows: [], error }))
            : lane('matches', { query: '', type: 'block' });
        Promise.all([
            lane('edits', { query: address, type: 'address' }),
            lane('expires', { query: address, type: 'address' }),
            lane('cancels', { query: address, type: 'address' }),
            matchesLane,
        ]).then((results) => {
            if (cancelled) return;
            const events = [{ kind: 'created', row: { action_index: idx, block_index: createdBlock } }];
            const matches = [];
            for (const { k, rows } of results) {
                for (const row of rows) {
                    if (k === 'matches') {
                        if (String(row.give_action_index) !== idx && String(row.get_action_index) !== idx) continue;
                        matches.push(row);
                    } else if (String(row[parentKey]) !== idx) {
                        continue;
                    }
                    events.push({ kind: k, row });
                }
            }
            const matchLane = results.find((result) => result.k === 'matches');
            if (!matchLane?.error) onMatchesLoaded?.(matches);
            events.sort((a, b) => sortKey(b.row) - sortKey(a.row));
            // A failed lane is reported, never hidden, while the events that
            // did load (and the known creation event) stay on screen.
            const failed = results.find((r) => r.error);
            setState({
                loading: false,
                events,
                error: failed ? userFacingMessage(failed.error, t(
                    'screen.MarketLifecycleTimeline.loadTimelineFailed',
                    {},
                    'Failed to load timeline.',
                )) : null,
            });
        }).catch((err) => {
            if (!cancelled) setState({
                loading: false,
                events: [],
                error: userFacingMessage(err, t(
                    'screen.MarketLifecycleTimeline.loadTimelineFailed',
                    {},
                    'Failed to load timeline.',
                )),
            });
        });

        return () => { cancelled = true; };
    }, [messaging, kind, chainId, address, actionIndex, createdBlock, matchesRead, onMatchesLoaded]);

    if (state.loading) return <StatusMessage variant="status" className={S.status}>{t('components.marketLifecycleTimeline.loadingTimeline')}</StatusMessage>;
    const errorNotice = state.error
        ? <StatusMessage variant="error" className={S.status}>{state.error}</StatusMessage>
        : null;
    if (!state.events || state.events.length === 0) {
        return errorNotice || <div className={S.status}>{t('components.marketLifecycleTimeline.noLifecycleEventsYet')}</div>;
    }

    return (
        <>
        {errorNotice}
        <ul className={S.timeline} aria-label={t('components.marketLifecycleTimeline.tradeLifecycle')}>
            {state.events.slice(0, 40).map((e, i) => (
                <li key={`${e.kind}-${e.row.action_index ?? 'unknown'}-${i}`} className={S.event}>
                    <span className={S.label}>{eventLabel(e.kind)}</span>
                    <span className={S.meta}>
                        {e.kind === 'matches' && e.row.give_amount != null
                            ? `${formatDecimalAmount(e.row.give_amount)} ${e.row.give_tick || e.row.give_coin || ''}`.trim()
                            : e.row.block_index != null
                                ? t('components.marketLifecycleTimeline.block', { formatDecimalAmountValue: String(e.row.block_index) })
                                : (e.row.action_index != null ? `#${String(e.row.action_index)}` : '')}
                    </span>
                </li>
            ))}
        </ul>
        </>
    );
}
