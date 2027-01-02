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
    encoderDisplayRate,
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
 * There is one custom fee editor: the rate, in the unit Settings names for
 * the chain (sat/vB, DOGE/kB), on a line of its own right above what the
 * transaction costs. Landing on the Custom stop opens it, and so does
 * selecting the amount of a preset tier, which starts from that tier's rate.
 * The cost is plain text, never a second input. A chain with no estimate at
 * all (no slider) shows the same editor.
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
 *   - pendingFee  words for the fee's place while the caller knows no size to
 *                 price, such as an upload with no file yet; the rate can
 *                 be typed, and no amount shows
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
 *               and its fiat on the right.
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
    pendingFee = null,
    disabled = false,
    allowCustom = true,
    label = null,
    lineLabel = null,
    coinTicker = '',
    error = null,
}) {
    const customInputId = useId();
    const customFeedbackId = useId();
    // True once the user picked Custom here, so the rate field takes focus;
    // a form that opens on a saved custom rate leaves focus where it is.
    const [focusRate, setFocusRate] = useState(false);
    // Echoes exactly what the user typed, so "0.0" is not reformatted
    // mid-keystroke; the parsed rate flows out through onChange.
    const [draft, setDraft] = useState(/** @type {{ text: string, rate: number, owner: string, answer: string | null } | null} */ (null));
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

    // The typed text belongs to the network and unit it was typed on. It also
    // goes when the form moves to another choice than the rate the text gave,
    // or than the rate the form made of it: Large Send rounds to whole rates.
    const owner = `${chainId ?? ''}|${effectiveTiers.unit}`;
    const held = `${owner}|${value?.mode}|${value?.customRate}`;
    const [seen, setSeen] = useState(held);
    const answer = draft?.answer ?? held;
    if (draft && draft.answer === null) setDraft({ ...draft, answer });
    if (seen !== held) {
        setSeen(held);
        if (draft && held !== answer && held !== `${draft.owner}|custom|${draft.rate}`) setDraft(null);
    }
    const customRateDraft = draft?.text ?? null;

    if (noEstimate && !chainId) {
        return <div className={styles.wrap}>{headerRow()}</div>;
    }

    const mode = noEstimate ? 'custom' : (value?.mode || 'normal');
    const isCustom = noEstimate || (allowCustom && mode === 'custom');
    const sliderSpeed = SPEEDS.includes(mode) ? mode : 'normal';
    const sliderIndex = SPEEDS.indexOf(sliderSpeed);
    const activeEstimate = isCustom ? customEstimate : effectiveTiers[sliderSpeed];
    // A typed rate leaves the field as the encoder takes it; the speeds are whole already.
    const asTaken = (rate) => encoderDisplayRate(effectiveTiers.unit, rate);
    const seedCustomRate = () => (
        value?.customRate
        ?? effectiveTiers.normal?.rateValue
        ?? effectiveTiers.fast?.rateValue
        ?? effectiveTiers.low?.rateValue
        ?? 0
    );

    const pickSpeed = (speed) => {
        setDraft(null);
        if (speed === 'custom') {
            setFocusRate(true);
            onChange({ mode: 'custom', customRate: seedCustomRate() });
        } else {
            onChange({ mode: speed });
        }
    };

    // Selecting a preset's amount or rate moves to Custom at that same rate.
    const beginRateEdit = () => {
        if (disabled || !allowCustom) return;
        setDraft(null);
        setFocusRate(true);
        onChange({
            mode: 'custom',
            customRate: activeEstimate?.rateValue ?? seedCustomRate(),
        });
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
        const canonical = normalizeLocalizedDecimal(raw);
        const parsed = canonical !== null && canonical !== '' && canonical !== '.'
            ? Number(canonical)
            : Number.NaN;
        // An entry with too many places goes on as typed, so the form refuses it too.
        const taken = customFeeRateDecimalsError(canonical) ? parsed : asTaken(parsed);
        const n = parsed > 0 ? taken : Number.NaN;
        setDraft({ text: raw, rate: Number.isFinite(n) ? n : 0, owner, answer: null });
        onChange({ mode: 'custom', customRate: Number.isFinite(n) ? n : 0 });
    };

    const customRateRaw = customRateDraft
        ?? (Number.isFinite(value?.customRate) ? formatWithThousands(String(value.customRate)) : '');
    const customRateCanonical = normalizeLocalizedDecimal(customRateRaw);
    const customRateNumber = customRateCanonical !== null
        && customRateCanonical !== ''
        && customRateCanonical !== '.'
        ? asTaken(Number(customRateCanonical))
        : Number.NaN;
    const fastPresetRate = Number.isFinite(effectiveTiers.fast?.rateValue) && effectiveTiers.fast.rateValue > 0
        ? effectiveTiers.fast.rateValue
        : null;
    // An out-of-range rate blocks the enclosing form's submit through the field's own validity.
    const rangeError = isCustom ? customFeeRateBoundsError({ rate: customRateNumber, tiers: effectiveTiers }) : null;
    let customFeedback = null;
    let customFeedbackTone = null;
    if (isCustom && customRateRaw.trim() === '') {
        customFeedback = 'Enter a custom fee rate.';
        customFeedbackTone = 'error';
    } else if (isCustom && (!Number.isFinite(customRateNumber) || customRateNumber <= 0)) {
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
    }
    // A refused entry keeps its typed text on blur, beside its message.
    const entryRefused = customFeedbackTone === 'error';

    if (error) {
        customFeedback = error;
        customFeedbackTone = 'error';
    }

    const fiatStr = activeEstimate && typeof fiat?.formatNativeFee === 'function'
        ? fiat.formatNativeFee(activeEstimate.coinAmount)
        : null;
    // What this transaction costs at the picked speed or typed rate.
    const cost = pendingFee ?? (activeEstimate ? (
        <>
            {!isCustom && allowCustom ? (
                <button
                    type="button"
                    className={`${BUTTON_BASE} ${styles.readoutEdit}`}
                    onClick={beginRateEdit}
                    disabled={disabled}
                    aria-label={t('ui.feeSelector.editFeeRate', { unit: effectiveTiers.unit })}
                    title={t('ui.feeSelector.selectToEditTheFee')}
                >
                    {formatWithThousands(activeEstimate.coinAmount)}
                    <PencilIcon />
                </button>
            ) : formatWithThousands(activeEstimate.coinAmount)}
            {coinTicker ? <span className={styles.sliderReadoutCoin}> {coinTicker}</span> : null}
            {fiatStr ? <span className={styles.sliderReadoutFiat}>{fiatStr}</span> : null}
        </>
    ) : null);
    const rateField = isCustom ? (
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
                    if (!entryRefused) setDraft(null);
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                aria-invalid={customFeedbackTone === 'error' ? 'true' : undefined}
                aria-describedby={customFeedback ? customFeedbackId : undefined}
                aria-label={t('ui.feeSelector.customFeeRate', { unit: effectiveTiers.unit })}
                disabled={disabled}
                autoFocus={focusRate || noEstimate}
            />
            <span className={styles.customUnit}>{effectiveTiers.unit}</span>
        </span>
    ) : null;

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
                        : pendingFee ? speedLabel(sliderSpeed) : (activeEstimate?.etaMinutes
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
                {isCustom ? (
                    <div className={`${styles.sliderReadout} ${styles.feeLine}`} data-fees-row="rate">
                        <label className={styles.feeLineLabel} htmlFor={customInputId}>{t('ui.feeSelector.feeRate')}</label>
                        {rateField}
                    </div>
                ) : null}
                {isCustom || activeEstimate || pendingFee ? (
                    // As the Fees section's Network fee line, only the
                    // figures are live: the label holds a help button.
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
                            {cost}
                        </span>
                        {lineLabel || isCustom || !activeEstimate ? null : (
                            <span className={styles.sliderReadoutRate}>
                                {formatWithThousands(activeEstimate.rateValue)} {effectiveTiers.unit}
                            </span>
                        )}
                    </div>
                ) : null}
                {customFeedback ? (
                    <div
                        id={customFeedbackId}
                        className={`${styles.customFeedback} ${styles[customFeedbackTone]}`.trim()}
                        role="alert"
                    >
                        {customFeedback}
                    </div>
                ) : null}
            </div>
        </div>
    );
}
