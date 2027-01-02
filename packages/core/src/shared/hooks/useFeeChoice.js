// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useCallback, useMemo, useRef, useState } from 'react';
import {
    displayRateToSettingsCustom,
    resolveFeeUnit,
    settingsCustomToDisplayRate,
} from '../../flows/feeEstimate.js';
import { carriedFeeChoice, savedFeeChoice } from '../../flows/savedFeeChoice.js';
import { defaultRegistry } from '../../registry/index.js';
import { useSettings } from './useSettings.js';
import { useRegistryVersion } from './useSupportedChains.js';

const chainRegistry = defaultRegistry();

const unitOf = (chainId) => (chainId ? resolveFeeUnit(chainRegistry.get(chainId)) : null);

// A custom rate keeps its value when a live descriptor only shows it in another unit.
function inUnit(pick, from, to) {
    const rate = Number(pick?.customRate);
    if (pick?.mode !== 'custom' || !from || !to || from === to || !Number.isFinite(rate)) return pick;
    return { ...pick, customRate: settingsCustomToDisplayRate(to, displayRateToSettingsCustom(from, rate)) };
}

/**
 * The fee choice of a form, used in place of useState. Until the user picks,
 * it is the choice saved for the chain in Settings, so settings that load
 * late, or fail to load, never replace a pick. Another chain drops the pick
 * and takes that chain's saved choice.
 *
 * The setter takes a choice or an updater. Null goes back to the saved
 * choice, and a second argument names the chain the choice belongs to when
 * the form switches chain in the same step.
 *
 * @param {string | null | undefined} chainId  the chain that pays the fee
 * @param {object} [opts]
 * @param {any} [opts.carried]  a choice handed over when the form opens; it counts as picked
 * @returns {[import('../../flows/savedFeeChoice.js').FeeChoice, (next: any, forChainId?: string | null) => void, boolean]}
 *   the choice, its setter, and whether it was picked or carried rather than read from Settings
 */
export function useFeeChoice(chainId, { carried = null } = {}) {
    const { settings } = useSettings();
    const registryVersion = useRegistryVersion(chainRegistry);
    const current = chainId || null;
    const unit = unitOf(current);
    const [stored, setStored] = useState(() => ({ chainId: current, pick: carriedFeeChoice(carried), unit }));
    let held = stored;
    if (stored.chainId !== current) {
        // A choice carried into a form that had no chain yet belongs to its first one.
        held = { chainId: current, pick: stored.chainId === null ? stored.pick : null, unit };
        setStored(held);
    }

    const entry = current ? settings?.fees?.[current] : null;
    const strategy = entry?.strategy ?? null;
    const customSatsPerKb = entry?.customSatsPerKb ?? null;
    const saved = useMemo(
        () => savedFeeChoice({
            settings: current ? { fees: { [current]: { strategy, customSatsPerKb } } } : null,
            chainId: current,
            chainRegistry,
        }),
        // registryVersion: a live descriptor can change the unit or the chain's default.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [current, strategy, customSatsPerKb, registryVersion],
    );
    const choice = useMemo(
        () => (held.pick ? inUnit(held.pick, held.unit, unit) : saved),
        [held.pick, held.unit, unit, saved],
    );

    const latest = useRef({ choice, chainId: current });
    latest.current = { choice, chainId: current };
    const setChoice = useCallback((next, forChainId) => {
        const pick = typeof next === 'function' ? next(latest.current.choice) : next;
        const owner = forChainId === undefined ? latest.current.chainId : (forChainId || null);
        setStored({ chainId: owner, pick: pick || null, unit: unitOf(owner) });
    }, []);
    return [choice, setChoice, held.pick !== null];
}
