// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Icon } from '@xchain-wallet/core/ui';
import { useSettings } from '../../hooks/useSettings.js';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/watch.js';
import { SettingsInlineRow, SettingsLoadError } from './SettingsInlineRow.jsx';
import { Status } from './_settingsPrimitives.jsx';
import { SettingsGroupRow, SettingsRowGroup, SettingsRowIcon } from './SettingsRowGroup.jsx';
import { watchControls } from './watchSectionControls.js';

const labelledOptions = (control, labels) => ({
    ...control,
    options: (settings) => control.options(settings).map((option) => ({
        ...option,
        label: labels[option.value],
    })),
});

const rows = [
    { id: 'watch-enabled', title: t('watch.showWallet'), line: t('watch.showWallet.line'), icon: Icon.ClockIcon, control: watchControls.enabled },
    { id: 'watch-token-mode', title: t('watch.tokens'), line: t('watch.tokens.line'), icon: Icon.TokenIcon, control: labelledOptions(watchControls.tokenMode, {
        home: t('watch.tokens.followHome'), pinned: t('watch.tokens.pinnedOnly'),
    }) },
    { id: 'watch-start-in', title: t('watch.startIn'), line: t('watch.startIn.line'), icon: Icon.DollarIcon, control: labelledOptions(watchControls.startIn, {
        fiat: t('watch.startIn.fiat'), units: t('watch.startIn.units'),
    }) },
    { id: 'watch-show-total', title: t('watch.showTotal'), line: t('watch.showTotal.line'), icon: Icon.WalletIcon, control: watchControls.showTotal },
];

// What the watch shows, one setting per row in the shared Settings list card.
export function WatchSection() {
    const { settings, loading, error, update } = useSettings({ reportsOwnError: true });
    if (loading) return <Status text={t('common.loading')} />;
    if (error) return <SettingsLoadError error={error} />;
    if (!settings) return <Status text={t('common.settingsUnavailable')} tone="error" />;

    return (
        <SettingsRowGroup label={t('watch.group.onWatch')} hasControls>
            {rows.map((row) => (
                <SettingsGroupRow key={row.id} id={row.id}>
                    <SettingsInlineRow row={row} leading={<SettingsRowIcon icon={row.icon} />} settings={settings} update={update} />
                </SettingsGroupRow>
            ))}
        </SettingsRowGroup>
    );
}
