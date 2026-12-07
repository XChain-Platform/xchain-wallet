// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from 'react';
import { Icon, ListRow, StatusMessage } from '@xchain-wallet/core/ui';
import { t } from '../../../i18n/index.js';
import '../../../i18n/locales/en/watch.js';
import { familyForKind, resolveNotificationSound } from '../../../notifications/notificationSounds.js';
import { createWatchBridge } from '../../../watch/watchBridge.js';
import { sendWatchTestAlert } from '../../../watch/watchHost.js';
import { getNativePlugin, nativePlatformName } from '../../nativeShell.js';
import { formatRelativeTime } from '../../utils/dateTime.js';
import { InlineRowFrame } from './SettingsInlineRow.jsx';
import inlineStyles from './SettingsInlineRow.module.css';
import { SettingsGroupRow, SettingsRowGroup, SettingsRowIcon } from './SettingsRowGroup.jsx';

const HINT_KEYS = {
    pairWatchIos: 'watch.status.hint.pairApple',
    installWatchIos: 'watch.status.hint.installApple',
    installWatchAndroid: 'watch.status.hint.installWear',
    bringWatchNear: 'watch.status.hint.unreachable',
};

export function watchStatusHint({ paired, installed, reachable }, platform) {
    if (platform !== 'ios' && platform !== 'android') return null;

    if (platform === 'ios' && !paired) return 'pairWatchIos';
    if (platform === 'ios' && !installed) return 'installWatchIos';
    if (platform === 'android' && (!paired || !installed)) return 'installWatchAndroid';
    if (!reachable) return 'bringWatchNear';

    return null;
}

function emptySnapshot(enabled, inbox = []) {
    const now = Date.now();
    return {
        v: 1, builtAt: now, balancesAt: now, pricesAt: now,
        session: 'unlocked', network: { kind: 'mainnet', isTest: false },
        fiatCode: 'USD', hidden: false, unitDefault: 'fiat', walletName: '',
        totals: { fiatText: '', unitsText: 'Balances' }, rows: [], capped: false,
        receive: [], inbox,
        request: { id: '00000000000000000000000000000000', kind: 'request', iconHash: '', sentence: '', amountText: '' },
        settings: { showTotal: false, enabled },
    };
}

function scheduleNotification(options) {
    const plugin = getNativePlugin('XChainNotify', { method: 'schedule' });
    return plugin ? plugin.schedule(options) : false;
}

async function canScheduleNotification() {
    const plugin = getNativePlugin('XChainNotify', { method: 'permissionState' });
    if (!plugin) return true;

    let state = (await plugin.permissionState())?.state;
    if (state !== 'granted' && state !== 'denied') {
        if (typeof plugin.requestPermission !== 'function') return false;
        state = (await plugin.requestPermission())?.state;
    }
    return state !== 'denied';
}

export function WatchStatusRows({
    bridge,
    platform = nativePlatformName(),
    settings,
    notify = scheduleNotification,
    sendTestAlert = sendWatchTestAlert,
}) {
    const defaultBridge = useRef();
    if (!bridge && !defaultBridge.current) defaultBridge.current = createWatchBridge();
    const activeBridge = bridge || defaultBridge.current;
    const [status, setStatus] = useState(null);
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const [testAlertError, setTestAlertError] = useState(null);

    useEffect(() => {
        let active = true;
        Promise.resolve(activeBridge.status()).then((next) => {
            if (active) setStatus(next);
        });
        return () => { active = false; };
    }, [activeBridge]);

    const value = (answer) => (answer ? t('watch.value.on') : t('watch.value.off'));
    const hint = status && watchStatusHint(status, platform);
    const run = async (action) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        try { await action(); } finally {
            busyRef.current = false;
            setBusy(false);
        }
    };
    const sendTest = async () => {
        const now = Date.now();
        const id = `watch-test-${now}`;
        const family = familyForKind('price-alert').key;
        const resolvedSound = resolveNotificationSound(settings, 'price-alert');
        setTestAlertError(null);
        try {
            const allowed = await canScheduleNotification();
            const result = allowed ? await notify({
                id, title: t('watch.testAlert.title'), body: t('watch.testAlert.body'), family,
                sound: resolvedSound?.file ? resolvedSound.id : null,
                category: 'alert', threadId: family, actions: [], at: now + 10000,
            }) : false;
            if (result === false || result?.scheduled === false) {
                setTestAlertError(t('watch.testAlert.notificationError'));
            }
        } catch {
            setTestAlertError(t('watch.testAlert.notificationError'));
        }
        const entry = {
            id, family, kind: 'price-alert', title: t('watch.testAlert.title'),
            body: t('watch.testAlert.body'), at: now, read: false,
        };
        if (await sendTestAlert(entry)) return true;
        return activeBridge.sendSnapshot(emptySnapshot(true, [entry]));
    };
    const removeData = async () => {
        try {
            await activeBridge.sendSnapshot(emptySnapshot(false));
        } finally {
            await activeBridge.removeWatchData();
        }
    };

    const valueRow = (id, icon, title, text, line) => (
        <SettingsGroupRow id={id}>
            <InlineRowFrame leading={<SettingsRowIcon icon={icon} />} title={title} line={line} kind="static">
                <span className={inlineStyles.value}>{text}</span>
            </InlineRowFrame>
        </SettingsGroupRow>
    );

    // The connection facts and the two watch actions, as rows of one Settings
    // list card. Each action is a whole tappable row with the chevron, never a
    // button inside a row (G111), and Remove is not red (G101).
    return (
        <SettingsRowGroup label={t('watch.status.title')}>
            {/* The next step to connect, when there is one, takes the description's place. */}
            {valueRow('watch-paired', Icon.LinkIcon, t('watch.status.paired'), status ? value(status.paired) : '-', hint ? t(HINT_KEYS[hint]) : t('watch.status.paired.line'))}
            {valueRow('watch-installed', Icon.DownloadIcon, t('watch.status.installed'), status ? value(status.installed) : '-', t('watch.status.installed.line'))}
            {valueRow('watch-reachable', Icon.BroadcastIcon, t('watch.status.reachable'), status ? value(status.reachable) : '-', t('watch.status.reachable.line'))}
            {valueRow('watch-last-sync', Icon.HistoryIcon, t('watch.status.lastSync'), status?.lastSyncAt ? formatRelativeTime(status.lastSyncAt) : '-', t('watch.status.lastSync.line'))}
            <SettingsGroupRow id="watch-test-alert">
                <ListRow
                    type="button"
                    leading={<SettingsRowIcon icon={Icon.BellIcon} />}
                    title={t('watch.sendTestAlert')}
                    subtitle={t('watch.sendTestAlert.line')}
                    chevron
                    aria-busy={busy || undefined}
                    onClick={() => run(sendTest)}
                />
                {testAlertError ? (
                    <div className={inlineStyles.error}>
                        <StatusMessage variant="error">{testAlertError}</StatusMessage>
                    </div>
                ) : null}
            </SettingsGroupRow>
            <SettingsGroupRow id="watch-remove-data">
                <ListRow
                    type="button"
                    leading={<SettingsRowIcon icon={Icon.TrashIcon} />}
                    title={t('watch.removeData')}
                    subtitle={t('watch.removeData.line')}
                    chevron
                    aria-busy={busy || undefined}
                    onClick={() => run(removeData)}
                />
            </SettingsGroupRow>
        </SettingsRowGroup>
    );
}
