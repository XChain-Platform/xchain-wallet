// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// The bet market's blue hero, on the shared outcome page layout (the one the
// poll page uses): the status and closing chips, the question, the leading
// outcome's chance and its move over the range, each outcome's chance over
// time drawn behind, the pool at the foot (no oracle in the header) and the
// range chips.

import { useMemo, useState } from 'react';
import { Icon } from '@xchain-wallet/core/ui';
import { RANGES as CHART_RANGES, defaultRangeId } from '../components/PortfolioChart.jsx';
import { OutcomeHero } from '../components/outcomeDetail/OutcomeDetailLayout.jsx';
import outcomeStyles from '../components/outcomeDetail/OutcomeDetail.module.css';
import { safeOutcomeLabel } from '../utils/betOutcomeLabels.js';
import { neutralizeControlText } from '../utils/textHardening.js';
import { formatWithThousands, trimAmountTail } from '../utils/amountFormat.js';
import { BET_RANGE_WINDOWS, lineChange, probabilitySeries } from './betMarketSeries.js';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/flows.js';
import '../../i18n/locales/en/governance.js';
import '../../i18n/locales/en/locked.js';
import '../../i18n/locales/en/multisig.js';
import '../../i18n/locales/en/mySwaps.js';
import '../../i18n/locales/en/screens/g03.js';
import '../../i18n/locales/en/screens/g05.js';
import '../../i18n/locales/en/screens/g10c.js';
import '../../i18n/locales/en/screens/g13.js';

/** The card's seven range chips (Home's, without YTD). */
const BET_RANGES = CHART_RANGES.filter((r) => r.id in BET_RANGE_WINDOWS);

/** A one-place percent, without a trailing ".0". */
function pctText(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '';
    const fixed = value.toFixed(1);
    return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`;
}

/** "12 days", "5 hours", "3 minutes" for a span of seconds. */
function spanText(seconds) {
    if (seconds >= 86400) return t('screen.CreateBetFeedForm.dayCount', { count: Math.floor(seconds / 86400) }, '{count, plural, one {# day} other {# days}}');
    if (seconds >= 3600) return t('locked.countdown.hours', { count: Math.floor(seconds / 3600) }, '{count, plural, one {# hour} other {# hours}}');
    return t('locked.countdown.minutes', { count: Math.max(1, Math.floor(seconds / 60)) }, '{count, plural, one {# minute} other {# minutes}}');
}

/**
 * The closing chip's wording: "Closes in 12 days" before the deadline and
 * "Closed 2 days ago" after it; null when the market has no usable deadline.
 */
function betClosingText(deadline, now = Math.floor(Date.now() / 1000)) {
    const left = Number(deadline) - now;
    if (!Number.isFinite(left) || Number(deadline) <= 0) return null;
    return left > 0
        ? t('screen.BetMarketHero.closesIn', { span: spanText(left) }, 'Closes in {span}')
        : t('screen.BetMarketHero.closedAgo', { span: spanText(-left) }, 'Closed {span} ago');
}

/** The status chip's short word and dot for each market status. */
function betStatusChip(status) {
    if (status === 'open') return { text: t('governance.statusFilter.open', {}, 'Open'), dot: 'open' };
    if (status === 'closed') return { text: t('screen.BetMarketHero.purchasesClosed', {}, 'Purchases closed'), dot: 'closed' };
    if (status === 'resolved') return { text: t('mySwaps.status.settled', {}, 'Settled'), dot: 'done' };
    if (status === 'resolved_void') return { text: t('screen.BetMarketHero.void', {}, 'Void'), dot: 'done' };
    if (status === 'cancelled') return { text: t('multisig.sessions.pillCancelled', {}, 'Cancelled'), dot: 'done' };
    if (status === 'expired') return { text: t('mySwaps.status.expired', {}, 'Expired'), dot: 'done' };
    return { text: status ? String(status) : t('screen.StakingList.unknown', {}, 'Unknown'), dot: 'done' };
}

/**
 * @param {object} props
 * @param {any} props.feed                     the market row
 * @param {string[]} props.outcomes            outcome labels in wire order
 * @param {any[]} props.pools                  validated per-outcome pool rows
 * @param {string} props.total                 the pot, a decimal string
 * @param {number} props.betCount              bets counted in the pools
 * @param {any[] | null} props.bets            the market's bet rows, null while loading
 * @param {boolean} props.live                 whether the split can still move
 */
export function BetMarketHero({ feed = null, outcomes: outcomesProp, pools = [], total = '0', betCount = 0, bets = null, live = false }) {
    const [rangeId, setRangeId] = useState(defaultRangeId());
    const range = BET_RANGES.find((r) => r.id === rangeId) || BET_RANGES[1];
    // Before the market loads there are no outcomes; the card shows its empty
    // state ("No bets") instead of failing.
    const outcomes = Array.isArray(outcomesProp) ? outcomesProp : [];
    const count = outcomes.length;

    const series = useMemo(() => probabilitySeries({
        bets: bets || [],
        pools,
        outcomeCount: count,
        rangeId: range.id,
        createdAt: feed?.timestamp,
    }), [bets, pools, count, range.id, feed?.timestamp]);

    const current = series.current;
    let leading = 0;
    if (current) {
        for (let i = 1; i < current.length; i += 1) if (current[i] > current[leading]) leading = i;
    }
    const labelOf = (i) => safeOutcomeLabel(outcomes[i]) || t('screen.CreateBetFeedForm.outcomeNumber', { number: i }, 'Outcome {number}');
    const leadingLabel = labelOf(leading);
    const change = current && series.fromBets ? lineChange(series.lines[leading]?.values) : null;
    const changeRounded = change === null ? null : Math.round(change * 10) / 10;
    const direction = changeRounded === null || changeRounded === 0 ? 'neutral' : changeRounded > 0 ? 'positive' : 'negative';
    const arrow = direction === 'positive' ? '▲' : direction === 'negative' ? '▼' : '';

    const status = betStatusChip(feed?.feed_status);
    // A market cancelled before its deadline never reaches "Closes in": once
    // it stops taking bets only a passed deadline is named.
    const closing = feed?.feed_status === 'open' || Number(feed?.deadline) <= Math.floor(Date.now() / 1000)
        ? betClosingText(feed?.deadline)
        : null;
    const chips = [
        { key: 'status', text: status.text, dot: status.dot },
        ...(closing ? [{ key: 'closes', text: closing, icon: <Icon.ClockIcon /> }] : []),
    ];
    const tick = feed?.tick ? String(feed.tick).toUpperCase() : '';
    const chartLabel = !current
        ? t('screen.BetMarketHero.noPositionsToChartYet', {}, 'No positions to chart yet')
        : series.fromBets
            ? t('screen.BetMarketHero.probabilityOverRange', { range: range.label }, 'Probability of each outcome over {range}, rebuilt from position history')
            : t('screen.BetMarketHero.currentPoolShareOverRange', { range: range.label }, 'Current pool share of each outcome over {range}; no earlier position history available');

    // A current split can draw flat while the one bulk position-history read
    // loads or when it has no earlier rows. Markets with no split keep G16.
    const hasChart = series.fromBets || Boolean(current) || (bets === null && betCount > 0);

    return (
        <OutcomeHero
            hasChart={hasChart}
            chips={chips}
            title={neutralizeControlText(feed?.label, { maxLength: 250 }) || t('screen.OracleRecord.untitledMarket', {}, '(untitled market)')}
            lead={current ? {
                value: pctText(current[leading]),
                label: leadingLabel,
                change: changeRounded === null ? null : {
                    text: t('screen.BetMarketHero.pointsOverRange', { arrow: arrow ? `${arrow} ` : '', points: Math.abs(changeRounded), range: range.label }, '{arrow}{points} pts {range}'),
                    direction,
                    label: t('screen.BetMarketHero.outcomeMoved', { outcome: leadingLabel, points: changeRounded, range: range.label }, '{outcome} moved {points} points over {range}'),
                },
            } : null}
            leadMessage={live ? t('components.betMarketCard.noBets', {}, 'No positions yet') : t('screen.BetFeedDetail.noPositions', {}, 'No positions')}
            lines={series.lines.map((line) => ({ key: line.outcome, values: line.values }))}
            chartLabel={chartLabel}
            chartRegionLabel={t('screen.BetMarketHero.outcomeProbabilitiesOverTime', {}, 'Outcome probabilities over time')}
            // Without a chart the split is drawn as the stacked bar a poll
            // shows, named by the legend, in place of the range chips.
            legend={current ? {
                label: t('screen.BetMarketHero.currentProbabilityByOutcome', {}, 'Current probability by outcome'),
                items: outcomes.map((_, i) => ({ key: i, label: labelOf(i), value: pctText(current[i]) })),
            } : null}
            bar={!hasChart && current ? {
                segments: outcomes.map((_, i) => ({ key: i, percent: current[i] })),
            } : null}
            foot={(
                <p className={outcomeStyles.footLine} data-bet-hero-stats="">
                    <span>
                        {t('flows.feesCard.total', {}, 'Total')} <strong>{formatWithThousands(trimAmountTail(total) || '0')}{tick ? ` ${tick}` : ''}</strong>
                        {' · '}<strong>{t('components.outcomeDetailLayout.positionCount', { count: betCount }, '{count, plural, one {# position} other {# positions}}')}</strong>
                    </span>
                </p>
            )}
            ranges={BET_RANGES}
            rangeId={range.id}
            onRangeChange={setRangeId}
        />
    );
}
