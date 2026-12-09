// Copyright © 2025-2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC - https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from 'react';
import { Icon } from '@xchain-wallet/core/ui';
import { resolveWatchSettings } from '../../../schemas/settings.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/watch.js';
import { useSettings } from '../../hooks/useSettings.js';
import { getNativePlugin } from '../../nativeShell.js';
import { SettingsLoadError, Status } from './_settingsPrimitives.jsx';
import { InlineRowFrame, InlineSwitchFrame } from './SettingsInlineRow.jsx';
import inlineStyles from './SettingsInlineRow.module.css';
import { SettingsGroupRow, SettingsRowGroup, SettingsRowIcon } from './SettingsRowGroup.jsx';

export function backgroundCheckRowState(settings) {
    return {
        on: resolveWatchSettings(settings).backgroundActivityCheck,
        locked: settings?.privacy?.torRouting === true,
    };
}

export function summarizeRunLog(times, { limit = 20 } = {}) {
    if (!Array.isArray(times)) return { count: 0, times: [] };

    const max = Math.max(0, Math.trunc(limit));
    const kept = times
        .filter(time => typeof time === 'number' && Number.isFinite(time) && time >= 0)
        .sort((a, b) => b - a)
        .slice(0, max);

    return { count: kept.length, times: kept };
}

export function WatchAlertsRows({ runTimes } = {}) {
    const { settings, loading, error, update } = useSettings({ reportsOwnError: true });
    const [nativeRunTimes, setNativeRunTimes] = useState([]);
    const [showTorNote, setShowTorNote] = useState(false);

    useEffect(() => {
        if (runTimes !== undefined) return undefined;
        let active = true;
        const plugin = getNativePlugin('XChainActivity', { method: 'runLog' });
        Promise.resolve(plugin?.runLog?.())
            .then((result) => {
                if (active) setNativeRunTimes(result?.times ?? result ?? []);
            })
            .catch(() => {});
        return () => { active = false; };
    }, [runTimes]);

    if (loading) return <Status text={t('common.loading')} />;
    if (error) return <SettingsLoadError error={error} />;
    if (!settings) return <Status text={t('common.settingsUnavailable')} tone="error" />;

    const state = backgroundCheckRowState(settings);
    const runs = summarizeRunLog(runTimes ?? nativeRunTimes);
    const setEnabled = (next) => {
        if (state.locked) {
            setShowTorNote(true);
            return;
        }
        update({ watch: { backgroundActivityCheck: next } });
    };
    const runsTitle = t('watch.backgroundActivityRuns', { count: runs.count });

    // The background check and its run log, as rows of one Settings list card.
    return (
        <SettingsRowGroup label={t('watch.group.background')} hasControls>
            <SettingsGroupRow id="watch-background-check">
                <InlineSwitchFrame
                    leading={<SettingsRowIcon icon={Icon.RefreshIcon} />}
                    title={t('watch.backgroundActivityCheck')}
                    help={t('watch.backgroundActivityCheck.help')}
                    // A tap while Tor locks it says why in place of the description.
                    line={state.locked && showTorNote ? t('watch.torUnavailable') : t('watch.backgroundActivityCheck.line')}
                    checked={state.on}
                    ariaDisabled={state.locked}
                    onChange={setEnabled}
                />
            </SettingsGroupRow>
            <SettingsGroupRow id="watch-background-runs">
                <section aria-label={runsTitle}>
                    <InlineRowFrame
                        leading={<SettingsRowIcon icon={Icon.ListIcon} />}
                        title={runsTitle}
                        line={runs.count === 0 ? t('watch.backgroundActivityNeverRun') : t('watch.backgroundActivityRuns.line')}
                        kind="static"
                    />
                    {runs.count > 0 ? (
                        <ol className={inlineStyles.detailList}>
                            {runs.times.map((time, index) => (
                                <li key={`${time}-${index}`}>
                                    <time dateTime={new Date(time).toISOString()}>{new Date(time).toLocaleString()}</time>
                                </li>
                            ))}
                        </ol>
                    ) : null}
                </section>
            </SettingsGroupRow>
        </SettingsRowGroup>
    );
}
