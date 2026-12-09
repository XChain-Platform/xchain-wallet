// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useCallback, useEffect, useRef, useState } from 'react';
import { registry as registryLib } from '../../index.js';
import { useBackHandler } from '../../ui/backStack.js';
import { useReachability } from '../hooks/useReachability.js';
import { activeNetworkLabel, normalizeActiveNetwork } from '../utils/activeNetworkSwitch.js';
import { useAnchoredPopover } from '../hooks/useViewportClamp.js';
import { OverlaySurface } from './OverlaySurface.jsx';
import styles from './NetworkStatusIndicator.module.css';
import { t } from '../../i18n/index.js';
import '../../i18n/locales/en/components.js';
import '../../i18n/locales/en/screens/g01c.js';

const chainRegistry = registryLib.defaultRegistry();

function chainLabel(chainId) {
    const descriptor = chainRegistry.get(chainId);
    return descriptor?.displayName || chainId;
}

function affectedChains(overall, perChain) {
    if (!Array.isArray(perChain)) return [];
    return perChain.filter((chain) => {
        if (overall === 'offline') return chain.mode !== 'normal' && chain.mode !== 'not-configured';
        return chain.mode === 'degraded' || chain.mode === 'offline';
    });
}

function serviceSummary(chain) {
    const unavailable = Object.entries(chain?.services || {})
        .filter(([, state]) => state === 'unreachable')
        .map(([service]) => service);
    if (chain.mode === 'offline') return t('screen.NetworkStatusIndicator.unreachable', {}, 'unreachable');
    if (unavailable.length === 0) return t('screen.NetworkStatusIndicator.someServicesUnavailable', {}, 'some services are unavailable');
    return t('screen.NetworkStatusIndicator.servicesUnavailable', {
        services: unavailable.join(', '),
    }, '{services} unavailable');
}

/**
 * Compact network-health control for the persistent app header.
 * Hover, keyboard focus, and tap all expose the per-chain explanation.
 *
 * @param {object} props
 * @param {() => void} props.onOpenNetworkSettings
 * @param {'mainnet'|'testnet'|'regtest'} [props.activeNetwork]
 */
export function NetworkStatusIndicator({ onOpenNetworkSettings, activeNetwork }) {
    const { overall, perChain } = useReachability();
    const [open, setOpen] = useState(false);
    const [hovered, setHovered] = useState(false);
    const wrapRef = useRef(null);
    const triggerRef = useRef(null);
    const visible = open || hovered;
    const popoverPlacement = useAnchoredPopover(visible, triggerRef);
    const closePopover = useCallback(() => {
        setHovered(false);
        setOpen(false);
        triggerRef.current?.focus();
    }, []);
    const state = overall === 'degraded' || overall === 'offline' || overall === 'normal'
        ? overall
        : 'unknown';
    const affected = affectedChains(state, perChain);
    const label = state === 'normal'
        ? t('screen.NetworkStatusIndicator.networkConnected', {}, 'Network connected')
        : state === 'degraded'
            ? t('screen.NetworkStatusIndicator.networkDegraded', {}, 'Network degraded')
            : state === 'offline'
                ? t('screen.NetworkStatusIndicator.networkOffline', {}, 'Network offline')
                : t('screen.NetworkStatusIndicator.checkingNetwork', {}, 'Checking network');
    const affectedNames = affected.map((chain) => chainLabel(chain.chainId));
    const explanation = affectedNames.length > 0
        ? t('screen.NetworkStatusIndicator.affectedNetworks', {
            label,
            networks: affectedNames.join(', '),
        }, '{label}: {networks}')
        : state === 'offline'
            ? t('screen.NetworkStatusIndicator.noSelectedNetworkReachable', {
                label,
            }, '{label}: no selected network is reachable')
            : label;
    const networkName = activeNetworkLabel(normalizeActiveNetwork(activeNetwork));
    const triggerLabel = t('screen.NetworkStatusIndicator.triggerLabel', {
        networkName,
        explanation,
    }, '{networkName}. {explanation}');

    useBackHandler(open ? closePopover : undefined);

    useEffect(() => {
        if (!visible) return undefined;
        const onPointerDown = (event) => {
            if (!wrapRef.current?.contains(event.target)) closePopover();
        };
        window.addEventListener('mousedown', onPointerDown);
        return () => window.removeEventListener('mousedown', onPointerDown);
    }, [closePopover, visible]);

    return (
        <div
            ref={wrapRef}
            className={styles.wrap}
            data-state={state}
            data-open={visible ? 'true' : 'false'}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
        >
            <button
                ref={triggerRef}
                type="button"
                className={styles.trigger}
                data-network-status-trigger
                onClick={() => {
                    setHovered(false);
                    setOpen((value) => !value);
                }}
                aria-label={triggerLabel}
                aria-haspopup="dialog"
                aria-expanded={visible ? 'true' : 'false'}
                title={triggerLabel}
            >
                <span className={styles.dot} aria-hidden="true" />
                <span data-network-name>{networkName}</span>
            </button>
            <OverlaySurface
                variant="popover"
                surfaceRef={popoverPlacement.ref}
                style={popoverPlacement.style}
                className={styles.popover}
                aria-label={t('components.networkStatusIndicator.networkStatus')}
                hidden={!visible}
                inert={!visible ? '' : undefined}
            >
                <div className={styles.title}>{label}</div>
                {state === 'normal' ? (
                    <div className={styles.detail}>{t('components.networkStatusIndicator.allSelectedChainsAreReachable')}</div>
                ) : state === 'unknown' ? (
                    <div className={styles.detail}>{t('components.networkStatusIndicator.checkingSelectedChains')}</div>
                ) : affected.length > 0 ? (
                    <ul className={styles.chains}>
                        {affected.map((chain, index) => (
                            <li key={`${chain.chainId}-${index}`}>
                                <strong>{chainLabel(chain.chainId)}</strong>: {serviceSummary(chain)}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <div className={styles.detail}>{t('components.networkStatusIndicator.noSelectedChainIsReachable')}</div>
                )}
                <button
                    type="button"
                    className={styles.settings}
                    onClick={() => { closePopover(); onOpenNetworkSettings(); }}
                >
                    {t('components.networkStatusIndicator.networkSettings')}
                </button>
            </OverlaySurface>
        </div>
    );
}
