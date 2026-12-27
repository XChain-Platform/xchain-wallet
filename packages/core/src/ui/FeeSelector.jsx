// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

import { useContext, useEffect, useId, useMemo, useState } from 'react';
import {
    customFeeRateBoundsError,
    customFeeRateDecimalsError,
    isPerKbUnit,
    resolveFeeUnit,
} from '../flows/feeEstimate.js';
import { defaultRegistry } from '../registry/index.js';
import { protocolCoinTickerFor } from '../registry/nativeFee.js';
import { MessagingContext } from '../shared/MessagingContext.js';
import { useFeeFiat } from '../shared/hooks/useFeeFiat.js';
import { useSettings } from '../shared/hooks/useSettings.js';
import {
    formatWithThousands,
    normalizeLocalizedDecimal,
} from '../shared/utils/amountFormat.js';
// Ahead of the selector's own sheet, so the shared button base loads first and
// the tick and readout rules follow it; a CSS-file composes would inline a
// second copy of Button.module.css that re-applies .btn over other buttons.
import buttonStyles from './Button.module.css';
import styles from './FeeSelector.module.css';
import { InfoTip } from './InfoTip.jsx';
import { CheckIcon, ClockIcon, ForwardIcon, PencilIcon } from './icons/index.jsx';
import { t } from '../i18n/index.js';
import '../i18n/locales/en/send.js';
import '../i18n/locales/en/ui.js';

export { FeesCard } from '../shared/components/FeesCard.jsx';

const chainRegistry = defaultRegistry();
const TIER_SPEEDS = ['low', 'normal', 'fast'];
const SPEEDS_WITH_CUSTOM = [...TIER_SPEEDS, 'custom'];
// Resolved per call so a locale switch applies; a module-level table would freeze the load-time text.
const speedLabel = (speed) => ({
    low: t('ui.feeSelector.slow'),
    normal: t('ui.feeSelector.normal'),
    fast: t('ui.feeSelector.fast'),
    custom: t('ui.feeSelector.custom'),
}[speed]);
// One glyph per stop: hourglass-like clock for Slow, a check for Normal, forward for Fast, pencil for Custom.
const SPEED_ICON = { low: ClockIcon, normal: CheckIcon, fast: ForwardIcon, custom: PencilIcon };
const HIGH_FEE_MULTIPLIER = 10;
// The tier stops and the click-to-edit figures are native buttons on the shared
// Button base (one variant, one size); FeeSelector.module.css keeps their tick
// and readout geometry and their transparent resting look.
const BUTTON_BASE = `${buttonStyles.btn} ${buttonStyles.ghost} ${buttonStyles.sm}`;

/**
 * FeeSelector (§44.2): Slow / Normal / Fast / Custom slider. Rendering
 * is driven by `tiers` from
 * `flows/feeEstimate.estimateNativeSendFeeTiers`; selection writes
 * back via `onChange`.
 *
 * The slider has four discrete stops (low / normal / fast / custom).
 * For the three tier stops the active rate + ETA + fee amount are
 * shown under the track.
 *
 * There is one custom fee editor (G113): the fee amount on the readout.
 * Selecting the amount (when `allowCustom`) turns it into an exact-fee
 * input in place, and landing on the Custom stop opens that same input;
 * no second rate box ever appears. An exact fee is converted to the
 * equivalent rate (fee / vsize) before being emitted, so the onChange
 * contract stays `{ mode: 'custom', customRate }` and callers recompute
 * the estimate through the same custom-rate path. Typing a fee snaps the
 * slider to the Custom stop. Only a chain with no estimate at all (no
 * slider, no size to divide by) edits the rate itself, in that same
 * place on the readout.
 *
 * Callers fetch tiers via `estimateNativeSendFeeTiers` and pass them in;
 * the selected tier (or custom rate) flows back via
 * `onChange({ mode, customRate? })`. The selector resolves the selected
 * fee's fiat value for its chain unless a FeesCard supplies one.
 *
 * Props
 *   - tiers      `{ low, normal, fast, unit }` from estimateNativeSendFeeTiers
 *   - value      `{ mode: 'low' | 'normal' | 'fast' | 'custom', customRate?: number }`
 *   - onChange   `(next) => void` (same shape as `value`)
 *   - customEstimate  optional `FeeEstimate` for Custom mode. When provided,
 *                     its `coinAmount` + fiat figure render in the same readout
 *                     slot the tier modes use, so the live fee stays visible
 *                     as the user edits the rate.
 *   - customFeeVsize  optional caller-owned transaction size for the exact-fee
 *                     editor. `null` means the caller is still measuring it;
 *                     omitted keeps the ordinary single-transaction fallback.
 *   - minimumFeeMessage  explanation shown after a typed fee is raised to the
 *                        lowest total the caller can submit
 *   - chainId    registry chain id used for the fiat rate and empty-state unit
 *   - disabled   `boolean`
 *   - coinTicker native coin symbol (BTC / LTC / DOGE) shown after the fee
 *               amount so it's unambiguous which coin the fee is paid in
 *   - fiat       optional formatters already resolved by a parent FeesCard
 *   - error      a refusal about the fee (for example the node's relay
 *               minimum); renders in the selector's feedback slot
 *   - lineLabel  the Fees section's "Network fee" label (with its help tip).
 *               When set, the readout becomes that section's Network fee
 *               line, 8px under the slider: the label on the left, the fee
 *               (still click-to-edit, and the one custom fee editor) and its
 *               fiat on the right, and no rate figure.
 *
 * @typedef {object} FeeSelectorValue
 * @property {'low' | 'normal' | 'fast' | 'custom'} mode
 * @property {number} [customRate]   in chain's native unit (sat/vB or koinu/byte)
 */
export function FeeSelector({
    chainId,
    fiat = null,
    ...props
}) {
    // Settings and prices come through messaging; a selector rendered outside
    // the wallet shell (the style guide, an isolated preview) shows no fiat.
    const messaging = useContext(MessagingContext);
    if (fiat || !chainId || !messaging) {
        return <FeeSelectorContent {...props} chainId={chainId} fiat={fiat} />;
    }
    return <FeeSelectorWithFiat {...props} chainId={chainId} />;
}

function FeeSelectorWithFiat({ chainId, ...props }) {
    const { settings } = useSettings();
    const descriptor = chainRegistry.get(chainId);
    const fiat = useFeeFiat({
        chainId,
        chainCoin: descriptor?.coin,
        nativeTicker: protocolCoinTickerFor(descriptor),
        settings,
    });
    return <FeeSelectorContent {...props} chainId={chainId} fiat={fiat} />;
}

function FeeSelectorContent({
    chainId,
    fiat,
    tiers,
    value,
    onChange,
    customEstimate = null,
    customFeeVsize,
    minimumFeeMessage = null,
    disabled = false,
    allowCustom = true,
    label = null,
    lineLabel = null,
    coinTicker = '',
    error = null,
}) {
    const customInputId = useId();
    const feeInputId = useId();
    const customFeedbackId = useId();
    // The one custom fee editor (G113): while `feeEditing` the fee amount
    // renders as a text input. Landing on Custom, selecting the amount or
    // selecting the rate opens it; blur or Enter closes it unless what was
    // typed is refused, and a preset tier closes it. `feeDraft` echoes
    // exactly what the user typed (so "0.0" doesn't get reformatted
    // mid-keystroke); before the first keystroke the input shows the live
    // fee, so a custom estimate that lands a render later still reads true.
    // The derived rate flows out through onChange on every change.
    const [feeEditing, setFeeEditing] = useState(false);
    const [feeDraft, setFeeDraft] = useState(null);
    const [blurredFee, setBlurredFee] = useState(null);
    // Only a chain with no estimate edits the rate itself (there is no size
    // to turn a fee into a rate); this is that input's typed text.
    const [customRateDraft, setCustomRateDraft] = useState(null);
    const SPEEDS = allowCustom ? SPEEDS_WITH_CUSTOM : TIER_SPEEDS;
    const MAX_INDEX = SPEEDS.length - 1;

    // Header row: field label + contextual help. Rendered above both the
    // empty state and the slider so the "what does this mean" affordance is
    // always next to the control (§37 / G122 InfoTip integration). The ETA
    // shows only under the Slow, Normal and Fast stops, never up here.
    const headerRow = () => label ? (
        <div className={styles.header}>
            {label ? (
                <span className={styles.label}>
                    {label}
                    <InfoTip
                        aria={t('ui.feeSelector.feePriorityHelpLabel')}
                        label={t('ui.feeSelector.pickHowFastThisTransaction')}
                    />
                </span>
            ) : <span />}
        </div>
    ) : null;

    const tierList = useMemo(() => {
        if (!tiers) return [];
        return TIER_SPEEDS
            .map((speed) => ({ speed, estimate: tiers[speed] }))
            .filter((t) => t.estimate);
    }, [tiers]);
    const noEstimate = !tiers || tierList.length === 0;
    const effectiveTiers = noEstimate
        ? { unit: resolveFeeUnit(chainRegistry.get(chainId)) }
        : tiers;

    // A chain with no estimate at all opens on Custom, so the form prices
    // from the typed rate instead of a hidden default. Without a chain there
    // is nothing to price yet, so the form keeps its pick for when one is set.
    const opensOnCustom = noEstimate && Boolean(chainId);
    useEffect(() => {
        if (opensOnCustom && value?.mode !== 'custom') {
            onChange({ mode: 'custom', customRate: value?.customRate });
        }
    }, [opensOnCustom, onChange, value?.customRate, value?.mode]);

    // The form moving the pick to a preset (a network change resets the fee)
    // closes the editor; opening it on a preset's amount changes no mode.
    const pickedMode = value?.mode;
    useEffect(() => {
        if (pickedMode !== 'custom') {
            setFeeEditing(false);
            setFeeDraft(null);
        }
    }, [pickedMode]);

    if (noEstimate && !chainId) {
        return <div className={styles.wrap}>{headerRow()}</div>;
    }

    const mode = noEstimate ? 'custom' : (value?.mode || 'normal');
    const isCustom = noEstimate || (allowCustom && mode === 'custom');
    const sliderSpeed = SPEEDS.includes(mode) ? mode : 'normal';
    const sliderIndex = SPEEDS.indexOf(sliderSpeed);
    const activeEstimate = isCustom ? customEstimate : effectiveTiers[sliderSpeed];
    // With no estimate there is no size to turn a fee into a rate, so the
    // line's one editor edits the rate there, always open.
    const rateOnly = noEstimate;
    const editingFee = !rateOnly && feeEditing;

    const seedCustomRate = () => (
        value?.customRate
        ?? effectiveTiers.normal?.rateValue
        ?? effectiveTiers.fast?.rateValue
        ?? effectiveTiers.low?.rateValue
        ?? 0
    );

    const openFeeEditor = () => {
        setFeeDraft(null);
        setBlurredFee(null);
        setFeeEditing(true);
    };
    const closeFeeEditor = () => {
        setFeeDraft(null);
        setFeeEditing(false);
    };

    // Custom opens the Network fee line's own editor, never a second box.
    const pickSpeed = (speed) => {
        setCustomRateDraft(null);
        if (speed === 'custom') {
            onChange({ mode: 'custom', customRate: seedCustomRate() });
            openFeeEditor();
        } else {
            closeFeeEditor();
            onChange({ mode: speed });
        }
    };

    // Convert an exact fee (coin-scale decimal) to the displayed-unit
    // rate that produces it. Prefers the estimate's vsize (exact inverse
    // of customFeeEstimate's sats = rate x vsize); falls back to the
    // rate/fee ratio of a known tier when vsize is absent (doc fixtures).
    const feeToDisplayRate = (fee) => {
        const ref = effectiveTiers.normal || effectiveTiers.fast || effectiveTiers.low;
        const vsize = customFeeVsize !== undefined
            ? customFeeVsize
            : (activeEstimate?.vsize ?? ref?.vsize);
        if (Number.isFinite(vsize) && vsize > 0) {
            const raw = isPerKbUnit(effectiveTiers.unit)
                ? (fee * 1000) / vsize
                : (fee * 1e8) / vsize;
            if (customFeeVsize !== undefined) {
                const perByte = isPerKbUnit(effectiveTiers.unit) ? raw * 1e5 : raw;
                const rounded = Math.ceil(perByte);
                return isPerKbUnit(effectiveTiers.unit)
                    ? Number((rounded / 1e5).toFixed(8))
                    : rounded;
            }
            return Number(raw.toFixed(8));
        }
        if (customFeeVsize === null) return null;
        const refFee = parseFloat(ref?.coinAmount);
        if (Number.isFinite(ref?.rateValue) && Number.isFinite(refFee) && refFee > 0) {
            return Number(((fee * ref.rateValue) / refFee).toFixed(8));
        }
        return seedCustomRate();
    };

    const beginFeeEdit = () => {
        if (disabled || !allowCustom) return;
        openFeeEditor();
    };

    const onFeeDraftChange = (raw) => {
        setFeeDraft(raw);
        setBlurredFee(null);
        const canonical = normalizeLocalizedDecimal(raw);
        const n = canonical !== null && canonical !== '' && canonical !== '.'
            ? Number(canonical)
            : Number.NaN;
        const customRate = Number.isFinite(n) && n >= 0 ? feeToDisplayRate(n) : 0;
        onChange({
            mode: 'custom',
            customRate,
            ...(customFeeVsize === undefined ? {} : {
                customFee: Number.isFinite(n) && n >= 0 ? n : null,
            }),
        });
    };

    // Click the tier rate readout to jump straight into Custom, seeded
    // with the tier's own rate, with the fee editor open ready to tweak.
    const beginRateEdit = () => {
        if (disabled || !allowCustom) return;
        setCustomRateDraft(null);
        onChange({
            mode: 'custom',
            customRate: activeEstimate?.rateValue ?? seedCustomRate(),
        });
        openFeeEditor();
    };

    const onSliderChange = (raw) => {
        const i = Math.max(0, Math.min(MAX_INDEX, Number(raw)));
        pickSpeed(SPEEDS[i] || 'normal');
    };

    const onSliderKeyDown = (event) => {
        let nextIndex = sliderIndex;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') nextIndex -= 1;
        else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') nextIndex += 1;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = MAX_INDEX;
        else return;

        event.preventDefault();
        pickSpeed(SPEEDS[Math.max(0, Math.min(MAX_INDEX, nextIndex))] || 'normal');
    };

    const onCustomRateChange = (raw) => {
        setCustomRateDraft(raw);
        const canonical = normalizeLocalizedDecimal(raw);
        const parsed = canonical !== null && canonical !== '' && canonical !== '.'
            ? Number(canonical)
            : Number.NaN;
        const n = parsed > 0 ? parsed : Number.NaN;
        onChange({ mode: 'custom', customRate: Number.isFinite(n) ? n : 0 });
    };

    const customRateRaw = customRateDraft
        ?? (Number.isFinite(value?.customRate) ? formatWithThousands(String(value.customRate)) : '');
    const customRateCanonical = normalizeLocalizedDecimal(customRateRaw);
    const customRateNumber = customRateCanonical !== null
        && customRateCanonical !== ''
        && customRateCanonical !== '.'
        ? Number(customRateCanonical)
        : Number.NaN;
    const feeDraftCanonical = feeDraft === null ? null : normalizeLocalizedDecimal(feeDraft);
    const feeDraftNumber = feeDraftCanonical !== null
        && feeDraftCanonical !== ''
        && feeDraftCanonical !== '.'
        ? Number(feeDraftCanonical)
        : Number.NaN;
    const pendingFeeNumber = Number(value?.customFee);
    const hasPendingFee = value?.customFee !== null
        && value?.customFee !== undefined
        && String(value.customFee).trim() !== ''
        && Number.isFinite(pendingFeeNumber)
        && pendingFeeNumber >= 0;
    const feeSizePending = customFeeVsize === null && hasPendingFee;
    const feeRaisedToMinimum = blurredFee !== null
        && Number.isFinite(Number(activeEstimate?.coinAmount))
        && Number(activeEstimate.coinAmount) > blurredFee;
    const fastPresetRate = Number.isFinite(effectiveTiers.fast?.rateValue) && effectiveTiers.fast.rateValue > 0
        ? effectiveTiers.fast.rateValue
        : null;
    // An out-of-range rate blocks the enclosing form's submit through the field's own validity.
    const rangeError = isCustom ? customFeeRateBoundsError({ rate: customRateNumber, tiers: effectiveTiers }) : null;
    let customFeedback = null;
    let customFeedbackTone = null;
    if (feeDraft !== null && feeDraft.trim() === '') {
        customFeedback = 'Enter a custom network fee.';
        customFeedbackTone = 'error';
    } else if (feeDraft !== null && (!Number.isFinite(feeDraftNumber) || feeDraftNumber < 0)) {
        customFeedback = 'Enter a valid non-negative network fee amount.';
        customFeedbackTone = 'error';
    } else if (isCustom && customRateRaw.trim() === '' && !feeSizePending) {
        customFeedback = 'Enter a custom fee rate.';
        customFeedbackTone = 'error';
    } else if (isCustom && !feeSizePending && (!Number.isFinite(customRateNumber) || customRateNumber <= 0)) {
        customFeedback = 'Custom fee rate must be greater than zero.';
        customFeedbackTone = 'error';
    } else if (isCustom && rangeError) {
        customFeedback = rangeError;
        customFeedbackTone = 'error';
    } else if (isCustom && customFeeRateDecimalsError(customRateCanonical)) {
        customFeedback = customFeeRateDecimalsError(customRateCanonical);
        customFeedbackTone = 'error';
    } else if (isCustom && fastPresetRate !== null
        && customRateNumber > fastPresetRate * HIGH_FEE_MULTIPLIER) {
        customFeedback = 'This rate is more than 10 times the Fast rate. Check it carefully before sending.';
        customFeedbackTone = 'warning';
    } else if (minimumFeeMessage && feeRaisedToMinimum) {
        customFeedback = minimumFeeMessage;
        customFeedbackTone = 'warning';
    }
    // A refused entry keeps the editor open on blur, so the value stays on
    // screen beside its message; a refusal from outside (the node's relay
    // minimum) does not hold it.
    const entryRefused = customFeedbackTone === 'error';

    if (error) {
        customFeedback = error;
        customFeedbackTone = 'error';
    }

    return (
        <div className={styles.wrap}>
            {headerRow()}
            <div className={styles.sliderBlock} data-active-speed={sliderSpeed}>
                {!noEstimate ? (
                    <>
                <input
                    type="range"
                    min={0}
                    max={MAX_INDEX}
                    step={1}
                    value={sliderIndex}
                    onChange={(e) => onSliderChange(e.target.value)}
                    onKeyDown={onSliderKeyDown}
                    disabled={disabled}
                    aria-label={t('send.networkFee')}
                    aria-valuetext={isCustom
                        ? t('ui.feeSelector.customValueText', {
                            rate: Number.isFinite(value?.customRate) ? formatWithThousands(value.customRate) : '',
                            unit: effectiveTiers.unit,
                        }).trim()
                        : (activeEstimate?.etaMinutes
                            ? t('ui.feeSelector.speedValueTextEta', {
                                speed: speedLabel(sliderSpeed),
                                amount: formatWithThousands(activeEstimate?.coinAmount ?? ''),
                                eta: activeEstimate.etaMinutes,
                            })
                            : t('ui.feeSelector.speedValueText', {
                                speed: speedLabel(sliderSpeed),
                                amount: formatWithThousands(activeEstimate?.coinAmount ?? ''),
                            }))}
                    className={styles.slider}
                />
                <div className={styles.sliderTicks} aria-hidden="true">
                    {SPEEDS.map((s, i) => (
                        <button
                            key={s}
                            type="button"
                            className={`${BUTTON_BASE} ${styles.sliderTick} ${sliderSpeed === s ? styles.sliderTickActive : ''}`.trim()}
                            style={{ left: `calc(${MAX_INDEX ? i / MAX_INDEX : 0} * (100% - var(--fee-thumb)) + var(--fee-thumb) / 2)` }}
                            onClick={() => pickSpeed(s)}
                            disabled={disabled}
                            tabIndex={-1}
                            aria-label={speedLabel(s)}
                        >
                            <span className={styles.sliderTickLabel}>
                                {(() => { const Icon = SPEED_ICON[s]; return <Icon />; })()}
                                {speedLabel(s)}
                            </span>
                            {Number.isFinite(effectiveTiers[s]?.etaMinutes) ? (
                                <span className={styles.sliderTickEta}>~{effectiveTiers[s].etaMinutes} {t('ui.feeSelector.min')}</span>
                            ) : null}
                        </button>
                    ))}
                </div>
                    </>
                ) : null}
                {(isCustom || activeEstimate || editingFee) ? (() => {
                    const fiatStr = activeEstimate && typeof fiat?.formatNativeFee === 'function'
                        ? fiat.formatNativeFee(activeEstimate.coinAmount)
                        : null;
                    return (
                        <>
                            {/* As the Fees section's Network fee line, only the
                                figures are live: the label holds a help button. */}
                            <div
                                className={`${styles.sliderReadout} ${lineLabel ? styles.feeLine : ''}`.trim()}
                                role={lineLabel ? undefined : 'status'}
                                aria-live={lineLabel ? undefined : 'polite'}
                                data-fees-row={lineLabel ? 'network' : undefined}
                            >
                            {lineLabel ? <span className={styles.feeLineLabel}>{lineLabel}</span> : null}
                            <span
                                className={styles.sliderReadoutPrimary}
                                role={lineLabel ? 'status' : undefined}
                                aria-live={lineLabel ? 'polite' : undefined}
                            >
                                {rateOnly ? (
                                    <>
                                        <span className={styles.customRow}>
                                            <input
                                                id={customInputId}
                                                type="text"
                                                inputMode="decimal"
                                                enterKeyHint="done"
                                                autoComplete="off"
                                                min={0.00000001}
                                                step="any"
                                                className={styles.customInput}
                                                ref={(el) => el?.setCustomValidity(rangeError || '')}
                                                value={customRateRaw}
                                                onChange={(e) => onCustomRateChange(e.target.value)}
                                                onBlur={() => {
                                                    if (!entryRefused) setCustomRateDraft(null);
                                                }}
                                                aria-invalid={customFeedbackTone === 'error' ? 'true' : undefined}
                                                aria-describedby={customFeedback ? customFeedbackId : undefined}
                                                aria-label={t('ui.feeSelector.customFeeRate', { unit: effectiveTiers.unit })}
                                                disabled={disabled}
                                                autoFocus
                                            />
                                            <span className={styles.customUnit}>{effectiveTiers.unit}</span>
                                        </span>
                                        {activeEstimate ? (
                                            <span className={styles.sliderReadoutFiat}>
                                                {[`${formatWithThousands(activeEstimate.coinAmount)} ${coinTicker}`.trim(), fiatStr]
                                                    .filter(Boolean).join(' ')}
                                            </span>
                                        ) : null}
                                    </>
                                ) : editingFee ? (
                                    <span className={styles.customRow}>
                                        <input
                                            id={feeInputId}
                                            type="text"
                                            inputMode="decimal"
                                            enterKeyHint="done"
                                            autoComplete="off"
                                            min={0}
                                            step="any"
                                            className={`${styles.customInput} ${styles.feeInput}`}
                                            ref={(el) => el?.setCustomValidity(rangeError || '')}
                                            value={feeDraft ?? formatWithThousands(activeEstimate?.coinAmount ?? (hasPendingFee ? value.customFee : ''))}
                                            onChange={(e) => onFeeDraftChange(e.target.value)}
                                            onBlur={() => {
                                                if (entryRefused) return;
                                                const leftWith = Number(feeDraft ?? value?.customFee);
                                                setBlurredFee(Number.isFinite(leftWith) ? leftWith : null);
                                                closeFeeEditor();
                                            }}
                                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                            aria-invalid={customFeedbackTone === 'error' ? 'true' : undefined}
                                            aria-describedby={customFeedback ? customFeedbackId : undefined}
                                            aria-label={(coinTicker ? t('ui.feeSelector.networkFeeAmountTicker', { ticker: coinTicker }) : t('ui.feeSelector.networkFeeAmount'))}
                                            disabled={disabled}
                                            autoFocus
                                        />
                                        {coinTicker ? (
                                            <span className={styles.sliderReadoutCoin}>{coinTicker}</span>
                                        ) : null}
                                    </span>
                                ) : activeEstimate || hasPendingFee ? (
                                    <>
                                        {allowCustom ? (
                                            <button
                                                type="button"
                                                className={`${BUTTON_BASE} ${styles.readoutEdit}`}
                                                onClick={beginFeeEdit}
                                                disabled={disabled}
                                                aria-label={t('ui.feeSelector.editExactFeeAmount')}
                                                title={t('ui.feeSelector.selectToEditTheExact')}
                                            >
                                                {formatWithThousands(activeEstimate?.coinAmount ?? value.customFee)}
                                                <PencilIcon />
                                            </button>
                                    ) : formatWithThousands(activeEstimate?.coinAmount ?? value.customFee)}
                                        {coinTicker ? (
                                            <span className={styles.sliderReadoutCoin}> {coinTicker}</span>
                                        ) : null}
                                        {fiatStr ? (
                                            <span className={styles.sliderReadoutFiat}>{fiatStr}</span>
                                        ) : null}
                                    </>
                                ) : isCustom && allowCustom ? (
                                    // A custom rate with no fee figure yet still
                                    // offers its one way back into the editor.
                                    <button
                                        type="button"
                                        className={`${BUTTON_BASE} ${styles.readoutEdit}`}
                                        onClick={beginFeeEdit}
                                        disabled={disabled}
                                        aria-label={t('ui.feeSelector.editExactFeeAmount')}
                                        title={t('ui.feeSelector.selectToEditTheExact')}
                                    >
                                        <PencilIcon />
                                    </button>
                                ) : null}
                            </span>
                            {/* The rate figure stands beside a bare readout only;
                                on Custom it is read-only, since the fee amount is
                                the one editor. */}
                            {(rateOnly || lineLabel || !activeEstimate) ? null : isCustom ? (
                                <span className={styles.sliderReadoutRate}>
                                    {formatWithThousands(activeEstimate.rateValue)} {effectiveTiers.unit}
                                </span>
                            ) : allowCustom ? (
                                <button
                                    type="button"
                                    className={`${BUTTON_BASE} ${styles.readoutEdit} ${styles.sliderReadoutRate}`}
                                    onClick={beginRateEdit}
                                    disabled={disabled}
                                    aria-label={t('ui.feeSelector.editFeeRate', { unit: effectiveTiers.unit })}
                                    title={t('ui.feeSelector.selectToEditTheFee')}
                                >
                                    {formatWithThousands(activeEstimate.rateValue)} {effectiveTiers.unit}
                                    <PencilIcon />
                                </button>
                            ) : (
                                <span className={styles.sliderReadoutRate}>
                                    {formatWithThousands(activeEstimate.rateValue)} {effectiveTiers.unit}
                                </span>
                            )}
                            </div>
                            {customFeedback ? (
                                <div
                                    id={customFeedbackId}
                                    className={`${styles.customFeedback} ${styles[customFeedbackTone]}`.trim()}
                                    role="alert"
                                >
                                    {customFeedback}
                                </div>
                            ) : null}
                        </>
                    );
                })() : null}
            </div>
        </div>
    );
}
