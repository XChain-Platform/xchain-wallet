// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

// Fee estimate: bridge between the §21.2 simulator, the §29.2 Max
// button, and the §44.2 user-selectable fee tiers.
//
// Three speed tiers per chain (low / normal / fast) sized for a
// typical 1-input / 2-output SEND tx. Plus a "custom" mode the
// FeeSelector exposes for power users. It accepts a sat/vB rate (or
// DOGE/kB rate) and recomputes the absolute fee.
//
// Values are STATIC PLACEHOLDERS marked as such. When the SDK exposes
// a real fee endpoint (Step 4 of this cluster), this flow probes for
// it and swaps the source while keeping the same return shape.
// Callers don't relearn the contract.
//
// Output is always `{ sats, source, confidence, ... }`. `source` is
// the truthful provenance of the value; surfaces show it next to the
// number so the user understands what they're looking at.

import { tickerForCoin } from '../registry/coinTicker.js';
import { decimalToBaseUnits, formatWithThousands } from '../shared/utils/amountFormat.js';
import { t } from '../i18n/index.js';
import '../i18n/locales/en/settings.js';

// Display unit for a per-vbyte chain. Per-kB chains render as
// `${ticker}/kB` (DOGE/kB for dogecoin), see resolveFeeUnit.
const PER_VBYTE_DISPLAY_UNIT = 'sat/vB';

/**
 * True when a DISPLAY unit is a per-kilobyte coin rate ('DOGE/kB', or any
 * `${ticker}/kB` a descriptor-declared sats-per-kbyte chain resolves to).
 * The converters below branch on this rather than on the literal 'DOGE/kB',
 * so a custom or remote-synced descriptor declaring sats-per-kbyte converts
 * the same way Dogecoin does.
 *
 * @param {string} unit
 * @returns {boolean}
 */
export function isPerKbUnit(unit) {
    return typeof unit === 'string' && /\/kB$/.test(unit);
}

/**
 * Resolve the fee DISPLAY unit from the chain descriptor's declared
 * `feeStrategy.unit` (registry/validate.js FEE_UNITS), the one home of that
 * fact. 'sats-per-kbyte' renders as `${ticker}/kB` (dogecoin -> 'DOGE/kB',
 * byte-identical to the coin-name check's output); anything else
 * renders as 'sat/vB'. A descriptor with no feeStrategy (custom stub) falls
 * back to per-vbyte, which is what every non-Dogecoin bundled chain declares.
 *
 * @param {{ coin?: string, feeStrategy?: { unit?: string } } | null | undefined} descriptor
 * @returns {string}
 */
export function resolveFeeUnit(descriptor) {
    if (descriptor?.feeStrategy?.unit === 'sats-per-kbyte') {
        return `${tickerForCoin(descriptor.coin)}/kB`;
    }
    return PER_VBYTE_DISPLAY_UNIT;
}

/**
 * Per-chain fee tier table. Each tier and `minimumRate` use a per-byte rate
 * and `maximumRate` matches the encoder's per-chain estimate sanity ceiling.
 * (sat/vB on BTC/LTC, koinu/byte on DOGE). `txSize` is the assumed virtual
 * size in vbytes (BTC/LTC) or raw bytes (DOGE uses per-kB of raw size for
 * minrelayfee). The DISPLAY unit is not here: it comes from the chain
 * descriptor's feeStrategy.unit via resolveFeeUnit.
 */
const PLACEHOLDER_FEE_TIERS = /** @type {const} */ ({
    bitcoin: {
        txSize: 250,
        minimumRate: 1,
        maximumRate: 1_000,
        tiers: {
            low: { rate: 1, label: 'Slow', etaMinutes: 60 },
            normal: { rate: 6, label: 'Normal', etaMinutes: 30 },
            fast: { rate: 12, label: 'Fast', etaMinutes: 10 },
        },
    },
    litecoin: {
        txSize: 250,
        minimumRate: 1,
        maximumRate: 1_000,
        tiers: {
            low: { rate: 1, label: 'Slow', etaMinutes: 5 },
            normal: { rate: 1, label: 'Normal', etaMinutes: 3 },
            fast: { rate: 2, label: 'Fast', etaMinutes: 2 },
        },
    },
    dogecoin: {
        // Dogecoin Core's relay floor is 0.001 DOGE/kB, or 100 koinu/B.
        // The recommended fallback is 0.01 DOGE/kB. Tier rates are koinu/B.
        txSize: 250,
        minimumRate: 100,
        maximumRate: 1_000_000,
        tiers: {
            low: { rate: 1_000, label: 'Slow', etaMinutes: 5 },
            normal: { rate: 2_000, label: 'Normal', etaMinutes: 1 },
            fast: { rate: 5_000, label: 'Fast', etaMinutes: 1 },
        },
    },
});

const DEFAULT_SPEED = 'normal';
const DEFAULT_FETCH_TIMEOUT_MS = 4_000;

/**
 * @typedef {'low' | 'normal' | 'fast'} FeeSpeed
 */

/**
 * @typedef {object} FeeEstimate
 * @property {number} sats          absolute fee in coin base units (sats / koinu)
 * @property {string} coinAmount    same value as a decimal string at coin scale
 * @property {'static-placeholder' | 'sdk' | 'user'} source
 * @property {'low' | 'medium' | 'high'} confidence
 * @property {string} [rate]        human display, e.g., "6 sat/vB"
 * @property {string} [unit]        rate unit ('sat/vB' or 'DOGE/kB')
 * @property {number} [rateValue]   numeric rate at chain's native unit granularity
 * @property {number} [vsize]       assumed virtual size in bytes
 * @property {FeeSpeed} [speed]     tier this estimate corresponds to
 * @property {number} [etaMinutes]  approximate ETA at this rate
 */

/**
 * Estimate the network fee at a given speed tier.
 *
 * @param {object} opts
 * @param {string} opts.chainId
 * @param {{ get: (id: string) => any }} opts.chainRegistry
 * @param {FeeSpeed} [opts.speed]   default 'normal'
 * @returns {FeeEstimate | null}
 */
export function estimateNativeSendFee({ chainId, chainRegistry, speed = DEFAULT_SPEED } = {}) {
    if (typeof chainId !== 'string' || !chainRegistry) return null;
    const desc = getDescriptor(chainRegistry, chainId);
    const coin = desc?.coin;
    if (!coin) return null;
    const table = PLACEHOLDER_FEE_TIERS[coin];
    if (!table) return null;
    const resolvedSpeed = Object.hasOwn(table.tiers, speed) ? speed : DEFAULT_SPEED;
    const tier = table.tiers[resolvedSpeed];
    const unit = resolveFeeUnit(desc);
    const sats = computeSats(table, tier.rate);
    return {
        sats,
        coinAmount: satsToCoinDecimal(sats),
        source: 'static-placeholder',
        confidence: 'low',
        rate: formatRate(unit, tier.rate),
        unit,
        // §44.7: rateValue is the user-displayed value in the chain's
        // natural unit (sat/vB for BTC/LTC, DOGE/kB for DOGE). Custom
        // mode echoes this value back through the input verbatim.
        rateValue: perByteRateToDisplay(unit, tier.rate),
        vsize: table.txSize,
        speed: resolvedSpeed,
        etaMinutes: tier.etaMinutes,
    };
}

/**
 * Return the full set of `{ low, normal, fast }` estimates for a chain.
 * The FeeSelector primitive uses this to render the three preset
 * buttons; Send.jsx uses it to back the simulator + Max with the
 * user's chosen tier.
 *
 * @param {object} opts
 * @param {string} opts.chainId
 * @param {{ get: (id: string) => any }} opts.chainRegistry
 * @returns {{ low: FeeEstimate, normal: FeeEstimate, fast: FeeEstimate, unit: string, minimumRate: number, maximumRate: number } | null}
 */
export function estimateNativeSendFeeTiers({ chainId, chainRegistry } = {}) {
    if (typeof chainId !== 'string' || !chainRegistry) return null;
    const desc = getDescriptor(chainRegistry, chainId);
    const coin = desc?.coin;
    if (!coin) return null;
    const table = PLACEHOLDER_FEE_TIERS[coin];
    if (!table) return null;
    const unit = resolveFeeUnit(desc);
    return {
        low: estimateNativeSendFee({ chainId, chainRegistry, speed: 'low' }),
        normal: estimateNativeSendFee({ chainId, chainRegistry, speed: 'normal' }),
        fast: estimateNativeSendFee({ chainId, chainRegistry, speed: 'fast' }),
        unit,
        minimumRate: perByteRateToDisplay(unit, table.minimumRate),
        maximumRate: perByteRateToDisplay(unit, table.maximumRate),
    };
}

/**
 * Return the encoder's per-kilobyte value for the Normal fee tier.
 *
 * @param {object} opts
 * @param {string} opts.chainId
 * @param {{ get: (id: string) => any }} opts.chainRegistry
 * @returns {number | null}
 */
export function normalFeePerKb({ chainId, chainRegistry } = {}) {
    const estimate = estimateNativeSendFee({ chainId, chainRegistry, speed: DEFAULT_SPEED });
    if (!estimate?.unit || !Number.isFinite(estimate.rateValue) || estimate.rateValue <= 0) return null;
    return displayRateToSettingsCustom(estimate.unit, estimate.rateValue);
}

/**
 * Keep an explicit fee choice, otherwise apply the chain's Normal rate.
 *
 * @param {object} opts
 * @param {string} opts.chainId
 * @param {{ get: (id: string) => any }} opts.chainRegistry
 * @param {object} [opts.encoderOpts]
 * @returns {object}
 */
export function withDefaultFeePerKb({ chainId, chainRegistry, encoderOpts } = {}) {
    const current = encoderOpts && typeof encoderOpts === 'object' ? encoderOpts : {};
    if (current.fee !== undefined || current.feePerKb !== undefined) return current;
    const feePerKb = normalFeePerKb({ chainId, chainRegistry });
    return feePerKb === null ? current : { ...current, feePerKb };
}

/**
 * Refusal copy for a custom rate outside the chain bounds, or null when the
 * rate is in range or unjudged. Settings and every compose form's fee control
 * share these messages and bounds.
 *
 * @param {{ rate: number, tiers: { unit?: string, minimumRate?: number, maximumRate?: number } | null | undefined }} opts
 * @returns {string | null}
 */
export function customFeeRateBoundsError({ rate, tiers } = {}) {
    if (!tiers || !Number.isFinite(rate) || rate <= 0) return null;
    if (Number.isFinite(tiers.minimumRate) && tiers.minimumRate > 0 && rate < tiers.minimumRate) {
        return t('settings.fees.rateAtLeast', {
            rate: formatWithThousands(tiers.minimumRate),
            unit: tiers.unit,
        });
    }
    if (Number.isFinite(tiers.maximumRate) && tiers.maximumRate > 0 && rate > tiers.maximumRate) {
        return t('settings.fees.rateNoHigherThan', {
            rate: formatWithThousands(tiers.maximumRate),
            unit: tiers.unit,
        });
    }
    return null;
}

/**
 * Refusal copy for a custom rate written with more decimal places than the
 * fee math carries, or null. The rate is the typed text or the number the
 * fee control emits; an exponent counts toward the places.
 *
 * @param {string | number | null | undefined} rate
 * @returns {string | null}
 */
export function customFeeRateDecimalsError(rate) {
    if (rate === null || rate === undefined) return null;
    const text = String(rate).trim().toLowerCase();
    if (text === '') return null;
    const [mantissa, exponentText] = text.split('e');
    const exponent = Number(exponentText || 0);
    if (!Number.isFinite(exponent)) return null;
    const decimals = Math.max(0, (mantissa.split('.')[1]?.length || 0) - exponent);
    return decimals > 8 ? t('settings.fees.rateDecimals') : null;
}

/**
 * What is wrong with a picked custom rate, or null when it can be used. The
 * closed Fees section shows it, so a rate saved in Settings that the chain
 * does not take is named before the section is opened.
 *
 * @param {{
 *   feePick: { mode?: string, customRate?: number | string } | null | undefined,
 *   tiers: { unit?: string, minimumRate?: number, maximumRate?: number } | null | undefined,
 * }} opts
 * @returns {string | null}
 */
export function customFeeRefusal({ feePick, tiers } = {}) {
    if (feePick?.mode !== 'custom') return null;
    const rate = Number(feePick.customRate);
    if (!Number.isFinite(rate) || rate <= 0) return t('settings.fees.rateGreaterThanZero');
    return customFeeRateBoundsError({ rate, tiers }) || customFeeRateDecimalsError(feePick.customRate);
}

/**
 * The Review-time stop for a compose form's custom network fee. Every form
 * with the fee control calls this before it composes: the forms are
 * noValidate, so the field's own validity never stops a submit, and without
 * this an out-of-range rate prices the carrier at that rate while an
 * unpriceable one composes at the encoder's default fee.
 *
 * Returns null when Review may go on. Otherwise returns an object whose
 * formError is the copy for the form status, or null when the fee field
 * already names the problem under itself, so the message shows once.
 *
 * @param {{
 *   feePick: { mode?: string, customRate?: number | string } | null | undefined,
 *   tiers: { unit?: string, minimumRate?: number, maximumRate?: number } | null | undefined,
 *   estimate: { rateValue?: number } | null | undefined,
 * }} opts
 * @returns {{ formError: string | null } | null}
 */
export function customFeeReviewStop({ feePick, tiers, estimate } = {}) {
    if (feePick?.mode !== 'custom') return null;
    // The fee field is on screen only when the form has tiers to draw it with.
    const fieldShows = Boolean(tiers);
    const fieldError = customFeeRefusal({ feePick, tiers });
    if (fieldError) return { formError: fieldShows ? null : fieldError };
    if (!estimate || !(Number(estimate.rateValue) > 0)) {
        return { formError: t('settings.fees.rateUnpriced') };
    }
    return null;
}

/**
 * Build a custom-rate FeeEstimate. The FeeSelector's "Custom" mode
 * feeds this. User enters a rate in the displayed unit (sat/vB for
 * BTC/LTC, DOGE/kB for DOGE), this function converts to per-byte
 * internally and recomputes the absolute fee. §44.7.
 *
 * @param {object} opts
 * @param {string} opts.chainId
 * @param {{ get: (id: string) => any }} opts.chainRegistry
 * @param {number|string} opts.rate            in chain's DISPLAYED unit
 * @returns {FeeEstimate | null}
 */
export function customFeeEstimate({ chainId, chainRegistry, rate } = {}) {
    if (typeof chainId !== 'string' || !chainRegistry) return null;
    const scaledRate = decimalToBaseUnits(rate, 8);
    if (scaledRate === null) return null;
    const numericRate = Number(rate);
    if (!Number.isFinite(numericRate)) return null;
    const desc = getDescriptor(chainRegistry, chainId);
    const coin = desc?.coin;
    if (!coin) return null;
    const table = PLACEHOLDER_FEE_TIERS[coin];
    if (!table) return null;
    const unit = resolveFeeUnit(desc);
    const ratePerByte = displayRateToPerByte(unit, numericRate);
    const divisor = isPerKbUnit(unit) ? 1000n : 100000000n;
    const numerator = scaledRate * BigInt(table.txSize);
    const exactFee = (numerator + divisor - 1n) / divisor;
    if (exactFee > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    const sats = Number(exactFee);
    return {
        sats,
        coinAmount: satsToCoinDecimal(sats),
        source: 'user',
        confidence: 'high',
        rate: formatRate(unit, ratePerByte),
        unit,
        rateValue: rate, // keep the user-typed value so the input echoes back unchanged
        vsize: table.txSize,
        speed: undefined,
    };
}

/**
 * Convert a `settings.fees[chainId].customSatsPerKb` value to the
 * FeeSelector's displayed-unit rate. The §35 Fees panel stores rates
 * as smallest-unit per kilobyte (sats/KB on BTC/LTC, koinu/KB on
 * DOGE; same semantics, just different ticker on
 * display). The FeeSelector wants the user-natural display unit:
 * sat/vB for BTC/LTC, DOGE/kB for DOGE. This helper bridges the two.
 *
 * @param {string} unit                 FeeSelector's displayed unit
 * @param {number} customSatsPerKb      from settings
 * @returns {number}                    in the displayed unit
 */
export function settingsCustomToDisplayRate(unit, customSatsPerKb) {
    if (!Number.isFinite(customSatsPerKb) || customSatsPerKb < 0) return 0;
    if (isPerKbUnit(unit)) {
        // koinu/KB → DOGE/kB
        return Number((customSatsPerKb / 1e8).toFixed(8));
    }
    // sats/KB → sat/vB (assume virtual ≈ raw size; close enough for the
    // placeholder default the user can tune in the Custom input).
    return Number((customSatsPerKb / 1000).toFixed(8));
}

/**
 * Inverse of `settingsCustomToDisplayRate`. Used when persisting the
 * Send-form custom rate back into `settings.fees[chainId].customSatsPerKb`.
 *
 * @param {string} unit
 * @param {number} displayRate
 * @returns {number}
 */
export function displayRateToSettingsCustom(unit, displayRate) {
    if (!Number.isFinite(displayRate) || displayRate < 0) return 0;
    if (isPerKbUnit(unit)) {
        return Math.round(displayRate * 1e8);
    }
    return Math.round(displayRate * 1000);
}

/**
 * A rate as the encoder takes it, in the displayed unit: whole base units per
 * kB. The fee field hands this on, so the cost and the signed rate are its
 * number. A rate that would round to nothing stays, for the field to refuse.
 *
 * @param {string} unit
 * @param {number} displayRate
 * @returns {number}
 */
export function encoderDisplayRate(unit, displayRate) {
    return settingsCustomToDisplayRate(unit, displayRateToSettingsCustom(unit, displayRate)) || displayRate;
}

/**
 * Seed a Settings custom rate at one DISPLAY unit, stored as smallest-unit per KB.
 *
 * One unit is 1 sat/vB (1000) on a per-vbyte chain and 1 DOGE/kB (1e8) on a
 * per-kB chain. Bounds still come from the chain table or a live estimator.
 *
 * @param {string} unit   display unit from resolveFeeUnit
 * @returns {number}
 */
export function defaultCustomSettingsRate(unit) {
    return displayRateToSettingsCustom(unit, 1);
}

/**
 * Convert a per-byte rate (the table's internal granularity) to the
 * user-displayed value in the chain's natural unit. Inverse of
 * `displayRateToPerByte`. Useful when porting tier defaults into the
 * custom input.
 *
 * @param {string} unit
 * @param {number} ratePerByte
 * @returns {number}
 */
export function perByteRateToDisplay(unit, ratePerByte) {
    if (!Number.isFinite(ratePerByte)) return 0;
    if (isPerKbUnit(unit)) {
        // koinu/byte × 1000 bytes / 100_000_000 koinu/DOGE
        return Number(((ratePerByte * 1000) / 1e8).toFixed(8));
    }
    return ratePerByte;
}

/**
 * Convert a user-typed rate in the displayed unit back to per-byte.
 *
 * @param {string} unit
 * @param {number} displayValue
 * @returns {number}
 */
export function displayRateToPerByte(unit, displayValue) {
    if (!Number.isFinite(displayValue)) return 0;
    if (isPerKbUnit(unit)) {
        // DOGE/kB × 100_000_000 koinu/DOGE / 1000 bytes/kB
        return (displayValue * 1e8) / 1000;
    }
    return displayValue;
}

/**
 * Async variant: probe the shell's messaging layer for a real fee
 * source before falling back to the placeholder table. The first
 * shell that registers `estimateFee` (the §44 SDK / encoder work)
 * starts feeding the FeeSelector + simulator with live rates; until
 * then, callers see exactly the same `static-placeholder`-flagged
 * values as the sync `estimateNativeSendFee`.
 *
 * SDK contract (when it lands):
 *   `messaging.estimateFee({ chainId })` → `{ low, normal, fast, unit, minimumRate?, sourceLabel? }`
 *   where each tier is `{ rate, etaMinutes? }` in the chain's
 *   per-byte unit (sat/vB / koinu/byte), and `minimumRate` uses that same
 *   unit. The flow shapes this into the same `FeeEstimate` callers consume.
 *
 * @param {object} opts
 * @param {{ estimateFee?: (req: { chainId: string }) => Promise<{ low?: { rate: number, etaMinutes?: number }, normal?: { rate: number, etaMinutes?: number }, fast?: { rate: number, etaMinutes?: number }, unit?: string, minimumRate?: number } | null> }} [opts.messaging]
 * @param {string} opts.chainId
 * @param {{ get: (id: string) => any }} opts.chainRegistry
 * @param {number} [opts.timeoutMs]
 * @returns {Promise<{ low: FeeEstimate, normal: FeeEstimate, fast: FeeEstimate, unit: string, minimumRate: number } | null>}
 */
export async function fetchNativeSendFeeTiers({
    messaging,
    chainId,
    chainRegistry,
    timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
} = {}) {
    if (typeof chainId !== 'string' || !chainRegistry) return null;
    const desc = getDescriptor(chainRegistry, chainId);
    const coin = desc?.coin;
    if (!coin) return null;
    const table = PLACEHOLDER_FEE_TIERS[coin];
    if (!table) return null;

    if (messaging && typeof messaging.estimateFee === 'function') {
        let timeoutId;
        try {
            // A shell or explorer request can remain pending while it retries a
            // throttled endpoint. Bound the upgrade so callers always settle on
            // the local table and never wait indefinitely for live rates.
            const sdk = await Promise.race([
                Promise.resolve().then(() => messaging.estimateFee({ chainId })),
                new Promise((resolve) => {
                    const delay = Number.isFinite(timeoutMs) && timeoutMs >= 0
                        ? timeoutMs
                        : DEFAULT_FETCH_TIMEOUT_MS;
                    timeoutId = setTimeout(() => resolve(null), delay);
                }),
            ]);
            if (sdk && typeof sdk === 'object') {
                const unit = resolveFeeUnit(desc);
                // The descriptor owns the chain's fee unit. A different unit
                // identifies a stale or cross-chain response, so none of its
                // rates can safely be applied to this request.
                if (sdk.unit !== undefined && sdk.unit !== unit) {
                    return estimateNativeSendFeeTiers({ chainId, chainRegistry });
                }
                const nodeMinimum = withinMaximum(table, sdk.minimumRate);
                const minimumRate = usableRate(table, nodeMinimum) ? nodeMinimum : table.minimumRate;
                return {
                    low: shapeSdkTier({ table, sdk: sdk.low, unit, fallback: table.tiers.low, speed: 'low', minimumRate }),
                    normal: shapeSdkTier({ table, sdk: sdk.normal, unit, fallback: table.tiers.normal, speed: 'normal', minimumRate }),
                    fast: shapeSdkTier({ table, sdk: sdk.fast, unit, fallback: table.tiers.fast, speed: 'fast', minimumRate }),
                    unit,
                    minimumRate: perByteRateToDisplay(unit, minimumRate),
                    maximumRate: perByteRateToDisplay(unit, table.maximumRate),
                };
            }
        } catch {
            // A rejected estimator uses the same safe local fallback as a timeout.
        } finally {
            if (timeoutId !== undefined) clearTimeout(timeoutId);
        }
    }

    return estimateNativeSendFeeTiers({ chainId, chainRegistry });
}

function shapeSdkTier({ table, sdk, unit, fallback, speed, minimumRate }) {
    const quoted = sdk && typeof sdk === 'object' ? withinMaximum(table, sdk.rate) : null;
    const live = usableRate(table, quoted) && quoted >= minimumRate;
    const ratePerByte = live ? quoted : Math.max(fallback.rate, minimumRate);
    const sats = computeSats(table, ratePerByte);
    return {
        sats,
        coinAmount: satsToCoinDecimal(sats),
        source: live ? 'sdk' : 'static-placeholder',
        confidence: live ? 'high' : 'low',
        rate: formatRate(unit, ratePerByte),
        unit,
        rateValue: perByteRateToDisplay(unit, ratePerByte),
        vsize: table.txSize,
        speed,
        etaMinutes: live && Number.isFinite(sdk.etaMinutes) ? sdk.etaMinutes : fallback.etaMinutes,
    };
}

// A quote above the chain's highest rate is a busy network, so it becomes that
// highest rate and never the small built-in one.
function withinMaximum(table, rate) {
    return isExactAtSize(table, rate) ? Math.min(rate, table.maximumRate) : rate;
}

function isExactAtSize(table, rate) {
    return Number.isFinite(rate) && Number.isSafeInteger(Math.ceil(rate * table.txSize));
}

function usableRate(table, rate) {
    return isExactAtSize(table, rate)
        && rate >= table.minimumRate
        && rate <= table.maximumRate;
}

function getDescriptor(chainRegistry, chainId) {
    try {
        return chainRegistry.get(chainId);
    } catch {
        return null;
    }
}

function computeSats(table, ratePerByte) {
    return Math.ceil(ratePerByte * table.txSize);
}

function formatRate(unit, value) {
    if (isPerKbUnit(unit)) {
        // value is smallest-unit/byte; convert to coin/kB for display.
        const coinPerKb = (value * 1000) / 1e8;
        return `${trimNumber(coinPerKb)} ${unit}`;
    }
    return `${trimNumber(value)} ${unit}`;
}

// A rate as display text: eight places at most, thousands grouped.
function trimNumber(n) {
    const s = Number(n.toFixed(8)).toString();
    return formatWithThousands(s) || s;
}

/**
 * Convert sats (BTC/LTC/DOGE base unit; 8 decimals) to a tidy decimal
 * string at coin scale. Trailing zeros stripped for display; the value
 * is exact.
 *
 * @param {number} sats
 * @returns {string}
 */
export function satsToCoinDecimal(sats) {
    if (!Number.isFinite(sats) || sats < 0) return '0';
    if (sats === 0) return '0';
    const intPart = Math.floor(sats / 1e8);
    const fracPart = sats - intPart * 1e8;
    if (fracPart === 0) return String(intPart);
    const frac = String(fracPart).padStart(8, '0').replace(/0+$/, '');
    return `${intPart}.${frac}`;
}
